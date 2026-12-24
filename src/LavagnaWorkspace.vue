<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AboutPage from './components/AboutPage.vue';
import AccountPanel from './components/AccountPanel.vue';
import ClassToolsOverlay from './components/ClassToolsOverlay.vue';
import WhiteboardLibraryPanel from './components/WhiteboardLibraryPanel.vue';
import WhiteboardProfilePicker from './components/WhiteboardProfilePicker.vue';
import WhiteboardStage from './components/WhiteboardStage.vue';
import WhiteboardToolbar from './components/WhiteboardToolbar.vue';
import {
  MAX_IMAGE_DIMENSION,
  fileToOptimizedImage,
} from './images';
import {
  createProfile,
  createSaveRecord,
  deleteProfile,
  deleteSaveRecord,
  ensureDailySave,
  listProfiles,
  listSaveSummaries,
  loadProfileSettings,
  loadSaveDocument,
  localDayKey,
  saveDocumentToSave,
  saveProfileSettings,
  updateProfileActivity,
} from './library';
import {
  buildDocument,
  createBlankDocument,
  exportLessonFile,
} from './storage';
import type {
  ClassToolId,
  WhiteboardPage,
  WhiteboardProfile,
  WhiteboardSaveSummary,
} from './types';
import { useWhiteboardStore } from './store';
import { useCloudStore } from './cloudStore';
import { pullCloudBoard, pushCloudBoard, type CloudBoardIdentity } from './cloud';
import { t } from './i18n';

interface ToastMessage {
  message: string;
  tone: 'success' | 'error';
}

const props = withDefaults(
  defineProps<{
    mode?: 'sidecar' | 'standalone' | 'dual-pane';
    persist?: boolean;
    laneLabel?: string;
    laneLabelKey?: 'dual.user1' | 'dual.user2';
    transparent?: boolean;
    desktop?: boolean;
    clickThrough?: boolean;
    alwaysOnTop?: boolean;
  }>(),
  {
    mode: 'sidecar',
    persist: true,
    laneLabel: '',
    transparent: false,
    desktop: false,
    clickThrough: false,
    alwaysOnTop: true,
  },
);

const emit = defineEmits<{
  (e: 'back'): void;
  (e: 'toggle-dual'): void;
  (e: 'toggle-pip'): void;
  (e: 'toggle-fullscreen'): void;
  (e: 'toggle-transparent'): void;
  (e: 'toggle-click-through'): void;
  (e: 'toggle-always-on-top'): void;
  (e: 'minimize-window'): void;
  (e: 'close-app'): void;
}>();

const store = useWhiteboardStore();
const cloud = useCloudStore();
const isPersistent = computed(() => props.persist && props.mode !== 'dual-pane');
const stageRef = ref<InstanceType<typeof WhiteboardStage> | null>(null);
const workspaceRoot = ref<HTMLElement | null>(null);
const classTool = ref<ClassToolId | null>(null);
const loaded = ref(false);
const saving = ref(false);
const lastSavedAt = ref<Date | null>(null);
const toast = ref<ToastMessage | null>(null);
const profiles = ref<WhiteboardProfile[]>([]);
const activeProfile = ref<WhiteboardProfile | null>(null);
const currentSave = ref<WhiteboardSaveSummary | null>(null);
const saves = ref<WhiteboardSaveSummary[]>([]);
const profilePickerOpen = ref(false);
const libraryOpen = ref(false);
const aboutOpen = ref(false);
const accountOpen = ref(false);
const cloudSyncError = ref('');
const busy = ref(false);
const topBarCollapsed = ref(false);
const embedded = typeof window !== 'undefined' && window.self !== window.top;
const sessionDayKey = ref(localDayKey());

let saveInterval: number | undefined;
let dayCheckInterval: number | undefined;
let debounceTimer: number | undefined;
let toastTimer: number | undefined;
let prefsTimer: number | undefined;
let saveQueue: Promise<void> = Promise.resolve();
let rolloverPromise: Promise<boolean> | null = null;
let skipPrefsSave = false;
let lastCloudSyncKey = '';
let cloudQueue: Promise<void> = Promise.resolve();

const pageLabel = computed(() => {
  const index = store.activePageIndex;
  if (index < 0) return `1 / ${store.pages.length}`;
  return `${index + 1} / ${store.pages.length}`;
});

const laneLabel = computed(() =>
  props.laneLabelKey ? t(props.laneLabelKey) : props.laneLabel || t('app.whiteboard'),
);

function goBack(): void {
  if (props.mode === 'standalone') {
    if (window.history.length > 1) window.history.back();
    else window.location.assign('/');
    return;
  }
  emit('back');
}

function notify(message: string, tone: 'success' | 'error' = 'success'): void {
  if (toastTimer) window.clearTimeout(toastTimer);
  toast.value = { message, tone };
  toastTimer = window.setTimeout(() => {
    toast.value = null;
    toastTimer = undefined;
  }, 2800);
}

function sortSaves(list: WhiteboardSaveSummary[]): WhiteboardSaveSummary[] {
  return [...list].sort(
    (left, right) =>
      right.dateKey.localeCompare(left.dateKey) ||
      right.createdAt.localeCompare(left.createdAt),
  );
}

function upsertSave(summary: WhiteboardSaveSummary): void {
  const index = saves.value.findIndex((item) => item.id === summary.id);
  if (index === -1) {
    saves.value = sortSaves([...saves.value, summary]);
    return;
  }
  const next = [...saves.value];
  next[index] = summary;
  saves.value = next;
}

function cloudSyncErrorMessage(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  if (code === 'board/too-large') return t('account.syncTooLarge');
  return t('account.syncFailed');
}

function enqueueCloud<T>(task: () => Promise<T>): Promise<T> {
  const run = cloudQueue.then(task, task);
  cloudQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function cloudReadyForSync(): boolean {
  return Boolean(
    isPersistent.value &&
      loaded.value &&
      cloud.user &&
      cloud.syncEnabled &&
      activeProfile.value &&
      currentSave.value,
  );
}

function cloudIdentityFor(
  profileName: string,
  save: WhiteboardSaveSummary,
): CloudBoardIdentity {
  return {
    profileName,
    dateKey: save.dateKey,
    kind: save.kind,
    title: save.title,
  };
}

async function pushCloudSnapshot(
  uid: string,
  document: ReturnType<typeof buildDocument>,
  identity: CloudBoardIdentity,
  updatedAtMs: number,
): Promise<boolean> {
  if (
    !isPersistent.value ||
    !loaded.value ||
    cloud.user?.uid !== uid ||
    !cloud.syncEnabled
  ) {
    return false;
  }
  cloud.syncing = true;
  try {
    await pushCloudBoard(uid, identity, document, updatedAtMs);
    cloud.lastSyncAt = Date.now();
    cloudSyncError.value = '';
    return true;
  } catch (error) {
    cloudSyncError.value = cloudSyncErrorMessage(error);
    return false;
  } finally {
    cloud.syncing = false;
  }
}

function queueCloudPush(
  document: ReturnType<typeof buildDocument>,
  summary: WhiteboardSaveSummary,
): void {
  if (!cloudReadyForSync()) return;
  const uid = cloud.user?.uid;
  const profile = activeProfile.value;
  if (!uid || !profile) return;
  const identity = cloudIdentityFor(profile.name, summary);
  const parsedUpdatedAt = new Date(summary.updatedAt).getTime();
  const updatedAtMs = Number.isFinite(parsedUpdatedAt)
    ? parsedUpdatedAt
    : Date.now();
  void enqueueCloud(() =>
    pushCloudSnapshot(uid, document, identity, updatedAtMs),
  );
}

async function syncActiveBoard(mode: 'auto' | 'manual'): Promise<boolean> {
  if (!cloudReadyForSync()) return false;
  const uid = cloud.user?.uid;
  const profile = activeProfile.value;
  const save = currentSave.value;
  if (!uid || !profile || !save) return false;
  return enqueueCloud(async () => {
    if (
      !isPersistent.value ||
      !loaded.value ||
      cloud.user?.uid !== uid ||
      !cloud.syncEnabled ||
      activeProfile.value?.id !== profile.id ||
      currentSave.value?.id !== save.id
    ) {
      return false;
    }
    cloud.syncing = true;
    cloudSyncError.value = '';
    try {
      const identity = cloudIdentityFor(profile.name, save);
      const remote = await pullCloudBoard(uid, identity);
      const localDocument = buildDocument(store.pages, store.activePageId);
      const parsedUpdatedAt = new Date(save.updatedAt).getTime();
      const localUpdatedAt = Number.isFinite(parsedUpdatedAt)
        ? parsedUpdatedAt
        : Date.now();
      const localIsEmpty = !store.hasContent;
      const shouldPull =
        remote &&
        (remote.updatedAt > localUpdatedAt || (mode === 'auto' && localIsEmpty));
      if (remote && shouldPull) {
        store.hydrate(remote.document);
        const summary = await saveDocumentToSave(save.id, remote.document);
        if (currentSave.value?.id === save.id) {
          currentSave.value = summary;
          lastSavedAt.value = new Date(summary.updatedAt);
          upsertSave(summary);
        }
        await nextTick();
        stageRef.value?.resetView();
        cloud.lastSyncAt = Date.now();
        cloudSyncError.value = '';
        notify(t('account.syncPulled'), 'success');
        return true;
      }
      await pushCloudBoard(uid, identity, localDocument, localUpdatedAt);
      cloud.lastSyncAt = Date.now();
      cloudSyncError.value = '';
      if (mode === 'manual') notify(t('account.syncDone'), 'success');
      return true;
    } catch (error) {
      cloudSyncError.value = cloudSyncErrorMessage(error);
      if (mode === 'manual') notify(cloudSyncError.value, 'error');
      return false;
    } finally {
      cloud.syncing = false;
    }
  });
}
function onCloudSyncEnabled(_enabled: boolean): void {
  lastCloudSyncKey = '';
}

async function onCanvaPagesImported(pages: WhiteboardPage[]): Promise<void> {
  if (!pages.length) return;
  store.appendPages(pages);
  accountOpen.value = false;
  await nextTick();
  stageRef.value?.resetView();
  await saveNow();
  notify(t('account.canvaImported', { count: pages.length }), 'success');
}

async function performSave(showFeedback: boolean): Promise<void> {
  if (!loaded.value || !activeProfile.value || !currentSave.value) return;
  const saveId = currentSave.value.id;
  saving.value = true;
  try {
    const document = buildDocument(store.pages, store.activePageId);
    const summary = await saveDocumentToSave(saveId, document);
    if (currentSave.value?.id === saveId) {
      currentSave.value = summary;
      lastSavedAt.value = new Date(summary.updatedAt);
      upsertSave(summary);
      queueCloudPush(document, summary);
    }
    if (showFeedback) notify(t('workspace.saved'), 'success');
  } catch {
    if (showFeedback) notify(t('workspace.saveFailed'), 'error');
  } finally {
    saving.value = false;
  }
}

function saveNow(showFeedback = false): Promise<void> {
  if (!isPersistent.value) return Promise.resolve();
  if (!loaded.value || !activeProfile.value || !currentSave.value) {
    return Promise.resolve();
  }
  if (showFeedback && saving.value) notify(t('workspace.saving'), 'success');
  saveQueue = saveQueue.then(() => performSave(showFeedback));
  return saveQueue;
}

function savePreferencesNow(): Promise<void> {
  if (prefsTimer) {
    window.clearTimeout(prefsTimer);
    prefsTimer = undefined;
  }
  if (!isPersistent.value) return Promise.resolve();
  const profile = activeProfile.value;
  if (!profile || !loaded.value) return Promise.resolve();
  const snapshot = { ...store.settings };
  return saveProfileSettings(profile.id, snapshot).catch(() => {
    notify(t('workspace.settingsSaveFailed'), 'error');
  });
}

function schedulePreferencesSave(): void {
  if (!isPersistent.value || !activeProfile.value || !loaded.value) return;
  if (prefsTimer) window.clearTimeout(prefsTimer);
  prefsTimer = window.setTimeout(() => {
    prefsTimer = undefined;
    void savePreferencesNow();
  }, 350);
}

function scheduleSave(delay = 1600): void {
  if (!isPersistent.value || !loaded.value || !activeProfile.value || !currentSave.value) return;
  if (debounceTimer) window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(() => {
    debounceTimer = undefined;
    void (async () => {
      if (await checkDayRollover()) return;
      await saveNow();
    })();
  }, delay);
}

async function saveAndFlush(showFeedback = false): Promise<void> {
  if (debounceTimer) {
    window.clearTimeout(debounceTimer);
    debounceTimer = undefined;
  }
  await savePreferencesNow();
  await saveNow(showFeedback);
}

function exportLessonNow(): void {
  try {
    exportLessonFile(buildDocument(store.pages, store.activePageId));
    store.markExported();
    notify(t('workspace.exported'), 'success');
  } catch {
    notify(t('workspace.exportFailed'), 'error');
  }
}

function goToPage(delta: number): void {
  const index = store.activePageIndex + delta;
  if (index < 0 || index >= store.pages.length) return;
  store.setActivePage(store.pages[index].id);
}

function onDocumentImported(): void {
  void nextTick(async () => {
    stageRef.value?.resetView();
    lastSavedAt.value = new Date();
    await saveNow();
  });
}

function onImageSelected(image: { src: string; width: number; height: number }): void {
  stageRef.value?.insertImage(image);
  notify(t('workspace.imageInserted'), 'success');
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

function onKeyDown(event: KeyboardEvent): void {
  if (profilePickerOpen.value || libraryOpen.value || accountOpen.value) return;
  if (isTypingTarget(event.target)) return;
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (mod && key === 's') {
    event.preventDefault();
    exportLessonNow();
    return;
  }
  if (mod && key === 'z') {
    event.preventDefault();
    if (event.shiftKey) store.redo();
    else store.undo();
    return;
  }
  if (mod && key === 'y') {
    event.preventDefault();
    store.redo();
    return;
  }
  if (mod && key === 'c') {
    if (store.selectedIds.length) {
      store.copySelection();
      event.preventDefault();
    }
    return;
  }
  if (mod && key === 'v') {
    if (store.clipboard.length) {
      store.pasteClipboard();
      event.preventDefault();
    }
    return;
  }
  if (mod && key === 'd') {
    if (store.selectedIds.length) {
      store.duplicateSelection();
      event.preventDefault();
    }
    return;
  }
  if (mod && key === 'a') {
    store.setActiveTool('select');
    store.setSelectedIds(store.activePage.objects.map((object) => object.id));
    event.preventDefault();
    return;
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (store.selectedIds.length) {
      event.preventDefault();
      store.deleteSelection();
    }
    return;
  }
  if (event.key === 'Escape') {
    if (classTool.value) {
      classTool.value = null;
      event.preventDefault();
    }
    return;
  }
  if (mod || event.altKey || event.shiftKey) return;

  const toolKeys: Record<string, () => void> = {
    p: () => store.setActiveTool('pen'),
    h: () => store.setActiveTool('highlighter'),
    e: () => store.setActiveTool('eraser'),
    v: () => store.setActiveTool('select'),
    m: () => store.setActiveTool('hand'),
    f: () => store.setActiveTool('shapes'),
    t: () => store.setActiveTool('text'),
    r: () => store.setActiveTool('ruler'),
  };
  const action = toolKeys[key];
  if (action) {
    action();
  }
}

function onLanePointerDown(event: PointerEvent): void {
  if (props.mode !== 'dual-pane' || isTypingTarget(event.target)) return;
  workspaceRoot.value?.focus({ preventScroll: true });
}

function onLaneKeyDown(event: KeyboardEvent): void {
  if (props.mode !== 'dual-pane') return;
  onKeyDown(event);
}

function onBeforeUnload(event: BeforeUnloadEvent): void {
  void saveAndFlush();
  if (!store.exportDirty) return;
  event.preventDefault();
  event.returnValue = '';
}

function onVisibilityChange(): void {
  if (document.visibilityState === 'hidden') {
    void saveAndFlush();
  } else {
    void checkDayRollover();
  }
}

function onWindowFocus(): void {
  void checkDayRollover();
}

function onPageHide(): void {
  void saveAndFlush();
}

function onPaste(event: ClipboardEvent): void {
  if (isTypingTarget(event.target)) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of Array.from(items)) {
    if (!item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (!file) continue;
    event.preventDefault();
    void fileToOptimizedImage(file, MAX_IMAGE_DIMENSION)
      .then((image) => {
        stageRef.value?.insertImage(image);
        notify(t('workspace.imagePasted'), 'success');
      })
      .catch(() => notify(t('workspace.pasteImageFailed'), 'error'));
    return;
  }
}

async function displaySave(
  profile: WhiteboardProfile,
  summary: WhiteboardSaveSummary,
): Promise<WhiteboardProfile> {
  const document =
    (await loadSaveDocument(summary.id)) ?? createBlankDocument();
  store.hydrate(document);
  currentSave.value = summary;
  lastSavedAt.value = new Date(summary.updatedAt);
  const today = localDayKey();
  const updatedProfile = await updateProfileActivity(
    profile.id,
    today,
    summary.id,
  );
  activeProfile.value = updatedProfile;
  sessionDayKey.value = today;
  await nextTick();
  stageRef.value?.resetView();
  return updatedProfile;
}

async function activateProfile(
  profile: WhiteboardProfile,
  options: { persistCurrent?: boolean } = {},
): Promise<void> {
  const hadLoadedContent = loaded.value && Boolean(activeProfile.value);
  if (options.persistCurrent && hadLoadedContent) {
    await saveAndFlush();
  }
  if (debounceTimer) {
    window.clearTimeout(debounceTimer);
    debounceTimer = undefined;
  }
  loaded.value = false;
  try {
    const today = localDayKey();
    const settings = await loadProfileSettings(profile.id);
    let summaries = await listSaveSummaries(profile.id);
    let target: WhiteboardSaveSummary | null = null;
    if (profile.lastActiveDate === today && profile.lastActiveSaveId) {
      target = summaries.find((save) => save.id === profile.lastActiveSaveId) ?? null;
    }
    if (!target) {
      target =
        summaries.find(
          (save) => save.dateKey === today && save.kind === 'daily',
        ) ?? null;
    }
    if (!target) {
      target = await ensureDailySave(profile.id, today, createBlankDocument());
      summaries = await listSaveSummaries(profile.id);
    }
    const document =
      (await loadSaveDocument(target.id)) ?? createBlankDocument();
    const updatedProfile = await updateProfileActivity(
      profile.id,
      today,
      target.id,
    );

    skipPrefsSave = true;
    store.updateSettings(settings);
    await nextTick();
    skipPrefsSave = false;

    activeProfile.value = updatedProfile;
    currentSave.value = target;
    saves.value = summaries;
    sessionDayKey.value = today;
    lastSavedAt.value = new Date(target.updatedAt);
    store.hydrate(document);
    loaded.value = true;
    await nextTick();
    stageRef.value?.resetView();
  } catch (error) {
    loaded.value = hadLoadedContent;
    throw error;
  }
}

async function runDayRollover(): Promise<boolean> {
  const profile = activeProfile.value;
  if (!profile || !loaded.value) return false;
  const today = localDayKey();
  if (today === sessionDayKey.value) return false;
  if (debounceTimer) {
    window.clearTimeout(debounceTimer);
    debounceTimer = undefined;
  }
  let hidContent = false;
  try {
    await saveAndFlush();
    loaded.value = false;
    hidContent = true;
    const blank = createBlankDocument();
    const target = await ensureDailySave(profile.id, today, blank);
    const updatedProfile = await updateProfileActivity(
      profile.id,
      today,
      target.id,
    );
    const document = (await loadSaveDocument(target.id)) ?? blank;
    activeProfile.value = updatedProfile;
    currentSave.value = target;
    lastSavedAt.value = new Date(target.updatedAt);
    sessionDayKey.value = today;
    store.hydrate(document);
    saves.value = await listSaveSummaries(profile.id);
    loaded.value = true;
    hidContent = false;
    await nextTick();
    stageRef.value?.resetView();
    notify(t('workspace.newDay'), 'success');
    return true;
  } catch {
    if (hidContent) loaded.value = true;
    notify(t('workspace.newDayFailed'), 'error');
    return false;
  }
}

function checkDayRollover(): Promise<boolean> {
  if (rolloverPromise) return rolloverPromise;
  rolloverPromise = runDayRollover().finally(() => {
    rolloverPromise = null;
  });
  return rolloverPromise;
}

async function openLibrary(): Promise<void> {
  if (!isPersistent.value) return;
  const profile = activeProfile.value;
  if (!profile || busy.value) return;
  if (localDayKey() !== sessionDayKey.value) await checkDayRollover();
  await saveAndFlush();
  const currentProfile = activeProfile.value;
  if (!currentProfile) return;
  try {
    saves.value = await listSaveSummaries(currentProfile.id);
    libraryOpen.value = true;
  } catch {
    notify(t('workspace.libraryReadFailed'), 'error');
  }
}

async function selectProfile(profile: WhiteboardProfile): Promise<void> {
  if (busy.value) return;
  if (activeProfile.value?.id === profile.id) {
    profilePickerOpen.value = false;
    return;
  }
  busy.value = true;
  try {
    await activateProfile(profile, {
      persistCurrent: Boolean(activeProfile.value && loaded.value),
    });
    profilePickerOpen.value = false;
    notify(t('workspace.profileOpened', { name: profile.name }), 'success');
  } catch {
    notify(t('workspace.profileOpenFailed'), 'error');
  } finally {
    busy.value = false;
  }
}

async function handleCreateProfile(name: string): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    const profile = await createProfile(name);
    profiles.value = await listProfiles();
    await activateProfile(profile, {
      persistCurrent: Boolean(activeProfile.value && loaded.value),
    });
    profilePickerOpen.value = false;
    notify(t('workspace.profileCreated', { name: profile.name }), 'success');
  } catch (error) {
    notify(
      error instanceof Error ? error.message : t('workspace.profileCreateFailed'),
      'error',
    );
  } finally {
    busy.value = false;
  }
}

async function handleDeleteProfile(profile: WhiteboardProfile): Promise<void> {
  if (busy.value) return;
  if (
    !window.confirm(
      t('workspace.deleteProfileConfirm', { name: profile.name }),
    )
  ) {
    return;
  }
  busy.value = true;
  const isActive = activeProfile.value?.id === profile.id;
  try {
    if (isActive) {
      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
        debounceTimer = undefined;
      }
      loaded.value = false;
      await saveQueue;
    }
    await deleteProfile(profile.id);
    profiles.value = await listProfiles();
    if (isActive) {
      activeProfile.value = null;
      currentSave.value = null;
      saves.value = [];
      lastSavedAt.value = null;
      libraryOpen.value = false;
      profilePickerOpen.value = true;
    }
    notify(t('workspace.profileDeleted'), 'success');
  } catch {
    if (isActive) loaded.value = true;
    notify(t('workspace.profileDeleteFailed'), 'error');
  } finally {
    busy.value = false;
  }
}

async function openSaveFromLibrary(saveId: string): Promise<void> {
  const profile = activeProfile.value;
  if (!profile || busy.value) return;
  const target = saves.value.find((save) => save.id === saveId);
  if (!target) return;
  if (currentSave.value?.id === saveId) {
    libraryOpen.value = false;
    return;
  }
  busy.value = true;
  try {
    await saveAndFlush();
    loaded.value = false;
    await displaySave(profile, target);
    saves.value = await listSaveSummaries(profile.id);
    loaded.value = true;
    libraryOpen.value = false;
    notify(t('workspace.saveOpened', { title: target.title }), 'success');
  } catch {
    loaded.value = Boolean(activeProfile.value && currentSave.value);
    notify(t('workspace.saveOpenFailed'), 'error');
  } finally {
    busy.value = false;
  }
}

async function addManualSave(): Promise<void> {
  const profile = activeProfile.value;
  if (!profile || busy.value) return;
  busy.value = true;
  try {
    if (localDayKey() !== sessionDayKey.value) await checkDayRollover();
    await saveAndFlush();
    const currentProfile = activeProfile.value;
    if (!currentProfile) return;
    const dateKey = localDayKey();
    const document = buildDocument(store.pages, store.activePageId);
    const summary = await createSaveRecord(
      currentProfile.id,
      'manual',
      document,
      { dateKey },
    );
    const updatedProfile = await updateProfileActivity(
      currentProfile.id,
      dateKey,
      summary.id,
    );
    activeProfile.value = updatedProfile;
    currentSave.value = summary;
    sessionDayKey.value = dateKey;
    lastSavedAt.value = new Date(summary.updatedAt);
    saves.value = await listSaveSummaries(currentProfile.id);
    libraryOpen.value = false;
    notify(t('workspace.newSaveCreated', { title: summary.title }), 'success');
  } catch {
    notify(t('workspace.newSaveFailed'), 'error');
  } finally {
    busy.value = false;
  }
}

async function deleteSaveFromLibrary(
  save: WhiteboardSaveSummary,
): Promise<void> {
  const profile = activeProfile.value;
  if (!profile || busy.value) return;
  const deletingCurrent = currentSave.value?.id === save.id;
  const message = deletingCurrent
    ? t('workspace.deleteSaveConfirmCurrent', { title: save.title })
    : t('workspace.deleteSaveConfirm', { title: save.title });
  if (!window.confirm(message)) return;
  busy.value = true;
  let hidContent = false;
  try {
    if (deletingCurrent) {
      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
        debounceTimer = undefined;
      }
      loaded.value = false;
      hidContent = true;
      await saveQueue;
      await deleteSaveRecord(save.id);
      let remaining = await listSaveSummaries(profile.id);
      let fallback =
        remaining.find(
          (item) => item.dateKey === localDayKey() && item.kind === 'daily',
        ) ??
        remaining[0] ??
        null;
      if (!fallback) {
        fallback = await ensureDailySave(
          profile.id,
          localDayKey(),
          createBlankDocument(),
        );
        remaining = await listSaveSummaries(profile.id);
      }
      await displaySave(profile, fallback);
      saves.value = remaining;
      loaded.value = true;
      hidContent = false;
    } else {
      await deleteSaveRecord(save.id);
      saves.value = await listSaveSummaries(profile.id);
    }
    notify(t('workspace.saveDeleted'), 'success');
  } catch {
    if (hidContent) loaded.value = true;
    notify(t('workspace.saveDeleteFailed'), 'error');
  } finally {
    busy.value = false;
  }
}

async function switchProfileFromLibrary(): Promise<void> {
  if (!activeProfile.value || busy.value) return;
  busy.value = true;
  try {
    libraryOpen.value = false;
    await saveAndFlush();
    profiles.value = await listProfiles();
    profilePickerOpen.value = true;
  } catch {
    notify(t('workspace.switchProfileFailed'), 'error');
  } finally {
    busy.value = false;
  }
}

function closeProfilePicker(): void {
  if (activeProfile.value) profilePickerOpen.value = false;
}

function closeLibrary(): void {
  libraryOpen.value = false;
}

watch(
  () => store.pages,
  () => scheduleSave(),
);
watch(
  () => store.activePageId,
  () => {
    scheduleSave(250);
  },
);
watch(
  () => [
    cloud.user?.uid ?? '',
    cloud.syncEnabled,
    activeProfile.value?.id ?? '',
    loaded.value,
    currentSave.value?.id ?? '',
  ] as const,
  ([uid, enabled, profileId, isLoaded, saveId]) => {
    if (!enabled || !uid || !profileId || !isLoaded || !saveId) {
      if (!enabled) lastCloudSyncKey = '';
      return;
    }
    const key = `${uid}:${profileId}:${saveId}`;
    if (lastCloudSyncKey === key) return;
    lastCloudSyncKey = key;
    void syncActiveBoard('auto').then((ok) => {
      if (!ok) lastCloudSyncKey = '';
    });
  },
  { immediate: true },
);

watch(
  () => ({ ...store.settings }),
  () => {
    if (skipPrefsSave || !loaded.value || !activeProfile.value) return;
    schedulePreferencesSave();
  },
);

onMounted(async () => {
  if (isPersistent.value) cloud.start();
  if (props.mode !== 'dual-pane') {
    window.addEventListener('keydown', onKeyDown);
  }
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('focus', onWindowFocus);
  window.addEventListener('paste', onPaste);
  document.addEventListener('visibilitychange', onVisibilityChange);

  if (!isPersistent.value) {
    const now = new Date().toISOString();
    activeProfile.value = {
      id: `lane-${props.laneLabelKey ?? (props.laneLabel || 'local')}`,
      name: laneLabel.value,
      createdAt: now,
      updatedAt: now,
      lastActiveDate: null,
      lastActiveSaveId: null,
    };
    currentSave.value = null;
    profilePickerOpen.value = false;
    libraryOpen.value = false;
    store.hydrate(createBlankDocument());
    loaded.value = true;
    await nextTick();
    stageRef.value?.resetView();
    return;
  }

  try {
    const storedProfiles = await listProfiles();
    profiles.value = storedProfiles;
    if (storedProfiles.length === 1) {
      await activateProfile(storedProfiles[0]);
    } else {
      profilePickerOpen.value = true;
    }
  } catch {
    notify(t('workspace.localAccessFailed'), 'error');
    profilePickerOpen.value = true;
  }

  saveInterval = window.setInterval(() => {
    void (async () => {
      if (await checkDayRollover()) return;
      await saveNow();
    })();
  }, 120_000);
  dayCheckInterval = window.setInterval(() => {
    void checkDayRollover();
  }, 30_000);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('beforeunload', onBeforeUnload);
  window.removeEventListener('pagehide', onPageHide);
  window.removeEventListener('focus', onWindowFocus);
  window.removeEventListener('paste', onPaste);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  if (saveInterval) window.clearInterval(saveInterval);
  if (dayCheckInterval) window.clearInterval(dayCheckInterval);
  if (debounceTimer) window.clearTimeout(debounceTimer);
  if (prefsTimer) window.clearTimeout(prefsTimer);
  if (toastTimer) window.clearTimeout(toastTimer);
  if (isPersistent.value) cloud.stop();
  void saveAndFlush();
});
</script>

<template>
  <div
    ref="workspaceRoot"
    class="relative flex h-full w-full flex-col overflow-hidden outline-none"
    :class="props.transparent ? 'bg-transparent' : 'bg-slate-100'"
    :tabindex="props.mode === 'dual-pane' ? -1 : undefined"
    @pointerdown.capture="onLanePointerDown"
    @keydown="onLaneKeyDown"
  >
    <template v-if="activeProfile">
      <div class="relative min-h-0 flex-1">
        <WhiteboardStage ref="stageRef" :transparent="props.transparent" />
      </div>

      <header
        class="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-2 p-2 sm:p-3"
      >
        <div
          class="pointer-events-auto flex min-w-0 items-center gap-0.5 rounded-2xl border border-white/80 bg-white/95 p-1.5 shadow-lg backdrop-blur"
        >
          <a
            v-if="props.mode !== 'dual-pane' && !props.desktop && !embedded"
            href="/"
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50 hover:text-brand-700"
            :aria-label="t('workspace.backHome')"
            :title="t('workspace.back')"
            @click.prevent="goBack"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-6 w-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </a>
          <span
            v-if="props.laneLabel || props.laneLabelKey"
            class="max-w-24 truncate rounded-xl bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700"
          >
            {{ laneLabel }}
          </span>
          <span class="mx-0.5 h-8 w-px bg-slate-200" aria-hidden="true" />
          <button
            type="button"
            class="flex h-11 w-9 items-center justify-center rounded-xl text-2xl font-bold text-slate-600 transition hover:bg-brand-50 disabled:opacity-30"
            :aria-label="t('workspace.prevPage')"
            :title="t('workspace.prevPage')"
            :disabled="store.activePageIndex <= 0"
            @click="goToPage(-1)"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-5 w-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <span class="min-w-12 text-center text-xs font-bold text-slate-600" aria-live="polite">
            {{ pageLabel }}
          </span>
          <button
            type="button"
            class="flex h-11 w-9 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50 disabled:opacity-30"
            :aria-label="t('workspace.nextPage')"
            :title="t('workspace.nextPage')"
            :disabled="store.activePageIndex >= store.pages.length - 1"
            @click="goToPage(1)"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-5 w-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
          <button
            type="button"
            class="flex h-11 w-9 items-center justify-center rounded-xl text-brand-700 transition hover:bg-brand-50"
            :aria-label="t('workspace.addPage')"
            :title="t('workspace.addPage')"
            @click="store.addPage()"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-5 w-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5" />
              <path d="M12 12v6M9 15h6" />
            </svg>
          </button>
        </div>

        <div
          class="pointer-events-auto flex items-center gap-0.5 rounded-2xl border border-white/80 bg-white/95 p-1.5 shadow-lg backdrop-blur"
        >
          <button
            type="button"
            class="flex h-11 w-9 items-center justify-center rounded-xl text-slate-500 transition hover:bg-brand-50 hover:text-brand-700"
            :aria-label="t(topBarCollapsed ? 'workspace.expandTopBar' : 'workspace.collapseTopBar')"
            :title="t(topBarCollapsed ? 'workspace.expandTopBar' : 'workspace.collapseTopBar')"
            :aria-expanded="!topBarCollapsed"
            @click="topBarCollapsed = !topBarCollapsed"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-4 w-4 transition"
              :class="topBarCollapsed ? '' : 'rotate-180'"
              fill="none"
              stroke="currentColor"
              stroke-width="2.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            class="flex h-11 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50 disabled:opacity-30"
            :aria-label="t('workspace.undo')"
            :title="t('workspace.undoTitle')"
            :disabled="!store.canUndo"
            @click="store.undo()"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-6 w-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2.3"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
            </svg>
          </button>
          <button
            type="button"
            class="flex h-11 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50 disabled:opacity-30"
            :aria-label="t('workspace.redo')"
            :title="t('workspace.redoTitle')"
            :disabled="!store.canRedo"
            @click="store.redo()"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-6 w-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2.3"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m15 14 5-5-5-5" />
              <path d="M20 9H10a6 6 0 0 0 0 12h3" />
            </svg>
          </button>
          <template v-if="!topBarCollapsed">
          <template v-if="isPersistent">
            <span class="mx-0.5 h-8 w-px bg-slate-200" aria-hidden="true" />
            <button
              type="button"
              class="flex h-11 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50"
              :aria-label="t('workspace.saveNow')"
              :title="t('workspace.saveNow')"
              @click="saveNow(true)"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-5 w-5 shrink-0"
                :class="{ 'animate-pulse': saving }"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                <path d="M17 21v-8H7v8" />
                <path d="M7 3v5h8" />
              </svg>
            </button>
            <button
              type="button"
              class="flex h-11 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50"
              :aria-label="t('workspace.history')"
              :title="t('workspace.historyTitle')"
              @click="openLibrary"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-5 w-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M3 12a9 9 0 1 0 3-6.7" />
                <path d="M3 4v5h5" />
                <path d="M12 7v5l3 2" />
              </svg>
            </button>
          </template>
          <template v-if="props.mode !== 'dual-pane'">
            <span class="mx-0.5 h-8 w-px bg-slate-200" aria-hidden="true" />
            <button
              type="button"
              class="flex h-11 w-10 items-center justify-center rounded-xl text-base text-slate-600 transition hover:bg-brand-50"
              :aria-label="t('workspace.dualMode')"
              :title="t('workspace.dualMode')"
              @click="emit('toggle-dual')"
            >
              👥
            </button>
            <button
              v-if="!props.desktop"
              type="button"
              class="flex h-11 w-10 items-center justify-center rounded-xl text-base text-slate-600 transition hover:bg-brand-50"
              :aria-label="t('workspace.pip')"
              :title="t('workspace.pipTitle')"
              @click="emit('toggle-pip')"
            >
              🪟
            </button>
            <button
              type="button"
              class="flex h-11 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50"
              :aria-label="t('workspace.fullscreen')"
              :title="t('workspace.fullscreen')"
              @click="emit('toggle-fullscreen')"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-5 w-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                <path d="M3 16v3a2 2 0 0 0 2 2h3" />
                <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
              </svg>
            </button>
          </template>
          </template>
          <template v-if="props.desktop">
            <span class="mx-0.5 h-8 w-px bg-slate-200" aria-hidden="true" />
            <button
              type="button"
              class="flex h-11 w-10 items-center justify-center rounded-xl transition"
              :class="
                props.alwaysOnTop
                  ? 'bg-brand-50 text-brand-700'
                  : 'text-slate-600 hover:bg-brand-50'
              "
              :aria-pressed="props.alwaysOnTop"
              :aria-label="t('app.alwaysOnTop')"
              :title="t('app.alwaysOnTopTitle')"
              @click="emit('toggle-always-on-top')"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-5 w-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M12 17v5" />
                <path d="M9 10.8V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v6.8l2.6 2.6a1 1 0 0 1 .4.8V16H6v-1.8a1 1 0 0 1 .4-.8z" />
              </svg>
            </button>
            <button
              type="button"
              class="flex h-11 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-brand-50"
              :aria-label="t('app.minimize')"
              :title="t('app.minimizeTitle')"
              @click="emit('minimize-window')"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-5 w-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
              </svg>
            </button>
            <button
              type="button"
              class="flex h-11 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-red-50 hover:text-red-600"
              :aria-label="t('app.close')"
              :title="t('app.closeTitle')"
              @click="emit('close-app')"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-5 w-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </template>
        </div>
      </header>

      <WhiteboardToolbar
        :persistent="isPersistent"
        :transparent="props.transparent"
        :desktop="props.desktop"
        :click-through="props.clickThrough"
        @toggle-transparent="emit('toggle-transparent')"
        @toggle-click-through="emit('toggle-click-through')"
        @open-class-tool="classTool = $event"
        @open-library="openLibrary"
        @open-about="aboutOpen = true"
        @open-account="accountOpen = true"
        @document-imported="onDocumentImported"
        @image-selected="onImageSelected"
        @notify="notify"
      />

      <AboutPage :open="aboutOpen" @close="aboutOpen = false" />
      <AccountPanel
        v-if="isPersistent"
        :open="accountOpen"
        :active-profile-name="activeProfile?.name ?? null"
        :sync-error="cloudSyncError"
        @close="accountOpen = false"
        @sync-now="syncActiveBoard('manual')"
        @sync-enabled="onCloudSyncEnabled"
        @canva-import="onCanvaPagesImported"
        @notify="notify"
      />
      <ClassToolsOverlay :tool="classTool" @close="classTool = null" />
    </template>

    <div
      v-else
      class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-gradient-to-br from-brand-50 via-white to-sky-50 p-6 text-center"
    >
      <p class="font-display text-2xl font-bold text-brand-700">
        {{ t('app.workspaceTitle') }}
      </p>
      <p class="max-w-sm text-sm font-semibold text-slate-500">
        {{ t('app.loadingHint') }}
      </p>
    </div>

    <WhiteboardLibraryPanel
      :open="libraryOpen"
      :profile="activeProfile"
      :saves="saves"
      :active-save-id="currentSave?.id ?? null"
      :busy="busy"
      @close="closeLibrary"
      @open-save="openSaveFromLibrary"
      @new-save="addManualSave"
      @delete-save="deleteSaveFromLibrary"
      @switch-profile="switchProfileFromLibrary"
    />

    <WhiteboardProfilePicker
      :open="profilePickerOpen"
      :profiles="profiles"
      :active-profile-id="activeProfile?.id ?? null"
      :can-close="Boolean(activeProfile)"
      :busy="busy"
      @close="closeProfilePicker"
      @select="selectProfile"
      @create="handleCreateProfile"
      @delete="handleDeleteProfile"
    />

    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="-translate-y-2 opacity-0"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="-translate-y-2 opacity-0"
    >
      <div
        v-if="toast"
        class="pointer-events-none fixed left-1/2 top-20 z-[60] -translate-x-1/2 rounded-2xl px-4 py-2.5 text-sm font-bold text-white shadow-xl"
        :class="toast.tone === 'error' ? 'bg-red-600' : 'bg-emerald-600'"
        role="status"
        aria-live="polite"
      >
        {{ toast.message }}
      </div>
    </Transition>
  </div>
</template>

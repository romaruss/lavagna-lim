<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  completeCanvaAuth,
  disconnectCanva,
  hasCanvaToken,
  importCanvaDesignAsPages,
  isCanvaConfigured,
  listCanvaDesigns,
  startCanvaAuth,
  type CanvaDesignSummary,
} from '../canva';
import { useCloudStore } from '../cloudStore';
import { currentLocaleTag, t } from '../i18n';
import type { WhiteboardPage } from '../types';

const props = defineProps<{
  open: boolean;
  activeProfileName: string | null;
  syncError: string | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'sync-now'): void;
  (e: 'sync-enabled', enabled: boolean): void;
  (e: 'canva-import', pages: WhiteboardPage[]): void;
  (e: 'notify', message: string, tone: 'success' | 'error'): void;
}>();

const cloud = useCloudStore();

const authMode = ref<'signIn' | 'signUp'>('signIn');
const email = ref('');
const password = ref('');
const authBusy = ref(false);
const authError = ref('');
const authInfo = ref('');
const resetBusy = ref(false);
const syncToggleBusy = ref(false);
const deleteOpen = ref(false);
const deleteBusy = ref(false);
const deletePassword = ref('');
const deleteError = ref('');
const isGoogleAccount = computed(
  () => cloud.user?.providerIds.includes('google.com') ?? false,
);

const canvaConfigured = isCanvaConfigured();
const canvaConnected = ref(false);
const canvaConnecting = ref(false);
const canvaLoading = ref(false);
const canvaError = ref('');
const canvaWaiting = ref(false);
const canvaAuthUrl = ref('');
const canvaManualCode = ref('');
const canvaCompleting = ref(false);
const canvaDesigns = ref<CanvaDesignSummary[]>([]);
const canvaImportingId = ref<string | null>(null);
let canvaLoadedFor = '';
let canvaLoaded = false;

const formattedLastSync = computed(() => {
  if (!cloud.lastSyncAt) return '';
  try {
    return new Intl.DateTimeFormat(currentLocaleTag(), {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(cloud.lastSyncAt));
  } catch {
    return new Date(cloud.lastSyncAt).toLocaleString();
  }
});

function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code ?? '');
  }
  return '';
}

function authErrorMessage(error: unknown): string {
  const code = cloud.authErrorCode(error);
  if (code === 'email-already-in-use') return t('account.errorEmailInUse');
  if (code === 'invalid-email') return t('account.errorInvalidEmail');
  if (code === 'weak-password') return t('account.errorWeakPassword');
  if (
    code === 'invalid-credential' ||
    code === 'wrong-password' ||
    code === 'user-not-found' ||
    code === 'invalid-login-credentials'
  ) {
    return t('account.errorWrongCredentials');
  }
  if (code === 'too-many-requests') return t('account.errorTooMany');
  if (code === 'network-request-failed') return t('account.errorNetwork');
  if (code === 'popup-closed-by-user' || code === 'cancelled-popup-request') {
    return t('account.errorGoogleCancelled');
  }
  if (code === 'account-exists-with-different-credential') {
    return t('account.errorGoogleAccountExists');
  }
  if (code === 'operation-not-allowed') return t('account.errorGoogleNotEnabled');
  return t('account.errorGeneric');
}

function deleteErrorMessage(error: unknown): string {
  const code = cloud.authErrorCode(error) || errorCode(error);
  if (code === 'requires-recent-login') return t('account.deleteRecentLogin');
  if (code === 'password-required') return t('account.deletePasswordRequired');
  if (
    code === 'wrong-password' ||
    code === 'invalid-credential' ||
    code === 'user-not-found'
  ) {
    return t('account.errorWrongCredentials');
  }
  if (code === 'popup-closed-by-user' || code === 'cancelled-popup-request') {
    return t('account.errorGoogleCancelled');
  }
  if (code === 'too-many-requests') return t('account.errorTooMany');
  if (code === 'network-request-failed') return t('account.errorNetwork');
  return t('account.deleteFailed');
}

function canvaErrorMessage(error: unknown, fallbackKey: 'canvaAuthFailed' | 'canvaLoadFailed' | 'canvaImportFailed'): string {
  const code = errorCode(error);
  if (code === 'canva/not-configured' || code === 'canva/storage') {
    return t('account.canvaNotConfigured');
  }
  if (code === 'canva/network') return t('account.errorNetwork');
  if (code === 'canva/rate-limited') return t('account.errorTooMany');
  if (
    code === 'canva/auth-required' ||
    code === 'canva/unauthorized' ||
    code === 'canva/state' ||
    code === 'canva/no-pending' ||
    code === 'canva/missing-code' ||
    code === 'canva/auth-failed'
  ) {
    return t('account.canvaAuthFailed');
  }
  return t(`account.${fallbackKey}`);
}

async function submitAuth(): Promise<void> {
  if (authBusy.value) return;
  authError.value = '';
  authInfo.value = '';
  const normalizedEmail = email.value.trim();
  if (!normalizedEmail) {
    authError.value = t('account.errorInvalidEmail');
    return;
  }
  if (!password.value) {
    authError.value = t('account.errorGeneric');
    return;
  }
  authBusy.value = true;
  try {
    if (authMode.value === 'signIn') {
      await cloud.signIn(normalizedEmail, password.value);
    } else {
      await cloud.signUp(normalizedEmail, password.value);
    }
    password.value = '';
  } catch (error) {
    authError.value = authErrorMessage(error);
  } finally {
    authBusy.value = false;
  }
}

async function signInGoogle(): Promise<void> {
  if (authBusy.value) return;
  authError.value = '';
  authInfo.value = '';
  authBusy.value = true;
  try {
    await cloud.signInGoogle();
    password.value = '';
  } catch (error) {
    authError.value = authErrorMessage(error);
  } finally {
    authBusy.value = false;
  }
}

async function resetPassword(): Promise<void> {
  if (resetBusy.value) return;
  authError.value = '';
  authInfo.value = '';
  const normalizedEmail = email.value.trim();
  if (!normalizedEmail) {
    authError.value = t('account.errorInvalidEmail');
    return;
  }
  resetBusy.value = true;
  try {
    await cloud.resetPassword(normalizedEmail);
    authInfo.value = t('account.resetSent');
  } catch (error) {
    authError.value = authErrorMessage(error) === t('account.errorGeneric')
      ? t('account.errorReset')
      : authErrorMessage(error);
  } finally {
    resetBusy.value = false;
  }
}

async function signOut(): Promise<void> {
  const uid = cloud.user?.uid;
  if (uid) disconnectCanva(uid);
  canvaReset();
  deleteOpen.value = false;
  deletePassword.value = '';
  deleteError.value = '';
  try {
    await cloud.signOutUser();
  } catch {
    authError.value = t('account.errorGeneric');
  }
}

async function deleteAccount(): Promise<void> {
  const uid = cloud.user?.uid;
  if (!uid || deleteBusy.value) return;
  deleteError.value = '';
  if (!isGoogleAccount.value && !deletePassword.value) {
    deleteError.value = t('account.deletePasswordRequired');
    return;
  }
  deleteBusy.value = true;
  try {
    disconnectCanva(uid);
    await cloud.deleteAccount(isGoogleAccount.value ? undefined : deletePassword.value);
    canvaReset();
    deleteOpen.value = false;
    deletePassword.value = '';
    emit('notify', t('account.deleted'), 'success');
  } catch (error) {
    deleteError.value = deleteErrorMessage(error);
  } finally {
    deleteBusy.value = false;
  }
}

function switchAuthMode(mode: 'signIn' | 'signUp'): void {
  authMode.value = mode;
  authError.value = '';
  authInfo.value = '';
}

async function toggleSync(): Promise<void> {
  if (syncToggleBusy.value || !cloud.user) return;
  const next = !cloud.syncEnabled;
  syncToggleBusy.value = true;
  try {
    await cloud.setSyncEnabled(next);
    emit('sync-enabled', next);
    emit(
      'notify',
      t(next ? 'account.cloudOn' : 'account.cloudOff'),
      'success',
    );
  } catch {
    emit('notify', t('account.syncFailed'), 'error');
  } finally {
    syncToggleBusy.value = false;
  }
}

function canvaReset(): void {
  canvaConnected.value = false;
  canvaConnecting.value = false;
  canvaLoading.value = false;
  canvaError.value = '';
  canvaWaiting.value = false;
  canvaAuthUrl.value = '';
  canvaManualCode.value = '';
  canvaCompleting.value = false;
  canvaDesigns.value = [];
  canvaImportingId.value = null;
  canvaLoadedFor = '';
  canvaLoaded = false;
}

function refreshCanvaConnection(): void {
  const uid = cloud.user?.uid;
  const connected = Boolean(uid && hasCanvaToken(uid));
  canvaConnected.value = connected;
  if (!connected) {
    canvaDesigns.value = [];
    canvaLoadedFor = '';
    canvaLoaded = false;
  }
}

async function loadCanvaDesigns(force = false): Promise<void> {
  const uid = cloud.user?.uid;
  if (!uid || !canvaConnected.value || canvaLoading.value) return;
  if (!force && canvaLoaded && canvaLoadedFor === uid) return;
  canvaLoading.value = true;
  canvaError.value = '';
  try {
    const result = await listCanvaDesigns(uid);
    canvaDesigns.value = result.items;
    canvaLoaded = true;
    canvaLoadedFor = uid;
  } catch (error) {
    canvaError.value = canvaErrorMessage(error, 'canvaLoadFailed');
    if (
      errorCode(error) === 'canva/auth-required' ||
      errorCode(error) === 'canva/unauthorized'
    ) {
      canvaConnected.value = false;
    }
  } finally {
    canvaLoading.value = false;
  }
}

async function finishCanvaAuth(code: string, state?: string): Promise<void> {
  const uid = cloud.user?.uid;
  if (!uid || canvaCompleting.value) return;
  canvaCompleting.value = true;
  canvaError.value = '';
  try {
    await completeCanvaAuth(uid, code, state);
    canvaConnected.value = true;
    canvaWaiting.value = false;
    canvaAuthUrl.value = '';
    canvaManualCode.value = '';
    canvaLoaded = false;
    canvaLoadedFor = '';
    emit('notify', t('account.canvaConnected'), 'success');
    await loadCanvaDesigns(true);
  } catch (error) {
    canvaError.value = canvaErrorMessage(error, 'canvaAuthFailed');
    emit('notify', canvaError.value, 'error');
  } finally {
    canvaCompleting.value = false;
  }
}

async function connectCanva(): Promise<void> {
  const uid = cloud.user?.uid;
  if (!uid || canvaConnecting.value) return;
  canvaError.value = '';
  if (!canvaConfigured) {
    canvaError.value = t('account.canvaNotConfigured');
    return;
  }
  canvaConnecting.value = true;
  let popup: Window | null = null;
  try {
    popup = window.open(
      'about:blank',
      'limee-canva-auth',
      'popup=yes,width=540,height=760',
    );
  } catch {
    popup = null;
  }
  try {
    const auth = await startCanvaAuth(uid);
    canvaAuthUrl.value = auth.authUrl;
    canvaWaiting.value = true;
    canvaManualCode.value = '';
    if (popup && !popup.closed) {
      popup.location.href = auth.authUrl;
    } else {
      try {
        popup = window.open(
          auth.authUrl,
          'limee-canva-auth',
          'popup=yes,width=540,height=760',
        );
      } catch {
        // Il link di fallback resta visibile nel pannello.
      }
    }
  } catch (error) {
    if (popup && !popup.closed) popup.close();
    canvaError.value = canvaErrorMessage(error, 'canvaAuthFailed');
  } finally {
    canvaConnecting.value = false;
  }
}

async function completeManualCanva(): Promise<void> {
  if (!canvaManualCode.value.trim()) {
    canvaError.value = t('account.canvaAuthFailed');
    return;
  }
  await finishCanvaAuth(canvaManualCode.value);
}

function disconnect(): void {
  const uid = cloud.user?.uid;
  if (uid) disconnectCanva(uid);
  canvaReset();
  emit('notify', t('account.canvaDisconnected'), 'success');
}

async function importDesign(design: CanvaDesignSummary): Promise<void> {
  const uid = cloud.user?.uid;
  if (!uid || canvaImportingId.value) return;
  if (!window.confirm(t('account.canvaImportConfirm', { title: design.title }))) {
    return;
  }
  canvaImportingId.value = design.id;
  canvaError.value = '';
  try {
    const pages = await importCanvaDesignAsPages(uid, design.id);
    emit('canva-import', pages);
  } catch (error) {
    canvaError.value = canvaErrorMessage(error, 'canvaImportFailed');
    if (
      errorCode(error) === 'canva/auth-required' ||
      errorCode(error) === 'canva/unauthorized'
    ) {
      canvaConnected.value = false;
    }
    emit('notify', canvaError.value, 'error');
  } finally {
    canvaImportingId.value = null;
  }
}

function onMessage(event: MessageEvent): void {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  const payload = data as { type?: unknown; code?: unknown; state?: unknown };
  if (payload.type !== 'limee-canva-callback') return;
  if (typeof payload.code !== 'string' || !payload.code) return;
  if (typeof payload.state !== 'string' || !payload.state) return;
  void finishCanvaAuth(payload.code, payload.state);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open) {
    event.preventDefault();
    emit('close');
  }
}

watch(
  () => cloud.user?.uid,
  () => {
    authError.value = '';
    authInfo.value = '';
    authMode.value = 'signIn';
    email.value = '';
    password.value = '';
    deleteOpen.value = false;
    deletePassword.value = '';
    deleteError.value = '';
    deleteBusy.value = false;
    canvaReset();
    refreshCanvaConnection();
    if (props.open && cloud.user) void loadCanvaDesigns();
  },
);

watch(
  () => props.open,
  (open) => {
    if (!open) {
      authError.value = '';
      authInfo.value = '';
      deleteOpen.value = false;
      deletePassword.value = '';
      deleteError.value = '';
      return;
    }
    refreshCanvaConnection();
    if (cloud.user && canvaConnected.value) void loadCanvaDesigns();
  },
);

onMounted(() => {
  cloud.start();
  refreshCanvaConnection();
  window.addEventListener('message', onMessage);
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('message', onMessage);
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <Transition name="fade">
    <div
      v-if="props.open"
      class="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm"
      @click.self="emit('close')"
    >
      <div
        class="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/80 bg-white p-5 shadow-2xl sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-title"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3">
            <span
              class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-2xl"
              aria-hidden="true"
            >
              👤
            </span>
            <div>
              <p class="text-[11px] font-bold uppercase tracking-wider text-brand-600">
                {{ t('account.eyebrow') }}
              </p>
              <h2 id="account-title" class="font-display text-2xl font-bold text-brand-700">
                {{ t('account.title') }}
              </h2>
            </div>
          </div>
          <button
            type="button"
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-lg font-bold text-slate-600 transition hover:bg-slate-200"
            :aria-label="t('account.closeAria')"
            @click="emit('close')"
          >
            ×
          </button>
        </div>

        <div
          v-if="!cloud.configured"
          class="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-relaxed text-amber-800"
          role="alert"
        >
          {{ t('account.notConfigured') }}
        </div>

        <div
          v-else-if="!cloud.ready"
          class="mt-5 rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-500"
        >
          {{ t('account.pleaseWait') }}
        </div>

        <template v-else-if="!cloud.user">
          <p class="mt-4 rounded-2xl bg-brand-50/70 p-3 text-sm font-semibold leading-relaxed text-slate-600">
            {{ t('account.features') }}
          </p>

          <button
            type="button"
            class="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            :disabled="authBusy"
            @click="signInGoogle"
          >
            <svg class="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l3.66-2.84z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06L5.84 9.9C6.71 7.31 9.14 5.38 12 5.38z"
              />
            </svg>
            {{ authBusy ? t('account.pleaseWait') : t('account.continueWithGoogle') }}
          </button>

          <div class="my-4 flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <span class="h-px flex-1 bg-slate-200"></span>
            {{ t('account.orDivider') }}
            <span class="h-px flex-1 bg-slate-200"></span>
          </div>

          <div class="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1">
            <button
              type="button"
              class="min-h-10 rounded-xl px-3 text-sm font-bold transition"
              :class="
                authMode === 'signIn'
                  ? 'bg-white text-brand-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-800'
              "
              :aria-pressed="authMode === 'signIn'"
              @click="switchAuthMode('signIn')"
            >
              {{ t('account.signIn') }}
            </button>
            <button
              type="button"
              class="min-h-10 rounded-xl px-3 text-sm font-bold transition"
              :class="
                authMode === 'signUp'
                  ? 'bg-white text-brand-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-800'
              "
              :aria-pressed="authMode === 'signUp'"
              @click="switchAuthMode('signUp')"
            >
              {{ t('account.signUp') }}
            </button>
          </div>

          <p
            v-if="authError"
            class="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700"
            role="alert"
          >
            {{ authError }}
          </p>
          <p
            v-if="authInfo"
            class="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700"
            role="status"
          >
            {{ authInfo }}
          </p>

          <form class="mt-4 grid gap-3" @submit.prevent="submitAuth">
            <label class="grid gap-1.5 text-xs font-bold text-slate-600">
              {{ t('account.email') }}
              <input
                v-model="email"
                type="email"
                autocomplete="email"
                required
                class="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              />
            </label>
            <label class="grid gap-1.5 text-xs font-bold text-slate-600">
              {{ t('account.password') }}
              <input
                v-model="password"
                type="password"
                :autocomplete="authMode === 'signUp' ? 'new-password' : 'current-password'"
                :minlength="authMode === 'signUp' ? 6 : undefined"
                required
                class="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              />
            </label>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                class="min-h-10 rounded-xl px-3 text-xs font-bold text-brand-700 transition hover:bg-brand-50 disabled:opacity-50"
                :disabled="resetBusy || authBusy"
                @click="resetPassword"
              >
                {{ t('account.forgotPassword') }}
              </button>
              <button
                type="submit"
                class="min-h-11 rounded-xl bg-brand-600 px-5 text-sm font-bold text-white transition hover:bg-brand-700 disabled:opacity-50"
                :disabled="authBusy"
              >
                {{
                  authBusy
                    ? t('account.pleaseWait')
                    : authMode === 'signUp'
                      ? t('account.submitSignUp')
                      : t('account.submitSignIn')
                }}
              </button>
            </div>
          </form>
        </template>

        <template v-else>
          <div class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3">
            <div class="min-w-0">
              <p class="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                {{ t('account.signedInAs', { email: cloud.user.email ?? '' }) }}
              </p>
            </div>
            <button
              type="button"
              class="min-h-10 rounded-xl bg-white px-4 text-xs font-bold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-100"
              @click="signOut"
            >
              {{ t('account.signOut') }}
            </button>
          </div>

          <section class="mt-5 rounded-2xl border border-brand-100 bg-brand-50/50 p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 class="font-display text-lg font-bold text-brand-700">
                  {{ t('account.cloudTitle') }}
                </h3>
                <p class="mt-1 text-xs font-semibold leading-relaxed text-slate-600">
                  {{ t('account.cloudHint') }}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                :aria-checked="cloud.syncEnabled"
                :aria-label="t('account.cloudToggle')"
                :disabled="syncToggleBusy || !props.activeProfileName"
                class="relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition disabled:opacity-40"
                :class="cloud.syncEnabled ? 'bg-brand-600' : 'bg-slate-300'"
                @click="toggleSync"
              >
                <span
                  class="inline-block h-6 w-6 rounded-full bg-white shadow transition"
                  :class="cloud.syncEnabled ? 'translate-x-7' : 'translate-x-1'"
                />
              </button>
            </div>
            <p class="mt-2 text-xs font-bold text-slate-500">
              {{ t('account.cloudToggle') }}
            </p>
            <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p class="text-[11px] font-semibold text-slate-500">
                {{
                  formattedLastSync
                    ? t('account.lastSync', { time: formattedLastSync })
                    : t('account.neverSynced')
                }}
              </p>
              <button
                type="button"
                class="min-h-10 rounded-xl bg-white px-4 text-xs font-bold text-brand-700 ring-1 ring-brand-200 transition hover:bg-brand-50 disabled:opacity-50"
                :disabled="!cloud.syncEnabled || cloud.syncing || !props.activeProfileName"
                @click="emit('sync-now')"
              >
                {{ cloud.syncing ? t('account.syncing') : t('account.syncNow') }}
              </button>
            </div>
            <p
              v-if="props.syncError"
              class="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700"
              role="alert"
            >
              {{ props.syncError }}
            </p>
          </section>

          <section class="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 class="font-display text-lg font-bold text-brand-700">
                  {{ t('account.canvaTitle') }}
                </h3>
                <p class="mt-1 text-xs font-semibold leading-relaxed text-slate-600">
                  {{ t('account.canvaHint') }}
                </p>
              </div>
              <button
                v-if="canvaConnected"
                type="button"
                class="min-h-10 rounded-xl bg-white px-3 text-xs font-bold text-red-600 ring-1 ring-red-200 transition hover:bg-red-50"
                @click="disconnect"
              >
                {{ t('account.canvaDisconnect') }}
              </button>
            </div>

            <p
              v-if="canvaError"
              class="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700"
              role="alert"
            >
              {{ canvaError }}
            </p>

            <div v-if="!canvaConnected" class="mt-4 grid gap-3">
              <button
                type="button"
                class="min-h-11 justify-self-start rounded-xl bg-brand-600 px-5 text-sm font-bold text-white transition hover:bg-brand-700 disabled:opacity-50"
                :disabled="canvaConnecting || canvaCompleting"
                @click="connectCanva"
              >
                {{ canvaConnecting ? t('account.pleaseWait') : t('account.canvaConnect') }}
              </button>

              <div
                v-if="canvaWaiting"
                class="rounded-2xl bg-slate-50 p-3 text-xs font-semibold text-slate-600"
              >
                <p class="font-bold text-slate-700">{{ t('account.canvaWaiting') }}</p>
                <a
                  v-if="canvaAuthUrl"
                  :href="canvaAuthUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="mt-2 inline-flex text-brand-700 underline underline-offset-2"
                >
                  {{ t('account.canvaOpen') }}
                </a>
                <p class="mt-3">{{ t('account.canvaManual') }}</p>
                <div class="mt-2 flex flex-wrap gap-2">
                  <input
                    v-model="canvaManualCode"
                    type="text"
                    class="min-h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                    :placeholder="t('account.canvaCodePlaceholder')"
                    :aria-label="t('account.canvaCodePlaceholder')"
                  />
                  <button
                    type="button"
                    class="min-h-10 rounded-xl bg-slate-700 px-4 text-xs font-bold text-white transition hover:bg-slate-800 disabled:opacity-50"
                    :disabled="canvaCompleting || !canvaManualCode.trim()"
                    @click="completeManualCanva"
                  >
                    {{ canvaCompleting ? t('account.pleaseWait') : t('account.canvaComplete') }}
                  </button>
                </div>
              </div>
            </div>

            <div v-else class="mt-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="text-xs font-bold text-emerald-700">
                  ✓ {{ t('account.canvaConnected') }}
                </p>
                <button
                  type="button"
                  class="min-h-9 rounded-xl bg-slate-100 px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-50"
                  :disabled="canvaLoading"
                  @click="loadCanvaDesigns(true)"
                >
                  {{ canvaLoading ? t('account.pleaseWait') : t('account.canvaRefresh') }}
                </button>
              </div>

              <p
                v-if="!canvaLoading && !canvaError && canvaLoaded && !canvaDesigns.length"
                class="mt-4 rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-500"
              >
                {{ t('account.canvaNoDesigns') }}
              </p>

              <div v-if="canvaDesigns.length" class="mt-3 grid max-h-72 gap-2 overflow-y-auto pr-1">
                <article
                  v-for="design in canvaDesigns"
                  :key="design.id"
                  class="flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-2"
                >
                  <div class="h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-200">
                    <img
                      v-if="design.thumbnailUrl"
                      :src="design.thumbnailUrl"
                      alt=""
                      class="h-full w-full object-cover"
                      loading="lazy"
                      referrerpolicy="no-referrer"
                    />
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-bold text-slate-800">
                      {{ design.title || t('account.canvaDesignTitle') }}
                    </p>
                    <p class="mt-0.5 text-[11px] font-semibold text-slate-500">
                      {{ t('account.canvaPageCount', { count: design.pageCount }) }}
                    </p>
                  </div>
                  <button
                    type="button"
                    class="min-h-10 shrink-0 rounded-xl bg-brand-600 px-3 text-xs font-bold text-white transition hover:bg-brand-700 disabled:opacity-50"
                    :disabled="Boolean(canvaImportingId)"
                    @click="importDesign(design)"
                  >
                    {{
                      canvaImportingId === design.id
                        ? t('account.canvaImporting')
                        : t('account.canvaImport')
                    }}
                  </button>
                </article>
              </div>
            </div>
          </section>

          <section class="mt-4 rounded-2xl border border-red-100 bg-red-50/40 p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 class="font-display text-lg font-bold text-red-700">
                  {{ t('account.deleteTitle') }}
                </h3>
                <p class="mt-1 text-xs font-semibold leading-relaxed text-slate-600">
                  {{ t('account.deleteHint') }}
                </p>
              </div>
              <button
                v-if="!deleteOpen"
                type="button"
                class="min-h-10 rounded-xl bg-white px-3 text-xs font-bold text-red-600 ring-1 ring-red-200 transition hover:bg-red-50"
                @click="deleteOpen = true"
              >
                {{ t('account.deleteTitle') }}
              </button>
            </div>

            <div v-if="deleteOpen" class="mt-3 grid gap-3">
              <p class="rounded-xl bg-white/80 px-3 py-2 text-xs font-semibold leading-relaxed text-red-700">
                {{ t('account.deleteWarning') }}
              </p>
              <label
                v-if="!isGoogleAccount"
                class="grid gap-1.5 text-xs font-bold text-slate-600"
              >
                {{ t('account.deletePassword') }}
                <input
                  v-model="deletePassword"
                  type="password"
                  autocomplete="current-password"
                  class="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 outline-none transition focus:border-red-400 focus:ring-2 focus:ring-red-100"
                />
              </label>
              <p
                v-if="deleteError"
                class="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700"
                role="alert"
              >
                {{ deleteError }}
              </p>
              <div class="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  class="min-h-10 rounded-xl bg-white px-4 text-xs font-bold text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-50 disabled:opacity-50"
                  :disabled="deleteBusy"
                  @click="deleteOpen = false"
                >
                  {{ t('account.deleteCancel') }}
                </button>
                <button
                  type="button"
                  class="min-h-10 rounded-xl bg-red-600 px-4 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-50"
                  :disabled="deleteBusy"
                  @click="deleteAccount"
                >
                  {{ deleteBusy ? t('account.deleting') : t('account.deleteConfirm') }}
                </button>
              </div>
            </div>
          </section>
        </template>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}
.fade-leave-active {
  pointer-events: none;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>

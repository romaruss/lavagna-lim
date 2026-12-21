import {
  DEFAULT_WHITEBOARD_SETTINGS,
  createId,
} from './constants';
import { currentLocaleTag, t } from './i18n';
import { normalizeDocument } from './storage';
import type {
  SaveKind,
  ShapeKind,
  TextFont,
  WhiteboardDocument,
  WhiteboardProfile,
  WhiteboardSaveSummary,
  WhiteboardSettings,
} from './types';

const DB_NAME = 'lavagna-interattiva';
const DB_VERSION = 2;
const PROFILES_STORE = 'profiles';
const SAVES_STORE = 'saves';
const SAVE_DOCUMENTS_STORE = 'saveDocuments';
const PREFERENCES_STORE = 'preferences';
const META_STORE = 'meta';
const LEGACY_DOCUMENTS_STORE = 'documents';
const LEGACY_CURRENT_KEY = 'current';
const LEGACY_MIGRATION_KEY = 'legacyMigration';

let databasePromise: Promise<IDBDatabase> | null = null;

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isShapeKind(value: unknown): value is ShapeKind {
  return (
    value === 'line' ||
    value === 'arrow' ||
    value === 'rect' ||
    value === 'ellipse' ||
    value === 'triangle'
  );
}

function isTextFont(value: unknown): value is TextFont {
  return value === 'print' || value === 'uppercase' || value === 'serif' || value === 'hand';
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' && value ? value : fallback;
}

function numberValue(value: unknown, fallback: number, min = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, value)
    : fallback;
}

function normalizeSettings(raw: unknown): WhiteboardSettings {
  const defaults = { ...DEFAULT_WHITEBOARD_SETTINGS };
  if (!isRecord(raw)) return defaults;
  return {
    penColor: stringValue(raw.penColor, defaults.penColor),
    penWidth: numberValue(raw.penWidth, defaults.penWidth, 0.5),
    highlighterColor: stringValue(raw.highlighterColor, defaults.highlighterColor),
    highlighterWidth: numberValue(
      raw.highlighterWidth,
      defaults.highlighterWidth,
      1,
    ),
    eraserSize: numberValue(raw.eraserSize, defaults.eraserSize, 1),
    shapeKind: isShapeKind(raw.shapeKind) ? raw.shapeKind : defaults.shapeKind,
    shapeColor: stringValue(raw.shapeColor, defaults.shapeColor),
    shapeFill:
      typeof raw.shapeFill === 'boolean' ? raw.shapeFill : defaults.shapeFill,
    shapeFillColor: stringValue(raw.shapeFillColor, defaults.shapeFillColor),
    shapeStrokeWidth: numberValue(
      raw.shapeStrokeWidth,
      defaults.shapeStrokeWidth,
      0.5,
    ),
    textColor: stringValue(raw.textColor, defaults.textColor),
    textSize: numberValue(raw.textSize, defaults.textSize, 8),
    textFont: isTextFont(raw.textFont) ? raw.textFont : defaults.textFont,
  };
}

function normalizeProfile(raw: unknown): WhiteboardProfile | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') {
    return null;
  }
  return {
    id: raw.id,
    name: raw.name,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    lastActiveDate: typeof raw.lastActiveDate === 'string' ? raw.lastActiveDate : null,
    lastActiveSaveId:
      typeof raw.lastActiveSaveId === 'string' ? raw.lastActiveSaveId : null,
  };
}

function normalizeSaveSummary(raw: unknown): WhiteboardSaveSummary | null {
  if (
    !isRecord(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.profileId !== 'string' ||
    typeof raw.dateKey !== 'string'
  ) {
    return null;
  }
  return {
    id: raw.id,
    profileId: raw.profileId,
    dateKey: raw.dateKey,
    kind: raw.kind === 'manual' ? 'manual' : 'daily',
    title: typeof raw.title === 'string' ? raw.title : defaultSaveTitle(raw.dateKey),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    pageCount: Math.max(0, numberValue(raw.pageCount, 0)),
    objectCount: Math.max(0, numberValue(raw.objectCount, 0)),
  };
}

export function localDayKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDayKey(dayKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDayLabel(dayKey: string): string {
  const date = parseDayKey(dayKey);
  if (!date) return dayKey;
  return new Intl.DateTimeFormat(currentLocaleTag(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function defaultSaveTitle(dayKey: string): string {
  return t('library.saveTitle', { date: formatDayLabel(dayKey) });
}

export function formatDayHeading(dayKey: string, now = new Date()): string {
  if (dayKey === localDayKey(now)) return t('library.today');
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey === localDayKey(yesterday)) return t('library.yesterday');
  const date = parseDayKey(dayKey);
  if (!date) return dayKey;
  const formatted = new Intl.DateTimeFormat(currentLocaleTag(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function buildLegacyProfile(
  transaction: IDBTransaction,
  document: WhiteboardDocument,
): void {
  const now = new Date();
  const nowIso = now.toISOString();
  const dayKey = localDayKey(now);
  const profileId = createId('profile');
  const saveId = createId('save');
  const profile: WhiteboardProfile = {
    id: profileId,
    name: t('library.defaultProfileName'),
    createdAt: nowIso,
    updatedAt: nowIso,
    lastActiveDate: dayKey,
    lastActiveSaveId: saveId,
  };
  const save: WhiteboardSaveSummary = {
    id: saveId,
    profileId,
    dateKey: dayKey,
    kind: 'daily',
    title: defaultSaveTitle(dayKey),
    createdAt: nowIso,
    updatedAt: nowIso,
    pageCount: document.pages.length,
    objectCount: document.pages.reduce((total, page) => total + page.objects.length, 0),
  };
  transaction.objectStore(PROFILES_STORE).put(profile);
  transaction.objectStore(SAVES_STORE).put(save);
  transaction.objectStore(SAVE_DOCUMENTS_STORE).put(cloneJson(document), saveId);
  transaction
    .objectStore(PREFERENCES_STORE)
    .put({ ...DEFAULT_WHITEBOARD_SETTINGS }, profileId);
}

function upgradeDatabase(
  database: IDBDatabase,
  transaction: IDBTransaction,
): void {
  if (!database.objectStoreNames.contains(PROFILES_STORE)) {
    database.createObjectStore(PROFILES_STORE, { keyPath: 'id' });
  }
  if (!database.objectStoreNames.contains(SAVES_STORE)) {
    const saves = database.createObjectStore(SAVES_STORE, { keyPath: 'id' });
    saves.createIndex('profileId', 'profileId', { unique: false });
  }
  if (!database.objectStoreNames.contains(SAVE_DOCUMENTS_STORE)) {
    database.createObjectStore(SAVE_DOCUMENTS_STORE);
  }
  if (!database.objectStoreNames.contains(PREFERENCES_STORE)) {
    database.createObjectStore(PREFERENCES_STORE);
  }
  if (!database.objectStoreNames.contains(META_STORE)) {
    database.createObjectStore(META_STORE);
  }

  if (!database.objectStoreNames.contains(LEGACY_DOCUMENTS_STORE)) return;

  const legacyRequest = transaction
    .objectStore(LEGACY_DOCUMENTS_STORE)
    .get(LEGACY_CURRENT_KEY);
  legacyRequest.onsuccess = () => {
    const document = normalizeDocument(legacyRequest.result);
    if (document) buildLegacyProfile(transaction, document);
    transaction.objectStore(META_STORE).put(
      {
        migratedAt: new Date().toISOString(),
        foundDocument: Boolean(document),
      },
      LEGACY_MIGRATION_KEY,
    );
  };
  legacyRequest.onerror = (event) => {
    event.preventDefault();
  };
}

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      upgradeDatabase(request.result, request.transaction as IDBTransaction);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error(t('errors.indexedDbUnavailable')));
    request.onblocked = () => reject(new Error(t('errors.localStoreBusy')));
  })
    .then((database) => {
      database.onversionchange = () => {
        database.close();
        databasePromise = null;
      };
      return database;
    })
    .catch((error: unknown) => {
      databasePromise = null;
      throw error;
    });
  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error(t('errors.readFailed')));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error(t('errors.operationFailed')));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error(t('errors.operationCancelled')));
  });
}

async function readValue<T>(
  storeName: string,
  key: IDBValidKey,
): Promise<T | undefined> {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, 'readonly');
  return requestResult(transaction.objectStore(storeName).get(key) as IDBRequest<T | undefined>);
}

async function readAll<T>(storeName: string): Promise<T[]> {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, 'readonly');
  return requestResult(transaction.objectStore(storeName).getAll() as IDBRequest<T[]>);
}

async function readProfile(profileId: string): Promise<WhiteboardProfile | null> {
  return normalizeProfile(await readValue<unknown>(PROFILES_STORE, profileId));
}

async function readSaveSummary(saveId: string): Promise<WhiteboardSaveSummary | null> {
  return normalizeSaveSummary(await readValue<unknown>(SAVES_STORE, saveId));
}

export async function listProfiles(): Promise<WhiteboardProfile[]> {
  const rawProfiles = await readAll<unknown>(PROFILES_STORE);
  return rawProfiles
    .map(normalizeProfile)
    .filter((profile): profile is WhiteboardProfile => Boolean(profile))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

export async function createProfile(name: string): Promise<WhiteboardProfile> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error(t('library.profileNameRequired'));
  const nowIso = new Date().toISOString();
  const profile: WhiteboardProfile = {
    id: createId('profile'),
    name: trimmed,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastActiveDate: null,
    lastActiveSaveId: null,
  };
  const database = await openDatabase();
  const transaction = database.transaction(
    [PROFILES_STORE, PREFERENCES_STORE],
    'readwrite',
  );
  const done = transactionDone(transaction);
  transaction.objectStore(PROFILES_STORE).put(profile);
  transaction
    .objectStore(PREFERENCES_STORE)
    .put({ ...DEFAULT_WHITEBOARD_SETTINGS }, profile.id);
  await done;
  return profile;
}

export async function deleteProfile(profileId: string): Promise<void> {
  const saves = await listSaveSummaries(profileId);
  const database = await openDatabase();
  const transaction = database.transaction(
    [PROFILES_STORE, SAVES_STORE, SAVE_DOCUMENTS_STORE, PREFERENCES_STORE],
    'readwrite',
  );
  const done = transactionDone(transaction);
  transaction.objectStore(PROFILES_STORE).delete(profileId);
  transaction.objectStore(PREFERENCES_STORE).delete(profileId);
  const savesStore = transaction.objectStore(SAVES_STORE);
  const documentsStore = transaction.objectStore(SAVE_DOCUMENTS_STORE);
  for (const save of saves) {
    savesStore.delete(save.id);
    documentsStore.delete(save.id);
  }
  await done;
}

export async function updateProfileActivity(
  profileId: string,
  dateKey: string,
  saveId: string,
): Promise<WhiteboardProfile> {
  const profile = await readProfile(profileId);
  if (!profile) throw new Error(t('library.profileNotFound'));
  if (profile.lastActiveDate === dateKey && profile.lastActiveSaveId === saveId) {
    return profile;
  }
  const updated: WhiteboardProfile = {
    ...profile,
    lastActiveDate: dateKey,
    lastActiveSaveId: saveId,
  };
  const database = await openDatabase();
  const transaction = database.transaction(PROFILES_STORE, 'readwrite');
  const done = transactionDone(transaction);
  transaction.objectStore(PROFILES_STORE).put(updated);
  await done;
  return updated;
}

export async function loadProfileSettings(
  profileId: string,
): Promise<WhiteboardSettings> {
  const raw = await readValue<unknown>(PREFERENCES_STORE, profileId);
  return normalizeSettings(raw);
}

export async function saveProfileSettings(
  profileId: string,
  settings: WhiteboardSettings,
): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(PREFERENCES_STORE, 'readwrite');
  const done = transactionDone(transaction);
  transaction.objectStore(PREFERENCES_STORE).put(cloneJson(settings), profileId);
  await done;
}

export async function listSaveSummaries(
  profileId: string,
): Promise<WhiteboardSaveSummary[]> {
  const database = await openDatabase();
  const transaction = database.transaction(SAVES_STORE, 'readonly');
  const request = transaction
    .objectStore(SAVES_STORE)
    .index('profileId')
    .getAll(profileId);
  const rawSaves = await requestResult(request as IDBRequest<unknown[]>);
  return rawSaves
    .map(normalizeSaveSummary)
    .filter((save): save is WhiteboardSaveSummary => Boolean(save))
    .sort(
      (left, right) =>
        right.dateKey.localeCompare(left.dateKey) ||
        right.createdAt.localeCompare(left.createdAt),
    );
}

function countObjects(document: WhiteboardDocument): number {
  return document.pages.reduce((total, page) => total + page.objects.length, 0);
}

function nextSaveTitle(
  saves: WhiteboardSaveSummary[],
  dayKey: string,
  kind: SaveKind,
): string {
  const base = defaultSaveTitle(dayKey);
  const titles = new Set(
    saves.filter((save) => save.dateKey === dayKey).map((save) => save.title),
  );
  if (kind === 'daily' && !titles.has(base)) return base;
  let index = 2;
  while (titles.has(`${base} (${index})`)) index += 1;
  return `${base} (${index})`;
}

export async function createSaveRecord(
  profileId: string,
  kind: SaveKind,
  document: WhiteboardDocument,
  options: { dateKey?: string; title?: string } = {},
): Promise<WhiteboardSaveSummary> {
  const dateKey = options.dateKey ?? localDayKey();
  const existingSaves = await listSaveSummaries(profileId);
  const nowIso = new Date().toISOString();
  const save: WhiteboardSaveSummary = {
    id: createId('save'),
    profileId,
    dateKey,
    kind,
    title: options.title ?? nextSaveTitle(existingSaves, dateKey, kind),
    createdAt: nowIso,
    updatedAt: nowIso,
    pageCount: document.pages.length,
    objectCount: countObjects(document),
  };
  const database = await openDatabase();
  const transaction = database.transaction(
    [SAVES_STORE, SAVE_DOCUMENTS_STORE],
    'readwrite',
  );
  const done = transactionDone(transaction);
  transaction.objectStore(SAVES_STORE).put(save);
  transaction
    .objectStore(SAVE_DOCUMENTS_STORE)
    .put(cloneJson(document), save.id);
  await done;
  return save;
}

export async function ensureDailySave(
  profileId: string,
  dateKey: string,
  blankDocument: WhiteboardDocument,
): Promise<WhiteboardSaveSummary> {
  const saves = await listSaveSummaries(profileId);
  const existing = saves.find(
    (save) => save.dateKey === dateKey && save.kind === 'daily',
  );
  if (existing) return existing;
  return createSaveRecord(profileId, 'daily', blankDocument, { dateKey });
}

export async function saveDocumentToSave(
  saveId: string,
  document: WhiteboardDocument,
): Promise<WhiteboardSaveSummary> {
  const existing = await readSaveSummary(saveId);
  if (!existing) throw new Error(t('library.saveNotFound'));
  const updated: WhiteboardSaveSummary = {
    ...existing,
    updatedAt: new Date().toISOString(),
    pageCount: document.pages.length,
    objectCount: countObjects(document),
  };
  const database = await openDatabase();
  const transaction = database.transaction(
    [SAVES_STORE, SAVE_DOCUMENTS_STORE],
    'readwrite',
  );
  const done = transactionDone(transaction);
  transaction.objectStore(SAVES_STORE).put(updated);
  transaction
    .objectStore(SAVE_DOCUMENTS_STORE)
    .put(cloneJson(document), saveId);
  await done;
  return updated;
}

export async function loadSaveDocument(
  saveId: string,
): Promise<WhiteboardDocument | null> {
  const raw = await readValue<unknown>(SAVE_DOCUMENTS_STORE, saveId);
  return normalizeDocument(raw);
}

export async function deleteSaveRecord(saveId: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(
    [SAVES_STORE, SAVE_DOCUMENTS_STORE],
    'readwrite',
  );
  const done = transactionDone(transaction);
  transaction.objectStore(SAVES_STORE).delete(saveId);
  transaction.objectStore(SAVE_DOCUMENTS_STORE).delete(saveId);
  await done;
}

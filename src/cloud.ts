import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { getCloudDb } from './firebase';
import { normalizeDocument } from './storage';
import type { SaveKind, WhiteboardDocument, WhiteboardPage } from './types';

const MAX_PAGE_BYTES = 900_000;
const MAX_BATCH_PAGES = 400;

export interface CloudSyncSettings {
  syncEnabled: boolean;
}

export interface CloudBoardSnapshot {
  document: WhiteboardDocument;
  updatedAt: number;
}

export interface CloudBoardIdentity {
  profileName: string;
  dateKey: string;
  kind: SaveKind;
  title: string;
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function cloudBoardId(identity: CloudBoardIdentity): string {
  const profileName = identity.profileName.trim().toLowerCase() || 'profilo';
  const saveKey =
    identity.kind === 'manual'
      ? `${identity.dateKey}:${identity.kind}:${identity.title.trim().toLowerCase()}`
      : `${identity.dateKey}:${identity.kind}`;
  const raw = `${profileName}|${saveKey}`;
  return `b-${fnv1a(`limee-board:${raw}`)}-${fnv1a(`limee-save:${raw}`)}`;
}

function pageDocId(pageId: string): string {
  return `p-${fnv1a(pageId)}-${fnv1a(`limee:${pageId}`)}`;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function cloudError(code: string, message: string): Error & { code: string } {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

function settingsRef(uid: string) {
  const db = getCloudDb();
  if (!db) throw cloudError('firebase/not-configured', 'Firebase non configurato');
  return doc(db, 'users', uid, 'settings', 'preferences');
}

function boardRef(uid: string, boardId: string) {
  const db = getCloudDb();
  if (!db) throw cloudError('firebase/not-configured', 'Firebase non configurato');
  return doc(db, 'users', uid, 'boards', boardId);
}

function pagesCollectionRef(uid: string, boardId: string) {
  const db = getCloudDb();
  if (!db) throw cloudError('firebase/not-configured', 'Firebase non configurato');
  return collection(db, 'users', uid, 'boards', boardId, 'pages');
}

export async function loadCloudSettings(uid: string): Promise<CloudSyncSettings> {
  const snapshot = await getDoc(settingsRef(uid));
  const raw = snapshot.data();
  return { syncEnabled: raw?.syncEnabled === true };
}

export async function saveCloudSettings(
  uid: string,
  settings: CloudSyncSettings,
): Promise<void> {
  await setDoc(
    settingsRef(uid),
    { syncEnabled: settings.syncEnabled, updatedAt: Date.now() },
    { merge: true },
  );
}

export async function pushCloudBoard(
  uid: string,
  identity: CloudBoardIdentity,
  document: WhiteboardDocument,
  updatedAtMs: number,
): Promise<CloudBoardSnapshot> {
  const db = getCloudDb();
  if (!db) throw cloudError('firebase/not-configured', 'Firebase non configurato');
  const boardId = cloudBoardId(identity);
  const pages = document.pages.map((page) => {
    const payload = JSON.stringify(page);
    if (byteLength(payload) > MAX_PAGE_BYTES) {
      throw cloudError(
        'board/too-large',
        `La pagina ${page.id} supera il limite cloud di 900 KB`,
      );
    }
    return { page, payload };
  });
  if (pages.length > MAX_BATCH_PAGES) {
    throw cloudError('board/too-many-pages', 'Troppe pagine per la sincronizzazione');
  }
  const updatedAt = Number.isFinite(updatedAtMs) ? updatedAtMs : Date.now();
  const batch = writeBatch(db);
  const meta = {
    activePageId: document.activePageId,
    pageOrder: pages.map((entry) => entry.page.id),
    pageCount: pages.length,
    updatedAt,
    updatedAtIso: new Date(updatedAt).toISOString(),
  };
  batch.set(boardRef(uid, boardId), meta);
  for (const entry of pages) {
    batch.set(
      doc(pagesCollectionRef(uid, boardId), pageDocId(entry.page.id)),
      { payload: entry.payload, updatedAt },
    );
  }
  await batch.commit();
  return {
    document: normalizeDocument({ ...document, version: 1 }) ?? document,
    updatedAt,
  };
}

export async function deleteCloudUserData(uid: string): Promise<void> {
  const db = getCloudDb();
  if (!db) throw cloudError('firebase/not-configured', 'Firebase non configurato');
  const boards = await getDocs(collection(db, 'users', uid, 'boards'));
  for (const board of boards.docs) {
    const pages = await getDocs(
      collection(db, 'users', uid, 'boards', board.id, 'pages'),
    );
    const batch = writeBatch(db);
    pages.docs.forEach((page) => batch.delete(page.ref));
    batch.delete(board.ref);
    await batch.commit();
  }
  await deleteDoc(settingsRef(uid));
}

export async function pullCloudBoard(
  uid: string,
  identity: CloudBoardIdentity,
): Promise<CloudBoardSnapshot | null> {
  const boardId = cloudBoardId(identity);
  const metaSnapshot = await getDoc(boardRef(uid, boardId));
  if (!metaSnapshot.exists()) return null;
  const meta = metaSnapshot.data();
  const pageOrder = Array.isArray(meta.pageOrder)
    ? meta.pageOrder.filter((id): id is string => typeof id === 'string')
    : [];
  const pagesSnapshot = await getDocs(pagesCollectionRef(uid, boardId));
  const pagesById = new Map<string, WhiteboardPage>();
  pagesSnapshot.forEach((entry) => {
    const payload = entry.data().payload;
    if (typeof payload !== 'string') return;
    try {
      const page = JSON.parse(payload) as WhiteboardPage;
      if (page && typeof page.id === 'string' && Array.isArray(page.objects)) {
        pagesById.set(page.id, page);
      }
    } catch {
      return;
    }
  });
  const orderedPages = pageOrder
    .map((id) => pagesById.get(id))
    .filter((page): page is WhiteboardPage => Boolean(page));
  if (!orderedPages.length) return null;
  const activePageId =
    typeof meta.activePageId === 'string' &&
    orderedPages.some((page) => page.id === meta.activePageId)
      ? meta.activePageId
      : orderedPages[0].id;
  const document = normalizeDocument({
    app: 'lavagna-interattiva',
    version: 1,
    pages: orderedPages,
    activePageId,
  });
  if (!document) return null;
  const updatedAt =
    typeof meta.updatedAt === 'number' && Number.isFinite(meta.updatedAt)
      ? meta.updatedAt
      : Date.parse(String(meta.updatedAtIso ?? '')) || 0;
  return { document, updatedAt };
}

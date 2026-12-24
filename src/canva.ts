import { isDesktop } from './desktop';
import { MAX_BACKGROUND_DIMENSION, fileToOptimizedImage } from './images';
import { DEFAULT_BACKGROUND, createId } from './constants';
import type { WhiteboardPage } from './types';

const SCOPES = 'design:meta:read design:content:read';
const EXPORT_POLL_INTERVAL = 1500;
const EXPORT_POLL_ATTEMPTS = 80;

export interface CanvaConfig {
  clientId: string;
  redirectUri: string;
  proxyUrl: string;
}

export interface CanvaDesignSummary {
  id: string;
  title: string;
  pageCount: number;
  updatedAt: number;
  thumbnailUrl: string | null;
}

interface StoredCanvaToken {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
}

interface PendingCanvaAuth {
  state: string;
  verifier: string;
  redirectUri: string;
  createdAt: number;
}

interface CanvaListResponse {
  continuation?: string;
  items?: Array<{
    id?: string;
    title?: string;
    page_count?: number;
    updated_at?: number;
    thumbnail?: { url?: string };
  }>;
}

interface CanvaJobResponse {
  job?: {
    id?: string;
    status?: string;
    urls?: string[];
    error?: { code?: string; message?: string };
  };
}

function envValue(name: string): string {
  const env = import.meta.env as Record<string, string | undefined>;
  const runtime =
    typeof window !== 'undefined' ? window.__LIMEE_CONFIG__?.canva : undefined;
  if (name === 'VITE_CANVA_CLIENT_ID') {
    return (runtime?.clientId ?? env[name] ?? '').trim();
  }
  if (name === 'VITE_CANVA_REDIRECT_URI') {
    return (runtime?.redirectUri ?? env[name] ?? '').trim();
  }
  if (name === 'VITE_CANVA_PROXY_URL') {
    return (runtime?.proxyUrl ?? env[name] ?? '').trim();
  }
  return (env[name] ?? '').trim();
}

function defaultProxyUrl(): string {
  if (typeof window === 'undefined') return 'https://limee.pages.dev/api/canva';
  if (isDesktop()) return 'https://limee.pages.dev/api/canva';
  const host = window.location.hostname;
  if (host === 'limeebox.pages.dev') return 'https://limee.pages.dev/api/canva';
  if (host === 'localhost' || host === '127.0.0.1') {
    return window.location.port === '3000' ? 'https://limee.pages.dev/api/canva' : '/api/canva';
  }
  if (host.endsWith('.pages.dev')) {
    return '/api/canva';
  }
  return 'https://limee.pages.dev/api/canva';
}

function defaultRedirectUri(): string {
  if (typeof window === 'undefined') {
    return 'https://limee.pages.dev/app/canva-callback.html';
  }
  if (isDesktop()) return 'https://limee.pages.dev/app/canva-callback.html';
  const url = new URL(window.location.href);
  const appIndex = url.pathname.indexOf('/app/');
  if (appIndex !== -1) {
    return `${url.origin}${url.pathname.slice(0, appIndex + '/app/'.length)}canva-callback.html`;
  }
  if (url.pathname.split('/').filter(Boolean)[0] === 'lavagna') {
    return `${url.origin}/canva-callback.html`;
  }
  let pathname = url.pathname;
  if (/\.[A-Za-z0-9]+$/.test(pathname)) {
    pathname = pathname.slice(0, pathname.lastIndexOf('/') + 1);
  } else if (!pathname.endsWith('/')) {
    pathname += '/';
  }
  return `${url.origin}${pathname}canva-callback.html`;
}

export function getCanvaConfig(): CanvaConfig {
  return {
    clientId: envValue('VITE_CANVA_CLIENT_ID'),
    redirectUri: envValue('VITE_CANVA_REDIRECT_URI') || defaultRedirectUri(),
    proxyUrl: envValue('VITE_CANVA_PROXY_URL') || defaultProxyUrl(),
  };
}

export function isCanvaConfigured(): boolean {
  return Boolean(getCanvaConfig().clientId);
}

function canvaError(code: string, message?: string): Error & { code: string } {
  const error = new Error(message ?? code) as Error & { code: string };
  error.code = code;
  return error;
}

function tokenKey(uid: string): string {
  return `limee-canva-token-${uid}`;
}

function pendingKey(uid: string): string {
  return `limee-canva-pending-${uid}`;
}

function readToken(uid: string): StoredCanvaToken | null {
  try {
    const raw = window.localStorage.getItem(tokenKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCanvaToken>;
    if (typeof parsed.accessToken !== 'string' || !parsed.accessToken) return null;
    return {
      accessToken: parsed.accessToken,
      refreshToken:
        typeof parsed.refreshToken === 'string' ? parsed.refreshToken : null,
      expiresAt:
        typeof parsed.expiresAt === 'number' && Number.isFinite(parsed.expiresAt)
          ? parsed.expiresAt
          : 0,
    };
  } catch {
    return null;
  }
}

function writeToken(uid: string, token: StoredCanvaToken): void {
  try {
    window.localStorage.setItem(tokenKey(uid), JSON.stringify(token));
  } catch {
    throw canvaError('canva/storage');
  }
}

export function hasCanvaToken(uid: string): boolean {
  return readToken(uid) !== null;
}

export function clearCanvaToken(uid: string): void {
  try {
    window.localStorage.removeItem(tokenKey(uid));
    window.localStorage.removeItem(pendingKey(uid));
  } catch {
    return;
  }
}

function readPending(uid: string): PendingCanvaAuth | null {
  try {
    const raw = window.localStorage.getItem(pendingKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCanvaAuth>;
    if (
      typeof parsed.state !== 'string' ||
      typeof parsed.verifier !== 'string' ||
      typeof parsed.redirectUri !== 'string'
    ) {
      return null;
    }
    return {
      state: parsed.state,
      verifier: parsed.verifier,
      redirectUri: parsed.redirectUri,
      createdAt:
        typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writePending(uid: string, pending: PendingCanvaAuth): void {
  window.localStorage.setItem(pendingKey(uid), JSON.stringify(pending));
}

function randomUrlSafe(bytes = 32): string {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  let binary = '';
  data.forEach((value) => {
    binary += String.fromCharCode(value);
  });
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  let binary = '';
  new Uint8Array(digest).forEach((value) => {
    binary += String.fromCharCode(value);
  });
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function proxyRequest<T>(payload: Record<string, unknown>): Promise<T> {
  const { proxyUrl } = getCanvaConfig();
  let response: Response;
  try {
    response = await fetch(proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw canvaError('canva/network');
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const errorCode =
      data && typeof data === 'object' && 'code' in data && typeof data.code === 'string'
        ? data.code
        : `canva/http-${response.status}`;
    throw canvaError(errorCode);
  }
  return data as T;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

function storeTokenResponse(
  uid: string,
  data: TokenResponse,
  previousRefreshToken: string | null,
): StoredCanvaToken {
  if (!data.access_token) throw canvaError('canva/token');
  const expiresIn =
    typeof data.expires_in === 'number' && data.expires_in > 0
      ? data.expires_in
      : 3600;
  const token: StoredCanvaToken = {
    accessToken: data.access_token,
    refreshToken:
      typeof data.refresh_token === 'string' && data.refresh_token
        ? data.refresh_token
        : previousRefreshToken,
    expiresAt: Date.now() + Math.max(60, expiresIn - 45) * 1000,
  };
  writeToken(uid, token);
  return token;
}

export async function startCanvaAuth(
  uid: string,
): Promise<{ authUrl: string; redirectUri: string; state: string }> {
  const config = getCanvaConfig();
  if (!config.clientId) throw canvaError('canva/not-configured');
  const verifier = randomUrlSafe(48);
  const challenge = await pkceChallenge(verifier);
  const state = randomUrlSafe(24);
  const pending: PendingCanvaAuth = {
    state,
    verifier,
    redirectUri: config.redirectUri,
    createdAt: Date.now(),
  };
  try {
    writePending(uid, pending);
  } catch {
    throw canvaError('canva/storage');
  }
  const authUrl = new URL('https://www.canva.com/api/oauth/authorize');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', config.clientId);
  authUrl.searchParams.set('redirect_uri', config.redirectUri);
  authUrl.searchParams.set('scope', SCOPES);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  return { authUrl: authUrl.toString(), redirectUri: config.redirectUri, state };
}

export async function completeCanvaAuth(
  uid: string,
  code: string,
  state?: string,
): Promise<void> {
  const pending = readPending(uid);
  if (!pending) throw canvaError('canva/no-pending');
  if (state && state !== pending.state) throw canvaError('canva/state');
  if (!code.trim()) throw canvaError('canva/missing-code');
  const data = await proxyRequest<TokenResponse>({
    action: 'exchange',
    code: code.trim(),
    codeVerifier: pending.verifier,
    redirectUri: pending.redirectUri,
  });
  storeTokenResponse(uid, data, null);
  try {
    window.localStorage.removeItem(pendingKey(uid));
  } catch {
    return;
  }
}

async function getAccessToken(uid: string, forceRefresh = false): Promise<string> {
  const token = readToken(uid);
  if (!token) throw canvaError('canva/auth-required');
  if (!forceRefresh && token.expiresAt > Date.now()) return token.accessToken;
  if (!token.refreshToken) {
    clearCanvaToken(uid);
    throw canvaError('canva/auth-required');
  }
  let data: TokenResponse;
  try {
    data = await proxyRequest<TokenResponse>({
      action: 'refresh',
      refreshToken: token.refreshToken,
    });
  } catch {
    clearCanvaToken(uid);
    throw canvaError('canva/auth-required');
  }
  const next = storeTokenResponse(uid, data, token.refreshToken);
  return next.accessToken;
}

async function canvaAuthedRequest<T>(
  uid: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const accessToken = await getAccessToken(uid);
  try {
    return await proxyRequest<T>({ ...payload, accessToken });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
    if (code !== 'canva/unauthorized') throw error;
    const refreshed = await getAccessToken(uid, true);
    try {
      return await proxyRequest<T>({ ...payload, accessToken: refreshed });
    } catch (retryError) {
      const retryCode = retryError && typeof retryError === 'object' && 'code' in retryError
        ? String((retryError as { code?: unknown }).code)
        : '';
      if (retryCode === 'canva/unauthorized') {
        clearCanvaToken(uid);
        throw canvaError('canva/auth-required');
      }
      throw retryError;
    }
  }
}

export async function listCanvaDesigns(
  uid: string,
  continuation?: string,
): Promise<{ items: CanvaDesignSummary[]; continuation: string | null }> {
  const data = await canvaAuthedRequest<CanvaListResponse>(uid, {
    action: 'list-designs',
    continuation: continuation ?? null,
  });
  const items = (data.items ?? [])
    .filter((item) => typeof item.id === 'string' && item.id)
    .map((item) => ({
      id: item.id as string,
      title: typeof item.title === 'string' && item.title.trim()
        ? item.title.trim()
        : 'Canva',
      pageCount:
        typeof item.page_count === 'number' && item.page_count > 0
          ? item.page_count
          : 1,
      updatedAt: typeof item.updated_at === 'number' ? item.updated_at : 0,
      thumbnailUrl:
        item.thumbnail && typeof item.thumbnail.url === 'string'
          ? item.thumbnail.url
          : null,
    }));
  return {
    items,
    continuation:
      typeof data.continuation === 'string' && data.continuation
        ? data.continuation
        : null,
  };
}

async function downloadExportBlob(url: string): Promise<Blob> {
  const { proxyUrl } = getCanvaConfig();
  let response: Response;
  try {
    response = await fetch(proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'download', url }),
    });
  } catch {
    throw canvaError('canva/download');
  }
  if (!response.ok) throw canvaError('canva/download');
  return response.blob();
}

export async function importCanvaDesignAsPages(
  uid: string,
  designId: string,
): Promise<WhiteboardPage[]> {
  const created = await canvaAuthedRequest<CanvaJobResponse>(uid, {
    action: 'create-export',
    designId,
    format: { type: 'png', lossless: true },
  });
  const initialJob = created.job;
  if (!initialJob?.id) throw canvaError('canva/export-failed');
  const exportId = initialJob.id;
  let job: NonNullable<CanvaJobResponse['job']> = initialJob;
  for (let attempt = 0; attempt < EXPORT_POLL_ATTEMPTS; attempt += 1) {
    if (job.status === 'success') break;
    if (job.status === 'failed') {
      const code = job.error?.code ?? 'export-failed';
      throw canvaError(`canva/${code}`);
    }
    await new Promise((resolve) => setTimeout(resolve, EXPORT_POLL_INTERVAL));
    const statusResponse = await canvaAuthedRequest<CanvaJobResponse>(uid, {
      action: 'get-export',
      exportId,
    });
    if (!statusResponse.job) throw canvaError('canva/export-failed');
    job = statusResponse.job;
  }
  if (job.status !== 'success') throw canvaError('canva/export-timeout');
  const urls = Array.isArray(job.urls) ? job.urls : [];
  if (!urls.length) throw canvaError('canva/export-failed');
  const pages: WhiteboardPage[] = [];
  for (const [index, url] of urls.entries()) {
    const blob = await downloadExportBlob(url);
    const file = new File([blob], `canva-${designId}-${index + 1}.png`, {
      type: blob.type || 'image/png',
    });
    const image = await fileToOptimizedImage(file, MAX_BACKGROUND_DIMENSION);
    pages.push({
      id: createId('page'),
      background: {
        ...DEFAULT_BACKGROUND,
        image: image.src,
        imageWidth: image.width,
        imageHeight: image.height,
      },
      objects: [],
      instruments: [],
    });
  }
  if (!pages.length) throw canvaError('canva/export-failed');
  return pages;
}

export function disconnectCanva(uid: string): void {
  clearCanvaToken(uid);
}

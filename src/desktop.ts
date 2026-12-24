import packageInfo from '../package.json';

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
type ListenFn = (
  event: string,
  handler: (event: { payload: unknown }) => void,
) => Promise<() => void>;

interface TauriGlobal {
  core?: { invoke?: InvokeFn };
  event?: { listen?: ListenFn };
  invoke?: InvokeFn;
}

export type DesktopListener = (enabled: boolean) => void;

function getTauri(): TauriGlobal | null {
  if (typeof window === 'undefined') return null;
  const host = window as unknown as { __TAURI__?: TauriGlobal };
  return host.__TAURI__ ?? null;
}

/**
 * Rileva l'esecuzione dentro il guscio Tauri (desktop).
 * Non servono pacchetti esterni: in build desktop il guscio espone
 * `window.__TAURI__` (withGlobalTauri), mentre nel browser non esiste.
 */
export const isDesktop = (): boolean => {
  if (typeof window === 'undefined') return false;
  const mobileShell = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (mobileShell) return false;
  const tauri = getTauri();
  return Boolean(tauri?.core?.invoke ?? tauri?.invoke) || '__TAURI_INTERNALS__' in window;
};

export type AppMode = 'web' | 'desktop';

export const getAppMode = (): AppMode => (isDesktop() ? 'desktop' : 'web');

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!isDesktop()) return null;
  try {
    const invoke = getTauri()?.core?.invoke ?? getTauri()?.invoke;
    if (!invoke) return null;
    return await invoke<T>(cmd, args);
  } catch (error) {
    console.warn(`[desktop] comando "${cmd}" non riuscito`, error);
    return null;
  }
}

export async function setClickThrough(enabled: boolean): Promise<void> {
  await call('set_click_through', { enabled });
}

export async function getClickThrough(): Promise<boolean> {
  const value = await call<boolean>('get_click_through');
  return value === true;
}

export async function setClickThroughSuspended(suspended: boolean): Promise<void> {
  await call('set_click_through_suspended', { suspended });
}

export interface DesktopPoint {
  x: number;
  y: number;
}

export async function getCursorPosition(): Promise<DesktopPoint | null> {
  const point = await call<DesktopPoint>('get_cursor_position');
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  return point;
}

export async function startDraggingWindow(): Promise<void> {
  await call('start_dragging');
}

export async function setAlwaysOnTop(enabled: boolean): Promise<void> {
  await call('set_always_on_top', { enabled });
}

export async function toggleFullscreen(): Promise<void> {
  await call('toggle_fullscreen');
}

export async function setFullscreen(enabled: boolean): Promise<void> {
  await call('set_fullscreen', { enabled });
}

export const APP_VERSION = packageInfo.version;

export async function getAppVersion(): Promise<string> {
  if (isDesktop()) {
    const version = await call<string>('get_app_version');
    if (version) return version;
  }
  return APP_VERSION;
}

export async function minimizeWindow(): Promise<void> {
  await call('minimize_window');
}

export async function quitApp(): Promise<void> {
  await call('quit_app');
}

export async function onToggleClickThrough(listener: DesktopListener): Promise<() => void> {
  if (!isDesktop()) return () => undefined;
  try {
    const listen = getTauri()?.event?.listen;
    if (!listen) return () => undefined;
    return await listen('lavagna://click-through', (event) => {
      listener(event.payload === true);
    });
  } catch (error) {
    console.warn('[desktop] impossibile ascoltare il tasto globale', error);
    return () => undefined;
  }
}

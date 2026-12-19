export type DesktopListener = (enabled: boolean) => void;

type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
type ListenFn = (
  event: string,
  handler: (event: { payload: unknown }) => void,
) => Promise<() => void>;

export const isDesktop = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let invokePromise: Promise<InvokeFn> | null = null;
let listenPromise: Promise<ListenFn> | null = null;

async function getInvoke(): Promise<InvokeFn> {
  if (!invokePromise) {
    invokePromise = import('@tauri-apps/api/core').then((mod) => mod.invoke as InvokeFn);
  }
  return invokePromise;
}

async function getListen(): Promise<ListenFn> {
  if (!listenPromise) {
    listenPromise = import('@tauri-apps/api/event').then((mod) => mod.listen as ListenFn);
  }
  return listenPromise;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  if (!isDesktop()) return null;
  try {
    const invoke = await getInvoke();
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

export async function setAlwaysOnTop(enabled: boolean): Promise<void> {
  await call('set_always_on_top', { enabled });
}

export async function toggleFullscreen(): Promise<void> {
  await call('toggle_fullscreen');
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
    const listen = await getListen();
    return await listen('lavagna://click-through', (event) => {
      listener(event.payload === true);
    });
  } catch (error) {
    console.warn('[desktop] impossibile ascoltare il tasto globale', error);
    return () => undefined;
  }
}

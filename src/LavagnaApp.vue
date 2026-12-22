<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import DualLavagna from './DualLavagna.vue';
import LavagnaWorkspace from './LavagnaWorkspace.vue';
import {
  getCursorPosition,
  isDesktop,
  minimizeWindow,
  onToggleClickThrough,
  quitApp,
  setAlwaysOnTop,
  setClickThrough,
  setClickThroughSuspended,
  startDraggingWindow,
  toggleFullscreen as toggleDesktopFullscreen,
} from './desktop';
import type { DesktopPoint } from './desktop';
import { t } from './i18n';
import './transparent.css';

const props = withDefaults(
  defineProps<{
    mode?: 'sidecar' | 'standalone';
  }>(),
  { mode: 'sidecar' },
);

const emit = defineEmits<{ (e: 'back'): void }>();

const rootRef = ref<HTMLDivElement | null>(null);
const dualMode = ref(false);
const transparent = ref(false);
const pipActive = ref(false);
const pipFallback = ref(false);
const desktop = ref(isDesktop());
const clickThrough = ref(false);
const alwaysOnTop = ref(true);
let pipWindow: Window | null = null;
let pipAnchor: Comment | null = null;
let unlistenClickThrough: (() => void) | null = null;
let clickThroughTimer: number | undefined;
let clickThroughOverControls = false;

type DocumentPip = {
  requestWindow(options: { width: number; height: number }): Promise<Window>;
};

function copyStyles(target: Window): void {
  const nodes = document.querySelectorAll(
    'link[rel="stylesheet"], style',
  );
  for (const node of Array.from(nodes)) {
    if (node instanceof HTMLLinkElement) {
      const link = target.document.createElement('link');
      link.rel = 'stylesheet';
      link.href = node.href;
      target.document.head.appendChild(link);
    } else if (node instanceof HTMLStyleElement) {
      const style = target.document.createElement('style');
      style.textContent = node.textContent;
      target.document.head.appendChild(style);
    }
  }
  const base = target.document.createElement('style');
  base.textContent =
    'html,body{height:100%;margin:0;overflow:hidden;background:transparent}#pip-root{height:100%;width:100%}';
  target.document.head.appendChild(base);
}

function restoreFromPip(): void {
  if (pipWindow) {
    pipWindow.removeEventListener('pagehide', onPipWindowClosed);
  }
  if (rootRef.value && pipAnchor?.parentNode) {
    pipAnchor.parentNode.insertBefore(rootRef.value, pipAnchor);
    pipAnchor.remove();
  }
  pipAnchor = null;
  pipWindow = null;
  pipActive.value = false;
}

function onPipWindowClosed(): void {
  restoreFromPip();
}

async function openPip(): Promise<void> {
  const api = (
    window as unknown as {
      documentPictureInPicture?: DocumentPip;
    }
  ).documentPictureInPicture;
  const root = rootRef.value;
  if (!api || !root) {
    pipFallback.value = true;
    transparent.value = true;
    return;
  }
  try {
    const windowRef = await api.requestWindow({ width: 960, height: 680 });
    copyStyles(windowRef);
    const mount = windowRef.document.createElement('div');
    mount.id = 'pip-root';
    windowRef.document.body.appendChild(mount);
    pipAnchor = document.createComment('lavagna-pip-anchor');
    root.parentNode?.insertBefore(pipAnchor, root);
    mount.appendChild(root);
    pipWindow = windowRef;
    pipActive.value = true;
    pipFallback.value = false;
    transparent.value = true;
    syncTransparentDocument();
    windowRef.addEventListener('pagehide', onPipWindowClosed);
  } catch {
    pipFallback.value = true;
    transparent.value = true;
  }
}

function syncTransparentDocument(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('lavagna-transparent', transparent.value);
  document.body.classList.toggle('lavagna-transparent', transparent.value);
  if (pipWindow) {
    pipWindow.document.documentElement.classList.toggle(
      'lavagna-transparent',
      transparent.value,
    );
    pipWindow.document.body.classList.toggle('lavagna-transparent', transparent.value);
  }
}

function toggleTransparent(): void {
  transparent.value = !transparent.value;
}

function enableTransparency(): void {
  if (transparent.value) return;
  transparent.value = true;
  syncTransparentDocument();
}

function isOverControls(point: DesktopPoint): boolean {
  const element = document.elementFromPoint(point.x, point.y);
  if (!element) return false;
  return Boolean(
    element.closest(
      'button, a, input, select, textarea, label, [role="toolbar"], [role="dialog"], [role="menu"], [role="listbox"], .pointer-events-auto, [data-clickthrough-keep]',
    ),
  );
}

async function pollClickThrough(): Promise<void> {
  if (!desktop.value || !clickThrough.value) return;
  const point = await getCursorPosition();
  if (!point) return;
  const over = isOverControls(point);
  if (over === clickThroughOverControls) return;
  clickThroughOverControls = over;
  await setClickThroughSuspended(over);
}

function startClickThroughWatch(): void {
  if (!desktop.value || clickThroughTimer !== undefined) return;
  clickThroughOverControls = false;
  clickThroughTimer = window.setInterval(() => {
    void pollClickThrough();
  }, 50);
}

function stopClickThroughWatch(): void {
  if (clickThroughTimer !== undefined) {
    window.clearInterval(clickThroughTimer);
    clickThroughTimer = undefined;
  }
  clickThroughOverControls = false;
}

async function applyClickThrough(enabled: boolean): Promise<void> {
  if (!desktop.value) return;
  if (enabled) enableTransparency();
  clickThrough.value = enabled;
  clickThroughOverControls = false;
  await setClickThrough(enabled);
  if (enabled && clickThrough.value) {
    clickThroughOverControls = false;
    await pollClickThrough();
  }
}

function toggleClickThrough(): void {
  void applyClickThrough(!clickThrough.value);
}

async function toggleAlwaysOnTop(): Promise<void> {
  alwaysOnTop.value = !alwaysOnTop.value;
  await setAlwaysOnTop(alwaysOnTop.value);
}

async function minimizeApp(): Promise<void> {
  await minimizeWindow();
}

async function closeApp(): Promise<void> {
  await quitApp();
}

function dragWindow(): void {
  void startDraggingWindow();
}

function closePip(): void {
  if (pipWindow) {
    try {
      pipWindow.close();
    } catch {
      restoreFromPip();
    }
    return;
  }
  pipFallback.value = false;
  transparent.value = false;
}

function togglePip(): void {
  if (pipActive.value || pipFallback.value) {
    closePip();
    return;
  }
  void openPip();
}

async function attemptFullscreen(): Promise<void> {
  if (document.fullscreenElement) return;
  try {
    await document.documentElement.requestFullscreen();
  } catch {
    // Il browser richiede un gesto utente: resta disponibile il pulsante dedicato.
  }
}

function toggleFullscreen(): void {
  if (desktop.value) {
    void toggleDesktopFullscreen();
    return;
  }
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => undefined);
    return;
  }
  void attemptFullscreen();
}

watch(
  () => dualMode.value,
  (dual) => {
    if (dual && (pipActive.value || pipFallback.value)) closePip();
  },
);

watch(transparent, syncTransparentDocument);

watch(
  clickThrough,
  (enabled) => {
    if (enabled) startClickThroughWatch();
    else stopClickThroughWatch();
  },
  { flush: 'sync' },
);

onMounted(() => {
  syncTransparentDocument();
  if (desktop.value) {
    void setAlwaysOnTop(true);
    void onToggleClickThrough((enabled) => {
      clickThrough.value = enabled;
      if (enabled) enableTransparency();
    }).then((unlisten) => {
      unlistenClickThrough = unlisten;
    });
    return;
  }
  void attemptFullscreen();
});

onBeforeUnmount(() => {
  stopClickThroughWatch();
  if (desktop.value) void setClickThrough(false);
  document.documentElement.classList.remove('lavagna-transparent');
  document.body.classList.remove('lavagna-transparent');
  unlistenClickThrough?.();
  unlistenClickThrough = null;
  if (pipWindow) closePip();
});
</script>

<template>
  <div
    ref="rootRef"
    class="relative h-full w-full overflow-hidden"
    :class="[
      transparent ? 'bg-transparent' : 'bg-slate-100',
      pipFallback
        ? 'fixed bottom-4 right-4 z-[100] !h-[min(430px,72vh)] !w-[min(700px,calc(100vw-2rem))] rounded-3xl border-4 border-white shadow-2xl'
        : '',
    ]"
  >
    <DualLavagna
      v-if="dualMode"
      :transparent="transparent"
      @exit="dualMode = false"
      @toggle-transparent="toggleTransparent"
    />
    <LavagnaWorkspace
      v-else
      :mode="props.mode"
      :transparent="transparent"
      :desktop="desktop"
      :click-through="clickThrough"
      :always-on-top="alwaysOnTop"
      @back="emit('back')"
      @toggle-dual="dualMode = true"
      @toggle-pip="togglePip"
      @toggle-fullscreen="toggleFullscreen"
      @toggle-transparent="toggleTransparent"
      @toggle-click-through="toggleClickThrough"
      @toggle-always-on-top="toggleAlwaysOnTop"
      @minimize-window="minimizeApp"
      @close-app="closeApp"
    />

    <div
      v-if="desktop"
      class="pointer-events-none absolute inset-x-0 top-0 z-40 flex justify-center"
    >
      <div
        data-tauri-drag-region
        data-clickthrough-keep
        class="pointer-events-auto mt-1 h-2.5 w-28 cursor-move rounded-full bg-slate-500/40 transition hover:bg-brand-500/70"
        :title="t('app.dragWindow')"
        @mousedown.left.prevent="dragWindow"
      ></div>
    </div>

    <div
      v-if="desktop && clickThrough"
      class="pointer-events-none absolute left-1/2 top-4 z-[70] -translate-x-1/2 rounded-full bg-slate-900/85 px-4 py-1.5 text-[11px] font-bold text-white shadow-lg"
    >
      {{ t('app.clickThroughActive') }}
    </div>
  </div>
</template>

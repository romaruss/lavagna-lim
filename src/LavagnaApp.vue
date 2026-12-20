<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import DualLavagna from './DualLavagna.vue';
import LavagnaWorkspace from './LavagnaWorkspace.vue';
import { useWhiteboardStore } from './store';
import {
  isDesktop,
  minimizeWindow,
  onToggleClickThrough,
  quitApp,
  setAlwaysOnTop,
  setClickThrough,
  toggleFullscreen as toggleDesktopFullscreen,
} from './desktop';
import { t } from './i18n';
import './transparent.css';

const props = withDefaults(
  defineProps<{
    mode?: 'sidecar' | 'standalone';
  }>(),
  { mode: 'sidecar' },
);

const emit = defineEmits<{ (e: 'back'): void }>();

const store = useWhiteboardStore();
const rootRef = ref<HTMLDivElement | null>(null);
const dualMode = ref(false);
const transparent = ref(false);
const pipActive = ref(false);
const pipFallback = ref(false);
const fullscreen = ref(false);
const desktop = ref(isDesktop());
const clickThrough = ref(false);
const alwaysOnTop = ref(true);
let pipWindow: Window | null = null;
let pipAnchor: Comment | null = null;
let unlistenClickThrough: (() => void) | null = null;

type DocumentPip = {
  requestWindow(options: { width: number; height: number }): Promise<Window>;
};

const pipHostActive = computed(() => pipActive.value || pipFallback.value);
const mouseActive = computed(() => store.activeTool === 'mouse');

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

async function applyClickThrough(enabled: boolean): Promise<void> {
  if (!desktop.value) return;
  if (enabled) enableTransparency();
  clickThrough.value = enabled;
  await setClickThrough(enabled);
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

function toggleMouseTool(): void {
  store.setActiveTool(store.activeTool === 'mouse' ? 'pen' : 'mouse');
}

function onFullscreenChange(): void {
  fullscreen.value = Boolean(document.fullscreenElement);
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

onMounted(() => {
  document.addEventListener('fullscreenchange', onFullscreenChange);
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
  document.removeEventListener('fullscreenchange', onFullscreenChange);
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
      @back="emit('back')"
      @toggle-dual="dualMode = true"
      @toggle-pip="togglePip"
      @toggle-fullscreen="toggleFullscreen"
      @toggle-transparent="toggleTransparent"
    />

    <div
      v-if="desktop"
      class="pointer-events-none absolute inset-x-0 top-0 z-40 flex justify-center"
    >
      <div
        data-tauri-drag-region
        class="pointer-events-auto mt-1 h-2.5 w-28 cursor-move rounded-full bg-slate-500/40 transition hover:bg-brand-500/70"
        :title="t('app.dragWindow')"
      ></div>
    </div>

    <div
      v-if="desktop && clickThrough"
      class="pointer-events-none absolute left-1/2 top-4 z-[70] -translate-x-1/2 rounded-full bg-slate-900/85 px-4 py-1.5 text-[11px] font-bold text-white shadow-lg"
    >
      {{ t('app.clickThroughActive') }}
    </div>

    <div
      v-if="desktop || pipHostActive || transparent"
      class="pointer-events-none absolute left-1/2 top-16 z-50 flex -translate-x-1/2 flex-wrap items-center justify-center gap-1.5"
    >
      <div
        class="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/80 bg-white/95 px-2 py-1.5 shadow-lg backdrop-blur"
      >
        <button
          type="button"
          class="min-h-8 rounded-xl px-2.5 text-[11px] font-bold transition"
          :class="
            transparent
              ? 'bg-brand-600 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-brand-50'
          "
          :aria-pressed="transparent"
          :title="t('app.transparentTitle')"
          @click="toggleTransparent"
        >
          {{ t('app.transparentBackground') }}
        </button>
        <button
          v-if="desktop"
          type="button"
          class="min-h-8 rounded-xl px-2.5 text-[11px] font-bold transition"
          :class="
            clickThrough
              ? 'bg-brand-600 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-brand-50'
          "
          :aria-pressed="clickThrough"
          :title="t('app.clickThroughTitle')"
          @click="toggleClickThrough"
        >
          <span aria-hidden="true">🖱️</span> {{ t('app.clickThrough') }}
        </button>
        <button
          v-else
          type="button"
          class="min-h-8 rounded-xl px-2.5 text-[11px] font-bold transition"
          :class="
            mouseActive
              ? 'bg-brand-600 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-brand-50'
          "
          :aria-pressed="mouseActive"
          :title="t('app.mouseTitle')"
          @click="toggleMouseTool"
        >
          <span aria-hidden="true">🖱️</span> {{ t('app.mouse') }}
        </button>
        <button
          v-if="desktop"
          type="button"
          class="min-h-8 rounded-xl px-2.5 text-[11px] font-bold transition"
          :class="
            alwaysOnTop
              ? 'bg-brand-600 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-brand-50'
          "
          :aria-pressed="alwaysOnTop"
          :title="t('app.alwaysOnTopTitle')"
          @click="toggleAlwaysOnTop"
        >
          <span aria-hidden="true">📌</span> {{ t('app.alwaysOnTop') }}
        </button>
        <button
          v-if="pipHostActive"
          type="button"
          class="min-h-8 rounded-xl bg-slate-100 px-2.5 text-[11px] font-bold text-slate-600 transition hover:bg-red-50 hover:text-red-600"
          @click="closePip"
        >
          {{ t('app.closePip') }}
        </button>
        <template v-if="desktop">
          <span class="mx-0.5 h-6 w-px bg-slate-200" aria-hidden="true" />
          <button
            type="button"
            class="min-h-8 rounded-xl bg-slate-100 px-2.5 text-[11px] font-bold text-slate-600 transition hover:bg-brand-50"
            :title="t('app.minimizeTitle')"
            @click="minimizeApp"
          >
            {{ t('app.minimize') }}
          </button>
          <button
            type="button"
            class="min-h-8 rounded-xl bg-slate-100 px-2.5 text-[11px] font-bold text-slate-600 transition hover:bg-red-50 hover:text-red-600"
            :title="t('app.closeTitle')"
            @click="closeApp"
          >
            {{ t('app.close') }}
          </button>
        </template>
      </div>
    </div>

    <div
      v-if="!fullscreen && !pipHostActive && !dualMode"
      class="pointer-events-none absolute bottom-3 left-3 z-40"
    >
      <button
        type="button"
        class="pointer-events-auto min-h-8 rounded-full border border-white/80 bg-white/95 px-3 text-[11px] font-bold text-slate-500 shadow-lg backdrop-blur transition hover:bg-brand-50 hover:text-brand-700"
        @click="toggleFullscreen"
      >
        {{ t('app.enterFullscreen') }}
      </button>
    </div>
  </div>
</template>

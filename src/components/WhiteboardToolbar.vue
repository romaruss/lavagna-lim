<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { BACKGROUND_COLORS, PATTERN_COLORS, PATTERNS } from '../constants';
import {
  MAX_BACKGROUND_DIMENSION,
  MAX_IMAGE_DIMENSION,
  fileToOptimizedImage,
} from '../images';
import {
  buildDocument,
  exportLessonFile,
  exportPagePng,
  importLessonFile,
  printPages,
} from '../storage';
import type { ClassToolId, PageBackground, ToolId } from '../types';
import { useWhiteboardStore } from '../store';
import ToolOptionsBar from './ToolOptionsBar.vue';

const props = withDefaults(
  defineProps<{
    persistent?: boolean;
    transparent?: boolean;
  }>(),
  { persistent: true, transparent: false },
);

const emit = defineEmits<{
  (e: 'open-class-tool', tool: ClassToolId): void;
  (e: 'open-library'): void;
  (e: 'document-imported'): void;
  (e: 'image-selected', image: { src: string; width: number; height: number }): void;
  (e: 'notify', message: string, tone: 'success' | 'error'): void;
  (e: 'toggle-transparent'): void;
}>();

type PanelId =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'shapes'
  | 'text'
  | 'geometry'
  | 'pages'
  | 'background'
  | 'export'
  | 'class';

type ToolPanel = 'pen' | 'highlighter' | 'eraser' | 'shapes' | 'text' | 'geometry';
const TOOL_PANELS: ToolPanel[] = ['pen', 'highlighter', 'eraser', 'shapes', 'text', 'geometry'];

const store = useWhiteboardStore();
const openPanel = ref<PanelId | null>(null);
const busy = ref<string | null>(null);
const backgroundInput = ref<HTMLInputElement | null>(null);
const importInput = ref<HTMLInputElement | null>(null);
const imageInput = ref<HTMLInputElement | null>(null);
const bgAdjusting = ref(false);
const dockRef = ref<HTMLDivElement | null>(null);
const dockOffset = reactive({ x: 0, y: 0 });
let dragState:
  | { pointerId: number; startX: number; startY: number; originX: number; originY: number }
  | null = null;

const background = computed(() => store.activePage.background);

const toolButtons: Array<{
  id: ToolId;
  panel?: PanelId;
  icon: string;
  label: string;
  title?: string;
}> = [
  { id: 'pen', panel: 'pen', icon: '✏️', label: 'Penna' },
  { id: 'highlighter', panel: 'highlighter', icon: '🖍️', label: 'Evidenzia' },
  { id: 'eraser', panel: 'eraser', icon: '🧽', label: 'Gomma' },
  { id: 'select', icon: '⬚', label: 'Seleziona' },
  { id: 'hand', icon: '✋', label: 'Mano' },
  { id: 'mouse', icon: '🖱️', label: 'Mouse', title: 'Mouse (clicca attraverso)' },
  { id: 'shapes', panel: 'shapes', icon: '◇', label: 'Forme' },
  { id: 'text', panel: 'text', icon: 'T', label: 'Testo' },
  { id: 'ruler', panel: 'geometry', icon: '📐', label: 'Geometria', title: 'Geometria' },
];

const utilityButtons: Array<{ id: PanelId; icon: string; label: string; title: string }> = [
  { id: 'pages', icon: '📄', label: 'Pagine', title: 'Pagine' },
  { id: 'background', icon: '🖼️', label: 'Sfondo', title: 'Sfondo' },
  { id: 'export', icon: '💾', label: 'Esporta', title: 'Esporta' },
  { id: 'class', icon: '🎲', label: 'Strumenti', title: 'Strumenti' },
];

const panelTitle = computed(() => {
  switch (openPanel.value) {
    case 'pen':
      return 'Penna';
    case 'highlighter':
      return 'Evidenziatore';
    case 'eraser':
      return 'Gomma';
    case 'shapes':
      return 'Forme';
    case 'text':
      return 'Testo';
    case 'geometry':
      return 'Strumenti geometrici';
    case 'pages':
      return 'Pagine';
    case 'background':
      return 'Sfondo della pagina';
    case 'export':
      return 'Salva, esporta e stampa';
    case 'class':
      return 'Strumenti di classe';
    default:
      return '';
  }
});

const activeToolPanel = computed<ToolPanel | null>(() => {
  const panel = openPanel.value;
  return panel && TOOL_PANELS.includes(panel as ToolPanel) ? (panel as ToolPanel) : null;
});

function isToolPanel(panel: PanelId | null): boolean {
  return Boolean(panel && TOOL_PANELS.includes(panel as ToolPanel));
}

const dockStyle = computed(() => ({
  transform: `translate(calc(-50% + ${dockOffset.x}px), ${dockOffset.y}px)`,
}));

function clampDock(): void {
  if (typeof window === 'undefined') return;
  const element = dockRef.value;
  const bounds = element?.parentElement;
  const viewWidth = bounds?.clientWidth ?? window.innerWidth;
  const viewHeight = bounds?.clientHeight ?? window.innerHeight;
  const width = element?.offsetWidth ?? Math.min(900, viewWidth - 16);
  const height = element?.offsetHeight ?? 64;
  const maxX = Math.max(0, (viewWidth - width) / 2 - 8);
  dockOffset.x = Math.max(-maxX, Math.min(maxX, dockOffset.x));
  const maxUp = Math.max(0, viewHeight - height - 20);
  dockOffset.y = Math.max(-maxUp, Math.min(0, dockOffset.y));
}

function onRailDragMove(event: PointerEvent): void {
  if (!dragState || event.pointerId !== dragState.pointerId) return;
  dockOffset.x = dragState.originX + (event.clientX - dragState.startX);
  dockOffset.y = dragState.originY + (event.clientY - dragState.startY);
  clampDock();
}

function stopRailDrag(event?: PointerEvent): void {
  if (!dragState) return;
  if (event && event.pointerId !== dragState.pointerId) return;
  try {
    if (event) {
      (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
    }
  } catch {
    // ignore
  }
  dragState = null;
  window.removeEventListener('pointermove', onRailDragMove);
  window.removeEventListener('pointerup', stopRailDrag);
  window.removeEventListener('pointercancel', stopRailDrag);
}

function startRailDrag(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') return;
  dragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    originX: dockOffset.x,
    originY: dockOffset.y,
  };
  try {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  } catch {
    // ignore
  }
  window.addEventListener('pointermove', onRailDragMove);
  window.addEventListener('pointerup', stopRailDrag);
  window.addEventListener('pointercancel', stopRailDrag);
}

function forwardNotify(message: string, tone: 'success' | 'error'): void {
  emit('notify', message, tone);
}

function togglePanel(panel: PanelId): void {
  openPanel.value = openPanel.value === panel ? null : panel;
  void nextTick(clampDock);
}

function selectTool(tool: ToolId, panel?: PanelId): void {
  if (panel && openPanel.value === panel && store.activeTool === tool) {
    openPanel.value = null;
    void nextTick(clampDock);
    return;
  }
  if (tool === 'ruler' && store.activeTool !== 'ruler' && store.instruments.length === 0) {
    store.addInstrument('ruler');
  } else if (store.activeTool !== tool) {
    store.setActiveTool(tool);
  }
  if (panel) {
    openPanel.value = panel;
  } else {
    openPanel.value = null;
  }
  void nextTick(clampDock);
}

function openTool(tool: ClassToolId): void {
  openPanel.value = null;
  emit('open-class-tool', tool);
}

function openLibrary(): void {
  openPanel.value = null;
  emit('open-library');
}

function deletePage(id: string): void {
  if (!window.confirm('Eliminare questa pagina?')) return;
  store.deletePage(id);
  emit('notify', 'Pagina eliminata', 'success');
}

function beginBackgroundEdit(): void {
  if (bgAdjusting.value) return;
  bgAdjusting.value = true;
  store.pushHistory();
}

function endBackgroundEdit(): void {
  bgAdjusting.value = false;
}

function previewPatternSize(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  if (!Number.isFinite(value)) return;
  beginBackgroundEdit();
  store.updateBackground({ patternSize: value }, false);
}

function commitBackgroundColor(event: Event, key: 'color' | 'patternColor'): void {
  const value = (event.target as HTMLInputElement).value;
  if (key === 'color') store.updateBackground({ color: value });
  else store.updateBackground({ patternColor: value });
}

function triggerBackgroundImage(): void {
  backgroundInput.value?.click();
}

async function onBackgroundImageSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  busy.value = 'background-image';
  try {
    const image = await fileToOptimizedImage(file, MAX_BACKGROUND_DIMENSION);
    store.updateBackground({
      image: image.src,
      imageWidth: image.width,
      imageHeight: image.height,
    });
    emit('notify', 'Immagine di sfondo inserita', 'success');
  } catch {
    emit('notify', 'Impossibile caricare questa immagine', 'error');
  } finally {
    busy.value = null;
  }
}

function removeBackgroundImage(): void {
  if (!background.value.image) return;
  store.updateBackground({ image: null, imageWidth: 0, imageHeight: 0 });
  emit('notify', 'Immagine di sfondo rimossa', 'success');
}

function triggerImageInsert(): void {
  imageInput.value?.click();
}

async function onImageFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  busy.value = 'image';
  try {
    const image = await fileToOptimizedImage(file, MAX_IMAGE_DIMENSION);
    emit('image-selected', image);
  } catch {
    emit('notify', 'Impossibile caricare questa immagine', 'error');
  } finally {
    busy.value = null;
  }
}

function exportLesson(): void {
  if (busy.value) return;
  busy.value = 'lesson';
  try {
    exportLessonFile(buildDocument(store.pages, store.activePageId));
    store.markExported();
    emit('notify', 'Lezione esportata', 'success');
  } catch {
    emit('notify', 'Esportazione non riuscita', 'error');
  } finally {
    busy.value = null;
  }
}

async function exportPng(): Promise<void> {
  if (busy.value) return;
  busy.value = 'png';
  try {
    await exportPagePng(store.activePage);
    store.markExported();
    emit('notify', 'Immagine della pagina esportata', 'success');
  } catch {
    emit('notify', 'Esportazione immagine non riuscita', 'error');
  } finally {
    busy.value = null;
  }
}

async function printBoard(): Promise<void> {
  if (busy.value) return;
  busy.value = 'print';
  try {
    await printPages(store.pages);
    store.markExported();
    emit('notify', 'Finestra di stampa pronta', 'success');
  } catch {
    emit('notify', 'Preparazione stampa non riuscita', 'error');
  } finally {
    busy.value = null;
  }
}

function triggerImport(): void {
  importInput.value?.click();
}

async function onImportSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (
    store.hasContent &&
    !window.confirm('Importare questa lezione e sostituire la lavagna corrente?')
  ) {
    return;
  }
  busy.value = 'import';
  try {
    const document = await importLessonFile(file);
    store.hydrate(document);
    openPanel.value = null;
    emit('document-imported');
    emit('notify', 'Lezione importata', 'success');
  } catch (error) {
    emit(
      'notify',
      error instanceof Error ? error.message : 'Importazione non riuscita',
      'error',
    );
  } finally {
    busy.value = null;
  }
}

function patchBackground(patch: Partial<PageBackground>): void {
  store.updateBackground(patch);
}

onMounted(() => {
  clampDock();
  window.addEventListener('resize', clampDock);
});

onBeforeUnmount(() => {
  stopRailDrag();
  window.removeEventListener('resize', clampDock);
});
</script>

<template>
  <div class="pointer-events-none absolute inset-0 z-50">
    <div
      ref="dockRef"
      class="pointer-events-none absolute bottom-3 left-1/2 flex w-max max-w-[calc(100%-1rem)] flex-col items-center gap-2"
      :style="dockStyle"
    >
      <ToolOptionsBar
        v-if="activeToolPanel"
        :panel="activeToolPanel"
        @close="openPanel = null"
        @notify="forwardNotify"
      />

    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="-translate-x-2 opacity-0"
      leave-active-class="transition duration-100 ease-in"
      leave-to-class="-translate-x-2 opacity-0"
    >
      <div
        v-if="openPanel && !isToolPanel(openPanel)"
        class="pointer-events-auto max-h-[min(62dvh,460px)] w-[min(520px,calc(100vw-1rem))] max-w-full overflow-y-auto overscroll-contain rounded-3xl border border-white/80 bg-white/95 p-3 shadow-2xl backdrop-blur"
        role="dialog"
        aria-live="polite"
        @pointerdown.stop
        @dblclick.stop
        @wheel.stop
      >
        <div class="mb-2 flex items-center justify-between gap-2">
          <h2 class="font-display text-base font-bold leading-tight text-brand-700">
            {{ panelTitle }}
          </h2>
          <div class="flex items-center gap-1">
            <button
              type="button"
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-lg font-bold text-slate-600 transition hover:bg-slate-200"
              aria-label="Chiudi pannello"
              @click="openPanel = null"
            >
              ×
            </button>
          </div>
        </div>

        <div v-if="openPanel === 'pages'" class="space-y-2">
          <div class="flex flex-wrap gap-1.5">
            <button
              type="button"
              class="min-h-9 rounded-xl bg-brand-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-brand-700"
              @click="store.addPage()"
            >
              Nuova pagina
            </button>
            <button
              type="button"
              class="min-h-9 rounded-xl bg-brand-50 px-3 text-xs font-bold text-brand-700 transition hover:bg-brand-100"
              @click="store.duplicatePage()"
            >
              Duplica pagina
            </button>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <div
              v-for="(page, index) in store.pages"
              :key="page.id"
              class="flex items-center gap-0.5 rounded-xl border px-1.5 py-1 transition"
              :class="
                page.id === store.activePageId
                  ? 'border-brand-500 bg-brand-50'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              "
            >
              <button
                type="button"
                class="flex items-center gap-1.5 text-left text-[11px] font-bold text-slate-700"
                @click="store.setActivePage(page.id)"
              >
                <span
                  class="flex h-6 w-8 items-center justify-center rounded-md border border-slate-200 text-[9px] font-bold text-slate-500"
                  :style="{ backgroundColor: page.background.color }"
                >
                  {{ index + 1 }}
                </span>
                Pagina {{ index + 1 }}
              </button>
              <button
                type="button"
                class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                :aria-label="`Elimina pagina ${index + 1}`"
                title="Elimina pagina"
                @click="deletePage(page.id)"
              >
                ×
              </button>
            </div>
          </div>
          <p class="text-[11px] text-slate-400">
            La lavagna è infinita: ogni pagina è un foglio senza bordi.
          </p>
        </div>

        <div v-else-if="openPanel === 'background'" class="space-y-2.5">
          <div>
            <p class="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Colore del foglio
            </p>
            <div class="flex flex-wrap items-center gap-1">
              <button
                v-for="color in BACKGROUND_COLORS"
                :key="color.value"
                type="button"
                class="flex min-h-8 items-center gap-1 rounded-full border-2 px-2 text-[10px] font-bold text-slate-700 transition hover:scale-[1.02]"
                :class="
                  background.color === color.value
                    ? 'border-brand-600 ring-2 ring-brand-200'
                    : 'border-slate-200'
                "
                @click="patchBackground({ color: color.value })"
              >
                <span
                  class="h-4 w-4 rounded-full border border-slate-200"
                  :style="{ backgroundColor: color.value }"
                />
                {{ color.label }}
              </button>
              <label
                class="flex h-8 items-center gap-1 rounded-full bg-slate-100 px-2 text-[10px] font-bold text-slate-600"
              >
                Altro
                <input
                  type="color"
                  class="h-5 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                  :value="background.color"
                  aria-label="Colore foglio personalizzato"
                  @change="commitBackgroundColor($event, 'color')"
                />
              </label>
            </div>
          </div>

          <div>
            <p class="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Tipo di sfondo
            </p>
            <div class="grid grid-cols-5 gap-1">
              <button
                v-for="pattern in PATTERNS"
                :key="pattern.value"
                type="button"
                class="min-h-9 rounded-xl border px-0.5 py-1 text-[9px] font-bold leading-tight transition"
                :class="
                  background.pattern === pattern.value
                    ? 'border-brand-500 bg-brand-50 text-brand-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                "
                :title="pattern.hint"
                @click="patchBackground({ pattern: pattern.value })"
              >
                {{ pattern.label }}
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1">
              <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Linee
              </span>
              <button
                v-for="color in PATTERN_COLORS"
                :key="color.value"
                type="button"
                class="h-6 w-6 rounded-full border-2 transition hover:scale-105"
                :class="
                  background.patternColor === color.value
                    ? 'border-brand-600 ring-2 ring-brand-200'
                    : 'border-slate-200'
                "
                :style="{ backgroundColor: color.value }"
                :aria-label="`Colore linee ${color.label}`"
                :title="color.label"
                @click="patchBackground({ patternColor: color.value })"
              />
              <input
                type="color"
                class="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                :value="background.patternColor"
                aria-label="Colore linee personalizzato"
                @change="commitBackgroundColor($event, 'patternColor')"
              />
            </div>
            <span v-if="background.pattern !== 'none'" class="text-[10px] font-bold text-brand-700">
              {{ background.patternSize }} px
            </span>
          </div>

          <input
            v-if="background.pattern !== 'none'"
            type="range"
            min="16"
            max="120"
            step="2"
            class="h-5 w-full accent-brand-600"
            :value="background.patternSize"
            aria-label="Dimensione sfondo"
            @pointerdown="beginBackgroundEdit"
            @keydown="beginBackgroundEdit"
            @input="previewPatternSize"
            @change="endBackgroundEdit"
            @pointerup="endBackgroundEdit"
            @blur="endBackgroundEdit"
          />

          <div class="rounded-2xl bg-slate-50 p-2">
            <p class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Immagine di sfondo
            </p>
            <p class="mt-0.5 text-[10px] text-slate-500">
              Bloccata dietro ai disegni e adattata al foglio.
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                class="min-h-8 rounded-xl bg-brand-600 px-2.5 text-[11px] font-bold text-white transition hover:bg-brand-700 disabled:opacity-50"
                :disabled="busy === 'background-image'"
                @click="triggerBackgroundImage"
              >
                {{ background.image ? 'Cambia immagine' : 'Carica immagine' }}
              </button>
              <button
                v-if="background.image"
                type="button"
                class="min-h-8 rounded-xl bg-white px-2.5 text-[11px] font-bold text-red-600 ring-1 ring-slate-200 transition hover:bg-red-50"
                @click="removeBackgroundImage"
              >
                Rimuovi
              </button>
              <input
                ref="backgroundInput"
                type="file"
                accept="image/*"
                class="hidden"
                @change="onBackgroundImageSelected"
              />
            </div>
          </div>
        </div>

        <div v-else-if="openPanel === 'export'" class="space-y-2">
          <p class="rounded-xl bg-brand-50 px-2 py-1.5 text-[11px] font-semibold text-brand-700">
            Il lavoro viene salvato automaticamente sul dispositivo; esporta un file per
            conservarne una copia.
          </p>
          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              class="min-h-9 rounded-xl bg-brand-600 px-2 text-[11px] font-bold text-white transition hover:bg-brand-700 disabled:opacity-50"
              :disabled="busy !== null"
              @click="exportLesson"
            >
              Salva lezione (.lavagna.json)
            </button>
            <button
              type="button"
              class="min-h-9 rounded-xl bg-brand-50 px-2 text-[11px] font-bold text-brand-700 transition hover:bg-brand-100 disabled:opacity-50"
              :disabled="busy !== null"
              @click="exportPng"
            >
              Esporta pagina in PNG
            </button>
            <button
              type="button"
              class="min-h-9 rounded-xl bg-brand-50 px-2 text-[11px] font-bold text-brand-700 transition hover:bg-brand-100 disabled:opacity-50"
              :disabled="busy !== null"
              @click="printBoard"
            >
              Stampa / PDF tutte le pagine
            </button>
            <button
              type="button"
              class="min-h-9 rounded-xl bg-white px-2 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-50 disabled:opacity-50"
              :disabled="busy !== null"
              @click="triggerImport"
            >
              Apri lezione salvata
            </button>
            <input
              ref="importInput"
              type="file"
              accept=".json,.lavagna.json,application/json"
              class="hidden"
              @change="onImportSelected"
            />
          </div>
          <p class="text-[10px] text-slate-400">
            La stampa apre la finestra del browser: scegli “Salva come PDF” per un unico
            documento con tutte le pagine.
          </p>
        </div>

        <div v-else class="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            class="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white p-2 text-[11px] font-bold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50"
            @click="openTool('curtain')"
          >
            <span class="text-xl" aria-hidden="true">🎭</span>
            Tendina
            <span class="text-[9px] font-semibold text-slate-400">Copri e scopri</span>
          </button>
          <button
            type="button"
            class="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white p-2 text-[11px] font-bold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50"
            @click="openTool('dice')"
          >
            <span class="text-xl" aria-hidden="true">🎲</span>
            Dado
            <span class="text-[9px] font-semibold text-slate-400">Da 1 a 6</span>
          </button>
          <button
            type="button"
            class="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white p-2 text-[11px] font-bold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50"
            @click="openTool('number')"
          >
            <span class="text-xl" aria-hidden="true">🔢</span>
            Numero casuale
            <span class="text-[9px] font-semibold text-slate-400">Scegli l’intervallo</span>
          </button>
          <button
            type="button"
            class="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white p-2 text-[11px] font-bold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50"
            @click="openTool('timer')"
          >
            <span class="text-xl" aria-hidden="true">⏱️</span>
            Timer
            <span class="text-[9px] font-semibold text-slate-400">Conto alla rovescia</span>
          </button>
        </div>
      </div>
    </Transition>

      <div
        class="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto overscroll-contain rounded-3xl border border-white/80 bg-white/95 p-1.5 shadow-2xl backdrop-blur"
        role="toolbar"
        aria-label="Strumenti lavagna"
        @pointerdown.stop
        @dblclick.stop
        @wheel.stop
      >
        <button
          type="button"
          class="flex h-12 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing"
          aria-label="Trascina barra strumenti"
          title="Trascina per spostare la barra"
          @pointerdown="startRailDrag"
        >
          <svg
            viewBox="0 0 24 24"
            class="h-4 w-4"
            fill="currentColor"
            aria-hidden="true"
          >
            <circle cx="9" cy="6" r="1.5" />
            <circle cx="15" cy="6" r="1.5" />
            <circle cx="9" cy="12" r="1.5" />
            <circle cx="15" cy="12" r="1.5" />
            <circle cx="9" cy="18" r="1.5" />
            <circle cx="15" cy="18" r="1.5" />
          </svg>
        </button>

        <button
          v-for="tool in toolButtons"
          :key="tool.id"
          type="button"
          class="flex h-12 w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 text-[10px] font-bold leading-none transition"
          :class="
            store.activeTool === tool.id
              ? 'bg-brand-600 text-white shadow-md'
              : 'text-slate-700 hover:bg-brand-50'
          "
          :aria-pressed="store.activeTool === tool.id"
          :aria-label="tool.title ?? tool.label"
          :title="tool.title ?? tool.label"
          @click="selectTool(tool.id, tool.panel)"
        >
          <span class="text-lg leading-none" aria-hidden="true">{{ tool.icon }}</span>
          <span class="max-w-full truncate">{{ tool.label }}</span>
        </button>

        <span class="mx-0.5 h-8 w-px shrink-0 bg-slate-200" aria-hidden="true" />

        <button
          v-for="item in utilityButtons"
          :key="item.id"
          type="button"
          class="flex h-12 w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 text-[10px] font-bold leading-none transition"
          :class="
            openPanel === item.id
              ? 'bg-brand-100 text-brand-800'
              : 'text-slate-700 hover:bg-brand-50'
          "
          :aria-expanded="openPanel === item.id"
          :aria-label="item.title"
          :title="item.title"
          @click="togglePanel(item.id)"
        >
          <span class="text-lg leading-none" aria-hidden="true">{{ item.icon }}</span>
          <span class="max-w-full truncate">{{ item.label }}</span>
        </button>

        <button
          type="button"
          class="flex h-12 w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 text-[10px] font-bold leading-none transition"
          :class="
            props.transparent
              ? 'bg-brand-600 text-white shadow-md'
              : 'text-slate-700 hover:bg-brand-50'
          "
          :aria-pressed="props.transparent"
          aria-label="Modalità trasparente"
          title="Modalità trasparente"
          @click="emit('toggle-transparent')"
        >
          <span class="text-lg leading-none" aria-hidden="true">👻</span>
          <span class="max-w-full truncate">Trasparente</span>
        </button>

        <span class="mx-0.5 h-8 w-px shrink-0 bg-slate-200" aria-hidden="true" />

        <button
          v-if="persistent"
          type="button"
          class="flex h-12 w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 text-[10px] font-bold leading-none text-slate-700 transition hover:bg-brand-50"
          title="Salvataggi"
          aria-label="Salvataggi"
          @click="openLibrary"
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
            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <path d="M3 10h18" />
          </svg>
          <span>Salvataggi</span>
        </button>

        <button
          type="button"
          class="flex h-12 w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 text-[10px] font-bold leading-none text-slate-700 transition hover:bg-brand-50 disabled:opacity-50"
          :disabled="busy === 'image'"
          title="Immagine"
          aria-label="Immagine"
          @click="triggerImageInsert"
        >
          <span class="text-lg leading-none" aria-hidden="true">📷</span>
          <span>Immagine</span>
        </button>
        <input
          ref="imageInput"
          type="file"
          accept="image/*"
          class="hidden"
          @change="onImageFileSelected"
        />
      </div>
    </div>
  </div>
</template>

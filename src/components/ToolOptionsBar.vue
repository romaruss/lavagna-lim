<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  ERASER_SIZES,
  GEOMETRY_INSTRUMENTS,
  HIGHLIGHTER_COLORS,
  HIGHLIGHTER_WIDTHS,
  PEN_COLORS,
  PEN_WIDTHS,
  SHAPE_OPTIONS,
  SHAPE_STROKE_WIDTHS,
  TEXT_FONTS,
  TEXT_SIZES,
} from '../constants';
import type {
  GeometryInstrument,
  GeometryInstrumentKind,
  ShapeKind,
  StrokeObject,
  TextFont,
} from '../types';
import { useWhiteboardStore } from '../store';
import { t } from '../i18n';
import { recognizeStrokes } from '../recognition/recognizeStrokes';

type ToolPanel = 'pen' | 'highlighter' | 'eraser' | 'shapes' | 'text' | 'geometry';

const props = defineProps<{ panel: ToolPanel }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'notify', message: string, tone: 'success' | 'error'): void;
}>();

const store = useWhiteboardStore();
const advanced = ref(false);
const recognizing = ref(false);

const FILL_COLORS = [
  '#ffffff',
  '#fde047',
  '#93c5fd',
  '#86efac',
  '#f9a8d4',
  '#fdba74',
  '#c4b5fd',
  '#fca5a5',
];

const panelTitle = computed(() => {
  switch (props.panel) {
    case 'pen':
      return t('panel.pen');
    case 'highlighter':
      return t('panel.highlighter');
    case 'eraser':
      return t('panel.eraser');
    case 'shapes':
      return t('panel.shapes');
    case 'text':
      return t('panel.text');
    case 'geometry':
      return t('panel.geometry');
    default:
      return '';
  }
});

watch(
  () => props.panel,
  () => {
    advanced.value = false;
  },
);

function selectShape(kind: ShapeKind): void {
  store.updateSettings({ shapeKind: kind });
  if (store.activeTool !== 'shapes') store.setActiveTool('shapes');
}

function geometryLabel(kind: GeometryInstrumentKind): string {
  const item = GEOMETRY_INSTRUMENTS.find((entry) => entry.value === kind);
  return item ? t(item.labelKey) : '';
}

function geometryIcon(kind: GeometryInstrumentKind): string {
  return GEOMETRY_INSTRUMENTS.find((entry) => entry.value === kind)?.icon ?? '';
}

function addGeometryInstrument(kind: GeometryInstrumentKind): void {
  const instrument = store.addInstrument(kind);
  const preset = GEOMETRY_INSTRUMENTS.find((item) => item.value === kind);
  emit(
    'notify',
    t('options.instrumentAdded', {
      name: preset ? t(preset.labelKey) : t('options.instrumentFallback'),
    }),
    'success',
  );
  if (!instrument) return;
}

function selectGeometryTool(kind: GeometryInstrumentKind): void {
  store.setActiveTool(kind);
}

const selectedGeometry = computed(() => store.selectedInstrument);

function setGeometryVariant(patch: Partial<GeometryInstrument>): void {
  const instrument = store.selectedInstrument;
  if (!instrument) return;
  store.updateInstrument(instrument.id, patch, true);
}

function setTextFont(font: TextFont): void {
  store.updateSettings({ textFont: font });
}

function clearPage(): void {
  if (!store.activePage.objects.length) return;
  if (!window.confirm(t('options.confirmClearPage'))) return;
  store.clearActivePage();
  emit('notify', t('options.pageCleared'), 'success');
}

function selectedPenStrokes(): StrokeObject[] {
  return store.selectedObjects.filter(
    (object): object is StrokeObject =>
      object.type === 'stroke' && object.tool === 'pen' && object.points.length > 0,
  );
}

async function recogniseAndReplace(mode: 'straighten' | 'convert'): Promise<void> {
  const strokes = selectedPenStrokes();
  if (!strokes.length) {
    if (mode === 'straighten') {
      if (!store.straightenSelectedStrokes()) {
        emit('notify', t('options.straightenNoStroke'), 'error');
        return;
      }
      emit('notify', t('options.straightened'), 'success');
      return;
    }
    if (!store.selectedObjects.length) {
      emit('notify', t('options.convertNoSelection'), 'error');
      return;
    }
    const suggested = store.selectedObjects
      .filter((object) => object.type === 'text')
      .map((object) => (object.type === 'text' ? object.text : ''))
      .join(' ');
    const value = window.prompt(t('options.convertPrompt'), suggested);
    if (value === null) return;
    if (!store.replaceSelectedWithText(value)) {
      emit('notify', t('options.convertEmpty'), 'error');
      return;
    }
    emit('notify', t('options.converted'), 'success');
    return;
  }
  if (recognizing.value) return;
  recognizing.value = true;
  const selectionIds = new Set(store.selectedObjects.map((object) => object.id));
  try {
    const result = await recognizeStrokes(strokes);
    const current = store.selectedObjects;
    if (
      current.length !== selectionIds.size ||
      current.some((object) => !selectionIds.has(object.id))
    ) {
      return;
    }
    const value = window.prompt(
      t(mode === 'straighten' ? 'options.straightenPrompt' : 'options.convertPrompt'),
      result.text,
    );
    if (value === null) return;
    if (!value.trim()) {
      emit(
        'notify',
        t(mode === 'straighten' ? 'options.straightenEmpty' : 'options.convertEmpty'),
        'error',
      );
      return;
    }
    if (
      !store.replaceSelectedWithText(
        value,
        mode === 'straighten'
          ? {
              fontFamily: 'hand',
              ids: strokes.map((stroke) => stroke.id),
              color: strokes[0]?.color,
            }
          : undefined,
      )
    ) {
      emit('notify', t('options.convertEmpty'), 'error');
      return;
    }
    emit(
      'notify',
      t(mode === 'straighten' ? 'options.straightened' : 'options.converted'),
      'success',
    );
  } catch (error) {
    console.error(error);
    emit('notify', t('options.recognitionFailed'), 'error');
  } finally {
    recognizing.value = false;
  }
}

function straightenHandwriting(): void {
  void recogniseAndReplace('straighten');
}

function convertToTypedText(): void {
  void recogniseAndReplace('convert');
}
</script>

<template>
  <div
    class="pointer-events-auto flex w-max max-w-full flex-wrap items-center gap-2 overflow-x-auto overscroll-contain rounded-3xl border border-white/80 bg-white/95 p-2 shadow-2xl backdrop-blur"
    role="toolbar"
    :aria-label="t('options.aria')"
    @pointerdown.stop
    @dblclick.stop
    @wheel.stop
  >
    <div class="flex shrink-0 items-center gap-1 pl-1">
      <h2 class="whitespace-nowrap font-display text-sm font-bold leading-none text-brand-700">
        {{ panelTitle }}
      </h2>
      <button
        type="button"
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-base font-bold text-slate-500 transition hover:bg-slate-100"
        :class="advanced ? 'bg-brand-100 text-brand-700' : ''"
        :aria-expanded="advanced"
        :aria-label="t('options.advanced')"
        :title="t('options.advanced')"
        @click="advanced = !advanced"
      >
        ⋯
      </button>
      <button
        type="button"
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-base font-bold text-slate-600 transition hover:bg-slate-200"
        :aria-label="t('options.closeAria')"
        :title="t('options.closeTitle')"
        @click="emit('close')"
      >
        ×
      </button>
    </div>

    <span class="h-7 w-px shrink-0 bg-slate-200" aria-hidden="true" />

    <template v-if="panel === 'pen'">
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {{ t('options.color') }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-for="color in PEN_COLORS"
            :key="color"
            type="button"
            class="h-7 w-7 shrink-0 rounded-full border-2 transition hover:scale-105"
            :class="
              store.settings.penColor === color
                ? 'border-brand-600 ring-2 ring-brand-200'
                : 'border-slate-200'
            "
            :style="{ backgroundColor: color }"
            :aria-label="t('options.penColorAria', { color })"
            :title="color"
            @click="store.updateSettings({ penColor: color })"
          />
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {{ t('options.thickness') }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-for="width in PEN_WIDTHS"
            :key="width.value"
            type="button"
            class="flex min-h-9 min-w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1 text-[9px] font-bold transition"
            :class="
              store.settings.penWidth === width.value
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="store.updateSettings({ penWidth: width.value })"
          >
            <span
              class="block w-6 rounded-full bg-slate-800"
              :style="{ height: `${Math.min(9, width.value)}px` }"
            />
            {{ t(width.labelKey) }}
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex max-w-full shrink-0 flex-wrap items-center gap-2 border-l border-slate-200 pl-2"
      >
        <label class="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
          {{ t('options.otherColor') }}
          <input
            type="color"
            class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            :value="store.settings.penColor"
            :aria-label="t('options.customPenColor')"
            @input="
              store.updateSettings({ penColor: ($event.target as HTMLInputElement).value })
            "
          />
        </label>
      </div>
    </template>

    <template v-else-if="panel === 'highlighter'">
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {{ t('options.color') }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-for="color in HIGHLIGHTER_COLORS"
            :key="color"
            type="button"
            class="h-7 w-7 shrink-0 rounded-full border-2 transition hover:scale-105"
            :class="
              store.settings.highlighterColor === color
                ? 'border-brand-600 ring-2 ring-brand-200'
                : 'border-slate-200'
            "
            :style="{ backgroundColor: color }"
            :aria-label="t('options.highlighterColorAria', { color })"
            :title="color"
            @click="store.updateSettings({ highlighterColor: color })"
          />
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {{ t('options.thickness') }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-for="width in HIGHLIGHTER_WIDTHS"
            :key="width.value"
            type="button"
            class="flex min-h-9 min-w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1 text-[9px] font-bold transition"
            :class="
              store.settings.highlighterWidth === width.value
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="store.updateSettings({ highlighterWidth: width.value })"
          >
            <span
              class="block w-7 rounded-full bg-yellow-300"
              :style="{ height: `${Math.max(5, width.value / 2.5)}px` }"
            />
            {{ t(width.labelKey) }}
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex max-w-full shrink-0 flex-wrap items-center gap-2 border-l border-slate-200 pl-2"
      >
        <label class="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
          {{ t('options.otherColor') }}
          <input
            type="color"
            class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            :value="store.settings.highlighterColor"
            :aria-label="t('options.customHighlighterColor')"
            @input="
              store.updateSettings({
                highlighterColor: ($event.target as HTMLInputElement).value,
              })
            "
          />
        </label>
      </div>
    </template>

    <template v-else-if="panel === 'eraser'">
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {{ t('options.size') }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-for="size in ERASER_SIZES"
            :key="size.value"
            type="button"
            class="flex min-h-9 min-w-16 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2 py-1 text-[10px] font-bold transition"
            :class="
              store.settings.eraserSize === size.value
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="store.updateSettings({ eraserSize: size.value })"
          >
            <span
              class="block shrink-0 rounded-full border-2 border-slate-500 bg-white"
              :style="{
                width: `${Math.min(26, Math.max(9, size.value * 0.45))}px`,
                height: `${Math.min(26, Math.max(9, size.value * 0.45))}px`,
              }"
            />
            {{ t(size.labelKey) }}
          </button>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5 border-l border-slate-200 pl-2">
        <button
          type="button"
          class="min-h-9 shrink-0 whitespace-nowrap rounded-xl bg-red-50 px-3 text-xs font-bold text-red-600 transition hover:bg-red-100 disabled:opacity-40"
          :disabled="!store.activePage.objects.length"
          @click="clearPage"
        >
          {{ t('options.clearPage') }}
        </button>
      </div>
    </template>

    <template v-else-if="panel === 'shapes'">
      <div class="flex shrink-0 items-center gap-1">
        <button
          v-for="shape in SHAPE_OPTIONS"
          :key="shape.value"
          type="button"
          class="flex min-h-10 min-w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border text-[9px] font-bold transition"
          :class="
            store.settings.shapeKind === shape.value
              ? 'border-brand-500 bg-brand-50 text-brand-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          "
          :title="t(shape.labelKey)"
          @click="selectShape(shape.value)"
        >
          <span class="text-base leading-none" aria-hidden="true">{{ shape.icon }}</span>
          {{ t(shape.labelKey) }}
        </button>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {{ t('options.border') }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-for="color in PEN_COLORS"
            :key="`stroke-${color}`"
            type="button"
            class="h-7 w-7 shrink-0 rounded-full border-2 transition hover:scale-105"
            :class="
              store.settings.shapeColor === color
                ? 'border-brand-600 ring-2 ring-brand-200'
                : 'border-slate-200'
            "
            :style="{ backgroundColor: color }"
            :aria-label="t('options.borderColorAria', { color })"
            @click="store.updateSettings({ shapeColor: color })"
          />
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex max-w-full shrink-0 flex-wrap items-center gap-2 border-l border-slate-200 pl-2"
      >
        <input
          type="color"
          class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
          :value="store.settings.shapeColor"
          :aria-label="t('options.customBorderColor')"
          @input="
            store.updateSettings({ shapeColor: ($event.target as HTMLInputElement).value })
          "
        />
        <div class="flex items-center gap-1">
          <button
            v-for="width in SHAPE_STROKE_WIDTHS"
            :key="width.value"
            type="button"
            class="min-h-8 shrink-0 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              store.settings.shapeStrokeWidth === width.value
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="store.updateSettings({ shapeStrokeWidth: width.value })"
          >
            {{ t(width.labelKey) }}
          </button>
        </div>
        <label class="flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 px-1">
          <input
            type="checkbox"
            class="h-4 w-4 accent-brand-600"
            :checked="store.settings.shapeFill"
            @change="
              store.updateSettings({
                shapeFill: ($event.target as HTMLInputElement).checked,
              })
            "
          />
          <span class="whitespace-nowrap text-[10px] font-bold text-slate-700">
            {{ t('options.fill') }}
          </span>
        </label>
        <div v-if="store.settings.shapeFill" class="flex items-center gap-1">
          <button
            v-for="color in FILL_COLORS"
            :key="`fill-${color}`"
            type="button"
            class="h-6 w-6 shrink-0 rounded-full border-2 transition hover:scale-105"
            :class="
              store.settings.shapeFillColor === color
                ? 'border-brand-600 ring-2 ring-brand-200'
                : 'border-slate-200'
            "
            :style="{ backgroundColor: color }"
            :aria-label="t('options.fillColorAria', { color })"
            @click="store.updateSettings({ shapeFillColor: color })"
          />
          <input
            type="color"
            class="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
            :value="store.settings.shapeFillColor"
            :aria-label="t('options.customFillColor')"
            @input="
              store.updateSettings({
                shapeFillColor: ($event.target as HTMLInputElement).value,
              })
            "
          />
        </div>
      </div>
    </template>

    <template v-else-if="panel === 'text'">
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {{ t('options.font') }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-for="font in TEXT_FONTS"
            :key="font.value"
            type="button"
            class="min-h-9 shrink-0 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              store.settings.textFont === font.value
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            :style="{
              fontFamily: font.family,
              textTransform: font.value === 'uppercase' ? 'uppercase' : 'none',
            }"
            @click="setTextFont(font.value)"
          >
            {{ t(font.labelKey) }}
          </button>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          {{ t('options.size') }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-for="size in TEXT_SIZES"
            :key="size.value"
            type="button"
            class="min-h-9 shrink-0 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              store.settings.textSize === size.value
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="store.updateSettings({ textSize: size.value })"
          >
            {{ t(size.labelKey) }}
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex max-w-full shrink-0 flex-wrap items-center gap-2 border-l border-slate-200 pl-2"
      >
        <div class="flex items-center gap-1">
          <button
            v-for="color in PEN_COLORS"
            :key="`text-${color}`"
            type="button"
            class="h-7 w-7 shrink-0 rounded-full border-2 transition hover:scale-105"
            :class="
              store.settings.textColor === color
                ? 'border-brand-600 ring-2 ring-brand-200'
                : 'border-slate-200'
            "
            :style="{ backgroundColor: color }"
            :aria-label="t('options.textColorAria', { color })"
            @click="store.updateSettings({ textColor: color })"
          />
          <input
            type="color"
            class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            :value="store.settings.textColor"
            :aria-label="t('options.customTextColor')"
            @input="
              store.updateSettings({ textColor: ($event.target as HTMLInputElement).value })
            "
          />
        </div>
        <button
          type="button"
          class="min-h-9 shrink-0 whitespace-nowrap rounded-xl bg-white px-2 text-[11px] font-bold text-brand-700 ring-1 ring-slate-200 transition hover:bg-brand-50 disabled:opacity-40"
          :disabled="recognizing || !store.selectedObjects.some((object) => object.type === 'stroke')"
          :aria-busy="recognizing"
          @click="straightenHandwriting"
        >
          {{ recognizing ? t('options.recognizing') : t('options.straighten') }}
        </button>
        <button
          type="button"
          class="min-h-9 shrink-0 whitespace-nowrap rounded-xl bg-white px-2 text-[11px] font-bold text-brand-700 ring-1 ring-slate-200 transition hover:bg-brand-50 disabled:opacity-40"
          :disabled="recognizing || !store.selectedObjects.length"
          :aria-busy="recognizing"
          @click="convertToTypedText"
        >
          {{ recognizing ? t('options.recognizing') : t('options.convertToText') }}
        </button>
      </div>
    </template>

    <template v-else-if="panel === 'geometry'">
      <div class="flex shrink-0 items-center gap-1">
        <button
          v-for="item in GEOMETRY_INSTRUMENTS"
          :key="item.value"
          type="button"
          class="flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 text-left text-[10px] font-bold text-slate-700 transition hover:border-brand-300 hover:bg-brand-50"
          :aria-label="t('options.addGeometryAria', { name: t(item.labelKey) })"
          :title="t('options.addGeometryAria', { name: t(item.labelKey) })"
          @click="addGeometryInstrument(item.value)"
        >
          <span class="text-base" aria-hidden="true">{{ item.icon }}</span>
          <span class="flex flex-col leading-tight">
            <span>{{ t(item.labelKey) }}</span>
            <span class="text-[8px] font-semibold text-slate-400">{{ t('options.add') }}</span>
          </span>
        </button>
      </div>
      <div
        v-if="store.instruments.length"
        class="flex shrink-0 items-center gap-1 border-l border-slate-200 pl-2"
      >
        <div
          v-for="instrument in store.instruments"
          :key="instrument.id"
          class="flex shrink-0 items-center gap-0.5 rounded-xl border px-1.5 py-0.5"
          :class="
            store.activeTool === instrument.kind
              ? 'border-brand-400 bg-brand-50'
              : 'border-slate-200 bg-white'
          "
        >
          <button
            type="button"
            class="flex min-h-8 items-center gap-1 text-[10px] font-bold text-slate-700"
            @click="selectGeometryTool(instrument.kind)"
          >
            <span aria-hidden="true">
              {{ geometryIcon(instrument.kind) }}
            </span>
            <span class="whitespace-nowrap">
              {{ geometryLabel(instrument.kind) }}
            </span>
          </button>
          <button
            type="button"
            class="flex h-6 w-6 items-center justify-center rounded-lg text-sm text-slate-400 transition hover:bg-red-50 hover:text-red-600"
            :aria-label="t('options.removeInstrumentAria', { name: geometryLabel(instrument.kind) })"
            :title="t('options.removeInstrument')"
            @click="store.removeInstrument(instrument.id)"
          >
            ×
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex max-w-72 shrink-0 flex-wrap items-center gap-1.5 border-l border-slate-200 pl-2"
      >
        <template v-if="selectedGeometry?.kind === 'protractor'">
          <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            {{ t('geometry.protractor') }}
          </span>
          <button
            type="button"
            class="min-h-8 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              selectedGeometry.protractorMode === 'half'
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="setGeometryVariant({ protractorMode: 'half' })"
          >
            {{ t('geometry.protractorHalf') }}
          </button>
          <button
            type="button"
            class="min-h-8 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              selectedGeometry.protractorMode === 'full'
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="setGeometryVariant({ protractorMode: 'full' })"
          >
            {{ t('geometry.protractorFull') }}
          </button>
        </template>
        <template v-else-if="selectedGeometry?.kind === 'setsquare'">
          <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            {{ t('geometry.setsquare') }}
          </span>
          <button
            type="button"
            class="min-h-8 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              selectedGeometry.setsquareAngle === '30'
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="setGeometryVariant({ setsquareAngle: '30' })"
          >
            {{ t('geometry.setsquare30') }}
          </button>
          <button
            type="button"
            class="min-h-8 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              selectedGeometry.setsquareAngle === '45'
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="setGeometryVariant({ setsquareAngle: '45' })"
          >
            {{ t('geometry.setsquare45') }}
          </button>
        </template>
        <template v-else-if="selectedGeometry?.kind === 'ruler'">
          <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
            {{ t('geometry.ruler') }}
          </span>
          <button
            type="button"
            class="min-h-8 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              selectedGeometry.rulerUnit === 'cm'
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="setGeometryVariant({ rulerUnit: 'cm' })"
          >
            {{ t('geometry.rulerCm') }}
          </button>
          <button
            type="button"
            class="min-h-8 rounded-xl border px-2 text-[10px] font-bold transition"
            :class="
              selectedGeometry.rulerUnit === 'inch'
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="setGeometryVariant({ rulerUnit: 'inch' })"
          >
            {{ t('geometry.rulerInch') }}
          </button>
        </template>
        <p v-else class="max-w-64 whitespace-normal text-[10px] leading-tight text-slate-500">
          {{ t('options.geometryHint') }}
        </p>
      </div>
    </template>
  </div>
</template>

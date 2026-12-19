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
import type { GeometryInstrumentKind, ShapeKind, TextFont } from '../types';
import { useWhiteboardStore } from '../store';

type ToolPanel = 'pen' | 'highlighter' | 'eraser' | 'shapes' | 'text' | 'geometry';

const props = defineProps<{ panel: ToolPanel }>();
const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'notify', message: string, tone: 'success' | 'error'): void;
}>();

const store = useWhiteboardStore();
const advanced = ref(false);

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

function addGeometryInstrument(kind: GeometryInstrumentKind): void {
  const instrument = store.addInstrument(kind);
  const preset = GEOMETRY_INSTRUMENTS.find((item) => item.value === kind);
  emit('notify', `${preset?.label ?? 'Strumento'} aggiunto sul foglio`, 'success');
  if (!instrument) return;
}

function selectGeometryTool(kind: GeometryInstrumentKind): void {
  store.setActiveTool(kind);
}

function setTextFont(font: TextFont): void {
  store.updateSettings({ textFont: font });
}

function clearPage(): void {
  if (!store.activePage.objects.length) return;
  if (!window.confirm('Cancellare tutti gli elementi di questa pagina?')) return;
  store.clearActivePage();
  emit('notify', 'Pagina svuotata', 'success');
}

function straightenHandwriting(): void {
  const changed = store.straightenSelectedStrokes();
  if (!changed) {
    emit('notify', 'Seleziona una scritta a penna da rettificare', 'error');
    return;
  }
  emit('notify', 'Scrittura rettificata', 'success');
}

function convertToTypedText(): void {
  if (!store.selectedObjects.length) {
    emit('notify', 'Seleziona gli elementi da convertire in testo', 'error');
    return;
  }
  const suggested = store.selectedObjects
    .filter((object) => object.type === 'text')
    .map((object) => (object.type === 'text' ? object.text : ''))
    .join(' ');
  const value = window.prompt('Testo da inserire nel riquadro tipografico', suggested);
  if (value === null) return;
  if (!store.replaceSelectedWithText(value)) {
    emit('notify', 'Inserisci un testo per convertire la selezione', 'error');
    return;
  }
  emit('notify', 'Scrittura convertita in testo', 'success');
}
</script>

<template>
  <div
    class="pointer-events-auto flex max-w-full items-center gap-2 overflow-x-auto overscroll-contain rounded-3xl border border-white/80 bg-white/95 p-2 shadow-2xl backdrop-blur"
    role="toolbar"
    aria-label="Barra strumenti secondaria"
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
        aria-label="Opzioni avanzate"
        title="Opzioni avanzate"
        @click="advanced = !advanced"
      >
        ⋯
      </button>
      <button
        type="button"
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-base font-bold text-slate-600 transition hover:bg-slate-200"
        aria-label="Chiudi pannello"
        title="Chiudi barra secondaria"
        @click="emit('close')"
      >
        ×
      </button>
    </div>

    <span class="h-7 w-px shrink-0 bg-slate-200" aria-hidden="true" />

    <template v-if="panel === 'pen'">
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          Colore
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
            :aria-label="`Colore penna ${color}`"
            :title="color"
            @click="store.updateSettings({ penColor: color })"
          />
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          Spessore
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
            {{ width.label }}
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-2"
      >
        <label class="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
          Altro colore
          <input
            type="color"
            class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            :value="store.settings.penColor"
            aria-label="Colore penna personalizzato"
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
          Colore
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
            :aria-label="`Colore evidenziatore ${color}`"
            :title="color"
            @click="store.updateSettings({ highlighterColor: color })"
          />
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          Spessore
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
            {{ width.label }}
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-2"
      >
        <label class="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
          Altro colore
          <input
            type="color"
            class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            :value="store.settings.highlighterColor"
            aria-label="Colore evidenziatore personalizzato"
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
          Dimensione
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
            {{ size.label }}
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-2"
      >
        <button
          type="button"
          class="min-h-9 shrink-0 whitespace-nowrap rounded-xl bg-red-50 px-3 text-xs font-bold text-red-600 transition hover:bg-red-100 disabled:opacity-40"
          :disabled="!store.activePage.objects.length"
          @click="clearPage"
        >
          Cancella tutta la pagina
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
          :title="shape.label"
          @click="selectShape(shape.value)"
        >
          <span class="text-base leading-none" aria-hidden="true">{{ shape.icon }}</span>
          {{ shape.label }}
        </button>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          Bordo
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
            :aria-label="`Colore bordo ${color}`"
            @click="store.updateSettings({ shapeColor: color })"
          />
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-2"
      >
        <input
          type="color"
          class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
          :value="store.settings.shapeColor"
          aria-label="Colore bordo personalizzato"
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
            {{ width.label }}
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
            Riempi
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
            :aria-label="`Colore riempimento ${color}`"
            @click="store.updateSettings({ shapeFillColor: color })"
          />
          <input
            type="color"
            class="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
            :value="store.settings.shapeFillColor"
            aria-label="Colore riempimento personalizzato"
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
          Carattere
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
            {{ font.label }}
          </button>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500">
          Dimensione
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
            {{ size.label }}
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-2"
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
            :aria-label="`Colore testo ${color}`"
            @click="store.updateSettings({ textColor: color })"
          />
          <input
            type="color"
            class="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
            :value="store.settings.textColor"
            aria-label="Colore testo personalizzato"
            @input="
              store.updateSettings({ textColor: ($event.target as HTMLInputElement).value })
            "
          />
        </div>
        <button
          type="button"
          class="min-h-9 shrink-0 whitespace-nowrap rounded-xl bg-white px-2 text-[11px] font-bold text-brand-700 ring-1 ring-slate-200 transition hover:bg-brand-50 disabled:opacity-40"
          :disabled="!store.selectedObjects.some((object) => object.type === 'stroke')"
          @click="straightenHandwriting"
        >
          Rettifica scritta
        </button>
        <button
          type="button"
          class="min-h-9 shrink-0 whitespace-nowrap rounded-xl bg-white px-2 text-[11px] font-bold text-brand-700 ring-1 ring-slate-200 transition hover:bg-brand-50 disabled:opacity-40"
          :disabled="!store.selectedObjects.length"
          @click="convertToTypedText"
        >
          Converti in testo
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
          :aria-label="`Aggiungi ${item.label}`"
          :title="`Aggiungi ${item.label}`"
          @click="addGeometryInstrument(item.value)"
        >
          <span class="text-base" aria-hidden="true">{{ item.icon }}</span>
          <span class="flex flex-col leading-tight">
            <span>{{ item.label }}</span>
            <span class="text-[8px] font-semibold text-slate-400">Aggiungi</span>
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
              {{
                GEOMETRY_INSTRUMENTS.find((item) => item.value === instrument.kind)?.icon
              }}
            </span>
            <span class="whitespace-nowrap">
              {{
                GEOMETRY_INSTRUMENTS.find((item) => item.value === instrument.kind)?.label
              }}
            </span>
          </button>
          <button
            type="button"
            class="flex h-6 w-6 items-center justify-center rounded-lg text-sm text-slate-400 transition hover:bg-red-50 hover:text-red-600"
            :aria-label="`Rimuovi ${instrument.kind}`"
            title="Rimuovi strumento"
            @click="store.removeInstrument(instrument.id)"
          >
            ×
          </button>
        </div>
      </div>
      <div
        v-if="advanced"
        class="max-w-64 shrink-0 whitespace-normal border-l border-slate-200 pl-2 text-[10px] leading-tight text-slate-500"
      >
        Trascina i comandi bianchi: viola per ruotare, blu per scala/apertura, rosso per
        rimuovere. Con penna o evidenziatore il tratto si aggancia al bordo.
      </div>
    </template>
  </div>
</template>

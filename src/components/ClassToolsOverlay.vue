<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { ClassToolId } from '../types';
import { t } from '../i18n';

const props = defineProps<{
  tool: ClassToolId | null;
}>();
const emit = defineEmits<{
  (e: 'close'): void;
}>();

const curtainPercent = ref(55);
const curtainDragging = ref(false);

const diceValue = ref(1);
const diceRolling = ref(false);
let diceTimer: number | undefined;

const numberMin = ref(1);
const numberMax = ref(100);
const numberResult = ref<number | null>(null);
const numberError = ref('');

const timerMinutes = ref(5);
const timerDuration = ref(5 * 60_000);
const timerRemaining = ref(5 * 60_000);
const timerRunning = ref(false);
let timerInterval: number | undefined;
let timerEndAt = 0;

const timerClock = computed(() => formatClock(timerRemaining.value));

function close(): void {
  emit('close');
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function updateCurtainFromPointer(event: PointerEvent): void {
  if (typeof window === 'undefined') return;
  curtainPercent.value = clamp((event.clientY / window.innerHeight) * 100, 0, 100);
}

function startCurtainDrag(event: PointerEvent): void {
  curtainDragging.value = true;
  try {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  } catch {
    // ignore
  }
  updateCurtainFromPointer(event);
}

function moveCurtainDrag(event: PointerEvent): void {
  if (!curtainDragging.value) return;
  updateCurtainFromPointer(event);
}

function endCurtainDrag(event: PointerEvent): void {
  curtainDragging.value = false;
  try {
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture(event.pointerId)) {
      target.releasePointerCapture(event.pointerId);
    }
  } catch {
    // ignore
  }
}

function rollDice(): void {
  if (diceRolling.value) return;
  diceRolling.value = true;
  const started = Date.now();
  diceTimer = window.setInterval(() => {
    diceValue.value = Math.floor(Math.random() * 6) + 1;
    if (Date.now() - started >= 620) {
      if (diceTimer) window.clearInterval(diceTimer);
      diceTimer = undefined;
      diceRolling.value = false;
      diceValue.value = Math.floor(Math.random() * 6) + 1;
    }
  }, 65);
}

function drawNumber(): void {
  const min = Math.ceil(Number(numberMin.value));
  const max = Math.floor(Number(numberMax.value));
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    numberError.value = t('classTools.invalidNumbers');
    return;
  }
  if (min > max) {
    numberError.value = t('classTools.minGreaterMax');
    return;
  }
  if (max - min > 1_000_000) {
    numberError.value = t('classTools.rangeTooLarge');
    return;
  }
  numberError.value = '';
  numberResult.value = Math.floor(Math.random() * (max - min + 1)) + min;
}

function stopTimer(): void {
  if (timerInterval) {
    window.clearInterval(timerInterval);
    timerInterval = undefined;
  }
  timerRunning.value = false;
}

function tickTimer(): void {
  timerRemaining.value = Math.max(0, timerEndAt - Date.now());
  if (timerRemaining.value <= 0) {
    stopTimer();
    timerRemaining.value = 0;
  }
}

function startTimer(): void {
  if (timerRunning.value) return;
  if (timerRemaining.value <= 0) timerRemaining.value = timerDuration.value;
  timerEndAt = Date.now() + timerRemaining.value;
  timerRunning.value = true;
  timerInterval = window.setInterval(tickTimer, 100);
}

function pauseTimer(): void {
  if (!timerRunning.value) return;
  timerRemaining.value = Math.max(0, timerEndAt - Date.now());
  stopTimer();
}

function resetTimer(): void {
  stopTimer();
  timerDuration.value = Math.max(1, Math.min(99, Number(timerMinutes.value) || 1)) * 60_000;
  timerRemaining.value = timerDuration.value;
}

function setTimerPreset(minutes: number): void {
  timerMinutes.value = minutes;
  stopTimer();
  timerDuration.value = minutes * 60_000;
  timerRemaining.value = timerDuration.value;
}

function toggleTimer(): void {
  if (timerRunning.value) pauseTimer();
  else startTimer();
}

function resetToolState(tool: ClassToolId | null): void {
  if (diceTimer) {
    window.clearInterval(diceTimer);
    diceTimer = undefined;
  }
  diceRolling.value = false;
  if (tool === 'curtain') {
    curtainPercent.value = 55;
    curtainDragging.value = false;
  }
  if (tool === 'dice') {
    diceValue.value = 1;
  }
  if (tool === 'number') {
    numberResult.value = null;
    numberError.value = '';
  }
  if (tool === 'timer') {
    timerMinutes.value = 5;
    timerDuration.value = 5 * 60_000;
    timerRemaining.value = timerDuration.value;
    stopTimer();
  } else {
    stopTimer();
  }
}

watch(
  () => props.tool,
  (tool) => resetToolState(tool),
  { immediate: true },
);

onBeforeUnmount(() => {
  if (diceTimer) window.clearInterval(diceTimer);
  stopTimer();
});
</script>

<template>
  <div v-if="tool === 'curtain'" class="pointer-events-none fixed inset-0 z-40">
    <div
      class="pointer-events-auto absolute inset-x-0 top-0 overflow-hidden shadow-2xl"
      :style="{ height: `${curtainPercent}%` }"
    >
      <div
        class="h-full w-full"
        style="
          background-image: repeating-linear-gradient(
            90deg,
            rgba(255, 255, 255, 0.1) 0px,
            rgba(255, 255, 255, 0.1) 28px,
            rgba(0, 0, 0, 0.08) 28px,
            rgba(0, 0, 0, 0.08) 56px
          );
          background-color: #0f766e;
        "
      />
    </div>

    <div
      class="pointer-events-auto absolute inset-x-0 flex h-12 cursor-ns-resize touch-none items-center justify-center gap-2 border-y-2 border-amber-300/80 bg-teal-800/95 text-sm font-bold text-white shadow-lg"
      :style="{ top: `calc(${curtainPercent}% - 1.5rem)` }"
      role="slider"
      :aria-label="t('classTools.curtainAria')"
      :aria-valuenow="Math.round(curtainPercent)"
      aria-valuemin="0"
      aria-valuemax="100"
      @pointerdown="startCurtainDrag"
      @pointermove="moveCurtainDrag"
      @pointerup="endCurtainDrag"
      @pointercancel="endCurtainDrag"
    >
      <span aria-hidden="true">↕</span>
      {{ t('classTools.curtainDrag') }}
    </div>

    <div
      class="pointer-events-auto absolute right-3 top-3 z-10 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-white/80 bg-white/95 p-1.5 shadow-xl"
      @pointerdown.stop
    >
      <button
        type="button"
        class="min-h-10 rounded-xl px-3 text-xs font-bold text-teal-800 transition hover:bg-teal-50"
        @click="curtainPercent = 100"
      >
        {{ t('classTools.coverAll') }}
      </button>
      <button
        type="button"
        class="min-h-10 rounded-xl px-3 text-xs font-bold text-teal-800 transition hover:bg-teal-50"
        @click="curtainPercent = 0"
      >
        {{ t('classTools.revealAll') }}
      </button>
      <button
        type="button"
        class="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-xl font-bold text-slate-600 transition hover:bg-slate-200"
        :aria-label="t('classTools.closeCurtainAria')"
        @click="close"
      >
        ×
      </button>
    </div>
  </div>

  <div
    v-else-if="tool"
    class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="
      tool === 'dice'
        ? t('classTools.dice')
        : tool === 'number'
          ? t('classTools.number')
          : t('classTools.timer')
    "
    @click.self="close"
  >
    <div class="w-full max-w-md rounded-3xl border border-white/80 bg-white p-5 shadow-2xl">
      <div class="mb-4 flex items-center justify-between gap-3">
        <h2 class="font-display text-2xl font-bold text-brand-700">
          <template v-if="tool === 'dice'">{{ t('classTools.dice') }} &#127922;</template>
          <template v-else-if="tool === 'number'">{{ t('classTools.number') }} &#128290;</template>
          <template v-else>{{ t('classTools.timer') }} &#9201;&#65039;</template>
        </h2>
        <button
          type="button"
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xl font-bold text-slate-600 transition hover:bg-slate-200"
          :aria-label="t('classTools.closeAria')"
          @click="close"
        >
          ×
        </button>
      </div>

      <div v-if="tool === 'dice'" class="flex flex-col items-center gap-4">
        <div
          class="flex h-44 w-44 items-center justify-center rounded-[2rem] border-4 border-brand-200 bg-brand-50 text-8xl font-black text-brand-700 shadow-inner"
          :class="{ 'animate-pulse': diceRolling }"
          aria-live="polite"
        >
          {{ diceValue }}
        </div>
        <button
          type="button"
          class="min-h-12 w-full rounded-2xl bg-brand-600 px-5 text-base font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
          :disabled="diceRolling"
          @click="rollDice"
        >
          {{ diceRolling ? t('classTools.rolling') : t('classTools.roll') }}
        </button>
      </div>

      <div v-else-if="tool === 'number'" class="space-y-4">
        <div class="grid grid-cols-2 gap-3">
          <label class="block text-xs font-bold text-slate-500">
            {{ t('classTools.min') }}
            <input
              v-model.number="numberMin"
              type="number"
              class="mt-1 h-12 w-full rounded-2xl border border-slate-200 bg-white px-3 text-lg font-bold text-slate-800 outline-none focus:border-brand-400"
            />
          </label>
          <label class="block text-xs font-bold text-slate-500">
            {{ t('classTools.max') }}
            <input
              v-model.number="numberMax"
              type="number"
              class="mt-1 h-12 w-full rounded-2xl border border-slate-200 bg-white px-3 text-lg font-bold text-slate-800 outline-none focus:border-brand-400"
            />
          </label>
        </div>
        <p v-if="numberError" class="rounded-2xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
          {{ numberError }}
        </p>
        <div
          class="flex min-h-32 items-center justify-center rounded-3xl bg-brand-50 text-6xl font-black text-brand-700"
          aria-live="polite"
        >
          {{ numberResult ?? '?' }}
        </div>
        <button
          type="button"
          class="min-h-12 w-full rounded-2xl bg-brand-600 px-5 text-base font-bold text-white shadow-sm transition hover:bg-brand-700"
          @click="drawNumber"
        >
          {{ t('classTools.draw') }}
        </button>
      </div>

      <div v-else class="space-y-4">
        <div
          class="flex min-h-32 items-center justify-center rounded-3xl bg-brand-50 font-mono text-6xl font-black tracking-tight text-brand-700"
          aria-live="polite"
        >
          {{ timerClock }}
        </div>
        <div class="grid grid-cols-4 gap-2">
          <button
            v-for="minutes in [1, 3, 5, 10]"
            :key="minutes"
            type="button"
            class="min-h-11 rounded-2xl border px-2 text-xs font-bold transition"
            :class="
              timerMinutes === minutes
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            "
            @click="setTimerPreset(minutes)"
          >
            {{ minutes }} {{ t('classTools.minutesShort') }}
          </button>
        </div>
        <label class="block text-xs font-bold text-slate-500">
          {{ t('classTools.customMinutes') }}
          <input
            v-model.number="timerMinutes"
            type="number"
            min="1"
            max="99"
            class="mt-1 h-12 w-full rounded-2xl border border-slate-200 bg-white px-3 text-lg font-bold text-slate-800 outline-none focus:border-brand-400"
            @change="resetTimer"
          />
        </label>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="min-h-12 rounded-2xl px-4 text-base font-bold text-white shadow-sm transition"
            :class="timerRunning ? 'bg-amber-500 hover:bg-amber-600' : 'bg-emerald-600 hover:bg-emerald-700'"
            @click="toggleTimer"
          >
            {{ timerRunning ? t('classTools.pause') : timerRemaining <= 0 ? t('classTools.restart') : t('classTools.start') }}
          </button>
          <button
            type="button"
            class="min-h-12 rounded-2xl bg-slate-100 px-4 text-base font-bold text-slate-700 transition hover:bg-slate-200"
            @click="resetTimer"
          >
            {{ t('classTools.reset') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

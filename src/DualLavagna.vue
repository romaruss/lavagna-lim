<script setup lang="ts">
import { createApp, h, onBeforeUnmount, onMounted, ref, type App as VueApp } from 'vue';
import { createPinia } from 'pinia';
import LavagnaWorkspace from './LavagnaWorkspace.vue';
import { t } from './i18n';

const props = defineProps<{ transparent?: boolean }>();
const emit = defineEmits<{ (e: 'exit'): void; (e: 'toggle-transparent'): void }>();

const leftHost = ref<HTMLDivElement | null>(null);
const rightHost = ref<HTMLDivElement | null>(null);
let leftApp: VueApp | null = null;
let rightApp: VueApp | null = null;

function mountLane(
  host: HTMLDivElement,
  labelKey: 'dual.user1' | 'dual.user2',
): VueApp {
  const app = createApp({
    render: () =>
      h(LavagnaWorkspace, {
        mode: 'dual-pane',
        persist: false,
        laneLabelKey: labelKey,
        transparent: props.transparent,
        onToggleTransparent: () => emit('toggle-transparent'),
      }),
  });
  app.use(createPinia());
  app.mount(host);
  return app;
}

onMounted(() => {
  if (leftHost.value) leftApp = mountLane(leftHost.value, 'dual.user1');
  if (rightHost.value) rightApp = mountLane(rightHost.value, 'dual.user2');
});

onBeforeUnmount(() => {
  leftApp?.unmount();
  rightApp?.unmount();
  leftApp = null;
  rightApp = null;
});
</script>

<template>
  <div
    class="relative flex h-full w-full gap-1.5 overflow-hidden bg-slate-200 p-1.5 pt-13"
    :class="props.transparent ? 'bg-transparent' : 'bg-slate-200'"
  >
    <div class="pointer-events-auto absolute left-1/2 top-2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-white/80 bg-white/95 px-2 py-1.5 shadow-lg backdrop-blur">
      <span class="hidden text-xs font-bold text-slate-600 sm:inline">
        {{ t('dual.title') }}
      </span>
      <button
        type="button"
        class="min-h-8 rounded-xl bg-brand-600 px-3 text-xs font-bold text-white transition hover:bg-brand-700"
        @click="emit('exit')"
      >
        {{ t('dual.exit') }}
      </button>
    </div>
    <div
      ref="leftHost"
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl border-2 shadow-lg"
      :class="props.transparent ? 'border-white/40 bg-transparent' : 'border-white bg-slate-100'"
      :aria-label="t('dual.board1')"
    />
    <div
      ref="rightHost"
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl border-2 shadow-lg"
      :class="props.transparent ? 'border-white/40 bg-transparent' : 'border-white bg-slate-100'"
      :aria-label="t('dual.board2')"
    />
  </div>
</template>

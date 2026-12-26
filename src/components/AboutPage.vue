<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { APP_VERSION, getAppVersion, isDesktop } from '../desktop';
import { t } from '../i18n';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'close'): void }>();

const version = ref(APP_VERSION);
const faviconUrl = `${import.meta.env.BASE_URL}favicon.svg`;
const runtimeLabel = computed(() =>
  isDesktop() ? t('about.desktop') : t('about.web'),
);

async function loadVersion(): Promise<void> {
  version.value = await getAppVersion();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open) {
    event.preventDefault();
    emit('close');
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) void loadVersion();
  },
);

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  void loadVersion();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <Transition name="fade">
    <div
      v-if="open"
      class="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm"
      @click.self="emit('close')"
    >
      <div
        class="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-white/80 bg-white p-5 shadow-2xl sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3">
            <img
              :src="faviconUrl"
              alt=""
              class="h-12 w-12 shrink-0 rounded-2xl shadow-sm"
            />
            <div>
              <p class="text-[11px] font-bold uppercase tracking-wider text-brand-600">
                {{ t('about.eyebrow') }}
              </p>
              <h2 id="about-title" class="font-display text-2xl font-bold text-brand-700">
                {{ t('about.title') }}
              </h2>
            </div>
          </div>
          <button
            type="button"
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-lg font-bold text-slate-600 transition hover:bg-slate-200"
            :aria-label="t('about.closeAria')"
            @click="emit('close')"
          >
            ×
          </button>
        </div>

        <p class="mt-4 text-sm font-semibold leading-relaxed text-slate-600">
          {{ t('about.description') }}
        </p>

        <div class="mt-4 rounded-2xl border border-brand-100 bg-brand-50/70 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-bold uppercase tracking-wide text-brand-700">
              {{ t('about.version') }}
            </span>
            <span class="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 ring-1 ring-brand-100">
              {{ runtimeLabel }}
            </span>
          </div>
          <p class="mt-2 font-display text-3xl font-bold text-brand-700">
            v{{ version }}
          </p>
        </div>

        <dl class="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          <div class="rounded-2xl bg-slate-50 p-3">
            <dt class="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              {{ t('about.author') }}
            </dt>
            <dd class="mt-0.5 font-bold text-slate-700">Massimo Russo</dd>
          </div>
          <div class="rounded-2xl bg-slate-50 p-3">
            <dt class="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              {{ t('about.website') }}
            </dt>
            <dd class="mt-0.5 truncate">
              <a
                class="font-bold text-brand-700 underline-offset-2 hover:underline"
                href="https://limee.pages.dev"
                target="_blank"
                rel="noopener noreferrer"
              >
                limee.pages.dev
              </a>
            </dd>
          </div>
        </dl>

        <p class="mt-4 text-xs font-semibold leading-relaxed text-slate-500">
          {{ t('about.licenseNote') }}
        </p>
        <p class="mt-1 text-xs font-semibold text-slate-400">
          {{ t('about.copyright') }}
        </p>

        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <a
            class="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-100 px-4 text-sm font-bold text-amber-900 ring-1 ring-amber-200 transition hover:bg-amber-200"
            href="https://github.com/romaruss/limee"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span aria-hidden="true">⭐</span>
            {{ t('app.starGithub') }}
          </a>
          <a
            class="inline-flex min-h-10 items-center justify-center rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-200"
            href="https://github.com/romaruss/limee"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ t('app.sourceCode') }}
          </a>
          <a
            class="inline-flex min-h-10 items-center justify-center rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-700 transition hover:bg-slate-200"
            href="https://github.com/romaruss/limee/blob/main/LICENSE"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ t('app.license') }}
          </a>
          <button
            type="button"
            class="inline-flex min-h-10 items-center justify-center rounded-xl bg-brand-600 px-5 text-sm font-bold text-white transition hover:bg-brand-700"
            @click="emit('close')"
          >
            {{ t('app.close') }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}
.fade-leave-active {
  pointer-events: none;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>

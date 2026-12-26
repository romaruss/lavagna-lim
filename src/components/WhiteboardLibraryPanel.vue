<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { t, tc, localeTag } from '../i18n';
import { formatDayHeading } from '../library';
import type { WhiteboardProfile, WhiteboardSaveSummary } from '../types';

const props = withDefaults(
  defineProps<{
    open: boolean;
    profile: WhiteboardProfile | null;
    saves: WhiteboardSaveSummary[];
    activeSaveId?: string | null;
    busy?: boolean;
  }>(),
  {
    activeSaveId: null,
    busy: false,
  },
);

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'open-save', saveId: string): void;
  (e: 'new-save'): void;
  (e: 'delete-save', save: WhiteboardSaveSummary): void;
  (e: 'switch-profile'): void;
}>();

const groups = computed(() => {
  const grouped = new Map<string, WhiteboardSaveSummary[]>();
  for (const save of props.saves) {
    const items = grouped.get(save.dateKey);
    if (items) items.push(save);
    else grouped.set(save.dateKey, [save]);
  }
  return Array.from(grouped.entries()).map(([dateKey, saves]) => ({
    dateKey,
    label: formatDayHeading(dateKey),
    saves,
  }));
});

function formatUpdated(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(localeTag.value, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open) emit('close');
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <Transition name="fade">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm"
      @click.self="emit('close')"
    >
      <div
        class="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/80 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="whiteboard-library-title"
      >
        <div class="flex items-start justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
          <div class="min-w-0">
            <p class="text-[11px] font-bold uppercase tracking-wider text-brand-600">
              {{ profile ? profile.name : t('app.workspaceTitle') }}
            </p>
            <h2
              id="whiteboard-library-title"
              class="font-display text-xl font-bold text-brand-700 sm:text-2xl"
            >
              {{ t('library.title') }}
            </h2>
            <p class="mt-1 text-xs font-semibold text-slate-500">
              {{ t('library.subtitle') }}
            </p>
          </div>
          <button
            type="button"
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200"
            :aria-label="t('library.closeAria')"
            :title="t('library.closeTitle')"
            @click="emit('close')"
          >
            <svg
              viewBox="0 0 24 24"
              class="h-5 w-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-5">
          <button
            type="button"
            class="min-h-11 rounded-2xl bg-brand-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="busy || !profile"
            @click="emit('new-save')"
          >
            {{ t('library.newSave') }}
          </button>
          <button
            type="button"
            class="min-h-11 rounded-2xl bg-white px-4 text-sm font-bold text-slate-700 ring-1 ring-slate-200 transition hover:bg-brand-50 disabled:opacity-50"
            :disabled="busy"
            @click="emit('switch-profile')"
          >
            {{ t('library.switchProfile') }}
          </button>
          <span class="ml-auto text-xs font-semibold text-slate-400">
            {{ tc('library.saveCount', saves.length) }}
          </span>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div
            v-if="!groups.length"
            class="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm font-semibold text-slate-500"
          >
            {{ t('library.empty') }}
          </div>

          <div v-else class="space-y-5">
            <section v-for="group in groups" :key="group.dateKey">
              <h3
                class="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500"
              >
                {{ group.label }}
              </h3>
              <div class="grid gap-2">
                <article
                  v-for="save in group.saves"
                  :key="save.id"
                  class="flex flex-col gap-3 rounded-2xl border p-3 transition sm:flex-row sm:items-center"
                  :class="
                    save.id === activeSaveId
                      ? 'border-brand-300 bg-brand-50/60'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  "
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <p class="min-w-0 break-words text-sm font-bold text-slate-700">
                        {{ save.title }}
                      </p>
                      <span
                        class="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                        :class="
                          save.kind === 'daily'
                            ? 'bg-sky-100 text-sky-700'
                            : 'bg-amber-100 text-amber-700'
                        "
                      >
                        {{ save.kind === 'daily' ? t('library.kindDaily') : t('library.kindManual') }}
                      </span>
                      <span
                        v-if="save.id === activeSaveId"
                        class="rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"
                      >
                        {{ t('library.openBadge') }}
                      </span>
                    </div>
                    <p class="mt-1 text-xs font-semibold text-slate-400">
                      {{ tc('library.pageCount', save.pageCount) }} ·
                      {{ tc('library.objectCount', save.objectCount) }} ·
                      {{ t('library.updatedAt', { time: formatUpdated(save.updatedAt) }) }}
                    </p>
                  </div>

                  <div class="flex shrink-0 items-center gap-2">
                    <button
                      v-if="save.id !== activeSaveId"
                      type="button"
                      class="min-h-10 rounded-xl bg-brand-50 px-3 text-xs font-bold text-brand-700 transition hover:bg-brand-100 disabled:opacity-50"
                      :disabled="busy"
                      :aria-label="t('library.openAria', { title: save.title })"
                      @click="emit('open-save', save.id)"
                    >
                      {{ t('library.open') }}
                    </button>
                    <button
                      type="button"
                      class="flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-40"
                      :disabled="busy"
                      :aria-label="t('library.deleteAria', { title: save.title })"
                      @click="emit('delete-save', save)"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        class="h-4 w-4"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5" />
                      </svg>
                      {{ t('library.delete') }}
                    </button>
                  </div>
                </article>
              </div>
            </section>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-5">
          <div class="flex flex-wrap gap-x-2 text-[11px] font-bold text-slate-500">
            <a
              class="text-brand-700 underline-offset-2 hover:underline"
              href="https://github.com/romaruss/limee"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t('app.sourceCode') }}
            </a>
            <span aria-hidden="true">·</span>
            <a
              class="text-brand-700 underline-offset-2 hover:underline"
              href="https://github.com/romaruss/limee/blob/main/LICENSE"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t('app.license') }}
            </a>
            <span aria-hidden="true">·</span>
            <a
              class="text-amber-700 underline-offset-2 hover:underline"
              href="https://github.com/romaruss/limee"
              target="_blank"
              rel="noopener noreferrer"
            >
              ⭐ {{ t('app.starGithub') }}
            </a>
          </div>
          <button
            type="button"
            class="min-h-10 rounded-2xl bg-white px-4 text-sm font-bold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-100"
            @click="emit('close')"
          >
            {{ t('library.close') }}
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

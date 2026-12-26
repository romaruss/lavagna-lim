<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { WhiteboardProfile } from '../types';
import { t } from '../i18n';
import LanguageSelect from './LanguageSelect.vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    profiles: WhiteboardProfile[];
    activeProfileId?: string | null;
    canClose?: boolean;
    busy?: boolean;
  }>(),
  {
    activeProfileId: null,
    canClose: false,
    busy: false,
  },
);

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'select', profile: WhiteboardProfile): void;
  (e: 'create', name: string): void;
  (e: 'delete', profile: WhiteboardProfile): void;
}>();

const name = ref('');

const trimmedName = ref(false);

function submit(): void {
  const value = name.value.trim();
  if (!value || props.busy) return;
  trimmedName.value = false;
  emit('create', value);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.open && props.canClose) {
    emit('close');
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      name.value = '';
      trimmedName.value = false;
    }
  },
);

watch(name, (value) => {
  if (value && trimmedName.value) trimmedName.value = false;
});

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <Transition name="fade">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm"
      @click.self="canClose && emit('close')"
    >
      <div
        class="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/80 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="whiteboard-profile-title"
      >
        <div class="flex items-start justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
          <div>
            <p class="text-[11px] font-bold uppercase tracking-wider text-brand-600">
              {{ t('app.workspaceTitle') }}
            </p>
            <h2
              id="whiteboard-profile-title"
              class="font-display text-xl font-bold text-brand-700 sm:text-2xl"
            >
              {{ t('profiles.title') }}
            </h2>
            <p class="mt-1 text-xs font-semibold text-slate-500 sm:text-sm">
              {{
                profiles.length
                  ? t('profiles.hintChoose')
                  : t('profiles.hintCreate')
              }}
            </p>
          </div>
          <button
            v-if="canClose"
            type="button"
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200"
            :aria-label="t('profiles.closeAria')"
            :title="t('profiles.closeTitle')"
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

        <div class="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div v-if="profiles.length" class="grid gap-2">
            <div
              v-for="profile in profiles"
              :key="profile.id"
              class="flex items-center gap-2 rounded-2xl border p-2 transition"
              :class="
                profile.id === activeProfileId
                  ? 'border-brand-300 bg-brand-50/60'
                  : 'border-slate-200 bg-white hover:border-brand-200 hover:bg-brand-50/40'
              "
            >
              <button
                type="button"
                class="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 text-left disabled:opacity-50"
                :disabled="busy"
                :aria-label="t('profiles.openAria', { name: profile.name })"
                @click="emit('select', profile)"
              >
                <span
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-base font-bold text-brand-700"
                  aria-hidden="true"
                >
                  {{ profile.name.slice(0, 1).toUpperCase() }}
                </span>
                <span class="min-w-0">
                  <span class="block truncate text-sm font-bold text-slate-700">
                    {{ profile.name }}
                  </span>
                  <span
                    v-if="profile.id === activeProfileId"
                    class="block text-[11px] font-bold text-brand-600"
                  >
                    {{ t('profiles.inUse') }}
                  </span>
                  <span v-else class="block text-[11px] font-semibold text-slate-400">
                    {{ t('profiles.openSaves') }}
                  </span>
                </span>
              </button>
              <button
                type="button"
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                :disabled="busy"
                :aria-label="t('profiles.deleteAria', { name: profile.name })"
                :title="t('profiles.deleteAria', { name: profile.name })"
                @click="emit('delete', profile)"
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
                  <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5" />
                </svg>
              </button>
            </div>
          </div>

          <form class="mt-4 rounded-2xl bg-slate-50 p-3" @submit.prevent="submit">
            <label
              for="whiteboard-profile-name"
              class="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500"
            >
              {{ t('profiles.newProfile') }}
            </label>
            <div class="flex flex-col gap-2 sm:flex-row">
              <input
                id="whiteboard-profile-name"
                v-model="name"
                type="text"
                maxlength="40"
                autocomplete="off"
                :placeholder="t('profiles.namePlaceholder')"
                class="min-h-12 min-w-0 flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                :aria-label="t('profiles.nameAria')"
                @blur="trimmedName = !name.trim()"
              />
              <button
                type="submit"
                class="min-h-12 shrink-0 rounded-2xl bg-brand-600 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="busy || !name.trim()"
              >
                {{ t('profiles.create') }}
              </button>
            </div>
            <p v-if="trimmedName" class="mt-2 text-xs font-semibold text-red-600">
              {{ t('profiles.nameRequired') }}
            </p>
          </form>
        </div>

        <div class="border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-[11px] font-semibold text-slate-500 sm:px-5">
          <div class="mb-2 flex justify-end">
            <LanguageSelect />
          </div>
          <p class="m-0">{{ t('profiles.footer') }}</p>
          <p class="mb-0 mt-2 flex flex-wrap gap-x-2 gap-y-1">
            <a
              class="font-bold text-brand-700 underline-offset-2 hover:underline"
              href="https://github.com/romaruss/limee"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t('app.sourceCode') }}
            </a>
            <span aria-hidden="true">·</span>
            <a
              class="font-bold text-brand-700 underline-offset-2 hover:underline"
              href="https://github.com/romaruss/limee/blob/main/LICENSE"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t('app.license') }}
            </a>
            <span aria-hidden="true">·</span>
            <a
              class="font-bold text-amber-700 underline-offset-2 hover:underline"
              href="https://github.com/romaruss/limee"
              target="_blank"
              rel="noopener noreferrer"
            >
              ⭐ {{ t('app.starGithub') }}
            </a>
          </p>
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

<script setup lang="ts">
import { computed } from 'vue';
import {
  isSupportedLocale,
  locale,
  setLocale,
  SUPPORTED_LOCALES,
  t,
  type MessageKey,
} from '../i18n';

const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });

const languageOptions = computed(() =>
  SUPPORTED_LOCALES.map((code) => ({
    code,
    label: t(`language.${code}` as MessageKey),
  })),
);

function onChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  if (isSupportedLocale(value)) setLocale(value);
}
</script>

<template>
  <label
    v-if="props.compact"
    class="relative flex h-12 w-[58px] shrink-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 text-[10px] font-bold leading-none text-slate-700 transition hover:bg-brand-50 focus-within:ring-2 focus-within:ring-brand-300"
    :title="t('language.label')"
  >
    <svg
      viewBox="0 0 24 24"
      class="h-5 w-5"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.7 2.7 4 5.7 4 9s-1.3 6.3-4 9c-2.7-2.7-4-5.7-4-9s1.3-6.3 4-9z" />
    </svg>
    <span class="max-w-full truncate" aria-hidden="true">{{ locale.toUpperCase() }}</span>
    <select
      :value="locale"
      class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      :aria-label="t('language.selectAria')"
      @change="onChange"
    >
      <option v-for="option in languageOptions" :key="option.code" :value="option.code">
        {{ option.label }}
      </option>
    </select>
  </label>
  <label
    v-else
    class="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500"
  >
    <span>{{ t('language.label') }}</span>
    <select
      :value="locale"
      class="min-h-9 rounded-xl border border-slate-200 bg-white px-2 text-[11px] font-bold text-slate-700 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
      :aria-label="t('language.selectAria')"
      @change="onChange"
    >
      <option v-for="option in languageOptions" :key="option.code" :value="option.code">
        {{ option.label }}
      </option>
    </select>
  </label>
</template>

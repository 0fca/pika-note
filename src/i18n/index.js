import { createI18n } from 'vue-i18n';
import { messages } from './messages.mjs';
import { detectLocale, slavicPluralRule, ukrainianPluralRule } from './locale.mjs';

export const dateTimeFormats = Object.fromEntries(['en', 'pl', 'uk'].map(locale => [locale, {
  short: { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
}]));

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: detectLocale(),
  fallbackLocale: 'en',
  messages,
  datetimeFormats: dateTimeFormats,
  pluralRules: { pl: slavicPluralRule, uk: ukrainianPluralRule }
});

export const t = (...args) => i18n.global.t(...args);
export function formatDate(value) {
  if (value == null || value === '') return null;
  try {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : i18n.global.d(date, 'short');
  } catch {
    return null;
  }
}

export function initializeLocale() {
  if (typeof document !== 'undefined') document.documentElement.lang = i18n.global.locale.value;
}

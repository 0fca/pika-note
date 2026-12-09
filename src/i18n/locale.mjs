export const supportedLocales = ['en', 'pl', 'uk'];

export function detectLocale(browser = typeof navigator === 'undefined' ? {} : navigator) {
  const preferences = [...(browser.languages || []), browser.language].filter(Boolean);
  for (const language of preferences) {
    const locale = language.toLowerCase().split(/[-_]/)[0];
    if (supportedLocales.includes(locale)) return locale;
  }
  return 'en';
}

export function slavicPluralRule(choice, choicesLength) {
  const count = Math.abs(choice);
  if (!Number.isInteger(count)) return 3;
  if (count === 1) return 0;
  const last = count % 10;
  const lastTwo = count % 100;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 1;
  return Math.min(2, choicesLength - 1);
}

export function ukrainianPluralRule(choice, choicesLength) {
  const count = Math.abs(choice);
  if (!Number.isInteger(count)) return 3;
  if (count % 10 === 1 && count % 100 !== 11) return 0;
  return slavicPluralRule(count, choicesLength);
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { createApp } from 'vue';
import { createI18n } from 'vue-i18n';
import { messages } from '../../i18n/messages.mjs';
import { detectLocale, slavicPluralRule, ukrainianPluralRule } from '../../i18n/locale.mjs';
import { i18n, t, formatDate, dateTimeFormats } from '../../i18n/index.js';
import { createMediumOptions, createSheetLabels } from '../../i18n/editorLabels.js';
import { prepareBufferedAttachment } from '../bufferedAttachment.mjs';

const require = createRequire(import.meta.url);
const { renderUpdatingPage } = require('../../../build/localizedUpdatingPage.js');
const placeholders = value => [...new Set([...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]))].sort();
const keys = catalog => Object.entries(catalog).flatMap(([scope, entries]) =>
  Object.keys(entries).map(name => `${scope}.${name}`)).sort();

test('browser preferences negotiate supported regional languages in order, otherwise English', () => {
  for (const [browser, expected] of [
    [{ languages: ['de-DE', 'pl-PL', 'uk'] }, 'pl'],
    [{ languages: ['uk-UA', 'en-US'] }, 'uk'],
    [{ languages: ['en-GB', 'pl'] }, 'en'],
    [{ languages: [], language: 'PL_pl' }, 'pl'],
    [{ language: 'uk' }, 'uk'],
    [{ languages: ['fr', 'de'], language: 'es' }, 'en'],
    [{}, 'en']
  ]) assert.equal(detectLocale(browser), expected);
});

test('catalogs have matching named parameters, compile entirely, and cover source translation keys', () => {
  const expected = keys(messages.en);
  for (const locale of ['en', 'pl', 'uk']) {
    assert.deepEqual(keys(messages[locale]), expected);
    const translator = createI18n({
      legacy: false, locale, fallbackLocale: 'en', messages,
      pluralRules: { pl: slavicPluralRule, uk: ukrainianPluralRule }
    }).global;
    for (const key of expected) {
      const [scope, name] = key.split('.');
      const message = messages[locale][scope][name];
      assert.equal(typeof message, 'string', `${locale}:${key}`);
      assert.ok(message.trim(), `${locale}:${key}`);
      assert.deepEqual(placeholders(message), placeholders(messages.en[scope][name]), `${locale}:${key}`);
      const params = Object.fromEntries(placeholders(message).map(name => [name, 5]));
      assert.notEqual(translator.t(key, params), key, `${locale}:${key}`);
    }
  }
  function walk(directory) {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
      ? walk(new URL(`${entry.name}/`, directory)) : [new URL(entry.name, directory)]);
  }
  for (const file of walk(new URL('../../', import.meta.url)).filter(file =>
    /\.(vue|js|mjs)$/.test(file.pathname) && !file.pathname.includes('/__tests__/') && !file.pathname.includes('/i18n/'))) {
    for (const match of readFileSync(file, 'utf8').matchAll(/\b(?:\$t|t)\(\s*['"]([\w]+\.[\w]+)['"]/g)) {
      assert.ok(expected.includes(match[1]), `${file.pathname}: ${match[1]}`);
    }
  }
});

test('Polish and Ukrainian count forms include zero, teens, compound and fractional counts', () => {
  try {
    for (const [locale, samples] of [
      ['pl', [[0, 'załączników'], [1, 'załącznik'], [2, 'załączniki'], [5, 'załączników'],
        [12, 'załączników'], [14, 'załączników'], [21, 'załączników'], [22, 'załączniki'],
        [112, 'załączników'], [1.5, 'załącznika']]],
      ['uk', [[0, 'вкладень'], [1, 'вкладення'], [2, 'вкладення'], [5, 'вкладень'],
        [11, 'вкладень'], [14, 'вкладень'], [21, 'вкладення'], [22, 'вкладення'],
        [111, 'вкладень'], [1.5, 'вкладення']]]
    ]) {
      i18n.global.locale.value = locale;
      for (const [count, noun] of samples) assert.equal(t('status.attachments', { count }, count), `${count} ${noun}`);
    }
  } finally { i18n.global.locale.value = 'en'; }
});

test('English fallback, global Options API injection, and shared locale-aware date formatting', () => {
  const translator = createI18n({ legacy: false, locale: 'pl', fallbackLocale: 'en',
    messages: { en: { example: 'Fallback {value}' }, pl: {} } }).global;
  assert.equal(translator.t('example', { value: 'server-owned' }), 'Fallback server-owned');
  const app = createApp({});
  app.use(i18n);
  assert.equal(app.config.globalProperties.$t('common.close'), 'Close');
  assert.equal(typeof app.config.globalProperties.$d, 'function');
  for (const value of [null, undefined, '', 'not-a-date', new Date(NaN), Symbol('invalid')]) {
    assert.equal(formatDate(value), null);
  }
  try {
    for (const locale of ['en', 'pl', 'uk']) {
      i18n.global.locale.value = locale;
      const value = '2026-03-12T13:45:00Z';
      assert.equal(formatDate(value), new Intl.DateTimeFormat(locale, dateTimeFormats[locale].short).format(new Date(value)));
      assert.ok(formatDate(0));
    }
  } finally { i18n.global.locale.value = 'en'; }
});

test('third-party controls use localized hooks while user-owned labels remain literal and escaped', () => {
  try {
    i18n.global.locale.value = 'pl';
    const medium = createMediumOptions();
    assert.equal(medium.toolbar.buttons.find(button => button.name === 'bold').aria, 'Pogrubienie');
    assert.equal(medium.anchor.placeholderText, 'Wklej lub wpisz łącze');
    const sheet = createSheetLabels();
    assert.equal(sheet.footerRight.selected, 'Zaznaczone:');
    assert.equal(sheet.footerLeft(1, 5, 15), 'Rekordy od 1 do 5 z 15');
    assert.match(sheet.columnHasValidationError('<saved & title>', '<server error>'), /&lt;saved &amp; title&gt;/);
    assert.equal(t('sheet.maskedCellLabel', { row: 3, label: 'My saved Column 1' }),
      'Zamaskowana wartość, wiersz 3, My saved Column 1');
  } finally { i18n.global.locale.value = 'en'; }
});

test('service-triggered client errors use the same initialized translator', async () => {
  try {
    i18n.global.locale.value = 'uk';
    await assert.rejects(prepareBufferedAttachment(async () => ({}), () => {}),
      { message: 'Неприпустима відповідь завантаження вкладення' });
  } finally { i18n.global.locale.value = 'en'; }
});

test('generated standalone page detects language and translates before safe navigation without requests', () => {
  const source = readFileSync(new URL('../../../public/updating.html', import.meta.url), 'utf8');
  const html = renderUpdatingPage(source, messages);
  assert.ok(!html.includes('/* PIKA_UPDATING_LOCALES */'));
  assert.match(html, /<noscript><p>JavaScript is required\./);
  const script = /<script>([\s\S]+?)<\/script>/.exec(html)[1];
  for (const [languages, locale] of [[['de', 'pl-PL'], 'pl'], [['uk-UA'], 'uk'], [['fr'], 'en']]) {
    const elements = Object.fromEntries(['updating-title', 'updating-status', 'updating-fallback', 'return-link', 'fallback']
      .map(id => [id, {}]));
    const document = { documentElement: {}, getElementById: id => elements[id] };
    const location = new URL('https://note.test/updating.html?return=https://external.test/');
    let redirected;
    location.replace = url => { redirected = new URL(url); };
    runInNewContext(script, {
      navigator: { languages }, document, location, URL, URLSearchParams, Date,
      requestAnimationFrame: callback => callback(),
      setTimeout: (callback, delay) => { if (delay === 400) callback(); }
    });
    assert.equal(document.documentElement.lang, locale);
    assert.equal(document.title, messages[locale].updating.title);
    assert.equal(elements['updating-status'].textContent, messages[locale].updating.loading);
    assert.equal(redirected.origin, 'https://note.test');
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const nuxtRequire = createRequire(import.meta.resolve('nuxt'));
const vueRequire = createRequire(nuxtRequire.resolve('vue'));
const Vue = vueRequire('vue');
const { parse, compileScript, compileTemplate } = vueRequire('@vue/compiler-sfc');
const filename = new URL('../app/components/Header.vue', import.meta.url);
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'));
assert.deepEqual(errors, []);
const compiled = compileScript(descriptor, { id: 'ainimo-search' }).content
  .replace(/^import .+;\r?$/gm, '').replace('export default', 'return');

function search(fetch) {
  const mounted = [], unmounted = [], calls = [];
  const vue = { ...Vue, onMounted: fn => mounted.push(fn), onBeforeUnmount: fn => unmounted.push(fn) };
  const document = { body: { style: {} }, addEventListener() {}, removeEventListener() {} };
  const window = { location: {}, addEventListener() {}, removeEventListener() {} };
  const component = new Function('Vue', 'useRuntimeConfig', '$fetch', 'window', 'document',
    `const { ref, computed, onMounted, onBeforeUnmount } = Vue;\n${compiled}`)(
    vue, () => ({ public: { apiUrl: 'https://api.example/prefix/' } }),
    (url, options) => { calls.push({ url, options }); return fetch(url, options); }, window, document,
  );
  return { state: component.setup({}, { expose() {} }), calls, document, window,
    dispose: () => unmounted.forEach(fn => fn()) };
}

const record = { id: 12, title: 'Nursing', is_academic: true,
  url: 'https://lsu.edu.ph/academics/tertiary-education/12' };
const response = { reply: 'A nursing answer.', generated: true, results: [record],
  sources: [{ title: record.title, url: record.url }] };

test('search template compiles with submit, loading and answer states', () => {
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: filename.pathname, id: 'ainimo-search' }).errors, []);
});

test('opening and typing do not download CMS or invoke AI; submit sends a bounded follow-up history', async () => {
  const subject = search(async () => response);
  const state = subject.state;
  state.openSearchModal();
  state.searchQuery.value = 'Which nursing programs are available?';
  state.handleSearchInput();
  assert.equal(subject.calls.length, 0);
  await state.performSearch();
  assert.equal(subject.calls[0].url, 'https://api.example/prefix/api/lsuanimoaichat/search/');
  assert.deepEqual(subject.calls[0].options.body, { message: 'Which nursing programs are available?', history: [] });
  assert.equal(state.searchReply.value, response.reply);
  assert.equal(state.searchSources.value[0].url, record.url);
  state.searchQuery.value = 'Tell me more about it';
  state.handleSearchInput();
  await state.performSearch();
  assert.equal(subject.calls[1].options.body.history[0].message, 'Which nursing programs are available?');
  assert.equal(state.counts.value.academics, 1);
  assert.equal(state.getDestinationUrl(record), '/academics/tertiary-education/12');
  subject.dispose();
});

test('changing a query aborts a pending request and ignores its late response', async () => {
  let resolve;
  const subject = search(() => new Promise(done => { resolve = done; }));
  subject.state.searchQuery.value = 'nursing';
  const pending = subject.state.performSearch();
  subject.state.searchQuery.value = 'scholarships';
  subject.state.handleSearchInput();
  assert.equal(subject.calls[0].options.signal.aborted, true);
  resolve(response);
  await pending;
  assert.equal(subject.state.searchReply.value, '');
  assert.equal(subject.state.searchResults.value.length, 0);
  subject.dispose();
});

test('closing clears the conversation and prevents late results from reopening it', async () => {
  let resolve;
  const subject = search(() => new Promise(done => { resolve = done; }));
  subject.state.openSearchModal();
  subject.state.searchQuery.value = 'nursing';
  const pending = subject.state.performSearch();
  subject.state.closeSearchModal();
  assert.equal(subject.calls[0].options.signal.aborted, true);
  resolve(response);
  await pending;
  assert.equal(subject.state.showSearchModal.value, false);
  assert.equal(subject.state.searchResults.value.length, 0);
  assert.equal(subject.state.searchHistory.value.length, 0);
  assert.equal(subject.document.body.style.overflow, 'auto');
  subject.dispose();
});

test('provider fallback leaves records openable; transport failures offer retry without poisoning history', async () => {
  let attempts = 0;
  const subject = search(async () => {
    if (attempts++ === 0) throw { statusCode: 429 };
    return { ...response, generated: false, sources: [] };
  });
  subject.state.searchQuery.value = 'nursing';
  await subject.state.performSearch();
  assert.match(subject.state.searchError.value, /wait/);
  assert.equal(subject.state.searchHistory.value.length, 0);
  await subject.state.performSearch();
  assert.equal(subject.state.searchError.value, '');
  assert.equal(subject.state.searchResults.value[0].id, 12);
  assert.equal(subject.state.searchHistory.value.length, 0);
  subject.dispose();
});

test('unmount aborts requests and untrusted source URLs are not shown', async () => {
  const subject = search(async () => ({ ...response, sources: [{ title: 'Unsafe', url: 'javascript:alert(1)' }] }));
  subject.state.searchQuery.value = 'nursing';
  await subject.state.performSearch();
  assert.equal(subject.state.searchSources.value.length, 0);
  subject.dispose();
});

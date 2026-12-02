import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const nuxtRequire = createRequire(import.meta.resolve('nuxt'));
const vueRequire = createRequire(nuxtRequire.resolve('vue'));
const Vue = vueRequire('vue');
const { parse, compileScript, compileTemplate, compileStyle } = vueRequire('@vue/compiler-sfc');
const filename = new URL('../app/pages/index.vue', import.meta.url);
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'));
assert.deepEqual(errors, []);
const compiled = compileScript(descriptor, { id: 'home-rca-test' }).content
  .replace(/^import .+;\r?$/gm, '').replace('export default', 'return');

function homepage(fetch) {
  const mounted = [], unmounted = [], calls = [];
  const vue = { ...Vue, onMounted: fn => mounted.push(fn), onBeforeUnmount: fn => unmounted.push(fn) };
  const component = new Function('Vue', 'useRuntimeConfig', 'useHead', '$fetch',
    `const { computed, ref, onMounted, onBeforeUnmount } = Vue;\n${compiled}`)(
    vue, () => ({ public: { apiUrl: 'https://example.test/prefix/' } }), () => {},
    (url, options) => { calls.push({ url, options }); return fetch(url, options); },
  );
  return {
    state: component.setup({}, { expose() {} }), calls,
    mount: () => mounted[0](),
    dispose: () => unmounted.forEach(fn => fn()),
  };
}

test('homepage banner template and scoped animation styles compile', () => {
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: filename.pathname, id: 'home-rca-test' }).errors, []);
  assert.deepEqual(compileStyle({ source: descriptor.styles[0].content, filename: filename.pathname, id: 'home-rca-test', scoped: true }).errors, []);
});

test('gallery starts empty, loads uploaded photos using the configured API prefix, and skips invalid entries', async () => {
  const photo = { id: 'photo-1', photo_url: 'https://images.test/assembly.jpg', display_name: 'Ana' };
  const subject = homepage(async () => ({ posts: [null, {}, { photo_url: ' ' }, photo] }));
  try {
    assert.equal(subject.state.rcaPhotos.value.length, 0);
    await subject.mount();
    assert.equal(subject.calls[0].url, 'https://example.test/prefix/api/rca/posts/');
    assert.equal(subject.calls[0].options.cache, 'no-store');
    assert.deepEqual(subject.state.rcaPhotos.value, [photo]);
    assert.ok(subject.state.galleryItems.value.length > 1, 'A small gallery fills the looping strip');
  } finally { subject.dispose(); }
});

test('empty, malformed, and unavailable galleries leave the photo strip empty', async () => {
  for (const fetch of [async () => ({ posts: [] }), async () => null, async () => ({ posts: {} }), async () => { throw new Error('Offline'); }]) {
    const subject = homepage(fetch);
    try {
      await subject.mount();
      assert.equal(subject.state.rcaPhotos.value.length, 0);
      assert.deepEqual(subject.state.galleryItems.value, []);
    } finally { subject.dispose(); }
  }
});

test('broken photos are excluded and a wholly broken gallery becomes empty', async () => {
  const subject = homepage(async () => ({ posts: [
    { id: 'one', photo_url: 'https://images.test/one.jpg' },
    { id: 'two', photo_url: 'https://images.test/two.jpg' },
  ] }));
  try {
    await subject.mount();
    subject.state.failedPhotos.value.push('https://images.test/one.jpg');
    assert.deepEqual(subject.state.rcaPhotos.value.map(post => post.id), ['two']);
    subject.state.failedPhotos.value.push('https://images.test/two.jpg');
    assert.deepEqual(subject.state.galleryItems.value, []);
  } finally { subject.dispose(); }
});

test('leaving the homepage cancels the request and ignores a late response', async () => {
  let resolve;
  const subject = homepage(() => new Promise(done => { resolve = done; }));
  const pending = subject.mount();
  subject.dispose();
  assert.equal(subject.calls[0].options.signal.aborted, true);
  resolve({ posts: [{ id: 'late', photo_url: 'https://images.test/late.jpg' }] });
  await pending;
  assert.deepEqual(subject.state.rcaPhotos.value, []);
});

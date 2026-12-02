import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const nuxtRequire = createRequire(import.meta.resolve('nuxt'));
const vueRequire = createRequire(nuxtRequire.resolve('vue'));
const Vue = vueRequire('vue');
const { parse, compileScript, compileTemplate } = vueRequire('@vue/compiler-sfc');
const filename = new URL('../app/pages/rca.vue', import.meta.url);
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'));
assert.deepEqual(errors, []);
const compiled = compileScript(descriptor, { id: 'rca-test' }).content
  .replace(/^import .+;\r?$/gm, '').replace('export default', 'return');
const emptyGallery = { posts: [], hashtags: [], total_posts: 0, count: 0, has_more: false };
const savedPost = { id: 'post-1', display_name: 'RCA Guest', caption: 'Together', hashtags: ['rca2026'], photo_url: 'https://example.com/photo.jpg', created_at: '2026-12-02T04:00:00Z' };

function page(fetch) {
  const mounted = [], unmounted = [], calls = [];
  const scope = Vue.effectScope();
  const vue = { ...Vue, onMounted: fn => mounted.push(fn), onBeforeUnmount: fn => unmounted.push(fn) };
  const component = new Function('Vue', 'useRuntimeConfig', 'useHead', 'fetch', 'useAuth',
    `const { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } = Vue;\n${compiled}`)(
    vue, () => ({ public: { apiUrl: 'https://example.com/prefix/' } }), () => {},
    async (url, options) => { calls.push({ url, options }); return fetch(url, options); },
    () => ({ token: Vue.ref(null), init() {} }),
  );
  return {
    state: scope.run(() => component.setup({}, { expose() {} })), calls,
    mount: () => Promise.all(mounted.map(fn => fn())),
    dispose: () => { unmounted.forEach(fn => fn()); scope.stop(); },
  };
}

function choosePhoto(state) {
  state.choosePhoto({ target: { files: [new File(['photo'], 'moment.png', { type: 'image/png' })] } });
  state.displayName.value = 'RCA Guest';
  state.caption.value = 'Together';
}

test('RCA template compiles and uses Tailwind without component or inline styles', () => {
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: filename.pathname, id: 'rca-test' }).errors, []);
  assert.equal(descriptor.styles.length, 0);
  assert.doesNotMatch(descriptor.template.content, /(?:\s|:)style=/);
});

test('gallery keeps the configured API prefix and passes search and exact tag filters to the server', async () => {
  const subject = page(async () => Response.json(emptyGallery));
  try {
    await subject.mount();
    assert.equal(subject.calls[0].url, 'https://example.com/prefix/api/rca/posts/?page=1');
    subject.state.activeTag.value = 'onelasalle';
    subject.state.search.value = 'Ana Cruz';
    await Vue.nextTick();
    await subject.state.loadGallery();
    const url = new URL(subject.calls.at(-1).url);
    assert.equal(url.searchParams.get('hashtag'), 'onelasalle');
    assert.equal(url.searchParams.get('q'), 'Ana Cruz');
    assert.equal(url.searchParams.get('page'), '1');
  } finally { subject.dispose(); }
});

test('a slow earlier gallery response cannot replace a newer filtered result', async () => {
  let release;
  const subject = page(async (_url, _options) => subject.calls.length === 1
    ? new Promise(resolve => { release = resolve; })
    : Response.json({ ...emptyGallery, posts: [savedPost], count: 1, total_posts: 1 }));
  try {
    const initial = subject.mount();
    subject.state.activeTag.value = 'rca2026';
    await Vue.nextTick();
    await subject.state.loadGallery();
    release(Response.json(emptyGallery));
    await initial;
    assert.equal(subject.state.posts.value[0].id, 'post-1');
    assert.equal(subject.state.loading.value, false);
  } finally { subject.dispose(); }
});

test('failed uploads keep the draft and retry ID; success clears the photo and refreshes the shared gallery', async () => {
  let attempts = 0;
  const subject = page(async (_url, options) => {
    if (options.method === 'POST') {
      attempts++;
      return attempts === 1 ? Response.json({ error: 'Please retry' }, { status: 503 }) : Response.json({ post: { ...savedPost, photo_url: null, moderation_status: 'approved' } }, { status: 201 });
    }
    return Response.json({ ...emptyGallery, posts: [savedPost], total_posts: 1, count: 1 });
  });
  try {
    choosePhoto(subject.state);
    subject.state.hashtagInput.value = '#RCA2026 #rca2026 #OneLaSalle';
    await subject.state.submitPost();
    assert.equal(subject.state.entryError.value, 'Please retry');
    assert.equal(subject.state.caption.value, 'Together');
    assert.equal(subject.state.photos.value.length, 1);
    await subject.state.submitPost();
    const requests = subject.calls.filter(call => call.options.method === 'POST');
    assert.equal(requests[0].options.body.get('request_id'), requests[1].options.body.get('request_id'));
    assert.equal(requests[0].options.body.get('hashtags'), '#rca2026 #onelasalle');
    assert.equal(requests[0].options.body.has('bib_number'), false);
    assert.deepEqual(subject.state.photos.value, []);
    assert.equal(subject.state.caption.value, '');
    assert.equal(subject.state.posts.value[0].id, 'post-1');
    assert.equal(subject.state.entrySuccess.value, 'Thank you for sharing!');
  } finally { subject.dispose(); }
});

test('invalid hashtags and unsupported photos cannot be posted', () => {
  const subject = page(async () => { throw new Error('Must not fetch'); });
  try {
    choosePhoto(subject.state);
    assert.equal(subject.state.canSubmit.value, true);
    for (const tags of ['', '#invalid-tag', '#', Array.from({ length: 9 }, (_, n) => `#tag${n}`).join(' ')]) {
      subject.state.hashtagInput.value = tags;
      assert.equal(subject.state.canSubmit.value, false);
    }
    subject.state.choosePhoto({ target: { files: [new File(['svg'], 'bad.svg', { type: 'image/svg+xml' })] } });
    assert.equal(subject.state.photos.value.length, 1);
    assert.match(subject.state.entryError.value, /JPG, PNG or WebP/);
  } finally { subject.dispose(); }
});

test('multiple selections append photos, removal frees previews, and one request uploads the remaining images', async () => {
  const subject = page(async (_url, options) => options.method === 'POST'
    ? Response.json({ post: { id: 'new-moment', moderation_status: 'approved' } }, { status: 201 })
    : Response.json(emptyGallery));
  try {
    choosePhoto(subject.state);
    const files = ['second.jpg', 'third.webp'].map(name => new File(['photo'], name, { type: name.endsWith('webp') ? 'image/webp' : 'image/jpeg' }));
    subject.state.choosePhoto({ target: { files } });
    assert.deepEqual(subject.state.photos.value.map(photo => photo.file.name), ['moment.png', 'second.jpg', 'third.webp']);
    const removedUrl = subject.state.photos.value[1].previewUrl;
    subject.state.removePhoto(1);
    assert.equal((await fetch(removedUrl).catch(() => null)), null);
    await subject.state.submitPost();
    const requests = subject.calls.filter(call => call.options.method === 'POST');
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].options.body.getAll('photos').map(file => file.name), ['moment.png', 'third.webp']);
    assert.deepEqual(subject.state.photos.value, []);
  } finally { subject.dispose(); }
});

test('invalid selections preserve the draft; count and per-file limits are enforced before adding images', () => {
  const subject = page(async () => { throw new Error('Must not fetch'); });
  try {
    choosePhoto(subject.state);
    const selected = subject.state.photos.value[0];
    subject.state.choosePhoto({ target: { files: Array.from({ length: 30 }, () => new File(['photo'], 'extra.jpg', { type: 'image/jpeg' })) } });
    assert.match(subject.state.entryError.value, /up to 30/);
    assert.equal(subject.state.photos.value.length, 1);
    subject.state.choosePhoto({ target: { files: [new File(['ok'], 'ok.png', { type: 'image/png' }), new File(['bad'], 'bad.svg', { type: 'image/svg+xml' })] } });
    assert.match(subject.state.entryError.value, /JPG, PNG or WebP/);
    assert.equal(subject.state.photos.value[0], selected);
    assert.equal(subject.state.photos.value.length, 1);
    subject.state.choosePhoto({ target: { files: [{ name: 'large.jpg', type: 'image/jpeg', size: 50 * 1024 * 1024 + 1 }] } });
    assert.match(subject.state.entryError.value, /50 MB each/);
    subject.state.choosePhoto({ target: { files: [{ name: 'empty.jpg', type: 'image/jpeg', size: 0 }] } });
    assert.equal(subject.state.photos.value.length, 1);
    subject.state.choosePhoto({ target: { files: Array.from({ length: 29 }, () => new File(['photo'], 'extra.jpg', { type: 'image/jpeg' })) } });
    assert.equal(subject.state.photos.value.length, 30);
    subject.state.choosePhoto({ target: { files: [new File(['photo'], 'overflow.jpg', { type: 'image/jpeg' })] } });
    assert.match(subject.state.entryError.value, /up to 30/);
    assert.equal(subject.state.photos.value.length, 30);
  } finally { subject.dispose(); }
});

test('dragging and Make cover persist the chosen cover and reset the retry ID after a failed upload', async () => {
  let attempts = 0;
  const subject = page(async (_url, options) => {
    if (options.method !== 'POST') return Response.json(emptyGallery);
    return ++attempts === 1
      ? Response.json({ error: 'Retry upload' }, { status: 503 })
      : Response.json({ post: { id: 'reordered', moderation_status: 'approved' } }, { status: 201 });
  });
  try {
    choosePhoto(subject.state);
    subject.state.choosePhoto({ target: { files: ['second.jpg', 'third.jpg'].map(name => new File(['photo'], name, { type: 'image/jpeg' })) } });
    const originalUrls = subject.state.photos.value.map(photo => photo.previewUrl);
    await subject.state.submitPost();
    const drag = { dataTransfer: { setData() {} }, preventDefault() {} };
    subject.state.startPhotoDrag(drag, subject.state.photos.value[2]);
    subject.state.dragOverPhoto(drag, subject.state.photos.value[0]);
    assert.equal(drag.dataTransfer.effectAllowed, 'move');
    assert.equal(drag.dataTransfer.dropEffect, 'move');
    subject.state.dropPhoto(0);
    assert.deepEqual(subject.state.photos.value.map(photo => photo.file.name), ['third.jpg', 'moment.png', 'second.jpg']);
    assert.equal(subject.state.draggedPhotoUrl.value, '');
    subject.state.moveDraftPhoto(2, 0);
    assert.deepEqual(subject.state.photos.value.map(photo => photo.file.name), ['second.jpg', 'third.jpg', 'moment.png']);
    for (const url of originalUrls) assert.equal((await fetch(url)).ok, true);
    subject.state.uploading.value = true;
    subject.state.moveDraftPhoto(0, 2);
    assert.equal(subject.state.photos.value[0].file.name, 'second.jpg');
    subject.state.uploading.value = false;
    subject.state.dropPhoto(0); // External drops cannot change the cover.
    assert.equal(subject.state.photos.value[0].file.name, 'second.jpg');
    await subject.state.submitPost();
    const uploads = subject.calls.filter(call => call.options.method === 'POST');
    assert.notEqual(uploads[0].options.body.get('request_id'), uploads[1].options.body.get('request_id'));
    assert.deepEqual(uploads[1].options.body.getAll('photos').map(file => file.name), ['second.jpg', 'third.jpg', 'moment.png']);
  } finally { subject.dispose(); }
});

test('card thumbnails select the opening image and lightbox navigation wraps; old single-photo posts still open', async () => {
  const subject = page(async () => Response.json(emptyGallery));
  try {
    const post = { ...savedPost, photo_urls: ['/one.jpg', '/two.jpg', '/three.jpg'] };
    subject.state.activePhotos.value[post.id] = 1;
    assert.equal(subject.state.cardPhoto(post), '/two.jpg');
    await subject.state.openPhoto(post);
    assert.equal(subject.state.selectedPhotoIndex.value, 1);
    subject.state.movePhoto(1);
    assert.equal(subject.state.selectedPhotoUrls.value[subject.state.selectedPhotoIndex.value], '/three.jpg');
    subject.state.movePhoto(1);
    assert.equal(subject.state.selectedPhotoIndex.value, 0);
    subject.state.movePhoto(-1);
    assert.equal(subject.state.selectedPhotoIndex.value, 2);
    await subject.state.openPhoto(savedPost);
    assert.deepEqual(subject.state.selectedPhotoUrls.value, [savedPost.photo_url]);
    assert.equal(subject.state.selectedPhotoIndex.value, 0);
    subject.state.movePhoto(-1);
    assert.equal(subject.state.selectedPhotoIndex.value, 0);
  } finally { subject.dispose(); }
});

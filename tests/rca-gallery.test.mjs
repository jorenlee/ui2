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

function page(fetch, token = null) {
  const mounted = [], unmounted = [], calls = [];
  const scope = Vue.effectScope();
  const vue = { ...Vue, onMounted: fn => mounted.push(fn), onBeforeUnmount: fn => unmounted.push(fn) };
  const component = new Function('Vue', 'useRuntimeConfig', 'useHead', 'fetch', 'useAuth',
    `const { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } = Vue;\n${compiled}`)(
    vue, () => ({ public: { apiUrl: 'https://example.com/prefix/' } }), () => {},
    async (url, options) => { calls.push({ url, options }); return fetch(url, options); },
    () => ({ token: Vue.ref(token), init() {} }),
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
    assert.equal(subject.state.cardPhoto(post), 'https://example.com/two.jpg');
    await subject.state.openPhoto(post);
    assert.equal(subject.state.selectedPhotoIndex.value, 1);
    subject.state.movePhoto(1);
    assert.equal(subject.state.selectedPhotoUrls.value[subject.state.selectedPhotoIndex.value], 'https://example.com/three.jpg');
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

test('mixed photos, GIFs, MP4 and MOV files upload together in their chosen order', async () => {
  const subject = page(async (_url, options) => options.method === 'POST'
    ? Response.json({ post: { id: 'mixed-moment', moderation_status: 'approved' } }, { status: 201 })
    : Response.json(emptyGallery));
  try {
    choosePhoto(subject.state);
    const files = [new File(['GIF89a'], 'animation.gif', { type: 'image/gif' }),
      new File(['video'], 'clip.mp4', { type: 'video/mp4' }), new File(['video'], 'phone.MOV')];
    subject.state.choosePhoto({ target: { files } });
    assert.equal(subject.state.photos.value.length, 4);
    await subject.state.submitPost();
    const body = subject.calls.find(call => call.options.method === 'POST').options.body;
    assert.deepEqual(body.getAll('photos').map(file => file.name), ['moment.png', 'animation.gif', 'clip.mp4', 'phone.MOV']);
    assert.equal(subject.state.isVideoUrl('https://example.com/clip.MOV?signature=test'), true);
    assert.equal(subject.state.mediaIsVideo({ media: [{ url: '/opaque', type: 'video' }] }, 0), true);
  } finally { subject.dispose(); }
});

test('large GIFs and videos bypass the still-photo canvas optimizer', async () => {
  const subject = page(async () => Response.json(emptyGallery));
  const originalDocument = globalThis.document, originalImage = globalThis.Image;
  let imageDecodes = 0;
  globalThis.document = {};
  globalThis.Image = class { constructor() { imageDecodes++; throw new Error('Must not decode media as a still image'); } };
  try {
    for (const [name, type] of [['animation.gif', 'image/gif'], ['clip.mp4', 'video/mp4'], ['phone.MOV', '']]) {
      const file = { name, type, size: 4 * 1024 * 1024 };
      assert.equal(await subject.state.optimizePhotoForUpload(file), file);
    }
    assert.equal(imageDecodes, 0);
  } finally {
    if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument;
    if (originalImage === undefined) delete globalThis.Image; else globalThis.Image = originalImage;
    subject.dispose();
  }
});

test('browser reactions persist the anonymous browser ID and apply to the captured file only', async () => {
  const originalWindow = globalThis.window;
  const storage = new Map();
  globalThis.window = { localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) } };
  const post = { ...savedPost, moderation_status: 'approved', media: [
    { url: '/one.jpg', type: 'image', reactions: { heart: 4, like: 0, star: 0 }, viewer_reactions: [] },
    { url: '/two.mp4', type: 'video', reactions: { heart: 0, like: 0, star: 0 }, viewer_reactions: [] },
  ] };
  const subject = page(async (_url, options) => {
    const body = JSON.parse(options.body);
    return Response.json({ post_id: body.post_id, media_index: body.media_index,
      reactions: { heart: body.active ? 5 : 4, like: 0, star: 0 }, viewer_reactions: body.active ? ['heart'] : [] });
  });
  const reopened = page(async () => Response.json(emptyGallery));
  try {
    await Promise.all([subject.state.toggleReaction(post, 0, 'heart'), subject.state.toggleReaction(post, 0, 'heart')]);
    assert.equal(subject.calls.length, 1);
    const first = subject.calls[0];
    const browser = JSON.parse(first.options.body).browser_id;
    assert.equal(first.url, 'https://example.com/prefix/api/rca/reactions/');
    assert.equal(first.options.credentials, 'omit');
    assert.equal(first.options.headers.Authorization, undefined);
    assert.equal(JSON.parse(first.options.body).media_index, 0);
    assert.equal(subject.state.reactionState(post, 0).reactions.heart, 5);
    assert.equal(subject.state.reactionState(post, 1).reactions.heart, 0);
    assert.equal(reopened.state.initializeBrowserId(), browser);
    await reopened.state.loadGallery();
    assert.equal(new URL(reopened.calls[0].url).searchParams.get('browser_id'), browser);
    await subject.state.toggleReaction(post, 0, 'heart');
    assert.equal(JSON.parse(subject.calls[1].options.body).active, false);
    assert.deepEqual(subject.state.reactionState(post, 0).viewer_reactions, []);
  } finally {
    if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow;
    subject.dispose(); reopened.dispose();
  }
});

test('failed reactions retain saved counts and hidden media cannot send a reaction', async () => {
  const subject = page(async () => Response.json({ error: 'Try again' }, { status: 503 }));
  const post = { ...savedPost, moderation_status: 'approved', media: [{ reactions: { heart: 3 }, viewer_reactions: [] }] };
  try {
    await subject.state.toggleReaction(post, 0, 'heart');
    assert.equal(subject.state.reactionState(post, 0).reactions.heart, 3);
    assert.equal(subject.state.reactionErrors[subject.state.reactionKey(post, 0)], 'Try again');
    assert.equal(subject.state.reactionPending[subject.state.reactionKey(post, 0)], false);
    await subject.state.toggleReaction({ ...post, is_public: false }, 0, 'heart');
    assert.equal(subject.calls.length, 1);
  } finally { subject.dispose(); }
});

test('refresh uses shared reaction counts while a late gallery response cannot erase a newly saved reaction', async () => {
  let release;
  const post = { ...savedPost, moderation_status: 'approved', media: [
    { url: '/one.jpg', reactions: { heart: 9, like: 0, star: 0 }, viewer_reactions: ['heart'] },
  ] };
  const subject = page(async (_url, options) => options.method === 'POST'
    ? Response.json({ reactions: { heart: 8, like: 0, star: 0 }, viewer_reactions: [] })
    : new Promise(resolve => { release = resolve; }));
  try {
    const loading = subject.state.loadGallery();
    await subject.state.toggleReaction(post, 0, 'heart');
    release(Response.json({ ...emptyGallery, posts: [post], count: 1, total_posts: 1 }));
    await loading;
    assert.equal(subject.state.reactionState(subject.state.posts.value[0], 0).reactions.heart, 8);
    const refreshed = subject.state.loadGallery();
    release(Response.json({ ...emptyGallery, posts: [post], count: 1, total_posts: 1 }));
    await refreshed;
    assert.equal(subject.state.reactionState(subject.state.posts.value[0], 0).reactions.heart, 9);
  } finally { subject.dispose(); }
});

test('viewer navigation pauses video and preserves native video arrow-key controls', () => {
  const subject = page(async () => Response.json(emptyGallery));
  let pauses = 0, prevented = 0;
  try {
    subject.state.photoDialog.value = { querySelectorAll: () => [{ pause() { pauses++; } }] };
    subject.state.selectedPost.value = { ...savedPost, photo_urls: ['/one.mp4', '/two.jpg'] };
    for (const tagName of ['VIDEO', 'INPUT', 'TEXTAREA']) subject.state.navigateViewer({ target: { tagName }, preventDefault() { prevented++; } }, 1);
    assert.equal(subject.state.selectedPhotoIndex.value, 0);
    assert.equal(pauses, 0);
    subject.state.navigateViewer({ target: { tagName: 'DIALOG' }, preventDefault() { prevented++; } }, 1);
    assert.equal(subject.state.selectedPhotoIndex.value, 1);
    assert.equal(pauses, 1);
    assert.equal(prevented, 1);
  } finally { subject.dispose(); }
});

test('comment threads and drafts stay separate for each media item and load older pages', async () => {
  const subject = page(async url => {
    const query = new URL(url).searchParams;
    const index = query.get('media_index'), page = query.get('page');
    return Response.json({ comments: [{ id: `${index}-${page}`, body: 'A kind comment', display_name: 'Guest' }], count: 2, has_more: page === '1' });
  });
  const post = { ...savedPost, moderation_status: 'approved' };
  try {
    subject.state.commentThread(post, 0).draft = 'For the picture';
    subject.state.commentThread(post, 1).draft = 'For the video';
    await subject.state.loadComments(post, 0);
    await subject.state.loadComments(post, 1);
    await subject.state.loadComments(post, 0, true);
    assert.deepEqual(subject.state.commentThread(post, 0).items.map(item => item.id), ['0-1', '0-2']);
    assert.deepEqual(subject.state.commentThread(post, 1).items.map(item => item.id), ['1-1']);
    assert.equal(subject.state.commentThread(post, 0).draft, 'For the picture');
    assert.equal(subject.state.commentThread(post, 1).draft, 'For the video');
    assert.equal(subject.state.commentThread(post, 0).hasMore, false);
    assert.equal(new URL(subject.calls[0].url).pathname, '/prefix/api/rca/comments/');
    assert.equal(subject.state.commentCount(post, 1), 2);
  } finally { subject.dispose(); }
});

test('failed comment posting preserves its draft and request ID; retry saves once without login', async () => {
  let attempts = 0;
  const subject = page(async (_url, options) => {
    const body = JSON.parse(options.body);
    return ++attempts === 1 ? Response.json({ error: 'Try again' }, { status: 503 })
      : Response.json({ comment: { id: body.request_id, body: body.body, display_name: body.display_name || 'Guest', can_delete: true }, count: 1 });
  });
  const post = { ...savedPost, moderation_status: 'approved' };
  try {
    const thread = subject.state.commentThread(post, 1);
    thread.draft = 'This video is lovely';
    await subject.state.submitComment(post, 1);
    assert.equal(thread.draft, 'This video is lovely');
    assert.equal(thread.error, 'Try again');
    await subject.state.submitComment(post, 1);
    const payloads = subject.calls.map(call => JSON.parse(call.options.body));
    assert.equal(payloads[0].request_id, payloads[1].request_id);
    assert.equal(payloads[1].media_index, 1);
    assert.equal(subject.calls[1].options.credentials, 'omit');
    assert.equal(subject.calls[1].options.headers.Authorization, undefined);
    assert.equal(thread.draft, '');
    assert.equal(thread.items.length, 1);
    assert.equal(thread.items[0].display_name, 'Guest');
    assert.equal(subject.state.commentCount(post, 1), 1);
    assert.equal(subject.state.commentCount(post, 0), 0);
    const calls = subject.calls.length;
    thread.draft = 'x'.repeat(1001);
    await subject.state.submitComment(post, 1);
    assert.equal(subject.calls.length, calls);
    await subject.state.submitComment({ ...post, is_public: false }, 1);
    assert.equal(subject.calls.length, calls);
  } finally { subject.dispose(); }
});

test('a comment saved during a slow load is retained when the old response arrives', async () => {
  let release;
  const subject = page(async (_url, options) => options.method === 'POST'
    ? Response.json({ comment: { id: 'new-comment', body: 'Hello', display_name: 'Guest' }, count: 1 })
    : new Promise(resolve => { release = resolve; }));
  const post = { ...savedPost, moderation_status: 'approved' };
  try {
    const loading = subject.state.loadComments(post, 0);
    subject.state.commentThread(post, 0).draft = 'Hello';
    await subject.state.submitComment(post, 0);
    release(Response.json({ comments: [], count: 0, has_more: false }));
    await loading;
    assert.equal(subject.state.commentThread(post, 0).items[0].id, 'new-comment');
    assert.equal(subject.state.commentThread(post, 0).loading, false);
    assert.equal(subject.state.commentCount(post, 0), 1);
  } finally { subject.dispose(); }
});

test('comment deletion requires confirmation, respects ownership and updates counts', async () => {
  const subject = page(async (_url, options) => options.method === 'POST'
    ? Response.json({ deleted: 'mine', count: 0 })
    : Response.json({ comments: [], count: 0, has_more: false }));
  const post = { ...savedPost, moderation_status: 'approved' };
  try {
    const mine = { id: 'mine', can_delete: true }, other = { id: 'other', can_delete: false };
    subject.state.commentThread(post, 0).items = [mine];
    subject.state.requestCommentDelete(post, 0, other);
    assert.equal(subject.state.commentDeleteTarget.value, null);
    await subject.state.deleteComment(post, 0, mine);
    assert.equal(subject.calls.length, 0);
    subject.state.requestCommentDelete(post, 0, mine);
    assert.equal(subject.calls.length, 0);
    subject.state.cancelCommentDelete();
    assert.equal(subject.state.commentDeleteTarget.value, null);
    assert.equal(subject.calls.length, 0);
    subject.state.requestCommentDelete(post, 0, mine);
    await subject.state.confirmCommentDelete();
    assert.equal(JSON.parse(subject.calls[0].options.body).action, 'delete');
    assert.equal(subject.state.commentThread(post, 0).items.length, 0);
    assert.equal(subject.state.commentThread(post, 0).page, 1);
    assert.equal(subject.state.commentCount(post, 0), 0);
    assert.equal(subject.state.commentDeleteTarget.value, null);
    assert.equal(subject.state.commentToast.value.message, 'Comment deleted.');
  } finally { subject.dispose(); }
});

test('failed comment deletion retains its confirmation for retry and shows an error toast', async () => {
  let fail = true;
  const subject = page(async (_url, options) => options.method === 'POST'
    ? fail ? Response.json({ error: 'Please retry deletion.' }, { status: 503 }) : Response.json({ deleted: 'mine', count: 0 })
    : Response.json({ comments: [], count: 0, has_more: false }));
  const post = { ...savedPost, moderation_status: 'approved' }, comment = { id: 'mine', can_delete: true };
  try {
    const thread = subject.state.commentThread(post, 0);
    thread.items = [comment];
    subject.state.requestCommentDelete(post, 0, comment);
    await subject.state.confirmCommentDelete();
    assert.equal(subject.state.commentDeleteTarget.value.comment.id, 'mine');
    assert.equal(subject.state.commentDeleteBusy.value, false);
    assert.equal(subject.state.commentDeleteError.value, 'Please retry deletion.');
    assert.equal(subject.state.commentToast.value.type, 'error');
    assert.equal(thread.items.length, 1);
    fail = false;
    await subject.state.confirmCommentDelete();
    assert.equal(subject.state.commentDeleteTarget.value, null);
    assert.equal(subject.state.commentToast.value.type, 'success');
    assert.equal(thread.items.length, 0);
  } finally { subject.dispose(); }
});

test('pending deletion cannot be submitted twice or cancelled and preserves the chosen media', async () => {
  let release;
  const subject = page(async (_url, options) => options.method === 'POST' ? new Promise(resolve => { release = resolve; })
    : Response.json({ comments: [], count: 0, has_more: false }));
  const post = { ...savedPost, moderation_status: 'approved' }, comment = { id: 'mine', can_delete: true };
  try {
    subject.state.commentThread(post, 1).items = [comment];
    subject.state.requestCommentDelete(post, 1, comment);
    const deleting = subject.state.confirmCommentDelete();
    await subject.state.confirmCommentDelete();
    subject.state.cancelCommentDelete();
    assert.equal(subject.calls.length, 1);
    assert.equal(subject.state.commentDeleteTarget.value.index, 1);
    let prevented = false;
    subject.state.handlePhotoCancel({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(subject.state.commentDeleteBusy.value, true);
    release(Response.json({ deleted: 'mine', count: 0 }));
    await deleting;
    assert.equal(new URL(subject.calls[1].url).searchParams.get('media_index'), '1');
    assert.equal(subject.state.commentDeleteTarget.value, null);
  } finally { subject.dispose(); }
});

test('logout dismisses comment confirmation and ignores a late deletion response', async () => {
  let release;
  const subject = page(async () => new Promise(resolve => { release = resolve; }), 'admin-token');
  const post = { ...savedPost, moderation_status: 'approved' }, comment = { id: 'mine', can_delete: true };
  try {
    subject.state.commentThread(post, 0).items = [comment];
    subject.state.requestCommentDelete(post, 0, comment);
    const deleting = subject.state.confirmCommentDelete();
    subject.state.auth.token.value = null;
    assert.equal(subject.state.commentDeleteTarget.value, null);
    release(Response.json({ deleted: 'mine', count: 0 }));
    await deleting;
    assert.equal(subject.state.commentToast.value, null);
    assert.equal(subject.calls.length, 1);
  } finally { subject.dispose(); }
});

test('Super Admins hide and restore comments with verified authorization and separate public counts', async () => {
  let release;
  const subject = page(async (_url, options) => {
    if (options.method !== 'POST') return new Promise(resolve => { release = resolve; });
    const body = JSON.parse(options.body), hidden = body.action === 'hide';
    return Response.json({ comment: { id: body.comment_id, body: 'Review me', can_hide: true, is_hidden: hidden }, count: 1, public_count: hidden ? 0 : 1 });
  }, 'verified-admin-token');
  const post = { ...savedPost, moderation_status: 'approved' };
  try {
    subject.state.photoSettings.authorized = true;
    const thread = subject.state.commentThread(post, 0);
    thread.items = [{ id: 'review-comment', is_hidden: false }];
    const loading = subject.state.loadComments(post, 0);
    await Promise.all([subject.state.setCommentHidden(post, 0, thread.items[0]), subject.state.setCommentHidden(post, 0, thread.items[0])]);
    assert.equal(subject.calls.length, 2);
    assert.equal(subject.calls[1].options.headers.Authorization, 'Bearer verified-admin-token');
    assert.equal(subject.calls[1].options.credentials, 'omit');
    assert.equal(JSON.parse(subject.calls[1].options.body).action, 'hide');
    assert.equal(thread.items[0].is_hidden, true);
    assert.equal(thread.count, 1);
    assert.equal(subject.state.commentCount(post, 0), 0);
    release(Response.json({ comments: [{ id: 'review-comment', is_hidden: false }], count: 1, public_count: 1 }));
    await loading;
    assert.equal(thread.items[0].is_hidden, true);
    assert.equal(thread.loading, false);
    await subject.state.setCommentHidden(post, 0, thread.items[0]);
    assert.equal(JSON.parse(subject.calls[2].options.body).action, 'unhide');
    assert.equal(thread.items[0].is_hidden, false);
    assert.equal(subject.state.commentCount(post, 0), 1);
  } finally { subject.dispose(); }
});

test('comment visibility requires Super Admin access and failed updates retain the saved state', async () => {
  const subject = page(async () => Response.json({ error: 'Please retry' }, { status: 503 }), 'admin-token');
  const post = { ...savedPost, moderation_status: 'approved', media: [{ comment_count: 1 }] };
  try {
    const comment = { id: 'review-comment', can_hide: true, is_hidden: false };
    subject.state.commentThread(post, 0).items = [comment];
    await subject.state.setCommentHidden(post, 0, comment);
    assert.equal(subject.calls.length, 0);
    subject.state.photoSettings.authorized = true;
    subject.state.auth.token.value = null;
    await subject.state.setCommentHidden(post, 0, comment);
    assert.equal(subject.calls.length, 0);
    subject.state.auth.token.value = 'admin-token';
    await subject.state.setCommentHidden(post, 0, comment);
    assert.equal(comment.is_hidden, false);
    assert.equal(comment.moderating, false);
    assert.equal(subject.state.commentCount(post, 0), 1);
    assert.equal(subject.state.commentThread(post, 0).error, 'Please retry');
  } finally { subject.dispose(); }
});

test('signing out clears cached admin comments and closes their viewer', async () => {
  const subject = page(async () => Response.json(emptyGallery), 'admin-token');
  try {
    await subject.mount();
    await Vue.nextTick();
    assert.equal(subject.state.photoSettings.authorized, true);
    subject.state.selectedPost.value = savedPost;
    await Vue.nextTick();
    subject.state.commentThread(savedPost, 0).items = [{ id: 'hidden', body: 'Private review', is_hidden: true }];
    subject.state.auth.token.value = null;
    await Vue.nextTick();
    assert.deepEqual(Object.keys(subject.state.commentThreads), []);
    assert.equal(subject.state.selectedPost.value, null);
    assert.equal(subject.state.photoSettings.authorized, false);
  } finally { subject.dispose(); }
});

test('admin thread loading and posting retain public-only gallery counts', async () => {
  const subject = page(async (_url, options) => options.method === 'POST'
    ? Response.json({ comment: { id: 'new', body: 'Hello' }, count: 3, public_count: 2 })
    : Response.json({ comments: [{ id: 'hidden', is_hidden: true }, { id: 'public' }], count: 2, public_count: 1, has_more: false }), 'admin-token');
  const post = { ...savedPost, moderation_status: 'approved' };
  try {
    subject.state.photoSettings.authorized = true;
    await subject.state.loadComments(post, 0);
    assert.equal(subject.state.commentCount(post, 0), 1);
    const thread = subject.state.commentThread(post, 0);
    assert.equal(thread.count, 2);
    thread.draft = 'Hello';
    await subject.state.submitComment(post, 0);
    assert.equal(thread.count, 3);
    assert.equal(subject.state.commentCount(post, 0), 2);
  } finally { subject.dispose(); }
});

test('watermarked image downloads use the selected file, configured API prefix and a real image filename', async () => {
  const originalDocument = globalThis.document;
  const anchors = [];
  globalThis.document = { body: { appendChild(anchor) { anchor.attached = true; } },
    createElement() { const anchor = { click() { this.clicked = true; }, remove() { this.removed = true; } }; anchors.push(anchor); return anchor; } };
  const subject = page(async () => new Response(new Blob(['image-bytes'], { type: 'image/gif' })));
  const post = { ...savedPost, photo_urls: ['/one.jpg', '/two.gif'] };
  let objectUrl;
  try {
    await Promise.all([subject.state.downloadImage(post, 1), subject.state.downloadImage(post, 1)]);
    assert.equal(subject.calls.length, 1);
    const url = new URL(subject.calls[0].url);
    assert.equal(url.pathname, '/prefix/api/rca/download/');
    assert.equal(url.searchParams.get('media_index'), '1');
    assert.equal(url.searchParams.get('post_id'), savedPost.id);
    assert.equal(subject.calls[0].options.credentials, 'omit');
    assert.equal(subject.calls[0].options.headers.Authorization, undefined);
    assert.equal(anchors[0].download, 'RCA2026-post-1-image-2.gif');
    assert.ok(anchors[0].attached && anchors[0].clicked && anchors[0].removed);
    objectUrl = anchors[0].href;
    assert.equal((await fetch(objectUrl)).ok, true);
    assert.equal(subject.state.downloadPending[subject.state.reactionKey(post, 1)], false);
  } finally {
    subject.dispose();
    if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument;
  }
  assert.equal(await fetch(objectUrl).catch(() => null), null);
});

test('failed downloads report per-file errors, reject non-image responses and never fetch videos', async () => {
  let attempts = 0;
  const subject = page(async () => ++attempts === 1 ? Response.json({ error: 'Please retry' }, { status: 503 }) : Response.json({ not: 'an image' }));
  const post = { ...savedPost, photo_urls: ['/one.jpg', '/clip.mp4'] };
  try {
    await subject.state.downloadImage(post, 1);
    assert.equal(subject.calls.length, 0);
    await subject.state.downloadImage(post, 0);
    assert.equal(subject.state.downloadErrors[subject.state.reactionKey(post, 0)], 'Please retry');
    await subject.state.downloadImage(post, 0);
    assert.match(subject.state.downloadErrors[subject.state.reactionKey(post, 0)], /did not return a downloadable image/);
    assert.equal(subject.state.downloadPending[subject.state.reactionKey(post, 0)], false);
    const timestamp = subject.state.watermarkTimestamp('2026-12-03T05:17:00Z');
    assert.match(timestamp, /2026/);
    assert.match(timestamp, /01:17 PM PHT/);
    assert.equal(subject.state.watermarkTimestamp('invalid'), '');
  } finally { subject.dispose(); }
});

test('stable media URLs use the configured API prefix and opaque video routes retain their media type', () => {
  const subject = page(async () => Response.json(emptyGallery));
  try {
    const post = { ...savedPost, media: [
      { url: '/api/rca/media/?post_id=post-1&media_index=0', type: 'image' },
      { url: '/buang_ka_eyy/api/rca/media/?post_id=post-1&media_index=1', type: 'video' },
    ] };
    assert.deepEqual(subject.state.postPhotos(post), [
      'https://example.com/prefix/api/rca/media/?post_id=post-1&media_index=0',
      'https://example.com/prefix/api/rca/media/?post_id=post-1&media_index=1',
    ]);
    assert.equal(subject.state.mediaIsVideo(post, 1), true);
    const signed = 'https://storage.example.com/private.mp4?X-Amz-Signature=keep-me&X-Amz-Expires=300';
    assert.equal(subject.state.postPhotos({ ...savedPost, photo_url: signed })[0], signed);
    assert.equal(subject.state.postPhotos({ ...savedPost, is_public: false, photo_url: signed })[0], signed);
  } finally { subject.dispose(); }
});

test('retry remounts only the failed media and refreshes hidden admin previews', async () => {
  const subject = page(async () => Response.json(emptyGallery));
  const post = { ...savedPost, moderation_status: 'approved', photo_urls: ['/one.jpg', '/two.mp4'] };
  try {
    const firstKey = subject.state.mediaElementKey(post, 0), secondKey = subject.state.mediaElementKey(post, 1);
    subject.state.mediaErrors[subject.state.reactionKey(post, 1)] = true;
    await subject.state.retryMedia(post, 1);
    assert.equal(subject.state.mediaElementKey(post, 0), firstKey);
    assert.notEqual(subject.state.mediaElementKey(post, 1), secondKey);
    assert.equal(subject.state.mediaErrors[subject.state.reactionKey(post, 1)], undefined);
    assert.equal(subject.calls.length, 0);
    const hidden = { ...post, is_public: false };
    subject.state.photoSettings.authorized = true;
    subject.state.photoSettings.page = 2;
    subject.state.photoSettings.loadReview = async page => {
      assert.equal(page, 2);
      subject.state.photoSettings.posts = [{ ...hidden, photo_urls: ['https://storage.example.com/new.jpg?Signature=fresh'] }];
    };
    await subject.state.retryMedia(hidden, 0);
    assert.equal(subject.state.postPhotos(hidden)[0], 'https://storage.example.com/new.jpg?Signature=fresh');
  } finally { subject.dispose(); }
});

test('failed embedded API media loads with authorization and shares a blob across card, thumbnails and viewer', async () => {
  const subject = page(async () => new Response(new Blob(['image-bytes'], { type: 'image/jpeg' })), 'signed-in-token');
  const post = { ...savedPost, media: [{ url: '/api/rca/media/?post_id=post-1&media_index=0', type: 'image' }] };
  let objectUrl;
  try {
    await Promise.all([subject.state.handleMediaError(post, 0), subject.state.handleMediaError(post, 0)]);
    assert.equal(subject.calls.length, 1);
    assert.equal(subject.calls[0].url, 'https://example.com/prefix/api/rca/media/?post_id=post-1&media_index=0');
    assert.equal(subject.calls[0].options.headers.Authorization, 'Bearer signed-in-token');
    assert.equal(subject.calls[0].options.credentials, 'omit');
    objectUrl = subject.state.cardPhoto(post);
    assert.match(objectUrl, /^blob:/);
    assert.equal(subject.state.postPhotos(post)[0], objectUrl);
    subject.state.selectedPost.value = post;
    assert.equal(subject.state.selectedPhotoUrls.value[0], objectUrl);
    assert.equal(await (await fetch(objectUrl)).text(), 'image-bytes');
    assert.equal(subject.state.mediaErrors[subject.state.reactionKey(post, 0)], undefined);
  } finally { subject.dispose(); }
  assert.equal(await fetch(objectUrl).catch(() => null), null);
});

test('media fallback never sends a token to storage, a foreign host or another API route', async () => {
  const subject = page(async () => { throw new Error('Must not fetch'); }, 'signed-in-token');
  try {
    for (const url of ['https://storage.example.com/photo.jpg', 'https://other.example/prefix/api/rca/media/?post_id=1',
      'https://example.com/prefix/api/private/', '//other.example/api/rca/media/']) {
      await subject.state.handleMediaError({ ...savedPost, photo_url: url }, 0);
    }
    subject.state.auth.token.value = null;
    await subject.state.handleMediaError({ ...savedPost, photo_url: '/api/rca/media/?post_id=post-1&media_index=0' }, 0);
    assert.equal(subject.calls.length, 0);
  } finally { subject.dispose(); }
});

test('logout revokes authenticated media and prevents late media responses from restoring it', async () => {
  let release;
  const subject = page(async (_url) => subject.calls.length === 1
    ? new Response(new Blob(['first'], { type: 'image/jpeg' }))
    : new Promise(resolve => { release = resolve; }), 'signed-in-token');
  const post = { ...savedPost, media: [0, 1].map(index => ({ url: `/api/rca/media/?post_id=post-1&media_index=${index}`, type: 'image' })) };
  try {
    await subject.state.handleMediaError(post, 0);
    const objectUrl = subject.state.cardPhoto(post);
    const loading = subject.state.handleMediaError(post, 1);
    subject.state.auth.token.value = null;
    assert.equal(subject.calls[1].options.signal.aborted, true);
    assert.equal(await fetch(objectUrl).catch(() => null), null);
    release(new Response(new Blob(['late'], { type: 'image/jpeg' })));
    await loading;
    assert.deepEqual(Object.keys(subject.state.mediaFallbacks), []);
    assert.equal(subject.state.cardPhoto(post), 'https://example.com/prefix/api/rca/media/?post_id=post-1&media_index=0');
  } finally { subject.dispose(); }
});

test('failed or non-media fallback responses keep Retry available and video blobs keep their type', async () => {
  let attempt = 0;
  const subject = page(async () => ++attempt === 1 ? Response.json({ detail: 'Unauthorized' }, { status: 401 })
    : attempt === 2 ? Response.json({ error: 'Not media' }) : new Response(new Blob(['video-bytes'], { type: 'video/mp4' })), 'signed-in-token');
  const post = { ...savedPost, photo_url: '/api/rca/media/?post_id=post-1&media_index=0', media: [{ url: '/api/rca/media/?post_id=post-1&media_index=0', type: 'video' }] };
  try {
    for (let index = 0; index < 2; index++) {
      await subject.state.handleMediaError(post, 0);
      assert.deepEqual(Object.keys(subject.state.mediaFallbacks), []);
      assert.equal(subject.state.mediaErrors[subject.state.reactionKey(post, 0)], true);
    }
    await subject.state.handleMediaError(post, 0);
    assert.match(subject.state.cardPhoto(post), /^blob:/);
    assert.equal(subject.state.mediaIsVideo(post, 0), true);
    const objectUrl = subject.state.cardPhoto(post);
    await subject.state.retryMedia(post, 0);
    assert.equal(await fetch(objectUrl).catch(() => null), null);
    assert.match(subject.state.cardPhoto(post), /^blob:/);
    assert.notEqual(subject.state.cardPhoto(post), objectUrl);
  } finally { subject.dispose(); }
});

test('selected protected video is fetched before its source is attached to the player', async () => {
  let release;
  const subject = page(async url => url.includes('/comments/')
    ? Response.json({ comments: [], count: 0, has_more: false })
    : new Promise(resolve => { release = resolve; }), 'signed-in-token');
  const post = { ...savedPost, media: [{ url: '/api/rca/media/?post_id=post-1&media_index=1', type: 'video' }] };
  try {
    assert.equal(subject.state.videoSource(post, 0), undefined);
    const loading = subject.state.loadMediaFile(post, 0);
    await subject.state.openPhoto(post, 0);
    assert.equal(subject.state.mediaLoading[subject.state.reactionKey(post, 0)], true);
    assert.equal(subject.calls.filter(call => call.url.includes('/media/')).length, 1);
    assert.equal(subject.calls[0].options.headers.Authorization, 'Bearer signed-in-token');
    release(new Response(new Blob(['complete-video'], { type: 'video/mp4' })));
    await loading;
    assert.match(subject.state.videoSource(post, 0), /^blob:/);
    assert.equal(subject.state.mediaLoading[subject.state.reactionKey(post, 0)], false);
    assert.equal(subject.state.mediaErrors[subject.state.reactionKey(post, 0)], undefined);
  } finally { subject.dispose(); }
});

test('binary MP4 files get a video MIME type but incomplete ranges are rejected', async () => {
  const bytes = new Uint8Array([0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0, 105, 115, 111, 109]);
  let partial = false;
  const subject = page(async () => partial
    ? new Response(bytes.slice(0, 12), { status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-11/20' } })
    : new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }), 'signed-in-token');
  const post = { ...savedPost, media: [{ url: '/api/rca/media/?post_id=post-1&media_index=0', type: 'video' }] };
  try {
    await subject.state.loadMediaFile(post, 0);
    const response = await fetch(subject.state.videoSource(post, 0));
    assert.equal(response.headers.get('Content-Type'), 'video/mp4');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
    partial = true;
    await subject.state.retryMedia(post, 0);
    assert.equal(subject.state.videoSource(post, 0), undefined);
    assert.match(subject.state.mediaLoadErrors[subject.state.reactionKey(post, 0)], /incomplete/);
  } finally { subject.dispose(); }
});

test('unsupported video codecs display a playback error without refetching the same file', async () => {
  const subject = page(async () => new Response(new Blob(['video'], { type: 'video/mp4' })), 'signed-in-token');
  const post = { ...savedPost, media: [{ url: '/api/rca/media/?post_id=post-1&media_index=0', type: 'video' }] };
  try {
    await subject.state.loadMediaFile(post, 0);
    subject.state.handleVideoError(post, 0, { target: { error: { code: 3 } } });
    assert.equal(subject.calls.length, 1);
    assert.match(subject.state.mediaLoadErrors[subject.state.reactionKey(post, 0)], /cannot decode/);
  } finally { subject.dispose(); }
});

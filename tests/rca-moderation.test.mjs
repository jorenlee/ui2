import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const nr = createRequire(import.meta.resolve('nuxt'));
const vr = createRequire(nr.resolve('vue'));
const Vue = vr('vue');
const { parse, compileScript, compileTemplate } = vr('@vue/compiler-sfc');
const { renderToString } = vr('@vue/server-renderer');
const filename = new URL('../app/pages/rca.vue', import.meta.url);
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'));
assert.deepEqual(errors, []);
const compiled = compileScript(descriptor, { id: 'rca-review-test' }).content
  .replace(/^import .+;\r?$/gm, '').replace('export default', 'return');
const photos = [{ id: 'one', display_name: 'Ana', hashtags: ['rca2026'], photo_url: '/signed-one', moderation_status: 'pending', is_public: false },
  { id: 'two', display_name: 'Bea', hashtags: ['rca2026'], photo_url: '/signed-two', moderation_status: 'approved', is_public: true }];
const queue = { posts: photos, count: 2, has_more: false };

function panel(fetch) {
  const mounted = [], unmounted = [], calls = [], events = [];
  const scope = Vue.effectScope(), token = Vue.ref(null);
  const vue = { ...Vue, onMounted: fn => mounted.push(fn), onBeforeUnmount: fn => unmounted.push(fn) };
  const component = new Function('Vue', 'useRuntimeConfig', 'useAuth', 'fetch', 'useHead',
    `const { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } = Vue;\n${compiled}`)(
    vue, () => ({ public: { apiUrl: 'https://example.com/prefix/' } }), () => ({ token, init() {} }),
    async (url, options) => {
      if (url.includes('/api/rca/posts/')) {
        events.push(['changed']);
        return Response.json({ posts: [], hashtags: [], total_posts: 0, count: 0, has_more: false });
      }
      calls.push({ url, options }); return fetch(url, options);
    }, () => {},
  );
  const page = scope.run(() => component.setup({}, { expose() {} }));
  const settings = page.photoSettings;
  return {
    state: { ...Vue.toRefs(settings), ...Object.fromEntries(Object.entries(settings).filter(([, value]) => typeof value === 'function')) },
    settings, beginAuth: () => scope.run(() => mounted[1]()),
    token, calls, events,
    dispose: () => { unmounted.forEach(fn => fn()); scope.stop(); },
  };
}

test('review template compiles with checkbox selection and accessible approval controls', () => {
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: filename.pathname, id: 'rca-review-test' }).errors, []);
  assert.match(descriptor.template.content, /Select all shown/);
  assert.match(descriptor.template.content, /Make selected public/);
});

test('guests do not request private photos and rejected permissions clear the queue', async () => {
  const subject = panel(async () => Response.json({ detail: 'Forbidden' }, { status: 403 }));
  try {
    assert.equal(subject.calls.length, 0);
    assert.equal(subject.state.authorized.value, false);
    await subject.state.loadReview();
    assert.equal(subject.state.authorized.value, false);
    assert.deepEqual(subject.state.posts.value, []);
  } finally { subject.dispose(); }
});

test('delete waits for confirmation, cancel sends nothing, and bulk confirmation uses the captured IDs', async () => {
  let deleted = false;
  const subject = panel(async (_url, options) => {
    if (options.method === 'POST') { deleted = true; return Response.json({ updated: 2, action: 'delete' }); }
    return Response.json(deleted ? { posts: [], count: 0, has_more: false } : queue);
  });
  try {
    await subject.state.loadReview();
    subject.state.requestDelete(['one']);
    assert.deepEqual(subject.state.deleteIds.value, ['one']);
    assert.equal(subject.calls.filter(call => call.options.method === 'POST').length, 0);
    subject.state.cancelDelete();
    assert.deepEqual(subject.state.deleteIds.value, []);
    assert.equal(subject.calls.length, 1);
    await subject.state.confirmDelete();
    await subject.state.review('delete', ['one']);
    assert.equal(subject.calls.length, 1);
    subject.state.selected.value = ['one', 'two'];
    subject.state.requestDelete();
    subject.state.selected.value = ['two'];
    await subject.state.confirmDelete();
    const updates = subject.calls.filter(call => call.options.method === 'POST');
    assert.equal(updates.length, 1);
    assert.deepEqual(JSON.parse(updates[0].options.body), { action: 'delete', ids: ['one', 'two'] });
    assert.deepEqual(subject.state.deleteIds.value, []);
    assert.deepEqual(subject.state.posts.value, []);
    assert.deepEqual(subject.state.selected.value, []);
    assert.equal(subject.state.success.value, '2 moments deleted.');
    assert.deepEqual(subject.events, [['changed']]);
  } finally { subject.dispose(); }
});

test('failed deletion keeps confirmation and its IDs for retry', async () => {
  const subject = panel(async (_url, options) => options.method === 'POST'
    ? Response.json({ error: 'Delete failed' }, { status: 503 }) : Response.json(queue));
  try {
    await subject.state.loadReview();
    subject.state.requestDelete(['one']);
    await subject.state.confirmDelete();
    assert.deepEqual(subject.state.deleteIds.value, ['one']);
    assert.equal(subject.state.deleteError.value, 'Delete failed');
    assert.equal(subject.state.saving.value, false);
    assert.equal(subject.state.success.value, '');
    assert.deepEqual(subject.state.posts.value.map(post => post.id), ['one', 'two']);
    assert.equal(subject.events.length, 0);
  } finally { subject.dispose(); }
});

test('guests cannot request deletion and logout clears a pending confirmation', async () => {
  const subject = panel(async () => Response.json(queue));
  try {
    subject.state.requestDelete(['one']);
    await subject.state.confirmDelete();
    assert.deepEqual(subject.state.deleteIds.value, []);
    assert.equal(subject.calls.length, 0);
    subject.beginAuth();
    subject.token.value = 'signed-in-token';
    await new Promise(setImmediate);
    subject.state.requestDelete(['one']);
    assert.deepEqual(subject.state.deleteIds.value, ['one']);
    subject.token.value = null;
    await Vue.nextTick();
    assert.deepEqual(subject.state.deleteIds.value, []);
    await subject.state.confirmDelete();
    assert.equal(subject.calls.filter(call => call.options.method === 'POST').length, 0);
  } finally { subject.dispose(); }
});

test('select all shown approves only displayed IDs and refreshes public and private views', async () => {
  const subject = panel(async (_url, options) => options.method === 'POST'
    ? Response.json({ updated: 2, action: 'approve' }) : Response.json(queue));
  try {
    await subject.state.loadReview();
    assert.equal(subject.calls[0].url, 'https://example.com/prefix/api/rca/moderation/?status=all&page=1');
    assert.equal(subject.state.authorized.value, true);
    subject.state.selected.value = ['one'];
    assert.equal(subject.state.allSelected.value, false);
    subject.state.toggleAll();
    assert.equal(subject.state.allSelected.value, true);
    await subject.state.review('approve');
    const update = subject.calls.find(call => call.options.method === 'POST');
    assert.deepEqual(JSON.parse(update.options.body), { action: 'approve', ids: ['one', 'two'] });
    assert.deepEqual(subject.events, [['changed']]);
    assert.deepEqual(subject.state.selected.value, []);
    assert.match(subject.state.success.value, /2 photos approved for public view/);
  } finally { subject.dispose(); }
});

test('failed moderation preserves selection for retry and does not report success', async () => {
  const subject = panel(async (_url, options) => options.method === 'POST'
    ? Response.json({ error: 'Update failed' }, { status: 503 }) : Response.json(queue));
  try {
    await subject.state.loadReview();
    subject.state.selected.value = ['one'];
    await subject.state.review('reject');
    assert.deepEqual(subject.state.selected.value, ['one']);
    assert.equal(subject.state.error.value, 'Update failed');
    assert.equal(subject.state.success.value, '');
    assert.equal(subject.events.length, 0);
  } finally { subject.dispose(); }
});

test('changing pages clears selection and stale responses cannot overwrite the latest page', async () => {
  let release;
  const subject = panel(async () => subject.calls.length === 1
    ? new Promise(resolve => { release = resolve; }) : Response.json({ ...queue, posts: [photos[1]] }));
  try {
    const first = subject.state.loadReview();
    subject.state.selected.value = ['one'];
    await subject.state.loadReview(2);
    release(Response.json(queue));
    await first;
    assert.equal(subject.state.page.value, 2);
    assert.deepEqual(subject.state.posts.value.map(photo => photo.id), ['two']);
    assert.deepEqual(subject.state.selected.value, []);
  } finally { subject.dispose(); }
});

test('Public view switches approve or hide only the chosen photo', async () => {
  const subject = panel(async (_url, options) => options.method === 'POST'
    ? Response.json({ updated: 1 }) : Response.json(queue));
  try {
    await subject.state.loadReview();
    subject.state.selected.value = ['two'];
    await subject.state.setPublicView({ ...photos[0], is_public: false }, { target: { checked: true } });
    await subject.state.setPublicView({ ...photos[1], is_public: true }, { target: { checked: false } });
    const updates = subject.calls.filter(call => call.options.method === 'POST').map(call => JSON.parse(call.options.body));
    assert.deepEqual(updates, [{ action: 'approve', ids: ['one'] }, { action: 'reject', ids: ['two'] }]);
    assert.equal(subject.events.length, 2);
  } finally { subject.dispose(); }
});

test('Public view switch restores the saved checkbox state when a change fails', async () => {
  const subject = panel(async (_url, options) => options.method === 'POST'
    ? Response.json({ error: 'Update failed' }, { status: 503 }) : Response.json(queue));
  try {
    await subject.state.loadReview();
    const checkbox = { checked: false };
    await subject.state.setPublicView({ ...photos[0], is_public: true }, { target: checkbox });
    assert.equal(checkbox.checked, true);
    assert.equal(subject.state.error.value, 'Update failed');
    assert.equal(subject.events.length, 0);
  } finally { subject.dispose(); }
});

test('Public view switch cannot submit when Super Admin access has not been verified', async () => {
  const subject = panel(async () => { throw new Error('Must not fetch'); });
  try {
    const checkbox = { checked: true };
    await subject.state.setPublicView({ ...photos[0], is_public: false }, { target: checkbox });
    assert.equal(checkbox.checked, false);
    assert.equal(subject.calls.length, 0);
  } finally { subject.dispose(); }
});

test('Settings stays hidden for guests and appears only after Super Admin verification; logout hides it', async () => {
  const subject = panel(async () => Response.json(queue));
  try {
    subject.beginAuth();
    assert.equal(subject.calls.length, 0);
    assert.equal(subject.settings.authorized, false);
    subject.token.value = 'signed-in-token';
    await new Promise(setImmediate);
    assert.equal(subject.settings.authorized, true);
    subject.settings.toggleControls();
    await new Promise(setImmediate);
    assert.equal(subject.settings.expanded, true);
    subject.token.value = null;
    await Vue.nextTick();
    assert.equal(subject.settings.authorized, false);
    assert.equal(subject.settings.expanded, false);
    assert.deepEqual(subject.settings.posts, []);
  } finally { subject.dispose(); }
});

test('a late permission response after logout cannot reveal Settings or private photos', async () => {
  let release;
  const subject = panel(async () => new Promise(resolve => { release = resolve; }));
  try {
    subject.beginAuth();
    subject.token.value = 'signed-in-token';
    await Vue.nextTick();
    subject.token.value = null;
    await Vue.nextTick();
    release(Response.json(queue));
    await new Promise(setImmediate);
    assert.equal(subject.settings.authorized, false);
    assert.deepEqual(subject.settings.posts, []);
  } finally { subject.dispose(); }
});

test('server rendering hides Settings even when a login token is already restored', async () => {
  const source = compileScript(descriptor, { id: 'rca-settings-render', inlineTemplate: true }).content
    .replace(/import \{([^}]+)\} from ["']vue["'];?/g, (_, bindings) => `const {${bindings.replace(/\bas\b/g, ':')}} = Vue;`)
    .replace('export default', 'return');
  const component = new Function('Vue', 'useRuntimeConfig', 'useAuth', 'useHead', 'fetch', source)(
    Vue, () => ({ public: { apiUrl: 'https://example.com' } }),
    () => ({ token: Vue.ref('restored-token'), init() {} }), () => {},
    async () => { throw new Error('SSR must not fetch private data'); },
  );
  const app = Vue.createSSRApp(component);
  app.component('NuxtLink', { setup: (_, { slots }) => () => Vue.h('a', slots.default?.()) });
  const html = await renderToString(app);
  assert.doesNotMatch(html, /aria-controls="rca-public-view-controls"/);
  assert.doesNotMatch(html, /id="rca-public-view-controls"/);
});

function mountGallery(allowReview) {
  const source = compileScript(descriptor, { id: 'rca-login-ui', inlineTemplate: true }).content
    .replace(/import \{([^}]+)\} from ["']vue["'];?/g, (_, bindings) => `const {${bindings.replace(/\bas\b/g, ':')}} = Vue;`)
    .replace('export default', 'return');
  const token = Vue.ref('signed-in-token'), user = Vue.ref({ name: 'Gallery Admin', email: 'admin@lsu.edu.ph', image: '/profile.jpg' });
  const auth = { token, user, init() {}, logout() { token.value = null; user.value = null; } };
  const component = new Function('Vue', 'useRuntimeConfig', 'useAuth', 'useHead', 'fetch', source)(
    // The custom renderer inspects markup; DOM input behavior is covered by the action tests.
    { ...Vue, vModelText: {}, vModelCheckbox: {} },
    () => ({ public: { apiUrl: 'https://example.com' } }), () => auth, () => {},
    async url => url.includes('/moderation/')
      ? Response.json(allowReview ? queue : { detail: 'Forbidden' }, { status: allowReview ? 200 : 403 })
      : Response.json({ posts: [photos[1]], hashtags: [], total_posts: 1, count: 1, has_more: false }),
  );
  const node = (type, text = '') => ({ type, text, attrs: {}, children: [], parent: null, close() {}, showModal() {}, focus() {} });
  const remove = child => {
    if (!child.parent) return;
    child.parent.children.splice(child.parent.children.indexOf(child), 1); child.parent = null;
  };
  const renderer = Vue.createRenderer({
    createElement: type => node(type), createText: text => node('text', text), createComment: text => node('comment', text),
    insert(child, parent, anchor) {
      if (child.parent) remove(child);
      const index = anchor ? parent.children.indexOf(anchor) : -1;
      parent.children.splice(index < 0 ? parent.children.length : index, 0, child); child.parent = parent;
    },
    insertStaticContent(content, parent, anchor) {
      const child = node('static', content), index = anchor ? parent.children.indexOf(anchor) : -1;
      parent.children.splice(index < 0 ? parent.children.length : index, 0, child); child.parent = parent;
      return [child, child];
    },
    remove, setText: (child, text) => { child.text = text; },
    setElementText: (child, text) => { child.text = text; child.children = []; },
    patchProp: (child, key, _previous, value) => { child.attrs[key] = value; }, parentNode: child => child.parent,
    nextSibling: child => child.parent?.children[child.parent.children.indexOf(child) + 1] ?? null,
  });
  const root = node('root'), app = renderer.createApp(component);
  app.component('NuxtLink', { setup: (_, { slots }) => () => Vue.h('a', slots.default?.()) });
  app.mount(root);
  const nodes = (parent = root) => [parent, ...parent.children.flatMap(child => nodes(child))];
  const text = parent => parent.text + parent.children.map(text).join(' ');
  return { app, auth, nodes, text };
}

test('signed-in Super Admin sees profile, main-card checkboxes and bulk actions without opening Settings', async () => {
  const subject = mountGallery(true);
  try {
    await new Promise(setImmediate);
    assert.ok(subject.nodes().some(node => node.type === 'img' && node.attrs.src === '/profile.jpg'));
    assert.ok(subject.nodes().some(node => node.type === 'summary' && subject.text(node).includes('Gallery Admin')));
    const cards = subject.nodes().filter(node => 'data-gallery-post' in node.attrs);
    assert.equal(cards.length, 2);
    assert.equal(subject.nodes().filter(node => node.type === 'input' && node.attrs.type === 'checkbox' && node.attrs.id !== 'rca-privacy-consent').length, 5);
    assert.ok(subject.nodes().some(node => node.type === 'button' && subject.text(node).includes('Make selected public')));
    assert.ok(subject.nodes().some(node => node.type === 'button' && subject.text(node).includes('Hide selected')));
    subject.auth.logout();
    await Vue.nextTick();
    assert.equal(subject.nodes().filter(node => node.type === 'input' && node.attrs.type === 'checkbox' && node.attrs.id !== 'rca-privacy-consent').length, 0);
    assert.equal(subject.nodes().filter(node => 'data-gallery-post' in node.attrs).length, 1);
    assert.ok(subject.nodes().some(node => node.type === 'a' && node.attrs.href === '/api/auth/google?return_to=/rca'));
  } finally { subject.app.unmount(); }
});

test('signed-in users without Super Admin access see their profile and public photos without approval checkboxes', async () => {
  const subject = mountGallery(false);
  try {
    await new Promise(setImmediate);
    assert.ok(subject.nodes().some(node => node.type === 'summary' && subject.text(node).includes('admin@lsu.edu.ph')));
    assert.equal(subject.nodes().filter(node => node.type === 'input' && node.attrs.type === 'checkbox' && node.attrs.id !== 'rca-privacy-consent').length, 0);
    assert.equal(subject.nodes().filter(node => 'data-gallery-post' in node.attrs).length, 1);
  } finally { subject.app.unmount(); }
});

test('Super Admin card delete opens a v-if confirmation modal and Cancel removes it', async () => {
  const subject = mountGallery(true);
  try {
    await new Promise(setImmediate);
    assert.equal(subject.nodes().some(node => node.attrs.role === 'alertdialog'), false);
    const deleteButton = subject.nodes().find(node => node.type === 'button' && node.attrs['aria-label'] === 'Delete moment by Ana');
    assert.ok(deleteButton);
    deleteButton.attrs.onClick();
    await Vue.nextTick();
    const modal = subject.nodes().find(node => node.attrs.role === 'alertdialog');
    assert.ok(modal);
    assert.equal(modal.attrs['aria-modal'], 'true');
    const cancel = subject.nodes(modal).find(node => node.type === 'button' && subject.text(node) === 'Cancel');
    cancel.attrs.onClick();
    await Vue.nextTick();
    assert.equal(subject.nodes().some(node => node.attrs.role === 'alertdialog'), false);
    subject.auth.logout();
    await Vue.nextTick();
    assert.equal(subject.nodes().some(node => node.type === 'button' && subject.text(node) === 'Delete selected'), false);
    assert.equal(subject.nodes().some(node => node.attrs['aria-label']?.startsWith('Delete moment by ')), false);
  } finally { subject.app.unmount(); }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const nr = createRequire(import.meta.resolve('nuxt'));
const vr = createRequire(nr.resolve('vue'));
const Vue = vr('vue');
const { parse, compileScript, compileTemplate, compileStyle } = vr('@vue/compiler-sfc');
const filename = new URL('../app/components/LSUAnimoAIAdmin.vue', import.meta.url);
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'));
const compiled = compileScript(descriptor, { id: 'animo-admin-test' }).content
  .replace(/^import .* from ['"]vue['"];?\r?$/gm, '').replace('export default', 'return');
const settle = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const session = (id = 1, messages = [{ id: id * 10, sender: 'user', message: 'hii' }]) => ({ id, messages });
const suggestion = (id = 10, reply = 'Hi! How can we help you today?') => ({ reply, for_user_message_id: id });

test('staff messages and suggestions render a safe, clickable Registrar request link', () => {
  const subject = panel(async () => session());
  try {
    const url = 'https://lsu.edu.ph/registrar/heu/appointment';
    const html = subject.state.formatMessage(`Visit the [Registrar document request page](${url}).`);
    assert.ok(html.includes(`href="${url}"`));
    assert.equal((html.match(/<a /g) || []).length, 1);
    assert.ok(html.includes('>Registrar document request page</a>.'));
    assert.ok(!subject.state.formatMessage('[unsafe](javascript:alert(1))').includes('<a '));
    assert.ok(!subject.state.formatMessage(`[<script>alert(1)</script>](${url})`).includes('<script>'));
  } finally { subject.dispose(); }
});

function modalViewport() {
  const previous = globalThis.window;
  const listeners = new Map();
  globalThis.window = {
    innerWidth: 1440, innerHeight: 1000,
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: name => listeners.delete(name),
  };
  return { listeners, dispose() { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; } };
}

test('modal dragging stays inside the viewport and releases pointer listeners', async () => {
  const viewport = modalViewport();
  const subject = panel(async () => session());
  let released = false;
  try {
    const s = subject.state;
    s.detailDialog.value = { getBoundingClientRect: () => ({ left: 170, top: 70, width: 1100, height: 860 }) };
    s.startDetailMove({ button: 0, pointerId: 7, clientX: 300, clientY: 100, preventDefault() {},
      target: { closest: () => null }, currentTarget: { setPointerCapture() {}, releasePointerCapture() { released = true; } } });
    s.onDetailPointerMove({ pointerId: 8, clientX: 5000, clientY: 5000, preventDefault() {} });
    assert.equal(s.detailRect.value.left, 170);
    s.onDetailPointerMove({ pointerId: 7, clientX: 5000, clientY: 5000, preventDefault() {} });
    assert.equal(s.detailRect.value.left + s.detailRect.value.width, 1432);
    assert.equal(s.detailRect.value.top + s.detailRect.value.height, 992);
    s.onDetailPointerMove({ pointerId: 7, clientX: -5000, clientY: -5000, preventDefault() {} });
    assert.equal(s.detailRect.value.left, 8);
    assert.equal(s.detailRect.value.top, 8);
    s.onDetailPointerUp({ pointerId: 7 });
    assert.equal(s.detailInteraction.value, '');
    assert.equal(viewport.listeners.size, 0);
    assert.equal(released, true);
  } finally { subject.dispose(); viewport.dispose(); }
});

test('modal resizing preserves its anchor and enforces usable minimum and viewport maximum sizes', async () => {
  const viewport = modalViewport();
  const subject = panel(async () => session());
  try {
    const s = subject.state;
    s.detailDialog.value = { getBoundingClientRect: () => ({ left: 170, top: 70, width: 900, height: 700 }) };
    s.beginDetailInteraction({ button: 0, pointerId: 1, clientX: 1000, clientY: 700, preventDefault() {}, currentTarget: {} }, 'resize');
    s.onDetailPointerMove({ pointerId: 1, clientX: -5000, clientY: -5000, preventDefault() {} });
    assert.deepEqual(s.detailRect.value, { left: 170, top: 70, width: 320, height: 480 });
    s.onDetailPointerMove({ pointerId: 1, clientX: 5000, clientY: 5000, preventDefault() {} });
    assert.deepEqual(s.detailRect.value, { left: 170, top: 70, width: 1262, height: 922 });
    s.onDetailPointerUp({ pointerId: 1 });
  } finally { subject.dispose(); viewport.dispose(); }
});

test('expanding and restoring retains custom bounds and defaults back to centered sizing', async () => {
  const viewport = modalViewport();
  const subject = panel(async () => session());
  try {
    const s = subject.state;
    const original = { left: 80, top: 60, width: 700, height: 600 };
    s.detailRect.value = { ...original };
    await s.toggleDetailExpanded();
    assert.equal(s.detailExpanded.value, true);
    assert.deepEqual(s.detailRect.value, { left: 8, top: 8, width: 1424, height: 984 });
    await s.toggleDetailExpanded();
    assert.equal(s.detailExpanded.value, false);
    assert.deepEqual(s.detailRect.value, original);
    s.detailRect.value = null;
    await s.toggleDetailExpanded();
    await s.toggleDetailExpanded();
    assert.equal(s.detailRect.value, null);
  } finally { subject.dispose(); viewport.dispose(); }
});

test('keyboard adjustments and viewport shrinking keep the modal usable and header buttons do not start dragging', async () => {
  const viewport = modalViewport();
  const subject = panel(async () => session());
  try {
    const s = subject.state;
    s.detailRect.value = { left: 80, top: 60, width: 700, height: 600 };
    s.startDetailMove({ target: { closest: selector => selector.startsWith('button') ? {} : null } });
    assert.equal(s.detailInteraction.value, '');
    s.adjustDetailWithKeys({ key: 'ArrowRight', preventDefault() {} }, 'move');
    assert.equal(s.detailRect.value.left, 100);
    s.adjustDetailWithKeys({ key: 'ArrowDown', shiftKey: true, preventDefault() {} }, 'resize');
    assert.equal(s.detailRect.value.height, 650);
    s.showDetail.value = true;
    window.innerWidth = 390;
    window.innerHeight = 600;
    s.onDetailViewportResize();
    assert.deepEqual(s.detailRect.value, { left: 8, top: 8, width: 374, height: 584 });
  } finally { subject.dispose(); viewport.dispose(); }
});

test('opening a conversation scrolls smoothly to its latest message and unchanged polls do not jump', async () => {
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion() : session());
  const scrolls = [];
  try {
    const s = subject.state;
    s.detailMessages.value = { scrollHeight: 1600, scrollTop: 0, clientHeight: 400, scrollTo: options => scrolls.push(options) };
    await s.openDetail({ id: 1 });
    await settle();
    assert.ok(scrolls.length);
    assert.deepEqual(scrolls.at(-1), { top: 1600, behavior: 'smooth' });
    const count = scrolls.length;
    await s.pollAdminData();
    await settle();
    assert.equal(scrolls.length, count);
  } finally { subject.dispose(); }
});

test('incoming messages follow the bottom but preserve older reading position until Latest is selected', async () => {
  let messages = session().messages;
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion(10) : session(1, messages));
  const scrolls = [];
  try {
    const s = subject.state;
    s.detailMessages.value = { scrollHeight: 1600, scrollTop: 1200, clientHeight: 400, scrollTo: options => scrolls.push(options) };
    await s.openDetail({ id: 1 });
    await settle();
    s.onDetailMessagesScroll();
    const count = scrolls.length;
    messages = [...messages, { id: 11, sender: 'bot', message: 'New answer' }];
    await s.pollAdminData();
    await settle();
    assert.ok(scrolls.length > count);
    s.detailMessages.value.scrollTop = 10;
    s.onDetailMessagesScroll();
    assert.equal(s.followingLatest.value, false);
    const readingCount = scrolls.length;
    messages = [...messages, { id: 12, sender: 'bot', message: 'Another answer' }];
    await s.pollAdminData();
    await settle();
    assert.equal(scrolls.length, readingCount);
    await s.scrollDetailToLatest();
    assert.equal(s.followingLatest.value, true);
    assert.deepEqual(scrolls.at(-1), { top: 1600, behavior: 'smooth' });
  } finally { subject.dispose(); }
});

test('modal closing restores page scrolling and focus and Escape closes the dialog', async () => {
  const originalDocument = globalThis.document;
  let focusRestored = false;
  const body = { style: { overflow: 'auto' } };
  globalThis.document = { body, activeElement: { isConnected: true, focus: () => { focusRestored = true; } } };
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion() : session());
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    assert.equal(body.style.overflow, 'hidden');
    let prevented = false;
    s.handleDetailKeydown({ key: 'Escape', preventDefault: () => { prevented = true; } });
    await settle();
    assert.equal(s.showDetail.value, false);
    assert.equal(prevented, true);
    assert.equal(body.style.overflow, 'auto');
    assert.equal(focusRestored, true);
  } finally {
    subject.dispose();
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});

test('replying to an older visitor question selects its suggestion and sends its message ID', async () => {
  const messages = [{ id: 10, sender: 'user', message: 'Registrar hours?' }, { id: 20, sender: 'user', message: 'How about accounting?' }];
  const subject = panel(async (url, options) => {
    if (url.endsWith('/suggested-reply/')) return suggestion(options.body?.reply_to_id || 20, 'Selected question answer');
    if (url.endsWith('/reply/')) return { id: 30, sender: 'human', message: options.body.message, reply_to: messages[0], reply_to_id: 10 };
    return session(1, messages);
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    s.adminReplyText.value = 'My draft';
    await s.selectReplyMessage(messages[0]);
    await settle();
    assert.equal(s.adminReplyTarget.value.id, 10);
    assert.equal(s.adminReplyText.value, 'My draft');
    assert.equal(s.suggestionTarget.value.messageId, 10);
    assert.equal(subject.calls.filter(c => c.url.endsWith('/suggested-reply/')).at(-1).options.body.reply_to_id, 10);
    assert.equal(subject.calls.filter(c => c.url.endsWith('/reply/')).length, 0);
    await s.sendAdminReply();
    assert.deepEqual(subject.calls.find(c => c.url.endsWith('/reply/')).options.body, { message: 'My draft', reply_to_id: 10 });
    assert.equal(s.detailSession.value.messages.at(-1).reply_to.id, 10);
    assert.equal(s.adminReplyTarget.value, null);
    assert.equal(s.adminReplyText.value, '');
  } finally { subject.dispose(); }
});

test('cancelling a specific reply retains the draft and returns to the latest question', async () => {
  const messages = [{ id: 10, sender: 'user', message: 'First question' }, { id: 20, sender: 'user', message: 'Second question' }];
  const subject = panel(async (url, options) => url.endsWith('/suggested-reply/')
    ? suggestion(options.body?.reply_to_id || 20) : session(1, messages));
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await s.selectReplyMessage(messages[0]);
    await settle();
    s.adminReplyText.value = 'Keep my draft';
    s.cancelMessageReply();
    await settle();
    assert.equal(s.adminReplyTarget.value, null);
    assert.equal(s.adminReplyText.value, 'Keep my draft');
    assert.equal(s.suggestionTarget.value.messageId, 20);
    assert.equal(subject.calls.filter(c => c.url.endsWith('/suggested-reply/')).at(-1).options.body, undefined);
  } finally { subject.dispose(); }
});

test('a slow suggestion for an older question cannot replace a newly selected question', async () => {
  const pending = deferred();
  const messages = [{ id: 10, sender: 'user', message: 'First question' }, { id: 20, sender: 'user', message: 'Second question' }];
  const subject = panel(async (url, options) => {
    if (url.endsWith('/suggested-reply/')) return options.body?.reply_to_id === 10 ? pending.promise : suggestion(20, 'Second answer');
    return session(1, messages);
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    await s.selectReplyMessage(messages[0]);
    await settle();
    await s.selectReplyMessage(messages[1]);
    await settle();
    pending.resolve(suggestion(10, 'Stale first answer'));
    await settle();
    assert.equal(s.suggestedReply.value, 'Second answer');
    assert.equal(s.adminReplyTarget.value.id, 20);
    assert.equal(subject.calls.find(c => c.options?.body?.reply_to_id === 10).options.signal.aborted, true);
  } finally { subject.dispose(); }
});

test('switching conversations clears a selected message and failed sends preserve it', async () => {
  const subject = panel(async (url, options) => {
    if (url.endsWith('/suggested-reply/')) return suggestion(options.body?.reply_to_id || (url.includes('/2/') ? 20 : 10));
    if (url.endsWith('/reply/')) throw new Error('Unavailable');
    return session(url.endsWith('/2/') ? 2 : 1);
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await s.selectReplyMessage(s.detailSession.value.messages[0]);
    s.adminReplyText.value = 'Retry this reply';
    await s.sendAdminReply();
    assert.equal(s.adminReplyTarget.value.id, 10);
    assert.equal(s.adminReplyText.value, 'Retry this reply');
    await s.openDetail({ id: 2 });
    assert.equal(s.adminReplyTarget.value, null);
    assert.equal(s.adminReplyText.value, '');
  } finally { subject.dispose(); }
});

test('moving and restoring a conversation updates lists and retains its resolved status', async () => {
  let server = { ...session(), is_resolved: true, workflow_status: 'resolved', is_irrelevant: false };
  const subject = panel(async (url, options) => {
    if (url.endsWith('/relevance/')) {
      server = { ...server, is_irrelevant: options.body.is_irrelevant,
        workflow_status: options.body.is_irrelevant ? 'irrelevant' : 'resolved',
        irrelevant_at: options.body.is_irrelevant ? '2026-12-05T03:00:00Z' : null };
    }
    return structuredClone(server);
  }, { listSessions: () => [structuredClone(server)] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    await s.setSessionIrrelevant(true);
    await settle();
    assert.equal(s.irrelevantSessions.value.length, 1);
    assert.equal(s.resolvedSessions.value.length, 0);
    assert.equal(s.unresolvedSessions.value.length, 0);
    assert.equal(s.suggestionTarget.value, null);
    assert.deepEqual(s.detailSession.value.messages, session().messages);
    s.activeTab.value = 'irrelevant';
    await settle();
    assert.equal(s.isSessionTab.value, true);
    assert.deepEqual(s.filteredSessions.value.map(row => row.id), [1]);
    await s.openDetail({ id: 1 });
    await s.setSessionIrrelevant(false);
    await settle();
    assert.equal(s.irrelevantSessions.value.length, 0);
    assert.equal(s.resolvedSessions.value.length, 1);
    assert.equal(s.detailSession.value.is_resolved, true);
  } finally { subject.dispose(); }
});

test('irrelevant tab sorts newest moves first and removes hidden selected rows', async () => {
  const rows = [
    { id: 1, is_irrelevant: true, irrelevant_at: '2026-12-04T00:00:00Z' },
    { id: 2, is_irrelevant: true, irrelevant_at: '2026-12-05T00:00:00Z', is_resolved: true },
    { id: 3, workflow_status: 'replied' },
  ];
  const subject = panel(async () => ({}), { listSessions: () => rows });
  try {
    const s = subject.state;
    await s.fetchSessions();
    s.selectedSessionIds.value = [3];
    s.activeTab.value = 'irrelevant';
    await settle();
    assert.deepEqual(s.filteredSessions.value.map(row => row.id), [2, 1]);
    assert.deepEqual(s.selectedSessionIds.value, []);
    assert.deepEqual(s.repliedSessions.value.map(row => row.id), [3]);
    assert.equal(s.resolvedSessions.value.length, 0);
  } finally { subject.dispose(); }
});

test('moving refuses unsent drafts and failed moves keep the original session', async () => {
  const subject = panel(async url => {
    if (url.endsWith('/relevance/')) throw new Error('offline');
    if (url.endsWith('/suggested-reply/')) return suggestion();
    return session();
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    s.adminReplyText.value = 'Unsent draft';
    await s.setSessionIrrelevant(true);
    assert.equal(subject.calls.filter(c => c.url.endsWith('/relevance/')).length, 0);
    assert.equal(s.adminReplyText.value, 'Unsent draft');
    s.adminReplyText.value = '';
    await s.setSessionIrrelevant(true);
    assert.equal(s.detailSession.value.is_irrelevant, undefined);
    assert.equal(s.relevanceSaving.value, false);
    assert.match(s.toast.value.message, /Failed to update/);
  } finally { subject.dispose(); }
});

test('irrelevant conversations suppress suggestions, replies, and resolution changes', async () => {
  const subject = panel(async () => ({ ...session(), is_irrelevant: true, workflow_status: 'irrelevant' }));
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    s.adminReplyText.value = 'Hello';
    await s.sendAdminReply();
    await s.setSessionResolved(true);
    assert.equal(s.suggestionTarget.value, null);
    assert.equal(subject.calls.length, 1);
  } finally { subject.dispose(); }
});

test('a delayed session refresh cannot undo a completed move', async () => {
  const stale = deferred();
  let server = session(), refreshes = 0;
  const subject = panel(async (url, options) => {
    if (url.endsWith('/relevance/')) {
      server = { ...server, is_irrelevant: options.body.is_irrelevant, workflow_status: 'irrelevant' };
    }
    if (url.endsWith('/suggested-reply/')) return suggestion();
    return structuredClone(server);
  }, { listSessions: () => ++refreshes === 2 ? stale.promise : [structuredClone(server)] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    const pending = s.fetchSessions({ silent: true });
    await s.setSessionIrrelevant(true);
    stale.resolve([session()]);
    await pending;
    await settle();
    assert.equal(s.irrelevantSessions.value.length, 1);
    assert.equal(s.detailSession.value.is_irrelevant, true);
    assert.equal(s.unresolvedSessions.value.length, 0);
  } finally { subject.dispose(); }
});

test('archiving and restoring preserves history and resolution while updating tab lists', async () => {
  let server = { ...session(), visitor_email: 'visitor@example.com', is_resolved: true, workflow_status: 'resolved' };
  const subject = panel(async (url, options) => {
    if (url.endsWith('/archive/')) {
      server = { ...server, is_archived: options.body.is_archived,
        archived_at: options.body.is_archived ? '2026-12-05T12:00:00Z' : null,
        workflow_status: options.body.is_archived ? 'archived' : 'resolved' };
    }
    return structuredClone(server);
  }, { listSessions: () => [structuredClone(server)] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    await s.setSessionArchived(true);
    await settle();
    assert.equal(s.archivedSessions.value.length, 1);
    assert.equal(s.resolvedSessions.value.length, 0);
    assert.equal(s.unresolvedSessions.value.length, 0);
    assert.equal(s.irrelevantSessions.value.length, 0);
    assert.equal(s.suggestionTarget.value, null);
    assert.equal(s.sessionStatusLabel(s.detailSession.value), 'Archived');
    assert.deepEqual(s.detailSession.value.messages, session().messages);
    s.activeTab.value = 'archived';
    await settle();
    assert.equal(s.isSessionTab.value, true);
    assert.deepEqual(s.filteredSessions.value.map(row => row.id), [1]);
    await s.openDetail({ id: 1 });
    await s.setSessionArchived(false);
    await settle();
    assert.equal(s.archivedSessions.value.length, 0);
    assert.equal(s.resolvedSessions.value.length, 1);
    assert.equal(s.detailSession.value.is_resolved, true);
    assert.equal(s.detailSession.value.archived_at, null);
  } finally { subject.dispose(); }
});

test('archived list sorts newest archived first and clears hidden selections', async () => {
  const rows = [
    { id: 1, is_archived: true, archived_at: '2026-12-04T00:00:00Z' },
    { id: 2, is_archived: true, archived_at: '2026-12-05T00:00:00Z', is_resolved: true },
    { id: 3, workflow_status: 'replied' },
  ];
  const subject = panel(async () => ({}), { listSessions: () => rows });
  try {
    const s = subject.state;
    await s.fetchSessions();
    s.selectedSessionIds.value = [3];
    s.activeTab.value = 'archived';
    await settle();
    assert.deepEqual(s.filteredSessions.value.map(row => row.id), [2, 1]);
    assert.deepEqual(s.selectedSessionIds.value, []);
    assert.deepEqual(s.repliedSessions.value.map(row => row.id), [3]);
    assert.equal(s.resolvedSessions.value.length, 0);
  } finally { subject.dispose(); }
});

test('archived chats suppress suggestions, replies, resolution, and relevance changes', async () => {
  const subject = panel(async () => ({ ...session(), is_archived: true, workflow_status: 'archived' }));
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    s.adminReplyText.value = 'Hello';
    await s.sendAdminReply();
    await s.setSessionResolved(true);
    await s.setSessionIrrelevant(true);
    assert.equal(s.suggestionTarget.value, null);
    assert.equal(subject.calls.length, 1);
  } finally { subject.dispose(); }
});

test('archiving refuses unsent drafts', async () => {
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion() : session());
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    s.adminReplyText.value = 'Unsent draft';
    await s.setSessionArchived(true);
    assert.equal(s.adminReplyText.value, 'Unsent draft');
    assert.equal(subject.calls.filter(c => c.url.endsWith('/archive/')).length, 0);
  } finally { subject.dispose(); }
});

test('the archive shortcut also archives irrelevant conversations with email addresses', async () => {
  let server = { ...session(), is_irrelevant: true, visitor_email: 'visitor@example.com', workflow_status: 'irrelevant' };
  const subject = panel(async (url, options) => {
    if (url.endsWith('/archive/')) server = { ...server, is_archived: options.body.is_archived,
      workflow_status: options.body.is_archived ? 'archived' : 'irrelevant' };
    return structuredClone(server);
  }, { listSessions: () => [structuredClone(server)] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    await s.setSessionArchived(true);
    await settle();
    assert.equal(s.detailSession.value.is_archived, true);
    assert.equal(s.detailSession.value.is_irrelevant, true);
    assert.equal(s.archivedSessions.value.length, 1);
    assert.equal(s.irrelevantSessions.value.length, 0);
    await s.setSessionArchived(false);
    await settle();
    assert.equal(s.detailSession.value.workflow_status, 'irrelevant');
    assert.equal(s.irrelevantSessions.value.length, 1);
  } finally { subject.dispose(); }
});

test('failed archiving leaves the conversation active and reports the API error', async () => {
  const subject = panel(async url => {
    if (url.endsWith('/archive/')) throw { data: { detail: 'This conversation no longer exists. Refresh the list.' } };
    return url.endsWith('/suggested-reply/') ? suggestion() : session();
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await s.setSessionArchived(true);
    assert.equal(s.detailSession.value.is_archived, undefined);
    assert.equal(s.archiveSaving.value, false);
    assert.equal(s.toast.value.message, 'This conversation no longer exists. Refresh the list.');
  } finally { subject.dispose(); }
});

test('a delayed poll cannot undo an archive and mutations are disabled during archiving', async () => {
  const stale = deferred(), saving = deferred();
  let server = session(), delayDetail = false;
  const subject = panel(async (url, options) => {
    if (url.endsWith('/archive/')) {
      await saving.promise;
      server = { ...server, is_archived: options.body.is_archived, workflow_status: 'archived' };
      return structuredClone(server);
    }
    if (url.endsWith('/suggested-reply/')) return suggestion();
    if (delayDetail) return stale.promise;
    return structuredClone(server);
  }, { listSessions: () => [structuredClone(server)] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    await settle();
    delayDetail = true;
    const polling = s.pollAdminData();
    await settle();
    const archiving = s.setSessionArchived(true);
    assert.equal(s.workflowSaving.value, true);
    await s.setSessionResolved(true);
    await s.setSessionIrrelevant(true);
    s.adminReplyText.value = 'Hello';
    await s.sendAdminReply();
    assert.equal(subject.calls.filter(c => /\/(resolution|relevance|reply)\/$/.test(c.url)).length, 0);
    saving.resolve();
    await archiving;
    stale.resolve(session());
    await polling;
    await settle();
    assert.equal(s.detailSession.value.is_archived, true);
    assert.equal(s.archivedSessions.value.length, 1);
    assert.equal(s.unresolvedSessions.value.length, 0);
  } finally { subject.dispose(); }
});

test('bulk move updates selected rows, tab counts, and detail while preserving history', async () => {
  for (const destination of ['archived', 'resolved', 'irrelevant']) {
    let rows = [session(1), session(2), session(3)];
    const subject = panel(async (url, options) => {
      if (url.endsWith('/bulk-move/')) {
        rows = rows.map(row => options.body.ids.includes(row.id) ? { ...row,
          is_archived: destination === 'archived', is_resolved: destination === 'resolved',
          is_irrelevant: destination === 'irrelevant', workflow_status: destination,
        } : row);
        return { moved_count: 2, destination, sessions: rows.filter(row => options.body.ids.includes(row.id))
          .map(({ messages, ...row }) => row) };
      }
      if (url.endsWith('/suggested-reply/')) return suggestion();
      return structuredClone(rows[0]);
    }, { listSessions: () => structuredClone(rows) });
    try {
      const s = subject.state;
      await s.fetchSessions();
      await s.openDetail({ id: 1 });
      s.selectedSessionIds.value = [1, 2];
      s.bulkMoveDestination.value = destination;
      await s.bulkMoveSessions();
      await settle();
      const request = subject.calls.find(call => call.url.endsWith('/bulk-move/'));
      assert.deepEqual(request.options.body, { ids: [1, 2], destination });
      assert.equal(request.options.retry, 0);
      assert.equal(s.detailSession.value.workflow_status, destination);
      assert.deepEqual(s.detailSession.value.messages, session().messages);
      assert.equal(s[`${destination}Sessions`].value.length, 2);
      assert.deepEqual(s.unresolvedSessions.value.map(row => row.id), [3]);
      assert.deepEqual(s.selectedSessionIds.value, []);
      assert.equal(s.bulkMoveDestination.value, '');
      assert.equal(s.bulkMovingSessions.value, false);
      assert.equal(s.toast.value.type, 'success');
      assert.match(s.toast.value.message, /2 conversations moved/);
    } finally { subject.dispose(); }
  }
});

test('bulk move restores archived conversations to active lists using actual reply state', async () => {
  let rows = [
    { ...session(1), is_archived: true, workflow_status: 'archived' },
    { ...session(2), is_archived: true, workflow_status: 'archived' },
  ];
  const subject = panel(async (url, options) => {
    if (url.endsWith('/bulk-move/')) {
      rows = rows.map(row => ({ ...row, is_archived: false, is_resolved: false,
        archived_at: null, workflow_status: row.id === 1 ? 'replied' : 'open' }));
      return { moved_count: 2, sessions: structuredClone(rows) };
    }
    return structuredClone(rows[0]);
  }, { listSessions: () => structuredClone(rows) });
  try {
    const s = subject.state;
    s.activeTab.value = 'archived';
    await settle();
    await s.fetchSessions();
    s.selectedSessionIds.value = [1, 2];
    s.bulkMoveDestination.value = 'sessions';
    await s.bulkMoveSessions();
    assert.equal(s.archivedSessions.value.length, 0);
    assert.equal(s.unresolvedSessions.value.length, 2);
    assert.deepEqual(s.repliedSessions.value.map(row => row.id), [1]);
  } finally { subject.dispose(); }
});

test('failed bulk validation retains the selection and displays the server reason', async () => {
  const rows = [session(1), session(2)];
  const detail = 'Some selected conversations no longer exist. Refresh the list and select again.';
  const subject = panel(async url => {
    if (url.endsWith('/bulk-move/')) throw { data: { detail, ineligible_ids: [2] } };
    return session();
  }, { listSessions: () => structuredClone(rows) });
  try {
    const s = subject.state;
    await s.fetchSessions();
    s.selectedSessionIds.value = [1, 2];
    s.bulkMoveDestination.value = 'archived';
    await settle();
    await s.bulkMoveSessions();
    await settle();
    assert.deepEqual(s.selectedSessionIds.value, [1, 2]);
    assert.equal(s.bulkMoveDestination.value, 'archived');
    assert.equal(s.bulkMoveError.value, detail);
    assert.equal(s.archivedSessions.value.length, 0);
    assert.equal(s.bulkMovingSessions.value, false);
    s.selectedSessionIds.value = [1];
    await settle();
    assert.equal(s.bulkMoveError.value, '');
  } finally { subject.dispose(); }
});

test('bulk moving protects the selected conversation draft and requires a destination', async () => {
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion() : session(), {
    listSessions: () => [session()],
  });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    s.selectedSessionIds.value = [1];
    await s.bulkMoveSessions();
    s.bulkMoveDestination.value = 'faqs';
    await s.bulkMoveSessions();
    s.bulkMoveDestination.value = 'archived';
    s.adminReplyText.value = 'My unfinished reply';
    await s.bulkMoveSessions();
    assert.equal(subject.calls.filter(call => call.url.endsWith('/bulk-move/')).length, 0);
    assert.equal(s.adminReplyText.value, 'My unfinished reply');
    assert.match(s.toast.value.message, /Send or clear your draft/);
  } finally { subject.dispose(); }
});

test('a pending bulk move prevents duplicate submissions and other workflow changes', async () => {
  const pending = deferred();
  let rows = [session()];
  const subject = panel(async url => {
    if (url.endsWith('/bulk-move/')) {
      await pending.promise;
      rows = [{ ...session(), is_archived: true, workflow_status: 'archived' }];
      return { moved_count: 1, sessions: rows };
    }
    return url.endsWith('/suggested-reply/') ? suggestion() : session();
  }, { listSessions: () => rows });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    s.selectedSessionIds.value = [1];
    s.bulkMoveDestination.value = 'archived';
    const moving = s.bulkMoveSessions();
    assert.equal(s.workflowSaving.value, true);
    await s.bulkMoveSessions();
    await s.setSessionArchived(true);
    await s.setSessionResolved(true);
    await s.setSessionIrrelevant(true);
    await s.bulkDeleteSessions();
    assert.equal(subject.calls.filter(call => call.options?.method === 'POST' && call.url.endsWith('/bulk-move/')).length, 1);
    assert.equal(subject.calls.filter(call => /\/(archive|resolution|relevance|bulk-delete)\/$/.test(call.url)).length, 0);
    pending.resolve();
    await moving;
    assert.equal(s.workflowSaving.value, false);
  } finally { subject.dispose(); }
});

test('a delayed detail poll cannot undo a completed bulk move', async () => {
  const stale = deferred();
  let rows = [session()], delayDetail = false;
  const subject = panel(async url => {
    if (url.endsWith('/bulk-move/')) {
      rows = [{ ...session(), is_archived: true, workflow_status: 'archived' }];
      return { moved_count: 1, sessions: rows.map(({ messages, ...row }) => row) };
    }
    if (url.endsWith('/suggested-reply/')) return suggestion();
    return delayDetail ? stale.promise : session();
  }, { listSessions: () => structuredClone(rows) });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    await settle();
    delayDetail = true;
    const polling = s.pollAdminData();
    await settle();
    s.selectedSessionIds.value = [1];
    s.bulkMoveDestination.value = 'archived';
    await s.bulkMoveSessions();
    stale.resolve(session());
    await polling;
    await settle();
    assert.equal(s.detailSession.value.is_archived, true);
    assert.deepEqual(s.detailSession.value.messages, session().messages);
    assert.equal(s.archivedSessions.value.length, 1);
    assert.equal(s.unresolvedSessions.value.length, 0);
  } finally { subject.dispose(); }
});

function panel(fetch, { listSessions = () => [] } = {}) {
  const calls = [], cleanup = [], scope = Vue.effectScope();
  const component = new Function('Vue', 'useRuntimeConfig', '$fetch', 'setTimeout',
    `const { ref, computed, onMounted, onUnmounted, watch, nextTick } = Vue;\n${compiled}`)(
    { ...Vue, onMounted() {}, onUnmounted: fn => cleanup.push(fn) },
    () => ({ public: { apiUrl: 'https://example.com/prefix' } }),
    async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith('/stats/')) return {};
      if (url.endsWith('/sessions/')) return listSessions();
      return fetch(url, options);
    }, () => 0,
  );
  const state = scope.run(() => component.setup({ darkMode: false }, { expose() {} }));
  return { state, calls, dispose() { scope.stop(); cleanup.forEach(fn => fn()); } };
}

function pdfDocument() {
  const previous = globalThis.document;
  const frames = [];
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'iframe');
      const events = {};
      return {
        style: {}, attributes: {}, events, removed: false, printed: 0,
        setAttribute(key, value) { this.attributes[key] = value; },
        remove() { this.removed = true; },
        contentWindow: {
          addEventListener(event, callback) { events[event] = callback; },
          focus() {}, print() { frames.at(-1).printed++; },
        },
      };
    },
    body: { appendChild(frame) { frames.push(frame); } },
  };
  return { frames, dispose() {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  } };
}

test('PDF list contains full visitor queries, numbering, Unicode and escaped content', () => {
  const subject = panel(async () => ({}));
  try {
    const longQuery = 'Where can I find my memorandum? '.repeat(150);
    const html = subject.state.buildSessionExportHtml([
      { session_id: 'one', visitor_name: '<img src=x onerror=alert(1)>', messages: [
        { sender: 'user', message: 'Maayong adlaw, señor 👋\n<svg onload=alert(1)> & "hello"' },
        { sender: 'bot', message: 'Private automated answer' },
        { sender: 'human', message: 'Private staff response' },
        { sender: 'user', message: longQuery },
      ] },
      { session_id: 'two', messages: [{ sender: 'user', message: 'How much is tuition?' }] },
      { session_id: 'empty', messages: [] },
    ]);
    assert.ok(html.includes(longQuery));
    assert.ok(html.includes('Maayong adlaw, señor 👋'));
    assert.ok(html.includes('&lt;svg onload=alert(1)&gt; &amp; &quot;hello&quot;'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('<img'));
    assert.ok(!html.includes('<svg'));
    assert.ok(!html.includes('Private automated answer'));
    assert.ok(!html.includes('Private staff response'));
    assert.ok(html.includes('<ol start="1">'));
    assert.ok(html.includes('<ol start="3">'));
    assert.ok(html.includes('3 conversations &middot; 3 queries'));
    assert.ok(html.includes('No visitor questions or queries'));
  } finally { subject.dispose(); }
});

test('PDF export fetches only checked full histories in table order and cleans up after printing', async () => {
  const browser = pdfDocument();
  const subject = panel(async url => ({
    id: Number(url.split('/').at(-2)), session_id: url,
    messages: [{ sender: 'user', message: `Complete query from ${url}` }],
  }), { listSessions: () => [{ id: 1 }, { id: 2 }, { id: 3 }] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    s.selectedSessionIds.value = [1, 3];
    await s.exportSelectedSessions();
    const requests = subject.calls.filter(call => /\/sessions\/\d+\/$/.test(call.url));
    assert.deepEqual(requests.map(call => Number(call.url.split('/').at(-2))), [3, 1]);
    assert.equal(browser.frames.length, 1);
    const frame = browser.frames[0];
    assert.ok(frame.srcdoc.includes('Complete query from https://example.com/prefix/api/lsuanimoaichat/admin/sessions/3/'));
    assert.ok(!frame.srcdoc.includes('/sessions/2/'));
    assert.deepEqual(s.selectedSessionIds.value, [1, 3]);
    assert.equal(s.exportingSessions.value, false);
    frame.onload();
    assert.equal(frame.printed, 1);
    frame.events.afterprint();
    assert.equal(frame.removed, true);
    assert.match(s.toast.value.message, /Save as PDF/);
  } finally { subject.dispose(); browser.dispose(); }
});

test('PDF export never opens a partial report when a selected history fails', async () => {
  const browser = pdfDocument();
  const subject = panel(async url => {
    if (url.includes('/sessions/1/')) throw new Error('Not found');
    return { id: 2, messages: [{ sender: 'user', message: 'Second query' }] };
  }, { listSessions: () => [{ id: 1 }, { id: 2 }] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    s.selectedSessionIds.value = [1, 2];
    await s.exportSelectedSessions();
    assert.equal(browser.frames.length, 0);
    assert.equal(s.exportingSessions.value, false);
    assert.match(s.toast.value.message, /Could not export all selected conversations/);
    assert.deepEqual(s.selectedSessionIds.value, [1, 2]);
  } finally { subject.dispose(); browser.dispose(); }
});

test('PDF export requires a selection and reports conversations with no visitor queries', async () => {
  const browser = pdfDocument();
  const subject = panel(async () => ({ id: 1, messages: [{ sender: 'bot', message: 'Welcome' }] }),
    { listSessions: () => [{ id: 1 }] });
  try {
    const s = subject.state;
    await s.exportSelectedSessions();
    assert.equal(subject.calls.length, 0);
    await s.fetchSessions();
    s.selectedSessionIds.value = [1];
    await s.exportSelectedSessions();
    assert.equal(browser.frames.length, 0);
    assert.match(s.toast.value.message, /no visitor questions or queries/);
  } finally { subject.dispose(); browser.dispose(); }
});

test('PDF export blocks duplicate requests and stops if the admin panel unmounts', async () => {
  const browser = pdfDocument();
  const pending = deferred();
  const subject = panel(() => pending.promise, { listSessions: () => [{ id: 1 }] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    s.selectedSessionIds.value = [1];
    const exporting = s.exportSelectedSessions();
    assert.equal(s.exportingSessions.value, true);
    await s.exportSelectedSessions();
    assert.equal(subject.calls.filter(call => call.url.endsWith('/sessions/1/')).length, 1);
    subject.dispose();
    pending.resolve({ id: 1, messages: [{ sender: 'user', message: 'Question' }] });
    await exporting;
    assert.equal(browser.frames.length, 0);
  } finally { browser.dispose(); }
});

test('one knowledge base combines facts, conversation and policy entries with searchable categories', async () => {
  const subject = panel(async () => []);
  try {
    const s = subject.state;
    s.faqs.value = [
      { id: 1, question: 'President', answer: 'Verified appointment.', category: 'University Administrators', response_mode: 'conversational' },
      { id: 2, question: 'Hello', answer: 'Friendly conversation guidance.', category: 'Animo Chat Response', response_mode: 'faq' },
      { id: 3, question: 'Admission steps', answer: 'Visit enrollment.', category: 'Admissions', response_mode: 'faq' },
      { id: 4, question: 'Respect', answer: 'Professional conduct.', category: 'Profanity', response_mode: 'communication_policy' },
    ];
    assert.deepEqual(s.displayedFaqs.value.map(item => item.id), [1, 2, 3, 4]);
    assert.equal(s.categoryLabel('Animo Chat Response'), 'Conversation');
    s.knowledgeSearch.value = 'enrollment';
    assert.deepEqual(s.displayedFaqs.value.map(item => item.id), [3]);
    s.knowledgeSearch.value = '';
    s.knowledgeCategory.value = 'Profanity';
    assert.deepEqual(s.displayedFaqs.value.map(item => item.id), [4]);
    s.openCreateFaq();
    assert.equal(s.faqForm.value.response_mode, 'conversational');
    s.openEditFaq(s.faqs.value[2]);
    assert.equal(s.faqForm.value.category, 'Admissions');
    assert.equal(s.faqForm.value.response_mode, 'conversational');
    assert.ok(descriptor.template.content.includes('Knowledge Base'));
    assert.ok(!descriptor.template.content.includes('FAQ Manager'));
    assert.ok(!descriptor.template.content.includes('Use the saved answer'));
  } finally { subject.dispose(); }
});

test('knowledge filters clear hidden selections and new entries save as conversational references', async () => {
  const subject = panel(async (_url, options) => ({ id: 3, ...options?.body }));
  try {
    const s = subject.state;
    s.faqs.value = [{ id: 1, question: 'Enrollment', category: 'Admissions' }, { id: 2, question: 'Hello', category: 'Conversation' }];
    s.toggleAllFaqs();
    s.knowledgeCategory.value = 'Admissions';
    await Vue.nextTick();
    assert.deepEqual([...s.selectedFaqIds.value], [1]);
    s.openCreateFaq();
    s.faqForm.value.question = 'Where to apply?';
    s.faqForm.value.answer = 'The approved admission reference.';
    await s.saveFaq();
    const sent = subject.calls.find(call => call.url.endsWith('/faqs/create/'));
    assert.equal(sent.options.body.response_mode, 'conversational');
    assert.equal(s.faqs.value[0].id, 3);
    assert.equal(s.showFaqModal.value, false);
  } finally { subject.dispose(); }
});

test('support panel script, template, and styles compile', () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: filename.pathname, id: 'animo-admin-test' }).errors, []);
  for (const style of descriptor.styles) {
    assert.deepEqual(compileStyle({ source: style.content, filename: filename.pathname, id: 'animo-admin-test', scoped: style.scoped }).errors, []);
  }
});

test('suggests automatically, copies a draft, and sends only through Reply', async () => {
  const subject = panel(async (url, options) => {
    if (url.endsWith('/suggested-reply/')) return suggestion();
    if (url.endsWith('/reply/')) return { id: 11, sender: 'human', message: options.body.message };
    return session();
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    assert.equal(s.suggestedReply.value, suggestion().reply);
    assert.equal(s.adminReplyText.value, '');
    assert.equal(s.detailSession.value.messages.length, 1);
    assert.equal(subject.calls.filter(c => c.url.endsWith('/reply/')).length, 0);
    await s.useSuggestedReply();
    assert.equal(s.adminReplyText.value, suggestion().reply);
    s.adminReplyText.value += '\nCan you share more details?  ';
    await s.sendAdminReply();
    await settle();
    const sent = subject.calls.find(c => c.url.endsWith('/reply/'));
    assert.equal(sent.options.body.message, `${suggestion().reply}\nCan you share more details?`);
    assert.equal(s.adminReplyText.value, '');
    assert.equal(s.suggestionTarget.value, null);
    assert.equal(s.suggestedReply.value, '');
    assert.equal(s.detailSession.value.messages.length, 2);
  } finally { subject.dispose(); }
});

test('reply delivery feedback distinguishes email success, failure, and missing addresses', async () => {
  for (const status of ['sent', 'failed', 'not_provided']) {
    const subject = panel(async (url, options) => {
      if (url.endsWith('/suggested-reply/')) return suggestion();
      if (url.endsWith('/reply/')) return {
        id: 11, sender: 'human', message: options.body.message,
        email_delivery: { status, recipient: status === 'not_provided' ? null : 'visitor@example.com' },
      };
      return { ...session(), visitor_email: ' visitor@example.com ' };
    });
    try {
      const s = subject.state;
      await s.openDetail({ id: 1 });
      assert.equal(s.visitorReplyEmail.value, 'visitor@example.com');
      s.adminReplyText.value = 'Here is our reply.';
      await s.sendAdminReply();
      assert.equal(s.detailSession.value.messages.at(-1).sender, 'human');
      assert.equal(s.adminReplyText.value, '');
      assert.equal(subject.calls.find(c => c.url.endsWith('/reply/')).options.retry, 0);
      if (status === 'sent') {
        assert.equal(s.toast.value.type, 'success');
        assert.match(s.toast.value.message, /emailed to visitor@example.com/);
      } else if (status === 'failed') {
        assert.equal(s.toast.value.type, 'warning');
        assert.match(s.toast.value.message, /saved in chat, but the email could not be sent/);
      } else {
        assert.equal(s.toast.value.type, 'info');
        assert.match(s.toast.value.message, /No valid visitor email/);
      }
    } finally { subject.dispose(); }
  }
});

test('reply composer does not treat malformed visitor addresses as email recipients', async () => {
  const subject = panel(async () => ({ ...session(), visitor_email: 'invalid address' }));
  try {
    await subject.state.openDetail({ id: 1 });
    assert.equal(subject.state.visitorReplyEmail.value, '');
  } finally { subject.dispose(); }
});

test('admin reply and polling retain the staff name and profile with a safe avatar fallback', async () => {
  let server = session();
  const reply = { id: 11, sender: 'human', message: 'Hello from tech support',
    staff_name: 'Jo Renlee Luna', staff_avatar_url: 'https://example.com/jo.jpg' };
  const subject = panel(async url => {
    if (url.endsWith('/suggested-reply/')) return suggestion();
    if (url.endsWith('/reply/')) {
      server = { ...server, messages: [...server.messages, reply] };
      return structuredClone(reply);
    }
    return structuredClone(server);
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    s.adminReplyText.value = reply.message;
    await s.sendAdminReply();
    assert.equal(s.detailSession.value.messages.at(-1).staff_name, 'Jo Renlee Luna');
    await s.pollAdminData();
    const message = s.detailSession.value.messages.at(-1);
    assert.equal(s.staffDisplayName(message), 'Jo Renlee Luna');
    assert.equal(s.staffAvatarUrl(message), reply.staff_avatar_url);
    s.onStaffAvatarError(message);
    assert.equal(s.staffAvatarUrl(message), '');
    assert.equal(s.staffInitials(message), 'JR');
    assert.equal(s.staffDisplayName({ sender: 'human' }), 'LSU Tech Support');
    assert.equal(s.staffInitials({ sender: 'human' }), 'TS');
    assert.equal(s.staffAvatarUrl({ ...reply, staff_avatar_url: 'javascript:alert(1)' }), '');
  } finally { subject.dispose(); }
});

test('polling refreshes suggestions only for new visitor messages and preserves typed drafts', async () => {
  let messages = session().messages;
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion(messages.at(-1).id) : session(1, messages));
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    s.adminReplyText.value = 'My unfinished reply';
    await s.pollAdminData();
    await settle();
    assert.equal(subject.calls.filter(c => c.url.endsWith('/suggested-reply/')).length, 1);
    messages = [...messages, { id: 11, sender: 'user', message: 'Can you help me enroll?' }];
    await s.pollAdminData();
    await settle();
    assert.equal(subject.calls.filter(c => c.url.endsWith('/suggested-reply/')).length, 2);
    assert.equal(s.adminReplyText.value, 'My unfinished reply');
    messages = [...messages, { id: 12, sender: 'human', message: 'Here are the steps.' }];
    await s.pollAdminData();
    await settle();
    assert.equal(s.suggestedReply.value, '');
  } finally { subject.dispose(); }
});

test('a slow suggestion cannot appear in a different session', async () => {
  const pending = deferred();
  const subject = panel(async url => {
    if (url.endsWith('/1/suggested-reply/')) return pending.promise;
    if (url.endsWith('/2/suggested-reply/')) return suggestion(20, 'Second visitor reply');
    return session(url.endsWith('/2/') ? 2 : 1);
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    s.adminReplyText.value = 'Draft for visitor one';
    await s.openDetail({ id: 2 });
    await settle();
    pending.resolve(suggestion(10, 'Stale reply for visitor one'));
    await settle();
    assert.equal(s.suggestedReply.value, 'Second visitor reply');
    assert.equal(s.adminReplyText.value, '');
    assert.equal(subject.calls.find(c => c.url.endsWith('/1/suggested-reply/')).options.signal.aborted, true);
  } finally { subject.dispose(); }
});

test('failed suggestions can be retried without changing the staff draft', async () => {
  let fail = true;
  const subject = panel(async url => {
    if (url.endsWith('/suggested-reply/')) {
      if (fail) throw new Error('Unavailable');
      return suggestion();
    }
    return session();
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    assert.match(s.suggestionError.value, /Could not load/);
    assert.equal(s.suggestionLoading.value, false);
    s.adminReplyText.value = 'Keep this';
    fail = false;
    await s.fetchSuggestedReply();
    assert.equal(s.suggestionError.value, '');
    assert.equal(s.adminReplyText.value, 'Keep this');
    assert.equal(s.suggestedReply.value, suggestion().reply);
  } finally { subject.dispose(); }
});

test('replacing a typed reply needs an explicit selection and can be cancelled', async () => {
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion() : session());
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    s.adminReplyText.value = 'Existing draft';
    const cancelled = s.useSuggestedReply();
    s.handleConfirmCancel();
    await cancelled;
    assert.equal(s.adminReplyText.value, 'Existing draft');
    const accepted = s.useSuggestedReply();
    s.handleConfirmOk();
    await accepted;
    assert.equal(s.adminReplyText.value, suggestion().reply);
    assert.equal(subject.calls.filter(c => c.url.endsWith('/reply/')).length, 0);
  } finally { subject.dispose(); }
});

test('suggestions for a different message are never offered', async () => {
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion(999) : session());
  try {
    await subject.state.openDetail({ id: 1 });
    await settle();
    assert.equal(subject.state.suggestedReply.value, '');
    assert.match(subject.state.suggestionError.value, /conversation changed/);
  } finally { subject.dispose(); }
});

test('chat tabs filter and sort replied and resolved sessions with matching counts', async () => {
  const rows = [
    { id: 1, workflow_status: 'open', last_activity: '2026-12-04T01:00:00Z' },
    { id: 2, workflow_status: 'replied', last_support_reply_at: '2026-12-04T03:00:00Z' },
    { id: 3, workflow_status: 'replied', last_support_reply_at: '2026-12-04T02:00:00Z' },
    { id: 4, is_resolved: true, workflow_status: 'resolved', resolved_at: '2026-12-04T04:00:00Z' },
    { id: 5, is_resolved: true, workflow_status: 'resolved', resolved_at: '2026-12-04T05:00:00Z' },
  ];
  const subject = panel(async () => session(), { listSessions: () => structuredClone(rows) });
  try {
    const s = subject.state;
    await s.fetchSessions();
    assert.equal(s.filteredSessions.value.length, 3);
    s.sessionPage.value = 9;
    s.selectedSessionIds.value = [1];
    s.activeTab.value = 'replied';
    await settle();
    assert.deepEqual(s.filteredSessions.value.map(r => r.id), [2, 3]);
    assert.equal(s.repliedSessions.value.length, 2);
    assert.equal(s.sessionPage.value, 1);
    assert.deepEqual([...s.selectedSessionIds.value], []);
    s.activeTab.value = 'resolved';
    await settle();
    assert.deepEqual(s.filteredSessions.value.map(r => r.id), [5, 4]);
    assert.equal(s.resolvedSessions.value.length, 2);
    assert.equal(s.sessionStatusLabel(rows[4]), 'Resolved');
    s.activeTab.value = 'sessions';
    await settle();
    assert.equal(s.filteredSessions.value.length, 3);
  } finally { subject.dispose(); }
});

test('resolving and reopening update the detail, tab counts, and suggestions', async () => {
  let server = { ...session(), is_resolved: false, workflow_status: 'open' };
  const subject = panel(async (url, options) => {
    if (url.endsWith('/resolution/')) {
      server = { ...server, is_resolved: options.body.is_resolved,
        workflow_status: options.body.is_resolved ? 'resolved' : 'open',
        resolved_at: options.body.is_resolved ? '2026-12-04T03:00:00Z' : null };
      return structuredClone(server);
    }
    if (url.endsWith('/suggested-reply/')) return suggestion();
    return structuredClone(server);
  }, { listSessions: () => [structuredClone(server)] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    await settle();
    await s.setSessionResolved(true);
    await settle();
    assert.equal(s.detailSession.value.is_resolved, true);
    assert.equal(s.resolvedSessions.value.length, 1);
    assert.equal(s.suggestionTarget.value, null);
    await s.setSessionResolved(false);
    await settle();
    assert.equal(s.detailSession.value.is_resolved, false);
    assert.equal(s.resolvedSessions.value.length, 0);
    assert.equal(s.suggestedReply.value, suggestion().reply);
    assert.equal(subject.calls.filter(c => c.url.endsWith('/resolution/')).length, 2);
    assert.equal(subject.calls.filter(c => c.url.endsWith('/reply/')).length, 0);
  } finally { subject.dispose(); }
});

test('sending a staff reply moves the chat into the replied tab', async () => {
  let server = { ...session(), is_resolved: false, workflow_status: 'open' };
  const subject = panel(async (url, options) => {
    if (url.endsWith('/suggested-reply/')) return suggestion();
    if (url.endsWith('/reply/')) {
      const reply = { id: 11, sender: 'human', message: options.body.message, created_at: '2026-12-04T03:00:00Z' };
      server = { ...server, messages: [...server.messages, reply], workflow_status: 'replied', last_support_reply_at: reply.created_at };
      return reply;
    }
    return structuredClone(server);
  }, { listSessions: () => [structuredClone(server)] });
  try {
    const s = subject.state;
    await s.fetchSessions();
    await s.openDetail({ id: 1 });
    await settle();
    s.adminReplyText.value = 'Here are the instructions.';
    await s.sendAdminReply();
    await settle();
    assert.equal(s.repliedSessions.value.length, 1);
    assert.equal(s.detailSession.value.workflow_status, 'replied');
    s.activeTab.value = 'replied';
    await settle();
    assert.deepEqual(s.filteredSessions.value.map(r => r.id), [1]);
  } finally { subject.dispose(); }
});

test('polling a new visitor message removes a chat from resolved and offers a new draft', async () => {
  let server = { ...session(), is_resolved: true, workflow_status: 'resolved', resolved_at: '2026-12-04T03:00:00Z' };
  const subject = panel(async url => url.endsWith('/suggested-reply/') ? suggestion(11) : structuredClone(server),
    { listSessions: () => [structuredClone(server)] });
  try {
    const s = subject.state;
    s.activeTab.value = 'resolved';
    await settle();
    await s.openDetail({ id: 1 });
    await settle();
    assert.equal(s.resolvedSessions.value.length, 1);
    server = { ...server, is_resolved: false, workflow_status: 'open', resolved_at: null,
      messages: [...server.messages, { id: 11, sender: 'user', message: 'I need more help.' }] };
    await s.pollAdminData();
    await settle();
    assert.equal(s.resolvedSessions.value.length, 0);
    assert.equal(s.filteredSessions.value.length, 0);
    assert.equal(s.detailSession.value.is_resolved, false);
    assert.equal(s.suggestedReply.value, suggestion().reply);
  } finally { subject.dispose(); }
});

test('a delayed poll cannot undo a completed resolution', async () => {
  const pending = deferred();
  let delayDetail = false;
  let server = { ...session(), is_resolved: false, workflow_status: 'open' };
  const subject = panel(async (url, options) => {
    if (url.endsWith('/resolution/')) {
      server = { ...server, is_resolved: options.body.is_resolved, workflow_status: 'resolved' };
      return structuredClone(server);
    }
    if (url.endsWith('/suggested-reply/')) return suggestion();
    if (delayDetail) return pending.promise;
    return structuredClone(server);
  }, { listSessions: () => [structuredClone(server)] });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    delayDetail = true;
    const polling = s.pollAdminData();
    await settle();
    await s.setSessionResolved(true);
    pending.resolve({ ...session(), is_resolved: false, workflow_status: 'open' });
    await polling;
    await settle();
    assert.equal(s.detailSession.value.is_resolved, true);
    assert.equal(s.suggestionTarget.value, null);
  } finally { subject.dispose(); }
});

test('a failed resolution preserves the open chat and reports the error', async () => {
  const subject = panel(async url => {
    if (url.endsWith('/resolution/')) throw new Error('Unavailable');
    return url.endsWith('/suggested-reply/') ? suggestion() : { ...session(), is_resolved: false };
  });
  try {
    const s = subject.state;
    await s.openDetail({ id: 1 });
    await settle();
    await s.setSessionResolved(true);
    assert.equal(s.detailSession.value.is_resolved, false);
    assert.equal(s.resolutionSaving.value, false);
    assert.match(s.toast.value.message, /Failed to update chat status/);
  } finally { subject.dispose(); }
});

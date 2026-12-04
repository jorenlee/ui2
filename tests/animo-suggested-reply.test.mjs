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
    assert.equal(s.filteredSessions.value.length, 5);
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
    assert.equal(s.filteredSessions.value.length, 5);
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

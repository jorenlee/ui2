import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { normalizeAnimoReply } from '../app/utils/animoReply.js';

const nr = createRequire(import.meta.resolve('nuxt'));
const vr = createRequire(nr.resolve('vue'));
const Vue = vr('vue');
const { parse, compileScript, compileTemplate, compileStyle } = vr('@vue/compiler-sfc');
const filename = new URL('../app/components/LSUAnimoAI.vue', import.meta.url);
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'));
const compiled = compileScript(descriptor, { id: 'animo-chat-adk' }).content
  .replace(/^import .* from ['"]vue['"];?\r?$/gm, '')
  .replace(/^import .*animoReply\.js['"];?\r?$/gm, '').replace('export default', 'return');

const SESSION_KEY = 'lsuanimoai_session:https://example.com';

function chat(fetch, { client = false, storage = new Map(), apiUrl = 'https://example.com', clock = null, page = { hidden: false } } = {}) {
  const scope = Vue.effectScope();
  const component = new Function('Vue', 'normalizeAnimoReply', 'useRuntimeConfig', '$fetch', 'process', 'localStorage', 'setTimeout', 'clearTimeout', 'Date', 'document',
    `const { ref, computed, nextTick, onMounted, onUnmounted } = Vue;\n${compiled}`)(
    { ...Vue, onMounted() {}, onUnmounted() {} },
    normalizeAnimoReply,
    () => ({ public: { apiUrl } }), fetch, { client }, {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    }, clock?.setTimeout || setTimeout, clock?.clearTimeout || clearTimeout, clock?.Date || Date, page,
  );
  const state = scope.run(() => component.setup({}, { expose() {} }));
  return { state, dispose() { state.stopFeedbackIdleTimer(); state.stopPolling(); scope.stop(); } };
}

test('visitor chat displays only readable AI text and keeps visitor messages unchanged', () => {
  const subject = chat(async () => ({}));
  try {
    const raw = JSON.stringify({ action: 'answer', reply: 'First line\nSecond line', source_ids: [] })
      .replace(/"/g, '\\"');
    assert.equal(subject.state.renderText(raw), 'First line<br>Second line');
    assert.ok(subject.state.renderText(raw, false).includes('action'));
    const unsafe = JSON.stringify({ reply: '<img src=x onerror=alert(1)>' });
    assert.ok(!subject.state.renderText(unsafe).includes('<img'));
  } finally { subject.dispose(); }
});

function feedbackClock() {
  let now = Date.UTC(2026, 11, 22), nextId = 0;
  const timers = new Map();
  return {
    Date: class extends Date {
      constructor(...args) { if (args.length) super(...args); else super(now); }
      static now() { return now; }
    },
    setTimeout(fn, delay) { const id = ++nextId; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    advance(duration) {
      const target = now + duration;
      while (true) {
        const due = [...timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        now = due[1].at;
        timers.delete(due[0]);
        due[1].fn();
      }
      now = target;
    },
  };
}

function activeFeedbackChat(fetch = async () => ({ session_id: 'survey-chat', reply: 'A reply', source: 'conversation' }), options = {}) {
  const clock = feedbackClock();
  const subject = chat(fetch, { ...options, clock, client: true });
  subject.state.isOpen.value = true;
  subject.state.sessionId.value = 'survey-chat';
  return { ...subject, clock };
}

test('two minutes of inactivity activates website feedback once per conversation', () => {
  const storage = new Map();
  const subject = activeFeedbackChat(undefined, { storage });
  try {
    const s = subject.state;
    s.recordChatActivity();
    subject.clock.advance(119999);
    assert.equal(s.showFeedback.value, false);
    subject.clock.advance(1);
    assert.equal(s.showFeedback.value, true);
    assert.equal(storage.get('ainimo_feedback_prompted:https://example.com'), 'survey-chat');
    s.openChatView();
    subject.clock.advance(600000);
    assert.equal(s.showFeedback.value, false);
  } finally { subject.dispose(); }
});

test('user activity restarts the idle timer while history polling does not', async () => {
  const subject = activeFeedbackChat(async () => ({ messages: [] }));
  try {
    const s = subject.state;
    s.recordChatActivity();
    subject.clock.advance(60000);
    await s.fetchHistory();
    subject.clock.advance(59000);
    s.recordChatActivity();
    subject.clock.advance(119999);
    assert.equal(s.showFeedback.value, false);
    subject.clock.advance(1);
    assert.equal(s.showFeedback.value, true);
  } finally { subject.dispose(); }
});

test('the eighth successful question opens feedback after its reply completes', async () => {
  let calls = 0, finish;
  const subject = activeFeedbackChat(async () => {
    if (++calls === 8) return new Promise(resolve => { finish = resolve; });
    return { session_id: 'survey-chat', reply: 'An answer', source: 'conversation' };
  });
  try {
    const s = subject.state;
    for (let index = 0; index < 7; index++) {
      s.inputText.value = `Question ${index + 1}`;
      await s.sendMessage();
      assert.equal(s.showFeedback.value, false);
    }
    s.inputText.value = 'Question 8';
    const pending = s.sendMessage();
    await Vue.nextTick();
    assert.equal(s.isSending.value, true);
    assert.equal(s.showFeedback.value, false);
    finish({ session_id: 'survey-chat', reply: 'Eighth answer', source: 'conversation' });
    await pending;
    assert.equal(s.questionCount.value, 8);
    assert.equal(s.showFeedback.value, true);
    assert.ok(s.messages.value.some(message => message.text === 'Eighth answer'));
  } finally { subject.dispose(); }
});

test('failed sends do not count toward the eight-question trigger', async () => {
  let calls = 0;
  const subject = activeFeedbackChat(async () => {
    if (++calls === 8) throw new Error('Network failure');
    return { session_id: 'survey-chat', reply: 'An answer', source: 'conversation' };
  });
  try {
    const s = subject.state;
    for (let index = 0; index < 8; index++) {
      s.inputText.value = `Question ${index + 1}`;
      await s.sendMessage();
    }
    assert.equal(s.questionCount.value, 7);
    assert.equal(s.showFeedback.value, false);
  } finally { subject.dispose(); }
});

test('drafts defer both feedback triggers until a later completed question', async () => {
  let calls = 0, finish;
  const subject = activeFeedbackChat(async () => {
    if (++calls === 8) return new Promise(resolve => { finish = resolve; });
    return { session_id: 'survey-chat', reply: 'An answer', source: 'conversation' };
  });
  try {
    const s = subject.state;
    for (let index = 0; index < 7; index++) {
      s.inputText.value = `Question ${index + 1}`;
      await s.sendMessage();
    }
    s.inputText.value = 'Question 8';
    const pending = s.sendMessage();
    await Vue.nextTick();
    s.inputText.value = 'My next question draft';
    finish({ session_id: 'survey-chat', reply: 'Eighth answer', source: 'conversation' });
    await pending;
    subject.clock.advance(120000);
    assert.equal(s.showFeedback.value, false);
    assert.equal(s.inputText.value, 'My next question draft');
    await s.sendMessage();
    assert.equal(s.questionCount.value, 9);
    assert.equal(s.showFeedback.value, true);
  } finally { subject.dispose(); }
});

test('pending replies, dialogs, agent selection and minimization pause automatic feedback', () => {
  for (const flag of ['isSending', 'isDeleting', 'showResetConfirm', 'showDeleteConfirm', 'showAgentPick', 'isMinimized']) {
    const subject = activeFeedbackChat();
    try {
      const s = subject.state;
      s.recordChatActivity();
      s[flag].value = true;
      subject.clock.advance(120000);
      assert.equal(s.showFeedback.value, false, flag);
      s[flag].value = false;
      s.recordChatActivity();
      subject.clock.advance(120000);
      assert.equal(s.showFeedback.value, true, flag);
    } finally { subject.dispose(); }
  }
});

test('closing the chat and hidden pages never automatically open the widget', () => {
  const page = { hidden: false };
  const subject = activeFeedbackChat(undefined, { page });
  try {
    const s = subject.state;
    s.recordChatActivity();
    s.closeChat();
    subject.clock.advance(120000);
    assert.equal(s.showFeedback.value, false);
    assert.equal(s.isOpen.value, false);
    s.isOpen.value = true;
    s.recordChatActivity();
    page.hidden = true;
    s.onFeedbackVisibilityChange();
    subject.clock.advance(120000);
    assert.equal(s.showFeedback.value, false);
    page.hidden = false;
    s.onFeedbackVisibilityChange();
    subject.clock.advance(119999);
    assert.equal(s.showFeedback.value, false);
    subject.clock.advance(1);
    assert.equal(s.showFeedback.value, true);
  } finally { subject.dispose(); }
});

test('restored history contributes its questions without prompting while the widget is closed', async () => {
  const messages = Array.from({ length: 8 }, (_, index) => [
    { id: index * 2 + 1, sender: 'user', message: `Question ${index + 1}` },
    { id: index * 2 + 2, sender: 'bot', message: 'An answer' },
  ]).flat();
  const clock = feedbackClock();
  const subject = chat(async () => ({ messages }), { client: true, clock });
  try {
    const s = subject.state;
    s.sessionId.value = 'restored-survey-chat';
    s.agentGender.value = 'female';
    await s.fetchHistory();
    assert.equal(s.questionCount.value, 8);
    assert.equal(s.showFeedback.value, false);
    await s.openChat();
    assert.equal(s.showFeedback.value, true);
  } finally { subject.dispose(); }
});

test('a previous manual or automatic feedback visit is remembered after a reload', () => {
  const storage = new Map([['ainimo_feedback_prompted:https://example.com', 'survey-chat']]);
  const subject = activeFeedbackChat(undefined, { storage });
  try {
    const s = subject.state;
    s.questionCount.value = 8;
    s.activateFeedbackPrompts();
    subject.clock.advance(120000);
    assert.equal(s.showFeedback.value, false);
  } finally { subject.dispose(); }
});

test('recently submitted feedback suppresses automatic requests in another conversation', () => {
  const storage = new Map([['ainimo_feedback_last_submission:https://example.com', String(Date.UTC(2026, 11, 22))]]);
  const subject = activeFeedbackChat(undefined, { storage });
  try {
    const s = subject.state;
    s.questionCount.value = 8;
    s.activateFeedbackPrompts();
    subject.clock.advance(120000);
    assert.equal(s.showFeedback.value, false);
  } finally { subject.dispose(); }
});

test('resetting a conversation resets question counting and permits one fresh prompt', async () => {
  const subject = activeFeedbackChat(async () => ({ session_id: 'new-survey-chat' }));
  try {
    const s = subject.state;
    s.questionCount.value = 8;
    s.openFeedback();
    s.openChatView();
    await s.confirmResetChat();
    assert.equal(s.questionCount.value, 0);
    assert.equal(s.feedbackPromptShown.value, false);
    subject.clock.advance(120000);
    assert.equal(s.showFeedback.value, true);
  } finally { subject.dispose(); }
});

test('website feedback navigation preserves both drafts and the conversation', async () => {
  let calls = 0;
  const subject = chat(async () => { calls++; });
  try {
    const s = subject.state;
    s.sessionId.value = 'saved-conversation';
    s.messages.value = [{ sender: 'user', text: 'My previous question' }];
    s.inputText.value = 'An unsent chat question';
    s.feedbackDraft.value = { experience: 'Suggestion', message: 'A website suggestion' };
    s.openFeedback();
    assert.equal(s.showFeedback.value, true);
    assert.equal(calls, 0);
    s.toggleMin();
    s.toggleMin();
    s.openChatView();
    assert.equal(s.showFeedback.value, false);
    assert.equal(s.sessionId.value, 'saved-conversation');
    assert.equal(s.messages.value[0].text, 'My previous question');
    assert.equal(s.inputText.value, 'An unsent chat question');
    assert.deepEqual(s.feedbackDraft.value, { experience: 'Suggestion', message: 'A website suggestion' });
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('explicit website feedback commands open the survey without calling the AI', async () => {
  let calls = 0;
  const subject = chat(async () => { calls++; });
  try {
    const s = subject.state;
    for (const command of ['website feedback', 'Rate the website', 'feedback survey']) {
      s.openChatView();
      s.inputText.value = command;
      await s.sendMessage();
      assert.equal(s.showFeedback.value, true);
      assert.equal(s.inputText.value, '');
      assert.equal(s.isSending.value, false);
    }
    assert.equal(calls, 0);
    assert.equal(s.messages.value.length, 0);
  } finally { subject.dispose(); }
});

test('AI replies received while viewing feedback count as unread until returning to chat', async () => {
  let finish;
  const subject = chat(() => new Promise(resolve => { finish = resolve; }));
  try {
    const s = subject.state;
    s.isOpen.value = true;
    s.inputText.value = 'Hello';
    const sending = s.sendMessage();
    await Vue.nextTick();
    s.openFeedback();
    finish({ session_id: 'feedback-conversation', reply: 'Hello from AInimo', source: 'conversation' });
    await sending;
    assert.equal(s.unread.value, 1);
    s.openChatView();
    assert.equal(s.unread.value, 0);
    assert.ok(s.messages.value.some(message => message.text === 'Hello from AInimo'));
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('choosing an agent starts and sends anonymously without a contact form', async () => {
  const calls = [];
  const subject = chat(async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/start/') ? { session_id: 'anonymous-chat' } : {
      session_id: 'anonymous-chat', reply: 'A reply', source: 'conversation',
    };
  });
  try {
    const s = subject.state;
    await s.pickAgent('female');
    assert.equal(s.showAgentPick.value, false);
    assert.equal(s.sessionId.value, 'anonymous-chat');
    assert.deepEqual(calls[0].options.body, {});
    assert.equal(s.messages.value.filter(message => message.source === 'greeting').length, 1);
    s.inputText.value = 'Hello';
    await s.sendMessage();
    assert.deepEqual(calls[1].options.body, { session_id: 'anonymous-chat', message: 'Hello' });
    assert.equal(s.visitorName, undefined);
    assert.equal(s.visitorEmail, undefined);
    assert.equal(s.nameStep, undefined);
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('rapid opens share one anonymous session start and one welcome', async () => {
  let finish;
  let calls = 0;
  const subject = chat(() => {
    calls++;
    return new Promise(resolve => { finish = resolve; });
  });
  try {
    const s = subject.state;
    s.agentGender.value = 'female';
    const first = s.openChat();
    const second = s.openChat();
    assert.equal(calls, 1);
    finish({ session_id: 'one-session' });
    await Promise.all([first, second]);
    assert.equal(s.sessionId.value, 'one-session');
    assert.equal(s.messages.value.filter(message => message.source === 'greeting').length, 1);
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('sending during startup waits for its anonymous session instead of creating another', async () => {
  let finish;
  const sends = [];
  const subject = chat(async (url, options) => {
    if (url.endsWith('/start/')) return new Promise(resolve => { finish = resolve; });
    sends.push(options.body);
    return { session_id: 'pending-session', reply: 'Hello', source: 'conversation' };
  });
  try {
    const s = subject.state;
    const starting = s.startSession();
    s.inputText.value = 'Hello';
    const sending = s.sendMessage();
    await Vue.nextTick();
    assert.equal(sends.length, 0);
    finish({ session_id: 'pending-session' });
    await Promise.all([starting, sending]);
    assert.deepEqual(sends, [{ session_id: 'pending-session', message: 'Hello' }]);
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('restoring sessions keeps localhost, production and API prefixes separate', async () => {
  const backends = ['http://localhost:8000', 'https://api.example/production', 'https://api.example/staging'];
  const storage = new Map([
    ['lsuanimoai_session', 'unscoped-local-session'],
    ...backends.map((backend, index) => [`lsuanimoai_session:${backend}`, `backend-${index}`]),
  ]);
  for (const [index, apiUrl] of backends.entries()) {
    const requests = [];
    const subject = chat(async url => {
      requests.push(url);
      return { session_id: `backend-${index}`, messages: [] };
    }, { apiUrl: `${apiUrl}/`, client: true, storage });
    try {
      await subject.state.restoreSavedSession();
      assert.equal(subject.state.sessionId.value, `backend-${index}`);
      assert.deepEqual(requests, [`${apiUrl}/api/lsuanimoaichat/chat/backend-${index}/history/`]);
      subject.state.clearMissingSession();
      assert.equal(storage.has(`lsuanimoai_session:${apiUrl}`), false);
      assert.equal(storage.get('lsuanimoai_session'), 'unscoped-local-session');
    } finally { subject.state.stopPolling(); subject.dispose(); }
  }
});

test('a legacy or other-backend session is never requested from the selected API', async () => {
  const storage = new Map([
    ['lsuanimoai_session', '7dac626353524d53a024cf3be873d6bd'],
    ['lsuanimoai_session:http://localhost:8000', 'local-only-chat'],
  ]);
  let calls = 0;
  const subject = chat(async () => { calls++; }, {
    apiUrl: 'https://apipdp.lsu.edu.ph/buang_ka_eyy', client: true, storage,
  });
  try {
    await subject.state.restoreSavedSession();
    assert.equal(subject.state.sessionId.value, '');
    assert.equal(calls, 0);
    assert.equal(storage.get('lsuanimoai_session:http://localhost:8000'), 'local-only-chat');
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('missing saved history clears the expired session and preserves the visitor draft', async () => {
  const storage = new Map([[SESSION_KEY, 'deleted-chat']]);
  let calls = 0;
  const subject = chat(async (url, options) => {
    calls++;
    assert.ok(url.endsWith('/chat/deleted-chat/history/'));
    assert.deepEqual(options.query, { allow_missing: '1' });
    return { session_exists: false, session_id: null, messages: [] };
  }, { client: true, storage });
  try {
    const s = subject.state;
    s.sessionId.value = 'deleted-chat';
    s.messages.value = [{ sender: 'bot', text: 'Deleted conversation' }];
    s.inputText.value = 'My unsent question';
    s.unread.value = 2;
    s.startPolling();
    await s.fetchHistory();
    await s.fetchHistory();
    assert.equal(calls, 1);
    assert.equal(s.sessionId.value, '');
    assert.equal(storage.has(SESSION_KEY), false);
    assert.equal(s.messages.value.length, 0);
    assert.equal(s.unread.value, 0);
    assert.equal(s.inputText.value, 'My unsent question');
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('older APIs returning 404 recover while temporary failures preserve the session', async () => {
  for (const status of [404, 500, 503]) {
    const storage = new Map([[SESSION_KEY, 'saved-chat']]);
    const subject = chat(async () => { throw { response: { status } }; }, { client: true, storage });
    try {
      const s = subject.state;
      s.sessionId.value = 'saved-chat';
      s.messages.value = [{ sender: 'bot', text: 'Existing conversation' }];
      await s.fetchHistory();
      assert.equal(s.sessionId.value, status === 404 ? '' : 'saved-chat');
      assert.equal(s.messages.value.length, status === 404 ? 0 : 1);
      assert.equal(storage.has(SESSION_KEY), status !== 404);
    } finally { subject.dispose(); }
  }
});

test('a delayed history response cannot erase a different session', async () => {
  for (const response of [{ session_exists: false }, { messages: [{ id: 1, sender: 'bot', message: 'Old answer' }] }, 404]) {
    let finish;
    const subject = chat(() => new Promise((resolve, reject) => {
      finish = () => response === 404 ? reject({ statusCode: 404 }) : resolve(response);
    }));
    try {
      const s = subject.state;
      s.sessionId.value = 'old-chat';
      const pending = s.fetchHistory();
      s.sessionId.value = 'new-chat';
      s.messages.value = [{ sender: 'bot', text: 'New answer' }];
      finish();
      await pending;
      assert.equal(s.sessionId.value, 'new-chat');
      assert.equal(s.messages.value[0].text, 'New answer');
    } finally { subject.dispose(); }
  }
});

test('a history request started before a successful send cannot clear the active chat', async () => {
  let finishHistory;
  const subject = chat(async url => {
    if (url.endsWith('/history/')) return new Promise(resolve => { finishHistory = resolve; });
    return { session_id: 'active-chat', reply: 'New reply', source: 'conversation' };
  });
  try {
    const s = subject.state;
    s.sessionId.value = 'active-chat';
    const pending = s.fetchHistory();
    s.inputText.value = 'Hello';
    await s.sendMessage();
    finishHistory({ session_exists: false, messages: [] });
    await pending;
    assert.equal(s.sessionId.value, 'active-chat');
    assert.ok(s.messages.value.some(message => message.text === 'New reply'));
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('failed session starts keep no fabricated ID and the next send establishes a real session', async () => {
  for (const action of ['startSession', 'confirmResetChat']) {
    const storage = new Map();
    const subject = chat(async (url, options) => {
      if (url.endsWith('/start/')) throw new Error('Temporary connection failure');
      assert.ok(url.endsWith('/send/'));
      assert.equal(options.body.session_id, '');
      return { session_id: 'server-session', reply: 'Hello', source: 'conversation' };
    }, { client: true, storage });
    try {
      const s = subject.state;
      await s[action]();
      assert.equal(s.sessionId.value, '');
      assert.equal(storage.has(SESSION_KEY), false);
      await s.fetchHistory();
      s.inputText.value = 'Hello';
      await s.sendMessage();
      assert.equal(s.sessionId.value, 'server-session');
      assert.equal(storage.get(SESSION_KEY), 'server-session');
    } finally { subject.state.stopPolling(); subject.dispose(); }
  }
});

test('sending locks immediately so rapid submissions cannot create duplicate requests', async () => {
  let calls = 0;
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const subject = chat(async () => { calls++; return pending; });
  try {
    const s = subject.state;
    s.inputText.value = 'How much is Nursing tuition?';
    const first = s.sendMessage();
    s.inputText.value = 'What scholarships do you offer?';
    await s.sendMessage();
    await Vue.nextTick();
    assert.equal(calls, 1);
    assert.equal(s.isSending.value, true);
    assert.equal(s.inputText.value, 'What scholarships do you offer?');
    resolve({ reply: 'For tuition, email fas@lsu.edu.ph.', source: 'faq_exact' });
    await first;
    assert.equal(s.isSending.value, false);
    assert.equal(s.messages.value.filter(message => message.sender === 'user').length, 1);
    assert.equal(s.messages.value.some(message => message.typing), false);
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('document request Markdown links render with the exact URL and safe link labels', () => {
  const subject = chat(async () => ({}));
  try {
    const url = 'https://lsu.edu.ph/registrar/heu/appointment';
    const html = subject.state.renderText(`Visit the [Registrar document request page](${url}).`);
    assert.match(html, new RegExp(`href="${url}"`));
    assert.equal((html.match(/<a /g) || []).length, 1);
    assert.ok(html.includes('>Registrar document request page</a>.'));
    assert.ok(!html.includes('appointment)'));
    assert.ok(!subject.state.renderText('[unsafe](javascript:alert(1))').includes('<a '));
    assert.ok(!subject.state.renderText(`[<img src=x onerror=alert(1)>](${url})`).includes('<img'));
  } finally { subject.dispose(); }
});

test('generated answers use the agent label and provider outages show an AI availability status', () => {
  const subject = chat(async () => ({}));
  try {
    assert.equal(subject.state.sourceLabel('conversation').text, 'AInimo');
    assert.equal(subject.state.sourceLabel('ai_unavailable').text, 'AI temporarily unavailable');
  } finally { subject.dispose(); }
});

test('public history retains the selected question quote without staff metadata and refreshes deleted quotes', async () => {
  let quote = { id: 1, sender: 'user', message: 'How about accounting?', staff_name: 'Private name', staff_avatar_url: 'https://example.com/private.jpg' };
  const subject = chat(async () => ({ messages: [{ id: 2, sender: 'human', message: 'Accounting hours.', reply_to: quote }] }));
  try {
    const s = subject.state;
    s.sessionId.value = 'quoted-question';
    await s.fetchHistory();
    assert.deepEqual(s.messages.value[0].reply_to, { id: 1, sender: 'user', message: 'How about accounting?' });
    assert.equal(s.messages.value[0].reply_to.staff_name, undefined);
    quote = null;
    await s.fetchHistory();
    assert.equal(s.messages.value[0].reply_to, null);
  } finally { subject.dispose(); }
});

test('ADK chat component template and styles compile', () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: filename.pathname, id: 'animo-chat-adk' }).errors, []);
  for (const style of descriptor.styles) {
    assert.deepEqual(compileStyle({ source: style.content, filename: filename.pathname, id: 'animo-chat-adk', scoped: style.scoped }).errors, []);
  }
});

test('unread counter counts incoming responses, ignores visitor messages, and does not repeat counts', async () => {
  let history = [{ id: 1, sender: 'user', message: 'Hello' }];
  const subject = chat(async () => ({ messages: structuredClone(history) }));
  try {
    const s = subject.state;
    s.sessionId.value = 'unread-chat';
    await s.fetchHistory();
    assert.equal(s.unread.value, 0);
    history.push({ id: 2, sender: 'bot', message: 'How can I help?' });
    await s.fetchHistory();
    assert.equal(s.unread.value, 1);
    assert.equal(s.unreadLabel.value, '1');
    assert.equal(s.unreadDescription.value, '1 unread response');
    await s.fetchHistory();
    assert.equal(s.unread.value, 1);
    s.isOpen.value = true;
    s.isMinimized.value = true;
    history.push({ id: 3, sender: 'human', message: 'Tech Support is here.' });
    await s.fetchHistory();
    assert.equal(s.unread.value, 2);
    assert.equal(s.unreadDescription.value, '2 unread responses');
    s.toggleMin();
    assert.equal(s.unread.value, 0);
    s.stopPolling();
    history.push({ id: 4, sender: 'human', message: 'Another reply while you are reading.' });
    await s.fetchHistory();
    assert.equal(s.unread.value, 0);
    s.unread.value = 125;
    assert.equal(s.unreadLabel.value, '99+');
    assert.equal(s.unreadDescription.value, '125 unread responses');
  } finally { subject.state.stopPolling(); subject.dispose(); }
});

test('public history ignores staff identity and uses generic AI and Tech Support labels', async () => {
  const reply = { id: 1, sender: 'human', message: 'Hello from tech support',
    staff_name: 'Jo Renlee Luna', staff_avatar_url: 'https://example.com/jo.jpg' };
  const subject = chat(async () => ({ messages: [reply] }));
  try {
    const s = subject.state;
    s.sessionId.value = 'staff-profile-chat';
    await s.fetchHistory();
    const message = s.messages.value[0];
    assert.equal(message.staff_name, undefined);
    assert.equal(message.staff_avatar_url, undefined);
    assert.equal(s.publicSenderLabel(message), 'Tech Support');
    assert.equal(s.publicSenderLabel(reply), 'Tech Support');
    assert.equal(s.publicSenderLabel({ sender: 'bot' }), 'AI');
    assert.equal(JSON.stringify(s.messages.value).includes(reply.staff_name), false);
    assert.equal(JSON.stringify(s.messages.value).includes(reply.staff_avatar_url), false);
  } finally { subject.dispose(); }
});

test('history refresh removes previously loaded staff metadata without requiring a new message', async () => {
  const reply = { id: 1, sender: 'human', message: 'Hello' };
  const subject = chat(async () => ({ messages: [reply] }));
  try {
    const s = subject.state;
    s.sessionId.value = 'staff-metadata-chat';
    await s.fetchHistory();
    s.messages.value[0].staff_name = 'Named Staff';
    s.messages.value[0].staff_avatar_url = 'https://example.com/staff.jpg';
    await s.fetchHistory();
    assert.equal(s.messages.value.length, 1);
    assert.equal(s.messages.value[0].staff_name, undefined);
    assert.equal(s.messages.value[0].staff_avatar_url, undefined);
    assert.equal(s.publicSenderLabel(s.messages.value[0]), 'Tech Support');
  } finally { subject.dispose(); }
});

test('history reload retains the ADK reply and only official website citations', async () => {
  const official = { url: 'https://lsu.edu.ph/enrollment', title: 'Enrollment' };
  const subject = chat(async () => ({ messages: [{ id: 1, sender: 'bot', message: 'Visit Admissions.',
    source: 'google_adk', sources: [official, { url: 'https://lsu.edu.ph.evil.test/phishing' }] }] }));
  try {
    subject.state.sessionId.value = 'existing-chat';
    await subject.state.fetchHistory();
    const message = subject.state.messages.value[0];
    assert.equal(message.text, 'Visit Admissions.');
    assert.equal(message.source, 'google_adk');
    assert.deepEqual([...message.sources], [official]);
    assert.equal(subject.state.sourceLabel(message.source).text, 'LSU Website');
  } finally { subject.dispose(); }
});

test('FAQ-grounded ADK replies retain their label without adding website citations', async () => {
  const subject = chat(async () => ({ messages: [{ id: 1, sender: 'bot', message: 'Here are the scholarship options.',
    source: 'google_adk_faq', sources: [] }] }));
  try {
    subject.state.sessionId.value = 'faq-chat';
    await subject.state.fetchHistory();
    const message = subject.state.messages.value[0];
    assert.equal(subject.state.sourceLabel(message.source).text, 'LSU FAQs');
    assert.equal(message.sources.length, 0);
    assert.equal(subject.state.renderText('<script>bad()</script>').includes('<script>'), false);
  } finally { subject.dispose(); }
});

test('published website answers retain their citation when an AI provider is unavailable', async () => {
  const official = { url: 'https://lsu.edu.ph/administration/bot', title: 'Board of Trustees' };
  const subject = chat(async () => ({ messages: [{ id: 1, sender: 'bot', message: 'Published trustees and their roles.',
    source: 'website', sources: [official], is_escalated: false }] }));
  try {
    subject.state.sessionId.value = 'trustee-chat';
    await subject.state.fetchHistory();
    const message = subject.state.messages.value[0];
    assert.equal(subject.state.sourceLabel(message.source).text, 'LSU Website');
    assert.deepEqual([...message.sources], [official]);
    assert.equal(message.escalated, false);
  } finally { subject.dispose(); }
});

test('sitemap fallback shows official links without claiming a staff escalation', async () => {
  const source = { url: 'https://lsu.edu.ph/sitemap.xml', title: 'LSU website sitemap' };
  const subject = chat(async () => ({ messages: [{ id: 1, sender: 'bot', message: 'These public LSU pages may help.',
    source: 'website_links', sources: [source], is_escalated: false }] }));
  try {
    subject.state.sessionId.value = 'sitemap-chat';
    await subject.state.fetchHistory();
    const message = subject.state.messages.value[0];
    assert.equal(subject.state.sourceLabel(message.source).text, 'LSU Website');
    assert.equal(message.escalated, false);
    assert.deepEqual([...message.sources], [source]);
  } finally { subject.dispose(); }
});

test('FAQ-only replies and unknown-answer contact labels survive history reload', async () => {
  const subject = chat(async () => ({ messages: [
    { id: 1, sender: 'bot', message: 'The approved FAQ answer.', source: 'faq_exact', sources: [], is_escalated: false },
    { id: 2, sender: 'bot', message: 'Please contact mcc@lsu.edu.ph.', source: 'fallback', sources: [], is_escalated: false },
  ] }));
  try {
    subject.state.sessionId.value = 'faq-only-chat';
    await subject.state.fetchHistory();
    const [faq, unknown] = subject.state.messages.value;
    assert.equal(subject.state.sourceLabel(faq.source).text, 'FAQ Match');
    assert.equal(subject.state.sourceLabel(unknown.source).text, 'Contact MCC');
    assert.equal(unknown.escalated, false);
    assert.equal(faq.sources.length, 0);
  } finally { subject.dispose(); }
});

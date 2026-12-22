import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const nr = createRequire(import.meta.resolve('nuxt'));
const vr = createRequire(nr.resolve('vue'));
const Vue = vr('vue');
const { parse, compileScript, compileTemplate } = vr('@vue/compiler-sfc');
const filename = new URL('../app/components/UniversityFeedbackWidget.vue', import.meta.url);
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'));
const compiled = compileScript(descriptor, { id: 'ainimo-feedback-test' }).content
  .replace(/^import .* from ['"]vue['"];?\r?$/gm, '').replace('export default', 'return');

function feedback(fetch, { storage = new Map(), apiUrl = 'https://example.com/prefix/', storageFailure = false } = {}) {
  const scope = Vue.effectScope();
  const mounted = [], cleanup = [], calls = [], events = [];
  const props = Vue.reactive({ draft: { experience: '', message: '' } });
  const component = new Function('Vue', 'useRuntimeConfig', '$fetch', 'localStorage', 'setInterval', 'clearInterval',
    `const { ref, computed, onMounted, onUnmounted } = Vue;\n${compiled}`)(
    { ...Vue, onMounted: fn => mounted.push(fn), onUnmounted: fn => cleanup.push(fn) },
    () => ({ public: { apiUrl } }),
    async (url, options) => { calls.push({ url, options }); return fetch(url, options); },
    {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => { if (storageFailure) throw new Error('Storage unavailable'); storage.set(key, value); },
    }, () => 1, () => {},
  );
  const state = scope.run(() => component.setup(props, { expose() {}, emit(name, value) {
    events.push({ name, value });
    if (name === 'update:draft') props.draft = value;
  } }));
  mounted.forEach(fn => fn());
  return { state, props, calls, events, storage, dispose() { cleanup.forEach(fn => fn()); scope.stop(); } };
}

for (const rating of ['ThumbsUp', 'ThumbsDown']) {
  test(`${rating} submits a rating without name, email, comments or an AI request`, async () => {
    const subject = feedback(async () => ({ status: 'created' }));
    try {
      const s = subject.state;
      s.selectExperience(rating);
      assert.equal(s.canSubmit.value, true);
      await s.submitFeedback();
      assert.equal(subject.calls.length, 1);
      assert.equal(subject.calls[0].url, 'https://example.com/prefix/api/cits/feedback/create/');
      assert.equal(subject.calls[0].options.retry, 0);
      assert.deepEqual(subject.calls[0].options.body, { feedback_experience: rating, feedback_message: '' });
      assert.equal(s.submitted.value, true);
      assert.deepEqual(subject.props.draft, { experience: '', message: '' });
      assert.equal(subject.storage.size, 1);
    } finally { subject.dispose(); }
  });
}

test('a suggestion needs text and is saved using the existing feedback API', async () => {
  const subject = feedback(async () => ({ status: 'created' }));
  try {
    const s = subject.state;
    s.selectExperience('Suggestion');
    await s.submitFeedback();
    assert.equal(subject.calls.length, 0);
    assert.equal(s.submitted.value, false);
    s.feedbackMessage.value = '  Improve website search.  ';
    await s.submitFeedback();
    assert.deepEqual(subject.calls[0].options.body, {
      feedback_experience: 'Suggestion', feedback_message: 'Improve website search.',
    });
  } finally { subject.dispose(); }
});

test('rapid submissions and a repeated submit after success create only one request', async () => {
  let finish;
  const subject = feedback(() => new Promise(resolve => { finish = resolve; }));
  try {
    const s = subject.state;
    s.selectExperience('ThumbsUp');
    const first = s.submitFeedback();
    await s.submitFeedback();
    assert.equal(subject.calls.length, 1);
    assert.equal(s.isSubmitting.value, true);
    finish({ status: 'created' });
    await first;
    await s.submitFeedback();
    assert.equal(subject.calls.length, 1);
    assert.equal(s.isSubmitting.value, false);
  } finally { subject.dispose(); }
});

test('an API error preserves the rating and draft so the visitor can retry', async () => {
  let fail = true;
  const subject = feedback(async () => {
    if (fail) throw { data: { errors: { feedback_message: ['Try a shorter suggestion.'] } } };
    return { status: 'created' };
  });
  try {
    const s = subject.state;
    s.selectExperience('Suggestion');
    s.feedbackMessage.value = 'Keep this draft';
    await s.submitFeedback();
    assert.equal(s.errorMessage.value, 'Try a shorter suggestion.');
    assert.equal(s.feedbackMessage.value, 'Keep this draft');
    assert.equal(s.selectedExperience.value, 'Suggestion');
    assert.equal(s.submitted.value, false);
    fail = false;
    await s.submitFeedback();
    assert.equal(s.submitted.value, true);
  } finally { subject.dispose(); }
});

test('unexpected success-shaped responses never claim feedback was saved', async () => {
  const subject = feedback(async () => ({ status: 'errors' }));
  try {
    subject.state.selectExperience('ThumbsUp');
    await subject.state.submitFeedback();
    assert.equal(subject.state.submitted.value, false);
    assert.match(subject.state.errorMessage.value, /could not be submitted/);
    assert.equal(subject.state.selectedExperience.value, 'ThumbsUp');
  } finally { subject.dispose(); }
});

test('the persisted five-minute cooldown expires reactively', async () => {
  const storage = new Map([['ainimo_feedback_last_submission:https://example.com/prefix', String(Date.now() - 1000)]]);
  const subject = feedback(async () => ({ status: 'created' }), { storage });
  try {
    const s = subject.state;
    s.selectExperience('ThumbsUp');
    assert.ok(s.remainingSeconds.value > 0);
    await s.submitFeedback();
    assert.equal(subject.calls.length, 0);
    s.clockNow.value = Date.now() + 300000;
    assert.equal(s.remainingSeconds.value, 0);
    s.lastSubmissionTime.value = Date.now() - 300001;
    await s.submitFeedback();
    assert.equal(subject.calls.length, 1);
  } finally { subject.dispose(); }
});

test('local and hosted API feedback cooldowns remain separate', async () => {
  const storage = new Map([['ainimo_feedback_last_submission:http://localhost:8000', String(Date.now())]]);
  const subject = feedback(async () => ({ status: 'created' }), { storage });
  try {
    assert.equal(subject.state.remainingSeconds.value, 0);
    subject.state.selectExperience('ThumbsUp');
    await subject.state.submitFeedback();
    assert.equal(subject.calls.length, 1);
    assert.equal(storage.size, 2);
  } finally { subject.dispose(); }
});

test('a storage failure does not turn a saved response into an error', async () => {
  const subject = feedback(async () => ({ status: 'created' }), { storageFailure: true });
  try {
    subject.state.selectExperience('ThumbsUp');
    await subject.state.submitFeedback();
    assert.equal(subject.state.submitted.value, true);
    assert.equal(subject.state.errorMessage.value, '');
  } finally { subject.dispose(); }
});

test('feedback template compiles inside the chat without a standalone overlay', () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(compileTemplate({ source: descriptor.template.content, filename: filename.pathname, id: 'ainimo-feedback-test' }).errors, []);
});

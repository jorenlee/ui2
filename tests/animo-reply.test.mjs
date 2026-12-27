import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeAnimoReply } from '../app/utils/animoReply.js';

const answer = 'Please visit https://lsu.edu.ph/directory.\nAsk about Jose and Maria.';
const envelope = JSON.stringify({ action: 'answer', reply: answer, source_ids: [] }, null, 2);

test('JSON envelopes, code fences, double encoding and literal escapes display only the reply', () => {
  for (const value of [envelope, '```json\n' + envelope + '\n```', JSON.stringify(envelope),
    envelope.replace(/\n/g, '\\n').replace(/"/g, '\\"'),
    JSON.stringify({ answer, source_ids: [], needs_staff: false }),
    JSON.stringify({ reply: envelope })]) {
    assert.equal(normalizeAnimoReply(value), answer);
  }
});

test('ordinary punctuation, multilingual names, links and email addresses remain readable', () => {
  const text = 'Contact Ana Pe\u00f1a at registrar@lsu.edu.ph.\nVisit https://lsu.edu.ph/registrar?q=grades&year=2027.';
  assert.equal(normalizeAnimoReply(text), text);
  assert.equal(normalizeAnimoReply('First line\\nSecond line'), 'First line\nSecond line');
});

test('broken or non-answer agent metadata never appears as conversation text', () => {
  for (const value of ['{"action":"answer","reply":', '{"action":"search_cms","query":"Nursing"}',
    '{"reply":{"action":"answer"}}']) {
    assert.equal(normalizeAnimoReply(value), 'The reply could not be displayed. Please try again.');
  }
});

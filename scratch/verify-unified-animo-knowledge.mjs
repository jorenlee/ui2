import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const browserRequire = createRequire(new URL('../../../animorun.lsu.edu.ph/animorun/package.json', import.meta.url));
const { chromium, expect } = browserRequire('@playwright/test');
const nr = createRequire(import.meta.resolve('nuxt'));
const vr = createRequire(nr.resolve('vue'));
const { parse, compileScript, compileStyle } = vr('@vue/compiler-sfc');
const { descriptor } = parse(readFileSync(new URL('../app/components/LSUAnimoAIAdmin.vue', import.meta.url), 'utf8'));
const source = compileScript(descriptor, { id: 'knowledge-preview', inlineTemplate: true }).content
  .replace(/import\s*\{([^}]+)\}\s*from\s*['"]vue['"];?/g,
    (_, bindings) => `const { ${bindings.replace(/\bas\b/g, ':')} } = Vue;`).replace('export default', 'return');
const css = descriptor.styles.map(style => compileStyle({ source: style.content,
  id: 'data-v-knowledge-preview', scoped: style.scoped }).code).join('\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<html><head></head><body style="font-family:Arial,sans-serif;margin:0;padding:24px;background:#f8faf9"><div id="app"></div></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ path: vr.resolve('vue/dist/vue.global.js') });
  await page.evaluate(({ source }) => {
    const entries = [
      { question: 'Admissions and enrollment', category: 'Admissions', answer: 'Official enrollment instructions: https://lsu.edu.ph/enrollment', keywords: 'admissions, enrollment' },
      { question: 'Greetings and everyday conversation', category: 'Animo Chat Response', answer: 'Respond warmly and naturally using the visitor\'s language and recent conversation.', keywords: 'hello, hi, good morning' },
      { question: 'Higher education degree programs', category: 'Academics', answer: 'Bachelor of Science in Nursing, Bachelor of Science in Medical Laboratory Science, and the other verified program offerings.', keywords: 'courses, programs, degrees' },
      { question: 'What is NPCC?', category: 'IT Services', answer: 'The Network, Programs and Computerization Center manages LSU ICT infrastructure. https://lsu.edu.ph/npcc', keywords: 'npcc, technical support' },
      { question: 'Tuition and payments', category: 'Tuition & Fees', answer: 'Refer official fee assessments to fas@lsu.edu.ph. Payments use Dragonpay through myLSU.', keywords: 'tuition, fees, payments' },
      { question: 'Respectful professional communication', category: 'Communication', answer: 'Consider context and maintain courtesy. Continue assisting with legitimate university questions.', keywords: 'professional conduct', response_mode: 'communication_policy' },
    ].map((entry, index) => ({ id: index + 1, response_mode: 'conversational', priority: 5, is_active: true, ...entry }));
    const fetch = async url => {
      if (url.endsWith('/faqs/admin/')) return structuredClone(entries);
      if (url.endsWith('/stats/')) return { total_sessions: 151, automated_sessions: 110, escalated_sessions: 41,
        total_messages: 770, active_knowledge_entries: entries.length, resolved_sessions: 26 };
      if (url.endsWith('/sessions/')) return [];
      throw new Error('Unexpected preview request');
    };
    const component = new Function('Vue', 'useRuntimeConfig', '$fetch', source)(window.Vue,
      () => ({ public: { apiUrl: 'https://preview.invalid' } }), fetch);
    component.__scopeId = 'data-v-knowledge-preview';
    window.Vue.createApp(component, { darkMode: false }).mount('#app');
  }, { source });
  await page.getByRole('button', { name: /Knowledge Base/ }).click();
  await expect(page.getByRole('columnheader', { name: 'Reference information' })).toBeVisible();
  await expect(page.locator('.ai-table tbody tr')).toHaveCount(6);
  await expect(page.getByRole('button', { name: /FAQ Manager|Animo Chat Response/ })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Search knowledge base' }).fill('Nursing');
  await expect(page.locator('.ai-table tbody tr')).toHaveCount(1);
  await expect(page.locator('.ai-table tbody')).toContainText('Higher education degree programs');
  await page.getByRole('textbox', { name: 'Search knowledge base' }).fill('');
  await page.getByRole('combobox', { name: 'Filter knowledge category' }).selectOption('Admissions');
  await expect(page.locator('.ai-table tbody tr')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Filter knowledge category' }).selectOption('');
  const searchBounds = await page.getByRole('textbox', { name: 'Search knowledge base' }).boundingBox();
  const categoryBounds = await page.getByRole('combobox', { name: 'Filter knowledge category' }).boundingBox();
  assert.ok(Math.abs(searchBounds.y - categoryBounds.y) < 3);
  await page.screenshot({ path: fileURLToPath(new URL('./animo-unified-knowledge-desktop.png', import.meta.url)), fullPage: true });
  await page.getByRole('button', { name: 'Add knowledge', exact: true }).click();
  await expect(page.locator('.modal-box')).toBeVisible();
  await expect(page.locator('.modal-box option[value="faq"]')).toHaveCount(0);
  await expect(page.locator('.modal-box select').first()).toHaveValue('conversational');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.modal-overlay')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: fileURLToPath(new URL('./animo-unified-knowledge-mobile.png', import.meta.url)), fullPage: true });
  assert.deepEqual(errors, []);
  console.log('Merged knowledge base renders, filters and edits correctly on desktop and mobile.');
} finally { await browser.close(); }

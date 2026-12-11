import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const browserRequire = createRequire(new URL('../../../animorun.lsu.edu.ph/animorun/package.json', import.meta.url));
const { chromium, expect } = browserRequire('@playwright/test');
const nuxtRequire = createRequire(import.meta.resolve('nuxt'));
const vueRequire = createRequire(nuxtRequire.resolve('vue'));
const { parse, compileScript, compileStyle } = vueRequire('@vue/compiler-sfc');
const filename = new URL('../app/components/LSUAnimoAIAdmin.vue', import.meta.url);
const { descriptor } = parse(readFileSync(filename, 'utf8'));
const compiled = compileScript(descriptor, { id: 'conversation-preview', inlineTemplate: true }).content;
const source = compiled.replace(/import\s*\{([^}]+)\}\s*from\s*['"]vue['"];?/g,
  (_, bindings) => `const { ${bindings.replace(/\bas\b/g, ':')} } = Vue;`).replace('export default', 'return');
const css = descriptor.styles.map(style => compileStyle({
  source: style.content, id: 'data-v-conversation-preview', scoped: style.scoped,
}).code).join('\n');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<html><head></head><body style="font-family:Arial,sans-serif;margin:0;padding:24px;background:#f8faf9;min-height:1400px"><div id="app"></div></body></html>');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ path: vueRequire.resolve('vue/dist/vue.global.js') });
  await page.evaluate(({ source }) => {
    const messages = Array.from({ length: 40 }, (_, index) => ({
      id: index + 1, sender: index % 2 ? 'bot' : 'user',
      message: index % 2 ? 'The regular office hours are 9 AM to 4 PM. Please check the University Calendar for holiday announcements.' : `Office hours question ${index / 2 + 1}: is the Registrar open today?`,
      source: index % 2 ? 'faq_exact' : '', created_at_formatted: 'Dec. 11, 2026, 08:09 PM',
    }));
    const session = {
      id: 1, session_id: 'preview-only', visitor_name: 'Sample Visitor', visitor_email: 'visitor@example.com',
      workflow_status: 'open', messages, message_count: 40, last_activity_formatted: 'Dec. 11, 2026, 08:09 PM',
    };
    window.appendPreviewMessage = () => messages.push({ id: messages.at(-1).id + 1, sender: 'human', message: `New live response ${messages.length + 1}`, created_at_formatted: 'Dec. 11, 2026, 08:10 PM' });
    const fetch = async (url, options = {}) => {
      if (url.endsWith('/stats/')) return { total_sessions: 1, automated_sessions: 1, escalated_sessions: 0, total_messages: messages.length, active_faqs: 30, resolved_sessions: 0 };
      if (url.endsWith('/faqs/admin/')) return [];
      if (url.endsWith('/sessions/')) return [structuredClone(session)];
      if (url.endsWith('/suggested-reply/')) return { reply: 'Please check the University Calendar for holiday hours.', for_user_message_id: options.body?.reply_to_id || 39 };
      return structuredClone(session);
    };
    const component = new Function('Vue', 'useRuntimeConfig', '$fetch', source)(window.Vue, () => ({ public: { apiUrl: 'https://preview.invalid' } }), fetch);
    component.__scopeId = 'data-v-conversation-preview';
    window.previewDark = window.Vue.ref(false);
    window.Vue.createApp({ setup: () => () => window.Vue.h(component, { darkMode: window.previewDark.value }) }).mount('#app');
  }, { source });

  const view = page.getByTitle('View', { exact: true });
  await view.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const atBottom = () => page.locator('.detail-messages').evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 3);
  await expect.poll(atBottom).toBe(true);
  await expect.poll(() => dialog.evaluate(el => getComputedStyle(el).transform)).toBe('none');
  const box = await dialog.boundingBox();
  await page.screenshot({ path: fileURLToPath(new URL('./animo-conversation-desktop.png', import.meta.url)) });
  assert.ok(Math.abs(box.x + box.width / 2 - 720) < 2);
  assert.ok(Math.abs(box.y + box.height / 2 - 500) < 2);
  assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
  await expect(page.locator('.detail-reply-input')).toBeInViewport();

  // Resize the real component, drag by its header, then restore its custom bounds.
  let bounds = await dialog.boundingBox();
  const resizeGrip = page.getByRole('button', { name: 'Resize conversation', exact: true });
  let grip = await resizeGrip.boundingBox();
  await page.mouse.move(grip.x + 12, grip.y + 12);
  await page.mouse.down();
  await page.mouse.move(grip.x - 208, grip.y - 168, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await dialog.boundingBox()).width).toBeLessThan(bounds.width - 150);
  let resized = await dialog.boundingBox();
  assert.ok(resized.height < bounds.height - 120);
  const header = await page.locator('.detail-eyebrow').boundingBox();
  await page.mouse.move(header.x + 30, header.y + 5);
  await page.mouse.down();
  await page.mouse.move(header.x + 130, header.y + 85, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await dialog.boundingBox()).x)).toBe(Math.round(resized.x + 100));
  await resizeGrip.focus();
  resized = await dialog.boundingBox();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => Math.round((await dialog.boundingBox()).width)).toBe(Math.round(resized.width + 20));
  const custom = await dialog.boundingBox();
  await page.screenshot({ path: fileURLToPath(new URL('./animo-conversation-resized.png', import.meta.url)) });
  await page.getByRole('button', { name: 'Expand conversation', exact: true }).click();
  await expect.poll(async () => Math.round((await dialog.boundingBox()).width)).toBe(1424);
  await expect(page.getByRole('button', { name: 'Move conversation', exact: true })).toBeDisabled();
  await expect(resizeGrip).not.toBeAttached();
  await page.screenshot({ path: fileURLToPath(new URL('./animo-conversation-expanded.png', import.meta.url)) });
  await page.getByRole('button', { name: 'Restore conversation size', exact: true }).click();
  await expect.poll(async () => Math.round((await dialog.boundingBox()).width)).toBe(Math.round(custom.width));
  bounds = await dialog.boundingBox();
  assert.ok(Math.abs(bounds.x - custom.x) < 2 && Math.abs(bounds.y - custom.y) < 2);
  await page.setViewportSize({ width: 800, height: 650 });
  await expect.poll(async () => (await dialog.boundingBox()).width).toBeLessThanOrEqual(784);
  bounds = await dialog.boundingBox();
  assert.ok(bounds.x >= 8 && bounds.y >= 8 && bounds.x + bounds.width <= 792 && bounds.y + bounds.height <= 642);
  await page.setViewportSize({ width: 1440, height: 1000 });
  grip = await resizeGrip.boundingBox();
  await page.mouse.move(grip.x + 12, grip.y + 12);
  await page.mouse.down();
  await page.mouse.move(20, 20, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await dialog.boundingBox()).width)).toBe(320);
  await expect(page.locator('.detail-reply-input')).toBeInViewport();
  const compact = await dialog.boundingBox();
  const compactComposer = await page.locator('.detail-composer').boundingBox();
  assert.ok(compactComposer.y + compactComposer.height <= compact.y + compact.height + 1);
  await page.screenshot({ path: fileURLToPath(new URL('./animo-conversation-compact.png', import.meta.url)) });
  await page.getByRole('button', { name: 'Expand conversation', exact: true }).click();

  await page.locator('.detail-messages').evaluate(el => el.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(150);
  await page.evaluate(() => window.appendPreviewMessage());
  await expect(page.getByText('New live response 41', { exact: true })).toBeAttached({ timeout: 7000 });
  assert.ok(await page.locator('.detail-messages').evaluate(el => el.scrollTop < 80));
  await page.getByRole('button', { name: 'Latest', exact: true }).click();
  await expect.poll(atBottom).toBe(true);
  await page.evaluate(() => window.appendPreviewMessage());
  await expect(page.getByText('New live response 42', { exact: true })).toBeAttached({ timeout: 7000 });
  await expect.poll(atBottom).toBe(true);
  await page.screenshot({ path: fileURLToPath(new URL('./animo-conversation-live.png', import.meta.url)) });
  await page.getByRole('button', { name: 'Restore conversation size', exact: true }).click();

  await page.locator('.detail-reply-input').fill('A sample draft');
  await page.getByRole('button', { name: 'Send reply', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Resize conversation', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Move conversation', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Resize conversation', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  assert.equal(await page.evaluate(() => document.body.style.overflow), '');
  await expect(view).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await view.click();
  await expect(dialog).toBeVisible();
  await expect.poll(atBottom).toBe(true);
  const mobileBox = await dialog.boundingBox();
  assert.ok(mobileBox.x >= 0 && mobileBox.y >= 0 && mobileBox.width <= 390 && mobileBox.height <= 844);
  await expect(page.locator('.detail-reply-input')).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Close conversation', exact: true })).toBeInViewport();
  await page.screenshot({ path: fileURLToPath(new URL('./animo-conversation-mobile.png', import.meta.url)) });
  await page.evaluate(() => { window.previewDark.value = true; });
  await expect(page.locator('.conversation-overlay.dark-mode')).toBeVisible();
  assert.equal(await dialog.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(30, 41, 59)');
  await page.screenshot({ path: fileURLToPath(new URL('./animo-conversation-dark.png', import.meta.url)) });
  assert.deepEqual(errors, []);
  console.log('PASS: desktop/mobile dialog, bounded dragging/resizing, keyboard resize, expand/restore, viewport changes, smooth latest scrolling, older reading, focus trap, Escape, and dark mode.');
} finally {
  await browser.close();
}

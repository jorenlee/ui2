import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../../../animorun.lsu.edu.ph/animorun/package.json', import.meta.url));
const { chromium, expect } = require('@playwright/test');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const postId = '5be17bfc-bfd0-4d87-96cb-d2114f44c5aa';
  const post = { id: postId, display_name: 'Gallery Test', caption: 'RCA Assembly', hashtags: ['rca2026'], created_at: '2026-12-03T06:34:00Z', moderation_status: 'approved', is_public: true,
    media: [{ url: `/api/rca/media/?post_id=${postId}&media_index=0`, type: 'image', comment_count: 0, reactions: {}, viewer_reactions: [] }] };
  const comment = { id: 'ec64b635-fca6-433d-8eda-ac21a9c86d71', display_name: 'Test Commenter', body: 'This is the comment selected for deletion.', created_at: '2026-12-03T07:56:00Z', can_delete: true, can_hide: true, is_hidden: true };
  const requests = [], errors = [];
  let failDelete = true, hasComment = true, releaseDelete;
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('auth_token', 'comment-test-token');
    localStorage.setItem('auth_user', JSON.stringify({ name: 'Gallery Admin', email: 'admin@example.test' }));
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/api/rca/posts/')) await route.fulfill({ json: { posts: [post], hashtags: [], count: 1, total_posts: 1, has_more: false } });
    else if (url.pathname.endsWith('/api/rca/moderation/')) await route.fulfill({ json: { posts: [post], count: 1, has_more: false } });
    else if (url.pathname.endsWith('/api/rca/comments/')) {
      if (route.request().method() === 'POST') {
        requests.push(route.request().postDataJSON());
        if (failDelete) await route.fulfill({ status: 503, json: { error: 'Please retry deleting this comment.' } });
        else await new Promise(resolve => {
          releaseDelete = async () => {
            hasComment = false;
            await route.fulfill({ json: { deleted: comment.id, count: 0, public_count: 0 } });
            resolve();
          };
        });
      } else await route.fulfill({ json: { comments: hasComment ? [comment] : [], count: hasComment ? 1 : 0, public_count: 0, has_more: false } });
    } else if (url.pathname.endsWith('/api/rca/media/')) await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="500"><rect width="960" height="500" fill="#16563c"/><text x="480" y="260" fill="#f1d89f" font-size="50" text-anchor="middle" font-family="sans-serif">RCA Assembly</text></svg>' });
    else if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) await route.continue();
    else await route.fulfill({ body: '', contentType: route.request().resourceType() === 'stylesheet' ? 'text/css' : 'text/plain' });
  });
  await page.goto('http://[::1]:3000/rca');
  const card = page.locator('[data-gallery-post]').first();
  await expect(card).toBeVisible({ timeout: 30000 });
  await card.getByRole('button', { name: /Open image 1 of 1/ }).click();
  const viewer = page.locator('dialog[open]');
  const openDelete = () => page.getByRole('button', { name: 'Delete comment by Test Commenter', exact: true }).click();
  const confirmation = page.getByRole('alertdialog', { name: 'Delete this comment?', exact: true });
  await openDelete();
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText(comment.body);
  await expect(confirmation.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  expect(requests).toHaveLength(0);
  await page.keyboard.press('Tab');
  await expect(confirmation.getByRole('button', { name: 'Delete comment', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirmation.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(viewer).toBeVisible();
  expect(requests).toHaveLength(0);
  await openDelete();
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(requests).toHaveLength(0);
  await openDelete();
  await page.screenshot({ path: fileURLToPath(new URL('./rca-comment-delete-confirm.png', import.meta.url)) });
  await confirmation.getByRole('button', { name: 'Delete comment', exact: true }).click();
  await expect(confirmation.getByRole('alert')).toHaveText('Please retry deleting this comment.');
  await expect(page.getByRole('status').filter({ hasText: 'Please retry deleting this comment.' })).toBeVisible();
  expect(requests).toHaveLength(1);
  failDelete = false;
  await confirmation.getByRole('button', { name: 'Delete comment', exact: true }).click();
  await expect(confirmation.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeVisible();
  await expect.poll(() => Boolean(releaseDelete)).toBe(true);
  await releaseDelete();
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Comment deleted.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete comment by Test Commenter', exact: true })).toHaveCount(0);
  await expect(viewer).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests.every(request => request.action === 'delete' && request.comment_id === comment.id)).toBe(true);
  await page.screenshot({ path: fileURLToPath(new URL('./rca-comment-delete-toast.png', import.meta.url)) });
  await page.getByRole('button', { name: 'Dismiss notification', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Comment deleted.' })).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log('PASS: v-if confirmation inside native viewer, Cancel/Escape, focus trap, failure/retry, pending delete guard, and success/error toasts.');
} finally { await browser.close(); }

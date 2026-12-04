import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../../../animorun.lsu.edu.ph/animorun/package.json', import.meta.url));
const { chromium, expect } = require('@playwright/test');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  await page.bringToFront();
  const video = await page.evaluate(async () => {
    const mime = ['video/mp4', 'video/webm;codecs=vp8'].find(type => MediaRecorder.isTypeSupported(type));
    if (!mime) throw new Error('No browser video encoder available');
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    let frame = 0;
    const paint = () => { ctx.fillStyle = '#16563c'; ctx.fillRect(0, 0, 320, 180); ctx.fillStyle = '#f1d89f'; ctx.font = '22px sans-serif'; ctx.fillText('RCA video preview', 55, 90); ctx.fillRect((frame++ * 4) % 280, 130, 35, 20); };
    paint();
    const stream = canvas.captureStream(0), track = stream.getVideoTracks()[0];
    const recorder = new MediaRecorder(stream, { mimeType: mime }), chunks = [];
    const interval = setInterval(() => { paint(); track.requestFrame(); }, 60);
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    const done = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start(200); track.requestFrame(); await new Promise(resolve => setTimeout(resolve, 2000)); recorder.stop(); await done;
    clearInterval(interval); stream.getTracks().forEach(track => track.stop());
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    if (!bytes.length) throw new Error('The browser encoder produced an empty fixture');
    return { mime, base64: btoa(String.fromCharCode(...bytes)) };
  });
  const bytes = Buffer.from(video.base64, 'base64'), code = '5be17bfc-bfd0-4d87-96cb-d2114f44c5aa';
  const post = { id: code, display_name: 'Video Preview Test', caption: 'RCA Assembly', hashtags: ['rca2026'], created_at: '2026-12-03T06:34:00Z', moderation_status: 'approved', is_public: true,
    media: [{ url: `/api/rca/media/?post_id=${code}&media_index=0`, type: 'image', reactions: {}, viewer_reactions: [], comment_count: 0 },
      { url: `/api/rca/media/?post_id=${code}&media_index=1`, type: 'video', mime_type: 'video/mp4', reactions: {}, viewer_reactions: [], comment_count: 0 }] };
  const requests = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') console.log('Browser:', message.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('auth_token', 'video-test-token');
    localStorage.setItem('auth_user', JSON.stringify({ name: 'Gallery Admin', email: 'admin@example.test' }));
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/api/rca/posts/')) await route.fulfill({ json: { posts: [post], hashtags: [], count: 1, total_posts: 1, has_more: false } });
    else if (url.pathname.endsWith('/api/rca/moderation/')) await route.fulfill({ json: { posts: [post], count: 1, has_more: false } });
    else if (url.pathname.endsWith('/api/rca/comments/')) await route.fulfill({ json: { comments: [], count: 0, public_count: 0, has_more: false } });
    else if (url.pathname.endsWith('/api/rca/media/')) {
      if (url.searchParams.get('media_index') === '1') {
        requests.push({ authorization: route.request().headers().authorization, range: route.request().headers().range });
        if (route.request().headers().authorization !== 'Bearer video-test-token') { await route.fulfill({ status: 401, json: { detail: 'Authentication required' } }); return; }
        await new Promise(resolve => setTimeout(resolve, 650));
        await route.fulfill({ contentType: bytes.toString('ascii', 4, 8) === 'ftyp' ? 'application/octet-stream' : video.mime, body: bytes });
      } else await route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTn0AAAAASUVORK5CYII=', 'base64') });
    } else if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') await route.continue();
    else await route.fulfill({ body: '', contentType: route.request().resourceType() === 'stylesheet' ? 'text/css' : 'text/plain' });
  });
  await page.goto('http://127.0.0.1:3195/rca');
  const card = page.locator('[data-gallery-post]').first();
  await expect(card).toBeVisible({ timeout: 30000 });
  await card.getByRole('button', { name: /Show media 2 of 2/ }).click();
  await card.getByRole('button', { name: /Open video 2 of 2/ }).click();
  await expect(page.getByRole('status', { name: '' }).filter({ hasText: 'Loading video preview' })).toBeVisible();
  const player = page.locator('dialog video');
  try {
    await expect.poll(() => player.evaluate(element => element.readyState), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
  } catch (error) {
    console.log('Fixture:', video.mime, bytes.length, bytes.toString('ascii', 4, 8));
    console.log('Requests:', requests, 'Errors:', errors);
    console.log('Player:', await player.evaluate(element => ({ src: element.currentSrc, error: element.error?.message, code: element.error?.code, readyState: element.readyState })));
    console.log('Page:', (await page.locator('dialog').innerText()).slice(0, 700));
    throw error;
  }
  expect(await player.evaluate(element => element.videoWidth)).toBe(320);
  expect(await player.evaluate(element => element.duration)).toBeGreaterThan(1);
  await player.evaluate(element => { element.muted = true; return element.play(); });
  await expect.poll(() => player.evaluate(element => element.currentTime)).toBeGreaterThan(0.25);
  await expect(page.getByText('Loading video preview...', { exact: true })).toHaveCount(0);
  expect(requests).toEqual([{ authorization: 'Bearer video-test-token', range: undefined }]);
  await page.screenshot({ path: fileURLToPath(new URL('./rca-video-preview.png', import.meta.url)) });
  await player.evaluate(element => { window.lastRcaVideo = element; });
  await page.getByRole('button', { name: 'Previous media', exact: true }).click();
  expect(await page.evaluate(() => window.lastRcaVideo.paused)).toBe(true);
  expect(errors).toEqual([]);
  console.log('PASS: authenticated file loading, actual video decoding/playback, loading state, and navigation pause.', video.mime, bytes.length, 'bytes');
} finally { await browser.close(); }

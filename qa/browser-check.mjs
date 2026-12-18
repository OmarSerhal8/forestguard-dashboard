import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const entry = process.env.FG_PLAYWRIGHT_ENTRY;
const { chromium } = entry
  ? await import(pathToFileURL(resolve(entry)).href)
  : await import('playwright');
const base = process.env.FORESTGUARD_QA_URL || 'http://127.0.0.1:4208';
const evidence = resolve(process.env.FG_QA_OUTPUT || 'qa-output');
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ channel: process.env.FG_BROWSER_CHANNEL || 'chrome', headless: true });
const passed = [];
const errors = [];
const outbound = [];
const fixture = fileURLToPath(new URL('../examples/SYNTHETIC-iot-g4-up.json', import.meta.url));

async function check(name, test) {
  await test();
  passed.push(name);
  console.log('PASS ' + name);
}
function watch(page) {
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('request', request => {
    if (!request.url().startsWith(base + '/') && !request.url().startsWith('blob:')) outbound.push(request.url());
  });
}
function terrain(page) { return page.getByRole('region', { name: 'Interactive forest terrain' }); }
function tool(page, name) { return page.getByRole('button', { name, exact: true }); }
function text(page, value) { return page.getByText(value, { exact: true }).first(); }
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function zoom(page) { await settle(page); return parseInt(await page.locator('.map-zoom').innerText(), 10); }
async function transform(page) { await settle(page); return page.locator('.map-layer').evaluate(el => el.style.transform); }
async function fit(page) {
  const view = await terrain(page).boundingBox();
  const scene = await page.locator('.map-layer').boundingBox();
  assert.ok(scene.x <= view.x + 1 && scene.y <= view.y + 1);
  assert.ok(scene.x + scene.width >= view.x + view.width - 1);
  assert.ok(scene.y + scene.height >= view.y + view.height - 1);
  assert.ok(Math.abs(scene.width / scene.height - 1480 / 790) < 0.01);
}
const show = locator => locator.waitFor({ state: 'visible', timeout: 4500 });
const desktop = await browser.newPage({ viewport: { width: 1440, height: 1340 }, acceptDownloads: true });
watch(desktop);
try {
  await check('Desktop overview, bundled image and local fonts', async () => {
    await desktop.goto(base + '/');
    await show(desktop.getByRole('heading', { name: 'Forest overview' }));
    assert.equal(await desktop.getByText(/Demo snapshot/i).count(), 0);
    await settle(desktop);
    assert.equal(await desktop.locator('.marker').count(), 4);
    assert.equal(await zoom(desktop), 100);
    assert.equal(await desktop.locator('.relief').evaluate(el => el.complete && el.naturalWidth === 1480), true);
    await desktop.evaluate(() => document.fonts.ready);
    assert.ok(await desktop.evaluate(() => document.fonts.check('700 16px "Plus Jakarta Sans Variable"')));
    await fit(desktop);
    await desktop.screenshot({ path: resolve(evidence, 'ForestGuard_Overview.png'), fullPage: true });
  });
  await check('Map full view, zoom limits and reset', async () => {
    const initialHeight = (await terrain(desktop).boundingBox()).height;
    await tool(desktop, 'Expand map').click();
    assert.match(desktop.url(), /#map$/);
    assert.ok((await terrain(desktop).boundingBox()).height > initialHeight);
    const add = tool(desktop, 'Zoom in');
    const remove = tool(desktop, 'Zoom out');
    await add.click();
    assert.equal(await zoom(desktop), 125);
    for (let step = 0; step < 6; step++) await add.click();
    assert.equal(await zoom(desktop), 400);
    assert.ok(await add.isDisabled());
    for (let step = 0; step < 7; step++) await remove.click();
    assert.equal(await zoom(desktop), 100);
    await fit(desktop);
  });
  await check('Mouse drag and map bounds throughout a long drag', async () => {
    await tool(desktop, 'Zoom in').click();
    await tool(desktop, 'Zoom in').click();
    const box = await terrain(desktop).boundingBox();
    const from = { x: box.x + box.width * .34, y: box.y + box.height * .63 };
    const before = await transform(desktop);
    await desktop.mouse.move(from.x, from.y);
    await desktop.mouse.down();
    await desktop.mouse.move(from.x + 130, from.y - 60, { steps: 7 });
    await desktop.mouse.up();
    assert.notEqual(await transform(desktop), before);
    await desktop.mouse.move(from.x, from.y);
    await desktop.mouse.down();
    await desktop.mouse.move(box.x + box.width + 150, box.y - 30, { steps: 7 });
    await desktop.mouse.up();
    await fit(desktop);
  });
  await check('Keyboard pan, zoom, reset and pointer-anchored double-click', async () => {
    await terrain(desktop).focus();
    await desktop.keyboard.press('Home');
    assert.equal(await zoom(desktop), 100);
    await desktop.keyboard.press('+');
    assert.equal(await zoom(desktop), 125);
    const before = await transform(desktop);
    await desktop.keyboard.press('ArrowRight');
    assert.notEqual(await transform(desktop), before);
    await desktop.keyboard.press('-');
    assert.equal(await zoom(desktop), 100);
    await terrain(desktop).dblclick({ position: { x: 110, y: 145 } });
    assert.equal(await zoom(desktop), 125);
    await tool(desktop, 'Reset map view').click();
    assert.equal(await zoom(desktop), 100);
    await fit(desktop);
  });
  await check('Ctrl-wheel zoom and ordinary wheel page scrolling', async () => {
    await terrain(desktop).focus();
    const box = await terrain(desktop).boundingBox();
    await desktop.mouse.move(box.x + 65, box.y + 120);
    await desktop.keyboard.down('Control');
    await desktop.mouse.wheel(0, -80);
    await desktop.keyboard.up('Control');
    await desktop.waitForFunction(() => parseInt(document.querySelector('.map-zoom').innerText, 10) > 100);
    const before = await zoom(desktop);
    await desktop.mouse.wheel(0, 140);
    assert.equal(await zoom(desktop), before);
    await tool(desktop, 'Reset map view').click();
  });
  await check('Map marker, selected-zone details, center and region filter', async () => {
    const ehden = tool(desktop, 'Horsh Ehden, Normal conditions');
    await ehden.click();
    await settle(desktop);
    assert.equal(await ehden.getAttribute('aria-pressed'), 'true');
    assert.match(await desktop.locator('.zone-summary').innerText(), /Horsh Ehden/);
    await tool(desktop, 'Center selected zone').click();
    assert.ok(await zoom(desktop) >= 165);
    await fit(desktop);
    const marker = await ehden.boundingBox();
    const box = await terrain(desktop).boundingBox();
    assert.ok(Math.abs(marker.x + marker.width / 2 - (box.x + box.width / 2)) < 24);
    await desktop.getByRole('combobox', { name: 'Filter by zone' }).selectOption('moussa');
    await settle(desktop);
    assert.equal(await desktop.locator('.marker').count(), 1);
    assert.match(await desktop.locator('.zone-stats').innerText(), /1\/2/);
    await tool(desktop, 'View sensors').click();
    await show(desktop.getByRole('heading', { name: 'Field sensor fleet' }));
    assert.equal(await desktop.locator('tbody tr').count(), 2);
    await show(text(desktop, 'Offline'));
    await desktop.getByRole('link', { name: 'Zone map', exact: true }).click();
    await desktop.getByRole('combobox', { name: 'Filter by zone' }).selectOption('all');
    await settle(desktop);
    assert.equal(await desktop.locator('.marker').count(), 4);
    assert.equal(await zoom(desktop), 100);
    await desktop.screenshot({ path: resolve(evidence, 'ForestGuard_Zone_Map.png'), fullPage: true });
  });
  await check('Period filter, detection detail, status persistence and CSV content', async () => {
    await desktop.getByRole('link', { name: 'Overview', exact: true }).click();
    await desktop.getByRole('combobox', { name: 'Filter by zone' }).selectOption('tannourine');
    await desktop.getByRole('combobox', { name: 'Detection time range' }).selectOption('1');
    await show(text(desktop, '24-hour counts · 1 day'));
    assert.equal(await desktop.locator('.chart-bin').count(), 1);
    await tool(desktop, 'View alert log').click();
    await show(text(desktop, '1 detection in view'));
    await tool(desktop, 'View FG-A106').click();
    await show(desktop.getByRole('dialog'));
    await desktop.keyboard.press('Escape');
    await desktop.getByRole('dialog').waitFor({ state: 'hidden' });
    await tool(desktop, 'View FG-A106').click();
    await desktop.getByRole('combobox', { name: 'Set detection status' }).selectOption('review');
    await tool(desktop, 'Save status').click();
    await show(desktop.getByRole('cell', { name: 'In review', exact: true }));
    await desktop.getByRole('combobox', { name: 'Filter by alert status' }).selectOption('new');
    await show(text(desktop, 'No detections for these filters.'));
    assert.ok(await tool(desktop, 'Export CSV').isDisabled());
    await desktop.reload();
    await show(text(desktop, 'Detection log'));
    await desktop.getByRole('combobox', { name: 'Filter by zone' }).selectOption('tannourine');
    await desktop.getByRole('combobox', { name: 'Filter by alert status' }).selectOption('review');
    await settle(desktop);
    assert.equal(await desktop.locator('tbody tr').count(), 1);
    const pending = desktop.waitForEvent('download');
    await tool(desktop, 'Export CSV').click();
    const downloaded = await pending;
    const csv = await readFile(await downloaded.path(), 'utf8');
    assert.equal(downloaded.suggestedFilename(), 'forestguard-demo-alerts.csv');
    assert.match(csv, /FG-A106/);
    assert.match(csv, /"In review";"Demo"/);
    assert.doesNotMatch(csv, /FG-A108/);
  });
  await check('Uplink JSON import validation, duplicate handling, persistence and unverified origin', async () => {
    await desktop.getByRole('link', { name: 'LoRaWAN network', exact: true }).click();
    await show(text(desktop, 'No uplinks in this dashboard'));
    const input = desktop.locator('input[type=file]');
    await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('invalid') });
    await show(text(desktop, 'Could not read this JSON file.'));
    await input.setInputFiles(fixture);
    await show(text(desktop, 'Local import'));
    await show(text(desktop, 'ESIB gateway unverified'));
    assert.match(await desktop.locator('tbody').innerText(), /868.3 MHz/);
    assert.match(await desktop.locator('tbody').innerText(), /4.5 dB/);
    await input.setInputFiles(fixture);
    await settle(desktop);
    assert.equal(await desktop.locator('tbody tr').count(), 1);
    await desktop.reload();
    await show(text(desktop, 'Local import'));
    await tool(desktop, 'Refresh uplink log').click();
    await show(text(desktop, 'Uplink log refreshed'));
  });
  await check('Invalid saved records do not stop the dashboard', async () => {
    const bad = await browser.newPage();
    watch(bad);
    await bad.addInitScript(() => {
      localStorage.setItem('forestguard-status', '{"FG-A106":"wrong"}');
      localStorage.setItem('forestguard-imports', '[null,{},{"receivers":null}]');
    });
    await bad.goto(base + '/#network');
    await show(text(bad, 'No uplinks in this dashboard'));
    await bad.getByRole('link', { name: 'Overview', exact: true }).click();
    await show(bad.getByRole('heading', { name: 'Forest overview' }));
    await bad.close();
  });
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  watch(phone);
  await check('Phone layout, menu, map gestures and touch pinch', async () => {
    await phone.goto(base + '/');
    await show(phone.getByRole('heading', { name: 'Forest overview' }));
    assert.equal(await phone.getByText(/Demo snapshot/i).count(), 0);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390);
    await fit(phone);
    await phone.screenshot({ path: resolve(evidence, 'ForestGuard_Mobile.png'), fullPage: true, scale: 'css' });
    await tool(phone, 'Open menu').tap();
    await phone.getByRole('link', { name: 'Zone map', exact: true }).tap();
    await show(phone.getByRole('heading', { name: 'Zone map', exact: true }));
    await settle(phone);
    await terrain(phone).scrollIntoViewIfNeeded();
    const box = await terrain(phone).boundingBox();
    const client = await phone.context().newCDPSession(phone);
    const touch = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
    const y = Math.round(box.y + box.height * .58);
    const x = Math.round(box.x + 63);
    await touch('touchStart', [{ x, y, id: 1 }, { x: x + 49, y, id: 2 }]);
    await touch('touchMove', [{ x: x - 30, y, id: 1 }, { x: x + 100, y, id: 2 }]);
    await touch('touchEnd', []);
    await phone.waitForFunction(() => parseInt(document.querySelector('.map-zoom').innerText, 10) > 140);
    const before = await transform(phone);
    await touch('touchStart', [{ x, y, id: 1 }]);
    await touch('touchMove', [{ x: x + 72, y: y + 30, id: 1 }]);
    await touch('touchEnd', []);
    assert.notEqual(await transform(phone), before);
    await tool(phone, 'Reset map view').tap();
    await phone.waitForFunction(() => document.querySelector('.map-zoom').textContent.trim() === '100%', null, { timeout: 4500 });
    assert.equal(await zoom(phone), 100);
    await tool(phone, 'Zoom in').tap();
    assert.equal(await zoom(phone), 125);
    await tool(phone, 'Reset map view').tap();
    assert.equal(await zoom(phone), 100);
    await fit(phone);
    await tool(phone, 'Open menu').tap();
    await phone.getByRole('link', { name: 'Sensors', exact: true }).tap();
    await show(phone.getByRole('heading', { name: 'Field sensor fleet' }));
    assert.equal(await phone.locator('tbody tr').count(), 12);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390);
  });
  await check('Narrow phone and tablet views do not overflow', async () => {
    for (const width of [320, 768, 1024]) {
      await desktop.setViewportSize({ width, height: 920 });
      await desktop.goto(base + '/');
      await show(desktop.getByRole('heading', { name: 'Forest overview' }));
      assert.equal(await desktop.evaluate(() => document.documentElement.scrollWidth), width);
      await fit(desktop);
    }
  });
  await check('No UI errors or outbound requests', async () => {
    assert.deepEqual(errors, []);
    assert.deepEqual(outbound, []);
  });
  await writeFile(resolve(evidence, 'browser-results.json'), JSON.stringify({ passed, errors, outbound }, null, 2));
} finally {
  await browser.close();
}

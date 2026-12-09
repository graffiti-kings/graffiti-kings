// Run against a local fixture so a branch can be verified before publishing.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = process.cwd();
const output = path.join(root, '.audit-results');
fs.mkdirSync(output, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.avif': 'image/avif', '.webp': 'image/webp', '.json': 'application/json', '.xml': 'application/xml', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg' };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // Exercise the actual template at its intended depth without adding public pages.
  if (/^\/(pages|characters|factions)\/template-preview\.html$/.test(url.pathname)) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(fs.readFileSync(path.join(root, '_article-template.html')));
    return;
  }
  let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  const exists = fs.existsSync(file) && fs.statSync(file).isFile();
  res.writeHead(exists ? 200 : 404, { 'Content-Type': exists ? mime[path.extname(file)] || 'application/octet-stream' : 'text/html' });
  res.end(fs.readFileSync(exists ? file : path.join(root, '404.html')));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const paths = [...fs.readFileSync('sitemap.xml', 'utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map(match => new URL(match[1]).pathname);
const failures = [];
const measurements = [];
let browser;
try {
  browser = await chromium.launch({ ...(process.env.GK_BROWSER_EXECUTABLE ? { executablePath: process.env.GK_BROWSER_EXECUTABLE } : {}) });
  const context = await browser.newContext();
  await context.addInitScript(() => {
    window.gkLab = { lcpMs: null, cls: 0 };
    new PerformanceObserver(list => { for (const item of list.getEntries()) window.gkLab.lcpMs = item.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(list => { for (const item of list.getEntries()) if (!item.hadRecentInput) window.gkLab.cls += item.value; }).observe({ type: 'layout-shift', buffered: true });
  });
  const page = await context.newPage();
  page.on('pageerror', error => failures.push(error.message));
  page.on('response', response => {
    if (response.url().startsWith(origin) && response.status() >= 400 && !response.url().includes('/audit-not-found')) failures.push(response.status() + ' ' + response.url());
  });
  for (const width of [320, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    // All pages on the narrowest mobile and a full desktop viewport.
    const sweep = [320, 1440].includes(width) ? paths : ['/', '/about.html', '/characters/', '/factions/', '/pages/waxp.html', '/search.html'];
    for (const pathname of sweep) {
      await page.goto(origin + pathname, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const dimensions = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
      if (dimensions.scroll > width + 1) failures.push(`${pathname} overflows at ${width}px: ${dimensions.scroll}px`);
    }
    await page.goto(origin + '/', { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    if ([390, 1440].includes(width)) {
      await page.screenshot({ path: path.join(output, `home-${width}.png`) });
      measurements.push({ viewport: width, ...await page.evaluate(() => ({ ...window.gkLab, art: document.querySelector('main img').currentSrc.replace(location.origin, '') })) });
    }
    if (width <= 1200) {
      await page.getByRole('button', { name: 'Toggle navigation' }).click();
      assert.equal(await page.getByRole('navigation', { name: 'Main navigation' }).isVisible(), true);
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('navigation', { name: 'Main navigation' }).isVisible(), false);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const search = page.getByRole('searchbox', { name: 'Search the wiki', exact: true });
  await search.fill('PFLY');
  await page.getByText('View all', { exact: false }).waitFor();
  assert.ok((await page.locator('#header-results').innerText()).includes('Sarah'));
  await search.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.className), 'search-result-item');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#header-results').isVisible(), false);
  await search.fill('zzznomatch12345');
  await page.locator('#header-results').getByText('No matching pages. Try a name, topic or different spelling.').waitFor();
  await search.fill('pirate radio');
  await search.press('Enter');
  await page.waitForURL('**/search.html?q=pirate+radio');
  await page.locator('#wiki-search-results li').first().waitFor();
  assert.ok((await page.locator('#wiki-search-results').innerText()).includes('Graffiti Kings'));
  await page.screenshot({ path: path.join(output, 'search-mobile.png') });
  await page.goto(origin + '/search.html?q=the');
  await page.locator('#wiki-search-results li').nth(12).waitFor();
  await page.goto(origin + '/characters/sarah-pu51fly.html');
  assert.equal(await page.getByRole('navigation', { name: 'Breadcrumb', exact: true }).isVisible(), true);
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content');
  await page.goto(origin + '/pages/submit-lore.html');
  assert.match(await page.getByRole('link', { name: 'Open the contribution form on GitHub' }).getAttribute('href'), /template=lore-contribution.yml/);
  for (const directory of ['pages', 'characters', 'factions']) {
    await page.goto(`${origin}/${directory}/template-preview.html`);
    const templateSearch = page.getByRole('searchbox', { name: 'Search the wiki', exact: true });
    await templateSearch.fill('SER');
    await page.locator('#header-results .search-result-item').first().waitFor();
    assert.ok((await page.locator('#header-results').innerText()).includes('Darren'));
    assert.equal(await page.locator('.logo-link').getAttribute('href'), '../index.html');
    await templateSearch.press('Enter');
    await page.waitForURL(origin + '/search.html?q=SER');
    await page.locator('#wiki-search-results li').first().waitFor();
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(origin + '/');
  assert.equal(await page.locator('#matrixCanvas').isVisible(), false);
  const noJS = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const staticPage = await noJS.newPage();
  await staticPage.goto(origin + '/about.html');
  assert.equal(await staticPage.getByRole('navigation', { name: 'Main navigation' }).isVisible(), true);
  await noJS.close();
  // Native audio uses a deterministic WAV fixture; CI never depends on station uptime.
  const sampleRate = 8000, samples = sampleRate * 120;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  let radioRequests = 0, failRadio = true;
  await page.route('https://api.cryptomoonboys.com/radio/stream', route => {
    radioRequests++;
    return failRadio ? route.abort() : route.fulfill({ status: 200, contentType: 'audio/wav', body: wav });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + '/', { waitUntil: 'networkidle' });
  assert.equal(radioRequests, 0);
  assert.equal(await page.locator('.radio-panel, audio[controls]').count(), 0);
  await page.getByRole('button', { name: 'Turn GraffPUNKS Radio on' }).click();
  await page.getByRole('status').filter({ hasText: 'Radio' }).waitFor();
  await page.getByRole('button', { name: 'Turn GraffPUNKS Radio on' }).waitFor();
  failRadio = false;
  await page.getByRole('button', { name: 'Turn GraffPUNKS Radio on' }).click();
  await page.waitForFunction(() => { const audio = document.getElementById('gk-radio'); return !audio.paused && audio.readyState >= 2; });
  await page.evaluate(() => { window.radioIdentity = document.getElementById('gk-radio'); });
  const requestsBeforeNavigation = radioRequests;
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Music', exact: true }).click();
  await page.getByRole('heading', { name: 'Music and Street Signal', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.getElementById('gk-radio') === window.radioIdentity && !window.radioIdentity.paused), true);
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'About', exact: true }).click();
  await page.waitForFunction(() => document.body.classList.contains('page-about-story'));
  await page.evaluate(() => window.scrollTo(0, 1000));
  const readingPosition = await page.evaluate(() => scrollY);
  const liveSearch = page.getByRole('searchbox', { name: 'Search the wiki', exact: true });
  await liveSearch.fill('pirate radio');
  await liveSearch.press('Enter');
  await page.locator('#wiki-search-results li').first().waitFor();
  assert.equal(await page.evaluate(() => document.getElementById('gk-radio') === window.radioIdentity && !window.radioIdentity.paused), true);
  await page.goBack();
  await page.waitForFunction(() => document.body.classList.contains('page-about-story'));
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - readingPosition) < 5, 'Back must restore the reading position');
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content');
  const background = await context.newPage();
  await background.goto(origin + '/history.html');
  assert.equal(await page.evaluate(() => !document.getElementById('gk-radio').paused), true);
  await background.close();
  await page.bringToFront();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Home', exact: true }).click();
  const playGettingUp = page.getByRole('link', { name: 'Play Getting Up' });
  await playGettingUp.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.fullscreenElement?.id === 'getting-up-screen');
  const game = page.frameLocator('#getting-up-frame');
  await game.locator('#overlay-btn-reset:enabled').waitFor();
  assert.equal(new URL(page.url()).pathname, '/index.html');
  await game.getByRole('link', { name: 'Exit to Graffiti Kings' }).click();
  await page.locator('#getting-up-frame').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'play-getting-up');
  assert.equal(await page.evaluate(() => document.getElementById('gk-radio') === window.radioIdentity && !window.radioIdentity.paused), true);
  assert.equal(radioRequests, requestsBeforeNavigation, 'Navigating pages must not reconnect or replace the stream');
  await page.getByRole('button', { name: 'Turn GraffPUNKS Radio off' }).click();
  assert.equal(await page.evaluate(() => document.getElementById('gk-radio').paused), true);
  assert.equal(await page.locator('.nav-radio').getAttribute('aria-pressed'), 'false');
  await page.goto(origin + '/games/getting-up/');
  await page.locator('#overlay-btn-reset:enabled').waitFor();
  await page.getByText('Controls', { exact: true }).click();
  const gameSearch = page.getByRole('searchbox', { name: 'Search the wiki' });
  await gameSearch.pressSequentially('adwsx test');
  assert.equal(await gameSearch.inputValue(), 'adwsx test');
  assert.equal(await page.evaluate(() => window.NBGLevel1State.waitingForFirstInput), true);

  await page.locator('#game').focus();
  await page.keyboard.down('d');
  await page.waitForFunction(() => window.NBGLevel1State.player.vx > 1);
  await gameSearch.focus();
  await page.keyboard.up('d');
  await page.waitForFunction(() => Math.abs(window.NBGLevel1State.player.vx) < 0.05, undefined, { timeout: 2000 });
  await gameSearch.press('Enter');
  await page.waitForURL('**/search.html?q=adwsx+test');

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const mobileGame = await mobile.newPage();
  mobileGame.on('pageerror', error => failures.push(error.message));
  // Heavy course art and a late fighter animation cannot gate the first touch input.
  let releaseMobileArt;
  const optionalArtGate = new Promise(resolve => { releaseMobileArt = resolve; });
  await mobileGame.route(/01-platforms-and-structures-runtime\.webp|Volcanic[^/]*[Dd]eath[^/]*\.webp/, async route => {
    await optionalArtGate;
    await route.continue();
  });
  try {
    await mobileGame.goto(origin + '/games/getting-up/?fighter=punk', { waitUntil: 'domcontentloaded' });
    await mobileGame.locator('#overlay-btn-reset:enabled').waitFor({ timeout: 10000 });
    assert.equal(await mobileGame.evaluate(() => window.NBGLevel1State.renderWidth), 480);
    assert.deepEqual(await mobileGame.evaluate(() => {
      const { requiredAssets, assetStatus } = window.NBGLevel1State;
      return requiredAssets.filter(key => /^parachuteRat[ABC]$/.test(key) && assetStatus[key]?.loaded).sort();
    }), ['parachuteRatA', 'parachuteRatB', 'parachuteRatC']);
    await mobileGame.locator('[data-control="jump"]').tap();
    await mobileGame.waitForFunction(() => {
      const state = window.NBGLevel1State;
      return state.running && state.jumpsUsed > 0 &&
        state.parachuteRats.some(rat => state.objectImages[rat.variant]?.naturalWidth > 0);
    }, undefined, { timeout: 2000 });
  } finally {
    releaseMobileArt();
    await mobile.close();
  }

  assert.deepEqual(failures, []);
  fs.writeFileSync(path.join(output, 'browser-report.json'), JSON.stringify({ pages: paths.length, widths: [320, 390, 768, 1024, 1280, 1440], measurements, note: 'Local unthrottled lab LCP and CLS; these are not field Core Web Vitals.', failures }, null, 2));
  console.log(`Browser audit passed: ${paths.length} pages, six viewport widths, search, keyboard, breadcrumbs, contribution route, reduced motion, JS-disabled navigation, fullscreen Getting Up and mobile touch startup.`);
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

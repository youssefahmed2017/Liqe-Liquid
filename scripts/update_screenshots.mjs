/**
 * Capture the design site, the Liqe-Liquid lab, Liqe FM, and the lens compare
 * page from a local static server in headless Chrome.
 *
 * The design-site poster is a canvas that keeps moving. Before those shots the
 * script turns on prefers-reduced-motion, which this page already treats as
 * calm mode and paints at its frozen time (6.5s). Every other shot is the
 * resting page in light appearance, except the lab page, which is dark in its
 * own stylesheet and is captured that way.
 *
 * Chrome: CHROME_PATH, or the first of google-chrome / chromium on PATH.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = join(ROOT, 'docs', 'images');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function chromePath() {
  const fromEnv = process.env.CHROME_PATH;
  const candidates = [
    fromEnv,
    '/usr/local/bin/google-chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find(p => existsSync(p));
  if (!found) {
    throw new Error('Google Chrome or Chromium not found. Set CHROME_PATH.');
  }
  return found;
}

function startServer(root) {
  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = normalize(join(root, pathname));
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }
    try {
      if (!statSync(file).isFile()) throw new Error('not a file');
      const body = readFileSync(file);
      res.writeHead(200, {
        'content-type': MIME[extname(file)] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolveListen(server));
  });
}

async function frames(page, n = 2) {
  await page.evaluate(count => new Promise(done => {
    let left = count;
    const step = () => { if (--left <= 0) done(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), n);
}

async function settle(page, fontCheck) {
  await page.waitForLoadState('load');
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  });
  if (fontCheck) {
    await page.waitForFunction(check => document.fonts.check(check), fontCheck, { timeout: 20000 });
  }
  await frames(page, 2);
}

async function waitForGlass(page, selector) {
  const loc = page.locator(selector).first();
  await loc.scrollIntoViewIfNeeded();
  await frames(page, 2);
  const ok = await page.waitForFunction(sel => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const inline = el.style.backdropFilter || '';
    const computed = getComputedStyle(el).backdropFilter || getComputedStyle(el).webkitBackdropFilter || '';
    return inline.includes('url(') || computed.includes('url(');
  }, selector, { timeout: 8000 }).then(() => true).catch(() => false);
  await frames(page, 3);
  await page.waitForTimeout(400);
  return ok;
}

async function blur(page) {
  await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
}

async function fit(page, locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('element has no box');
  const view = page.viewportSize();
  const height = Math.max(view.height, Math.ceil(box.height + 80));
  if (height > view.height) await page.setViewportSize({ width: view.width, height });
  await locator.scrollIntoViewIfNeeded();
  await frames(page, 2);
}

function contextOptions(extra) {
  return {
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    reducedMotion: 'no-preference',
    locale: 'en-US',
    ...extra,
  };
}

async function shot(locatorOrPage, file, options) {
  const path = join(OUT, file);
  await locatorOrPage.screenshot({ path, type: 'png', animations: 'disabled', ...options });
  const bytes = statSync(path).size;
  console.log(`${file}  ${(bytes / 1024).toFixed(0)} KiB`);
}

async function captureDesign(browser, origin) {
  const page = await browser.newPage(contextOptions());
  const notes = [];
  try {
    await page.goto(`${origin}/umake-design.html`, { waitUntil: 'load' });
    await settle(page, '800 80px "Bricolage Grotesque"');

    const hero = await page.locator('.hero').boundingBox();
    await shot(page, 'design-site.png', {
      clip: { x: 0, y: 0, width: 1440, height: Math.ceil(hero.y + hero.height) },
    });

    // The sticky header would sit on top of later element shots.
    await page.addStyleTag({ content: 'header.top { position: static !important; }' });

    const width = page.locator('#floura-width');
    const voice = page.locator('#floura-voice');
    await width.selectOption('wide');
    await page.locator('.floura-list button').first().click();
    await page.locator('.floura-primary').click();
    await blur(page);
    const demo = page.locator('.floura-demo');
    await fit(page, demo);
    await shot(demo, 'floura-wide.png');

    await width.selectOption('compact');
    await blur(page);
    await frames(page, 2);
    await shot(demo, 'floura-compact.png');

    await width.selectOption('wide');
    await voice.selectOption('signal');
    await blur(page);
    await frames(page, 2);
    await shot(demo, 'floura-signal.png');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.getElementById('motionLabel').textContent === 'Motion: calm');
    await frames(page, 2);

    const stage = page.locator('#labStage');
    await fit(page, stage);
    const buttonGlass = await waitForGlass(page, '#labBtn');
    await page.waitForFunction(() => /passes|fails/.test(document.getElementById('labReadout').innerText));
    notes.push(`design-site button refraction: ${buttonGlass ? 'svg backdrop filter' : 'NOT applied'}`);
    const readout = await page.locator('#labReadout').innerText();
    notes.push(`design-site readout: ${readout.replace(/\s+/g, ' ')}`);
    await shot(stage, 'liqe-button.png');

    await page.locator('#sceneSeg button[data-v="grid"]').click();
    await frames(page, 3);
    await page.waitForTimeout(200);
    await shot(stage, 'liqe-refraction.png');

    await page.locator('#sceneSeg button[data-v="poster"]').click();
    await page.locator('#benchSeg button[data-v="chrome"]').click();
    await frames(page, 3);
    await waitForGlass(page, '#labBar');
    await page.waitForTimeout(200);
    await shot(stage, 'liqe-toolbar.png');

    const bench = page.locator('#ctlBench');
    await fit(page, bench);
    await frames(page, 2);
    await shot(bench, 'liqe-controls.png');
  } finally {
    await page.context().close();
  }
  return notes;
}

async function captureLab(browser, origin) {
  const page = await browser.newPage(contextOptions({
    colorScheme: 'dark',
    viewport: { width: 1280, height: 1400 },
  }));
  const notes = [];
  try {
    await page.goto(`${origin}/liqeliquid-lab.html`, { waitUntil: 'load' });
    await settle(page);
    const main = page.locator('main');
    await fit(page, main);
    const glass = await waitForGlass(page, '.sample');
    notes.push(`lab sample refraction: ${glass ? 'svg backdrop filter' : 'NOT applied'}`);
    const status = await page.locator('#results').innerText();
    notes.push(`lab status: ${status}`);
    await shot(main, 'liqe-lab.png');
  } finally {
    await page.context().close();
  }
  return notes;
}

async function captureFm(browser, origin) {
  const page = await browser.newPage(contextOptions({
    viewport: { width: 1440, height: 900 },
  }));
  const notes = [];
  try {
    await page.goto(`${origin}/liqe-app/index.html`, { waitUntil: 'load' });
    await settle(page, '800 48px "Bricolage Grotesque"');
    await page.waitForFunction(() => {
      const img = document.getElementById('heroArt');
      return img && img.complete && img.naturalWidth > 0 && document.getElementById('dock').childElementCount > 0;
    });
    await waitForGlass(page, '#heroGlass');
    await page.evaluate(() => window.scrollTo(0, 0));
    const glass = await waitForGlass(page, '#heroGlass');
    await waitForGlass(page, '#brandCap');
    notes.push(`Liqe FM hero refraction: ${glass ? 'svg backdrop filter' : 'NOT applied'}`);
    await shot(page, 'liqe-fm.png');
  } finally {
    await page.context().close();
  }
  return notes;
}

async function captureLens(browser, origin) {
  const page = await browser.newPage(contextOptions({
    viewport: { width: 640, height: 380 },
    colorScheme: 'dark',
  }));
  const notes = [];
  try {
    await page.goto(`${origin}/liqe-app/compare.html`, { waitUntil: 'load' });
    await settle(page);
    const stage = page.locator('#stage');
    await fit(page, stage);
    const glass = await waitForGlass(page, '.cap.search');
    notes.push(`lens compare refraction: ${glass ? 'svg backdrop filter' : 'NOT applied'}`);
    await shot(stage, 'liqe-lens.png');
  } finally {
    await page.context().close();
  }
  return notes;
}

const server = await startServer(ROOT);
const address = server.address();
const origin = `http://127.0.0.1:${address.port}`;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: chromePath(),
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--force-color-profile=srgb',
    '--hide-scrollbars',
  ],
});

try {
  const notes = [];
  notes.push(...await captureDesign(browser, origin));
  notes.push(...await captureLab(browser, origin));
  notes.push(...await captureFm(browser, origin));
  notes.push(...await captureLens(browser, origin));
  console.log('---');
  for (const line of notes) console.log(line);
} finally {
  await browser.close();
  await new Promise((done, reject) => server.close(err => err ? reject(err) : done()));
}

// Browser smoke test: serves the app, loads it in headless Chromium, and
// verifies the rack boots, the demo patch renders, the audio graph runs,
// voices respond to notes, and the oscilloscope actually sees signal.
//
// Usage: npm run smoke   (requires a Playwright browser cache; set
// PW_CHROME to point at a specific chrome-headless-shell binary.)

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { homedir } from 'node:os';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const PORT = 8123 + Math.floor(Math.random() * 500);

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

function findChrome() {
  if (process.env.PW_CHROME) return process.env.PW_CHROME;
  const bases = [
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright'),
  ];
  for (const base of bases) {
    if (!existsSync(base)) continue;
    const dirs = readdirSync(base)
      .filter((d) => /^(chromium_headless_shell|chromium)-\d+$/.test(d))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidates = [
        join(base, dir, 'chrome-headless-shell-mac-x64/chrome-headless-shell'),
        join(base, dir, 'chrome-linux64/chrome'),
        join(base, dir, 'chrome-linux/chrome'),
      ];
      for (const c of candidates) if (existsSync(c)) return c;
    }
  }
  throw new Error('No Playwright Chromium found — set PW_CHROME to a chrome-headless-shell binary');
}

function serve() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      try {
        const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
        const file = join(ROOT, path);
        if (!file.startsWith(ROOT)) throw new Error('forbidden');
        const data = await readFile(file);
        res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end('not found');
      }
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

let failures = 0;
function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  ok  ${name}`);
  } else {
    failures++;
    console.error(`FAIL  ${name} ${detail}`);
  }
}

const server = await serve();
const browser = await chromium.launch({
  executablePath: findChrome(),
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });

  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'load' });

  // Structure: library tiles + demo patch rendered.
  await page.waitForSelector('#library-tiles .lib-tile', { timeout: 5000 });
  const tiles = await page.locator('#library-tiles .lib-tile').count();
  check('library lists all 11 module types', tiles === 11, `got ${tiles}`);

  await page.waitForSelector('.module', { timeout: 5000 });
  const modules = await page.locator('.module').count();
  check('First Sound demo renders 8 modules', modules === 8, `got ${modules}`);

  await page.waitForSelector('.cable', { timeout: 5000 });
  const cables = await page.locator('.cable').count();
  check('demo patch draws 8 cables', cables === 8, `got ${cables}`);

  const jacks = await page.locator('.jack').count();
  check('jacks are rendered', jacks >= 15, `got ${jacks}`);

  // Power on the audio context (headless allows it without a gesture).
  await page.mouse.click(600, 300);
  await page.waitForFunction(() => window.PATCHWORK?.engine?.running, null, { timeout: 5000 })
    .catch(() => {});
  const running = await page.evaluate(() => window.PATCHWORK?.engine?.running ?? false);
  check('audio context runs', running);

  // Graph built: engine holds nodes for every module.
  const nodeCount = await page.evaluate(() => window.PATCHWORK.engine.nodes.size);
  check('engine built a node per module', nodeCount === 8, `got ${nodeCount}`);

  // Voices respond to notes.
  const voiceState = await page.evaluate(async () => {
    const { engine } = window.PATCHWORK;
    engine.noteOn(60);
    const on = engine.activeNotes();
    engine.noteOff(60);
    const off = engine.activeNotes();
    return { on, off };
  });
  check('noteOn allocates a voice', voiceState.on.includes(60), JSON.stringify(voiceState));
  check('noteOff releases the voice', !voiceState.off.includes(60), JSON.stringify(voiceState));

  // Polyphony: 6 simultaneous voices.
  const poly = await page.evaluate(() => {
    const { engine } = window.PATCHWORK;
    for (let n = 48; n < 54; n++) engine.noteOn(n);
    const count = engine.activeNotes().length;
    for (let n = 48; n < 54; n++) engine.noteOff(n);
    return count;
  });
  check('six-voice polyphony', poly === 6, `got ${poly}`);

  // The scope must see real signal while a note sounds.
  const scopePeak = await page.evaluate(async () => {
    const { engine, patch } = window.PATCHWORK;
    const scope = patch.modules.find((m) => m.type === 'scope');
    const analyser = engine.getAnalyser(scope.id);
    if (!analyser) return -1;
    engine.noteOn(60);
    await new Promise((r) => setTimeout(r, 450));
    const data = new Float32Array(analyser.fftSize);
    let peak = 0;
    for (let i = 0; i < 8; i++) {
      analyser.getFloatTimeDomainData(data);
      for (let j = 0; j < data.length; j++) peak = Math.max(peak, Math.abs(data[j]));
      await new Promise((r) => setTimeout(r, 40));
    }
    engine.noteOff(60);
    return peak;
  });
  check('oscilloscope sees signal while playing', scopePeak > 0.001, `peak=${scopePeak}`);

  // In-page serialization round-trip.
  const roundTrip = await page.evaluate(() => {
    const json = window.PATCHWORK.serialize();
    const parsed = JSON.parse(json);
    return { modules: parsed.modules.length, cables: parsed.cables.length };
  });
  check('patch serializes in-browser', roundTrip.modules === 8 && roundTrip.cables === 8,
    JSON.stringify(roundTrip));

  // ---- interaction: knob drag changes a parameter ----
  const fineBefore = await page.evaluate(
    () => window.PATCHWORK.patch.modules.find((m) => m.type === 'vco').params.fine
  );
  const fineKnob = page.locator('.module[data-type="vco"] .knob[data-param="fine"] svg');
  const kbox = await fineKnob.boundingBox();
  await page.mouse.move(kbox.x + kbox.width / 2, kbox.y + kbox.height / 2);
  await page.mouse.down();
  await page.mouse.move(kbox.x + kbox.width / 2, kbox.y + kbox.height / 2 - 50, { steps: 8 });
  await page.mouse.up();
  const fineAfter = await page.evaluate(
    () => window.PATCHWORK.patch.modules.find((m) => m.type === 'vco').params.fine
  );
  check('knob drag changes parameter', fineAfter !== fineBefore, `${fineBefore} → ${fineAfter}`);

  // ---- interaction: drag a cable from LFO OUT to SCOPE IN ----
  const fromJack = await page.locator('.module[data-type="lfo"] .jack-out').boundingBox();
  const toJack = await page.locator('.module[data-type="scope"] .jack-in').boundingBox();
  await page.mouse.move(fromJack.x + fromJack.width / 2, fromJack.y + fromJack.height / 2);
  await page.mouse.down();
  await page.mouse.move(toJack.x + toJack.width / 2, toJack.y + toJack.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const afterPatch = await page.evaluate(() => window.PATCHWORK.patch.cables.length);
  check('drag-to-patch adds a cable', afterPatch === 9, `got ${afterPatch}`);

  // ---- interaction: clicking a cable unplugs it ----
  await page.evaluate(() => {
    const cables = document.querySelectorAll('.cable');
    cables[cables.length - 1].querySelector('.cable-hit')
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await page.waitForTimeout(300);
  const afterUnplug = await page.evaluate(() => window.PATCHWORK.patch.cables.length);
  check('clicking a cable unplugs it', afterUnplug === 8, `got ${afterUnplug}`);

  // ---- interaction: dragging a module header moves it ----
  const head = await page.locator('.module[data-type="vco"] .module-head').boundingBox();
  await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
  await page.mouse.down();
  await page.mouse.move(head.x + head.width / 2 + 80, head.y + head.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  const moved = await page.evaluate(() => {
    const m = window.PATCHWORK.patch.modules.find((x) => x.type === 'vco');
    return { x: m.x, y: m.y };
  });
  check('module drag commits new position', moved.x === 120 && moved.y === 96, JSON.stringify(moved));

  // ---- interaction: loading a demonstration patch ----
  await page.selectOption('#demo-select', 'wobble');
  await page.waitForTimeout(400);
  const wobble = await page.evaluate(() => ({
    name: window.PATCHWORK.patch.name,
    modules: window.PATCHWORK.patch.modules.length,
  }));
  check('demo select loads Wobble Bass', wobble.name === 'Wobble Bass' && wobble.modules === 8,
    JSON.stringify(wobble));

  // LFO → cutoff routing exists (the ultimate-test wiring).
  const routing = await page.evaluate(() => {
    const { patch } = window.PATCHWORK;
    const byType = Object.fromEntries(patch.modules.map((m) => [m.type, m.id]));
    return patch.cables.some((c) => c.from.node === byType.lfo && c.to.node === byType.vcf && c.to.port === 'cv')
      && patch.cables.some((c) => c.from.node === byType.adsr && c.to.node === byType.vca && c.to.port === 'cv');
  });
  check('ultimate-test routing present (LFO→VCF cv, ADSR→VCA cv)', routing);

  const realErrors = errors.filter((e) => !/favicon/i.test(e));
  check('no console/page errors', realErrors.length === 0, realErrors.join(' | '));
} finally {
  await browser.close();
  server.close();
}

if (failures) {
  console.error(`\n${failures} smoke check(s) failed`);
  process.exit(1);
}
console.log('\nsmoke: all checks passed');

import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { homedir } from 'node:os';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const PORT = 8777;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const OUT = process.env.OUT_DIR || '/private/var/folders/j4/wr9znhv57nx94gp3sjrk602w0000gp/T/opencode';

function findChrome() {
  const base = join(homedir(), 'Library/Caches/ms-playwright');
  const dirs = readdirSync(base).filter((d) => /^(chromium_headless_shell|chromium)-\d+$/.test(d)).sort().reverse();
  for (const dir of dirs) {
    const c = join(base, dir, 'chrome-headless-shell-mac-x64/chrome-headless-shell');
    if (existsSync(c)) return c;
  }
  throw new Error('no chrome');
}

const server = await new Promise((resolve) => {
  const s = createServer(async (req, res) => {
    try {
      const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
      const data = await readFile(join(ROOT, path));
      res.writeHead(200, { 'content-type': MIME[extname(path)] || 'text/plain' });
      res.end(data);
    } catch { res.writeHead(404); res.end('nf'); }
  });
  s.listen(PORT, '127.0.0.1', () => resolve(s));
});

const browser = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--force-device-scale-factor=2'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'load' });
await page.waitForTimeout(900);
await page.mouse.click(700, 450); // power on audio
await page.waitForTimeout(400);

// 1. Full rack with the First Sound demo.
await page.screenshot({ path: join(OUT, 'pw-rack.png') });

// 2. Hold a note so the scope is lit, then capture a close region.
await page.evaluate(() => window.PATCHWORK.engine.noteOn(60));
await page.waitForTimeout(500);
await page.screenshot({ path: join(OUT, 'pw-playing.png') });
await page.evaluate(() => window.PATCHWORK.engine.noteOff(60));

// 3. A close-up of a few modules (crop via clip).
await page.screenshot({ path: join(OUT, 'pw-closeup.png'), clip: { x: 178, y: 56, width: 720, height: 420 } });

// 4. Help modal.
await page.click('#btn-help');
await page.waitForTimeout(300);
await page.screenshot({ path: join(OUT, 'pw-help.png') });

await browser.close();
server.close();
console.log('screenshots written to', OUT);
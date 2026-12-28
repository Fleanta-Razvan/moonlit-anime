// Takes the README screenshots with real anime from AniList, using a throwaway library.
// Run from the moonlit-anime folder:  node make-screenshots.mjs
// Needs Node 24+, internet access and Microsoft Edge (or set BROWSER_CHANNEL=chrome).
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// [search text, tier (null = not ranked yet), episodes watched if currently watching]
const SHOWS = [
  ['Frieren: Beyond Journey\'s End', 'S'],
  ['Fruits Basket The Final', 'S'],
  ['Horimiya', 'S'],
  ['Kaguya-sama: Love is War -Ultra Romantic-', 'S'],
  ['The Apothecary Diaries', 'A+'],
  ['My Dress-Up Darling', 'A+'],
  ['Spy x Family', 'A+'],
  ['Your Lie in April', 'A+'],
  ['Toradora!', 'A'],
  ['Vinland Saga', 'A'],
  ['Bocchi the Rock!', 'A'],
  ['Attack on Titan', 'B'],
  ['Demon Slayer: Kimetsu no Yaiba', 'B'],
  ['Sword Art Online', 'C'],
  ['Skip and Loafer', null],
  ['Mushoku Tensei: Jobless Reincarnation', null],
  ['Steins;Gate', null],
  ['A Sign of Affection', null],
  ['Delicious in Dungeon', null],
  ['Violet Evergarden', null],
  ['The Dangers in My Heart', null, 3],
  ['ONE PIECE', null, 8],
  ['Case Closed', null, 5],
];

const root = process.cwd();
const out = path.join(root, 'docs', 'screenshots');
const port = 3999;
const base = `http://localhost:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });

if (!fs.existsSync(path.join(root, 'client', 'src', 'hooks', 'useMediaQuery.ts'))) {
  console.error('Run this inside the updated moonlit-anime folder (the v4.1.0 code).');
  process.exit(1);
}

console.log('Building the app...');
run('npm ci', path.join(root, 'client'));
run('npm run build', path.join(root, 'client'));
run('npm ci', path.join(root, 'server'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moonlit-shots-'));
run('npm init -y', tmp);
run('npm install playwright-core@1.59.1', tmp);
const { chromium } = createRequire(path.join(tmp, 'package.json'))('playwright-core');

const server = spawn(process.execPath, ['src/index.js'], {
  cwd: path.join(root, 'server'),
  env: { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), DISABLE_SCHEDULER: 'true', SEED_CSV_PATH: '' },
  stdio: ['ignore', 'ignore', 'inherit'],
});

let cookie = '';
async function api(url, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `${res.status} ${url}`);
  return json;
}

// AniList limits how fast it can be asked, so wait and retry when it says no
async function patient(fn) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt === 4) throw err;
      console.log(`  ${err.message}. Waiting a minute...`);
      await sleep(60_000);
    }
  }
}

let browser;
try {
  for (let i = 0; ; i++) {
    try { await api('/api/health'); break; } catch (e) { if (i > 40) throw e; await sleep(250); }
  }
  await api('/api/auth/register', { username: 'demo', password: 'demodemo', displayName: 'Demo' });

  const ids = [];
  const missing = [];
  for (const [name, tier, watched] of SHOWS) {
    console.log(`Adding ${name}`);
    try {
      const { results } = await patient(() => api(`/api/search/external?q=${encodeURIComponent(name)}`));
      if (!results.length) { missing.push(name); continue; }
      const details = await patient(() => api(`/api/search/external/${results[0].anilist_id}`));
      const saved = await api('/api/anime', {
        ...details,
        tier,
        watch_status: watched ? 'watching' : tier ? 'completed' : 'wishlist',
        episodes_watched: watched || 0,
      });
      if (watched) ids.push(saved.id);
    } catch (err) {
      console.log(`  Skipped: ${err.message}`);
      missing.push(name);
    }
    await sleep(2500);
  }
  if (SHOWS.length - missing.length < 15) throw new Error('Too few shows loaded from AniList. Try again later.');

  console.log('Loading weekly picks and the calendar...');
  await patient(() => api('/api/discovery/refresh', {})).catch((e) => console.log(e.message));
  await patient(() => api('/api/calendar/refresh', {})).catch((e) => console.log(e.message));
  if (ids[0]) {
    for (const [episode_number, rating] of [[1, 8], [2, 9], [3, 9]]) {
      await api(`/api/anime/${ids[0]}/episode-rating`, { episode_number, rating }, 'PUT');
    }
  }

  browser = await chromium.launch(
    process.env.BROWSER_PATH
      ? { executablePath: process.env.BROWSER_PATH }
      : { channel: process.env.BROWSER_CHANNEL || 'msedge' }
  );
  fs.mkdirSync(out, { recursive: true });

  async function open(phone) {
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      deviceScaleFactor: phone ? 2 : 1.5,
      hasTouch: phone,
      isMobile: phone,
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.request.post(`${base}/api/auth/login`, { data: { username: 'demo', password: 'demodemo' } });
    await page.goto(`${base}/#discover`);
    return page;
  }

  async function shot(page, file) {
    await page.waitForTimeout(1500);
    // Wait for every poster that is on screen
    await page
      .waitForFunction(() => [...document.images].every((img) => {
        const r = img.getBoundingClientRect();
        const visible = r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
        return !visible || img.complete;
      }), null, { timeout: 30_000 })
      .catch(() => console.log(`  Some images were slow for ${path.basename(file)}`));
    await page.mouse.move(0, 0);
    await page.waitForTimeout(700);
    return page.screenshot({ path: file });
  }

  console.log('Taking screenshots...');
  const desk = await open(false);
  await shot(desk, path.join(out, 'discover.png'));
  await desk.getByRole('tab', { name: 'Discover New' }).click();
  await shot(desk, path.join(out, 'discover-new.png'));
  await desk.getByRole('tab', { name: 'Calendar' }).click();
  await shot(desk, path.join(out, 'calendar.png'));
  await desk.keyboard.press('2');
  await shot(desk, path.join(out, 'watchlist.png'));
  await desk.keyboard.press('3');
  await shot(desk, path.join(out, 'tiers.png'));
  await desk.keyboard.press('1');
  await desk.getByRole('tab', { name: 'For You' }).click();
  await desk.getByRole('button', { name: 'Details' }).first().click();
  await shot(desk, path.join(out, 'details.png'));

  const phone = await open(true);
  const frames = [];
  for (const [i, tab] of ['discover', 'watchlist', 'tiers'].entries()) {
    await phone.goto(`${base}/#${tab}`);
    const png = await shot(phone, path.join(tmp, `phone${i}.png`));
    frames.push(`<img src="data:image/png;base64,${png.toString('base64')}">`);
  }
  const sheet = await browser.newPage({ viewport: { width: 1330, height: 924 } });
  await sheet.setContent(`<style>body{margin:0;display:flex;gap:28px;padding:34px}
    img{width:390px;height:844px;border:6px solid #3a3e5a;border-radius:42px}</style>${frames.join('')}`);
  await sheet.screenshot({ path: path.join(out, 'mobile.png'), omitBackground: true });

  const readme = path.join(root, 'README.md');
  if (fs.existsSync(readme)) {
    fs.writeFileSync(readme, fs.readFileSync(readme, 'utf8').replace(
      'Screenshots use invented titles and placeholder artwork.',
      'Anime data and artwork in the screenshots come from AniList and belong to their owners.'
    ));
  }
  console.log(`\nDone. Screenshots are in ${out}`);
  if (missing.length) console.log(`Not added: ${missing.join(', ')}`);
} finally {
  await browser?.close();
  server.kill();
  await sleep(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}

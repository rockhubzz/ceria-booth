#!/usr/bin/env node
// End-to-end verification for Ceria Booth.
//
// What it does:
//   1. Builds the app (`npm run build`).
//   2. Serves dist/ locally with `vite preview`.
//   3. Starts Chrome with a generated fake camera video.
//   4. Runs the full desktop flow, a mobile (390×844) flow, camera error
//      states, camera switching, and inspects the exported files.
//
// Usage:  npm run verify            (add `--skip-build` to reuse dist/)
// Needs:  Google Chrome or Chromium installed. Set CHROME_PATH to point at it.
//         Screenshots are written only when VERIFY_SHOTS=<folder> is set.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const sharp = require('sharp');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipBuild = process.argv.includes('--skip-build');
const shotsDir = process.env.VERIFY_SHOTS || '';
const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ceria-booth-verify-'));
const DL_DESKTOP = path.join(tmpDir, 'dl-desktop');
const DL_MOBILE = path.join(tmpDir, 'dl-mobile');
mkdirSync(DL_DESKTOP, { recursive: true });
mkdirSync(DL_MOBILE, { recursive: true });
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const results = [];
const check = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

function finish(code) {
  const passed = results.filter((r) => r.pass).length;
  console.log(`\nSUMMARY: ${passed}/${results.length} checks passed`);
  if (code === 0 && passed !== results.length) code = 1;
  process.exitCode = code;
}

/* ------------------------------------------------------------------ */
/* Chrome lookup                                                       */
/* ------------------------------------------------------------------ */
function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) return bundled;
  } catch {
    // No bundled browser.
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Fake camera video (YUV4MPEG2, 4:2:0)                               */
/* ------------------------------------------------------------------ */
function writeFakeCameraY4m(file, frames = 10) {
  const W = 1280;
  const H = 720;
  const CW = W >> 1;
  const CH = H >> 1;
  const CORAL = [143, 87, 205];
  const BLUE = [121, 198, 83];
  const YELLOW = [188, 49, 167];
  const CLOUD = [230, 121, 132];
  const NAVY = [47, 136, 125];

  const regionAt = (x, y) => {
    if (y >= 570) return NAVY;
    if (x >= 600 && x < 680) return YELLOW;
    const xs = x - 300;
    const ys = y - 230;
    if (xs * xs + ys * ys <= 115 * 115) return YELLOW;
    const cx = (x - 940) / 110;
    const cy = (y - 210) / 52;
    if (cx * cx + cy * cy <= 1) return CLOUD;
    return x < 640 ? CORAL : BLUE;
  };

  const yPlane = Buffer.alloc(W * H);
  const uPlane = Buffer.alloc(CW * CH);
  const vPlane = Buffer.alloc(CW * CH);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      yPlane[y * W + x] = regionAt(x, y)[0];
    }
  }
  for (let cy = 0; cy < CH; cy += 1) {
    for (let cx = 0; cx < CW; cx += 1) {
      const color = regionAt(cx * 2 + 1, cy * 2 + 1);
      uPlane[cy * CW + cx] = color[1];
      vPlane[cy * CW + cx] = color[2];
    }
  }

  const parts = [Buffer.from('YUV4MPEG2 W1280 H720 F30:1 Ip A1:1 C420jpeg\n')];
  for (let i = 0; i < frames; i += 1) {
    parts.push(Buffer.from('FRAME\n'), yPlane, uPlane, vPlane);
  }
  writeFileSync(file, Buffer.concat(parts));
}

/* ------------------------------------------------------------------ */
/* Local preview server                                               */
/* ------------------------------------------------------------------ */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

async function waitForServer(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch {
      // Server not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Browser helpers                                                    */
/* ------------------------------------------------------------------ */
const consoleIssues = [];

async function newPage(context) {
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') consoleIssues.push(`[console.error] ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleIssues.push(`[pageerror] ${e.message}`));
  return page;
}

/* Wraps getUserMedia so tests can count calls, keep streams and inject failures. */
function gumWrapper() {
  window.__gumCalls = [];
  window.__streams = [];
  window.__gumMode = 'ok';
  window.__gumSwitchFails = 0;
  window.__twoCams = false;
  const md = navigator.mediaDevices;
  if (!md) return;
  const orig = md.getUserMedia ? md.getUserMedia.bind(md) : null;
  md.getUserMedia = async (constraints) => {
    window.__gumCalls.push(JSON.parse(JSON.stringify(constraints || {})));
    const mode = window.__gumMode;
    if (mode === 'deny') throw new DOMException('denied', 'NotAllowedError');
    if (mode === 'notfound') throw new DOMException('no camera', 'NotFoundError');
    if (mode === 'busy') throw new DOMException('busy', 'NotReadableError');
    if (mode === 'unknown') throw new DOMException('boom', 'WeirdError');
    if (mode === 'switch-fail-once' && constraints?.video?.deviceId?.exact === 'cam-b' && window.__gumSwitchFails < 1) {
      window.__gumSwitchFails += 1;
      throw new DOMException('busy', 'NotReadableError');
    }
    if (!orig) throw new DOMException('unsupported', 'NotSupportedError');
    // The fake camera has no real 'cam-a' / 'cam-b' ids, so drop the exact id for the real call.
    let realConstraints = constraints;
    if (window.__twoCams && constraints?.video) {
      const video = { ...constraints.video };
      delete video.deviceId;
      realConstraints = { ...constraints, video };
    }
    const stream = await orig(realConstraints);
    window.__streams.push(stream);
    return stream;
  };
  if (md.enumerateDevices) {
    const origEnum = md.enumerateDevices.bind(md);
    md.enumerateDevices = async () => {
      if (window.__twoCams) {
        return [
          { kind: 'videoinput', deviceId: 'cam-a', label: 'Kamera Depan', groupId: 'g1' },
          { kind: 'videoinput', deviceId: 'cam-b', label: 'Kamera Belakang', groupId: 'g2' },
        ];
      }
      return origEnum();
    };
  }
}

async function waitShutter(page, name, timeout = 15000) {
  await page.waitForFunction(
    (n) => {
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === n);
      return !!b && !b.disabled;
    },
    name,
    { timeout },
  );
}

async function waitHeading(page, text, timeout = 45000) {
  await page.getByRole('heading', { name: text, exact: true }).first().waitFor({ state: 'visible', timeout });
}

async function waitPreview(page, prefix, timeout = 15000) {
  await page.waitForFunction(
    (p) => {
      const c = document.querySelector(`main canvas[aria-label^="${p}"]`);
      const wrap = c?.closest('[aria-busy]');
      return !!c && !c.classList.contains('hidden') && c.width > 0 && wrap?.getAttribute('aria-busy') === 'false';
    },
    prefix,
    { timeout },
  );
}

async function previewPixel(page, fw, fh, fx, fy, prefix = 'Pratinjau bingkai') {
  return page.evaluate(
    ({ p, fw, fh, fx, fy }) => {
      const c = document.querySelector(`main canvas[aria-label^="${p}"]`);
      if (!c) return null;
      const ctx = c.getContext('2d');
      const x = Math.min(c.width - 1, Math.max(0, Math.floor((fx / fw) * c.width)));
      const y = Math.min(c.height - 1, Math.max(0, Math.floor((fy / fh) * c.height)));
      return { data: Array.from(ctx.getImageData(x, y, 1, 1).data), cw: c.width, ch: c.height };
    },
    { p: prefix, fw, fh, fx, fy },
  );
}

async function clickAndWaitDownload(page, button, dest) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), button.click()]);
  await download.saveAs(dest);
  return download.suggestedFilename();
}

async function overflowInfo(page) {
  return page.evaluate(() => ({
    sw: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    iw: window.innerWidth,
  }));
}

async function beforeUnloadPrevented(page) {
  return page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

async function videoState(page) {
  return page.evaluate(() => {
    const v = document.querySelector('video');
    return {
      exists: !!v,
      hiddenClass: v ? v.className.includes('h-px') : null,
      hasStream: !!(v && v.srcObject),
      width: v ? v.videoWidth : 0,
      height: v ? v.videoHeight : 0,
      readyState: v ? v.readyState : 0,
    };
  });
}

const shot = async (page, name, fullPage = true) => {
  if (!shotsDir) return;
  try {
    await page.screenshot({ path: path.join(shotsDir, `${name}.png`), fullPage });
  } catch {
    // Screenshots are optional.
  }
};

/* ------------------------------------------------------------------ */
/* Main                                                               */
/* ------------------------------------------------------------------ */
let server;
let browser;
let exitCode = 0;

try {
  if (!skipBuild) {
    console.log('Building…');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const build = spawnSync(npm, ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
    if (build.status !== 0) throw new Error('npm run build failed');
  } else if (!existsSync(path.join(root, 'dist/index.html'))) {
    throw new Error('dist/index.html is missing. Run without --skip-build first.');
  }

  const chromePath = findChrome();
  if (!chromePath) {
    throw new Error('Google Chrome or Chromium was not found. Set CHROME_PATH to the browser executable.');
  }

  const y4mPath = path.join(tmpDir, 'fake-camera.y4m');
  writeFakeCameraY4m(y4mPath);

  const port = await freePort();
  const BASE = `http://127.0.0.1:${port}/`;
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--bypass-lock'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
  server.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });
  const up = await waitForServer(BASE);
  if (!up) throw new Error(`Preview server did not start.\n${serverLog}`);

  browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${y4mPath}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  const scenarioContext = async (options = {}, extraInit) => {
    const context = await browser.newContext(options);
    await context.addInitScript(gumWrapper);
    if (extraInit) await context.addInitScript(extraInit);
    return context;
  };

  /* ================================================================ */
  /* 1. Desktop flow                                                  */
  /* ================================================================ */
  console.log('\n=== Desktop flow ===');
  {
    const context = await scenarioContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true });
    const page = await newPage(context);
    const requests = [];
    page.on('request', (r) => requests.push({ method: r.method(), url: r.url() }));

    try {
      // Welcome
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await waitHeading(page, 'Bikin sesi photobox seru di browsermu');
      const welcomeText = await page.locator('section[aria-labelledby="step-title"]').innerText();
      check('welcome page appears before the frame gallery', welcomeText.includes('Mulai, pilih bingkai') && welcomeText.includes('Tiga langkah seru') && (await page.locator('section button[aria-pressed]').count()) === 0, welcomeText.replace(/\n+/g, ' | ').slice(0, 120));
      check('welcome page hides the stepper', (await page.locator('[aria-current="step"]').count()) === 0);
      check('welcome page does not ask for camera permission', await page.evaluate(() => window.__gumCalls.length === 0));
      await shot(page, '00-welcome-desktop');
      await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).click();
      await waitHeading(page, 'Pilih bingkai favoritmu');

      // Gallery
      await page.waitForFunction(() => document.querySelectorAll('img[alt^="Pratinjau bingkai"]').length === 6, null, { timeout: 15000 });
      check('gallery shows 6 frames with previews', (await page.locator('section button[aria-pressed]').count()) === 6);
      await page.waitForTimeout(150);
      const cardLabels = await page.locator('section button[aria-pressed]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      check('frames include 4, 6, and 8 shot options', ['4 foto', '6 foto', '8 foto'].every((t) => cardLabels.some((l) => l && l.includes(t))), cardLabels.join(' | '));
      check('Indonesian page title is set from i18n', (await page.title()).startsWith('Ceria Booth —'));
      await shot(page, '01-gallery-desktop');

      // Camera
      await page.getByRole('button', { name: 'Lanjut ke kamera' }).click();
      await waitShutter(page, 'Ambil foto 1');
      check('camera preview is visible at the real camera resolution', await page.evaluate(() => {
        const v = document.querySelector('video');
        return !!v && v.videoWidth === 1280 && v.videoHeight === 720 && !v.className.includes('h-px');
      }));
      const resText = await page.locator('p', { hasText: 'Resolusi kamera' }).last().innerText();
      check('camera reports real resolution, not preview size', resText.includes('1280 × 720'), resText);
      const previewMirrorStyle = await page.evaluate(() => getComputedStyle(document.querySelector('video')).transform);
      check('live preview is mirrored by default', previewMirrorStyle === 'matrix(-1, 0, 0, 1, 0, 0)', previewMirrorStyle);
      await shot(page, '02-camera-ready');

      // Manual capture, countdown, flash
      await page.getByRole('button', { name: 'Ambil foto 1', exact: true }).click();
      await page.waitForTimeout(450);
      check('countdown overlay is shown before capture', await page.evaluate(() => {
        const el = [...document.querySelectorAll('[aria-hidden="true"]')].find((e) => /^[1-3]$/.test(e.textContent.trim()));
        return !!el;
      }));
      await page.locator('.flash-layer').waitFor({ state: 'attached', timeout: 6000 });
      check('screen flash layer is shown during capture', (await page.locator('.flash-layer').count()) === 1);
      await waitHeading(page, 'Foto 2 dari 4');
      await waitShutter(page, 'Ambil foto 2');
      check('manual capture saves shot 1 and advances to shot 2', true);

      // Retake shot 1
      await page.getByRole('button', { name: 'Ulangi foto 1', exact: true }).click();
      await waitHeading(page, 'Foto 1 dari 4');
      const retakeBtn = page.getByRole('button', { name: 'Ulangi foto 1', exact: true });
      await retakeBtn.waitFor({ state: 'visible' });
      check('tapping a thumbnail arms a single-shot retake', (await retakeBtn.innerText()).includes('Ulangi foto 1'));
      await retakeBtn.click();
      await waitHeading(page, 'Foto 2 dari 4');
      await waitShutter(page, 'Ambil foto 2');
      check('single-shot retake stores the replacement photo', true);

      // Auto mode
      await page.getByRole('button', { name: 'Otomatis', exact: true }).click();
      await page.getByRole('button', { name: 'Mulai otomatis', exact: true }).click();
      await waitHeading(page, 'Semua 4 foto siap!', 30000);
      await shot(page, '05-camera-done');
      check('auto mode fills all remaining slots', (await page.locator('button[aria-label^="Ulangi foto"]').count()) === 4);
      check('auto mode shows the continue button', await page.getByRole('button', { name: 'Lanjut pilih filter' }).isVisible());

      // Frame change with existing shots
      await page.getByRole('button', { name: 'Ganti bingkai', exact: true }).click();
      await waitHeading(page, 'Pilih bingkai favoritmu');
      check('going back keeps captured shots', await page.locator('text=4 foto tersimpan dan tetap dipakai di bingkai ini.').first().isVisible());

      await page.getByRole('button', { name: 'Pilih bingkai Pesta Warna, 6 foto', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible' });
      const dialogText = await dialog.innerText();
      check('frame change modal explains kept and new slots', dialogText.includes('Ganti bingkai?') && dialogText.includes('Slot 1–4 tetap dipakai') && dialogText.includes('mengisi 2 slot baru'), dialogText.replace(/\n+/g, ' | '));
      await shot(page, '07-frame-change-modal', false);
      await dialog.getByRole('button', { name: 'Batal', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      check('cancelling the frame change keeps the old frame', (await page.getByRole('button', { name: 'Pilih bingkai Strip Retro, 4 foto', exact: true }).getAttribute('aria-pressed')) === 'true');

      await page.getByRole('button', { name: 'Pilih bingkai Pesta Warna, 6 foto', exact: true }).click();
      await dialog.waitFor({ state: 'visible' });
      await dialog.getByRole('button', { name: 'Pakai bingkai baru', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      check('new 6-slot frame keeps 4 shots and reports partial progress', await page.locator('text=4 dari 6 foto tersimpan. Lanjutkan pengambilan di langkah kamera.').first().isVisible());

      await page.getByRole('button', { name: 'Lanjut ke kamera' }).click();
      await waitShutter(page, 'Ambil foto 5');
      check('camera resumes at the first empty slot (5 of 6)', await page.getByRole('heading', { level: 2, name: 'Foto 5 dari 6', exact: true }).isVisible());
      await page.getByRole('button', { name: 'Ambil foto 5', exact: true }).click();
      await waitShutter(page, 'Ambil foto 6');
      await page.getByRole('button', { name: 'Ambil foto 6', exact: true }).click();
      await waitHeading(page, 'Semua 6 foto siap!', 15000);

      // Filters
      await page.getByRole('button', { name: 'Lanjut pilih filter', exact: true }).click();
      await waitHeading(page, 'Beri sentuhan akhir');
      await waitPreview(page, 'Pratinjau bingkai');
      const FW = 1200;
      const FH = 1800;
      const slot0 = { x: 76, y: 196, w: 508, h: 458 };
      const xLeft = slot0.x + slot0.w * 0.25;
      const xRight = slot0.x + slot0.w * 0.75;
      const yMid = slot0.y + slot0.h * 0.5;
      const overlayX = 1062;
      const overlayY = 70;

      const origLeft = await previewPixel(page, FW, FH, xLeft, yMid);
      const origRight = await previewPixel(page, FW, FH, xRight, yMid);
      const origOverlay = await previewPixel(page, FW, FH, overlayX, overlayY);
      check('filter thumbnails exist for all 8 filters', (await page.locator('button[aria-label^="Terapkan filter"]').count()) === 8);
      check('original preview is mirrored (blue-ish left, coral-ish right)', origLeft.data[2] > origLeft.data[0] && origRight.data[0] > origRight.data[2], `left=${origLeft.data.slice(0, 3)} right=${origRight.data.slice(0, 3)}`);

      await page.getByRole('button', { name: 'Terapkan filter Hitam & Putih', exact: true }).click();
      await page.waitForTimeout(250);
      await waitPreview(page, 'Pratinjau bingkai');
      const bwLeft = await previewPixel(page, FW, FH, xLeft, yMid);
      const bwRight = await previewPixel(page, FW, FH, xRight, yMid);
      const bwOverlay = await previewPixel(page, FW, FH, overlayX, overlayY);
      const grayLeft = Math.max(...bwLeft.data.slice(0, 3)) - Math.min(...bwLeft.data.slice(0, 3));
      const grayRight = Math.max(...bwRight.data.slice(0, 3)) - Math.min(...bwRight.data.slice(0, 3));
      check('B&W filter turns photo pixels greyscale', grayLeft <= 2 && grayRight <= 2, `left=${bwLeft.data.slice(0, 3)} right=${bwRight.data.slice(0, 3)}`);
      check('filter does not tint the frame overlay', JSON.stringify(bwOverlay.data.slice(0, 3)) === JSON.stringify(origOverlay.data.slice(0, 3)), `orig=${origOverlay.data.slice(0, 3)} bw=${bwOverlay.data.slice(0, 3)}`);
      check('B&W keeps high-res preview colour mapping (blue side darker than coral side)', bwLeft.data[0] < bwRight.data[0], `${bwLeft.data[0]} < ${bwRight.data[0]}`);
      await shot(page, '09-filter-bw');

      await page.getByRole('button', { name: 'Terapkan filter Original', exact: true }).click();
      await page.waitForTimeout(200);
      await waitPreview(page, 'Pratinjau bingkai');
      await page.getByRole('button', { name: 'Terapkan filter Sejuk', exact: true }).click();
      await page.waitForTimeout(200);
      await waitPreview(page, 'Pratinjau bingkai');
      const coolLeft = await previewPixel(page, FW, FH, xLeft, yMid);
      check('Cool filter changes the photo colours', JSON.stringify(coolLeft.data) !== JSON.stringify(origLeft.data), `cool=${coolLeft.data.slice(0, 3)} orig=${origLeft.data.slice(0, 3)}`);

      await page.getByRole('button', { name: 'Terapkan filter Hitam & Putih', exact: true }).click();
      await page.waitForTimeout(250);
      await waitPreview(page, 'Pratinjau bingkai');

      // Confirm
      await page.getByRole('button', { name: 'Lanjut ke konfirmasi', exact: true }).click();
      await waitHeading(page, 'Cek hasil cetakmu');
      await waitPreview(page, 'Hasil akhir bingkai');
      const summary = await page.locator('dl').innerText();
      check('confirm shows 6 shots, frame, filter, and print size', summary.includes('Pesta Warna') && summary.includes('Hitam & Putih') && summary.includes('6 foto') && summary.includes('1200 × 1800 px'));

      const confirmBefore = await previewPixel(page, FW, FH, xLeft, yMid, 'Hasil akhir bingkai');
      const mirrorSwitch = page.getByRole('switch', { name: /^Cermin:/ });
      await mirrorSwitch.click();
      await page.waitForTimeout(250);
      await waitPreview(page, 'Hasil akhir bingkai');
      const confirmOff = await previewPixel(page, FW, FH, xLeft, yMid, 'Hasil akhir bingkai');
      check('mirror toggle flips which side is lighter in the B&W preview', confirmBefore.data[0] < confirmOff.data[0], `mirrored=${confirmBefore.data[0]} unmirrored=${confirmOff.data[0]}`);
      check('mirror toggle updates the summary label', (await mirrorSwitch.innerText()).includes('Nonaktif'));
      await mirrorSwitch.click();
      await page.waitForTimeout(250);
      await waitPreview(page, 'Hasil akhir bingkai');
      const confirmBack = await previewPixel(page, FW, FH, xLeft, yMid, 'Hasil akhir bingkai');
      check('mirror can be switched back on (default)', confirmBack.data[0] === confirmBefore.data[0] && (await mirrorSwitch.innerText()).includes('Aktif (foto dicerminkan)'));

      // Download
      await page.getByRole('button', { name: 'Setuju, lanjut unduh', exact: true }).click();
      await waitHeading(page, 'Foto siap diunduh!');
      await page.getByText('Semua file siap diunduh.', { exact: true }).waitFor({ state: 'visible', timeout: 60000 });
      await page.waitForTimeout(300);
      await shot(page, '12-download-desktop');

      const rawCards = await page.locator('section[aria-labelledby="download-raw-title"] article').count();
      const filteredCards = await page.locator('section[aria-labelledby="download-filtered-title"] article').count();
      check('download step lists 6 raw files and 6 filtered files', rawCards === 6 && filteredCards === 6, `raw=${rawCards} filtered=${filteredCards}`);
      check('download step shows framed print at 1200 × 1800 px', (await page.locator('section[aria-labelledby="download-framed-title"]').innerText()).includes('1200 × 1800 px'));

      const rawName = await clickAndWaitDownload(page, page.getByRole('button', { name: 'Unduh raw/foto-1.jpg', exact: true }), path.join(DL_DESKTOP, 'raw-foto-1.jpg'));
      check('individual raw file downloads with its own name', rawName === 'raw-foto-1.jpg', rawName);
      const filtName = await clickAndWaitDownload(page, page.getByRole('button', { name: 'Unduh filtered/foto-1.jpg', exact: true }), path.join(DL_DESKTOP, 'filtered-foto-1.jpg'));
      check('individual filtered file downloads with its own name', filtName === 'filtered-foto-1.jpg', filtName);
      const framedName = await clickAndWaitDownload(page, page.getByRole('button', { name: 'Unduh framed/cetak-classic-memphis-6.png', exact: true }), path.join(DL_DESKTOP, 'framed-cetak.png'));
      check('individual framed PNG downloads with its own name', framedName === 'framed-cetak-classic-memphis-6.png', framedName);
      const zipName = await clickAndWaitDownload(page, page.getByRole('button', { name: 'Unduh semua (.zip)', exact: true }), path.join(DL_DESKTOP, 'all.zip'));
      check('ZIP download name is set', zipName === 'ceria-booth-classic-memphis-6.zip', zipName);

      // Start over
      const startOverBtn = page.getByRole('button', { name: 'Mulai ulang', exact: true });
      await startOverBtn.click();
      const soDialog = page.getByRole('dialog');
      await soDialog.waitFor({ state: 'visible' });
      check('start over asks for confirmation', (await soDialog.innerText()).includes('Semua foto di memori akan dihapus'));
      await soDialog.getByRole('button', { name: 'Belum, kembali', exact: true }).click();
      await soDialog.waitFor({ state: 'hidden' });
      await startOverBtn.click();
      await soDialog.waitFor({ state: 'visible' });
      await soDialog.getByRole('button', { name: 'Ya, hapus dan mulai ulang', exact: true }).click();
      await waitHeading(page, 'Bikin sesi photobox seru di browsermu');
      check('start over returns to the welcome page with photos cleared', (await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).isVisible()) && (await page.locator('text=tersimpan').count()) === 0);
      await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).click();
      await waitHeading(page, 'Pilih bingkai favoritmu');
      check('after start over the gallery is back on step 1 with the default frame', (await page.getByRole('button', { name: 'Pilih bingkai Strip Retro, 4 foto', exact: true }).getAttribute('aria-pressed')) === 'true' && (await page.locator('[aria-current="step"]').innerText()).trim() === '1');

      // Network / privacy
      const nonGet = requests.filter((r) => r.method !== 'GET');
      const external = requests.filter((r) => !r.url.startsWith(BASE) && !r.url.startsWith('data:') && !r.url.startsWith('blob:'));
      check('no uploads or external network requests happened', nonGet.length === 0 && external.length === 0, `nonGET=${nonGet.length} external=${external.length}`);
    } catch (error) {
      check('desktop flow completed without throwing', false, String(error && error.stack ? error.stack : error));
      await shot(page, '99-desktop-failure');
      exitCode = 1;
    }
    await context.close();
  }

  /* ================================================================ */
  /* 2. Exported file checks                                          */
  /* ================================================================ */
  console.log('\n=== Exported files ===');
  try {
    const rawPath = path.join(DL_DESKTOP, 'raw-foto-1.jpg');
    if (statSync(rawPath).size > 0) {
      const rawMeta = await sharp(rawPath).metadata();
      const rawPix = async (rx, ry) => sharp(rawPath).extract({ left: Math.round(rawMeta.width * rx), top: Math.round(rawMeta.height * ry), width: 1, height: 1 }).raw().toBuffer();
      const rawLeft = await rawPix(0.25, 0.5);
      const rawRight = await rawPix(0.75, 0.5);
      // Shots 1–4 were taken on Strip Retro (3:2 slots) before switching frames, so they are 1080×720.
      check('raw JPEG dimensions match the slot aspect and camera resolution', rawMeta.width === 1080 && rawMeta.height === 720, `${rawMeta.width}x${rawMeta.height}`);
      check('raw export is mirrored by default (blue-ish left, coral-ish right)', rawLeft[2] > rawLeft[0] + 40 && rawRight[0] > rawRight[2] + 40, `left=${[...rawLeft]} right=${[...rawRight]}`);

      const filtPath = path.join(DL_DESKTOP, 'filtered-foto-1.jpg');
      const filtMeta = await sharp(filtPath).metadata();
      const filtPix = async (rx, ry) => sharp(filtPath).extract({ left: Math.round(filtMeta.width * rx), top: Math.round(filtMeta.height * ry), width: 1, height: 1 }).raw().toBuffer();
      const fLeft = await filtPix(0.25, 0.5);
      const fRight = await filtPix(0.75, 0.5);
      const fGrayL = Math.max(...fLeft) - Math.min(...fLeft);
      const fGrayR = Math.max(...fRight) - Math.min(...fRight);
      check('filtered export has the same dimensions and greyscale pixels', filtMeta.width === rawMeta.width && filtMeta.height === rawMeta.height && fGrayL <= 4 && fGrayR <= 4, `left=${[...fLeft]} right=${[...fRight]}`);
      check('filtered export follows the mirrored orientation', fLeft[0] < fRight[0], `${fLeft[0]} < ${fRight[0]}`);

      const framedPath = path.join(DL_DESKTOP, 'framed-cetak.png');
      const framedMeta = await sharp(framedPath).metadata();
      check('framed PNG is exported at 1200 × 1800 px', framedMeta.width === 1200 && framedMeta.height === 1800 && framedMeta.format === 'png', `${framedMeta.width}x${framedMeta.height} ${framedMeta.format}`);
      const framePix = async (fx, fy) => sharp(framedPath).extract({ left: fx, top: fy, width: 1, height: 1 }).raw().toBuffer();
      const ov = await framePix(1062, 70);
      const sl = await framePix(203, 425);
      const sr = await framePix(457, 425);
      check('framed export keeps overlay colours (yellow badge not tinted)', ov[0] > 220 && ov[1] > 170 && ov[2] < 100, `overlay=${[...ov]}`);
      const slRgb = sl.slice(0, 3);
      const srRgb = sr.slice(0, 3);
      check('framed export applies mirror and B&W inside photo slots', Math.max(...slRgb) - Math.min(...slRgb) <= 3 && Math.max(...srRgb) - Math.min(...srRgb) <= 3 && slRgb[0] < srRgb[0], `slotL=${[...sl]} slotR=${[...sr]}`);

      const zip = await JSZip.loadAsync(readFileSync(path.join(DL_DESKTOP, 'all.zip')));
      const names = Object.keys(zip.files);
      const expected = ['framed/cetak-classic-memphis-6.png'];
      for (let n = 1; n <= 6; n += 1) expected.push(`raw/foto-${n}.jpg`, `filtered/foto-${n}.jpg`);
      check('ZIP contains raw/, filtered/, and framed/ with all files', ['raw/', 'filtered/', 'framed/'].every((d) => names.includes(d)) && expected.every((name) => names.includes(name)) && zip.files['raw/foto-1.jpg'] !== undefined, `${names.length} entries`);
      check('ZIP raw/foto-1.jpg is a real JPEG', (await zip.files['raw/foto-1.jpg'].async('nodebuffer')).subarray(0, 2).toString('hex') === 'ffd8', '');
    } else {
      check('download files exist', false, 'raw-foto-1.jpg missing');
    }
  } catch (error) {
    check('file inspection completed', false, String(error));
    exitCode = 1;
  }

  /* ================================================================ */
  /* 3. Mobile flow (390×844, touch)                                  */
  /* ================================================================ */
  console.log('\n=== Mobile flow (390×844) ===');
  {
    const context = await scenarioContext({
      viewport: { width: 390, height: 844 },
      screen: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      acceptDownloads: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    });
    const page = await newPage(context);
    try {
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await waitHeading(page, 'Bikin sesi photobox seru di browsermu');
      let ov = await overflowInfo(page);
      check('mobile welcome page has no horizontal overflow', ov.sw <= ov.iw, `scrollWidth=${ov.sw} innerWidth=${ov.iw}`);
      check('mobile welcome page does not ask for camera permission', await page.evaluate(() => window.__gumCalls.length === 0));
      const welcomeCta = await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).boundingBox();
      check('mobile welcome button has a large touch target', welcomeCta && welcomeCta.height >= 44, `height=${welcomeCta?.height}`);
      await shot(page, '19-mobile-welcome');
      await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).tap();
      await waitHeading(page, 'Pilih bingkai favoritmu');
      await page.waitForFunction(() => document.querySelectorAll('img[alt^="Pratinjau bingkai"]').length === 6, null, { timeout: 15000 });
      ov = await overflowInfo(page);
      check('mobile gallery has no horizontal overflow', ov.sw <= ov.iw, `scrollWidth=${ov.sw} innerWidth=${ov.iw}`);
      check('mobile gallery does not ask for camera permission', await page.evaluate(() => window.__gumCalls.length === 0));
      check('beforeunload is not blocked while no photos exist', (await beforeUnloadPrevented(page)) === false);
      const cols = await page.evaluate(() => getComputedStyle(document.querySelector('section .grid')).gridTemplateColumns.split(' ').length);
      check('mobile gallery uses a 2-column grid', cols === 2, `columns=${cols}`);
      const cta = await page.getByRole('button', { name: 'Lanjut ke kamera' }).boundingBox();
      check('mobile primary button has a large touch target', cta && cta.height >= 44, `height=${cta?.height}`);
      await shot(page, '20-mobile-gallery');

      // Camera
      await page.getByRole('button', { name: 'Lanjut ke kamera' }).tap();
      await waitShutter(page, 'Ambil foto 1');
      const gumCalls = await page.evaluate(() => window.__gumCalls.length);
      check('camera permission is requested only on the camera step', gumCalls === 1, `calls=${gumCalls}`);
      let vs = await videoState(page);
      check('mobile camera preview attaches the stream at full resolution', vs.exists && !vs.hiddenClass && vs.hasStream && vs.width === 1280 && vs.height === 720, JSON.stringify(vs));
      ov = await overflowInfo(page);
      check('mobile camera step has no horizontal overflow', ov.sw <= ov.iw, `scrollWidth=${ov.sw} innerWidth=${ov.iw}`);
      await shot(page, '21-mobile-camera-ready');

      // Four manual shots
      for (const n of [1, 2, 3, 4]) {
        await page.getByRole('button', { name: `Ambil foto ${n}`, exact: true }).tap();
        if (n === 1) {
          await page.waitForTimeout(450);
          check('mobile countdown overlay is visible before capture', await page.evaluate(() => {
            const el = [...document.querySelectorAll('[aria-hidden="true"]')].find((e) => /^[1-3]$/.test(e.textContent.trim()));
            return !!el;
          }));
          await page.locator('.flash-layer').waitFor({ state: 'attached', timeout: 6000 });
          check('screen flash layer is shown on mobile capture', (await page.locator('.flash-layer').count()) === 1);
          await waitHeading(page, 'Foto 2 dari 4');
          check('beforeunload is blocked once photos are kept in memory', (await beforeUnloadPrevented(page)) === true);
          await shot(page, '22-mobile-camera-progress');
        } else if (n < 4) {
          await waitShutter(page, `Ambil foto ${n + 1}`, 15000);
        } else {
          await waitShutter(page, 'Lanjut pilih filter', 15000);
        }
      }
      check('mobile manual capture fills all 4 slots', (await page.locator('button[aria-label^="Ulangi foto"]').count()) === 4);

      const tracksEnded = async () =>
        page.evaluate(() => {
          const tracks = window.__streams.flatMap((s) => s.getTracks());
          return tracks.length > 0 && tracks.every((t) => t.readyState === 'ended');
        });

      // Filter
      await page.getByRole('button', { name: 'Lanjut pilih filter', exact: true }).tap();
      await waitHeading(page, 'Beri sentuhan akhir');
      await waitPreview(page, 'Pratinjau bingkai');
      check('all camera tracks are stopped after leaving the camera step', await tracksEnded());
      ov = await overflowInfo(page);
      check('mobile filter step has no horizontal overflow', ov.sw <= ov.iw, `scrollWidth=${ov.sw} innerWidth=${ov.iw}`);
      await shot(page, '23-mobile-filter');

      await page.getByRole('button', { name: 'Terapkan filter Hangat', exact: true }).tap();
      await page.waitForTimeout(250);
      await waitPreview(page, 'Pratinjau bingkai');
      check('filter choices are shown with tap targets', (await page.locator('button[aria-label^="Terapkan filter"]').count()) === 8);

      // Confirm
      await page.getByRole('button', { name: 'Lanjut ke konfirmasi', exact: true }).tap();
      await waitHeading(page, 'Cek hasil cetakmu');
      await waitPreview(page, 'Hasil akhir bingkai');
      ov = await overflowInfo(page);
      check('mobile confirm step has no horizontal overflow', ov.sw <= ov.iw, `scrollWidth=${ov.sw} innerWidth=${ov.iw}`);
      check('confirm step keeps the filter chosen on mobile', (await page.locator('dl').innerText()).includes('Hangat'));
      await shot(page, '24-mobile-confirm');

      // Download
      await page.getByRole('button', { name: 'Setuju, lanjut unduh', exact: true }).tap();
      await waitHeading(page, 'Foto siap diunduh!');
      await page.getByText('Semua file siap diunduh.', { exact: true }).waitFor({ state: 'visible', timeout: 60000 });
      await page.waitForTimeout(300);
      ov = await overflowInfo(page);
      check('mobile download step has no horizontal overflow', ov.sw <= ov.iw, `scrollWidth=${ov.sw} innerWidth=${ov.iw}`);
      await shot(page, '25-mobile-download');

      const mobileZipPath = path.join(DL_MOBILE, 'all.zip');
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 60000 }),
        page.getByRole('button', { name: 'Unduh semua (.zip)', exact: true }).tap(),
      ]);
      await download.saveAs(mobileZipPath);
      check('ZIP downloads on mobile with the frame id in its name', download.suggestedFilename() === 'ceria-booth-strip-retro-4.zip', download.suggestedFilename());
      const mobileZip = await JSZip.loadAsync(readFileSync(mobileZipPath));
      const mobileNames = Object.keys(mobileZip.files);
      check(
        'mobile ZIP contains 4 raw, 4 filtered, and 1 framed file',
        mobileNames.includes('raw/foto-4.jpg') && mobileNames.includes('filtered/foto-4.jpg') && mobileNames.includes('framed/cetak-strip-retro-4.png') && mobileNames.filter((n) => n.startsWith('raw/foto-')).length === 4 && mobileNames.filter((n) => n.startsWith('filtered/foto-')).length === 4,
        `${mobileNames.length} entries`,
      );
      const framedBuf = await mobileZip.files['framed/cetak-strip-retro-4.png'].async('nodebuffer');
      const framedMeta = await sharp(framedBuf).metadata();
      check('mobile framed print is 600 × 1800 px at 300 DPI size', framedMeta.width === 600 && framedMeta.height === 1800, `${framedMeta.width}x${framedMeta.height}`);

      // Start over
      await page.getByRole('button', { name: 'Mulai ulang', exact: true }).tap();
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ state: 'visible' });
      await dialog.getByRole('button', { name: 'Ya, hapus dan mulai ulang', exact: true }).tap();
      await waitHeading(page, 'Bikin sesi photobox seru di browsermu');
      check('mobile start over clears photos and removes the beforeunload guard', (await beforeUnloadPrevented(page)) === false);
    } catch (error) {
      check('mobile flow completed without throwing', false, String(error && error.stack ? error.stack : error));
      await shot(page, '98-mobile-failure');
      exitCode = 1;
    }
    await context.close();
  }

  /* ================================================================ */
  /* 4. Camera error states and switching                             */
  /* ================================================================ */
  console.log('\n=== Camera errors, retry, and switching ===');

  async function expectErrorPanel(name, expectedTitle, { initScript, contextOptions, mode, testBack } = {}) {
    let context;
    try {
      context = await scenarioContext({ viewport: { width: 1280, height: 900 }, ...contextOptions }, initScript);
      const page = await newPage(context);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).click();
      await waitHeading(page, 'Pilih bingkai favoritmu');
      if (mode) await page.evaluate((m) => { window.__gumMode = m; }, mode);
      await page.getByRole('button', { name: 'Lanjut ke kamera' }).click();
      await page.getByRole('heading', { name: expectedTitle, exact: true }).waitFor({ state: 'visible', timeout: 10000 });
      const panelText = await page.locator('main').innerText();
      check(`${name}: shows the right explanation and fix steps`, panelText.includes(expectedTitle) && /cara memperbaiki/i.test(panelText), panelText.replace(/\n+/g, ' | ').slice(0, 140));
      const vs = await videoState(page);
      check(`${name}: live preview is hidden`, vs.exists ? vs.hiddenClass && !vs.hasStream : true, JSON.stringify(vs));
      if (testBack) {
        await page.getByRole('button', { name: 'Kembali pilih bingkai', exact: true }).click();
        await waitHeading(page, 'Pilih bingkai favoritmu');
        check(`${name}: back button returns to the gallery`, true);
      }
    } catch (error) {
      check(`${name}: scenario completed`, false, String(error && error.message ? error.message : error));
      exitCode = 1;
    } finally {
      await context?.close().catch(() => undefined);
    }
  }

  await expectErrorPanel('permission denied', 'Izin kamera ditolak', { mode: 'deny' });
  await expectErrorPanel('no camera', 'Kamera tidak ditemukan', { mode: 'notfound', testBack: true });
  await expectErrorPanel('camera busy', 'Kamera sedang dipakai aplikasi lain', { mode: 'busy' });
  await expectErrorPanel('unknown error', 'Kamera gagal dibuka', { mode: 'unknown' });
  await expectErrorPanel('unsupported browser', 'Browser ini belum mendukung kamera', {
    initScript: () => {
      Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    },
  });
  await expectErrorPanel('insecure context', 'Kamera butuh koneksi aman (HTTPS)', {
    initScript: () => {
      Object.defineProperty(window, 'isSecureContext', { get: () => false, configurable: true });
    },
  });
  await expectErrorPanel('in-app browser', 'Buka halaman ini di browser utama', {
    contextOptions: {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 320.0.0.0 Android',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    },
  });

  // Retry after permission denial recovers and re-attaches the video element.
  try {
    const context = await scenarioContext({ viewport: { width: 1280, height: 900 } });
    const page = await newPage(context);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).click();
    await waitHeading(page, 'Pilih bingkai favoritmu');
    await page.evaluate(() => { window.__gumMode = 'deny'; });
    await page.getByRole('button', { name: 'Lanjut ke kamera' }).click();
    await page.getByRole('heading', { name: 'Izin kamera ditolak', exact: true }).waitFor({ state: 'visible' });
    await page.evaluate(() => { window.__gumMode = 'ok'; });
    await page.getByRole('button', { name: 'Coba lagi', exact: true }).click();
    await waitShutter(page, 'Ambil foto 1');
    const vs = await videoState(page);
    const calls = await page.evaluate(() => window.__gumCalls.length);
    check('retry after denial asks for the camera again', calls === 2, `calls=${calls}`);
    check('retry re-attaches the stream to the new video element', vs.exists && !vs.hiddenClass && vs.hasStream && vs.width === 1280 && vs.height === 720 && vs.readyState >= 2, JSON.stringify(vs));
    await context.close();
  } catch (error) {
    check('retry after denial scenario completed', false, String(error && error.message ? error.message : error));
    exitCode = 1;
  }

  // Ended camera track shows an error; retry recovers.
  try {
    const context = await scenarioContext({ viewport: { width: 1280, height: 900 } });
    const page = await newPage(context);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).click();
    await waitHeading(page, 'Pilih bingkai favoritmu');
    await page.getByRole('button', { name: 'Lanjut ke kamera' }).click();
    await waitShutter(page, 'Ambil foto 1');
    await page.evaluate(() => {
      window.__streams[0].getVideoTracks()[0].dispatchEvent(new Event('ended'));
    });
    await page.getByRole('heading', { name: 'Kamera gagal dibuka', exact: true }).waitFor({ state: 'visible', timeout: 5000 });
    const text = await page.locator('main').innerText();
    check('ended camera track shows the disconnect message', text.includes('Kamera terputus') && text.includes('Coba lagi'), text.replace(/\n+/g, ' | ').slice(0, 120));
    check('ended camera releases the old stream', await page.evaluate(() => window.__streams[0].getTracks().every((t) => t.readyState === 'ended')));
    await page.getByRole('button', { name: 'Coba lagi', exact: true }).click();
    await waitShutter(page, 'Ambil foto 1');
    const vs = await videoState(page);
    check('retry after disconnect re-attaches a fresh stream', (await page.evaluate(() => window.__streams.length === 2)) && vs.exists && !vs.hiddenClass && vs.hasStream && vs.width === 1280, JSON.stringify(vs));
    await context.close();
  } catch (error) {
    check('track ended scenario completed', false, String(error && error.stack ? error.stack : error));
    exitCode = 1;
  }

  // Camera switch: failure keeps the old camera, success stops the old track.
  try {
    const context = await scenarioContext(
      { viewport: { width: 1280, height: 900 } },
      () => {
        window.__twoCams = true;
        window.__gumMode = 'switch-fail-once';
      },
    );
    const page = await newPage(context);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Mulai, pilih bingkai', exact: true }).click();
    await waitHeading(page, 'Pilih bingkai favoritmu');
    await page.getByRole('button', { name: 'Lanjut ke kamera' }).click();
    await waitShutter(page, 'Ambil foto 1');
    const select = page.locator('select');
    await select.waitFor({ state: 'visible', timeout: 8000 });
    const optionLabels = await select.locator('option').allInnerTexts();
    check('camera selector lists both cameras', optionLabels.length === 2 && optionLabels.join('|').includes('Kamera Depan') && optionLabels.join('|').includes('Kamera Belakang'), optionLabels.join(' | '));

    await select.selectOption('cam-b');
    const alert = page.getByRole('alert').filter({ hasText: 'Tidak bisa mengganti kamera' });
    await alert.waitFor({ state: 'visible', timeout: 8000 });
    const alertText = await alert.innerText();
    const dismissCount = await alert.getByRole('button', { name: 'Tutup pesan' }).count();
    check('failed switch explains the problem in a dismissible banner', alertText.includes('Kamera sedang dipakai aplikasi lain') && dismissCount === 1, `dismiss=${dismissCount}`);
    await waitShutter(page, 'Ambil foto 1');
    const vsAfterFail = await videoState(page);
    check('failed switch keeps the old camera working', vsAfterFail.hasStream && vsAfterFail.width === 1280 && (await page.evaluate(() => window.__streams[0].getTracks().every((t) => t.readyState === 'live'))), JSON.stringify(vsAfterFail));

    await select.selectOption('cam-b');
    await page.waitForFunction(() => window.__streams.length === 2, null, { timeout: 10000 });
    await waitShutter(page, 'Ambil foto 1');
    const calls = await page.evaluate(() => window.__gumCalls.map((c) => c.video?.deviceId?.exact ?? null));
    check('successful switch requests the chosen camera', calls[calls.length - 1] === 'cam-b', JSON.stringify(calls));
    check('successful switch stops the previous stream', await page.evaluate(() => window.__streams[0].getTracks().every((t) => t.readyState === 'ended') && window.__streams[1].getVideoTracks().every((t) => t.readyState === 'live')));
    const alertGone = await page.getByRole('alert').filter({ hasText: 'Tidak bisa mengganti kamera' }).count();
    check('switching clears the previous error banner', alertGone === 0, `alerts=${alertGone}`);
    const vsAfterSwitch = await videoState(page);
    check('new camera preview is attached and playing', vsAfterSwitch.exists && !vsAfterSwitch.hiddenClass && vsAfterSwitch.hasStream && vsAfterSwitch.width === 1280, JSON.stringify(vsAfterSwitch));

    await page.getByRole('button', { name: 'Ganti bingkai', exact: true }).click();
    await waitHeading(page, 'Pilih bingkai favoritmu');
    check('leaving the camera stops all switched-camera tracks', await page.evaluate(() => window.__streams.flatMap((s) => s.getTracks()).every((t) => t.readyState === 'ended')));
    await context.close();
  } catch (error) {
    check('camera switch scenario completed', false, String(error && error.stack ? error.stack : error));
    exitCode = 1;
  }

  check('no browser console errors or uncaught exceptions', consoleIssues.length === 0, consoleIssues.join(' || ').slice(0, 400));
} catch (error) {
  check('verification completed', false, String(error && error.stack ? error.stack : error));
  exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
  if (server) {
    server.kill();
  }
  rmSync(tmpDir, { recursive: true, force: true });
}

finish(exitCode);

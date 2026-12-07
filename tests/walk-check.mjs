// Vérification dans Chromium du déplacement dans la pièce (relief) : clavier, pavé tactile, limites
// (1 m autour du point de prise de vue, pas à travers le décor), retour au point de prise de vue,
// travelling vers la photo suivante, pas de déplacement sans relief.
// Usage : node tests/walk-check.mjs [dossier-captures]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { serve } from './serve.mjs';
import { syntheticRoom } from './synthetic-room.mjs';

const require = createRequire(import.meta.url);
const { chromium } = await import('playwright').catch(() => require('playwright'));
const shots = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'photosphere-walk-'));
fs.mkdirSync(shots, { recursive: true });
const server = await serve(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failures = 0;
const check = (cond, msg) => {
  console.log((cond ? '  ✔ ' : '  ✘ ') + msg);
  if (!cond) failures++;
};
const db = (fn, arg) => page.evaluate(async ({ fn, arg }) => new Function('db', 'arg', `return (${fn})(db, arg)`)(await import('./src/db.js'), arg), { fn: fn.toString(), arg });
const ds = (k) => page.evaluate((k) => document.querySelector('.ps-player') && document.querySelector('.ps-player').dataset[k], k);

async function roomJpeg(name, opt) {
  const room = syntheticRoom({ w: 1024, h: 512, ceil: 0.7, rot: 0, ...opt });
  const rgb = Buffer.alloc(room.w * room.h * 3);
  for (let r = 0; r < room.h; r++) for (let c = 0; c < room.w; c++) {
    const s = ((room.h - 1 - r) * room.w + c) * 4, d = (r * room.w + c) * 3;
    rgb[d] = room.px[s];
    rgb[d + 1] = room.px[s + 1] * 0.92;
    rgb[d + 2] = room.px[s + 2] * 0.85;
  }
  const b64 = await page.evaluate(async ({ b64, w, h }) => {
    const bin = atob(b64);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const img = g.createImageData(w, h);
    for (let i = 0, j = 0; i < w * h; i++, j += 3) img.data.set([bin.charCodeAt(j), bin.charCodeAt(j + 1), bin.charCodeAt(j + 2), 255], i * 4);
    g.putImageData(img, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const u = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return btoa(s);
  }, { b64: rgb.toString('base64'), w: room.w, h: room.h });
  const file = path.join(shots, name);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return file;
}

const walkM = async () => (await ds('walk') || '0,0,0').split(',').map(Number);
const len = (v) => Math.hypot(...v);
const shot = () => page.locator('.ps-canvas').screenshot();

try {
  await page.goto(base);
  await page.evaluate(async () => (await import('./src/db.js')).putSetting('app', { outWidth: 2048, quality: 85 }));
  await page.reload();
  const files = [
    await roomJpeg('360_0001 salon 1.jpg', { x0: -2, x1: 3, z0: -1.6, z1: 4 }),
    await roomJpeg('360_0002 salon 2.jpg', { x0: -3, x1: 2, z0: -2.6, z1: 3, seed: 7 }),
  ];
  await page.locator('input[type=file][accept^="image"]').setInputFiles(files);
  await page.waitForFunction(() => document.querySelectorAll('.badge.ok').length === 2, null, { timeout: 300000 });
  // Relief de synthèse sur salon 1 : murs à 2 hauteurs d'objectif (3,2 m), sauf un meuble proche droit devant
  // (nord, 0,6 hauteur, ≈ 1 m) ; lien vers salon 2 à l'est, à 5 m sur le plan.
  const ids = await db(async (db) => {
    const { encodeDepth, reliefKey } = await import('./src/depth.js');
    const ps = await db.listPhotos();
    const by = Object.fromEntries(ps.map((p) => [p.fileName.split(' ')[0], p]));
    const [a, b] = [by['360_0001'], by['360_0002']];
    const w = 512, h = 256, depth = new Float32Array(w * h);
    for (let r = 0; r < h; r++) for (let x = 0; x < w; x++) {
      const lon = ((x + 0.5) / w - 0.5) * 360, lat = 90 - ((r + 0.5) / h) * 180;
      depth[r * w + x] = Math.abs(lon) < 25 && lat < 10 && lat > -40 ? 0.6 : 2;
    }
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    cv.getContext('2d').putImageData(new ImageData(encodeDepth(depth), w, h), 0, 0);
    await db.putBlob(a.id + ':depth', await new Promise((r) => cv.toBlob(r, 'image/png')));
    await db.putPhoto({ ...a, mapPlaced: true, mapPos: { x: 0, y: 0 }, relief: { kind: 'ai', h: 1.6, key: reliefKey(a.params) }, hotspots: [{ id: 'h1', target: b.id, yaw: 90, pitch: 0, label: '' }] });
    await db.putPhoto({ ...b, mapPlaced: true, mapPos: { x: 250, y: 0 }, hotspots: [{ id: 'h3', target: a.id, yaw: -90, pitch: 0, label: '' }] });
    return { a: a.id, b: b.id };
  });

  await page.goto(base + '#/view/' + ids.a);
  await page.waitForSelector('.ps-player canvas');
  await page.waitForFunction(() => document.querySelector('.ps-walk') && !document.querySelector('.ps-walk').hidden, null, { timeout: 15000 });
  check(true, 'pavé de déplacement affiché (photo avec relief)');
  await page.waitForTimeout(600);
  const img0 = await shot();

  // Clavier : Z tenue → on avance, à l'horizontale, dans la direction regardée.
  await page.keyboard.down('z');
  await page.waitForTimeout(500);
  await page.keyboard.up('z');
  await page.waitForTimeout(300);
  const w1 = await walkM();
  const img1 = await shot();
  check(len(w1) > 0.2 && len(w1) < 0.62 && Math.abs(w1[1]) < 0.01, `Z : on avance (${w1.join(', ')} m)`);
  check(!img0.equals(img1), 'la vue change quand on avance (le relief recalcule la vue depuis la nouvelle position)');
  await page.screenshot({ path: path.join(shots, '01-avance.png') });

  // Longtemps vers le meuble proche (≈ 1 m) : on s'arrête avant de le traverser.
  await page.keyboard.down('z');
  await page.waitForTimeout(2500);
  await page.keyboard.up('z');
  const w2 = await walkM();
  check(len(w2) > 0.45 && len(w2) < 0.7, `face au meuble proche (≈ 1 m) : arrêt avant de le traverser (${len(w2).toFixed(2)} m)`);

  // Retour au point de prise de vue.
  await page.click('.ps-walk [data-walk=home]');
  await page.waitForTimeout(700);
  check(len(await walkM()) < 0.01, 'bouton ⊙ : retour au point de prise de vue');

  // Pavé : ▶ tenu → pas de côté, jusqu'à 1 m au plus du point de prise de vue (mur à 3,2 m).
  const btn = await page.locator('.ps-walk [data-walk=r]').boundingBox();
  await page.mouse.move(btn.x + btn.width / 2, btn.y + btn.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(500);
  const w3 = await walkM();
  await page.waitForTimeout(2500);
  await page.mouse.up();
  await page.waitForTimeout(200);
  const w3b = await walkM();
  const fwd = [w1[0] / len(w1), 0, w1[2] / len(w1)];
  check(len(w3) > 0.2 && Math.abs(w3[0] * fwd[0] + w3[2] * fwd[2]) < 0.05, `pavé ▶ : pas de côté, perpendiculaire à la vue (${w3.join(', ')} m)`);
  check(len(w3b) > 0.95 && len(w3b) < 1.02, `limite : pas plus d’1 m du point de prise de vue (${len(w3b).toFixed(2)} m)`);
  await page.screenshot({ path: path.join(shots, '02-pas-de-cote.png') });
  await page.click('.ps-walk [data-walk=home]');
  await page.waitForTimeout(700);

  // Suivre le lien vers salon 2 : on avance d'abord vers lui (travelling), puis on y arrive au point de
  // prise de vue.
  const samples = [];
  await page.evaluate(() => [...document.querySelectorAll('.ps-label')][0].click());
  for (let k = 0; k < 20; k++) {
    samples.push(await walkM());
    await page.waitForTimeout(40);
  }
  await page.waitForFunction(() => /salon 2/.test(document.querySelector('.ps-title').textContent), null, { timeout: 15000 });
  await page.waitForTimeout(600);
  const maxEast = Math.max(...samples.map((v) => v[0]));
  check(maxEast > 0.5, `travelling : on avance vers la photo suivante avant de l’ouvrir (jusqu’à ${maxEast.toFixed(2)} m vers l’est)`);
  check(len(await walkM()) < 0.01 && (await page.locator('.ps-walk').isHidden()), 'arrivée au point de prise de vue de salon 2 ; sans relief, pas de pavé');
  await page.keyboard.down('z');
  await page.waitForTimeout(500);
  await page.keyboard.up('z');
  check(len(await walkM()) < 0.01, 'sans relief : pas de déplacement');

  // ---------- suivi par la caméra (ARCore), session WebXR « immersive-ar » simulée ----------
  {
    const p2 = await context.newPage();
    p2.on('pageerror', (e) => errors.push(e.message));
    await p2.addInitScript(() => {
      localStorage.setItem('ps-headset', JSON.stringify({ arTrack: true }));
      window.__arPos = { x: 0, y: 0, z: 0 };
      window.__arEmulated = false;
      const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      window.XRWebGLLayer = class {
        constructor() {
          this.framebuffer = null;
          this.framebufferWidth = 1280;
          this.framebufferHeight = 640;
        }
      };
      WebGL2RenderingContext.prototype.makeXRCompatible = () => Promise.resolve();
      WebGLRenderingContext.prototype.makeXRCompatible = () => Promise.resolve();
      const session = {
        listeners: {},
        renderState: {},
        updateRenderState(r) { this.renderState = r; },
        async requestReferenceSpace() { return {}; },
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
        requestAnimationFrame(cb) {
          return requestAnimationFrame((t) => cb(t, { getViewerPose: () => ({ emulatedPosition: window.__arEmulated, transform: { matrix: I, position: { ...window.__arPos } } }) }));
        },
        async end() { (this.listeners.end || []).forEach((f) => f()); },
      };
      window.__arSession = session;
      Object.defineProperty(navigator, 'xr', { configurable: true, value: { isSessionSupported: async (m) => m === 'immersive-ar', requestSession: async () => session } });
    });
    await p2.goto(base + '#/view/' + ids.a);
    await p2.waitForFunction(() => document.querySelector('.ps-walk') && !document.querySelector('.ps-walk').hidden, null, { timeout: 15000 });
    await p2.waitForTimeout(500);
    await p2.click('.ps-mode[data-mode=cardboard]');
    await p2.waitForFunction(() => document.querySelector('.ps-player').dataset.arTrack === 'ok', null, { timeout: 10000 });
    const dsp = (k) => p2.evaluate((k) => document.querySelector('.ps-player').dataset[k], k);
    // On avance de 40 cm et on se décale de 20 cm à droite (repère WebXR : -z devant, +x à droite).
    await p2.evaluate(() => (window.__arPos = { x: 0.2, y: 0, z: -0.4 }));
    await p2.waitForTimeout(600);
    const wa = (await dsp('walk')).split(',').map(Number);
    check(Math.abs(len(wa) - Math.hypot(0.2, 0.4)) < 0.03 && Math.abs(wa[1]) < 0.01, `caméra (ARCore) : la tête avance de 40 cm et se décale de 20 cm → déplacement dans la pièce (${wa.join(', ')} m)`);
    // Suivi perdu (position estimée) : on garde la dernière position connue.
    await p2.evaluate(() => {
      window.__arEmulated = true;
      window.__arPos = { x: 3, y: 0, z: 3 };
    });
    await p2.waitForTimeout(500);
    const wb = (await dsp('walk')).split(',').map(Number);
    check((await dsp('arTrack')) === 'lost' && Math.abs(len(wb) - len(wa)) < 0.01, 'caméra : suivi perdu → la position reste la dernière connue');
    await p2.evaluate(() => (window.__arEmulated = false));
    await p2.evaluate(() => window.__arSession.end());
    await p2.waitForTimeout(400);
    check((await dsp('arTrack')) === '', 'fin du suivi par la caméra : retour au casque habituel');
    await p2.close();
  }

  // ---------- fusion des photos d'une pièce : on circule de salon 1 à salon 2 ----------
  {
    await db(async (db, ids) => {
      const { reliefKey } = await import('./src/depth.js');
      const b = await db.getPhoto(ids.b);
      await db.putBlob(b.id + ':depth', await db.getBlob(ids.a + ':depth'));
      await db.putPhoto({ ...b, relief: { kind: 'ai', h: 1.6, key: reliefKey(b.params) } });
    }, ids);
    const p3 = await context.newPage();
    p3.on('pageerror', (e) => errors.push(e.message));
    const dsq = (k) => p3.evaluate((k) => document.querySelector('.ps-player').dataset[k], k);
    const wq = async () => ((await dsq('walk')) || '0,0,0').split(',').map(Number);
    await p3.goto(base + '#/view/' + ids.a);
    await p3.waitForFunction(() => document.querySelector('.ps-walk') && !document.querySelector('.ps-walk').hidden, null, { timeout: 15000 });
    await p3.waitForTimeout(500);
    // ▶ tenu : vers l'est, où a été prise salon 2 (5 m sur le plan).
    const bb = await p3.locator('.ps-walk [data-walk=r]').boundingBox();
    await p3.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await p3.mouse.down();
    let maxX = 0, mixSeen = 0, fusion = '';
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      await p3.waitForTimeout(150);
      const w = await wq();
      const title = await p3.textContent('.ps-title');
      if (/salon 1/.test(title)) maxX = Math.max(maxX, w[0]);
      mixSeen = Math.max(mixSeen, +((await dsq('fuseMix')) || 0));
      fusion = fusion || (await dsq('fusion')) || '';
      if (/salon 2/.test(title)) break;
    }
    await p3.waitForTimeout(300);
    await p3.mouse.up();
    const titleB = await p3.textContent('.ps-title');
    const wB = await wq();
    check(/salon 2/.test(fusion), `fusion : la photo voisine de la pièce est chargée en avançant vers elle (${fusion})`);
    check(maxX > 1.5, `fusion : on dépasse 1 m, dans le couloir entre les deux points de prise de vue (${maxX.toFixed(2)} m)`);
    check(mixSeen > 0.2, `fusion : les deux photos sont mélangées en chemin (part de la voisine jusqu’à ${mixSeen.toFixed(2)})`);
    check(/salon 2/.test(titleB) && (await dsq('swaps')) === '1' && wB[0] < -1 && wB[0] > -3.2, `passé le milieu, salon 2 devient la photo affichée, sans fondu, à la même position (${wB.join(', ')} m de son point de prise de vue)`);
    await p3.screenshot({ path: path.join(shots, '03-fusion.png') });
    // ◀ tenu : retour vers salon 1.
    const bl = await p3.locator('.ps-walk [data-walk=l]').boundingBox();
    await p3.mouse.move(bl.x + bl.width / 2, bl.y + bl.height / 2);
    await p3.mouse.down();
    const t1 = Date.now();
    while (Date.now() - t1 < 12000 && !/salon 1/.test(await p3.textContent('.ps-title'))) await p3.waitForTimeout(150);
    await p3.mouse.up();
    check(/salon 1/.test(await p3.textContent('.ps-title')) && (await dsq('swaps')) === '2', 'retour : salon 1 redevient la photo affichée');
    await p3.close();
  }
} catch (e) {
  failures++;
  console.error(e);
  await page.screenshot({ path: path.join(shots, 'erreur.png') }).catch(() => {});
}
check(errors.length === 0, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.join(' | ') : ''));
console.log(`Captures : ${shots}`);
await browser.close();
server.close();
process.exit(failures ? 1 : 0);

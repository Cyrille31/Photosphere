// Vérification dans Chromium des bibliothèques par dossier de travail : chaque dossier garde sa
// bibliothèque, rien n'est mélangé, on reprend là où l'on s'était arrêté, et l'espace d'un dossier peut
// être libéré. Le sélecteur de dossier est simulé par le stockage privé du navigateur.
// Usage : node tests/library-check.mjs [dossier-captures]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = await import('playwright').catch(() => require('playwright'));
const shots = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'photosphere-lib-'));
fs.mkdirSync(shots, { recursive: true });

const server = await serve(0);
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
let failures = 0;
const check = (cond, msg) => {
  console.log((cond ? '  ✔ ' : '  ✘ ') + msg);
  if (!cond) failures++;
};

// Dossier choisi : celui que le test indique dans sessionStorage (« photosA » par défaut).
await page.addInitScript(() => {
  window.showDirectoryPicker = async () =>
    (await navigator.storage.getDirectory()).getDirectoryHandle(sessionStorage.getItem('test-folder') || 'photosA', { create: true });
});

const readJson = (folder) =>
  page.evaluate(async (folder) => {
    try {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
      return JSON.parse(await (await (await dir.getFileHandle('photosphere.json')).getFile()).text());
    } catch (e) {
      return null;
    }
  }, folder);
const cards = () => page.evaluate(() => document.querySelectorAll('.card').length);
const pick = (folder) => page.evaluate((f) => sessionStorage.setItem('test-folder', f), folder);

try {
  await page.goto(base);
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for (const [folder, names] of [['photosA', ['SAM_0001.JPG', 'SAM_0002.JPG']], ['photosB', ['SAM_0101.JPG']]]) {
      const dir = await root.getDirectoryHandle(folder, { create: true });
      for (const name of names) {
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = 512;
        const g = c.getContext('2d');
        const hue = name.length * 37 + name.charCodeAt(7) * 13;
        for (let x = 0; x < 1024; x += 32) {
          g.fillStyle = `hsl(${hue + x / 8}, 70%, ${40 + (x % 64) / 4}%)`;
          g.fillRect(x, 0, 32, 512);
        }
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(blob);
        await w.close();
      }
    }
    const db = await import('./src/db.js');
    await db.putSetting('app', { outWidth: 2048, quality: 80 });
  });
  await page.reload();

  console.log('Premier dossier');
  await pick('photosA');
  await page.click('[data-act=workspace]');
  await page.click('[data-ws=link]');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 2, null, { timeout: 60000 });
  check(true, 'dossier A relié : 2 photos');
  // Visionneuse sur la 2e photo, vue tournée, puis retour à la bibliothèque (où est le bouton).
  const idA2 = await page.evaluate(async () => (await (await import('./src/db.js')).listPhotos()).find((p) => p.fileName === 'SAM_0002.JPG').id);
  // Conversions (et redressement automatique qui suit l'import) terminées.
  const allDone = () => page.waitForFunction(async () => (await (await import('./src/db.js')).listPhotos()).every((p) => p.status === 'done'), null, { timeout: 120000, polling: 500 });
  await allDone();
  await page.waitForTimeout(4000);
  await allDone();
  await page.evaluate((id) => (location.hash = '#/view/' + id), idA2);
  await page.waitForSelector('.ps-back', { timeout: 30000 });
  await page.waitForTimeout(800);
  // Vue tournée à la souris.
  await page.mouse.move(640, 400);
  await page.mouse.down();
  await page.mouse.move(400, 380, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await page.click('.ps-back');
  await page.waitForSelector('[data-act=switch]');

  console.log('Nouveau dossier');
  await page.click('[data-act=switch]');
  await page.waitForSelector('dialog [data-lib-new]');
  await page.screenshot({ path: path.join(shots, 'changer-dossier.png') });
  await pick('photosB');
  await page.click('dialog [data-lib-new]');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const jsonA = await readJson('photosA');
  const jsonB = await readJson('photosB');
  const rA = jsonA && jsonA.resume;
  check(jsonA && jsonA.photos.length === 2 && rA && rA.screen === 'viewer' && rA.file === 'SAM_0002.JPG' && rA.view && Math.abs(rA.view.yaw) > 0.05,
    `dossier A enregistré avant le changement, avec l'endroit où l'on s'est arrêté (${JSON.stringify(rA)})`);
  check(jsonB && jsonB.photos.length === 1 && jsonB.photos[0].file === 'SAM_0101.JPG', 'dossier B : sa seule photo, rien du dossier A');
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  check(dbs.filter((n) => /^photosphere-l(?!ibraries)/.test(n)).length === 1, `bibliothèque séparée pour B (${dbs.join(', ')})`);
  const app = await page.evaluate(async () => (await (await import('./src/db.js')).getSetting('app')) || {});
  check(app.outWidth === 2048, 'réglages de l’application repris dans la nouvelle bibliothèque');

  // Travail dans B : éditeur, onglet Liens, puis retour à la bibliothèque.
  const idB = await page.evaluate(async () => (await (await import('./src/db.js')).listPhotos())[0].id);
  await page.waitForFunction(async () => (await (await import('./src/db.js')).listPhotos()).every((p) => p.status === 'done'), null, { timeout: 120000, polling: 500 });
  await page.evaluate((id) => (location.hash = '#/edit/' + id), idB);
  await page.waitForSelector('[data-tab=links]', { timeout: 30000 });
  await page.click('[data-tab=links]');
  await page.waitForTimeout(300);
  await page.evaluate(() => (location.hash = '#/'));
  await page.waitForSelector('[data-act=switch]');

  console.log('Retour au dossier A');
  await page.click('[data-act=switch]');
  await page.waitForSelector('dialog [data-lib-open]');
  const rows = await page.$$eval('dialog .lib-row', (r) => r.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  check(rows.length === 2 && rows.some((r) => r.includes('photosA') && r.includes('visionneuse')) && rows.some((r) => r.includes('photosB') && r.includes('dossier en cours')), `liste des dossiers : ${rows.join(' | ')}`);
  await page.click('dialog .lib-row:has-text("photosA") [data-lib-open]');
  await page.waitForSelector('.ps-back', { timeout: 60000 });
  const hashA = await page.evaluate(() => location.hash);
  check(hashA === '#/view/' + idA2, `reprise du dossier A dans la visionneuse, sur la bonne photo (${hashA})`);
  await page.screenshot({ path: path.join(shots, 'reprise-A.png') });
  const nA = await page.evaluate(async () => (await (await import('./src/db.js')).listPhotos()).map((p) => p.status));
  check(nA.length === 2 && nA.every((x) => x === 'done'), `bibliothèque A intacte, photos déjà converties (${nA.join(', ')})`);
  const jsonB2 = await readJson('photosB');
  check(jsonB2 && jsonB2.photos.length === 1 && jsonB2.resume && jsonB2.resume.screen === 'editor' && jsonB2.resume.view && jsonB2.resume.view.tab === 'links',
    `dossier B : rien du dossier A, reprise notée (${JSON.stringify(jsonB2 && jsonB2.resume)})`);

  console.log('Libérer l’espace de B, puis y revenir');
  await page.click('.ps-back');
  await page.waitForSelector('[data-act=switch]');
  await page.click('[data-act=switch]');
  await page.waitForSelector('dialog [data-lib-free]');
  await page.click('dialog .lib-row:has-text("photosB") [data-lib-free]');
  await page.waitForTimeout(800);
  const dbs2 = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  check(!dbs2.some((n) => /^photosphere-l(?!ibraries)/.test(n)), `espace de B libéré (${dbs2.join(', ')})`);
  await page.click('dialog .lib-row:has-text("photosB") [data-lib-open]');
  await page.waitForFunction(() => /^#\/edit\//.test(location.hash), null, { timeout: 60000 });
  const nB = await page.evaluate(async () => (await (await import('./src/db.js')).listPhotos()).map((p) => p.fileName));
  check(nB.length === 1 && nB[0] === 'SAM_0101.JPG', 'B relu depuis son dossier (1 photo, à reconvertir)');
  await page.waitForSelector('[data-tab=links].active', { timeout: 30000 }).catch(() => {});
  const tab = await page.evaluate(() => (document.querySelector('[data-tab].active') || {}).dataset?.tab);
  check(tab === 'links', `reprise de B d'après photosphere.json : éditeur, onglet ${tab}`);
  await page.screenshot({ path: path.join(shots, 'reprise-B.png') });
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

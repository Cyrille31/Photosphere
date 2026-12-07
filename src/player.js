// Visionneuse plein écran : tactile, smartphone à bout de bras (gyroscope), casque VR (Cardboard / WebXR).
import { PanoRenderer } from './renderer.js';
import { ViewController, DEFAULT_HEADSET, HEADSET_PRESETS } from './controls.js';
import { DEG, vecDot, vecCross, vecNormalize, mat3Mul, mat3Apply, mat3Transpose, rotY, headingOf, dirFromLonLat, screenRoll } from './math.js';
import { reliefKey, loadDepthImage, loadImageBitmap, stereoComfort, depthAt, reliefMeters } from './depth.js';
import { createRecorder, scenarioAt, scenarioDuration, scenarioFor, scenarioFileKey } from './scenario.js';

const DWELL_MS = 1600;
// Les cibles des liens n'apparaissent qu'à l'approche de la souris (ou du regard) : pleinement
// visibles à moins de HOT_NEAR degrés, invisibles au-delà de HOT_FAR, avec un fondu dans le temps.
const HOT_NEAR = 10, HOT_FAR = 32, HOT_FADE_MS = 160;
const EYE_HALF_GAP = 0.032; // demi-écart des yeux (m)
const DEFAULT_CAMERA_HEIGHT = 1.6;
// En arrivant sur une photo, les cibles sont visibles mais ne s'ouvrent pas au regard pendant ce temps
// (pour ne pas repartir aussitôt vers une autre photo).
const ARRIVE_LOCK_MS = 1500;
const ROOM_COLORS = [
  [1.0, 0.8, 0.15], // jaune d'or
  [1.0, 0.4, 0.85], // rose
  [0.35, 1.0, 0.45], // vert
  [0.3, 0.85, 1.0], // bleu ciel
  [1.0, 0.45, 0.35], // corail
  [0.7, 0.55, 1.0], // mauve
  [0.75, 1.0, 0.2], // vert anis
  [1.0, 0.65, 0.2], // orange
];
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

function loadHeadsetSettings() {
  try {
    return { ...DEFAULT_HEADSET, ...JSON.parse(localStorage.getItem('ps-headset') || '{}') };
  } catch (e) {
    return { ...DEFAULT_HEADSET };
  }
}

function saveHeadsetSettings(h) {
  try {
    localStorage.setItem('ps-headset', JSON.stringify(h));
  } catch (e) {
    // stockage indisponible : réglage limité à la session
  }
}

// photos : [{ id, name, src, srcType, params, hotspots: [{ target, yaw, pitch, label }] }]
// photo.depthSrc : carte de profondeur (PNG, voir depth.js), photo.relief : { h, key }, photo.reliefKey :
// redressement de l'image affichée (la carte n'est utilisée que si elle lui correspond).
// onPlan(id) : ouvre le plan (bouton à côté de « Éditer »).
// onEdit(id, vue) : ouvre l'éditeur sur la photo affichée ; initialView : { yaw, pitch } en radians.
// photo.src (et depthSrc, depthBgSrc) : URL, Blob, ou fonction asynchrone qui les fournit (chargement à
// la demande d'un parcours partagé). onShow(photo) : appelé quand une photo est affichée (préchargement
// des photos liées). maxHalf : résolution maximale de chaque moitié d'image (haute définition).
// Nom affiché d'une photo : sans le numéro de prise de vue du début (« 360_0891 salon_1 2 » →
// « salon_1 2 ») ; une photo qui n'a que ce numéro le garde.
export function displayName(name) {
  const words = String(name || '').trim().split(/\s+/);
  if (words.length > 1 && /^(?:360_)?\d+$/i.test(words[0])) words.shift();
  return words.join(' ') || String(name || '');
}

// photo.roomKey : pièce de la photo (nom en minuscules, « #none » hors de toute pièce) : les flèches vers
// une autre pièce ont une autre couleur.
// scenarios : scénarios de visite (voir scenario.js) ; onScenarios(liste) : les enregistre ;
// scenarioLink(scénario) → Promise<lien à envoyer> ; autoScenario : scénario joué dès l'ouverture.
export function createPlayer(container, { photos, startId, onExit, onEdit, onPlan, title, initialView, onShow, maxHalf, scenarios = [], onScenarios, scenarioLink, autoScenario }) {
  const byId = new Map(photos.map((p) => [p.id, p]));
  const fileOf = (p) => p.fileName || p.file || p.id;
  const byFile = new Map(photos.map((p) => [scenarioFileKey(fileOf(p)), p]));
  const otherRoom = (a, b) => !!(a && b && a.roomKey && b.roomKey && a.roomKey !== b.roomKey);
  // Une couleur par pièce (la même partout dans la visite) : les liens vers une autre pièce, leur cible
  // et leur flèche en prennent la couleur ; ceux de la pièce où l'on est restent blancs.
  const roomColor = new Map([...new Set(photos.map((p) => p.roomKey).filter(Boolean))].sort().map((k, i) => [k, ROOM_COLORS[i % ROOM_COLORS.length]]));
  const root = el('div', 'ps-player');
  root.innerHTML = `
    <canvas class="ps-canvas"></canvas>
    <div class="ps-labels"></div>
    <div class="ps-cursor" hidden>
      <svg class="arrow" viewBox="-20 -14 40 28" width="40" height="28"><path d="M-14 -5 H4 V-12 L18 0 L4 12 V5 H-14 Z"/></svg>
      <svg class="enter" viewBox="-20 -20 40 40" width="40" height="40"><circle r="15"/><path d="M-6 -8 L6 0 L-6 8 Z"/></svg>
    </div>
    <div class="ps-eye-labels"><span></span><span></span></div>
    <div class="ps-fade"></div>
    <div class="ps-top">
      ${onExit ? '<button class="ps-btn ps-back" title="Retour">←</button>' : ''}
      <div class="ps-title"></div>
      ${onPlan ? '<button class="ps-btn ps-plan" title="Ouvrir le plan">🗺<span>Plan</span></button>' : ''}
      ${onEdit ? '<button class="ps-btn ps-edit" title="Redresser cette photo ou y ajouter des liens">✏<span>Éditer</span></button>' : ''}
      <button class="ps-btn ps-scn-btn" title="Scénarios : enregistrer un déplacement, le rejouer, l’envoyer">🎞<span>Scénarios</span></button>
      <button class="ps-btn ps-list-btn" title="Liste des photos">☰</button>
    </div>
    <div class="ps-scnbar" hidden><span class="ps-scn-text"></span><button class="ps-btn ps-scn-stop"></button></div>
    <div class="ps-video" hidden>
      <button class="ps-btn ps-video-play" title="Pause / lecture">⏸</button>
      <button class="ps-btn ps-video-stop" title="Arrêter la vidéo (retour à l’image)">⏹</button>
      <span class="ps-video-time"></span>
    </div>
    <div class="ps-walk" hidden title="Se déplacer dans la pièce (aussi : touches Z Q S D ou W A S D)">
      <button class="ps-btn" data-walk="f" title="Avancer">▲</button>
      <button class="ps-btn" data-walk="l" title="Pas de côté à gauche">◀</button>
      <button class="ps-btn ps-walk-home" data-walk="home" title="Revenir à l’endroit de la prise de vue">⊙</button>
      <button class="ps-btn" data-walk="r" title="Pas de côté à droite">▶</button>
      <button class="ps-btn" data-walk="b" title="Reculer">▼</button>
    </div>
    <div class="ps-bottom">
      <button class="ps-btn ps-mode" data-mode="touch" title="Déplacer la vue au doigt ou à la souris">👆<span>Tactile</span></button>
      <button class="ps-btn ps-mode" data-mode="gyro" title="Bouger le téléphone tenu à bout de bras">📱<span>Bout de bras</span></button>
      <button class="ps-btn ps-mode" data-mode="cardboard" title="Téléphone dans un casque VR (type Cardboard)">🥽<span>Casque VR</span></button>
      <button class="ps-btn ps-mode ps-xr" data-mode="xr" title="Mode WebXR natif" hidden>✨<span>WebXR</span></button>
      <button class="ps-btn ps-fs" title="Plein écran">⛶</button>
    </div>
    <button class="ps-btn ps-exit-vr" title="Quitter le casque">✕</button>
    <button class="ps-btn ps-vr-settings" title="Réglages du casque">⚙</button>
    <div class="ps-panel ps-list" hidden></div>
    <div class="ps-panel ps-scn" hidden></div>
    <div class="ps-panel ps-headset" hidden>
      <h3>Réglages du casque</h3>
      <label>Champ de vision par œil <output></output><input type="range" name="eyeFov" min="60" max="120" step="1"></label>
      <label>Correction des lentilles k1 <output></output><input type="range" name="k1" min="0" max="0.8" step="0.01"></label>
      <label>Correction des lentilles k2 <output></output><input type="range" name="k2" min="0" max="0.8" step="0.01"></label>
      <div class="ps-presets">
        <button class="ps-btn" data-preset="v1" title="k1 0,441 · k2 0,156">Cardboard v1</button>
        <button class="ps-btn" data-preset="v2" title="k1 0,34 · k2 0,55">Cardboard v2</button>
        <button class="ps-btn" data-preset="none">Sans correction</button>
      </div>
      <label>Écartement des centres des deux images <output></output><input type="range" name="sep" min="30" max="70" step="0.5"></label>
      <label>Relief (effet 3D, 0 = aucun) <output></output><input type="range" name="relief" min="0" max="2.5" step="0.1"></label>
      <label>Taille des cibles <output></output><input type="range" name="targetSize" min="1" max="5" step="0.1"></label>
      <label>Les cibles apparaissent quand le regard en est à moins de <output></output><input type="range" name="targetAppear" min="4" max="40" step="1"></label>
      <label class="ps-check"><input type="checkbox" name="swapEyes"> Inverser les images gauche et droite (relief vu en louchant, sans casque)</label>
      <div class="ps-ar" hidden>
        <label class="ps-check"><input type="checkbox" name="arTrack"> Suivi de la tête par la caméra (Android, ARCore) : la caméra arrière, qui dépasse du casque, donne la position réelle de la tête ; on se déplace dans la pièce en bougeant vraiment</label>
        <button class="ps-btn ps-ar-start">📷 Lancer le suivi par la caméra</button>
      </div>
      <p class="ps-note">Lentilles : les lignes droites doivent rester droites jusqu’au bord. Écartement : chaque œil doit voir le point de visée au centre de sa lentille.</p>
      <div class="ps-presets">
        <button class="ps-btn" data-preset="reset">↺ RAZ (valeurs par défaut)</button>
        <button class="ps-btn ps-close-panel">Fermer</button>
      </div>
    </div>
    <div class="ps-toast" hidden></div>`;
  container.appendChild(root);

  const $ = (s) => root.querySelector(s);
  const canvas = $('.ps-canvas');
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const renderer = new PanoRenderer(canvas, {
    xr: true,
    maxHalf: maxHalf || (coarse ? 3072 : 4096),
    onLost: () => {
      toast('La carte graphique a interrompu l’affichage : rechargement…');
      setTimeout(() => location.reload(), 1500);
    },
  });
  let current = null;
  let dirty = true;
  let sel = -1;
  let dwellStart = 0;
  let dwell = 0;
  let xrSession = null;
  let wakeLock = null;
  let raf = 0;
  let disposed = false;

  const controller = new ViewController(canvas, renderer, {
    headset: loadHeadsetSettings(),
    onChange: () => (dirty = true),
    onTap: (x, y) => onTap(x, y),
  });

  function toast(msg, ms = 3500) {
    const t = $('.ps-toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.hidden = true), ms);
  }

  // Liens de la photo ; pour une vidéo pas encore lancée, en plus, le bouton « ▶ Vidéo » qui la lance.
  function hotspotsOf(photo) {
    const list = (photo.hotspots || []).filter((h) => byId.has(h.target));
    if (photo.video && !(videoOn && videoOn.photo === photo)) {
      const v = photo.video;
      for (const c of v.cues || (v.cue ? [v.cue] : [])) list.push({ video: true, yaw: c.yaw, pitch: c.pitch, label: '▶ Vidéo' });
    }
    return list;
  }

  // Taille d'une cible selon sa distance : par le relief (distance réelle de ce qu'elle désigne) s'il
  // est là, sinon par l'écart des deux photos sur le plan (h.dist, en mètres). 1 à 2,5 m ; plus petite
  // au-delà, en proportion (jusqu'à 45 %).
  const TARGET_REF_M = 2.5;
  function targetScale(photo, h) {
    const d = targetDist(photo, h);
    return d ? Math.min(1.15, Math.max(0.45, TARGET_REF_M / d)) : 1;
  }
  // Distance (m) de la cible : celle de l'endroit où l'autre photo a été prise (écart des deux photos sur
  // le plan, h.dist), comme si l'on voyait son appareil ; sans plan, celle du décor dans sa direction
  // (relief).
  function targetDist(photo, h) {
    if (h.dist > 0) return h.dist;
    const m = photo.depthMaps && hasRelief(photo) && reliefMeters(photo.relief);
    if (m) {
      const v = depthAt(photo.depthMaps.depth, dirFromLonLat(h.yaw * DEG, h.pitch * DEG)) * m;
      if (v > 0.2 && v < 200) return v;
    }
    return null;
  }
  // Par cible : { dist (m ou null), room (pièce où mène le lien, si c'en est une autre), color }.
  let hotInfo = [];
  let hotDepths = []; // distance de chaque cible (hauteurs d'objectif), 0 : inconnue
  function placeHotspots(photo) {
    hotInfo = hotspotsOf(photo).map((h) => {
      const t = byId.get(h.target);
      const room = !h.video && otherRoom(photo, t) ? t.roomKey : null;
      return { dist: targetDist(photo, h), room, color: room ? roomColor.get(room) : null };
    });
    root.dataset.hotOut = hotInfo.map((x) => (x.room ? 1 : 0)).join(','); // (lisible par les tests)
    root.dataset.hotRooms = hotInfo.map((x) => x.room || '').join(',');
    root.dataset.hotDist = hotInfo.map((x) => (x.dist ? x.dist.toFixed(2) : '')).join(',');
    // Avec le relief, la cible est dessinée à sa distance (en hauteurs d'objectif), là où se trouvait
    // l'appareil de l'autre photo, et non sur le décor (une porte, ou ce qu'on voit au travers).
    const m = photo.depthMaps && hasRelief(photo) && reliefMeters(photo.relief);
    const list = hotspotsOf(photo).map((h, i) => ({ ...h, scale: targetScale(photo, h), color: hotInfo[i].color, depth: m && hotInfo[i].dist ? hotInfo[i].dist / m : 0 }));
    hotDepths = list.map((h) => h.depth);
    renderer.setHotspots(list);
    updateWalkPad();
    root.dataset.hotScales = list.map((h) => h.scale.toFixed(2)).join(','); // (lisible par les tests)
  }

  // ---------- vidéos ----------
  // photo.video : { src (URL, Blob ou fonction), srcType, params, loop, autoplay }. Avant le lancement, la
  // photo affichée est l'image choisie de la vidéo (une photosphère comme les autres).
  let videoOn = null; // { photo, el }
  const videoBar = $('.ps-video');
  function refreshHotspots() {
    placeHotspots(current);
    hotAlpha = [];
    sel = -1;
    dwell = 0;
    buildLabels();
    dirty = true;
  }
  async function playVideo(photo = current) {
    if (!photo || !photo.video || (videoOn && videoOn.photo === photo)) return;
    stopVideo(false);
    const cfg = photo.video;
    const el = document.createElement('video');
    el.playsInline = true;
    el.loop = !!cfg.loop;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    videoOn = { photo, el };
    refreshHotspots();
    toast('Chargement de la vidéo…', 20000);
    try {
      let src = typeof cfg.src === 'function' ? await cfg.src() : cfg.src;
      if (src instanceof Blob) {
        el.dataset.url = src = URL.createObjectURL(src);
      }
      el.src = src;
      await new Promise((resolve, reject) => {
        el.addEventListener('loadeddata', resolve, { once: true });
        el.addEventListener('error', () => reject(new Error('vidéo illisible sur cet appareil (format ou codec non pris en charge)')), { once: true });
      });
      if (!videoOn || videoOn.el !== el) return;
      try {
        await el.play();
      } catch (e) {
        // Lecture avec le son refusée sans geste de l'utilisateur : on la lance sans le son.
        el.muted = true;
        await el.play();
      }
      if (!videoOn || videoOn.el !== el) return;
      renderer.startVideo(el, cfg.srcType || photo.srcType || 'fisheye', cfg.params || photo.params || {});
      $('.ps-toast').hidden = true;
      el.addEventListener('ended', () => {
        if (videoOn && videoOn.el === el) stopVideo();
      });
      videoBar.hidden = false;
      $('.ps-video-play').textContent = '⏸';
      root.dataset.video = 'playing';
      dirty = true;
    } catch (e) {
      toast('Vidéo : ' + e.message, 6000);
      stopVideo();
    }
  }
  function stopVideo(refresh = true) {
    if (!videoOn) return;
    const { el } = videoOn;
    videoOn = null;
    el.pause();
    if (el.dataset.url) URL.revokeObjectURL(el.dataset.url);
    el.removeAttribute('src');
    el.load();
    renderer.stopVideo();
    videoBar.hidden = true;
    delete root.dataset.video;
    if (refresh && current) refreshHotspots();
    dirty = true;
  }
  $('.ps-video-play').addEventListener('click', () => {
    if (!videoOn) return;
    const el = videoOn.el;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
    $('.ps-video-play').textContent = el.paused ? '▶' : '⏸';
  });
  $('.ps-video-stop').addEventListener('click', () => stopVideo());

  // arrive : vue d'arrivée réglée sur le lien suivi ({ yaw, pitch } en degrés), sinon on garde la vue.
  // Pendant un changement de photo (fondu, chargement), l'horloge de l'enregistrement s'arrête : le
  // scénario ne garde pas ces attentes (la lecture attend le chargement de son côté).
  let going = 0;
  async function go(...args) {
    const g0 = performance.now();
    going++;
    try {
      return await goInner(...args);
    } finally {
      going--;
      if (rec) rec.t0 += performance.now() - g0;
    }
  }
  async function goInner(id, keepView = true, arrive = null) {
    const photo = byId.get(id);
    if (!photo) return;
    stopVideo(false);
    const fade = $('.ps-fade');
    if (current) {
      fade.classList.add('on');
      await new Promise((r) => setTimeout(r, 220));
    }
    // Photo lente à venir (réseau) : on le signale.
    const slow = setTimeout(() => toast('Chargement de « ' + displayName(photo.name) + ' »…', 20000), 500);
    let src;
    try {
      src = typeof photo.src === 'function' ? await photo.src() : photo.src;
    } catch (e) {
      // Photo introuvable (réseau…) : on reste sur la photo affichée, avec ses liens.
      clearTimeout(slow);
      fade.classList.remove('on');
      toast('« ' + displayName(photo.name) + ' » n’a pas pu être chargée (' + e.message + '). Réessayez dans un instant.', 6000);
      dirty = true;
      return;
    }
    try {
      await renderer.load(src, photo.srcType || 'equirect', photo.params || {});
      clearTimeout(slow);
      $('.ps-toast').hidden = true;
      renderer.setDepth(null);
      renderer.setBackgroundColor(null);
      comfort.dg = null;
      reliefFor = null;
      loadRelief(photo);
    } catch (e) {
      clearTimeout(slow);
      toast('Impossible de charger « ' + displayName(photo.name) + ' » : ' + e.message);
    }
    if (onShow) onShow(photo);
    if (arrive && current) {
      if (controller.mode === 'gyro' && controller.gyroMat) {
        // Bout de bras / casque : on tourne l'image pour que la direction d'arrivée soit devant soi.
        controller.gyroOffset += arrive.yaw * DEG - headingOf(controller.camMatrix());
      } else {
        controller.yaw = arrive.yaw * DEG;
        controller.pitch = (arrive.pitch || 0) * DEG;
      }
    } else if (!current && initialView) {
      controller.yaw = initialView.yaw;
      controller.pitch = initialView.pitch;
    } else if (!keepView || !current) {
      controller.yaw = (photo.initialYaw || 0) * DEG;
      controller.pitch = 0;
    }
    current = photo;
    // Nouvelle photo : on se tient à son point de prise de vue (la voisine est oubliée).
    clearFusion();
    cancelAnimationFrame(walkAnim);
    walk.fill(0);
    xrWalk.fill(0);
    root.dataset.walk = '0.00,0.00,0.00';
    xrHome = null;
    // Mémoire : les cartes de relief décodées ne sont gardées que pour la photo affichée.
    for (const q of photos) {
      if (q === photo) continue;
      if (q.depthBgImage && q.depthBgImage.close) q.depthBgImage.close();
      delete q.depthMaps;
      delete q.depthBgImage;
    }
    placeHotspots(photo);
    hotAlpha = [];
    sel = -1;
    dwell = 0;
    arrivedAt = performance.now();
    $('.ps-title').textContent = displayName(photo.name);
    buildLabels();
    dirty = true;
    fade.classList.remove('on');
    // Vidéo réglée pour se lancer dès l'arrivée.
    if (photo.video && photo.video.autoplay) playVideo(photo);
  }

  // Directions des cibles vues de là où l'on se tient (déplacement dans la pièce : la cible est à sa
  // distance, son angle change quand on se déplace).
  function hotDirs() {
    const depths = hotDepths;
    return hotspotsOf(current || { hotspots: [] }).map((h, i) => {
      const d = dirFromLonLat(h.yaw * DEG, h.pitch * DEG);
      const k = depths[i] || 0;
      if (!k || !walkActive()) return d;
      return vecNormalize(d.map((v, j) => v * k - walk[j]));
    });
  }

  function nearestHotspot(dir, maxAng) {
    let best = -1, bestAng = maxAng;
    hotDirs().forEach((d, i) => {
      const a = Math.acos(Math.max(-1, Math.min(1, vecDot(d, dir))));
      if (a < bestAng) {
        bestAng = a;
        best = i;
      }
    });
    return best;
  }

  // Suivre un lien : on arrive orienté selon la vue d'arrivée réglée, sinon dos au lien qui ramène
  // à la photo d'où l'on vient (comme si l'on venait de franchir la porte).
  async function follow(i) {
    const h = hotspotsOf(current)[i];
    if (!h) return;
    if (play) stopPlayback('Vous avez repris la main : continuez librement.');
    if (h.video) return playVideo(current);
    // Avec le relief : on avance vers l'autre photo avant de l'ouvrir (travelling, puis fondu).
    const depth = hotDepths[i];
    if (walkActive() && depth > 0) {
      const dirs = hotDirs();
      const dm = Math.min(WALK_MAX_M * 0.8, depth * reliefScale() * 0.45);
      const k = dm / reliefScale();
      const to = dirs[i].map((v) => v * k);
      // Casque à suivi de position (WebXR, caméra) : le travelling s'ajoute à la position de la tête.
      if (xrSession || arSession) await travelHead(to, 380);
      else await walkTo(walk.map((v, j) => v + to[j]), 380);
    }
    let arrive = h.arrive || null;
    if (!arrive) {
      const target = byId.get(h.target);
      const back = target && (target.hotspots || []).find((x) => x.target === current.id);
      if (back) arrive = { yaw: back.yaw + 180, pitch: 0 };
    }
    go(h.target, true, arrive);
  }

  // Tourner la vue (casque) : de `deg` degrés vers la droite (négatif : la gauche), en douceur, comme si
  // l'on tournait la tête.
  let turnAnim = 0;
  function turn(deg) {
    cancelAnimationFrame(turnAnim);
    const total = deg * DEG, t0 = performance.now(), dur = 350;
    let done = 0;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const d = total * e - done;
      done += d;
      if (controller.mode === 'gyro' && controller.gyroMat) controller.gyroOffset += d;
      else controller.yaw += d;
      dirty = true;
      if (k < 1) turnAnim = requestAnimationFrame(step);
    };
    turnAnim = requestAnimationFrame(step);
  }
  const TURN_STEP = 30;

  function onTap(x, y) {
    if (!current) return;
    if (play) return stopPlayback('Vous avez repris la main : continuez librement.');
    if (controller.stereo) {
      // Casque : un appui à gauche ou à droite de l'écran (boutons latéraux de certains casques) tourne
      // la vue ; au milieu (bouton type Cardboard), il ouvre le lien regardé.
      const fx = x / (canvas.width || 1);
      if (fx < 0.3) return turn(-TURN_STEP);
      if (fx > 0.7) return turn(TURN_STEP);
      if (sel >= 0) follow(sel);
      return;
    }
    const dir = renderer.pick(x, y, controller.frame());
    if (!dir) return;
    const i = nearestHotspot(dir, Math.max(0.08, controller.fov * DEG * 0.08));
    if (i >= 0) follow(i);
  }

  function buildLabels() {
    const box = $('.ps-labels');
    box.innerHTML = '';
    if (!current) return;
    hotspotsOf(current).forEach((h, i) => {
      const target = byId.get(h.target);
      const b = el('button', 'ps-label');
      b.textContent = h.label || displayName(target.name);
      b.addEventListener('click', () => follow(i));
      box.appendChild(b);
    });
  }

  function placeLabels(frame) {
    const box = $('.ps-labels');
    const dpr = canvas.width / (canvas.clientWidth || 1);
    const dirs = hotDirs();
    // Téléphone tenu de travers ou à l'envers : les noms restent à l'endroit (alignés sur l'horizon).
    let roll = 0;
    if (controller.mode === 'gyro' && frame.eyes && frame.eyes[0].cam) {
      roll = screenRoll(frame.eyes[0].cam) ?? 0;
    }
    root.dataset.labelRoll = ((roll * 180) / Math.PI).toFixed(1);
    [...box.children].forEach((b, i) => {
      const p = !controller.stereo && dirs[i] ? renderer.project(dirs[i], frame) : null;
      const a = hotAlpha[i] || 0;
      if (!p || a < 0.02) {
        b.style.display = 'none';
        return;
      }
      b.style.display = '';
      b.style.opacity = a.toFixed(2);
      const mobile = controller.mode === 'gyro';
      b.style.transform = `translate(${p.x / dpr}px, ${p.y / dpr}px) rotate(${roll.toFixed(3)}rad) translate(-50%, ${mobile ? 16 : 26}px)`;
      b.classList.toggle('small', mobile);
    });
  }

  // Opacité des cibles selon leur distance à la souris (PC) ou au centre de la vue / au regard.
  let hotAlpha = [];
  let mouse = null;
  let lastAlphaTime = 0;
  function updateHotAlpha(now, frame) {
    const dirs = hotDirs();
    let ref = null;
    if (xrSession) ref = xrGaze;
    else if (mouse && !controller.stereo && controller.mode !== 'gyro' && frame) ref = renderer.pick(mouse.x, mouse.y, frame);
    if (!ref) ref = controller.gazeDir();
    const dt = lastAlphaTime ? Math.min(100, now - lastAlphaTime) : 16;
    lastAlphaTime = now;
    const k = Math.min(1, dt / HOT_FADE_MS);
    let moving = false;
    // Casque : les cibles n'apparaissent qu'à l'approche du regard (réglable).
    const inHeadset = controller.stereo || !!xrSession;
    const far = inHeadset ? controller.headset.targetAppear ?? 11 : HOT_FAR;
    const near = inHeadset ? far * 0.3 : HOT_NEAR;
    // Visée au regard, juste après l'arrivée : cibles atténuées (inactives).
    const dim = (inHeadset || controller.mode === 'gyro') && (arriving(now) || play) ? 0.5 : 1;
    hotAlpha = dirs.map((d, i) => {
      const ang = Math.acos(Math.max(-1, Math.min(1, vecDot(d, ref)))) / DEG;
      const x = Math.min(1, Math.max(0, (far - ang) / (far - near)));
      const target = i === sel ? 1 : x * x * (3 - 2 * x) * dim;
      const cur = hotAlpha[i] ?? 0;
      const next = cur + (target - cur) * k;
      if (Math.abs(target - next) > 0.01) moving = true;
      return next;
    });
    if (moving) dirty = true;
    return hotAlpha;
  }
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = canvas.getBoundingClientRect();
    const s = canvas.width / (r.width || 1);
    mouse = { x: (e.clientX - r.left) * s, y: (e.clientY - r.top) * s };
    dirty = true;
  });
  canvas.addEventListener('pointerleave', () => {
    mouse = null;
    dirty = true;
  });

  // Curseur de la souris : une flèche orientée vers la cible de lien la plus proche ; au-dessus
  // d'une cible, elle devient un rond « entrer ». Sans lien, le curseur habituel est conservé.
  const cursorEl = root.querySelector('.ps-cursor');
  function updateCursor(frame) {
    const dirs = hotDirs();
    if (!mouse || controller.stereo || xrSession || !dirs.length || !frame) {
      cursorEl.hidden = true;
      canvas.style.cursor = '';
      return;
    }
    const ref = renderer.pick(mouse.x, mouse.y, frame);
    if (!ref) {
      cursorEl.hidden = true;
      canvas.style.cursor = '';
      return;
    }
    let best = 0, bestAng = Infinity;
    dirs.forEach((d, i) => {
      const a = Math.acos(Math.max(-1, Math.min(1, vecDot(d, ref))));
      if (a < bestAng) {
        bestAng = a;
        best = i;
      }
    });
    const dpr = canvas.width / (canvas.clientWidth || 1);
    const p = renderer.project(dirs[best], frame);
    let angle;
    if (p) angle = Math.atan2(p.y - mouse.y, p.x - mouse.x);
    else {
      // Cible hors de l'écran : direction indiquée depuis le centre, d'après sa position autour de soi.
      const c = mat3Apply(mat3Transpose(frame.eyes[0].cam), dirs[best]);
      angle = Math.atan2(-c[1], c[0]);
    }
    const over = p && Math.hypot(p.x - mouse.x, p.y - mouse.y) < 30 * dpr;
    cursorEl.hidden = false;
    cursorEl.classList.toggle('over', !!over);
    cursorEl.style.transform = `translate(${mouse.x / dpr}px, ${mouse.y / dpr}px)` + (over ? '' : ` rotate(${angle}rad)`);
    canvas.style.cursor = 'none';
  }

  // Casque / visée au regard : direction, vue du centre de l'écran, du lien le plus proche du regard
  // (pas de flèche quand le regard est déjà sur un lien).
  // En plus : mini-flèches vers les autres liens (leur nombre et leur direction) ; les flèches vers une
  // autre pièce sont jaune orangé. target : indice du lien désigné (visé, sinon celui de la flèche).
  function reticleInfo(frame) {
    const dirs = hotDirs();
    const gaze = controller.gazeDir();
    if (!dirs.length || !gaze) {
      root.dataset.retDir = '';
      root.dataset.retMini = '0';
      return { dir: null, target: -1, mini: [] };
    }
    const angs = dirs.map((d) => Math.acos(Math.max(-1, Math.min(1, vecDot(d, gaze)))));
    let best = 0;
    angs.forEach((a, i) => a < angs[best] && (best = i));
    const camT = mat3Transpose(frame.eyes[0].cam);
    const screen = (d) => {
      const c = mat3Apply(camT, d);
      const n = Math.hypot(c[0], c[1]);
      return n > 1e-6 ? [c[0] / n, c[1] / n] : null;
    };
    const main = sel >= 0 ? -1 : best;
    const target = sel >= 0 ? sel : best;
    // Une flèche de couleur par autre pièce (vers son lien le plus proche du regard), sauf la pièce où
    // mène déjà la grande flèche (ou le lien visé).
    const nearestByRoom = new Map();
    dirs.forEach((d, i) => {
      const room = hotInfo[i] && hotInfo[i].room;
      if (!room || (hotInfo[target] && hotInfo[target].room === room)) return;
      if (!nearestByRoom.has(room) || angs[i] < angs[nearestByRoom.get(room)]) nearestByRoom.set(room, i);
    });
    const mini = [...nearestByRoom.values()]
      .sort((x, y) => angs[x] - angs[y])
      .slice(0, 8)
      .map((i) => {
        const s = screen(dirs[i]);
        return s && [s[0], s[1], hotInfo[i].color];
      })
      .filter(Boolean);
    root.dataset.retMini = String(mini.length);
    let dir = null;
    if (main >= 0) dir = screen(dirs[main]) || [1, 0];
    root.dataset.retDir = dir ? ((Math.atan2(dir[1], dir[0]) * 180) / Math.PI).toFixed(1) : '';
    const color = main >= 0 && hotInfo[main] && hotInfo[main].color;
    root.dataset.retColor = color ? color.join(',') : '';
    return { dir, color: color || null, target, mini };
  }
  let arrivedAt = 0;
  const arriving = (now) => now - arrivedAt < ARRIVE_LOCK_MS;
  function updateGaze(now) {
    const useGaze = controller.stereo || controller.mode === 'gyro' || xrSession;
    if (!useGaze || !current) {
      if (sel !== -1) dirty = true;
      sel = -1;
      dwell = 0;
      return;
    }
    const gaze = xrSession ? xrGaze : controller.gazeDir();
    if (!gaze) return;
    // Juste arrivé, ou scénario en cours : cibles visibles mais inactives.
    if (arriving(now) || play) {
      if (sel !== -1) dirty = true;
      sel = -1;
      dwell = 0;
      root.querySelectorAll('.ps-eye-labels span').forEach((s) => (s.textContent = ''));
      root.dataset.locked = '1';
      return;
    }
    delete root.dataset.locked;
    // Casque : le regard « attrape » une cible un peu au-delà de sa taille (réglable).
    const i = nearestHotspot(gaze, controller.stereo || xrSession ? Math.max(3, 1.8 * (controller.headset.targetSize ?? 2.2)) * DEG : 0.11);
    if (i !== sel) {
      sel = i;
      dwellStart = now;
      dirty = true;
    }
    dwell = sel >= 0 ? Math.min(1, (now - dwellStart) / DWELL_MS) : 0;
    if (sel >= 0) dirty = true;
    if (dwell >= 1) {
      const i2 = sel;
      sel = -1;
      dwell = 0;
      follow(i2);
    }
    const eyeLabels = root.querySelectorAll('.ps-eye-labels span');
    // Le nom du lien visé s'affiche sous le centre de chaque lentille.
    const sep = (controller.headset.sep ?? 50) / 2;
    eyeLabels.forEach((s, k) => (s.style.left = 50 + (k ? sep : -sep) - 25 + '%'));
    const name = sel >= 0 ? hotspotsOf(current)[sel].label || displayName(byId.get(hotspotsOf(current)[sel].target).name) : '';
    eyeLabels.forEach((s) => (s.textContent = controller.stereo ? name : ''));
  }

  // Relief : carte de profondeur calculée dans l'éditeur (IA), si elle correspond au redressement.
  let reliefFor = null;
  const hasRelief = (photo) => !!(photo && photo.depthSrc && photo.relief && photo.relief.key === (photo.reliefKey ?? reliefKey(photo.params)));
  async function loadRelief(photo) {
    reliefFor = photo.id;
    if (!hasRelief(photo)) return;
    try {
      const get = async (s) => (typeof s === 'function' ? s() : s);
      if (!photo.depthMaps) photo.depthMaps = await loadDepthImage(await get(photo.depthSrc));
      // Fond reconstitué : facultatif (absent ou injoignable : relief sans lui).
      if (photo.depthBgSrc && !photo.depthBgImage) photo.depthBgImage = await get(photo.depthBgSrc).then(loadImageBitmap).catch(() => null);
      if (reliefFor === photo.id) {
        renderer.setDepth(photo.depthMaps.depth, photo.depthMaps.bg);
        if (current === photo) placeHotspots(photo);
        renderer.setBackgroundColor(photo.depthBgImage || null);
        dirty = true;
      }
    } catch (e) {
      // carte illisible : pas de relief
    }
  }
  let reliefHintFor = null;
  function reliefHint() {
    if (!current || reliefHintFor === current.id || hasRelief(current)) return;
    reliefHintFor = current.id;
    if ((controller.headset.relief ?? 1) > 0) toast('Pas de relief pour cette photo : calculez-le dans l’éditeur (onglet « Relief »).');
  }
  // Confort : la distance regardée est sans décalage entre les deux yeux (comme quand les yeux
  // convergent), et l'écart des yeux est réduit si besoin pour que le décalage entre les deux images
  // reste supportable sur tout ce qui est visible. Lissé dans le temps. (La 1.57 essayait des yeux
  // parallèles : ce n'était pas mieux, retour à la convergence.)
  const comfort = { dg: null, half: 0 };
  function updateComfort(cam) {
    const r = current && current.relief;
    const k = controller.headset.relief ?? 1;
    if (!r || !k || !renderer.depth) return false;
    const h = reliefMeters(r) || DEFAULT_CAMERA_HEIGHT;
    const c = stereoComfort(renderer.depth, cam, EYE_HALF_GAP / h, { budgetDeg: 1.2 * k });
    if (comfort.dg === null) {
      Object.assign(comfort, c);
      dirty = true; // (le rond de visée se place à l'image suivante)
    }
    else {
      const ndg = Math.exp(Math.log(comfort.dg) + 0.15 * (Math.log(c.dg) - Math.log(comfort.dg)));
      const nh = comfort.half + 0.15 * (c.half - comfort.half);
      if (Math.abs(ndg / comfort.dg - 1) > 1e-3 || Math.abs(nh - comfort.half) > 1e-5) dirty = true;
      comfort.dg = ndg;
      comfort.half = nh;
    }
    root.dataset.convergence = (comfort.dg * h).toFixed(2);
    root.dataset.eyeGap = (2 * comfort.half * h * 100).toFixed(2);
    return true;
  }
  // Distance (en hauteurs d'objectif) où paraît le rond de visée : la plus courte entre celle de l'objet
  // regardé (sous le rond) et celle de la cible désignée par la flèche (ou visée). Lissée.
  let retD = null;
  function reticleDepth(target) {
    const r = current && current.relief;
    const h = reliefMeters(r) || DEFAULT_CAMERA_HEIGHT;
    const info = target >= 0 ? hotInfo[target] : null;
    const under = comfort.dg;
    const want = info && info.dist ? Math.max(0.3, Math.min(under || Infinity, info.dist / h)) : under;
    if (!want) return null;
    if (retD === null) retD = want;
    else {
      const n = Math.exp(Math.log(retD) + 0.2 * (Math.log(want) - Math.log(retD)));
      if (Math.abs(n / retD - 1) > 1e-3) dirty = true;
      retD = n;
    }
    root.dataset.reticleDist = (retD * h).toFixed(2);
    return retD;
  }
  // ---------- déplacement dans la pièce ----------
  // On se tient à `walk` du point de prise de vue (repère de la photo, en hauteurs d'objectif) : le relief
  // recalcule la vue depuis là (ce que l'appareil n'a pas vu derrière les objets proches est reconstitué).
  // Limité à WALK_MAX_M autour du point de prise de vue, et jamais à moins de WALK_WALL_M du décor.
  const WALK_MAX_M = 1.0, WALK_WALL_M = 0.35, WALK_SPEED_M = 0.9;
  const walk = [0, 0, 0];
  const walkKeys = new Set();
  let walkAnim = 0;
  const reliefScale = () => (current && reliefMeters(current.relief)) || DEFAULT_CAMERA_HEIGHT;
  const walkActive = () => !!(renderer.depth && current && hasRelief(current) && current.depthMaps);
  // Position permise la plus proche de p.
  function walkClamp(p) {
    const h = reliefScale();
    const q = p.slice();
    // Hauteur : de l'accroupi à la pointe des pieds.
    q[1] = Math.max(-0.45 / h, Math.min(0.25 / h, q[1]));
    let r = Math.hypot(q[0], q[1], q[2]);
    if (r < 1e-6) return q;
    let lim = WALK_MAX_M / h;
    if (current && current.depthMaps) {
      const d = depthAt(current.depthMaps.depth, q.map((v) => v / r));
      if (d > 0) lim = Math.min(lim, Math.max(0, d - WALK_WALL_M / h));
    }
    if (r <= lim) return q;
    const inBall = q.map((v) => (v * lim) / r);
    // Avec une photo voisine de la pièce : on peut aussi aller jusqu'à elle (couloir entre les deux
    // points de prise de vue) et se déplacer autour d'elle.
    const c = comp && comp.ready ? comp : null;
    if (!c) return inBall;
    const tB = c.tBm.map((v) => v / h);
    const L2 = tB[0] * tB[0] + tB[2] * tB[2];
    const k = Math.max(0, Math.min(1, (q[0] * tB[0] + q[2] * tB[2]) / L2));
    const proj = [tB[0] * k, 0, tB[2] * k];
    const off = q.map((v, i) => v - proj[i]);
    const dSeg = Math.hypot(off[0], off[1], off[2]);
    const cor = FUSE_CORRIDOR_M / h;
    if (dSeg <= cor) return q;
    const toB = q.map((v, i) => v - tB[i]);
    const dB = Math.hypot(...toB);
    const rB = WALK_MAX_M / h;
    if (dB <= rB) return q;
    const opts = [inBall, proj.map((v, i) => v + (off[i] * cor) / dSeg), tB.map((v, i) => v + (toB[i] * rB) / dB)];
    const dist = (a) => Math.hypot(a[0] - q[0], a[1] - q[1], a[2] - q[2]);
    return opts.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  }
  function setWalk(p) {
    const q = walkClamp(p);
    if (q.some((v, i) => Math.abs(v - walk[i]) > 1e-7)) dirty = true;
    walk[0] = q[0];
    walk[1] = q[1];
    walk[2] = q[2];
    root.dataset.walk = walk.map((v) => (v * reliefScale()).toFixed(2)).join(','); // (en mètres, lisible par les tests)
  }
  // Vecteurs « devant » et « à droite » à l'horizontale, d'après la vue.
  function walkAxes() {
    const m = xrSession && xrGaze ? null : controller.camMatrix();
    const f = m ? [m[2], 0, m[8]] : [xrGaze[0], 0, xrGaze[2]];
    const n = Math.hypot(f[0], f[2]) || 1;
    const fw = [f[0] / n, 0, f[2] / n];
    return { fw, rt: [fw[2], 0, -fw[0]] };
  }
  // Glisse jusqu'à `to` (durée en ms), en douceur.
  function walkTo(to, dur = 450) {
    cancelAnimationFrame(walkAnim);
    const from = walk.slice(), t0 = performance.now();
    return new Promise((resolve) => {
      const step = (now) => {
        const k = Math.min(1, (now - t0) / dur);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        setWalk(from.map((v, i) => v + (to[i] - v) * e));
        if (k < 1 && !disposed) walkAnim = requestAnimationFrame(step);
        else resolve();
      };
      walkAnim = requestAnimationFrame(step);
    });
  }
  // Travelling quand la position vient de la tête : décalage xrWalk ajouté à celle-ci, calculé à chaque
  // image de la session (les animations de la page peuvent être suspendues pendant une session WebXR).
  let headTravel = null;
  function travelHead(to, dur) {
    return new Promise((resolve) => (headTravel = { to, dur, t0: performance.now(), resolve }));
  }
  function tickHeadTravel() {
    if (!headTravel) return;
    const k = Math.min(1, (performance.now() - headTravel.t0) / headTravel.dur);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    for (let j = 0; j < 3; j++) xrWalk[j] = headTravel.to[j] * e;
    if (k >= 1) {
      const r = headTravel.resolve;
      headTravel = null;
      r();
    }
  }
  function walkStep(fwd, side, meters = 0.3) {
    if (!walkActive()) return;
    takeOver();
    const { fw, rt } = walkAxes();
    const k = meters / reliefScale();
    walkTo(walk.map((v, i) => v + (fw[i] * fwd + rt[i] * side) * k), 260);
  }
  // Touches tenues (clavier, pavé) : déplacement continu.
  let walkLast = 0;
  function walkTick(now) {
    if (!walkKeys.size || !walkActive()) {
      walkLast = 0;
      return;
    }
    const dt = walkLast ? Math.min(0.25, (now - walkLast) / 1000) : 0;
    walkLast = now;
    let fwd = 0, side = 0;
    if (walkKeys.has('f')) fwd += 1;
    if (walkKeys.has('b')) fwd -= 1;
    if (walkKeys.has('r')) side += 1;
    if (walkKeys.has('l')) side -= 1;
    const { fw, rt } = walkAxes();
    const k = (WALK_SPEED_M * dt) / reliefScale();
    setWalk(walk.map((v, i) => v + (fw[i] * fwd + rt[i] * side) * k));
    dirty = true;
  }
  function updateWalkPad() {
    const pad = $('.ps-walk');
    if (pad) pad.hidden = !walkActive();
  }
  const WALK_KEYS = { z: 'f', w: 'f', s: 'b', q: 'l', a: 'l', d: 'r' };
  root.querySelectorAll('[data-walk]').forEach((b) => {
    const k = b.dataset.walk;
    if (k === 'home') return b.addEventListener('click', () => walkTo([0, 0, 0]));
    const stop = () => walkKeys.delete(k);
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      takeOver();
      walkKeys.add(k);
      dirty = true;
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => b.addEventListener(t, stop));
  });
  const onKeyUp = (e) => {
    const k = WALK_KEYS[String(e.key).toLowerCase()];
    if (k) walkKeys.delete(k);
  };
  window.addEventListener('keyup', onKeyUp);
  const onBlur = () => walkKeys.clear();
  window.addEventListener('blur', onBlur);

  // ---------- fusion des photos d'une même pièce ----------
  // Une photo voisine (liée, de la même pièce, avec son relief, placée sur le plan) est chargée dès qu'on
  // se déplace vers elle : on peut alors circuler jusqu'à son point de prise de vue. Les deux photos
  // sont vues depuis là où l'on se tient et mélangées (plus de poids à la plus proche ; là où l'une n'a
  // pas vu la scène, l'autre l'emporte). Passé le milieu, la voisine devient la photo affichée (ses
  // liens, son nom), sans fondu.
  // Position relative : direction du lien et distance sur le plan (h.dist) ; orientation : par le lien
  // retour (la direction de l'une vue de l'autre, à 180° près).
  const FUSE_MAX_M = 8, FUSE_CORRIDOR_M = 0.6;
  let comp = null; // { photo, tBm (position de la voisine, m, repère affiché), rot, delta, hB, ready }
  let headRebase = null; // casque : position à reprendre après un changement de photo affichée
  let fuseCheck = 0;
  function fusionCandidates() {
    if (!current || !walkActive()) return [];
    const hs = hotspotsOf(current);
    return hs.flatMap((h) => {
      const t = byId.get(h.target);
      if (!t || t === current || h.video || !hasRelief(t) || (t.srcType && t.srcType !== 'equirect')) return [];
      if (!(h.dist > 0.3 && h.dist < FUSE_MAX_M) || otherRoom(current, t)) return [];
      const back = (t.hotspots || []).find((x) => x.target === current.id);
      if (!back) return [];
      const dir = dirFromLonLat(h.yaw * DEG, 0);
      const delta = ((back.yaw + 180 - h.yaw) * DEG);
      return [{ photo: t, tBm: dir.map((v) => v * h.dist), delta, rot: rotY(delta) }];
    });
  }
  function clearFusion() {
    comp = null;
    headRebase = null;
    renderer.clearCompanion();
    delete root.dataset.fusion;
  }
  // Part de la voisine selon la position : 0 près de la photo affichée, 1 près de la voisine.
  function fuseFraction() {
    if (!comp || !comp.ready) return 0;
    const h = reliefScale();
    const p = walk.map((v) => v * h);
    const dA = Math.hypot(...p);
    const dB = Math.hypot(...p.map((v, i) => v - comp.tBm[i]));
    return dA / (dA + dB + 1e-6);
  }
  const fuseWeight = (f) => {
    const x = Math.max(0, Math.min(1, (f - 0.2) / 0.6));
    return x * x * (3 - 2 * x);
  };
  function applyFusion(frame) {
    const f = fuseFraction();
    const w = fuseWeight(f);
    root.dataset.fuseMix = w.toFixed(2); // (lisible par les tests)
    if (w <= 0.001) return;
    const h = reliefScale();
    frame.mix = { w, rot: comp.rot };
    frame.eyes.forEach((e) => {
      const o = e.offset || walk;
      e.offset = o;
      e.offset2 = mat3Apply(comp.rot, o.map((v, i) => v * h - comp.tBm[i])).map((v) => v / comp.hB);
    });
  }
  async function loadCompanion(c) {
    const mine = { ...c, ready: false };
    comp = mine;
    const t = c.photo;
    const get = async (x) => (typeof x === 'function' ? x() : x);
    try {
      const src = await get(t.src);
      if (!t.depthMaps) t.depthMaps = await loadDepthImage(await get(t.depthSrc));
      if (t.depthBgSrc && !t.depthBgImage) t.depthBgImage = await get(t.depthBgSrc).then(loadImageBitmap).catch(() => null);
      if (comp !== mine) return;
      if (!(await renderer.loadCompanion(src, t.params || {}))) return;
      if (comp !== mine) return renderer.clearCompanion();
      renderer.setCompanionRelief(t.depthMaps.depth, t.depthMaps.bg, t.depthBgImage || null);
      mine.hB = reliefMeters(t.relief) || DEFAULT_CAMERA_HEIGHT;
      mine.ready = true;
      root.dataset.fusion = fileOf(t);
      dirty = true;
    } catch (e) {
      if (comp === mine) mine.failed = true;
    }
  }
  function fusionTick(now) {
    if (!current || going || !walkActive()) return;
    maybeSwap();
    if (now - fuseCheck < 250) return;
    fuseCheck = now;
    const h = reliefScale();
    const p = walk.map((v) => v * h);
    const r = Math.hypot(p[0], p[2]);
    // Rien à charger tant qu'on ne bouge pas (mémoire, réseau).
    if (r < 0.1 && !comp) return;
    if (comp && fuseFraction() > 0.05) return; // on est en chemin : on garde celle-ci
    const cands = fusionCandidates();
    if (!cands.length) return;
    const ref = r >= 0.1 ? [p[0] / r, 0, p[2] / r] : walkAxes().fw;
    const score = (c) => {
      const n = Math.hypot(c.tBm[0], c.tBm[2]);
      return (ref[0] * c.tBm[0] + ref[2] * c.tBm[2]) / n;
    };
    const best = cands.reduce((a, b) => (score(b) > score(a) ? b : a));
    if (comp && comp.photo === best.photo) return;
    if (comp && !comp.failed && score(best) - score(cands.find((c) => c.photo === comp.photo) || best) < 0.3) return;
    if (score(best) < 0.2) return;
    loadCompanion(best);
  }
  // Plus près de la voisine que de la photo affichée : elle le devient (même position, même regard).
  function maybeSwap() {
    if (!comp || !comp.ready || fuseFraction() <= 0.58) return;
    const A = current, B = comp.photo, hA = reliefScale();
    const pA = walk.map((v) => v * hA);
    const pB = mat3Apply(comp.rot, pA.map((v, i) => v - comp.tBm[i])).map((v) => v / comp.hB);
    if (!renderer.swapCompanion()) return;
    const delta = comp.delta;
    const back = mat3Apply(comp.rot, comp.tBm.map((v) => -v));
    comp = { photo: A, tBm: back, delta: -delta, rot: rotY(-delta), hB: hA, ready: true };
    root.dataset.fusion = fileOf(A);
    current = B;
    cancelAnimationFrame(walkAnim);
    if (controller.mode === 'gyro' && controller.gyroMat) controller.gyroOffset += delta;
    else controller.yaw += delta;
    if (xrOffset !== null) xrOffset += delta;
    walk[0] = pB[0];
    walk[1] = pB[1];
    walk[2] = pB[2];
    root.dataset.walk = walk.map((v) => (v * reliefScale()).toFixed(2)).join(',');
    if (xrSession || arSession) {
      headRebase = pB.slice();
      xrWalk.fill(0);
    }
    comfort.dg = null;
    reliefFor = B.id;
    placeHotspots(B);
    hotAlpha = [];
    sel = -1;
    dwell = 0;
    $('.ps-title').textContent = displayName(B.name);
    buildLabels();
    if (onShow) onShow(B);
    root.dataset.swaps = String(+(root.dataset.swaps || 0) + 1);
    dirty = true;
    // Image de la photo en pleine définition (la voisine était chargée en définition réduite).
    (async () => {
      try {
        const src = typeof B.src === 'function' ? await B.src() : B.src;
        if (current === B) await renderer.load(src, 'equirect', B.params || {});
        dirty = true;
      } catch (e) {
        // on garde la définition réduite
      }
    })();
  }

  // Deux yeux (Cardboard) : décalés de ±demi-écart et tournés vers le point regardé. retTan : décalage du
  // rond de visée dans chaque œil pour qu'il paraisse à la distance D (et non à celle du point regardé).
  function comfortEyes(cam, D = null) {
    if (!updateComfort(cam)) return null;
    const right = [cam[0], cam[3], cam[6]], up = [cam[1], cam[4], cam[7]], fwd = [cam[2], cam[5], cam[8]];
    return [-1, 1].map((sg) => {
      const e = right.map((v) => v * sg * comfort.half);
      const f = vecNormalize(fwd.map((v, i) => v * comfort.dg - e[i]));
      const rr = vecNormalize(vecCross(up, f));
      const uu = vecCross(f, rr);
      const retTan = D ? sg * comfort.half * (1 / comfort.dg - 1 / D) : 0;
      return { offset: e, retTan, cam: [rr[0], uu[0], f[0], rr[1], uu[1], f[1], rr[2], uu[2], f[2]] };
    });
  }

  function loop(now) {
    if (disposed) return;
    raf = requestAnimationFrame(loop);
    // Vidéo en cours : chaque nouvelle image est envoyée à la carte graphique.
    if (videoOn && renderer.updateVideo()) {
      dirty = true;
      const el = videoOn.el;
      $('.ps-video-time').textContent = `${el.currentTime.toFixed(1)} / ${(el.duration || 0).toFixed(1)} s`;
    }
    scenarioTick(now);
    if (xrSession || arSession) return;
    walkTick(now);
    fusionTick(now);
    updateGaze(now);
    if (!dirty && controller.mode !== 'gyro') return;
    dirty = false;
    drawView(now, controller.frame(), null, canvas.width / (canvas.clientWidth || 1));
  }

  // Image de la visionneuse : framebuffer null (écran) ou celui de la session du suivi par la caméra.
  function drawView(now, frame, framebuffer, dpr) {
    const aim = controller.stereo || controller.mode === 'gyro';
    const ret = aim ? reticleInfo(frame) : null;
    if (frame.stereo) {
      reliefHint();
      const eyes = comfortEyes(frame.eyes[0].cam, renderer.depth && comfort.dg ? reticleDepth(ret.target) : null);
      // Inversion (vision en louchant) : l'image de l'œil gauche va à droite, et inversement.
      const swap = !!controller.headset.swapEyes;
      if (eyes) frame.eyes.forEach((e, k) => Object.assign(e, eyes[swap ? 1 - k : k]));
    }
    // Déplacement dans la pièce : chaque œil part de là où l'on se tient.
    if (walkActive() && walk.some((v) => v !== 0)) {
      frame.eyes.forEach((e) => {
        const o = e.offset || [0, 0, 0];
        e.offset = o.map((v, i) => v + walk[i]);
      });
    }
    applyFusion(frame);
    renderer.draw({
      ...frame,
      hotAlpha: updateHotAlpha(now, frame),
      hotSel: sel,
      dwell,
      // Smartphone (bout de bras, casque) : cibles plus petites, au cercle plus fin.
      hotSize: controller.stereo ? (controller.headset.targetSize ?? 2.2) * DEG : controller.mode === 'gyro' ? 0.055 : 0.07,
      hotRing: controller.stereo || controller.mode === 'gyro' ? 0.92 : 0.86,
      reticle: controller.stereo || controller.mode === 'gyro' ? 9 * dpr : 0,
      retDir: ret ? ret.dir : null,
      retColor: ret ? ret.color : null,
      retMini: ret ? ret.mini : null,
      framebuffer,
    });
    placeLabels(frame);
    updateCursor(frame);
    // Cap de la vue (degrés), lisible par les tests et les outils d'accessibilité.
    root.dataset.yaw = (headingOf(controller.camMatrix()) / DEG).toFixed(1);
  }

  async function lockScreen(on) {
    try {
      if (on && 'wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen');
      if (!on && wakeLock) {
        await wakeLock.release();
        wakeLock = null;
      }
    } catch (e) {
      wakeLock = null;
    }
  }

  async function enterFullscreen(landscape) {
    try {
      if (!document.fullscreenElement && root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
      if (landscape && screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
    } catch (e) {
      // non supporté (ex. iPhone) : on reste dans la page
    }
  }

  function setActive(mode) {
    root.querySelectorAll('.ps-mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    root.classList.toggle('stereo', mode === 'cardboard');
  }

  async function setMode(mode) {
    if (mode === 'xr') return startXR();
    controller.stereo = false;
    if (mode === 'touch') {
      controller.disableGyro();
      controller.setMode('touch');
      lockScreen(false);
    } else {
      // Plein écran demandé tout de suite, pendant que le geste de l'utilisateur est encore « frais »
      // (sinon le navigateur peut le refuser, et il fallait appuyer deux fois sur « Casque VR »).
      // Casque avec suivi par la caméra (option) : la session se demande tout de suite, dans le geste.
      if (mode === 'cardboard' && controller.headset.arTrack && arSupported && (await startAR())) {
        dirty = true;
        return;
      }
      if (mode === 'cardboard') await enterFullscreen(true);
      if (controller.mode !== 'gyro') {
        const ok = await controller.enableGyro();
        if (!ok) {
          toast('Gyroscope indisponible : utilisez un smartphone (et autorisez l’accès aux capteurs de mouvement).');
          if (mode === 'gyro') return setActive(controller.mode);
        }
      }
      if (mode === 'cardboard') {
        controller.stereo = true;
        controller.pitch = 0;
      }
      lockScreen(true);
    }
    setActive(mode);
    dirty = true;
  }

  // ---------- suivi par la caméra (casque type Cardboard, Android avec ARCore) ----------
  // Méthode de Sideris : une session WebXR « immersive-ar » donne, par la caméra arrière du téléphone
  // (qui dépasse du casque) et ses capteurs, la position réelle de la tête et son orientation, sans
  // dérive. Le flux de la caméra n'est pas montré : on dessine par-dessus l'image stéréo habituelle.
  // On se déplace alors dans la pièce en bougeant vraiment (dans la limite du relief).
  let arSession = null;
  let arSupported = false;
  async function startAR() {
    if (!navigator.xr || arSession) return false;
    const gl = renderer.gl;
    try {
      const session = await navigator.xr.requestSession('immersive-ar', { optionalFeatures: ['local-floor'] });
      await gl.makeXRCompatible();
      const layer = new XRWebGLLayer(session, gl, { alpha: false, framebufferScaleFactor: 0.85 });
      session.updateRenderState({ baseLayer: layer });
      let ref;
      try {
        ref = await session.requestReferenceSpace('local-floor');
      } catch (e) {
        ref = await session.requestReferenceSpace('local');
      }
      arSession = session;
      controller.stereo = true;
      setActive('cardboard');
      xrHome = null;
      // Bouton du casque (il touche l'écran) : ouvre le lien regardé.
      session.addEventListener('select', () => {
        if (sel >= 0) follow(sel);
      });
      session.addEventListener('end', async () => {
        arSession = null;
        if (headTravel) {
          headTravel.t0 = -1e9;
          tickHeadTravel();
        }
        controller.setExternalOrientation(null);
        root.dataset.arTrack = '';
        // Retour au casque habituel (gyroscope).
        controller.mode = 'touch';
        await controller.enableGyro();
        controller.stereo = true;
        setActive('cardboard');
        dirty = true;
      });
      const toOurs = (m) => [m[0], m[4], -m[8], m[1], m[5], -m[9], -m[2], -m[6], m[10]];
      let lastPos = null;
      const onFrame = (now, frame) => {
        if (!arSession) return;
        session.requestAnimationFrame(onFrame);
        const pose = frame.getViewerPose(ref);
        const bl = session.renderState.baseLayer;
        if (pose) {
          controller.setExternalOrientation(toOurs(pose.transform.matrix));
          // Position : seulement quand la caméra suit vraiment (sinon on garde la dernière).
          if (!pose.emulatedPosition) {
            const p = pose.transform.position;
            lastPos = [p.x, p.y, -p.z];
            if (!xrHome) xrHome = lastPos;
          }
          root.dataset.arTrack = pose.emulatedPosition ? 'lost' : 'ok';
          tickHeadTravel();
          if (lastPos && xrHome && walkActive() && (controller.headset.relief ?? 1) > 0) {
            const rot = rotY(controller.gyroOffset);
            const moved = mat3Apply(rot, lastPos.map((v, i) => v - xrHome[i])).map((v) => v / reliefScale());
            if (headRebase) {
              for (let i = 0; i < 3; i++) xrWalk[i] = headRebase[i] - moved[i];
              headRebase = null;
            }
            setWalk(moved.map((v, i) => v + xrWalk[i]));
          }
        }
        fusionTick(now);
        updateGaze(now);
        drawView(now, controller.frame({ w: bl.framebufferWidth, h: bl.framebufferHeight }), bl.framebuffer, window.devicePixelRatio || 1);
      };
      session.requestAnimationFrame(onFrame);
      return true;
    } catch (e) {
      toast('Suivi par la caméra indisponible : ' + e.message);
      return false;
    }
  }

  let xrGaze = null;
  let xrOffset = null; // cap ajouté à la tête (WebXR) pour garder la direction de la vue
  let xrHome = null; // position de la tête à l'arrivée sur la photo (WebXR)
  const xrWalk = [0, 0, 0]; // part du déplacement venue d'ailleurs (travelling vers une autre photo)
  async function startXR() {
    if (!navigator.xr) return;
    const gl = renderer.gl;
    try {
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local'] });
      await gl.makeXRCompatible();
      const layer = new XRWebGLLayer(session, gl);
      session.updateRenderState({ baseLayer: layer });
      const ref = await session.requestReferenceSpace('local');
      xrSession = session;
      setActive('xr');
      xrOffset = null;
      xrHome = null;
      session.addEventListener('select', () => {
        if (sel >= 0) follow(sel);
      });
      session.addEventListener('end', () => {
        xrSession = null;
        xrGaze = null;
        if (headTravel) {
          headTravel.t0 = -1e9;
          tickHeadTravel();
        }
        setActive(controller.mode);
        dirty = true;
      });
      const toOurs = (m) => [m[0], m[4], -m[8], m[1], m[5], -m[9], -m[2], -m[6], m[10]];
      const onFrame = (now, frame) => {
        if (!xrSession) return;
        session.requestAnimationFrame(onFrame);
        const pose = frame.getViewerPose(ref);
        if (!pose) return;
        const head = toOurs(pose.transform.matrix);
        if (xrOffset === null) xrOffset = headingOf(controller.camMatrix()) - headingOf(head);
        const rot = rotY(xrOffset);
        xrGaze = mat3Apply(mat3Mul(rot, head), [0, 0, 1]);
        updateGaze(now);
        const hp = pose.transform.position;
        // WebXR : écart réel des yeux donné par le casque, réduit si besoin pour le confort.
        const xrScale = updateComfort(mat3Mul(rot, head)) ? comfort.half / EYE_HALF_GAP : 0;
        // Déplacement réel de la tête (casque à suivi de position) : on se déplace dans la pièce, à
        // l'échelle réelle, depuis l'endroit où l'on était en arrivant sur la photo.
        tickHeadTravel();
        const headPos = [hp.x, hp.y, -hp.z];
        if (!xrHome) xrHome = headPos;
        const moved = mat3Apply(rot, headPos.map((v, i) => v - xrHome[i])).map((v) => v / reliefScale());
        const k = (controller.headset.relief ?? 1) > 0 && walkActive() ? 1 : 0;
        if (k && headRebase) {
          for (let i = 0; i < 3; i++) xrWalk[i] = headRebase[i] - moved[i];
          headRebase = null;
        }
        if (k) setWalk(moved.map((v, i) => v + xrWalk[i]));
        fusionTick(now);
        const eyes = pose.views.map((view) => {
          const vp = layer.getViewport(view);
          const P = view.projectionMatrix;
          return {
            vp: [vp.x, vp.y, vp.width, vp.height],
            cam: mat3Mul(rot, toOurs(view.transform.matrix)),
            proj: [1 / P[0], P[8] / P[0], 1 / P[5], P[9] / P[5]],
            // Écart réel des yeux donné par le casque (repère WebXR : z vers l'arrière).
            offset: xrScale || k
              ? mat3Apply(rot, [view.transform.position.x - hp.x, view.transform.position.y - hp.y, -(view.transform.position.z - hp.z)]).map((v, i) => v * xrScale + (k ? walk[i] : 0))
              : null,
          };
        });
        const xrFrame = { mode: 'persp', eyes };
        applyFusion(xrFrame);
        renderer.draw({ ...xrFrame, framebuffer: layer.framebuffer, hotAlpha: updateHotAlpha(now, null), hotSel: sel, dwell, hotSize: (controller.headset.targetSize ?? 2.2) * DEG, reticle: 0 });
      };
      session.requestAnimationFrame(onFrame);
    } catch (e) {
      toast('WebXR : ' + e.message);
    }
  }

  // ---------- scénarios ----------
  // Enregistrement : photo affichée et direction du regard, à chaque image. Lecture : les photos
  // s'enchaînent comme enregistré ; en tactile, la vue suit aussi l'enregistrement (au gyroscope et au
  // casque, chacun garde la tête libre : seules les photos changent, orientées comme à l'enregistrement).
  // Toucher l'écran (ou ⏹) rend la main ; à la fin, on continue librement.
  const scnList = scenarios.slice();
  let rec = null; // { r, t0 }
  let play = null; // { s, t, last, waiting }
  const scnBar = $('.ps-scnbar');
  const viewNow = () => {
    const m = controller.camMatrix();
    return { yaw: headingOf(m) / DEG, pitch: Math.asin(Math.max(-1, Math.min(1, m[5]))) / DEG };
  };
  function showBar(text, stopLabel) {
    scnBar.hidden = false;
    $('.ps-scn-text').textContent = text;
    $('.ps-scn-stop').textContent = stopLabel;
  }
  function startRecording() {
    if (play) stopPlayback(null);
    rec = { r: createRecorder(), t0: performance.now() };
    root.dataset.scenario = 'recording';
    showBar('⏺ Enregistrement 0:00', '⏹ Terminer');
    toast('Enregistrement du scénario : déplacez-vous (vue, liens) ; ⏹ pour terminer.', 4000);
  }
  function stopRecording() {
    if (!rec) return;
    const t = (performance.now() - rec.t0) / 1000;
    const r = rec.r;
    rec = null;
    scnBar.hidden = true;
    delete root.dataset.scenario;
    if (t < 1) return toast('Scénario trop court : rien n’est gardé.');
    const name = window.prompt('Nom du scénario :', `Scénario ${scnList.length + 1}`);
    if (name === null) return toast('Scénario abandonné.');
    const s = r.finish(name.trim() || `Scénario ${scnList.length + 1}`, t);
    scnList.push(s);
    if (onScenarios) onScenarios(scnList.slice());
    toast(`Scénario « ${s.name} » enregistré (${fmtTime(scenarioDuration(s))}). Envoyez-le depuis 🎞 Scénarios.`, 5000);
    renderScenarios();
  }
  function startPlayback(s0) {
    const s = scenarioFor(s0, (f) => byFile.has(scenarioFileKey(f)));
    if (!s) return toast('Ce scénario passe par des photos absentes de cette visite.');
    if (rec) stopRecording();
    stopVideo();
    play = { s, t: 0, last: performance.now(), waiting: false, dur: scenarioDuration(s), first: true };
    root.dataset.scenario = 'playing';
    showBar('▶ ' + s.name, '⏹ Reprendre la main');
    $('.ps-scn').hidden = true;
  }
  function stopPlayback(msg) {
    if (!play) return;
    play = null;
    scnBar.hidden = true;
    delete root.dataset.scenario;
    // Les cibles restent un instant inactives : on ne part pas aussitôt vers une autre photo.
    arrivedAt = performance.now();
    if (msg) toast(msg, 4000);
    dirty = true;
  }
  function scenarioTick(now) {
    if (rec && current && !going) {
      const t = (now - rec.t0) / 1000;
      const v = viewNow();
      rec.r.sample(t, fileOf(current), v.yaw, v.pitch);
      $('.ps-scn-text').textContent = '⏺ Enregistrement ' + fmtTime(t);
    }
    if (!play) return;
    if (play.waiting) {
      play.last = now;
      return;
    }
    play.t += Math.max(0, now - play.last) / 1000;
    play.last = now;
    if (play.t >= play.dur) return stopPlayback('Fin du scénario : continuez librement.');
    const at = scenarioAt(play.s, play.t);
    const photo = byFile.get(scenarioFileKey(at.file));
    if (photo !== current) {
      play.waiting = true;
      const p = play;
      go(photo.id, true, { yaw: at.yaw, pitch: at.pitch }).then(() => {
        if (play !== p) return;
        if (current !== photo) return stopPlayback('Le scénario s’arrête : une photo n’a pas pu être chargée.');
        p.waiting = false;
        p.first = false;
        p.last = performance.now();
      });
      return;
    }
    // Au gyroscope / au casque, la tête reste libre.
    if (controller.mode !== 'gyro' && !controller.stereo) {
      controller.yaw = at.yaw * DEG;
      controller.pitch = at.pitch * DEG;
      dirty = true;
    }
    $('.ps-scn-text').textContent = `▶ ${play.s.name} ${fmtTime(play.t)} / ${fmtTime(play.dur)}`;
  }
  // Toucher la vue (souris, doigt, molette, clavier) pendant la lecture : on reprend la main.
  const takeOver = () => play && stopPlayback('Vous avez repris la main : continuez librement.');
  canvas.addEventListener('pointerdown', () => !controller.stereo && takeOver());
  canvas.addEventListener('wheel', takeOver, { passive: true });
  $('.ps-scn-stop').addEventListener('click', () => (rec ? stopRecording() : takeOver()));

  const scnPanel = $('.ps-scn');
  function renderScenarios() {
    scnPanel.innerHTML = `<h3>Scénarios de visite</h3>
      <p class="ps-note">Enregistrez un déplacement (photos parcourues, direction du regard), puis rejouez-le ou envoyez-le. Pendant la lecture, touchez l’écran pour reprendre la main ; à la fin, vous continuez librement.</p>`;
    const recBtn = el('button', 'ps-btn ps-scn-rec', rec ? '⏹ Terminer l’enregistrement' : '⏺ Enregistrer un scénario');
    recBtn.addEventListener('click', () => {
      scnPanel.hidden = true;
      if (rec) stopRecording();
      else startRecording();
    });
    scnPanel.appendChild(recBtn);
    if (!scnList.length) scnPanel.appendChild(el('p', 'ps-note', 'Aucun scénario pour l’instant.'));
    const share = el('div', 'ps-scn-share');
    share.hidden = true;
    scnList.forEach((s, i) => {
      const row = el('div', 'ps-scn-item');
      row.appendChild(el('span', 'ps-scn-name', `${s.name.replace(/</g, '&lt;')} <small>${fmtTime(scenarioDuration(s))}</small>`));
      const bPlay = el('button', 'ps-btn ps-scn-play', '▶');
      bPlay.title = 'Lire ce scénario';
      bPlay.addEventListener('click', () => startPlayback(s));
      row.appendChild(bPlay);
      if (scenarioLink) {
        const bSend = el('button', 'ps-btn ps-scn-send', '🔗');
        bSend.title = 'Lien à envoyer : ouvre la visite et joue ce scénario';
        bSend.addEventListener('click', async () => {
          let link;
          try {
            link = await scenarioLink(s);
          } catch (e) {
            return toast(e.message, 6000);
          }
          share.hidden = false;
          share.innerHTML = '<label>Lien à envoyer<input type="text" readonly></label>';
          const inp = share.querySelector('input');
          inp.value = link;
          inp.select();
          try {
            if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: s.name, url: link });
            else {
              await navigator.clipboard.writeText(link);
              toast('Lien copié : collez-le dans un message.');
            }
          } catch (e) {
            // partage annulé ou presse-papiers indisponible : le lien reste affiché
          }
        });
        row.appendChild(bSend);
      }
      const bDel = el('button', 'ps-btn ps-scn-del', '🗑');
      bDel.title = 'Supprimer ce scénario';
      bDel.addEventListener('click', () => {
        if (!window.confirm(`Supprimer le scénario « ${s.name} » ?`)) return;
        scnList.splice(i, 1);
        if (onScenarios) onScenarios(scnList.slice());
        renderScenarios();
      });
      row.appendChild(bDel);
      scnPanel.appendChild(row);
    });
    scnPanel.appendChild(share);
    const close = el('button', 'ps-btn ps-close-panel', 'Fermer');
    close.addEventListener('click', () => (scnPanel.hidden = true));
    scnPanel.appendChild(close);
  }
  $('.ps-scn-btn').addEventListener('click', () => {
    renderScenarios();
    scnPanel.hidden = !scnPanel.hidden;
  });

  // --- Interface ---
  root.querySelectorAll('.ps-mode').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('.ps-fs').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else enterFullscreen(false);
  });
  $('.ps-exit-vr').addEventListener('click', () => {
    setMode('touch');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });
  if (onExit) $('.ps-back').addEventListener('click', () => onExit(current && current.id));
  if (onPlan) $('.ps-plan').addEventListener('click', () => onPlan(current && current.id));
  if (onEdit) {
    $('.ps-edit').addEventListener('click', () => {
      if (!current) return;
      const m = controller.camMatrix();
      onEdit(current.id, { yaw: headingOf(m), pitch: Math.asin(Math.max(-1, Math.min(1, m[5]))) });
    });
  }

  const list = $('.ps-list');
  // Recherche insensible à la casse et aux accents (tous les mots doivent figurer).
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  $('.ps-list-btn').addEventListener('click', () => {
    list.innerHTML = `<h3>${title || 'Photos'}</h3>`;
    const search = el('input', 'ps-search');
    search.type = 'search';
    search.placeholder = '🔍 Rechercher une photo';
    list.appendChild(search);
    const items = [];
    search.addEventListener('input', () => {
      const words = norm(search.value).split(/\s+/).filter(Boolean);
      items.forEach(({ b, text }) => (b.hidden = !words.every((w) => text.includes(w))));
    });
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const first = items.find(({ b }) => !b.hidden);
      if (first) first.b.click();
    });
    photos.forEach((p) => {
      const b = el('button', 'ps-list-item' + (current && p.id === current.id ? ' active' : ''));
      b.textContent = displayName(p.name);
      items.push({ b, text: norm(p.name + ' ' + (p.fileName || '')) });
      b.addEventListener('click', () => {
        list.hidden = true;
        go(p.id);
      });
      list.appendChild(b);
    });
    const close = el('button', 'ps-btn ps-close-panel', 'Fermer');
    close.addEventListener('click', () => (list.hidden = true));
    list.appendChild(close);
    list.hidden = false;
    if (!matchMedia('(pointer: coarse)').matches) search.focus();
  });

  const hs = $('.ps-headset');
  const syncHeadset = () => {
    const sw = hs.querySelector('[name=swapEyes]');
    if (sw) sw.checked = !!controller.headset.swapEyes;
    hs.querySelector('[name=arTrack]').checked = !!controller.headset.arTrack;
    hs.querySelector('.ps-ar').hidden = !arSupported;
    hs.querySelectorAll('input[type=range]').forEach((i) => {
      i.value = controller.headset[i.name];
      i.previousElementSibling.textContent = i.name === 'eyeFov' || i.name === 'targetSize' || i.name === 'targetAppear' ? i.value + '°' : i.name === 'sep' ? i.value + ' %' : i.name === 'relief' ? '× ' + i.value : i.value;
    });
  };
  hs.querySelector('[name=arTrack]').addEventListener('change', (e) => {
    controller.headset.arTrack = e.target.checked;
    saveHeadsetSettings(controller.headset);
  });
  hs.querySelector('.ps-ar-start').addEventListener('click', async () => {
    controller.headset.arTrack = true;
    saveHeadsetSettings(controller.headset);
    hs.hidden = true;
    await startAR();
  });
  hs.querySelector('[name=swapEyes]').addEventListener('change', (e) => {
    controller.headset.swapEyes = e.target.checked;
    saveHeadsetSettings(controller.headset);
    dirty = true;
  });
  hs.querySelectorAll('input[type=range]').forEach((i) =>
    i.addEventListener('input', () => {
      controller.headset[i.name] = parseFloat(i.value);
      saveHeadsetSettings(controller.headset);
      syncHeadset();
      dirty = true;
    })
  );
  hs.querySelectorAll('[data-preset]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.preset;
      Object.assign(controller.headset, k === 'reset' ? DEFAULT_HEADSET : HEADSET_PRESETS[k]);
      saveHeadsetSettings(controller.headset);
      syncHeadset();
      dirty = true;
    })
  );
  $('.ps-vr-settings').addEventListener('click', () => {
    syncHeadset();
    hs.hidden = !hs.hidden;
  });
  hs.querySelector('.ps-close-panel').addEventListener('click', () => (hs.hidden = true));

  if (navigator.xr && navigator.xr.isSessionSupported) {
    navigator.xr.isSessionSupported('immersive-vr').then((ok) => ($('.ps-xr').hidden = !ok)).catch(() => {});
    navigator.xr.isSessionSupported('immersive-ar').then((ok) => (arSupported = !!ok)).catch(() => {});
  }

  const onResize = () => (dirty = true);
  window.addEventListener('resize', onResize);
  // Flèches gauche / droite du clavier : photo précédente / suivante (la direction de vue est conservée).
  const onKey = (e) => {
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    // Déplacement dans la pièce : Z Q S D (AZERTY) ou W A S D (QWERTY), tenues.
    const wk = !e.ctrlKey && !e.metaKey && !e.altKey && WALK_KEYS[String(e.key).toLowerCase()];
    if (wk && walkActive()) {
      e.preventDefault();
      if (!walkKeys.has(wk)) takeOver();
      walkKeys.add(wk);
      dirty = true;
      return;
    }
    // Casque : télécommande Bluetooth ou clavier → flèches pour tourner la vue, Entrée pour ouvrir le lien.
    if (controller.stereo && current) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        return turn(e.key === 'ArrowRight' ? TURN_STEP : -TURN_STEP);
      }
      // Haut / bas : un pas en avant ou en arrière (relief).
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && walkActive()) {
        e.preventDefault();
        return walkStep(e.key === 'ArrowUp' ? 1 : -1, 0);
      }
      if ((e.key === 'Enter' || e.key === ' ') && sel >= 0) {
        e.preventDefault();
        return follow(sel);
      }
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    takeOver();
    if (!current || photos.length < 2) return;
    e.preventDefault();
    const i = photos.findIndex((x) => x.id === current.id);
    go(photos[(i + (e.key === 'ArrowRight' ? 1 : -1) + photos.length) % photos.length].id);
  };
  window.addEventListener('keydown', onKey);
  setActive('touch');
  raf = requestAnimationFrame(loop);
  // Scénario joué dès l'ouverture (lien reçu) : on commence par sa première photo.
  const auto = autoScenario ? scenarioFor(autoScenario, (f) => byFile.has(scenarioFileKey(f))) : null;
  const first = auto ? byFile.get(scenarioFileKey(scenarioAt(auto, 0).file)) : null;
  const v0 = auto ? scenarioAt(auto, 0) : null;
  go(first ? first.id : startId && byId.has(startId) ? startId : photos[0] && photos[0].id, false, first ? { yaw: v0.yaw, pitch: v0.pitch } : null).then(() => {
    if (auto && !disposed) startPlayback(auto);
  });

  return {
    go,
    playScenario: (s) => startPlayback(s),
    // Direction de la vue (reprise du travail) : { yaw, pitch } en radians.
    currentView() {
      const m = controller.camMatrix();
      return { yaw: headingOf(m), pitch: Math.asin(Math.max(-1, Math.min(1, m[5]))) };
    },
    get scenarios() {
      return scnList.slice();
    },
    dispose() {
      disposed = true;
      stopVideo(false);
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      cancelAnimationFrame(walkAnim);
      if (xrSession) xrSession.end().catch(() => {});
      if (arSession) arSession.end().catch(() => {});
      lockScreen(false);
      controller.dispose();
      renderer.dispose();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      root.remove();
    },
  };
}

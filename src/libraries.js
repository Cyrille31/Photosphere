// Une bibliothèque par dossier de travail : chaque dossier a sa propre base IndexedDB (photos converties,
// réglages, plan, reliefs) ; on passe de l'un à l'autre sans reconversion et sans rien écrire dans
// l'autre dossier. Le registre (base « photosphere-libraries ») retient pour chaque bibliothèque le
// dossier lié, la date d'utilisation et l'endroit où l'on s'était arrêté (écran, photo, vue).
// La bibliothèque d'origine garde la base « photosphere ».

const REG_DB = 'photosphere-libraries';
const ACTIVE_KEY = 'ps-library';
export const DEFAULT_ID = 'default';
export const DEFAULT_DB = 'photosphere';

let regPromise = null;
function reg() {
  if (!regPromise) {
    regPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(REG_DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('libs', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return regPromise;
}

async function regTx(mode, fn) {
  const d = await reg();
  return new Promise((resolve, reject) => {
    const t = d.transaction('libs', mode);
    let result;
    const r = fn(t.objectStore('libs'));
    if (r) r.onsuccess = () => (result = r.result);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const listLibraries = async () => ((await regTx('readonly', (s) => s.getAll())) || []).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
export const getLibrary = (id) => regTx('readonly', (s) => s.get(id));
export const putLibrary = (lib) => regTx('readwrite', (s) => s.put(lib));
export async function updateLibrary(id, patch) {
  const cur = (await getLibrary(id)) || { id, dbName: id === DEFAULT_ID ? DEFAULT_DB : `${DEFAULT_DB}-${id}` };
  const next = { ...cur, ...patch };
  await putLibrary(next);
  return next;
}
export const removeLibrary = (id) => regTx('readwrite', (s) => s.delete(id));

export function activeLibraryId() {
  try {
    return localStorage.getItem(ACTIVE_KEY) || DEFAULT_ID;
  } catch (e) {
    return DEFAULT_ID;
  }
}
export function setActiveLibraryId(id) {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch (e) {
    // non mémorisé : on reste sur la bibliothèque d'origine
  }
}

// Base IndexedDB de la bibliothèque active.
export async function activeLibrary() {
  const id = activeLibraryId();
  const lib = await getLibrary(id).catch(() => null);
  if (lib) return lib;
  return { id: DEFAULT_ID, dbName: DEFAULT_DB };
}

export function newLibraryId() {
  return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Bibliothèque déjà liée à ce dossier (même dossier sur le disque), s'il y en a une.
export async function findByHandle(handle) {
  for (const lib of await listLibraries()) {
    if (!lib.handle || !lib.handle.isSameEntry) continue;
    try {
      if (await lib.handle.isSameEntry(handle)) return lib;
    } catch (e) {
      // dossier disparu
    }
  }
  return null;
}

// Libère l'espace d'une bibliothèque (photos converties, reliefs) : le dossier reste connu ; ses photos
// seront relues et reconverties à la prochaine ouverture (photosphere.json garde les réglages).
export async function freeLibrary(id) {
  const lib = await getLibrary(id);
  if (!lib) return;
  await new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase(lib.dbName);
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
    r.onblocked = () => resolve();
  });
  await putLibrary({ ...lib, freed: true, photos: 0 });
}

// Écran où l'on s'était arrêté, d'après l'adresse (#/view/id, #/edit/id, #/plan).
export function resumeFromHash(hash, photos, view) {
  const m = String(hash || '').match(/^#\/(view|edit)\/(.+)$/);
  const screen = m ? (m[1] === 'view' ? 'viewer' : 'editor') : hash === '#/plan' ? 'plan' : 'library';
  const p = m && photos.find((x) => x.id === m[2]);
  return { screen: p || !m ? screen : 'library', ...(p ? { file: p.fileName } : {}), ...(p && view ? { view } : {}) };
}

// Adresse à rouvrir pour une reprise (photo retrouvée par son nom de fichier).
export function hashFromResume(resume, photos) {
  if (!resume) return '#/';
  if (resume.screen === 'plan') return '#/plan';
  if (resume.screen === 'viewer' || resume.screen === 'editor') {
    const key = String(resume.file || '').toLowerCase();
    const p = photos.find((x) => String(x.fileName || '').toLowerCase() === key);
    if (p) return (resume.screen === 'viewer' ? '#/view/' : '#/edit/') + p.id;
  }
  return '#/';
}

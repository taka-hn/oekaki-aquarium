const DB_NAME = 'oekaki-aquarium-db';
const STORE_CREATURES = 'creatures';
const SETTINGS_PREFIX = 'oekaki_aquarium_setting_';

let dbPromise = null;

/**
 * IndexedDB を開く。
 * バージョン番号を固定せず既存バージョン（v1/v2どちらでも）をそのまま開くことで、
 * 別タブが開いたままでも onblocked によるフリーズや VersionError を絶対に起こさない設計。
 * @returns {Promise<IDBDatabase>}
 */
export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_CREATURES)) {
        const store = db.createObjectStore(STORE_CREATURES, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // 他タブからの将来のバージョン変更をブロックしないよう自動クローズ設定
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };

      // 万が一空DBでストアが無い場合のみ安全に再作成
      if (!db.objectStoreNames.contains(STORE_CREATURES)) {
        const nextVer = db.version + 1;
        db.close();
        dbPromise = null;
        const upReq = indexedDB.open(DB_NAME, nextVer);
        upReq.onupgradeneeded = (ev) => {
          const udb = ev.target.result;
          if (!udb.objectStoreNames.contains(STORE_CREATURES)) {
            const store = udb.createObjectStore(STORE_CREATURES, { keyPath: 'id' });
            store.createIndex('createdAt', 'createdAt', { unique: false });
          }
        };
        upReq.onsuccess = () => resolve(upReq.result);
        upReq.onerror = () => reject(upReq.error);
        return;
      }

      resolve(db);
    };

    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('DB_BLOCKED'));
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

export async function addCreature(creature) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CREATURES, 'readwrite');
    tx.objectStore(STORE_CREATURES).put(creature);
    tx.oncomplete = () => resolve(creature);
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateCreature(creature) {
  return addCreature(creature);
}

export async function getAllCreatures() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CREATURES, 'readonly');
    const request = tx.objectStore(STORE_CREATURES).getAll();
    request.onsuccess = () => {
      const list = request.result || [];
      list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      resolve(list);
    };
    request.onerror = () => reject(request.error);
  });
}

export async function deleteCreature(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CREATURES, 'readwrite');
    tx.objectStore(STORE_CREATURES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllCreatures() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CREATURES, 'readwrite');
    tx.objectStore(STORE_CREATURES).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * 軽量な設定値（音量ON/OFF等）は DB バージョン変更不要な localStorage に安全保存
 */
export async function getSetting(key, defaultValue = null) {
  try {
    const raw = window.localStorage.getItem(SETTINGS_PREFIX + key);
    if (raw === null) return defaultValue;
    return JSON.parse(raw);
  } catch {
    return defaultValue;
  }
}

export async function setSetting(key, value) {
  try {
    window.localStorage.setItem(SETTINGS_PREFIX + key, JSON.stringify(value));
  } catch {
    // プライベートモード等では無視
  }
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    // 非対応ブラウザでは無視
  }
  return false;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl).split(',');
  if (parts.length < 2) throw new Error('不正な画像データです');
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(parts[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function exportBackupJson() {
  const records = await getAllCreatures();
  const serialized = [];
  for (const r of records) {
    if (!r.imageBlob) continue;
    const imageDataUrl = await blobToDataUrl(r.imageBlob);
    serialized.push({
      id: r.id,
      name: r.name || '',
      memo: r.memo || '',
      width: r.width,
      height: r.height,
      facing: r.facing || 'right',
      swimProfile: r.swimProfile,
      eatCount: Number(r.eatCount) || 0,
      favoriteFood: r.favoriteFood || null,
      favoriteDiscovered: Boolean(r.favoriteDiscovered),
      visibleInTank: r.visibleInTank !== false,
      createdAt: r.createdAt || Date.now(),
      imageDataUrl,
    });
  }
  return JSON.stringify({
    app: 'oekaki-aquarium',
    version: 2,
    exportedAt: new Date().toISOString(),
    creatures: serialized,
  });
}

export async function importBackupJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || parsed.app !== 'oekaki-aquarium' || !Array.isArray(parsed.creatures)) {
    throw new Error('INVALID_BACKUP_FORMAT');
  }
  let count = 0;
  for (const item of parsed.creatures) {
    if (!item || !item.id || !item.imageDataUrl) continue;
    const blob = dataUrlToBlob(item.imageDataUrl);
    await addCreature({
      id: item.id,
      name: item.name || '',
      memo: item.memo || '',
      imageBlob: blob,
      width: item.width || 200,
      height: item.height || 150,
      facing: item.facing === 'left' ? 'left' : 'right',
      swimProfile: item.swimProfile || null,
      eatCount: Number(item.eatCount) || 0,
      favoriteFood: ['normal', 'dash', 'float'].includes(item.favoriteFood) ? item.favoriteFood : null,
      favoriteDiscovered: Boolean(item.favoriteDiscovered),
      visibleInTank: item.visibleInTank !== false,
      createdAt: item.createdAt || Date.now(),
    });
    count++;
  }
  return count;
}

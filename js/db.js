const DB_NAME = 'oekaki-aquarium-db';
const DB_VERSION = 2;
const STORE_CREATURES = 'creatures';
const STORE_SETTINGS = 'settings';

let dbPromise = null;

/**
 * IndexedDB を開く（既存データを保持しつつストアを作成・拡張）
 * @returns {Promise<IDBDatabase>}
 */
export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_CREATURES)) {
        const store = db.createObjectStore(STORE_CREATURES, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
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

export async function getSetting(key, defaultValue = null) {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_SETTINGS, 'readonly');
      const req = tx.objectStore(STORE_SETTINGS).get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : defaultValue);
      req.onerror = () => resolve(defaultValue);
    });
  } catch {
    return defaultValue;
  }
}

export async function setSetting(key, value) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readwrite');
      tx.objectStore(STORE_SETTINGS).put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage errors for non-critical settings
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

/**
 * Blob を Base64 データ URL へ変換（オフラインバックアップ書き出し用）
 */
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Base64 データ URL を Blob に戻す（オフラインバックアップ復元用）
 */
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

/**
 * 端末内データを JSON バックアップ文字列として書き出す（完全ローカル処理）
 */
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
      visibleInTank: r.visibleInTank !== false,
      createdAt: r.createdAt || Date.now(),
      imageDataUrl,
    });
  }
  return JSON.stringify({
    app: 'oekaki-aquarium',
    version: 1,
    exportedAt: new Date().toISOString(),
    creatures: serialized,
  });
}

/**
 * JSON バックアップ文字列から端末内 IndexedDB へ復元する（重複 ID は上書き）
 * @returns {Promise<number>} 復元した件数
 */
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
      visibleInTank: item.visibleInTank !== false,
      createdAt: item.createdAt || Date.now(),
    });
    count++;
  }
  return count;
}

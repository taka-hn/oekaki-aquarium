const DB_NAME = 'oekaki-aquarium-db';
const DB_VERSION = 1;
const STORE_CREATURES = 'creatures';

let dbPromise = null;

/**
 * IndexedDB を開く（初回はオブジェクトストアを作成）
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
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

/**
 * 新しい生き物を端末内 IndexedDB に保存する
 * @param {object} creature
 * @returns {Promise<object>}
 */
export async function addCreature(creature) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CREATURES, 'readwrite');
    tx.objectStore(STORE_CREATURES).put(creature);
    tx.oncomplete = () => resolve(creature);
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * 保存済みのすべての生き物を作成順に取得する
 * @returns {Promise<Array<object>>}
 */
export async function getAllCreatures() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CREATURES, 'readonly');
    const store = tx.objectStore(STORE_CREATURES);
    const request = store.getAll();
    request.onsuccess = () => {
      const list = request.result || [];
      list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      resolve(list);
    };
    request.onerror = () => reject(request.error);
  });
}

/**
 * 指定した ID の生き物を削除する
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function deleteCreature(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CREATURES, 'readwrite');
    tx.objectStore(STORE_CREATURES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * すべての生き物データを削除する
 * @returns {Promise<void>}
 */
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
 * 対応ブラウザで永続ストレージ権限をリクエストする（自動消去対策）
 * @returns {Promise<boolean>}
 */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    // 非対応ブラウザや制限環境では無視
  }
  return false;
}

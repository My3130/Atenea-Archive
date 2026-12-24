// ============================================================================
// SRC/STATE/VAULT-DB.JS - Motor IndexedDB Unificado (AteneaVaultDB v2)
// ============================================================================

import {
  STORAGE_KEY,
  library,
  setLibrary,
  state,
  blobUrlCache,
  queueDeferredRender,
  registerLibrarySaver
} from './store.js';

import { registerTaxonomyContext } from './taxonomy.js';

export const IDB_NAME = 'AteneaVaultDB';
export const IDB_VERSION = 2;
export const STORE_BG = 'background_assets';
export const STORE_LIBRARY = 'library_items';
export const STORE_COVERS = 'cover_assets';

const IDB_KEY_CUSTOM_IMAGE = 'custom_bg_blob';

let dbInstance = null;

export function openVaultDB() {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);

    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_BG)) {
        db.createObjectStore(STORE_BG);
      }
      if (!db.objectStoreNames.contains(STORE_LIBRARY)) {
        db.createObjectStore(STORE_LIBRARY);
      }
      if (!db.objectStoreNames.contains(STORE_COVERS)) {
        db.createObjectStore(STORE_COVERS);
      }
    };

    request.onsuccess = () => {
      dbInstance = request.result;
      resolve(dbInstance);
    };

    request.onerror = () => reject(request.error);
  });
}

/**
 * Inicializa y migra transparentemente los datos existentes de localStorage hacia IndexedDB,
 * y pre-carga instantáneamente todas las portadas en el mapa de memoria RAM (blobUrlCache).
 */
export async function initAteneaVault(onReadyCallback) {
  try {
    const db = await openVaultDB();

    // 1. Pre-cargar TODAS las portadas de IndexedDB hacia la RAM al arrancar (Acceso 100% Offline)
    try {
      const tx = db.transaction(STORE_COVERS, 'readonly');
      const store = tx.objectStore(STORE_COVERS);
      await new Promise((resolve) => {
        const req = store.openCursor();
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            if (cursor.value instanceof Blob) {
              const id = String(cursor.key);
              if (!blobUrlCache.has(id)) {
                blobUrlCache.set(id, URL.createObjectURL(cursor.value));
              }
            }
            cursor.continue();
          } else {
            resolve(true);
          }
        };
        req.onerror = () => resolve(true);
      });
    } catch (coverErr) {
      console.warn('No se pudieron pre-cargar las portadas locales al arrancar:', coverErr);
    }

    // 2. Cargar Biblioteca de Obras
    const items = await new Promise((resolve) => {
      const tx = db.transaction(STORE_LIBRARY, 'readonly');
      const store = tx.objectStore(STORE_LIBRARY);
      const req = store.get('all_items');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });

    if (items && Array.isArray(items) && items.length > 0) {
      setLibrary(items);
    } else if (library.length > 0) {
      await saveLibraryToIDB();
    }

    if (typeof onReadyCallback === 'function') {
      onReadyCallback();
    }
  } catch (err) {
    console.warn('Fallback a memoria local:', err);
    if (typeof onReadyCallback === 'function') onReadyCallback();
  }
}

export async function saveLibraryToIDB() {
  try {
    const db = await openVaultDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LIBRARY, 'readwrite');
      const store = tx.objectStore(STORE_LIBRARY);
      const req = store.put(library, 'all_items');
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.error('Error al persistir en IndexedDB:', e);
    return false;
  }
}

/**
 * Guarda la biblioteca en IndexedDB de forma asíncrona no bloqueante y delega
 * la copia de seguridad de localStorage a un hilo ocioso (requestIdleCallback)
 * para garantizar cero congelamientos de interfaz.
 */
export function saveLibrary(onSavedCallback) {
  saveLibraryToIDB().catch(() => {});

  const persistLocalStorageIdle = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
    } catch (e) {
      console.warn('localStorage lleno o inaccesible, datos protegidos en IndexedDB.');
    }
  };

  if ('requestIdleCallback' in window) {
    requestIdleCallback(persistLocalStorageIdle, { timeout: 1000 });
  } else {
    setTimeout(persistLocalStorageIdle, 0);
  }

  if (typeof onSavedCallback === 'function') {
    if (state.isDragging) {
      queueDeferredRender(onSavedCallback);
    } else {
      onSavedCallback();
    }
  }
}

export async function saveCustomBackgroundBlob(blob) {
  try {
    const db = await openVaultDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BG, 'readwrite');
      const store = tx.objectStore(STORE_BG);
      const req = store.put(blob, IDB_KEY_CUSTOM_IMAGE);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.error('Error al guardar fondo en IndexedDB:', e);
    return false;
  }
}

export async function getCustomBackgroundBlob() {
  try {
    const db = await openVaultDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BG, 'readonly');
      const store = tx.objectStore(STORE_BG);
      const req = store.get(IDB_KEY_CUSTOM_IMAGE);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return null;
  }
}

export async function deleteCustomBackgroundBlob() {
  try {
    const db = await openVaultDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BG, 'readwrite');
      const store = tx.objectStore(STORE_BG);
      const req = store.delete(IDB_KEY_CUSTOM_IMAGE);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return false;
  }
}

registerLibrarySaver(saveLibrary);
registerTaxonomyContext(() => library, saveLibrary);

// ============================================================================
// SRC/STATE/COVERS.JS - Caché de Portadas, Compresión 420px WebP y Purga
// ============================================================================

import { blobUrlCache } from './store.js';
import { openVaultDB, STORE_COVERS } from './vault-db.js';

export { blobUrlCache };

/**
 * Actualiza blobUrlCache con un nuevo Blob de portada y sustituye el src de
 * cualquier <img> visible en el DOM antes de revocar la URL anterior.
 * @param {string} itemId
 * @param {Blob} blob
 */
export function replaceCoverUrlInCache(itemId, blob) {
  if (!itemId || !(blob instanceof Blob)) return;
  const cacheKey = String(itemId);
  const oldUrl = blobUrlCache.get(cacheKey);
  const newUrl = URL.createObjectURL(blob);
  blobUrlCache.set(cacheKey, newUrl);

  if (oldUrl) {
    document.querySelectorAll('img').forEach((img) => {
      if (img.src === oldUrl || img.getAttribute('src') === oldUrl) {
        img.src = newUrl;
      }
    });
    URL.revokeObjectURL(oldUrl);
  }
}

/**
 * Comprime y redimensiona un Blob de portada a un máximo de 420x640px en WebP
 * para reducir drásticamente la memoria gráfica (GpuImageDecodeCache) en WebView2.
 */
export async function compressCoverBlob(rawBlob, maxWidth = 420, quality = 0.85) {
  if (!(rawBlob instanceof Blob) || rawBlob.size < 20 * 1024) return rawBlob;

  const maxHeight = 640;
  let bitmap = null;

  try {
    bitmap = await createImageBitmap(rawBlob);
    if (!bitmap || bitmap.width <= 0 || bitmap.height <= 0) {
      return rawBlob;
    }

    const withinDimensions = bitmap.width <= maxWidth && bitmap.height <= maxHeight;
    if (withinDimensions && rawBlob.size <= 140 * 1024) {
      return rawBlob;
    }

    const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawBlob;

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();
    bitmap = null;

    const compressed = await new Promise((resolve) => {
      canvas.toBlob((res) => resolve(res), 'image/webp', quality);
    });
    canvas.width = 0;
    canvas.height = 0;

    if (!(compressed instanceof Blob)) return rawBlob;
    if (!withinDimensions) return compressed;
    return compressed.size < rawBlob.size ? compressed : rawBlob;
  } catch (e) {
    return rawBlob;
  } finally {
    if (bitmap) {
      try {
        bitmap.close();
      } catch (_) {}
    }
  }
}

/**
 * Descarga una imagen remota, la comprime a 420px WebP y la almacena en IndexedDB.
 * @param {string} itemId - UUID de la obra.
 * @param {string} url - URL remota de la imagen (HTTP/HTTPS).
 */
export async function cacheCoverLocally(itemId, url) {
  if (!itemId || !url || !url.startsWith('http')) return;

  if (blobUrlCache.has(itemId)) return;

  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return;

    const rawBlob = await res.blob();
    const optimizedBlob = await compressCoverBlob(rawBlob, 420, 0.85);
    const db = await openVaultDB();

    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_COVERS, 'readwrite');
      const store = tx.objectStore(STORE_COVERS);
      const req = store.put(optimizedBlob, itemId);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });

    const blobUrl = URL.createObjectURL(optimizedBlob);
    blobUrlCache.set(itemId, blobUrl);
  } catch (e) {}
}

/**
 * Optimiza en segundo plano las portadas pesadas o de alta resolución ya almacenadas en IndexedDB
 * sin bloquear el hilo principal ni romper las imágenes visibles en la sesión actual.
 */
export async function optimizeOversizedCoversInBackground() {
  if (localStorage.getItem('atenea_covers_optimized_v2') === 'true') return;

  try {
    const db = await openVaultDB();
    const candidateKeys = [];

    await new Promise((resolve) => {
      const tx = db.transaction(STORE_COVERS, 'readonly');
      const store = tx.objectStore(STORE_COVERS);
      const req = store.openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          if (cursor.value instanceof Blob && cursor.value.size >= 20 * 1024) {
            candidateKeys.push(cursor.key);
          }
          cursor.continue();
        } else {
          resolve(true);
        }
      };
      req.onerror = () => resolve(true);
    });

    const BATCH_PAUSE_MS = 35;
    for (let i = 0; i < candidateKeys.length; i++) {
      const key = candidateKeys[i];
      const rawBlob = await new Promise((resolve) => {
        const tx = db.transaction(STORE_COVERS, 'readonly');
        const store = tx.objectStore(STORE_COVERS);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });

      if (rawBlob instanceof Blob) {
        const compressed = await compressCoverBlob(rawBlob, 420, 0.85);
        if (compressed instanceof Blob && compressed !== rawBlob) {
          const saved = await new Promise((resolve) => {
            const tx = db.transaction(STORE_COVERS, 'readwrite');
            const store = tx.objectStore(STORE_COVERS);
            const req = store.put(compressed, key);
            req.onsuccess = () => resolve(true);
            req.onerror = () => resolve(false);
          });

          if (saved) {
            replaceCoverUrlInCache(key, compressed);
          }
          await new Promise(r => setTimeout(r, BATCH_PAUSE_MS));
          continue;
        }
      }

      if ((i + 1) % 5 === 0) {
        await new Promise(r => setTimeout(r, 12));
      }
    }

    localStorage.setItem('atenea_covers_optimized_v2', 'true');
  } catch (e) {}
}

/**
 * Recupera la imagen local de IndexedDB si existe; de lo contrario devuelve la URL remota.
 * @param {string} itemId - UUID de la obra.
 * @param {string} fallbackUrl - URL remota por defecto.
 * @returns {Promise<string>} URL de objeto local o URL remota.
 */
export async function getCoverBlobUrl(itemId, fallbackUrl) {
  if (blobUrlCache.has(itemId)) {
    return blobUrlCache.get(itemId);
  }

  try {
    const db = await openVaultDB();
    const blob = await new Promise((resolve) => {
      const tx = db.transaction(STORE_COVERS, 'readonly');
      const store = tx.objectStore(STORE_COVERS);
      const req = store.get(itemId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });

    if (blob instanceof Blob) {
      const blobUrl = URL.createObjectURL(blob);
      blobUrlCache.set(itemId, blobUrl);
      return blobUrl;
    }
  } catch (e) {}

  return fallbackUrl || '';
}

/**
 * Elimina físicamente el archivo Blob de la portada de IndexedDB y libera la memoria RAM.
 * @param {string} itemId - UUID de la obra que se elimina.
 */
export async function deleteCachedCover(itemId) {
  if (!itemId) return;

  if (blobUrlCache.has(itemId)) {
    URL.revokeObjectURL(blobUrlCache.get(itemId));
    blobUrlCache.delete(itemId);
  }

  try {
    const db = await openVaultDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_COVERS, 'readwrite');
      const store = tx.objectStore(STORE_COVERS);
      const req = store.delete(itemId);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch (e) {
    return false;
  }
}

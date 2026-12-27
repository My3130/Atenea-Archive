// ============================================================================
// SRC/STATE.JS - Barril Público de Estado, Persistencia, Caché y Taxonomía
// ============================================================================

export {
  STORAGE_KEY,
  API_KEY_STORAGE,
  OMDB_KEY_STORAGE,
  DISCOGS_TOKEN_STORAGE,
  GOOGLE_BOOKS_KEY_STORAGE,
  THEME_STORAGE,
  BG_THEME_STORAGE,
  BG_AUTO_STORAGE,
  COLLECTIONS_STORAGE,
  customCollections,
  library,
  state,
  queueDeferredRender,
  flushDeferredRender,
  saveCustomCollections,
  addCustomCollection,
  deleteCustomCollection,
  addItemToCollection,
  removeItemFromCollection,
  refreshLucide,
  showToast,
  getStatusIconName
} from './state/store.js';

export {
  initAteneaVault,
  saveLibrary,
  saveCustomBackgroundBlob,
  getCustomBackgroundBlob,
  deleteCustomBackgroundBlob
} from './state/vault-db.js';

export {
  blobUrlCache,
  replaceCoverUrlInCache,
  compressCoverBlob,
  cacheCoverLocally,
  optimizeOversizedCoversInBackground,
  getCoverBlobUrl,
  deleteCachedCover
} from './state/covers.js';

export {
  BG_PRESETS,
  isSouthernHemisphere,
  detectSeasonByMonth,
  applyBackgroundTheme
} from './state/background.js';

export {
  getItemFingerprint,
  isItemDuplicate,
  classifyDuplicate,
  cleanEditionValue,
  canonicalizeTag,
  canonicalizeTags,
  canonicalizeCountry,
  sanitizeLibraryData,
  COUNTRY_FLAGS
} from './state/taxonomy.js';

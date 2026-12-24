// ============================================================================
// SRC/STATE/STORE.JS - Estado Global, Constantes, Colecciones y Helpers UI
// ============================================================================

import { sanitizeToastText } from './taxonomy.js';

export const STORAGE_KEY = 'mediavault_items';
export const API_KEY_STORAGE = 'mediavault_gemini_key';
export const OMDB_KEY_STORAGE = 'mediavault_omdb_key';
export const DISCOGS_TOKEN_STORAGE = 'mediavault_discogs_token';
export const GOOGLE_BOOKS_KEY_STORAGE = 'mediavault_google_books_key';
export const THEME_STORAGE = 'mediavault_theme';

// Claves de persistencia de Fondos Ambientales
export const BG_THEME_STORAGE = 'atenea_bg_theme';
export const BG_AUTO_STORAGE = 'atenea_bg_auto';

// Clave de persistencia de Colecciones Personalizadas
export const COLLECTIONS_STORAGE = 'atenea_custom_collections';
export let customCollections = JSON.parse(localStorage.getItem(COLLECTIONS_STORAGE)) || [];

// Memoria de trabajo síncrona en RAM
export let library = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];

export const blobUrlCache = new Map();

export const state = {
  activeTypeFilter: 'all',
  activeStatusFilter: 'all',
  isWishlistFilterActive: false,
  activeCollectionFilter: null,
  searchQuery: '',
  activeTagFilter: null,
  currentSortOrder: 'recent',
  currentViewMode: 'grid', // 'grid' (Normal) | 'poster-medium' (Muro Medio) | 'poster-massive' (Muro Compacto) | 'list' (Lista)
  currentActiveView: 'library',
  timelineSubMode: 'calendar',
  graphMode: '2d',
  isTree3DEnabled: false, // Interruptor consciente de motor WebGL (apagado por defecto)
  mapTypeFilter: 'all',
  mapEpochFilter: 'all',
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(),
  calTypeFilter: 'all',
  activeBgTheme: localStorage.getItem(BG_THEME_STORAGE) || 'auto',
  isBgAutoEnabled: localStorage.getItem(BG_AUTO_STORAGE) !== 'false',
  isDragging: false // Semáforo de interacción física activa (Drag & Drop)
};

let persistLibraryHandler = null;

export function registerLibrarySaver(fn) {
  if (typeof fn === 'function') {
    persistLibraryHandler = fn;
  }
}

export function setLibrary(nextItems) {
  if (!Array.isArray(nextItems)) {
    library = [];
    return;
  }
  library.length = 0;
  library.push(...nextItems);
}

export function setCustomCollections(nextCollections) {
  if (!Array.isArray(nextCollections)) {
    customCollections = [];
    return;
  }
  customCollections.length = 0;
  customCollections.push(...nextCollections);
}

// ============================================================================
// COLA DE RENDER DIFERIDO (ANTI-BLOQUEOS POR CONCURRENCIA ASÍNCRONA)
// ============================================================================
let pendingDeferredRender = null;

/**
 * Registra una función de redibujado para ser ejecutada cuando finalice el arrastre.
 * @param {Function} callback
 */
export function queueDeferredRender(callback) {
  if (typeof callback === 'function') {
    pendingDeferredRender = callback;
  }
}

/**
 * Despacha de forma segura cualquier redibujado que haya quedado en cola
 * mientras el usuario estaba arrastrando un elemento en el DOM.
 */
export function flushDeferredRender() {
  if (typeof pendingDeferredRender === 'function') {
    const fn = pendingDeferredRender;
    pendingDeferredRender = null;
    try {
      fn();
    } catch (err) {
      console.warn('Error al despachar render diferido:', err);
    }
  }
}

// ============================================================================
// MOTOR DE COLECCIONES PERSONALIZADAS
// ============================================================================
export function saveCustomCollections(collectionsArray) {
  setCustomCollections(collectionsArray);
  localStorage.setItem(COLLECTIONS_STORAGE, JSON.stringify(customCollections));
}

export function addCustomCollection(name) {
  const cleanName = (name || '').trim();
  if (!cleanName) return false;

  const exists = customCollections.some(c => c.toLowerCase() === cleanName.toLowerCase());
  if (exists) return false;

  customCollections.push(cleanName);
  localStorage.setItem(COLLECTIONS_STORAGE, JSON.stringify(customCollections));
  return true;
}

export function deleteCustomCollection(name) {
  const index = customCollections.indexOf(name);
  if (index !== -1) {
    customCollections.splice(index, 1);
    localStorage.setItem(COLLECTIONS_STORAGE, JSON.stringify(customCollections));
  }

  let modified = false;
  for (let i = 0; i < library.length; i++) {
    const item = library[i];
    if (Array.isArray(item.collections) && item.collections.includes(name)) {
      item.collections = item.collections.filter(c => c !== name);
      modified = true;
    }
  }

  if (modified) {
    if (typeof persistLibraryHandler === 'function') {
      persistLibraryHandler();
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
      } catch (e) {}
    }
  }

  if (state.activeCollectionFilter === name) {
    state.activeCollectionFilter = null;
  }
}

export function addItemToCollection(itemId, collectionName) {
  const item = library.find(i => i.id === itemId);
  if (!item || !collectionName) return false;

  if (!Array.isArray(item.collections)) {
    item.collections = [];
  }

  if (!item.collections.includes(collectionName)) {
    item.collections.push(collectionName);
    if (typeof persistLibraryHandler === 'function') {
      persistLibraryHandler();
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
      } catch (e) {}
    }
    return true;
  }
  return false;
}

export function removeItemFromCollection(itemId, collectionName) {
  const item = library.find(i => i.id === itemId);
  if (!item || !Array.isArray(item.collections)) return false;

  if (item.collections.includes(collectionName)) {
    item.collections = item.collections.filter(c => c !== collectionName);
    if (typeof persistLibraryHandler === 'function') {
      persistLibraryHandler();
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
      } catch (e) {}
    }
    return true;
  }
  return false;
}

// ============================================================================
// HELPERS DE INTERFAZ Y NOTIFICACIONES
// ============================================================================
export function refreshLucide() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

export function showToast(message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast-pill toast-${type}`;

  let iconName = 'check-circle-2';
  if (type === 'error') iconName = 'alert-circle';
  if (type === 'info') iconName = 'info';

  // Usamos sanitizeToastText
  toast.innerHTML = `<i data-lucide="${iconName}"></i> <span>${sanitizeToastText(message)}</span>`;
  container.appendChild(toast);
  refreshLucide();

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(12px)';
    setTimeout(() => {
      if (container.contains(toast)) container.removeChild(toast);
    }, 250);
  }, 2600);
}

export function getStatusIconName(type, status) {
  if (type === 'book') {
    if (status === 'todo') return 'book';
    if (status === 'in_progress') return 'book-open-text';
    if (status === 'completed') return 'book-check';
  } else if (type === 'movie') {
    if (status === 'todo') return 'eye-closed';
    if (status === 'in_progress') return 'film';
    if (status === 'completed') return 'eye';
  } else if (type === 'music') {
    if (status === 'todo') return 'headphone-off';
    if (status === 'in_progress') return 'audio-lines';
    if (status === 'completed') return 'headphones';
  }
  return 'circle';
}

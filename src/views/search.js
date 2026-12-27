// ============================================================================
// SRC/VIEWS/SEARCH.JS - Utilidades de Portada, Búsqueda Fuzzy y Ordenamiento
// ============================================================================

import {
  state,
  library,
  blobUrlCache
} from '../state.js';

/**
 * Valida si la URL de la portada es válida (HTTP, HTTPS, Blob URL, Data-URI o ruta local).
 * @param {string|null|undefined} url
 * @returns {boolean}
 */
export function isValidCover(url) {
  if (!url || typeof url !== 'string') return false;
  const clean = url.trim();
  if (clean.length < 5) return false;
  return (
    clean.startsWith('http://') ||
    clean.startsWith('https://') ||
    clean.startsWith('blob:') ||
    clean.startsWith('data:image/png') ||
    clean.startsWith('data:image/jpeg') ||
    clean.startsWith('data:image/webp') ||
    clean.startsWith('./') ||
    clean.startsWith('/')
  );
}

/**
 * Resuelve la URL de la portada priorizando el Blob local en RAM (blobUrlCache)
 * para garantizar funcionamiento 100% offline o si los servidores externos caen.
 * @param {object} item
 * @returns {string}
 */
export function resolveCoverUrl(item) {
  if (!item) return '';
  if (blobUrlCache.has(item.id)) {
    return blobUrlCache.get(item.id);
  }
  return isValidCover(item.coverUrl) ? item.coverUrl : '';
}

/**
 * Formatea una calificación numérica con pasos dinámicos de decimales (ej. ★ 5, ★ 4.5, ★ 4.75).
 * @param {number|null|undefined} rating
 * @returns {string}
 */
export function formatRatingPill(rating) {
  const num = parseFloat(rating);
  if (!num || isNaN(num) || num <= 0) return '';
  return `★ ${Number(num).toFixed(num % 1 === 0 ? 0 : (num % 0.5 === 0 ? 1 : 2))}`;
}

// ============================================================================
// MOTOR DE BÚSQUEDA INTELIGENTE (INSENSIBLE A TILDES Y TOLERANTE A ERRORES)
// ============================================================================
function normalizeSearch(str = '') {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

function tokenMatchesTarget(token, targetWords, rawTargetNormalized) {
  if (rawTargetNormalized.includes(token)) return true;
  if (token.length < 4) return false;

  const maxDistance = token.length <= 5 ? 1 : 2;
  return targetWords.some(word => {
    if (Math.abs(word.length - token.length) > maxDistance) return false;
    return levenshteinDistance(token, word) <= maxDistance;
  });
}

function matchesSmartSearch(query, item) {
  if (!query || !query.trim()) return true;

  const normQuery = normalizeSearch(query);
  const tokens = normQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const creator = item.details?.author || item.details?.director || item.details?.artist || item.creator || '';
  const publisher = item.details?.publisher || item.details?.studio || item.publisher || '';
  const year = String(item.releaseYear || '');
  const tags = (item.tags || []).join(' ');
  const notes = item.userNotes || '';
  const isbn = (item.details?.isbn && item.details.isbn !== '--') ? item.details.isbn : '';
  const editionNumber = item.details?.editionNumber || '';
  const editionYear = item.details?.editionYear ? String(item.details.editionYear) : '';
  const format = item.details?.format || '';
  const translator = item.details?.translator || '';
  const collectionSeries = item.details?.collectionSeries || '';

  const targetText = `${item.title || ''} ${creator} ${item.country || ''} ${publisher} ${year} ${tags} ${notes} ${isbn} ${editionNumber} ${editionYear} ${format} ${translator} ${collectionSeries}`;
  const normTarget = normalizeSearch(targetText);
  const targetWords = normTarget.split(/[\s,.;:()\[\]\-_/]+/).filter(Boolean);

  return tokens.every(token => tokenMatchesTarget(token, targetWords, normTarget));
}

/**
 * Filtra y ordena la biblioteca según el estado global activo.
 * @returns {Array<object>}
 */
export function filterAndSortItems() {
  const filtered = library.filter(item => {
    const matchesType = (state.activeTypeFilter === 'all') || (item.type === state.activeTypeFilter);
    const matchesStatus = (state.activeStatusFilter === 'all') || (item.status === state.activeStatusFilter);
    const matchesWishlist = !state.isWishlistFilterActive || (item.isWishlist === true);
    const matchesCollection = !state.activeCollectionFilter || (Array.isArray(item.collections) && item.collections.includes(state.activeCollectionFilter));
    const matchesTag = !state.activeTagFilter || (item.tags && item.tags.includes(state.activeTagFilter)) || (item.country === state.activeTagFilter);

    const matchesSearch = matchesSmartSearch(state.searchQuery, item);

    return matchesType && matchesStatus && matchesWishlist && matchesCollection && matchesTag && matchesSearch;
  });

  filtered.sort((a, b) => {
    if (state.currentSortOrder === 'year-desc') return (b.releaseYear || 0) - (a.releaseYear || 0);
    if (state.currentSortOrder === 'year-asc') return (a.releaseYear || 0) - (b.releaseYear || 0);
    if (state.currentSortOrder === 'rating-desc') return (b.userRating || 0) - (a.userRating || 0);
    if (state.currentSortOrder === 'title-asc') {
      return (a.title || '').localeCompare(b.title || '');
    }
    return 0;
  });

  return filtered;
}

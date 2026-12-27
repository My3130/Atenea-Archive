// ============================================================================
// SRC/STATE/TAXONOMY.JS - Huella Determinista, Taxonomía Canónica y Países
// (Módulo puro sin dependencias internas)
// ============================================================================

let getDefaultLibrary = () => [];
let defaultSaveLibrary = null;

/**
 * Registra callbacks de contexto (library y saveLibrary) para uso sin ciclo.
 * @param {Function} libraryGetter
 * @param {Function} saveFn
 */
export function registerTaxonomyContext(libraryGetter, saveFn) {
  if (typeof libraryGetter === 'function') getDefaultLibrary = libraryGetter;
  if (typeof saveFn === 'function') defaultSaveLibrary = saveFn;
}

// ============================================================================
// 1. HUELLA DETERMINISTA Y DEDUPLICACIÓN
// ============================================================================
export function getItemFingerprint(item) {
  const cleanStr = (s) => (s || '')
    .toString()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();

  const type = item.type || 'book';
  const title = cleanStr(item.title);
  const creator = cleanStr(
    item.details?.author ||
    item.details?.director ||
    item.details?.artist ||
    item.creator
  );

  return `${type}::${title}::${creator}`;
}

export function isItemDuplicate(candidateItem, targetList = getDefaultLibrary()) {
  const candidateFp = getItemFingerprint(candidateItem);
  return targetList.some(existing => getItemFingerprint(existing) === candidateFp);
}

const GENERIC_EDITION_PLACEHOLDERS = new Set([
  '',
  '--',
  'n/a',
  'na',
  'sin datos',
  'editorial independiente',
  'album',
  'estudio cinematografico',
  'sello discografico',
  'discografica',
  'editorial',
  'desconocido',
  'autor desconocido'
]);

function normalizeEditionText(val) {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export function cleanEditionValue(val) {
  if (val === null || val === undefined) return '';
  const raw = String(val).trim();
  const norm = normalizeEditionText(raw);
  if (!norm || GENERIC_EDITION_PLACEHOLDERS.has(norm)) return '';
  return raw;
}

function comparableEditionKey(val) {
  const cleaned = cleanEditionValue(val);
  if (!cleaned) return '';
  return normalizeEditionText(cleaned).replace(/[^a-z0-9]/g, '');
}

function cleanEditionYear(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = parseInt(String(val).trim(), 10);
  return (!isNaN(num) && num > 0) ? num : null;
}

function extractEditionMetadata(item = {}) {
  const details = item.details || {};
  const type = item.type || 'book';

  let publisher = '';
  if (type === 'movie') {
    const studioVal = cleanEditionValue(details.studio);
    const detailPubVal = cleanEditionValue(details.publisher);
    const topPubVal = cleanEditionValue(details.studio) === '' && normalizeEditionText(details.studio) === 'estudio cinematografico'
      ? ''
      : cleanEditionValue(item.publisher);
    publisher = studioVal || detailPubVal || topPubVal;
  } else {
    publisher = cleanEditionValue(details.publisher) || cleanEditionValue(item.publisher) || cleanEditionValue(details.studio);
  }

  return {
    publisher,
    collectionSeries: cleanEditionValue(details.collectionSeries),
    isbn: cleanEditionValue(details.isbn),
    editionYear: cleanEditionYear(details.editionYear),
    editionNumber: cleanEditionValue(details.editionNumber || details.edition),
    format: cleanEditionValue(details.format),
    translator: cleanEditionValue(details.translator),
    discogsId: cleanEditionValue(details.discogsId),
    mbid: cleanEditionValue(details.mbid),
    imdbId: cleanEditionValue(details.imdbId)
  };
}

function isPositiveDifferentEdition(candidateItem, existingItem) {
  const type = candidateItem?.type || existingItem?.type || 'book';
  const cand = extractEditionMetadata(candidateItem);
  const ex = extractEditionMetadata(existingItem);

  const isbnA = comparableEditionKey(cand.isbn);
  const isbnB = comparableEditionKey(ex.isbn);
  const edNumA = comparableEditionKey(cand.editionNumber);
  const edNumB = comparableEditionKey(ex.editionNumber);
  const fmtA = comparableEditionKey(cand.format);
  const fmtB = comparableEditionKey(ex.format);
  const edOrFmtA = edNumA || fmtA;
  const edOrFmtB = edNumB || fmtB;

  const colA = comparableEditionKey(cand.collectionSeries);
  const colB = comparableEditionKey(ex.collectionSeries);

  if (isbnA && isbnB) {
    if (isbnA !== isbnB) return true;
    if (edNumA && edNumB && edNumA !== edNumB) return true;
    if (fmtA && fmtB && fmtA !== fmtB) return true;
    if (colA && colB && colA !== colB) return true;
    return false;
  }

  const pubA = comparableEditionKey(cand.publisher);
  const pubB = comparableEditionKey(ex.publisher);
  if (pubA && pubB && pubA !== pubB) return true;

  if (colA && colB && colA !== colB) return true;

  if (cand.editionYear && ex.editionYear && cand.editionYear !== ex.editionYear) return true;

  if (edNumA && edNumB && edNumA !== edNumB) return true;
  if (fmtA && fmtB && fmtA !== fmtB) return true;
  if (edOrFmtA && edOrFmtB && edOrFmtA !== edOrFmtB) return true;

  const transA = comparableEditionKey(cand.translator);
  const transB = comparableEditionKey(ex.translator);
  if (transA && transB && transA !== transB) return true;

  if (type === 'music') {
    const samePubAndFmt = (pubA && pubB && pubA === pubB) && (fmtA && fmtB && fmtA === fmtB);
    if (!samePubAndFmt) {
      const discogsA = comparableEditionKey(cand.discogsId);
      const discogsB = comparableEditionKey(ex.discogsId);
      if (discogsA && discogsB && discogsA !== discogsB) return true;

      const mbidA = comparableEditionKey(cand.mbid);
      const mbidB = comparableEditionKey(ex.mbid);
      if (mbidA && mbidB && mbidA !== mbidB) return true;
    }
  }

  return false;
}

function buildExistingEditionSummary(item) {
  const meta = extractEditionMetadata(item);
  const parts = [];
  if (meta.publisher) parts.push(meta.publisher);
  if (meta.collectionSeries) parts.push(meta.collectionSeries);

  const edLabel = meta.editionNumber && meta.format && comparableEditionKey(meta.editionNumber) !== comparableEditionKey(meta.format)
    ? `${meta.editionNumber} · ${meta.format}`
    : (meta.editionNumber || meta.format);
  if (edLabel) parts.push(edLabel);
  if (meta.editionYear) parts.push(`ed. ${meta.editionYear}`);
  if (meta.translator) parts.push(`Trad. ${meta.translator}`);
  if (meta.isbn) parts.push(`ISBN ${meta.isbn}`);

  if (parts.length > 0) return parts.join(' · ');
  const yearStr = item.releaseYear ? ` (${item.releaseYear})` : '';
  return `${item.title || 'En colección'}${yearStr}`;
}

/**
 * Clasifica si un candidato coincide con una obra existente y si representa
 * la misma edición ('same_edition') o una edición distinta ('different_edition').
 * @param {object} candidateItem
 * @param {Array<object>} targetList
 * @returns {{ status: 'none'|'different_edition'|'same_edition', matches: Array<object>, existingSummary: string }}
 */
export function classifyDuplicate(candidateItem, targetList = getDefaultLibrary()) {
  if (!candidateItem || !Array.isArray(targetList) || targetList.length === 0) {
    return { status: 'none', matches: [], existingSummary: '' };
  }

  const candidateFp = getItemFingerprint(candidateItem);
  const matches = targetList.filter(existing => getItemFingerprint(existing) === candidateFp);

  if (matches.length === 0) {
    return { status: 'none', matches: [], existingSummary: '' };
  }

  const summaries = [];
  const seenSummaries = new Set();
  matches.forEach(m => {
    const summary = buildExistingEditionSummary(m);
    if (summary && !seenSummaries.has(summary)) {
      seenSummaries.add(summary);
      summaries.push(summary);
    }
  });
  const existingSummary = summaries.join(' | ');

  const allDifferent = matches.every(existing => isPositiveDifferentEdition(candidateItem, existing));
  return {
    status: allDifferent ? 'different_edition' : 'same_edition',
    matches,
    existingSummary
  };
}

// ============================================================================
// 2. TAXONOMÍA CANÓNICA DE GÉNEROS Y ETIQUETAS
// ============================================================================
export const GENRE_CANONICAL_MAP = {
  // Cine y Literatura
  "comedy": "Comedia", "comedia": "Comedia",
  "sci-fi": "Ciencia ficción", "scifi": "Ciencia ficción", "science fiction": "Ciencia ficción",
  "horror": "Terror", "terror": "Terror",
  "adventure": "Aventura", "aventura": "Aventura",
  "action": "Acción", "accion": "Acción", "acción": "Acción",
  "thriller": "Suspenso", "suspense": "Suspenso", "suspenso": "Suspenso",
  "mystery": "Misterio", "misterio": "Misterio",
  "animation": "Animación", "animacion": "Animación", "animación": "Animación",
  "crime": "Crimen", "crimen": "Crimen",
  "drama": "Drama", "romance": "Romance", "romantic": "Romance",
  "fantasy": "Fantasía", "fantasia": "Fantasía", "fantasía": "Fantasía",
  "documentary": "Documental", "documental": "Documental",
  "biography": "Biografía", "biografia": "Biografía", "biografía": "Biografía",
  "history": "Historia", "historia": "Historia",
  "war": "Bélico", "belico": "Bélico", "bélico": "Bélico",
  "western": "Wéstern", "wéstern": "Wéstern",
  "musical": "Musical", "family": "Familiar", "familiar": "Familiar",
  "film-noir": "Cine negro", "film noir": "Cine negro", "cine negro": "Cine negro",
  "literature": "Literatura", "literatura": "Literatura",
  "fiction": "Ficción", "ficcion": "Ficción", "ficción": "Ficción",
  "non-fiction": "No ficción", "no ficcion": "No ficción",
  "poetry": "Poesía", "poesia": "Poesía", "poesía": "Poesía",
  "philosophy": "Filosofía", "filosofia": "Filosofía", "filosofía": "Filosofía",
  "essay": "Ensayo", "ensayo": "Ensayo",

  // Temas / Materias Literarias y Filosóficas (OpenLibrary / Google Books)
  "french essays": "Ensayo francés", "essays": "Ensayo",
  "existentialism": "Existencialismo", "existentialism (philosophy)": "Existencialismo",
  "absurd (philosophy)": "Absurdo", "the absurd": "Absurdo", "absurdo": "Absurdo",
  "suicide": "Filosofía", "life": "Filosofía", "meaning of life": "Filosofía",
  "history and criticism": "Crítica literaria", "criticism": "Crítica",
  "spanish literature": "Literatura española", "spanish poetry": "Poesía española",
  "latin american literature": "Literatura hispanoamericana",
  "classic literature": "Literatura clásica", "classics": "Clásicos",
  "greek literature": "Literatura griega", "greek poetry": "Poesía épica",
  "epic poetry": "Poesía épica", "mythology": "Mitología",
  "novels": "Novela", "short stories": "Cuentos", "plays": "Teatro",

  // Géneros y Subgéneros Musicales
  "alternative": "Alternativa", "alternative rock": "Rock alternativo",
  "indie": "Indie", "indie pop": "Indie Pop", "indie rock": "Indie Rock",
  "dream pop": "Dream Pop", "synth-pop": "Synthpop", "synthpop": "Synthpop",
  "alt-pop": "Alt-Pop", "art pop": "Art Pop", "bedroom pop": "Bedroom Pop",
  "shoegaze": "Shoegaze", "post-punk": "Post-Punk", "new wave": "New Wave",
  "rock": "Rock", "pop": "Pop", "electronic": "Electrónica",
  "ambient": "Ambient", "downtempo": "Downtempo", "trip hop": "Trip Hop",
  "hip hop": "Hip Hop", "hip-hop": "Hip Hop", "r&b": "R&B", "soul": "Soul",
  "jazz": "Jazz", "classical": "Clásica", "folk": "Folk", "psychedelic": "Psicodelia"
};

/**
 * Normaliza y traduce cualquier etiqueta o tema a Title Case en español.
 */
export function canonicalizeTag(tag) {
  if (!tag || typeof tag !== 'string') return null;
  const clean = tag.trim();
  if (!clean || clean === 'N/A' || clean === '--') return null;

  const lower = clean.toLowerCase();
  if (GENRE_CANONICAL_MAP[lower]) {
    return GENRE_CANONICAL_MAP[lower];
  }

  return clean
    .split(/([ -])/)
    .map(word => {
      if (word === ' ' || word === '-') return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join('');
}

export function canonicalizeTags(tagsArray) {
  if (!Array.isArray(tagsArray)) {
    if (typeof tagsArray === 'string') tagsArray = tagsArray.split(/[,;/]/);
    else return ['General'];
  }

  const uniqueSet = new Set();
  tagsArray.forEach(t => {
    const canonical = canonicalizeTag(t);
    if (canonical) uniqueSet.add(canonical);
  });

  return uniqueSet.size > 0 ? Array.from(uniqueSet) : ['General'];
}

// ============================================================================
// 3. NORMALIZACIÓN UNIVERSAL DE PAÍSES (ANTI-CÓDIGOS ISO "IE" / "AU")
// ============================================================================
let regionNamesEs = null;
try {
  if (typeof Intl !== 'undefined' && Intl.DisplayNames) {
    regionNamesEs = new Intl.DisplayNames(['es'], { type: 'region' });
  }
} catch (e) {}

export const COUNTRY_ALIAS_TO_ISO = {
  "us": "US", "usa": "US", "united states": "US", "ee. uu.": "US", "estados unidos": "US",
  "ca": "CA", "canada": "CA", "canadá": "CA",
  "mx": "MX", "mexico": "MX", "méxico": "MX",
  "uk": "GB", "gb": "GB", "united kingdom": "GB", "england": "GB", "reino unido": "GB",
  "fr": "FR", "france": "FR", "francia": "FR",
  "de": "DE", "germany": "DE", "alemania": "DE",
  "it": "IT", "italy": "IT", "italia": "IT",
  "es": "ES", "spain": "ES", "españa": "ES",
  "ru": "RU", "russia": "RU", "rusia": "RU", "urss": "RU",
  "hu": "HU", "hungary": "HU", "hungría": "HU",
  "cz": "CZ", "czech republic": "CZ", "chequia": "CZ", "república checa": "CZ",
  "pl": "PL", "poland": "PL", "polonia": "PL",
  "se": "SE", "sweden": "SE", "suecia": "SE",
  "no": "NO", "norway": "NO", "noruega": "NO",
  "dk": "DK", "denmark": "DK", "dinamarca": "DK",
  "fi": "FI", "finland": "FI", "finlandia": "FI",
  "gr": "GR", "greece": "GR", "grecia": "GR",
  "pt": "PT", "portugal": "PT",
  "at": "AT", "austria": "AT",
  "jp": "JP", "japan": "JP", "japón": "JP",
  "kr": "KR", "south korea": "KR", "corea del sur": "KR",
  "cn": "CN", "china": "CN",
  "ar": "AR", "argentina": "AR",
  "br": "BR", "brazil": "BR", "brasil": "BR",
  "cl": "CL", "chile": "CL",
  "pe": "PE", "peru": "PE", "perú": "PE",
  "co": "CO", "colombia": "CO",
  "au": "AU", "australia": "AU",
  "ie": "IE", "ireland": "IE", "irlanda": "IE",
  "nz": "NZ", "new zealand": "NZ", "nueva zelanda": "NZ",
  "nl": "NL", "netherlands": "NL", "países bajos": "NL", "holanda": "NL",
  "be": "BE", "belgium": "BE", "bélgica": "BE",
  "ch": "CH", "switzerland": "CH", "suiza": "CH",
  "is": "IS", "iceland": "IS", "islandia": "IS",
  "uy": "UY", "uruguay": "UY",
  "ve": "VE", "venezuela": "VE",
  "cu": "CU", "cuba": "CU",
  "in": "IN", "india": "IN"
};

export function canonicalizeCountry(rawCountry = '') {
  if (!rawCountry || typeof rawCountry !== 'string') return 'Internacional';

  const clean = rawCountry.split(/[,/|]/)[0].trim();
  if (!clean || clean === 'N/A' || clean === '--') return 'Internacional';

  const lower = clean.toLowerCase();

  const mappedIso = COUNTRY_ALIAS_TO_ISO[lower];
  if (mappedIso && regionNamesEs) {
    try {
      const canonical = regionNamesEs.of(mappedIso);
      if (canonical) {
        return canonical === 'Chequia' ? 'República Checa' : canonical;
      }
    } catch (e) {}
  }

  if (clean.length === 2 && regionNamesEs) {
    try {
      const direct = regionNamesEs.of(clean.toUpperCase());
      if (direct) {
        return direct === 'Chequia' ? 'República Checa' : direct;
      }
    } catch (e) {}
  }

  const capitalized = clean.charAt(0).toUpperCase() + clean.slice(1);
  if (capitalized.toLowerCase() === 'chequia') return 'República Checa';
  return capitalized;
}

export function sanitizeLibraryData(targetLibrary = getDefaultLibrary(), onSave = defaultSaveLibrary) {
  let modified = false;
  for (let i = 0; i < targetLibrary.length; i++) {
    const item = targetLibrary[i];
    if (!item.collections || !Array.isArray(item.collections)) {
      item.collections = [];
      modified = true;
    }
    if (!item.country) {
      item.country = 'Internacional';
      modified = true;
    } else {
      const canon = canonicalizeCountry(item.country);
      if (canon !== item.country) {
        item.country = canon;
        modified = true;
      }
    }
    if (!item.tags || !Array.isArray(item.tags)) {
      item.tags = ['General'];
      modified = true;
    }
  }

  if (modified && typeof onSave === 'function') {
    onSave();
  }
}

export function sanitizeToastText(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export const COUNTRY_FLAGS = {
  "Hungría": "🇭🇺",
  "Japón": "🇯🇵", "Italia": "🇮🇹", "Estados Unidos": "🇺🇸", "Reino Unido": "🇬🇧", "España": "🇪🇸",
  "Francia": "🇫🇷", "Alemania": "🇩🇪", "México": "🇲🇽", "Argentina": "🇦🇷", "Rusia": "🇷🇺",
  "Colombia": "🇨🇴", "Corea del Sur": "🇰🇷", "Canadá": "🇨🇦", "Brasil": "🇧🇷", "Chile": "🇨🇱",
  "Perú": "🇵🇪", "Suecia": "🇸🇪", "Noruega": "🇳🇴", "Dinamarca": "🇩🇰", "Finlandia": "🇫🇮",
  "Grecia": "🇬🇷", "Polonia": "🇵🇱", "Portugal": "🇵🇹", "Austria": "🇦🇹", "República Checa": "🇨🇿",
  "Chequia": "🇨🇿", "Rumanía": "🇷🇴", "Ucrania": "🇺🇦", "Turquía": "🇹🇷",
  "Australia": "🇦🇺", "Nueva Zelanda": "🇳🇿", "China": "🇨🇳", "Hong Kong": "🇭🇰", "Taiwán": "🇹🇼",
  "Irlanda": "🇮🇪", "Islandia": "🇮🇸", "Países Bajos": "🇳🇱", "Bélgica": "🇧🇪", "Suiza": "🇨🇭",
  "Cuba": "🇨🇺", "Uruguay": "🇺🇾", "Venezuela": "🇻🇪", "India": "🇮🇳"
};

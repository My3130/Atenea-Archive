// ============================================================================
// SRC/API/HELPERS.JS - Utilidades Puras, Idiomas, JSON y Puente Cinematográfico
// ============================================================================

export function cleanTitle(str = '') {
  return str.replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, '').trim();
}

export function formatMillisToMMSS(ms) {
  if (!ms || isNaN(ms)) return '--:--';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

export function removeAccents(str = '') {
  return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Traduce códigos ISO o nombres crudos de idioma a nombres formales en español.
 * @param {string} lang
 * @returns {string}
 */
export function normalizeLanguage(lang = '') {
  if (!lang) return 'Español';
  const clean = lang.trim().toLowerCase();
  const map = {
    'es': 'Español', 'spa': 'Español', 'spanish': 'Español',
    'en': 'Inglés', 'eng': 'Inglés', 'english': 'Inglés',
    'fr': 'Francés', 'fre': 'Francés', 'fra': 'Francés', 'french': 'Francés',
    'de': 'Alemán', 'ger': 'Alemán', 'deu': 'Alemán', 'german': 'Alemán',
    'it': 'Italiano', 'ita': 'Italiano', 'italian': 'Italiano',
    'ja': 'Japonés', 'jpn': 'Japonés', 'japanese': 'Japonés',
    'pt': 'Portugués', 'por': 'Portugués', 'portuguese': 'Portugués',
    'ru': 'Ruso', 'rus': 'Ruso', 'russian': 'Ruso',
    'zh': 'Chino', 'chi': 'Chino', 'zho': 'Chino', 'chinese': 'Chino',
    'el': 'Griego', 'gre': 'Griego', 'ell': 'Griego',
    'la': 'Latín', 'lat': 'Latín'
  };
  return map[clean] || (clean.charAt(0).toUpperCase() + clean.slice(1));
}

// ----------------------------------------------------------------------------
// PARSER ROBUSTO DE JSON PARA RESPUESTAS DE IA (ANTI-CRASHEOS)
// ----------------------------------------------------------------------------
export function safeParseJson(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('La respuesta de la IA llegó vacía.');
  }

  let clean = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*$/g, '')
    .replace(/```/g, '')
    .trim();

  const match = clean.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  if (match) {
    clean = match[0];
  }

  try {
    return JSON.parse(clean);
  } catch (err) {
    try {
      const sanitized = clean.replace(/,\s*([\]}])/g, '$1');
      return JSON.parse(sanitized);
    } catch (err2) {
      console.error('Error al parsear JSON devuelto por Gemini. Texto recibido:', clean);
      throw new Error(`La IA devolvió una estructura no válida: ${err.message}`);
    }
  }
}

// ----------------------------------------------------------------------------
// PUENTE DE LOCALIZACIÓN CINEMATOGRÁFICA (ESPAÑOL ➔ INGLÉS / TÍTULO ORIGINAL)
// ----------------------------------------------------------------------------
export async function resolveEnglishMovieTitle(spanishQuery) {
  const cleanQ = cleanTitle(spanishQuery);
  if (!cleanQ) return null;

  try {
    const wikiSearchUrl = `https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQ + ' película')}&utf8=&format=json&origin=*`;
    const sRes = await fetch(wikiSearchUrl);
    if (sRes.ok) {
      const sData = await sRes.json();
      const firstHit = sData.query?.search?.[0]?.title;
      if (firstHit) {
        const langLinkUrl = `https://es.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(firstHit)}&prop=langlinks&lllang=en&format=json&origin=*`;
        const lRes = await fetch(langLinkUrl);
        if (lRes.ok) {
          const lData = await lRes.json();
          const pages = lData.query?.pages || {};
          const pageKey = Object.keys(pages)[0];
          const enTitle = pages[pageKey]?.langlinks?.[0]?.['*'];
          if (enTitle) {
            return enTitle.replace(/\s*\([^)]*film[^)]*\)/i, '').replace(/\s*\([^)]*movie[^)]*\)/i, '').trim();
          }
        }
      }
    }
  } catch (e) {}

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);
    const transUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(cleanQ)}`;
    const tRes = await fetch(transUrl, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (tRes.ok) {
      const tData = await tRes.json();
      const translated = tData?.[0]?.[0]?.[0];
      if (translated && translated.toLowerCase() !== cleanQ.toLowerCase()) {
        return translated;
      }
    }
  } catch (e) {}

  return null;
}

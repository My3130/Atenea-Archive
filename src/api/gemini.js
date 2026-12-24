// ============================================================================
// SRC/API/GEMINI.JS - Asistente IA Gemini, Crítico Cultural y Enriquecedor
// ============================================================================

import {
  API_KEY_STORAGE,
  canonicalizeCountry,
  canonicalizeTags
} from '../state.js';

import { safeParseJson } from './helpers.js';

// Modelos rápidos y masivos (Para chat, importación y enriquecimiento con cuotas altas)
const FAST_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite'
];

// Modelos de alto razonamiento (Exclusivos para El Crítico Cultural y Ensayos Comparativos)
const PRO_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite'
];

let chatHistory = [];

async function callGeminiRaw(payload, apiKey, candidateModels = FAST_MODELS) {
  let responseData = null;
  let lastError = null;

  for (const model of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (response.ok) {
        responseData = await response.json();
        break;
      } else {
        const err = await response.json();
        lastError = err.error?.message;
      }
    } catch (e) {
      lastError = e.message;
    }
  }

  if (!responseData) throw new Error(lastError || 'Error al comunicarse con Gemini');
  return responseData.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
}

const SYSTEM_PROMPT = `
Eres un archivista cultural experto en catalogar libros, películas y música.
Tu objetivo es registrar las obras que el usuario menciona en español o mediante imágenes/capturas.

TAXONOMÍA ESTRICTA:
- Libros: "movement", "author", "publisher", "country".
- Películas: TMDb/Letterboxd, "genres", "director", "country", "releaseYear".
- Música: RateYourMusic (RYM), "artist", "format", "country".

RESPONDE EXCLUSIVAMENTE CON ESTE FORMATO JSON:
{
  "action": "CATALOG" | "QUESTION",
  "replyMessage": "Mensaje amable para el usuario",
  "item": {
    "id": "uuid",
    "type": "book" | "movie" | "music",
    "title": "Título de la obra",
    "originalTitle": "Título original",
    "status": "todo" | "in_progress" | "completed",
    "isWishlist": false,
    "coverUrl": "",
    "releaseYear": 1990,
    "country": "País",
    "tags": ["Etiqueta 1", "Etiqueta 2"],
    "details": {
      "author": "...",
      "publisher": "...",
      "director": "...",
      "artist": "...",
      "format": "..."
    }
  }
}
`;

export async function callGeminiChat(userText, imageBase64 = null) {
  const apiKey = localStorage.getItem(API_KEY_STORAGE);
  if (!apiKey) throw new Error('Configura tu API Key de Gemini en Ajustes.');

  const userParts = [];
  if (userText) userParts.push({ text: userText });
  if (imageBase64) {
    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    userParts.push({
      inline_data: {
        mime_type: 'image/jpeg',
        data: cleanBase64
      }
    });
  }

  const currentRequestHistory = [...chatHistory, { role: 'user', parts: userParts }];

  const payload = {
    system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: currentRequestHistory
  };

  const rawJson = await callGeminiRaw(payload, apiKey, FAST_MODELS);
  const parsed = safeParseJson(rawJson);

  const historyUserParts = userParts.map(p => {
    if (p.inline_data) {
      return { text: '[Imagen de portada o lomo analizada previamente]' };
    }
    return p;
  });

  chatHistory.push({ role: 'user', parts: historyUserParts });
  chatHistory.push({ role: 'model', parts: [{ text: rawJson }] });

  if (chatHistory.length > 8) {
    chatHistory = chatHistory.slice(-8);
  }

  if (parsed.item) {
    if (parsed.item.country) parsed.item.country = canonicalizeCountry(parsed.item.country);
    if (parsed.item.tags) parsed.item.tags = canonicalizeTags(parsed.item.tags);
  }
  return parsed;
}

// ----------------------------------------------------------------------------
// 5. "EL CRÍTICO CULTURAL": MUESTREO CURADO Y EXTRACCIÓN PROTEGIDA (PRO)
// ----------------------------------------------------------------------------
export async function analyzeDeepConnections(targetItem, allItems) {
  const apiKey = localStorage.getItem(API_KEY_STORAGE);
  if (!apiKey) throw new Error('Configura tu API Key de Gemini en Ajustes.');

  const otherItems = allItems.filter(i => i.id !== targetItem.id);
  if (otherItems.length === 0) {
    return {
      hasConnections: false,
      message: 'No hay suficientes obras en tu biblioteca para trazar puentes comparativos.'
    };
  }

  const sampleItems = otherItems
    .map(item => {
      let score = 0;
      if (item.type === targetItem.type) score += 1;
      if (item.country === targetItem.country) score += 2;
      const sharedTags = (item.tags || []).filter(t => (targetItem.tags || []).includes(t)).length;
      score += sharedTags * 3;
      if (item.userRating && item.userRating >= 4) score += 2;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 35)
    .map(entry => entry.item);

  const catalogSummary = sampleItems.map(i => ({
    id: i.id,
    type: i.type,
    title: i.title,
    creator: i.details?.author || i.details?.director || i.details?.artist || i.creator || 'Desconocido',
    year: i.releaseYear,
    country: i.country,
    tags: i.tags || [],
    userNotes: i.userNotes ? i.userNotes.substring(0, 120) : ''
  }));

  const targetCreator = targetItem.details?.author || targetItem.details?.director || targetItem.details?.artist || targetItem.creator || 'Desconocido';

  const prompt = `
Actúa como un catedrático de literatura comparada, teoría cinematográfica y musicología histórica.
Tu misión es encontrar conexiones conceptuales, estéticas, filosóficas, sociopolíticas o intertextuales PROFUNDAS entre la OBRA OBJETIVO y UNA o DOS obras de la COLECCIÓN LOCAL DEL USUARIO.

OBRA OBJETIVO:
- Tipo: ${targetItem.type}
- Título: "${targetItem.title}"
- Creador: ${targetCreator}
- Año: ${targetItem.releaseYear || 's.f.'}
- País: ${targetItem.country || 'N/A'}
- Etiquetas: ${(targetItem.tags || []).join(', ')}
- Notas del usuario: ${targetItem.userNotes || 'Sin notas'}

COLECCIÓN DEL USUARIO (Muestra curada de obras disponibles):
${JSON.stringify(catalogSummary)}

REGLAS ACADÉMICAS ESTRICTAS (ANTI-ALUCINACIÓN):
1. No inventes influencias directas si históricamente no ocurrieron. Si la conexión es temática (ej: "ambas exploran el existencialismo y el absurdo institucional" o "ambas usan la polifonía estilística"), explicítalo con precisión analítica.
2. Si NO EXISTE ningún paralelismo artístico, temático o conceptual sólido y verídico entre la obra objetivo y el catálogo del usuario, responde estrictamente con hasConnections: false y NO inventes relaciones forzadas.
3. Si existe una conexión genuina, el campo "academicInsight" debe ser un texto de 1 a 2 párrafos redactado con prosa ensayística elegante, profunda y rigurosa.

RESPONDE EXCLUSIVAMENTE CON ESTE FORMATO JSON:
{
  "hasConnections": true | false,
  "relatedItemTitle": "Título exacto de la obra de la colección con la que conecta" | null,
  "connectionTheme": "Frase sintética del puente temático (ej: La soledad ontológica en la posguerra)" | null,
  "academicInsight": "Análisis comparativo profundo..." | "No se encontraron puentes temáticos directos entre esta obra y el resto de tu colección."
}
`;

  const payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }]
  };

  const raw = await callGeminiRaw(payload, apiKey, PRO_MODELS);
  return safeParseJson(raw);
}

export async function generateCulturalDiscoveries(targetItem) {
  const apiKey = localStorage.getItem(API_KEY_STORAGE);
  if (!apiKey) throw new Error('Configura tu API Key de Gemini en Ajustes.');

  const targetCreator = targetItem.details?.author || targetItem.details?.director || targetItem.details?.artist || targetItem.creator || 'Desconocido';

  const prompt = `
Actúa como un curador cultural de vanguardia y crítico de arte.
Con base en la siguiente obra de referencia, sugiere EXACTAMENTE 3 obras afines de alta calidad artística (pueden ser libros, películas o álbumes de música) que compartan resonancias estéticas, estructurales, filosóficas o estilísticas profundas.

OBRA DE REFERENCIA:
- Tipo: ${targetItem.type}
- Título: "${targetItem.title}"
- Creador: ${targetCreator}
- Año: ${targetItem.releaseYear || 's.f.'}
- Géneros/Tags: ${(targetItem.tags || []).join(', ')}

REQUISITOS ESTRICTOS:
1. Las 3 obras recomendadas DEBEN SER OBRAS REALES Y VERIFICABLES (con títulos, autores/directores/artistas y años exactos). Prohibido inventar datos ficticios.
2. No sugieras la misma obra de referencia.
3. Para cada sugerencia, incluye una justificación curatorial rigurosa y concisa de por qué conecta con la obra de referencia.

RESPONDE EXCLUSIVAMENTE CON ESTE FORMATO JSON:
{
  "discoveries": [
    {
      "type": "book" | "movie" | "music",
      "title": "Título de la obra",
      "creator": "Autor / Director / Artista",
      "releaseYear": 1980,
      "country": "País de origen",
      "tags": ["Género 1", "Género 2"],
      "curatorialReason": "Justificación académica/artística de la recomendación..."
    }
  ]
}
`;

  const payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }]
  };

  const raw = await callGeminiRaw(payload, apiKey, PRO_MODELS);
  const data = safeParseJson(raw);

  if (data.discoveries && Array.isArray(data.discoveries)) {
    data.discoveries.forEach(d => {
      if (d.country) d.country = canonicalizeCountry(d.country);
      if (d.tags) d.tags = canonicalizeTags(d.tags);
    });
  }

  return data;
}

// ----------------------------------------------------------------------------
// 6. ENRIQUECEDOR CURATORIAL EN SEGUNDO PLANO (PAÍS, AÑO HISTÓRICO Y ETIQUETAS)
// ----------------------------------------------------------------------------
export async function enrichBookMetadataWithAi(item, coverBase64 = null) {
  const apiKey = localStorage.getItem(API_KEY_STORAGE);
  if (!apiKey || !item) return null;

  const author = item.details?.author || item.creator || 'Desconocido';
  const publisher = item.details?.publisher || item.publisher || '';
  const synopsis = item.synopsis || item.details?.synopsis || '';

  const prompt = `
Actúa como un archivista literario enciclopédico de élite.
Analiza la siguiente obra y proporciona sus metadatos canónicos históricos exactos.

DATOS DE ENTRADA:
- Título: "${item.title}"
- Autor registrado: "${author}"
- Editorial registrada: "${publisher}"
- Sinopsis/Contexto: "${synopsis.substring(0, 350)}"

REGLAS CURATORIALES ESTRICTAS:
1. "country": Debe ser el PAÍS REAL de origen o nacionalidad del autor principal (ej: Gabriel García Márquez -> "Colombia", Jorge Luis Borges -> "Argentina", Mario Vargas Llosa -> "Perú", Albert Camus -> "Francia", Yukio Mishima -> "Japón", Shakespeare -> "Reino Unido"). NUNCA asumas el país por el idioma.
2. "originalReleaseYear": Año entero de la PRIMERA publicación histórica de la obra original (ej: "Cien años de soledad" -> 1967, "1984" -> 1949, "Don Quijote" -> 1605).
3. "canonicalAuthor": Nombre canónico y formal del autor (ej: "Gabriel García Márquez").
4. "tags": Arreglo de EXACTAMENTE entre 3 y 4 etiquetas canónicas en español (género, movimiento o corriente: ej: ["Realismo mágico", "Literatura hispanoamericana", "Novela"]).
5. "editionSubtype": Si el título o contexto indica una edición especial (ej: "Edición ilustrada", "Edición crítica", "Edición conmemorativa"), indícalo. Si es estándar, déjalo vacío ("").

RESPONDE EXCLUSIVAMENTE CON ESTE FORMATO JSON:
{
  "country": "País legítimo",
  "originalReleaseYear": 1967,
  "canonicalAuthor": "Autor",
  "tags": ["Tag 1", "Tag 2", "Tag 3"],
  "editionSubtype": ""
}
`;

  const parts = [{ text: prompt }];

  if (coverBase64) {
    const cleanB64 = coverBase64.replace(/^data:image\/\w+;base64,/, '');
    parts.push({
      inline_data: {
        mime_type: 'image/jpeg',
        data: cleanB64
      }
    });
  }

  const payload = {
    contents: [{ role: 'user', parts }]
  };

  try {
    const raw = await callGeminiRaw(payload, apiKey, FAST_MODELS);
    const parsed = safeParseJson(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        country: parsed.country ? canonicalizeCountry(parsed.country) : null,
        originalReleaseYear: parseInt(parsed.originalReleaseYear, 10) || null,
        canonicalAuthor: parsed.canonicalAuthor || author,
        tags: Array.isArray(parsed.tags) ? canonicalizeTags(parsed.tags) : null,
        editionSubtype: parsed.editionSubtype || ''
      };
    }
  } catch (err) {
    console.warn('Error en segundo plano al enriquecer metadatos literarios con IA:', err);
  }

  return null;
}

export async function enrichBookTagsWithAi(title, creator = '', synopsis = '') {
  const result = await enrichBookMetadataWithAi({ title, creator, synopsis });
  return result?.tags || null;
}

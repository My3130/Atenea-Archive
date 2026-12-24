// ============================================================================
// SRC/API.JS - Barril Público del Motor de Metadatos, Portadas y Curaduría IA
// ============================================================================

export { normalizeLanguage } from './api/helpers.js';

export {
  fetchAlbumTracklist,
  searchPublicMetadata
} from './api/catalog.js';

export { fetchAutomaticCover } from './api/covers.js';

export {
  callGeminiChat,
  analyzeDeepConnections,
  generateCulturalDiscoveries,
  enrichBookMetadataWithAi,
  enrichBookTagsWithAi
} from './api/gemini.js';

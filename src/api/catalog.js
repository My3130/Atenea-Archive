// ============================================================================
// SRC/API/CATALOG.JS - Búsqueda Multifuente tipo Calibre y Extractor de Tracklists
// ============================================================================

import {
  OMDB_KEY_STORAGE,
  DISCOGS_TOKEN_STORAGE,
  GOOGLE_BOOKS_KEY_STORAGE,
  canonicalizeCountry,
  canonicalizeTags,
  isItemDuplicate
} from '../state.js';

import {
  cleanTitle,
  formatMillisToMMSS,
  removeAccents,
  normalizeLanguage,
  resolveEnglishMovieTitle
} from './helpers.js';

// ----------------------------------------------------------------------------
// 1. EXTRACTOR AUTOMÁTICO DE TRACKLISTS (MUSICBRAINZ & DISCOGS)
// ----------------------------------------------------------------------------
export async function fetchAlbumTracklist(item) {
  if (!item) return [];
  const discogsToken = localStorage.getItem(DISCOGS_TOKEN_STORAGE);
  const mbid = item.details?.mbid;
  const discogsId = item.details?.discogsId;

  if (mbid) {
    try {
      const res = await fetch(`https://musicbrainz.org/ws/2/release/${mbid}?inc=recordings+genres+tags&fmt=json`, {
        headers: { 'User-Agent': 'AteneaCulturalApp/2.0 ( contacto@atenea.local )' }
      });
      if (res.ok) {
        const data = await res.json();
        const tracks = [];
        (data.media || []).forEach(medium => {
          (medium.tracks || []).forEach(tr => {
            tracks.push({
              position: String(tr.number || tr.position || tracks.length + 1),
              title: tr.title || tr.recording?.title || 'Sin título',
              duration: formatMillisToMMSS(tr.length || tr.recording?.length)
            });
          });
        });
        if (tracks.length > 0) return tracks;
      }
    } catch (e) {}
  }

  if (discogsId && discogsToken) {
    try {
      const res = await fetch(`https://api.discogs.com/releases/${discogsId}?token=${encodeURIComponent(discogsToken)}`);
      if (res.ok) {
        const data = await res.json();
        const tracks = (data.tracklist || []).map((t, idx) => ({
          position: t.position || String(idx + 1),
          title: t.title || 'Pista',
          duration: t.duration || '--:--'
        }));
        if (tracks.length > 0) return tracks;
      }
    } catch (e) {}
  }

  try {
    const cleanQ = cleanTitle(item.title);
    const cleanC = cleanTitle(item.details?.artist || item.creator || '');
    const query = cleanC ? `release:"${cleanQ}" AND artist:"${cleanC}"` : `release:"${cleanQ}"`;
    const searchRes = await fetch(`https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(query)}&fmt=json&limit=1`, {
      headers: { 'User-Agent': 'AteneaCulturalApp/2.0 ( contacto@atenea.local )' }
    });
    if (searchRes.ok) {
      const searchData = await searchRes.json();
      const firstId = searchData.releases?.[0]?.id;
      if (firstId) {
        const detailRes = await fetch(`https://musicbrainz.org/ws/2/release/${firstId}?inc=recordings+genres+tags&fmt=json`, {
          headers: { 'User-Agent': 'AteneaCulturalApp/2.0 ( contacto@atenea.local )' }
        });
        if (detailRes.ok) {
          const detailData = await detailRes.json();
          const tracks = [];
          (detailData.media || []).forEach(medium => {
            (medium.tracks || []).forEach(tr => {
              tracks.push({
                position: String(tr.number || tr.position || tracks.length + 1),
                title: tr.title || tr.recording?.title || 'Sin título',
                duration: formatMillisToMMSS(tr.length || tr.recording?.length)
              });
            });
          });
          if (tracks.length > 0) return tracks;
        }
      }
    }
  } catch (e) {}

  return [];
}

// ----------------------------------------------------------------------------
// 2. MOTOR DE BÚSQUEDA DE METADATOS TIPO CALIBRE (MULTIFUENTE PARALELO)
// ----------------------------------------------------------------------------
export async function searchPublicMetadata(type, query, creator = '', publisher = '') {
  const cleanQ = cleanTitle(query);
  const cleanC = cleanTitle(creator);
  const cleanP = cleanTitle(publisher);
  let results = [];

  // ==========================================================================
  // 📚 1. LITERATURA: Supabase + Google Books + OpenLibrary (Sin Canibalización)
  // ==========================================================================
  if (type === 'book') {
    const cleanDigits = cleanQ.replace(/[-\s]/g, '');
    const isIsbnSearch = (cleanDigits.length === 10 || cleanDigits.length === 13) && /^\d+X?$/i.test(cleanDigits);
    const searchTerm = cleanQ.replace(/^(el|la|los|las|the)\s+/i, '').trim() || cleanQ;

    // --- Tarea A: Supabase vía Rust Backend ---
    const fetchSupabase = async () => {
      try {
        let rawJson = '[]';
        const invokeParams = {
          query: isIsbnSearch ? cleanDigits : searchTerm,
          creator: cleanC || null,
          isIsbn: isIsbnSearch
        };

        if (window.__TAURI__?.core?.invoke) {
          rawJson = await window.__TAURI__.core.invoke('search_supabase_catalog', invokeParams);
        } else if (window.__TAURI__?.invoke) {
          rawJson = await window.__TAURI__.invoke('search_supabase_catalog', invokeParams);
        }

        const dbRows = JSON.parse(rawJson || '[]');
        if (Array.isArray(dbRows)) {
          return dbRows.map(row => {
            const translatorClean = (row.translator && row.translator.toUpperCase() !== 'EMPTY') ? row.translator : '';
            return {
              type: 'book',
              source: 'Bóveda',
              title: row.title || cleanQ,
              creator: row.author || cleanC || 'Autor desconocido',
              releaseYear: parseInt(row.release_year, 10) || new Date().getFullYear(),
              publisher: row.publisher || 'Cátedra',
              country: canonicalizeCountry(row.country || 'Internacional'),
              coverUrl: row.cover_url || '',
              synopsis: `Edición registrada en catálogo (${row.publisher || 'Cátedra'}).`,
              tags: canonicalizeTags(row.tags ? [row.tags] : ['Clásica', 'Literatura']),
              status: 'todo',
              isWishlist: false,
              userRating: 0,
              userNotes: '',
              details: {
                author: row.author || cleanC,
                publisher: row.publisher || 'Cátedra',
                editionNumber: row.edition || 'Letras Hispánicas',
                editionYear: parseInt(row.release_year, 10) || null,
                translator: translatorClean,
                pageCount: parseInt(row.pages, 10) || null,
                isbn: row.isbn || (isIsbnSearch ? cleanDigits : '--'),
                language: normalizeLanguage(row.language || 'Español')
              }
            };
          });
        }
      } catch (e) {
        console.warn('Supabase no respondió:', e);
      }
      return [];
    };

    // --- Tarea B: Google Books vía Rust Backend ---
    const fetchGoogleBooks = async () => {
      const gbResults = [];
      try {
        let rawJson = '{"items":[]}';
        const userGoogleKey = localStorage.getItem(GOOGLE_BOOKS_KEY_STORAGE) || '';
        const invokeParams = {
          query: isIsbnSearch ? cleanDigits : cleanQ,
          creator: cleanC || null,
          publisher: cleanP || null,
          isIsbn: isIsbnSearch,
          apiKey: userGoogleKey.trim() || null
        };

        if (window.__TAURI__?.core?.invoke) {
          rawJson = await window.__TAURI__.core.invoke('search_google_books', invokeParams);
        } else if (window.__TAURI__?.invoke) {
          rawJson = await window.__TAURI__.invoke('search_google_books', invokeParams);
        } else {
          let searchQuery = isIsbnSearch ? `isbn:${cleanDigits}` : cleanQ;
          if (!isIsbnSearch) {
            if (cleanC) searchQuery += ` inauthor:${cleanC}`;
            if (cleanP) searchQuery += ` inpublisher:${cleanP}`;
          }
          const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(searchQuery)}&maxResults=25`);
          if (res.ok) rawJson = await res.text();
        }

        const data = JSON.parse(rawJson || '{"items":[]}');
        (data.items || []).forEach(it => {
          const info = it.volumeInfo || {};
          let img = info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || '';
          if (img) {
            img = img.replace('http://', 'https://').replace('&edge=curl', '');
          }
          const year = info.publishedDate ? parseInt(info.publishedDate.substring(0, 4), 10) || null : null;

          let isbn = '--';
          (info.industryIdentifiers || []).forEach(id => {
            if (id.type === 'ISBN_13') isbn = id.identifier;
            else if (id.type === 'ISBN_10' && isbn === '--') isbn = id.identifier;
          });

          gbResults.push({
            type: 'book',
            source: 'Google Books',
            title: info.title || cleanQ,
            creator: (info.authors || []).join(', ') || cleanC || 'Autor desconocido',
            releaseYear: year || new Date().getFullYear(),
            publisher: info.publisher || 'Editorial independiente',
            country: 'Internacional',
            coverUrl: img,
            synopsis: info.description || 'Sin sinopsis disponible.',
            tags: canonicalizeTags(info.categories || ['Literatura', 'Libro']),
            status: 'todo',
            isWishlist: false,
            userRating: 0,
            userNotes: '',
            details: {
              author: (info.authors || []).join(', ') || cleanC,
              publisher: info.publisher || '',
              editionNumber: '',
              editionYear: year,
              translator: '',
              pageCount: info.pageCount || null,
              isbn: isbn !== '--' ? isbn : (isIsbnSearch ? cleanDigits : '--'),
              language: normalizeLanguage(info.language || 'es'),
              synopsis: info.description || ''
            }
          });
        });
      } catch (e) {
        console.warn('Google Books no respondió:', e);
      }
      return gbResults;
    };

    // --- Tarea C: OpenLibrary (Extracción de Año Original y Ediciones) ---
    const fetchOpenLibrary = async () => {
      const olResults = [];
      try {
        const fieldsList = 'key,title,author_name,first_publish_year,publisher,isbn,number_of_pages_median,number_of_pages,language,cover_i,subject,first_sentence,edition_count,publish_year';
        let olUrl = '';

        if (isIsbnSearch) {
          olUrl = `https://openlibrary.org/search.json?isbn=${encodeURIComponent(cleanDigits)}&fields=${fieldsList}&limit=25`;
        } else {
          const searchTokens = [cleanQ];
          if (cleanC) searchTokens.push(cleanC);
          olUrl = `https://openlibrary.org/search.json?q=${encodeURIComponent(searchTokens.join(' '))}&fields=${fieldsList}&limit=35`;
        }

        const res = await fetch(olUrl);
        if (res.ok) {
          const data = await res.json();
          (data.docs || []).forEach(doc => {
            const pubList = Array.isArray(doc.publisher) ? doc.publisher : (doc.publisher ? [doc.publisher] : []);
            let pubName = 'Editorial independiente';
            if (pubList.length > 0) {
              if (cleanP) {
                const matchPub = pubList.find(p => p.toLowerCase().includes(cleanP.toLowerCase()));
                pubName = matchPub || pubList[0];
              } else {
                pubName = pubList[0];
              }
            }

            const isbnList = Array.isArray(doc.isbn) ? doc.isbn : (doc.isbn ? [doc.isbn] : []);
            const isbn13 = isbnList.find(id => String(id).replace(/[-\s]/g, '').length === 13);
            const isbn10 = isbnList.find(id => String(id).replace(/[-\s]/g, '').length === 10);
            const finalIsbn = isbn13 || isbn10 || isbnList[0] || (isIsbnSearch ? cleanDigits : '--');

            let coverImg = '';
            if (doc.cover_i) {
              coverImg = `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`;
            } else if (finalIsbn !== '--') {
              coverImg = `https://covers.openlibrary.org/b/isbn/${finalIsbn}-L.jpg?default=false`;
            }

            const rawLang = doc.language?.[0] || 'spa';
            const pagesNum = parseInt(doc.number_of_pages_median || doc.number_of_pages, 10) || null;
            const editionNum = doc.edition_count ? `${doc.edition_count}ª edición` : '1ª edición';

            // DUALIDAD TEMPORAL: Año original histórico vs año del ejemplar
            const originalYear = doc.first_publish_year || (doc.publish_year ? Math.min(...doc.publish_year) : null);
            const editionYear = doc.publish_year ? Math.max(...doc.publish_year) : originalYear;

            let synopsisText = `Edición registrada en OpenLibrary (${pubName}).`;
            if (doc.first_sentence) {
              const sentenceVal = typeof doc.first_sentence === 'object' ? doc.first_sentence.value : doc.first_sentence;
              if (sentenceVal) synopsisText = `«${sentenceVal}»`;
            }

            const rawSubjects = Array.isArray(doc.subject) ? doc.subject.slice(0, 5) : [];
            const tagsList = rawSubjects.length > 0 ? rawSubjects : ['Literatura', 'Libro'];

            olResults.push({
              type: 'book',
              source: 'OpenLibrary',
              title: doc.title || cleanQ,
              creator: (doc.author_name || []).join(', ') || cleanC || 'Autor desconocido',
              releaseYear: originalYear || editionYear || new Date().getFullYear(),
              publisher: pubName,
              country: 'Internacional',
              coverUrl: coverImg,
              synopsis: synopsisText,
              tags: canonicalizeTags(tagsList),
              status: 'todo',
              isWishlist: false,
              userRating: 0,
              userNotes: '',
              details: {
                author: (doc.author_name || []).join(', ') || cleanC,
                publisher: pubName,
                editionNumber: editionNum,
                editionYear: editionYear,
                translator: '',
                pageCount: pagesNum,
                isbn: finalIsbn,
                language: normalizeLanguage(rawLang),
                synopsis: synopsisText
              }
            });
          });
        }
      } catch (e) {
        console.warn('OpenLibrary no respondió:', e);
      }
      return olResults;
    };

    const [supabaseHits, googleHits, openLibHits] = await Promise.all([
      fetchSupabase(),
      fetchGoogleBooks(),
      fetchOpenLibrary()
    ]);

    const combined = [...supabaseHits, ...googleHits, ...openLibHits];
    const seenSignatures = new Set();

    // DEDUPLICACIÓN INTELIGENTE: Preserva ediciones distintas y fuentes diferentes
    combined.forEach(item => {
      const isbnKey = (item.details?.isbn && item.details.isbn !== '--') ? item.details.isbn : '';
      const sig = `${item.source}::${item.title.toLowerCase()}::${(item.publisher || '').toLowerCase()}::${item.details?.editionYear || item.releaseYear}::${isbnKey}`;
      if (!seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        results.push(item);
      }
    });

    if (cleanP || cleanC) {
      const lowerP = cleanP.toLowerCase();
      const lowerC = cleanC.toLowerCase();

      results.sort((a, b) => {
        const aPub = (a.publisher || a.details?.publisher || '').toLowerCase();
        const bPub = (b.publisher || b.details?.publisher || '').toLowerCase();
        const aCreator = (a.creator || a.details?.author || '').toLowerCase();
        const bCreator = (b.creator || b.details?.author || '').toLowerCase();

        let aScore = 0;
        let bScore = 0;

        if (lowerP && aPub.includes(lowerP)) aScore += 50;
        if (lowerP && bPub.includes(lowerP)) bScore += 50;
        if (lowerC && aCreator.includes(lowerC)) aScore += 10;
        if (lowerC && bCreator.includes(lowerC)) bScore += 10;
        if (a.coverUrl) aScore += 2;
        if (b.coverUrl) bScore += 2;

        return bScore - aScore;
      });
    }
  }

  // ==========================================================================
  // 🎬 2. CINE: OMDb API
  // ==========================================================================
  else if (type === 'movie') {
    const omdbKey = localStorage.getItem(OMDB_KEY_STORAGE);

    if (omdbKey) {
      const resolvedEnTitle = await resolveEnglishMovieTitle(cleanQ);
      const searchTerms = [cleanQ];
      if (resolvedEnTitle && resolvedEnTitle.toLowerCase() !== cleanQ.toLowerCase()) {
        searchTerms.push(resolvedEnTitle);
      }

      const seenImdbIds = new Set();
      const rawCandidates = [];

      await Promise.all(searchTerms.map(async (term) => {
        try {
          const searchUrl = `https://www.omdbapi.com/?apikey=${omdbKey}&s=${encodeURIComponent(term)}&type=movie`;
          const res = await fetch(searchUrl);
          if (res.ok) {
            const data = await res.json();
            if (data.Search && Array.isArray(data.Search)) {
              data.Search.slice(0, 10).forEach(m => {
                if (!seenImdbIds.has(m.imdbID)) {
                  seenImdbIds.add(m.imdbID);
                  rawCandidates.push(m);
                }
              });
            }
          }
        } catch (e) {}
      }));

      await Promise.all(rawCandidates.map(async (m) => {
        try {
          const detailRes = await fetch(`https://www.omdbapi.com/?apikey=${omdbKey}&i=${m.imdbID}&plot=full`);
          if (detailRes.ok) {
            const d = await detailRes.json();
            const year = parseInt(d.Year, 10) || (m.Year ? parseInt(m.Year, 10) : new Date().getFullYear());
            const poster = (d.Poster && d.Poster !== 'N/A') ? d.Poster : ((m.Poster && m.Poster !== 'N/A') ? m.Poster : '');
            const runtimeNum = parseInt(d.Runtime, 10) || null;
            const cast = d.Actors && d.Actors !== 'N/A' ? d.Actors.split(',').map(a => a.trim()) : [];
            const rawCountry = (d.Country && d.Country !== 'N/A') ? d.Country : 'Internacional';
            const director = d.Director && d.Director !== 'N/A' ? d.Director : (cleanC || 'Director');
            const rawGenreArray = d.Genre && d.Genre !== 'N/A'
              ? d.Genre.split(',').map(g => g.trim())
              : ['Cine'];

            const candidate = {
              type: 'movie',
              title: d.Title || m.Title,
              creator: director,
              releaseYear: year
            };

            if (!isItemDuplicate(candidate, results)) {
              results.push({
                type: 'movie',
                source: 'OMDb',
                title: d.Title || m.Title,
                creator: director,
                releaseYear: year,
                publisher: d.Production && d.Production !== 'N/A' ? d.Production : '',
                country: canonicalizeCountry(rawCountry),
                coverUrl: poster,
                synopsis: d.Plot && d.Plot !== 'N/A' ? d.Plot : 'Sin sinopsis disponible.',
                tags: canonicalizeTags(rawGenreArray),
                status: 'todo',
                isWishlist: false,
                userRating: 0,
                userNotes: '',
                details: {
                  director: director,
                  imdbId: d.imdbID || m.imdbID || '',
                  runtime: runtimeNum,
                  voteAverage: d.imdbRating && d.imdbRating !== 'N/A' ? d.imdbRating : null,
                  cast: cast,
                  studio: d.Production && d.Production !== 'N/A' ? d.Production : 'Estudio Cinematográfico'
                }
              });
            }
          }
        } catch (err) {}
      }));
    }
  }

  // ==========================================================================
  // 🎵 3. MÚSICA: Discogs + MusicBrainz
  // ==========================================================================
  else if (type === 'music') {
    const discogsToken = localStorage.getItem(DISCOGS_TOKEN_STORAGE);

    const fetchDiscogs = async () => {
      const hits = [];
      if (discogsToken) {
        try {
          const cleanArtistPlain = removeAccents(cleanC);
          const cleanTitlePlain = removeAccents(cleanQ);
          const cleanPubPlain = removeAccents(cleanP);
          const fullQuery = `${cleanArtistPlain} ${cleanTitlePlain} ${cleanPubPlain}`.trim() || cleanTitlePlain;

          const discogsUrl = `https://api.discogs.com/database/search?q=${encodeURIComponent(fullQuery)}&type=release&per_page=15&token=${encodeURIComponent(discogsToken)}`;
          const res = await fetch(discogsUrl);
          if (res.ok) {
            const data = await res.json();
            for (const rel of (data.results || [])) {
              let artist = cleanC || 'Artista';
              let albumTitle = rel.title || cleanQ;

              if (rel.title && rel.title.includes(' - ')) {
                const parts = rel.title.split(' - ');
                artist = parts[0].trim();
                albumTitle = parts.slice(1).join(' - ').trim();
              }

              const labelStr = (rel.label || [])[0] || 'Discográfica';
              const formatStr = (rel.format || []).join(', ') || 'Álbum';
              const rawGenres = Array.isArray(rel.genre) ? rel.genre : (rel.genre ? [rel.genre] : []);
              const rawStyles = Array.isArray(rel.style) ? rel.style : (rel.style ? [rel.style] : []);
              const combinedMusicTags = [...rawGenres, ...rawStyles];

              hits.push({
                type: 'music',
                source: 'Discogs',
                title: albumTitle,
                creator: artist,
                releaseYear: parseInt(rel.year, 10) || new Date().getFullYear(),
                publisher: labelStr,
                country: canonicalizeCountry(rel.country || 'Internacional'),
                coverUrl: rel.cover_image || rel.thumb || '',
                synopsis: `Lanzamiento discográfico en Discogs. Sello: ${labelStr}. Formato: ${formatStr}.`,
                tags: canonicalizeTags(combinedMusicTags.length > 0 ? combinedMusicTags : ['Música']),
                status: 'todo',
                isWishlist: false,
                userRating: 0,
                userNotes: '',
                details: {
                  artist: artist,
                  format: formatStr,
                  discogsId: rel.id,
                  tracklist: []
                }
              });
            }
          }
        } catch (e) {}
      }
      return hits;
    };

    const fetchMusicBrainz = async () => {
      const hits = [];
      try {
        let mbQuery = '';
        if (cleanC && cleanQ) {
          mbQuery = `release:"${cleanQ}" AND (artist:"${cleanC}" OR artistname:"${cleanC}")`;
        } else if (cleanC) {
          mbQuery = `artist:"${cleanC}" OR artistname:"${cleanC}"`;
        } else {
          mbQuery = `release:"${cleanQ}" OR "${cleanQ}"`;
        }

        const mbUrl = `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(mbQuery)}&fmt=json&limit=15`;
        const res = await fetch(mbUrl, {
          headers: { 'User-Agent': 'AteneaCulturalApp/2.0 ( contacto@atenea.local )' }
        });

        if (res.ok) {
          const data = await res.json();
          for (const rel of (data.releases || [])) {
            const artist = (rel['artist-credit'] || []).map(a => a.name).join(', ') || cleanC || 'Artista';
            const year = rel.date ? parseInt(rel.date.substring(0, 4), 10) || null : null;
            const coverUrl = `https://coverartarchive.org/release/${rel.id}/front-500`;
            const trackCount = rel['track-count'] || '--';
            const mbTags = (rel.tags || []).map(t => (typeof t === 'string' ? t : (t.name || '')));
            const mbGenres = (rel.genres || []).map(g => (typeof g === 'string' ? g : (g.name || '')));
            const rawMbTags = [...mbGenres, ...mbTags];
            const mbFormat = rel.media?.[0]?.format || 'Álbum';
            const mbLabel = rel['label-info-list']?.[0]?.label?.name || rel['label-info']?.[0]?.label?.name || 'Sello discográfico';

            hits.push({
              type: 'music',
              source: 'MusicBrainz',
              title: rel.title || cleanQ,
              creator: artist,
              releaseYear: year || new Date().getFullYear(),
              publisher: mbLabel,
              country: canonicalizeCountry(rel.country || 'Internacional'),
              coverUrl: coverUrl,
              synopsis: `Álbum registrado en MusicBrainz. Pistas: ${trackCount}.`,
              tags: canonicalizeTags(rawMbTags.length > 0 ? rawMbTags : ['Música', 'Álbum']),
              status: 'todo',
              isWishlist: false,
              userRating: 0,
              userNotes: '',
              details: {
                artist: artist,
                format: mbFormat,
                mbid: rel.id,
                tracklist: []
              }
            });
          }
        }
      } catch (e) {}
      return hits;
    };

    const [dHits, mbHits] = await Promise.all([fetchDiscogs(), fetchMusicBrainz()]);
    results = [...dHits, ...mbHits];
  }

  return results;
}

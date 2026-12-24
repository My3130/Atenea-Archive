// ============================================================================
// SRC/API/COVERS.JS - Buscador Automático de Portadas
// ============================================================================

import { OMDB_KEY_STORAGE } from '../state.js';
import { cleanTitle, resolveEnglishMovieTitle } from './helpers.js';

export async function fetchAutomaticCover(item) {
  const titleClean = cleanTitle(item.title);
  const creatorClean = cleanTitle(item.details?.author || item.details?.artist || item.details?.director || item.creator || '');
  const year = item.releaseYear ? parseInt(item.releaseYear, 10) : null;

  try {
    if (item.type === 'movie') {
      const omdbKey = localStorage.getItem(OMDB_KEY_STORAGE);
      if (omdbKey) {
        async function fetchPosterFromOMDb(term) {
          try {
            let omdbUrl = `https://www.omdbapi.com/?apikey=${omdbKey}&t=${encodeURIComponent(term)}&type=movie`;
            if (year) omdbUrl += `&y=${year}`;

            const res = await fetch(omdbUrl);
            if (res.ok) {
              const data = await res.json();
              if (data.Poster && data.Poster !== 'N/A') return data.Poster;
            }

            const sRes = await fetch(`https://www.omdbapi.com/?apikey=${omdbKey}&s=${encodeURIComponent(term)}&type=movie`);
            if (sRes.ok) {
              const sData = await sRes.json();
              if (sData.Search && sData.Search.length > 0) {
                let match = sData.Search[0];
                if (year) {
                  const ym = sData.Search.find(m => m.Year && m.Year.startsWith(String(year)));
                  if (ym) match = ym;
                }
                if (match.Poster && match.Poster !== 'N/A') return match.Poster;
              }
            }
          } catch (e) {}
          return '';
        }

        let poster = await fetchPosterFromOMDb(titleClean);
        if (poster) return poster;

        const enTitle = await resolveEnglishMovieTitle(titleClean);
        if (enTitle) {
          poster = await fetchPosterFromOMDb(enTitle);
          if (poster) return poster;
        }
      }
    }
    else if (item.type === 'music') {
      try {
        const mbQuery = creatorClean
          ? `releasegroup:"${encodeURIComponent(titleClean)}"+AND+artist:"${encodeURIComponent(creatorClean)}"`
          : `releasegroup:"${encodeURIComponent(titleClean)}"`;
        const res = await fetch(`https://musicbrainz.org/ws/2/release-group/?query=${mbQuery}&fmt=json&limit=1`, {
          headers: { 'User-Agent': 'AteneaCulturalApp/2.0 ( contacto@atenea.local )' }
        });
        if (res.ok) {
          const data = await res.json();
          const rgId = data['release-groups']?.[0]?.id;
          if (rgId) return `https://coverartarchive.org/release-group/${rgId}/front-500`;
        }
      } catch (e) {}
    }
    else if (item.type === 'book') {
      try {
        const gbQuery = creatorClean
          ? `intitle:${encodeURIComponent(titleClean)}+inauthor:${encodeURIComponent(creatorClean)}`
          : encodeURIComponent(titleClean);
        const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${gbQuery}&maxResults=1`);
        if (res.ok) {
          const data = await res.json();
          const info = data.items?.[0]?.volumeInfo || {};
          let img = info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || '';
          if (img) {
            return img.replace('http://', 'https://').replace('&edge=curl', '');
          }
        }
      } catch (e) {}

      try {
        const olRes = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(titleClean + ' ' + creatorClean)}&limit=1`);
        if (olRes.ok) {
          const olData = await olRes.json();
          const doc = olData.docs?.[0];
          if (doc?.cover_i) {
            return `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`;
          }
          const isbnList = Array.isArray(doc?.isbn) ? doc.isbn : [];
          if (isbnList.length > 0) {
            return `https://covers.openlibrary.org/b/isbn/${isbnList[0]}-L.jpg?default=false`;
          }
        }
      } catch (e) {}
    }
  } catch (e) {}

  return '';
}

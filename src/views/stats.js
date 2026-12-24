// ============================================================================
// SRC/VIEWS/STATS.JS - Panel de Estadísticas Culturales (Escala Relativa)
// ============================================================================

import {
  library,
  COUNTRY_FLAGS,
  refreshLucide
} from '../state.js';

import { escapeHtml } from '../modals.js';

/**
 * Calcula y renderiza los contadores globales y rankings de países y etiquetas.
 */
export function renderStatsDashboard() {
  const totalItems = library.length || 1;
  const booksCount = library.filter(i => i.type === 'book').length;
  const moviesCount = library.filter(i => i.type === 'movie').length;
  const musicCount = library.filter(i => i.type === 'music').length;
  const countriesSet = new Set(library.map(i => i.country).filter(Boolean));

  const countBooksEl = document.getElementById('stat-count-books');
  const countMoviesEl = document.getElementById('stat-count-movies');
  const countMusicEl = document.getElementById('stat-count-music');
  const countCountriesEl = document.getElementById('stat-count-countries');

  if (countBooksEl) countBooksEl.textContent = String(booksCount);
  if (countMoviesEl) countMoviesEl.textContent = String(moviesCount);
  if (countMusicEl) countMusicEl.textContent = String(musicCount);
  if (countCountriesEl) countCountriesEl.textContent = String(countriesSet.size);

  const countryCounts = {};
  library.forEach(i => {
    if (i.country) countryCounts[i.country] = (countryCounts[i.country] || 0) + 1;
  });
  const sortedCountries = Object.entries(countryCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxCountryCount = sortedCountries[0]?.[1] || 1;

  const topCountriesList = document.getElementById('stats-top-countries');
  if (topCountriesList) {
    if (sortedCountries.length === 0) {
      topCountriesList.innerHTML = '<div style="color:var(--text-muted); font-size:0.8rem;">Sin datos suficientes.</div>';
    } else {
      const fragment = document.createDocumentFragment();
      sortedCountries.forEach(([country, count]) => {
        const flag = COUNTRY_FLAGS[country] || '📍';
        const globalPercent = Math.round((count / totalItems) * 100);
        const visualBarWidth = Math.round((count / maxCountryCount) * 100);
        const row = document.createElement('div');
        row.className = 'stat-rank-row';
        const safeCountry = escapeHtml(country);

        row.innerHTML = `
          <span class="stat-rank-label" title="${safeCountry}">${flag} ${safeCountry}</span>
          <div class="stat-rank-bar-track">
            <div class="stat-rank-bar" style="width: ${visualBarWidth}%;"></div>
          </div>
          <span class="stat-rank-val">${count} (${globalPercent}%)</span>
        `;
        fragment.appendChild(row);
      });
      topCountriesList.replaceChildren(fragment);
    }
  }

  const tagCounts = {};
  library.forEach(i => {
    (i.tags || []).forEach(t => {
      tagCounts[t] = (tagCounts[t] || 0) + 1;
    });
  });
  const sortedTags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxTagCount = sortedTags[0]?.[1] || 1;

  const topTagsList = document.getElementById('stats-top-tags');
  if (topTagsList) {
    if (sortedTags.length === 0) {
      topTagsList.innerHTML = '<div style="color:var(--text-muted); font-size:0.8rem;">Sin datos suficientes.</div>';
    } else {
      const fragment = document.createDocumentFragment();
      sortedTags.forEach(([tag, count]) => {
        const globalPercent = Math.round((count / totalItems) * 100);
        const visualBarWidth = Math.round((count / maxTagCount) * 100);
        const row = document.createElement('div');
        row.className = 'stat-rank-row';
        const safeTag = escapeHtml(tag);

        row.innerHTML = `
          <span class="stat-rank-label" title="${safeTag}">🏷️ ${safeTag}</span>
          <div class="stat-rank-bar-track">
            <div class="stat-rank-bar" style="width: ${visualBarWidth}%; background:var(--wishlist-gold);"></div>
          </div>
          <span class="stat-rank-val">${count} (${globalPercent}%)</span>
        `;
        fragment.appendChild(row);
      });
      topTagsList.replaceChildren(fragment);
    }
  }

  refreshLucide();
}

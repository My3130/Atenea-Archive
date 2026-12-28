// ============================================================================
// SRC/MODALS/MODAL-WRAP.JS - El Anuario Cultural (Salón 2.5D + Carruseles 3D)
// - Escena principal «El Salón» 16:9 con 3 zonas vivas y cursor de pluma CSS
// - Motor único reutilizable de carrusel CSS 3D (Cine, Libros, Vinilos) con drag
// - Filtro unificado de obras destacadas (userRating >= 4.5) + Todo el Archivo
// - Vista Resumen rápida (Skip) conservando crónica, totales y Obras Maestras
// - Cero GPU en reposo y desmontaje completo al cerrar #wrap-modal
// ============================================================================

import {
  library,
  refreshLucide,
  showToast,
  blobUrlCache,
  getCoverBlobUrl
} from '../state.js';
import { escapeHtml, MONTH_NAMES } from './utils.js';
import { openDetailModal } from './modal-detail.js';

const FEATURED_MIN_RATING = 4.5;
const SALON_BOOK_MAX = 16;
const SALON_BOOKS_PER_SHELF = 4;
const SALON_BOOK_HEIGHTS = ['72%', '79%', '74%', '77%'];
const CAROUSEL_WINDOW_RADIUS = 3;
const WHEEL_COOLDOWN_MS = 140;
const DRAG_THRESHOLD_PX = 8;
const DRAG_STEP_PX = 95;

const DISCIPLINE_META = {
  movie: {
    kicker: 'Pared de Cine',
    titlePrefix: 'Cine',
    emptyIcon: 'film',
    labelPlural: 'destacadas',
    labelSingular: 'destacada'
  },
  book: {
    kicker: 'Estantería Editorial',
    titlePrefix: 'Literatura',
    emptyIcon: 'book-open',
    labelPlural: 'destacadas',
    labelSingular: 'destacada'
  },
  music: {
    kicker: 'Tocadiscos Nocturno',
    titlePrefix: 'Música',
    emptyIcon: 'disc-3',
    labelPlural: 'destacadas',
    labelSingular: 'destacada'
  }
};

const wrapState = {
  activeYear: new Date().getFullYear(),
  view: 'salon',
  discipline: 'movie',
  filterMode: 'featured',
  carouselIndex: 0,
  yearItems: [],
  byDiscipline: {
    movie: { all: [], featured: [] },
    book: { all: [], featured: [] },
    music: { all: [], featured: [] }
  },
  renderEpoch: 0,
  counterRafId: 0,
  tiltRafId: 0,
  lastWheelAt: 0,
  suppressCarouselClick: false,
  suppressClickTimer: 0,
  carouselCleanups: [],
  modalCleanups: []
};

function getItemDateKey(item) {
  return item?.dateFinished || item?.dateStarted || item?.createdAt || '';
}

function getItemCreator(item) {
  return item?.details?.author || item?.details?.director || item?.details?.artist || item?.creator || '';
}

function formatItemRating(rating) {
  const num = Number(rating);
  if (!num || Number.isNaN(num) || num <= 0) return '';
  if (num === 5) return '★★★★★';
  const decimals = num % 1 === 0 ? 0 : (num % 0.5 === 0 ? 1 : 2);
  return `★ ${num.toFixed(decimals)}`;
}

function isValidCoverSrc(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  );
}

function sortByRatingAndDate(items) {
  return [...items].sort((a, b) => {
    const ratingDiff = Number(b.userRating || 0) - Number(a.userRating || 0);
    if (ratingDiff !== 0) return ratingDiff;
    const dateDiff = getItemDateKey(b).localeCompare(getItemDateKey(a));
    if (dateDiff !== 0) return dateDiff;
    return String(a.title || '').localeCompare(String(b.title || ''));
  });
}

function resolveCoverIntoImg(imgEl, fallbackEl, item, epoch) {
  const showFallback = () => {
    imgEl.style.display = 'none';
    if (fallbackEl) fallbackEl.classList.remove('hidden');
  };

  imgEl.addEventListener('error', showFallback, { once: true });

  if (blobUrlCache.has(item.id)) {
    const cached = blobUrlCache.get(item.id);
    if (cached) {
      imgEl.src = cached;
      return;
    }
  }

  const fallbackUrl = isValidCoverSrc(item.coverUrl) ? item.coverUrl : '';
  if (fallbackUrl) {
    imgEl.src = fallbackUrl;
  }

  getCoverBlobUrl(item.id, fallbackUrl)
    .then((resolvedUrl) => {
      if (epoch !== wrapState.renderEpoch || !imgEl.isConnected) return;
      if (resolvedUrl) {
        if (imgEl.src !== resolvedUrl) imgEl.src = resolvedUrl;
        if (fallbackEl) fallbackEl.classList.add('hidden');
        imgEl.style.display = 'block';
      } else if (!fallbackUrl) {
        showFallback();
      }
    })
    .catch(() => {
      if (epoch !== wrapState.renderEpoch || !imgEl.isConnected) return;
      if (!fallbackUrl) showFallback();
    });
}

function createCoverImgPair(item, imgClass, fallbackClass, epoch) {
  const img = document.createElement('img');
  img.className = imgClass;
  img.alt = item.title || 'Portada';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.draggable = false;

  const fallback = document.createElement('div');
  fallback.className = `${fallbackClass} hidden`;
  fallback.textContent = item.title || 'Sin título';

  if (!blobUrlCache.has(item.id) && !isValidCoverSrc(item.coverUrl)) {
    img.style.display = 'none';
    fallback.classList.remove('hidden');
  }

  resolveCoverIntoImg(img, fallback, item, epoch);
  return { img, fallback };
}

function computeYearData(targetYear = null) {
  const availableYears = new Set();
  library.forEach((item) => {
    if (!item.isWishlist && item.status === 'completed') {
      const d = getItemDateKey(item);
      if (d && d.length >= 4) {
        const y = parseInt(d.substring(0, 4), 10);
        if (!Number.isNaN(y)) availableYears.add(y);
      }
    }
  });

  const currentYear = new Date().getFullYear();
  availableYears.add(currentYear);
  const sortedYears = Array.from(availableYears).sort((a, b) => b - a);

  let activeYear;
  if (targetYear === 'all') {
    activeYear = 'all';
  } else {
    const parsedTarget = targetYear !== null ? parseInt(targetYear, 10) : NaN;
    activeYear = (!Number.isNaN(parsedTarget) && availableYears.has(parsedTarget))
      ? parsedTarget
      : (Number.isNaN(parsedTarget) ? sortedYears[0] : parsedTarget);
  }

  const yearItems = library.filter((item) => {
    if (item.isWishlist === true) return false;
    if (item.status !== 'completed') return false;
    if (activeYear === 'all') return true;
    const d = getItemDateKey(item);
    return Boolean(d && d.startsWith(String(activeYear)));
  });

  const moviesAll = sortByRatingAndDate(yearItems.filter((i) => i.type === 'movie'));
  const booksAll = sortByRatingAndDate(yearItems.filter((i) => i.type === 'book'));
  const musicAll = sortByRatingAndDate(yearItems.filter((i) => i.type === 'music'));

  wrapState.activeYear = activeYear;
  wrapState.yearItems = yearItems;
  wrapState.byDiscipline = {
    movie: {
      all: moviesAll,
      featured: moviesAll.filter((i) => Number(i.userRating || 0) >= FEATURED_MIN_RATING)
    },
    book: {
      all: booksAll,
      featured: booksAll.filter((i) => Number(i.userRating || 0) >= FEATURED_MIN_RATING)
    },
    music: {
      all: musicAll,
      featured: musicAll.filter((i) => Number(i.userRating || 0) >= FEATURED_MIN_RATING)
    }
  };

  return { sortedYears, activeYear, yearItems };
}

function populateYearSelectors(sortedYears, activeYear) {
  const yearOptions = sortedYears
    .map((y) => `<option value="${y}" ${y === activeYear ? 'selected' : ''}>Anuario ${y}</option>`)
    .join('');
  const allOption = `<option value="all" ${activeYear === 'all' ? 'selected' : ''}>Todo el Archivo</option>`;
  const optionsHtml = `${yearOptions}${allOption}`;

  const summarySelect = document.getElementById('wrap-year-select');
  const salonSelect = document.getElementById('wrap-salon-year-select');

  if (summarySelect) summarySelect.innerHTML = optionsHtml;
  if (salonSelect) salonSelect.innerHTML = optionsHtml;
}

function renderSummaryContent(activeYear, yearItems) {
  const wrapHeroTitle = document.getElementById('wrap-hero-title');
  const wrapStatsBooks = document.getElementById('wrap-stats-books');
  const wrapStatsMovies = document.getElementById('wrap-stats-movies');
  const wrapStatsMusic = document.getElementById('wrap-stats-music');
  const wrapStatsTotal = document.getElementById('wrap-stats-total');
  const wrapStar5Grid = document.getElementById('wrap-star5-grid');
  const wrapStar5Count = document.getElementById('wrap-star5-count');
  const wrapTopCreator = document.getElementById('wrap-top-creator');
  const wrapPeakMonth = document.getElementById('wrap-peak-month');
  const wrapNarrative = document.getElementById('wrap-narrative');
  const star5Heading = document.querySelector('#wrap-summary-view .star5-header h4');

  const isAll = activeYear === 'all';
  if (wrapHeroTitle) {
    wrapHeroTitle.textContent = isAll ? 'Todo tu Archivo Cultural' : `Tu Año Cultural ${activeYear}`;
  }
  if (star5Heading) {
    star5Heading.innerHTML = '<i data-lucide="star"></i> Muro de Obras Maestras (≥ 4.5 ★)';
  }

  const books = yearItems.filter((i) => i.type === 'book').length;
  const movies = yearItems.filter((i) => i.type === 'movie').length;
  const music = yearItems.filter((i) => i.type === 'music').length;

  if (wrapStatsBooks) wrapStatsBooks.textContent = String(books);
  if (wrapStatsMovies) wrapStatsMovies.textContent = String(movies);
  if (wrapStatsMusic) wrapStatsMusic.textContent = String(music);
  if (wrapStatsTotal) wrapStatsTotal.textContent = String(yearItems.length);

  // Muro de Obras Maestras unificado (>= 4.5 estrellas)
  const starItems = sortByRatingAndDate(
    yearItems.filter((i) => Number(i.userRating || 0) >= FEATURED_MIN_RATING)
  );
  if (wrapStar5Count) wrapStar5Count.textContent = `${starItems.length} obra(s)`;

  if (wrapStar5Grid) {
    if (starItems.length === 0) {
      const scopeLabel = isAll ? 'tu archivo completado' : escapeHtml(activeYear);
      wrapStar5Grid.innerHTML = `
        <div class="wrap-empty-stars">
          <i data-lucide="sparkles"></i>
          <span>No registraste obras completadas destacadas (≥ 4.5 ★) en ${scopeLabel}.</span>
        </div>`;
    } else {
      const epoch = wrapState.renderEpoch;
      const fragment = document.createDocumentFragment();
      starItems.forEach((item) => {
        const creator = getItemCreator(item);
        const ratingFormatted = formatItemRating(item.userRating);

        const card = document.createElement('div');
        card.className = 'wrap-5star-card';
        card.dataset.id = item.id;
        card.title = `${item.title || ''} - ${creator}`;

        const thumb = document.createElement('img');
        thumb.className = 'wrap-5star-thumb';
        thumb.alt = item.title || 'Obra maestra';
        thumb.loading = 'lazy';
        thumb.decoding = 'async';
        thumb.addEventListener('error', () => {
          thumb.style.display = 'none';
        }, { once: true });
        resolveCoverIntoImg(thumb, null, item, epoch);

        const info = document.createElement('div');
        info.className = 'wrap-5star-info';
        info.innerHTML = `
          <span class="wrap-5star-title">${escapeHtml(item.title)}</span>
          <span class="wrap-5star-creator">${escapeHtml(creator)}</span>
          <span class="wrap-5star-badge">${escapeHtml(ratingFormatted)}</span>
        `;

        card.appendChild(thumb);
        card.appendChild(info);
        fragment.appendChild(card);
      });
      wrapStar5Grid.replaceChildren(fragment);
    }
  }

  // Creador Cumbre
  const creatorCounts = {};
  yearItems.forEach((i) => {
    const c = getItemCreator(i);
    if (c && c !== 'Desconocido' && c !== 'N/A' && c !== 'Autor desconocido') {
      creatorCounts[c] = (creatorCounts[c] || 0) + 1;
    }
  });
  const topCreatorEntry = Object.entries(creatorCounts).sort((a, b) => b[1] - a[1])[0];
  if (wrapTopCreator) {
    wrapTopCreator.innerHTML = topCreatorEntry
      ? `<strong>${escapeHtml(topCreatorEntry[0])}</strong> <small>(${topCreatorEntry[1]} obra(s) completada(s))</small>`
      : '<span>Sin registros completados</span>';
  }

  // Mes Pico de Consumo
  const monthCounts = {};
  yearItems.forEach((i) => {
    const d = getItemDateKey(i);
    if (d && d.length >= 7) {
      const mIdx = parseInt(d.substring(5, 7), 10) - 1;
      if (!Number.isNaN(mIdx) && mIdx >= 0 && mIdx < 12) {
        monthCounts[mIdx] = (monthCounts[mIdx] || 0) + 1;
      }
    }
  });
  const peakMonthEntry = Object.entries(monthCounts).sort((a, b) => b[1] - a[1])[0];
  if (wrapPeakMonth) {
    wrapPeakMonth.innerHTML = peakMonthEntry
      ? `<strong>${escapeHtml(MONTH_NAMES[parseInt(peakMonthEntry[0], 10)])}</strong> <small>(${peakMonthEntry[1]} consumo(s))</small>`
      : '<span>Sin registros completados</span>';
  }

  // Crónica Curatorial Dinámica
  if (wrapNarrative) {
    if (yearItems.length === 0) {
      wrapNarrative.textContent = isAll
        ? 'Aún no has registrado obras completadas en tu archivo cultural.'
        : `Aún no has registrado obras completadas en el ciclo ${activeYear}.`;
    } else {
      const topTags = {};
      yearItems.forEach((i) => (i.tags || []).forEach((t) => {
        topTags[t] = (topTags[t] || 0) + 1;
      }));
      const popularTags = Object.entries(topTags).sort((a, b) => b[1] - a[1]).slice(0, 3).map((t) => t[0]);

      let narrativeText = isAll
        ? `Tu archivo personal reúne la culminación de ${yearItems.length} obra(s) completada(s). `
        : `Durante el ciclo ${activeYear}, tu biblioteca personal registró la culminación de ${yearItems.length} obra(s). `;

      if (books > 0 || movies > 0 || music > 0) {
        narrativeText += `Tu tiempo se distribuyó entre ${books} libro(s), ${movies} película(s) y ${music} trabajo(s) discográfico(s). `;
      }
      if (popularTags.length > 0) {
        narrativeText += `Los ejes temáticos y estilísticos predominantes transitaron alrededor de «${popularTags.join('», «')}». `;
      }
      if (starItems.length > 0) {
        narrativeText += `Coronaste ${starItems.length} obra(s) destacadas (≥ 4.5 ★), sellando un archivo de elevado valor curatorial.`;
      }
      wrapNarrative.textContent = narrativeText;
    }
  }
}

function cancelCounterAnimation() {
  if (wrapState.counterRafId) {
    cancelAnimationFrame(wrapState.counterRafId);
    wrapState.counterRafId = 0;
  }
}

function animateSalonCounter(targetTotal) {
  const countEl = document.getElementById('wrap-salon-total-count');
  if (!countEl) return;

  cancelCounterAnimation();

  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (targetTotal <= 0 || prefersReduced) {
    countEl.textContent = String(targetTotal);
    return;
  }

  const durationMs = 450;
  const startAt = performance.now();
  countEl.textContent = '0';

  const tick = (now) => {
    const progress = Math.min(1, (now - startAt) / durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    countEl.textContent = String(Math.round(eased * targetTotal));
    if (progress < 1) {
      wrapState.counterRafId = requestAnimationFrame(tick);
    } else {
      countEl.textContent = String(targetTotal);
      wrapState.counterRafId = 0;
    }
  };

  wrapState.counterRafId = requestAnimationFrame(tick);
}

function buildZoneLabel(prefix, count, singular, plural) {
  const label = document.createElement('span');
  label.className = 'salon-zone-label';
  const unit = count === 1 ? singular : plural;
  label.innerHTML = `${escapeHtml(prefix)} · <strong>${count}</strong> ${escapeHtml(unit)}`;
  return label;
}

function syncSalonBackgroundTheme() {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const targetSrc = isLight ? './assets/anuario-salon-light.webp' : './assets/anuario-salon.webp';

  const bgImg = document.querySelector('#wrap-salon-view .wrap-salon-bg');
  if (bgImg && bgImg.dataset.themeSrc !== targetSrc) {
    bgImg.dataset.themeSrc = targetSrc;
    bgImg.onerror = isLight
      ? () => {
          bgImg.onerror = null;
          bgImg.dataset.themeSrc = './assets/anuario-salon.webp';
          bgImg.src = './assets/anuario-salon.webp';
        }
      : null;
    bgImg.src = targetSrc;
  }

  const eyebrowEl = document.querySelector('#wrap-salon-view .wrap-salon-eyebrow');
  if (eyebrowEl) {
    eyebrowEl.textContent = isLight ? 'ATENEA · SALÓN DIURNO' : 'ATENEA · SALÓN NOCTURNO';
  }
}

function renderSalonScene(animateCount = true) {
  syncSalonBackgroundTheme();
  const layer = document.getElementById('wrap-salon-dynamic-layer');
  if (!layer) return;

  const epoch = wrapState.renderEpoch;
  const featuredMovies = wrapState.byDiscipline.movie.featured;
  const featuredBooks = wrapState.byDiscipline.book.featured;
  const featuredMusic = wrapState.byDiscipline.music.featured;

  const fragment = document.createDocumentFragment();

  // 1. ZONA DE CINE (3 marcos a la izquierda)
  const cinemaZone = document.createElement('div');
  cinemaZone.className = 'salon-zone salon-zone-cinema';
  cinemaZone.dataset.zone = 'movie';

  for (let i = 0; i < 3; i++) {
    const movie = featuredMovies[i];
    const frameBtn = document.createElement('button');
    frameBtn.type = 'button';
    frameBtn.className = `salon-movie-frame frame-${i}${movie ? '' : ' is-empty'}`;
    frameBtn.dataset.zone = 'movie';
    frameBtn.dataset.index = String(movie ? i : 0);

    if (movie) {
      const ratingLabel = formatItemRating(movie.userRating);
      frameBtn.title = `${movie.title}${ratingLabel ? ` (${ratingLabel})` : ''}`;
      frameBtn.setAttribute('aria-label', `Abrir cine en ${movie.title}`);
      const { img, fallback } = createCoverImgPair(movie, 'salon-frame-img', 'salon-cover-fallback', epoch);
      frameBtn.appendChild(img);
      frameBtn.appendChild(fallback);
    } else {
      frameBtn.setAttribute('aria-label', 'Abrir galería de cine');
    }
    cinemaZone.appendChild(frameBtn);
  }

  cinemaZone.appendChild(buildZoneLabel('Cine', featuredMovies.length, 'destacada', 'destacadas'));
  fragment.appendChild(cinemaZone);

  // 2. ESTANTERÍA DE LIBROS (4 baldas secuenciales, hasta 4 libros por balda = 16)
  const booksZone = document.createElement('div');
  booksZone.className = 'salon-zone salon-zone-books';
  booksZone.dataset.zone = 'book';
  booksZone.dataset.index = '0';

  const shelfBuckets = [[], [], [], []];
  const booksToShow = featuredBooks.slice(0, SALON_BOOK_MAX);
  booksToShow.forEach((book, idx) => {
    const tierIndex = Math.min(3, Math.floor(idx / SALON_BOOKS_PER_SHELF));
    shelfBuckets[tierIndex].push({ book, originalIndex: idx });
  });

  for (let tierIdx = 0; tierIdx < 4; tierIdx++) {
    const tierEl = document.createElement('div');
    tierEl.className = `salon-bookshelf-tier tier-${tierIdx}`;
    tierEl.dataset.zone = 'book';
    tierEl.dataset.index = '0';

    shelfBuckets[tierIdx].forEach(({ book, originalIndex }) => {
      const bookBtn = document.createElement('button');
      bookBtn.type = 'button';
      bookBtn.className = 'salon-book-item';
      bookBtn.style.setProperty('--book-h', SALON_BOOK_HEIGHTS[originalIndex % SALON_BOOK_HEIGHTS.length]);
      bookBtn.dataset.zone = 'book';
      bookBtn.dataset.index = String(originalIndex);
      const ratingLabel = formatItemRating(book.userRating);
      bookBtn.title = `${book.title}${ratingLabel ? ` (${ratingLabel})` : ''}`;
      bookBtn.setAttribute('aria-label', `Abrir estante en ${book.title}`);

      const { img, fallback } = createCoverImgPair(book, 'salon-book-img', 'salon-cover-fallback', epoch);
      bookBtn.appendChild(img);
      bookBtn.appendChild(fallback);
      tierEl.appendChild(bookBtn);
    });

    booksZone.appendChild(tierEl);
  }

  booksZone.appendChild(buildZoneLabel('Literatura', featuredBooks.length, 'destacada', 'destacadas'));
  fragment.appendChild(booksZone);

  // 3. TOCADISCOS CENTRAL + VINILO #1 APOYADO A LA IZQUIERDA
  const musicZone = document.createElement('div');
  musicZone.className = 'salon-zone salon-zone-music';
  musicZone.dataset.zone = 'music';

  const turntableBtn = document.createElement('button');
  turntableBtn.type = 'button';
  turntableBtn.className = 'salon-turntable-btn';
  turntableBtn.dataset.zone = 'music';
  turntableBtn.dataset.index = '0';
  turntableBtn.title = 'Abrir carrusel de vinilos';
  turntableBtn.setAttribute('aria-label', 'Abrir carrusel de música');
  musicZone.appendChild(turntableBtn);

  const topAlbum = featuredMusic[0];
  if (topAlbum) {
    const vinylBtn = document.createElement('button');
    vinylBtn.type = 'button';
    vinylBtn.className = 'salon-vinyl-stand';
    vinylBtn.dataset.zone = 'music';
    vinylBtn.dataset.index = '0';
    const ratingLabel = formatItemRating(topAlbum.userRating);
    vinylBtn.title = `${topAlbum.title}${ratingLabel ? ` (${ratingLabel})` : ''}`;
    vinylBtn.setAttribute('aria-label', `Abrir carrusel de vinilos en ${topAlbum.title}`);

    const { img, fallback } = createCoverImgPair(topAlbum, 'salon-vinyl-img', 'salon-cover-fallback', epoch);
    vinylBtn.appendChild(img);
    vinylBtn.appendChild(fallback);
    musicZone.appendChild(vinylBtn);
  }

  musicZone.appendChild(buildZoneLabel('Música', featuredMusic.length, 'destacada', 'destacadas'));
  fragment.appendChild(musicZone);

  layer.replaceChildren(fragment);

  if (animateCount) {
    animateSalonCounter(wrapState.yearItems.length);
  } else {
    const countEl = document.getElementById('wrap-salon-total-count');
    if (countEl) countEl.textContent = String(wrapState.yearItems.length);
  }
}

// ============================================================================
// MOTOR ÚNICO DE CARRUSEL CSS 3D (CINE / LIBROS / VINILOS)
// ============================================================================
// REPRODUCTOR DE PREVIEWS ITUNES (30S) BAJO DEMANDA EN TOCADISCOS
// ============================================================================
const itunesPreviewCache = new Map();
const previewAudio = new Audio();
previewAudio.preload = 'none';
previewAudio.volume = 0.75;

const playerState = {
  itemId: null,
  albumTitle: '',
  artist: '',
  tracks: [],
  trackIndex: 0,
  isLoading: false,
  hasSearched: false,
  isMuted: false,
  lastVolume: 0.75,
  audioBound: false
};

function formatPreviewTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function updateCenterVinylSpin(isPlaying) {
  const centerDisc = isPlaying
    ? document.querySelector('.wrap-carousel-card.mode-music.is-center .wrap-vinyl-disc')
    : null;

  document.querySelectorAll('.wrap-vinyl-disc.is-playing').forEach((el) => {
    if (el !== centerDisc) el.classList.remove('is-playing');
  });

  if (centerDisc && !centerDisc.classList.contains('is-playing')) {
    centerDisc.classList.add('is-playing');
  }
}

function stopPreviewAudio() {
  previewAudio.pause();
  previewAudio.removeAttribute('src');
  previewAudio.load();
  updateCenterVinylSpin(false);
}

function updateVinylPlayerUI() {
  const box = document.getElementById('wrap-vinyl-player');
  if (!box) return;

  const playBtn = document.getElementById('btn-player-play');
  const prevBtn = document.getElementById('btn-player-prev');
  const nextBtn = document.getElementById('btn-player-next');
  const muteBtn = document.getElementById('btn-player-mute');
  const titleEl = document.getElementById('wrap-player-track-title');
  const timeEl = document.getElementById('wrap-player-time');
  const seekEl = document.getElementById('wrap-player-seek');
  const volEl = document.getElementById('wrap-player-volume');

  const isPlaying = !previewAudio.paused && Boolean(previewAudio.src);
  updateCenterVinylSpin(isPlaying);

  const tracks = playerState.tracks;
  const currentTrack = tracks[playerState.trackIndex];

  if (playBtn) {
    playBtn.disabled = playerState.isLoading || (playerState.hasSearched && tracks.length === 0);
    playBtn.innerHTML = isPlaying
      ? '<i data-lucide="pause"></i>'
      : '<i data-lucide="play"></i>';
    playBtn.title = isPlaying ? 'Pausar preview' : 'Reproducir preview (30s)';
  }

  if (prevBtn) prevBtn.disabled = playerState.isLoading || tracks.length <= 1 || playerState.trackIndex <= 0;
  if (nextBtn) nextBtn.disabled = playerState.isLoading || tracks.length <= 1 || playerState.trackIndex >= tracks.length - 1;

  if (titleEl) {
    if (playerState.isLoading) {
      titleEl.textContent = 'Buscando previews en iTunes...';
    } else if (currentTrack) {
      const num = String(currentTrack.trackNumber || playerState.trackIndex + 1).padStart(2, '0');
      titleEl.textContent = `${num} · ${currentTrack.trackName}`;
    } else if (playerState.hasSearched) {
      titleEl.textContent = 'Sin preview disponible en iTunes para este álbum';
    } else {
      titleEl.textContent = `Escuchar preview (30s) · ${playerState.albumTitle || 'Álbum'}`;
    }
  }

  const cur = previewAudio.currentTime || 0;
  const dur = Number.isFinite(previewAudio.duration) && previewAudio.duration > 0 ? previewAudio.duration : 30;

  if (timeEl) {
    timeEl.textContent = previewAudio.src ? `${formatPreviewTime(cur)} / ${formatPreviewTime(dur)}` : '0:00 / 0:30';
  }
  if (seekEl) {
    seekEl.disabled = !previewAudio.src;
    seekEl.value = previewAudio.src && dur > 0 ? String(Math.round((cur / dur) * 100)) : '0';
  }
  if (muteBtn) {
    muteBtn.innerHTML = (playerState.isMuted || previewAudio.volume === 0)
      ? '<i data-lucide="volume-x"></i>'
      : '<i data-lucide="volume-2"></i>';
  }
  if (volEl) {
    volEl.value = String(Math.round((playerState.isMuted ? 0 : previewAudio.volume) * 100));
  }

  refreshLucide();
}

function bindPreviewAudioEventsOnce() {
  if (playerState.audioBound) return;
  playerState.audioBound = true;

  previewAudio.addEventListener('timeupdate', () => {
    const timeEl = document.getElementById('wrap-player-time');
    const seekEl = document.getElementById('wrap-player-seek');
    const cur = previewAudio.currentTime || 0;
    const dur = Number.isFinite(previewAudio.duration) && previewAudio.duration > 0 ? previewAudio.duration : 30;
    if (timeEl) timeEl.textContent = `${formatPreviewTime(cur)} / ${formatPreviewTime(dur)}`;
    if (seekEl && dur > 0) seekEl.value = String(Math.round((cur / dur) * 100));
  });

  previewAudio.addEventListener('play', () => updateVinylPlayerUI());
  previewAudio.addEventListener('pause', () => updateVinylPlayerUI());

  previewAudio.addEventListener('ended', () => {
    if (playerState.trackIndex + 1 < playerState.tracks.length) {
      playPreviewTrackAt(playerState.trackIndex + 1);
    } else {
      updateVinylPlayerUI();
    }
  });

  previewAudio.addEventListener('error', () => {
    updateCenterVinylSpin(false);
    updateVinylPlayerUI();
  });
}

async function playPreviewTrackAt(idx) {
  const track = playerState.tracks[idx];
  if (!track || !track.previewUrl) return;
  bindPreviewAudioEventsOnce();

  playerState.trackIndex = idx;
  if (previewAudio.src !== track.previewUrl) {
    previewAudio.src = track.previewUrl;
  }
  try {
    await previewAudio.play();
  } catch (_) {
    updateCenterVinylSpin(false);
  }
  updateVinylPlayerUI();
}

async function handleVinylPlayToggle() {
  bindPreviewAudioEventsOnce();

  if (previewAudio.src && !previewAudio.paused) {
    previewAudio.pause();
    return;
  }

  if (previewAudio.src && previewAudio.paused && playerState.tracks[playerState.trackIndex]) {
    try { await previewAudio.play(); } catch (_) {}
    return;
  }

  const activeItemId = playerState.itemId;
  if (!activeItemId || playerState.isLoading) return;

  if (itunesPreviewCache.has(activeItemId)) {
    playerState.tracks = itunesPreviewCache.get(activeItemId) || [];
    playerState.hasSearched = true;
    if (playerState.tracks.length > 0) {
      await playPreviewTrackAt(0);
    } else {
      updateVinylPlayerUI();
    }
    return;
  }

  const invoke = window.__TAURI__?.core?.invoke;
  if (typeof invoke !== 'function') {
    showToast('Reproductor iTunes disponible dentro de Tauri.', 'info');
    return;
  }

  playerState.isLoading = true;
  updateVinylPlayerUI();

  try {
    const raw = await invoke('fetch_itunes_album_previews', {
      albumTitle: playerState.albumTitle,
      artist: playerState.artist || null
    });
    const parsed = JSON.parse(raw || '[]');
    const tracks = Array.isArray(parsed) ? parsed : [];
    itunesPreviewCache.set(activeItemId, tracks);

    if (playerState.itemId !== activeItemId) return;
    playerState.tracks = tracks;
    playerState.trackIndex = 0;
    playerState.hasSearched = true;
    playerState.isLoading = false;

    if (tracks.length > 0) {
      await playPreviewTrackAt(0);
    } else {
      updateVinylPlayerUI();
    }
  } catch (_) {
    if (playerState.itemId !== activeItemId) return;
    playerState.isLoading = false;
    playerState.hasSearched = true;
    playerState.tracks = [];
    updateVinylPlayerUI();
  }
}

function syncVinylPlayerForItem(activeItem) {
  const stage = document.getElementById('wrap-carousel-stage');
  const existing = document.getElementById('wrap-vinyl-player');

  if (!stage || wrapState.discipline !== 'music' || !activeItem) {
    stopPreviewAudio();
    playerState.itemId = null;
    playerState.tracks = [];
    playerState.hasSearched = false;
    existing?.remove();
    return;
  }

  let playerEl = existing;
  if (!playerEl) {
    playerEl = document.createElement('div');
    playerEl.id = 'wrap-vinyl-player';
    playerEl.className = 'wrap-vinyl-player';
    playerEl.innerHTML = `
      <div class="wrap-player-controls">
        <button type="button" id="btn-player-prev" class="wrap-player-icon-btn" title="Pista anterior" aria-label="Pista anterior">
          <i data-lucide="skip-back"></i>
        </button>
        <button type="button" id="btn-player-play" class="wrap-player-play-btn" title="Reproducir preview (30s)" aria-label="Reproducir preview">
          <i data-lucide="play"></i>
        </button>
        <button type="button" id="btn-player-next" class="wrap-player-icon-btn" title="Pista siguiente" aria-label="Pista siguiente">
          <i data-lucide="skip-forward"></i>
        </button>
      </div>
      <div class="wrap-player-center">
        <div class="wrap-player-track-row">
          <span id="wrap-player-track-title" class="wrap-player-track-title"></span>
          <span id="wrap-player-time" class="wrap-player-time">0:00 / 0:30</span>
        </div>
        <input type="range" id="wrap-player-seek" class="wrap-player-seek" min="0" max="100" value="0" aria-label="Progreso" />
      </div>
      <div class="wrap-player-volume-wrap">
        <button type="button" id="btn-player-mute" class="wrap-player-icon-btn" title="Silenciar" aria-label="Silenciar">
          <i data-lucide="volume-2"></i>
        </button>
        <input type="range" id="wrap-player-volume" class="wrap-player-volume" min="0" max="100" value="75" aria-label="Volumen" />
      </div>
    `;

    playerEl.querySelector('#btn-player-play')?.addEventListener('click', handleVinylPlayToggle);
    playerEl.querySelector('#btn-player-prev')?.addEventListener('click', () => {
      if (playerState.trackIndex > 0) playPreviewTrackAt(playerState.trackIndex - 1);
    });
    playerEl.querySelector('#btn-player-next')?.addEventListener('click', () => {
      if (playerState.trackIndex + 1 < playerState.tracks.length) playPreviewTrackAt(playerState.trackIndex + 1);
    });
    playerEl.querySelector('#wrap-player-seek')?.addEventListener('input', (e) => {
      const dur = Number.isFinite(previewAudio.duration) && previewAudio.duration > 0 ? previewAudio.duration : 0;
      if (dur > 0) previewAudio.currentTime = (Number(e.target.value) / 100) * dur;
    });
    playerEl.querySelector('#btn-player-mute')?.addEventListener('click', () => {
      if (playerState.isMuted) {
        playerState.isMuted = false;
        previewAudio.volume = playerState.lastVolume || 0.75;
      } else {
        playerState.lastVolume = previewAudio.volume || 0.75;
        playerState.isMuted = true;
        previewAudio.volume = 0;
      }
      updateVinylPlayerUI();
    });
    playerEl.querySelector('#wrap-player-volume')?.addEventListener('input', (e) => {
      const val = Math.max(0, Math.min(1, Number(e.target.value) / 100));
      previewAudio.volume = val;
      playerState.lastVolume = val > 0 ? val : playerState.lastVolume;
      playerState.isMuted = val === 0;
      updateVinylPlayerUI();
    });

    stage.appendChild(playerEl);
  }

  const itemId = String(activeItem.id);
  if (playerState.itemId !== itemId) {
    stopPreviewAudio();
    playerState.itemId = itemId;
    playerState.albumTitle = activeItem.title || '';
    playerState.artist = getItemCreator(activeItem) || '';
    playerState.trackIndex = 0;
    playerState.isLoading = false;
    if (itunesPreviewCache.has(itemId)) {
      playerState.tracks = itunesPreviewCache.get(itemId) || [];
      playerState.hasSearched = true;
    } else {
      playerState.tracks = [];
      playerState.hasSearched = false;
    }
  }

  updateVinylPlayerUI();
}

function clearSuppressClickTimer() {
  if (wrapState.suppressClickTimer) {
    clearTimeout(wrapState.suppressClickTimer);
    wrapState.suppressClickTimer = 0;
  }
  wrapState.suppressCarouselClick = false;
}

function unmountCarouselListeners() {
  clearSuppressClickTimer();
  if (wrapState.tiltRafId) {
    cancelAnimationFrame(wrapState.tiltRafId);
    wrapState.tiltRafId = 0;
  }
  while (wrapState.carouselCleanups.length > 0) {
    const fn = wrapState.carouselCleanups.pop();
    try { fn(); } catch (_) {}
  }
}

function getActiveCarouselList() {
  return wrapState.byDiscipline[wrapState.discipline]?.[wrapState.filterMode] || [];
}

function getSlotTransform(offset, discipline) {
  const abs = Math.abs(offset);
  const sign = Math.sign(offset);
  const baseSpread = discipline === 'music' ? 225 : 210;
  const x = offset === 0 ? 0 : (offset * baseSpread - sign * (abs > 1 ? (abs - 1) * 20 : 0));
  const y = 0;
  const z = offset === 0 ? 0 : -abs * 120;
  const ry = offset === 0 ? 0 : (-sign * (26 + (abs - 1) * 6));
  const scale = offset === 0 ? 1 : Math.max(0.62, 0.80 - (abs - 1) * 0.1);
  const opacity = offset === 0 ? 1 : Math.max(0.32, 0.84 - (abs - 1) * 0.22);
  const zIndex = 20 - abs;
  return { x, y, z, ry, scale, opacity, zIndex };
}

function applySlotStyles(cardEl, offset, discipline) {
  const { x, y, z, ry, scale, opacity, zIndex } = getSlotTransform(offset, discipline);
  cardEl.style.setProperty('--c-x', `${x}px`);
  cardEl.style.setProperty('--c-y', `${y}px`);
  cardEl.style.setProperty('--c-z', `${z}px`);
  cardEl.style.setProperty('--c-ry', `${ry}deg`);
  cardEl.style.setProperty('--c-scale', String(scale));
  cardEl.style.setProperty('--c-opacity', String(opacity));
  cardEl.style.setProperty('--c-zindex', String(zIndex));

  const isCenter = offset === 0;
  cardEl.classList.toggle('is-center', isCenter);
  cardEl.setAttribute('aria-current', isCenter ? 'true' : 'false');

  if (!isCenter) {
    cardEl.style.removeProperty('--tilt-x');
    cardEl.style.removeProperty('--tilt-y');
  }
}

function createCarouselCard(item, index, discipline, epoch) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = `wrap-carousel-card mode-${discipline}`;
  card.dataset.itemId = String(item.id);
  card.dataset.index = String(index);
  card.setAttribute('aria-label', `${item.title || 'Obra'}`);

  const { img, fallback } = createCoverImgPair(item, 'wrap-card-cover', 'wrap-card-fallback', epoch);

  if (discipline === 'music') {
    const disc = document.createElement('div');
    disc.className = 'wrap-vinyl-disc';
    const label = document.createElement('div');
    label.className = 'wrap-vinyl-label';
    label.appendChild(img);
    label.appendChild(fallback);
    disc.appendChild(label);
    card.appendChild(disc);
  } else {
    const frame = document.createElement('div');
    frame.className = 'wrap-card-frame';
    frame.appendChild(img);
    frame.appendChild(fallback);
    card.appendChild(frame);
  }

  return card;
}

function updateCarouselFooter(activeItem) {
  const footer = document.getElementById('wrap-carousel-footer');
  const titleEl = document.getElementById('wrap-carousel-item-title');
  const ratingEl = document.getElementById('wrap-carousel-item-rating');
  const subEl = document.getElementById('wrap-carousel-item-sub');
  const openBtn = document.getElementById('btn-carousel-open-detail');

  if (!activeItem) {
    if (footer) footer.classList.add('hidden');
    if (openBtn) openBtn.disabled = true;
    return;
  }

  if (footer) footer.classList.remove('hidden');
  if (openBtn) openBtn.disabled = false;

  if (titleEl) titleEl.textContent = activeItem.title || 'Sin título';

  const ratingText = formatItemRating(activeItem.userRating);
  if (ratingEl) {
    ratingEl.textContent = ratingText || 'Sin nota';
    ratingEl.classList.toggle('hidden', !ratingText);
  }

  const creator = getItemCreator(activeItem) || 'Autor desconocido';
  const parts = [creator];
  if (activeItem.releaseYear) parts.push(String(activeItem.releaseYear));
  const dateKey = getItemDateKey(activeItem);
  if (dateKey && dateKey.length >= 10) {
    parts.push(`Completado ${dateKey.substring(0, 10)}`);
  }
  if (subEl) subEl.textContent = parts.join(' · ');
}

function renderCarouselScene(resetTrack = false) {
  const discipline = wrapState.discipline;
  const meta = DISCIPLINE_META[discipline];
  const allList = wrapState.byDiscipline[discipline].all;
  const list = getActiveCarouselList();
  const isAll = wrapState.activeYear === 'all';

  const kickerEl = document.getElementById('wrap-carousel-kicker');
  const titleEl = document.getElementById('wrap-carousel-title');
  const counterEl = document.getElementById('wrap-carousel-counter');
  const prevBtn = document.getElementById('wrap-carousel-prev');
  const nextBtn = document.getElementById('wrap-carousel-next');
  const track = document.getElementById('wrap-carousel-track');
  const ledge = document.getElementById('wrap-carousel-shelf-ledge');
  const featuredPill = document.getElementById('btn-filter-featured');
  const allPill = document.getElementById('btn-filter-all');

  if (kickerEl) kickerEl.textContent = meta.kicker;
  if (titleEl) {
    titleEl.textContent = `${meta.titlePrefix} · ${isAll ? 'Archivo Completo' : wrapState.activeYear}`;
  }

  if (featuredPill && allPill) {
    featuredPill.textContent = 'Destacadas (≥ 4.5★)';
    allPill.textContent = isAll ? 'Todas' : 'Todas del año';
    const isFeatured = wrapState.filterMode === 'featured';
    featuredPill.classList.toggle('active', isFeatured);
    featuredPill.setAttribute('aria-selected', isFeatured ? 'true' : 'false');
    allPill.classList.toggle('active', !isFeatured);
    allPill.setAttribute('aria-selected', !isFeatured ? 'true' : 'false');
  }

  if (!track) return;

  if (resetTrack) {
    track.replaceChildren();
  }

  if (list.length === 0) {
    if (ledge) ledge.classList.add('hidden');
    if (counterEl) counterEl.textContent = '00 / 00';
    if (prevBtn) prevBtn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;
    updateCarouselFooter(null);
    syncVinylPlayerForItem(null);

    const canShowAll = wrapState.filterMode === 'featured' && allList.length > 0;
    const emptyBox = document.createElement('div');
    emptyBox.className = 'wrap-carousel-empty';

    const scopeText = isAll ? 'todo tu archivo' : `durante ${wrapState.activeYear}`;
    const emptyMsg = canShowAll
      ? `No hay obras con calificación ≥ 4.5★ en ${meta.titlePrefix.toLowerCase()} ${scopeText}.`
      : `Aún no registraste obras completadas en ${meta.titlePrefix.toLowerCase()} ${scopeText}.`;

    emptyBox.innerHTML = `
      <div class="wrap-carousel-empty-icon"><i data-lucide="${escapeHtml(meta.emptyIcon)}"></i></div>
      <h4>Sin obras en esta selección</h4>
      <p>${escapeHtml(emptyMsg)}</p>
    `;

    if (canShowAll) {
      const showAllBtn = document.createElement('button');
      showAllBtn.type = 'button';
      showAllBtn.id = 'btn-carousel-show-all';
      showAllBtn.className = 'wrap-editorial-btn primary';
      showAllBtn.textContent = isAll
        ? `Ver todas (${allList.length})`
        : `Ver todas las obras del año (${allList.length})`;
      emptyBox.appendChild(showAllBtn);
    }

    track.replaceChildren(emptyBox);
    refreshLucide();
    return;
  }

  wrapState.carouselIndex = Math.max(0, Math.min(wrapState.carouselIndex, list.length - 1));
  const activeIdx = wrapState.carouselIndex;

  if (ledge) ledge.classList.add('hidden');
  if (counterEl) {
    counterEl.textContent = `${String(activeIdx + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}`;
  }
  if (prevBtn) prevBtn.disabled = activeIdx <= 0;
  if (nextBtn) nextBtn.disabled = activeIdx >= list.length - 1;

  // Ventana estricta: solo los elementos en [activeIdx - 3, activeIdx + 3] (máximo 7)
  const start = Math.max(0, activeIdx - CAROUSEL_WINDOW_RADIUS);
  const end = Math.min(list.length - 1, activeIdx + CAROUSEL_WINDOW_RADIUS);

  const emptyEl = track.querySelector('.wrap-carousel-empty');
  if (emptyEl) emptyEl.remove();

  const existingById = new Map();
  track.querySelectorAll('.wrap-carousel-card').forEach((card) => {
    existingById.set(card.dataset.itemId, card);
  });

  const keepIds = new Set();
  for (let i = start; i <= end; i++) {
    keepIds.add(String(list[i].id));
  }

  existingById.forEach((card, id) => {
    if (!keepIds.has(id)) {
      card.remove();
      existingById.delete(id);
    }
  });

  const epoch = wrapState.renderEpoch;
  for (let i = start; i <= end; i++) {
    const item = list[i];
    const idStr = String(item.id);
    const offset = i - activeIdx;
    let card = existingById.get(idStr);

    if (!card) {
      card = createCarouselCard(item, i, discipline, epoch);
      applySlotStyles(card, offset, discipline);
      track.appendChild(card);
    } else {
      card.dataset.index = String(i);
      applySlotStyles(card, offset, discipline);
    }
  }

  updateCarouselFooter(list[activeIdx]);
  syncVinylPlayerForItem(list[activeIdx]);
}

function stepCarousel(delta) {
  const list = getActiveCarouselList();
  if (list.length === 0) return;
  const nextIdx = Math.max(0, Math.min(list.length - 1, wrapState.carouselIndex + delta));
  if (nextIdx === wrapState.carouselIndex) return;
  wrapState.carouselIndex = nextIdx;
  renderCarouselScene(false);
}

function mountCarouselListeners() {
  unmountCarouselListeners();

  const stage = document.getElementById('wrap-carousel-stage');
  const track = document.getElementById('wrap-carousel-track');
  const wrapModal = document.getElementById('wrap-modal');
  const detailModal = document.getElementById('detail-modal');

  let resetBookTilt = () => {};

  // Inclinación 3D bajo demanda SOLO sobre el libro central mientras el cursor está encima
  if (track && wrapState.discipline === 'book') {
    let activeCenterCard = null;
    let pendingEvent = null;

    resetBookTilt = () => {
      if (wrapState.tiltRafId) {
        cancelAnimationFrame(wrapState.tiltRafId);
        wrapState.tiltRafId = 0;
      }
      if (activeCenterCard) {
        activeCenterCard.style.removeProperty('--tilt-x');
        activeCenterCard.style.removeProperty('--tilt-y');
        activeCenterCard = null;
      }
      pendingEvent = null;
    };

    const onBookTiltMove = (e) => {
      if (wrapState.view !== 'carousel' || wrapState.discipline !== 'book') return;
      if (stage?.classList.contains('is-dragging')) {
        if (activeCenterCard) resetBookTilt();
        return;
      }
      const centerCard = e.target.closest('.wrap-carousel-card.mode-book.is-center');
      if (!centerCard) {
        if (activeCenterCard) resetBookTilt();
        return;
      }
      if (activeCenterCard && activeCenterCard !== centerCard) {
        activeCenterCard.style.removeProperty('--tilt-x');
        activeCenterCard.style.removeProperty('--tilt-y');
      }
      activeCenterCard = centerCard;
      pendingEvent = { clientX: e.clientX, clientY: e.clientY };

      if (!wrapState.tiltRafId) {
        wrapState.tiltRafId = requestAnimationFrame(() => {
          wrapState.tiltRafId = 0;
          if (!activeCenterCard || !activeCenterCard.isConnected || !pendingEvent) return;
          const rect = activeCenterCard.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const nx = Math.max(-1, Math.min(1, ((pendingEvent.clientX - rect.left) / rect.width - 0.5) * 2));
          const ny = Math.max(-1, Math.min(1, ((pendingEvent.clientY - rect.top) / rect.height - 0.5) * 2));
          activeCenterCard.style.setProperty('--tilt-y', `${(nx * 7).toFixed(2)}deg`);
          activeCenterCard.style.setProperty('--tilt-x', `${(-ny * 6).toFixed(2)}deg`);
        });
      }
    };

    const onBookTiltLeave = () => resetBookTilt();

    track.addEventListener('pointermove', onBookTiltMove);
    track.addEventListener('pointerleave', onBookTiltLeave);
    wrapState.carouselCleanups.push(() => {
      resetBookTilt();
      track.removeEventListener('pointermove', onBookTiltMove);
      track.removeEventListener('pointerleave', onBookTiltLeave);
    });
  }

  if (stage) {
    const onWheel = (e) => {
      if (wrapState.view !== 'carousel' || detailModal?.open) return;
      const dominantDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(dominantDelta) < 6) return;
      e.preventDefault();

      const now = performance.now();
      if (now - wrapState.lastWheelAt < WHEEL_COOLDOWN_MS) return;
      wrapState.lastWheelAt = now;
      stepCarousel(dominantDelta > 0 ? 1 : -1);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    wrapState.carouselCleanups.push(() => stage.removeEventListener('wheel', onWheel));

    // Arrastre horizontal táctil / ratón (click & drag)
    const drag = {
      active: false,
      pointerId: null,
      startX: 0,
      lastStepX: 0,
      moved: false
    };

    const endDrag = () => {
      if (!drag.active) return;
      if (drag.moved) {
        clearSuppressClickTimer();
        wrapState.suppressCarouselClick = true;
        wrapState.suppressClickTimer = setTimeout(() => {
          wrapState.suppressCarouselClick = false;
          wrapState.suppressClickTimer = 0;
        }, 90);
      }
      if (drag.pointerId !== null) {
        try {
          if (stage.hasPointerCapture?.(drag.pointerId)) {
            stage.releasePointerCapture(drag.pointerId);
          }
        } catch (_) {}
      }
      stage.classList.remove('is-dragging');
      drag.active = false;
      drag.pointerId = null;
      drag.moved = false;
    };

    const onStagePointerDown = (e) => {
      if (wrapState.view !== 'carousel' || detailModal?.open) return;
      if (e.button !== 0) return;
      if (e.target.closest('.wrap-carousel-arrow') || e.target.closest('#btn-carousel-show-all') || e.target.closest('#wrap-vinyl-player')) return;

      drag.active = true;
      drag.pointerId = e.pointerId;
      drag.startX = e.clientX;
      drag.lastStepX = e.clientX;
      drag.moved = false;
    };

    const onStagePointerMove = (e) => {
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      const totalDx = e.clientX - drag.startX;

      if (!drag.moved && Math.abs(totalDx) > DRAG_THRESHOLD_PX) {
        drag.moved = true;
        stage.classList.add('is-dragging');
        resetBookTilt();
        try {
          stage.setPointerCapture?.(e.pointerId);
        } catch (_) {}
      }

      if (!drag.moved) return;

      const stepDx = e.clientX - drag.lastStepX;
      if (Math.abs(stepDx) >= DRAG_STEP_PX) {
        const steps = Math.trunc(stepDx / DRAG_STEP_PX);
        stepCarousel(-steps);
        drag.lastStepX += steps * DRAG_STEP_PX;
      }
    };

    const onStagePointerUp = (e) => {
      if (e.pointerId === drag.pointerId) endDrag();
    };

    stage.addEventListener('pointerdown', onStagePointerDown);
    stage.addEventListener('pointermove', onStagePointerMove);
    stage.addEventListener('pointerup', onStagePointerUp);
    stage.addEventListener('pointercancel', onStagePointerUp);

    wrapState.carouselCleanups.push(() => {
      endDrag();
      stage.removeEventListener('pointerdown', onStagePointerDown);
      stage.removeEventListener('pointermove', onStagePointerMove);
      stage.removeEventListener('pointerup', onStagePointerUp);
      stage.removeEventListener('pointercancel', onStagePointerUp);
    });
  }

  if (wrapModal) {
    const onKeyDown = (e) => {
      if (wrapState.view !== 'carousel' || detailModal?.open) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepCarousel(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepCarousel(1);
      }
    };
    wrapModal.addEventListener('keydown', onKeyDown);
    wrapState.carouselCleanups.push(() => wrapModal.removeEventListener('keydown', onKeyDown));
  }
}

function setWrapView(view, options = {}) {
  const wrapModal = document.getElementById('wrap-modal');
  const modalBox = document.getElementById('wrap-modal-box');
  const salonView = document.getElementById('wrap-salon-view');
  const carouselView = document.getElementById('wrap-carousel-view');
  const summaryView = document.getElementById('wrap-summary-view');

  wrapState.view = view;
  if (wrapModal) wrapModal.dataset.wrapView = view;

  if (modalBox) {
    modalBox.classList.toggle('is-immersive', view === 'salon');
    modalBox.classList.toggle('is-carousel', view === 'carousel');
  }

  salonView?.classList.toggle('hidden', view !== 'salon');
  carouselView?.classList.toggle('hidden', view !== 'carousel');
  summaryView?.classList.toggle('hidden', view !== 'summary');

  if (view !== 'carousel') {
    unmountCarouselListeners();
    syncVinylPlayerForItem(null);
  }

  if (view === 'salon') {
    renderSalonScene(Boolean(options.animateCounter));
  } else if (view === 'carousel') {
    if (options.discipline) wrapState.discipline = options.discipline;
    if (options.filterMode) wrapState.filterMode = options.filterMode;
    wrapState.carouselIndex = options.startIndex ?? wrapState.carouselIndex ?? 0;
    renderCarouselScene(true);
    mountCarouselListeners();
    refreshLucide();
  } else if (view === 'summary') {
    cancelCounterAnimation();
    refreshLucide();
  }
}

function openItemDetailFromWrap(itemId) {
  if (!itemId) return;
  stopPreviewAudio();
  const detailModal = document.getElementById('detail-modal');
  const wrapModal = document.getElementById('wrap-modal');

  if (detailModal && wrapModal) {
    const onDetailClose = () => {
      if (!wrapModal.open) return;
      const { sortedYears, activeYear, yearItems } = computeYearData(wrapState.activeYear);
      populateYearSelectors(sortedYears, activeYear);
      renderSummaryContent(activeYear, yearItems);

      if (wrapState.view === 'salon') {
        renderSalonScene(false);
      } else if (wrapState.view === 'carousel') {
        renderCarouselScene(true);
      }
      refreshLucide();
    };

    detailModal.addEventListener('close', onDetailClose, { once: true });
    wrapState.modalCleanups.push(() => detailModal.removeEventListener('close', onDetailClose));
  }

  openDetailModal(itemId);
}

function cleanupWrapModal() {
  wrapState.renderEpoch += 1;
  cancelCounterAnimation();
  syncVinylPlayerForItem(null);
  unmountCarouselListeners();

  while (wrapState.modalCleanups.length > 0) {
    const fn = wrapState.modalCleanups.pop();
    try { fn(); } catch (_) {}
  }

  document.getElementById('wrap-salon-dynamic-layer')?.replaceChildren();
  document.getElementById('wrap-carousel-track')?.replaceChildren();

  wrapState.view = 'salon';
  wrapState.carouselIndex = 0;
}

/**
 * Calcula y abre el anuario retrospectivo para el año seleccionado o todo el archivo.
 * Filtra estrictamente obras completadas (status === 'completed' y no wishlist).
 * @param {number|string|null} targetYear - Año específico, 'all' o null (año más reciente).
 */
export function openWrapModal(targetYear = null) {
  const wrapModal = document.getElementById('wrap-modal');
  if (!wrapModal) return;

  const isAlreadyOpen = wrapModal.open;
  wrapState.renderEpoch += 1;

  const { sortedYears, activeYear, yearItems } = computeYearData(targetYear);
  populateYearSelectors(sortedYears, activeYear);
  renderSummaryContent(activeYear, yearItems);

  if (!isAlreadyOpen) {
    wrapState.discipline = 'movie';
    wrapState.filterMode = 'featured';
    wrapState.carouselIndex = 0;
    const themeObserver = new MutationObserver(() => {
      if (wrapModal.open && wrapState.view === 'salon') {
        syncSalonBackgroundTheme();
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });
    wrapState.modalCleanups.push(() => themeObserver.disconnect());
    setWrapView('salon', { animateCounter: true });
    wrapModal.showModal();
  } else {
    setWrapView(wrapState.view, { animateCounter: wrapState.view === 'salon' });
  }

  refreshLucide();
}

/**
 * Invitación editorial en cambio de ciclo de año (31 dic - 15 ene).
 * Solo aparece una vez si el usuario tiene al menos 1 obra completada ese año.
 */
export function checkYearlyWrapPrompt() {
  const now = new Date();
  const month = now.getMonth();
  const day = now.getDate();

  const isNewYearSeason = (month === 11 && day >= 31) || (month === 0 && day <= 15);
  if (!isNewYearSeason) return;

  const targetYear = month === 11 ? now.getFullYear() : now.getFullYear() - 1;
  const storageKey = `atenea_wrap_notified_${targetYear}`;
  if (localStorage.getItem(storageKey)) return;

  setTimeout(() => {
    if (localStorage.getItem(storageKey)) return;
    if (document.querySelector('dialog[open]')) return;

    const yearItems = library.filter((item) => {
      if (item.isWishlist === true || item.status !== 'completed') return false;
      const d = getItemDateKey(item);
      return Boolean(d && d.startsWith(String(targetYear)));
    });

    if (yearItems.length === 0) return;

    const featuredCount = yearItems.filter(
      (item) => Number(item.userRating || 0) >= FEATURED_MIN_RATING
    ).length;

    document.getElementById('wrap-invite-modal')?.remove();

    const inviteModal = document.createElement('dialog');
    inviteModal.id = 'wrap-invite-modal';
    inviteModal.className = 'wrap-invite-dialog';
    inviteModal.innerHTML = `
      <div class="wrap-invite-card">
        <button type="button" id="btn-close-wrap-invite" class="wrap-invite-close" aria-label="Cerrar">
          <i data-lucide="x"></i>
        </button>
        <div class="wrap-invite-icon">
          <i data-lucide="sparkles"></i>
        </div>
        <span class="wrap-invite-kicker">Anuario Cultural · ${escapeHtml(String(targetYear))}</span>
        <h3>Tu Año Cultural ${escapeHtml(String(targetYear))} está listo</h3>
        <p>Has culminado <strong>${yearItems.length}</strong> obra(s) este ciclo${featuredCount > 0 ? ` (${featuredCount} destacadas)` : ''}. Entra al Salón para recorrer tu archivo.</p>
        <div class="wrap-invite-actions">
          <button type="button" id="btn-wrap-invite-later" class="wrap-invite-btn">Ahora no</button>
          <button type="button" id="btn-wrap-invite-enter" class="wrap-invite-btn primary">Entrar al Salón →</button>
        </div>
      </div>
    `;

    document.body.appendChild(inviteModal);

    const dismissInvite = () => {
      localStorage.setItem(storageKey, 'true');
      if (inviteModal.open) inviteModal.close();
    };

    inviteModal.addEventListener('close', () => {
      localStorage.setItem(storageKey, 'true');
      inviteModal.remove();
    }, { once: true });

    inviteModal.querySelector('#btn-close-wrap-invite')?.addEventListener('click', dismissInvite);
    inviteModal.querySelector('#btn-wrap-invite-later')?.addEventListener('click', dismissInvite);
    inviteModal.querySelector('#btn-wrap-invite-enter')?.addEventListener('click', () => {
      dismissInvite();
      openWrapModal(targetYear);
    });

    inviteModal.showModal();
    refreshLucide();
  }, 2200);
}

/**
 * Inicializa los controladores de eventos para el modal del anuario.
 */
export function initWrapModalEvents() {
  const wrapModal = document.getElementById('wrap-modal');
  const wrapYearSelect = document.getElementById('wrap-year-select');
  const salonYearSelect = document.getElementById('wrap-salon-year-select');
  const wrapStar5Grid = document.getElementById('wrap-star5-grid');
  const salonLayer = document.getElementById('wrap-salon-dynamic-layer');
  const carouselTrack = document.getElementById('wrap-carousel-track');

  if (wrapModal && !wrapModal.dataset.wrapInit) {
    wrapModal.dataset.wrapInit = 'true';
    wrapModal.addEventListener('close', cleanupWrapModal);
  }

  if (wrapStar5Grid && !wrapStar5Grid.dataset.delegated) {
    wrapStar5Grid.dataset.delegated = 'true';
    wrapStar5Grid.addEventListener('click', (e) => {
      const card = e.target.closest('.wrap-5star-card');
      if (card && card.dataset.id) {
        openItemDetailFromWrap(card.dataset.id);
      }
    });
  }

  if (salonLayer && !salonLayer.dataset.delegated) {
    salonLayer.dataset.delegated = 'true';
    salonLayer.addEventListener('click', (e) => {
      const target = e.target.closest('[data-zone]');
      if (!target) return;
      const zone = target.dataset.zone;
      if (!DISCIPLINE_META[zone]) return;
      const startIndex = parseInt(target.dataset.index || '0', 10);
      setWrapView('carousel', {
        discipline: zone,
        filterMode: 'featured',
        startIndex: Number.isNaN(startIndex) ? 0 : startIndex
      });
    });
  }

  if (carouselTrack && !carouselTrack.dataset.delegated) {
    carouselTrack.dataset.delegated = 'true';
    carouselTrack.addEventListener('click', (e) => {
      if (wrapState.suppressCarouselClick) {
        clearSuppressClickTimer();
        return;
      }

      const showAllBtn = e.target.closest('#btn-carousel-show-all');
      if (showAllBtn) {
        wrapState.filterMode = 'all';
        wrapState.carouselIndex = 0;
        renderCarouselScene(true);
        return;
      }

      const card = e.target.closest('.wrap-carousel-card');
      if (!card) return;
      const clickedIndex = parseInt(card.dataset.index || '0', 10);
      if (Number.isNaN(clickedIndex)) return;

      if (clickedIndex === wrapState.carouselIndex) {
        openItemDetailFromWrap(card.dataset.itemId);
      } else {
        wrapState.carouselIndex = clickedIndex;
        renderCarouselScene(false);
      }
    });
  }

  document.getElementById('btn-open-wrap')?.addEventListener('click', () => openWrapModal());
  document.getElementById('btn-close-wrap')?.addEventListener('click', () => wrapModal?.close());

  document.getElementById('btn-wrap-skip')?.addEventListener('click', () => setWrapView('summary'));
  document.getElementById('btn-carousel-skip')?.addEventListener('click', () => setWrapView('summary'));
  document.getElementById('btn-wrap-back-salon')?.addEventListener('click', () => {
    setWrapView('salon', { animateCounter: false });
  });
  document.getElementById('btn-carousel-back-salon')?.addEventListener('click', () => {
    setWrapView('salon', { animateCounter: false });
  });

  document.getElementById('wrap-carousel-prev')?.addEventListener('click', () => stepCarousel(-1));
  document.getElementById('wrap-carousel-next')?.addEventListener('click', () => stepCarousel(1));

  document.getElementById('btn-carousel-open-detail')?.addEventListener('click', () => {
    const activeItem = getActiveCarouselList()[wrapState.carouselIndex];
    if (activeItem) openItemDetailFromWrap(activeItem.id);
  });

  document.getElementById('btn-filter-featured')?.addEventListener('click', () => {
    if (wrapState.filterMode === 'featured') return;
    wrapState.filterMode = 'featured';
    wrapState.carouselIndex = 0;
    renderCarouselScene(true);
  });

  document.getElementById('btn-filter-all')?.addEventListener('click', () => {
    if (wrapState.filterMode === 'all') return;
    wrapState.filterMode = 'all';
    wrapState.carouselIndex = 0;
    renderCarouselScene(true);
  });

  const handleYearChange = (e) => {
    const val = e.target.value;
    openWrapModal(val === 'all' ? 'all' : parseInt(val, 10));
  };

  wrapYearSelect?.addEventListener('change', handleYearChange);
  salonYearSelect?.addEventListener('change', handleYearChange);
}
// ============================================================================
// SRC/VIEWS/COLLECTION.JS - Vista Colección, Carga por Lotes, Dropzone y Sidebar
// ============================================================================

import {
  state,
  library,
  saveLibrary,
  getStatusIconName,
  refreshLucide,
  showToast,
  customCollections,
  addItemToCollection,
  removeItemFromCollection,
  deleteCustomCollection,
  flushDeferredRender
} from '../state.js';

import {
  escapeHtml,
  openDetailModal,
  openCoverModal,
  openDeleteModal,
  setTagFilter
} from '../modals.js';

import { resolveCoverUrl, filterAndSortItems } from './search.js';

const CHUNK_SIZE = 40;
let draggedItemId = null;
let currentRenderedCount = 0;
let currentFilteredItems = [];
let collectionObserver = null;
let collectionEventsInitialized = false;
let lastCollectionFilterKey = '';

/**
 * Desconecta y libera el IntersectionObserver activo de la colección.
 */
export function cleanupCollectionObserver() {
  if (collectionObserver) {
    collectionObserver.disconnect();
    collectionObserver = null;
  }
}

function buildCardElement(item, viewMode) {
  const resolvedCover = resolveCoverUrl(item);
  const hasCover = Boolean(resolvedCover);
  const typeIcon = item.type === 'book' ? 'book' : (item.type === 'movie' ? 'film' : 'disc');
  const safeTitle = escapeHtml(item.title || 'Sin título');
  const statusIcon = getStatusIconName(item.type, item.status);
  const safeCountry = escapeHtml(item.country || 'N/A');
  const creatorRaw = item.details?.author || item.details?.director || item.details?.artist || item.creator || 'Creador';
  const creator = escapeHtml(creatorRaw);

  const removeColBtnHtml = state.activeCollectionFilter ? `
    <button type="button" class="btn-remove-from-collection" data-id="${escapeHtml(item.id)}" title="Quitar de «${escapeHtml(state.activeCollectionFilter)}»">
      <i data-lucide="folder-minus"></i>
    </button>
  ` : '';

  // A) MURO DE PORTADAS LETTERBOXD
  if (viewMode === 'poster-medium' || viewMode === 'poster-massive') {
    const card = document.createElement('div');
    card.className = `media-poster-card type-${item.type} mode-${viewMode}`;
    card.dataset.id = item.id;
    card.setAttribute('draggable', 'true');

    const yearStr = item.releaseYear ? ` (${item.releaseYear})` : '';
    const ratingStr = item.userRating ? ` • ★ ${Number(item.userRating).toFixed(item.userRating % 1 === 0 ? 0 : (item.userRating % 0.5 === 0 ? 1 : 2))}` : '';
    card.title = `${item.title || 'Sin título'}${yearStr} — ${creatorRaw}${ratingStr}`;

    const wishlistBadge = item.isWishlist ? `<div class="poster-wishlist-badge"><i data-lucide="sparkles"></i></div>` : '';

    const coverHtml = hasCover
      ? `<img src="${escapeHtml(resolvedCover)}" alt="${safeTitle}" class="poster-cover-img" draggable="false" loading="lazy" decoding="async" />
         <div class="poster-placeholder-fallback hidden">
           <i data-lucide="${typeIcon}"></i>
           <span>${safeTitle}</span>
         </div>`
      : `<div class="poster-placeholder-fallback">
           <i data-lucide="${typeIcon}"></i>
           <span>${safeTitle}</span>
         </div>`;

    card.innerHTML = `
      ${wishlistBadge}
      ${removeColBtnHtml}
      <div class="poster-cover-wrap">
        ${coverHtml}
      </div>
    `;
    return card;
  }

  // B) CUADRÍCULA NORMAL CON FICHA COMPLETA
  if (viewMode === 'grid') {
    const card = document.createElement('div');
    card.className = `media-card type-${item.type}`;
    card.dataset.id = item.id;
    card.setAttribute('draggable', 'true');

    const coverHtml = hasCover
      ? `<img src="${escapeHtml(resolvedCover)}" alt="${safeTitle}" class="card-cover" draggable="false" loading="lazy" decoding="async" />
         <div class="card-placeholder-fallback hidden">
           <i data-lucide="${typeIcon}"></i>
           <span>${safeTitle}</span>
         </div>`
      : `<div class="card-placeholder-fallback">
           <i data-lucide="${typeIcon}"></i>
           <span>${safeTitle}</span>
         </div>`;

    let specificInfo = '';
    if (item.type === 'book') {
      specificInfo = `<div class="card-creator">${creator}</div>`;
    } else if (item.type === 'movie') {
      const year = escapeHtml(String(item.releaseYear || ''));
      specificInfo = `<div class="card-creator">Dir. ${creator} (${year})</div>`;
    } else if (item.type === 'music') {
      const year = escapeHtml(String(item.releaseYear || ''));
      specificInfo = `<div class="card-creator">${creator} (${year})</div>`;
    }

    const tagsHtml = (item.tags || []).slice(0, 3).map(tag => `<span class="tag-badge" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</span>`).join('');
    const wishlistBadge = item.isWishlist ? `<div class="wishlist-ribbon"><i data-lucide="sparkles"></i> Deseo</div>` : '';

    card.innerHTML = `
      ${wishlistBadge}
      <div class="cover-wrapper">
        ${coverHtml}
      </div>
      <div class="card-body">
        <h4 class="card-title">${safeTitle}</h4>
        ${specificInfo}
        <div class="card-creator"><span class="tag-badge" data-tag="${safeCountry}">📍 ${safeCountry}</span></div>
        <div class="card-tags">${tagsHtml}</div>
        <div class="card-actions">
          <button type="button" class="btn-edit-cover" data-id="${escapeHtml(item.id)}">🖼️ Portada</button>
          ${removeColBtnHtml}
          <button type="button" class="btn-status-toggle status-${escapeHtml(item.status || 'todo')}" data-id="${escapeHtml(item.id)}" title="Alternar Estado">
            <i data-lucide="${statusIcon}"></i>
          </button>
          <button type="button" class="btn-delete-item" data-id="${escapeHtml(item.id)}" title="Eliminar"><i data-lucide="trash-2"></i></button>
        </div>
      </div>
    `;
    return card;
  }

  // C) VISTA LISTA COMPACTA
  const row = document.createElement('div');
  row.className = 'media-list-row';
  row.dataset.id = item.id;
  row.setAttribute('draggable', 'true');

  const thumbHtml = hasCover
    ? `<img src="${escapeHtml(resolvedCover)}" class="list-thumb" draggable="false" loading="lazy" decoding="async" />
       <div class="list-thumb-placeholder hidden"><i data-lucide="${typeIcon}"></i></div>`
    : `<div class="list-thumb-placeholder"><i data-lucide="${typeIcon}"></i></div>`;

  const stars = item.userRating
    ? `★ ${Number(item.userRating).toFixed(item.userRating % 1 === 0 ? 0 : (item.userRating % 0.5 === 0 ? 1 : 2))}`
    : '-';

  const wishlistTag = item.isWishlist ? '<i data-lucide="sparkles" style="color:var(--wishlist-gold)"></i>' : '';
  const tagsHtml = (item.tags || []).slice(0, 2).map(t => `<span class="tag-badge" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</span>`).join('');

  row.innerHTML = `
    ${thumbHtml}
    <div class="list-title">${wishlistTag} ${safeTitle}</div>
    <div class="list-creator">${creator}</div>
    <div class="list-year">${escapeHtml(String(item.releaseYear || '-'))}</div>
    <div class="list-country"><span class="tag-badge" data-tag="${safeCountry}">${safeCountry}</span></div>
    <div class="list-stars" style="font-weight:700; letter-spacing:0.5px; color:var(--star-gold);">${escapeHtml(stars)}</div>
    <div class="list-tags">${tagsHtml}</div>
    <div class="card-actions" style="border:none; margin:0; padding:0;">
      ${removeColBtnHtml}
      <button type="button" class="btn-status-toggle status-${escapeHtml(item.status || 'todo')}" data-id="${escapeHtml(item.id)}" title="Alternar Estado">
        <i data-lucide="${statusIcon}"></i>
      </button>
      <button type="button" class="btn-delete-item" data-id="${escapeHtml(item.id)}" title="Eliminar"><i data-lucide="trash-2"></i></button>
    </div>
  `;
  return row;
}

/**
 * Inyecta el siguiente bloque de 40 obras desde RAM al DOM de forma instantánea.
 */
function appendNextCollectionChunk() {
  const mediaContainer = document.getElementById('media-container');
  if (!mediaContainer || currentRenderedCount >= currentFilteredItems.length) {
    cleanupCollectionObserver();
    return;
  }

  const nextBatch = currentFilteredItems.slice(currentRenderedCount, currentRenderedCount + CHUNK_SIZE);
  if (nextBatch.length === 0) {
    cleanupCollectionObserver();
    return;
  }

  const fragment = document.createDocumentFragment();
  nextBatch.forEach(item => {
    fragment.appendChild(buildCardElement(item, state.currentViewMode));
  });

  const existingSentinel = document.getElementById('collection-scroll-sentinel');
  if (existingSentinel) existingSentinel.remove();

  mediaContainer.appendChild(fragment);
  currentRenderedCount += nextBatch.length;

  if (currentRenderedCount < currentFilteredItems.length) {
    const sentinel = document.createElement('div');
    sentinel.id = 'collection-scroll-sentinel';
    sentinel.style.cssText = 'height: 1px; width: 100%; grid-column: 1 / -1; pointer-events: none; opacity: 0;';
    mediaContainer.appendChild(sentinel);

    cleanupCollectionObserver();
    collectionObserver = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        appendNextCollectionChunk();
      }
    }, {
      rootMargin: '600px'
    });
    collectionObserver.observe(sentinel);
  } else {
    cleanupCollectionObserver();
  }

  refreshLucide();
}

/**
 * Sincroniza y actualiza la zona de arrastre flotante en la esquina inferior derecha.
 */
function updateFloatingDropzoneUI() {
  let dropzone = document.getElementById('floating-remove-dropzone');

  if (!state.activeCollectionFilter) {
    if (dropzone) dropzone.remove();
    return;
  }

  if (!dropzone) {
    dropzone = document.createElement('div');
    dropzone.id = 'floating-remove-dropzone';
    dropzone.className = 'floating-remove-dropzone';
    document.querySelector('.main-content')?.appendChild(dropzone);

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      dropzone.classList.add('drag-over');
    });

    dropzone.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget || !dropzone.contains(e.relatedTarget)) {
        dropzone.classList.remove('drag-over');
      }
    });

    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over', 'drag-active');
      const itemId = draggedItemId || e.dataTransfer.getData('text/plain');
      const activeCol = state.activeCollectionFilter;

      if (itemId && activeCol) {
        const removed = removeItemFromCollection(itemId, activeCol);
        if (removed) {
          showToast(`Obra retirada de «${activeCol}».`, 'info');
          renderSidebarCollections();
          renderCollection({ preserveScroll: true });
        }
      }
      draggedItemId = null;
    });
  }

  dropzone.innerHTML = `
    <div class="dropzone-inner">
      <i data-lucide="folder-x"></i>
      <div class="dropzone-text">
        <span>Arrastra aquí</span>
        <small>para quitar de «${escapeHtml(state.activeCollectionFilter)}»</small>
      </div>
    </div>
  `;
  refreshLucide();
}

/**
 * Renderiza la vista principal de colección (cuadrícula, muros o lista).
 */
export function renderCollection(options = {}) {
  const mediaContainer = document.getElementById('media-container');
  const statsSummary = document.getElementById('stats-summary');
  const activeTagChip = document.getElementById('active-tag-chip');
  const activeTagName = document.getElementById('active-tag-name');
  const activeCollectionChip = document.getElementById('active-collection-chip');
  const activeCollectionName = document.getElementById('active-collection-name');
  if (!mediaContainer) return;

  const mainEl = document.querySelector('.main-content');
  const filterKey = [
    state.currentMediaFilter,
    state.currentStatusFilter,
    state.isWishlistFilterActive,
    state.activeCollectionFilter,
    state.activeTagFilter,
    state.searchQuery,
    state.sortBy,
    state.currentViewMode
  ].join('|');
  const isSameFilter = filterKey === lastCollectionFilterKey;
  lastCollectionFilterKey = filterKey;

  const preserveScroll = options?.preserveScroll !== undefined
    ? Boolean(options.preserveScroll)
    : Boolean(isSameFilter && mainEl && mainEl.scrollTop > 0);

  const mainContent = preserveScroll ? mainEl : null;
  const prevScrollTop = mainContent ? mainContent.scrollTop : 0;
  const targetMinCount = preserveScroll ? Math.max(CHUNK_SIZE, currentRenderedCount) : CHUNK_SIZE;

  let anchorCandidates = [];
  if (preserveScroll && mainContent) {
    const mainRect = mainContent.getBoundingClientRect();
    const cards = mediaContainer.children;
    for (let i = 0; i < cards.length; i++) {
      const el = cards[i];
      if (!el.dataset?.id) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height > 0 && rect.bottom > mainRect.top + 4 && rect.top < mainRect.bottom) {
        anchorCandidates.push({ id: el.dataset.id, topOffset: rect.top - mainRect.top });
        if (anchorCandidates.length >= 4) break;
      }
    }
  }

  currentFilteredItems = filterAndSortItems();
  currentRenderedCount = 0;
  cleanupCollectionObserver();

  if (statsSummary) {
    statsSummary.textContent = `${currentFilteredItems.length} elemento(s) en Colección de ${library.length} total`;
  }

  if (state.activeTagFilter && activeTagChip && activeTagName) {
    activeTagChip.classList.remove('hidden');
    activeTagName.textContent = `Etiqueta: ${state.activeTagFilter}`;
  } else if (activeTagChip) {
    activeTagChip.classList.add('hidden');
  }

  if (state.activeCollectionFilter && activeCollectionChip && activeCollectionName) {
    activeCollectionChip.classList.remove('hidden');
    activeCollectionName.textContent = `Colección: ${state.activeCollectionFilter}`;
  } else if (activeCollectionChip) {
    activeCollectionChip.classList.add('hidden');
  }

  mediaContainer.className = `media-container view-${state.currentViewMode}`;

  if (currentFilteredItems.length === 0) {
    mediaContainer.style.minHeight = '';
    mediaContainer.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 50px;">
        No hay elementos que coincidan con los filtros seleccionados.
      </div>`;
    updateFloatingDropzoneUI();
    refreshLucide();
    return;
  }

  const prevContainerHeight = preserveScroll ? mediaContainer.offsetHeight : 0;
  if (prevContainerHeight > 0) {
    mediaContainer.style.minHeight = `${prevContainerHeight}px`;
  }

  mediaContainer.innerHTML = '';
  do {
    appendNextCollectionChunk();
  } while (
    preserveScroll &&
    currentRenderedCount < targetMinCount &&
    currentRenderedCount < currentFilteredItems.length
  );

  if (mainContent) {
    let anchored = false;
    if (anchorCandidates.length > 0) {
      const mainRect = mainContent.getBoundingClientRect();
      const children = Array.from(mediaContainer.children);
      for (const cand of anchorCandidates) {
        const matchEl = children.find((el) => el.dataset?.id === cand.id);
        if (matchEl) {
          const newTopOffset = matchEl.getBoundingClientRect().top - mainRect.top;
          mainContent.scrollTop += (newTopOffset - cand.topOffset);
          anchored = true;
          break;
        }
      }
    }
    if (!anchored) {
      mainContent.scrollTop = prevScrollTop;
    }
  }

  mediaContainer.style.minHeight = '';
  updateFloatingDropzoneUI();
}

/**
 * Renderiza la lista de colecciones personalizadas en la barra lateral izquierda.
 */
export function renderSidebarCollections() {
  const collectionsList = document.getElementById('custom-collections-list');
  if (!collectionsList) return;

  if (customCollections.length === 0) {
    collectionsList.innerHTML = '';
    return;
  }

  const countsMap = new Map();
  customCollections.forEach(c => countsMap.set(c, 0));

  for (let i = 0; i < library.length; i++) {
    const itemCols = library[i].collections;
    if (Array.isArray(itemCols)) {
      for (let j = 0; j < itemCols.length; j++) {
        const col = itemCols[j];
        if (countsMap.has(col)) {
          countsMap.set(col, countsMap.get(col) + 1);
        }
      }
    }
  }

  const fragment = document.createDocumentFragment();

  customCollections.forEach(colName => {
    const count = countsMap.get(colName) || 0;
    const isActive = state.activeCollectionFilter === colName;

    const row = document.createElement('div');
    row.className = `custom-collection-row ${isActive ? 'active' : ''}`;
    row.dataset.collection = colName;
    row.title = `Colección: ${colName} (Arrastra obras aquí)`;

    row.innerHTML = `
      <div class="collection-row-left">
        <i data-lucide="folder"></i>
        <span class="collection-row-name">${escapeHtml(colName)}</span>
      </div>
      <div class="collection-row-right">
        <span class="collection-count-pill">${count}</span>
        <button type="button" class="btn-delete-collection" data-collection="${escapeHtml(colName)}" title="Eliminar colección">✕</button>
      </div>
    `;

    fragment.appendChild(row);
  });

  collectionsList.replaceChildren(fragment);
  refreshLucide();
}

function initCollectionEventDelegation() {
  const mediaContainer = document.getElementById('media-container');
  if (!mediaContainer || mediaContainer.dataset.delegated === 'true') return;
  mediaContainer.dataset.delegated = 'true';

  mediaContainer.addEventListener('error', (e) => {
    // Comprobamos si es una imagen (ya sea de portada, de lista o de calendario)
    if (e.target.tagName === 'IMG') {
      e.target.style.display = 'none';
      const fallback = e.target.nextElementSibling;
      if (fallback && fallback.classList.contains('hidden')) {
        fallback.classList.remove('hidden');
        fallback.style.display = 'flex';
      }
    }
  }, true);

  mediaContainer.addEventListener('click', (e) => {
    const removeColBtn = e.target.closest('.btn-remove-from-collection');
    if (removeColBtn) {
      e.stopPropagation();
      const id = removeColBtn.dataset.id;
      const activeCol = state.activeCollectionFilter;
      if (id && activeCol) {
        const removed = removeItemFromCollection(id, activeCol);
        if (removed) {
          showToast(`Obra retirada de «${activeCol}».`, 'info');
          renderSidebarCollections();
          renderCollection({ preserveScroll: true });
        }
      }
      return;
    }

    const statusBtn = e.target.closest('.btn-status-toggle');
    if (statusBtn) {
      e.stopPropagation();
      const id = statusBtn.dataset.id;
      const targetItem = library.find(i => String(i.id) === String(id));
      if (!targetItem) return;

      const cycle = { 'todo': 'in_progress', 'in_progress': 'completed', 'completed': 'todo' };
      const nextStatus = cycle[targetItem.status] || 'todo';
      targetItem.status = nextStatus;

      if (state.currentStatusFilter === 'all') {
        saveLibrary();
        const nextIcon = getStatusIconName(targetItem.type, nextStatus);
        statusBtn.className = `btn-status-toggle status-${nextStatus}`;
        statusBtn.innerHTML = `<i data-lucide="${escapeHtml(nextIcon)}"></i>`;
        refreshLucide();
      } else {
        saveLibrary(() => renderCollection({ preserveScroll: true }));
      }
      return;
    }

    const coverBtn = e.target.closest('.btn-edit-cover');
    if (coverBtn) {
      e.stopPropagation();
      openCoverModal(coverBtn.dataset.id);
      return;
    }

    const deleteBtn = e.target.closest('.btn-delete-item');
    if (deleteBtn) {
      e.stopPropagation();
      openDeleteModal(deleteBtn.dataset.id);
      return;
    }

    const tagBadge = e.target.closest('.tag-badge');
    if (tagBadge && tagBadge.dataset.tag) {
      e.stopPropagation();
      setTagFilter(tagBadge.dataset.tag);
      return;
    }

    const cardEl = e.target.closest('.media-card, .media-list-row, .media-poster-card');
    if (cardEl && cardEl.dataset.id) {
      openDetailModal(cardEl.dataset.id);
    }
  });

  mediaContainer.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.media-card, .media-list-row, .media-poster-card');
    if (card && card.dataset.id) {
      state.isDragging = true;
      draggedItemId = card.dataset.id;
      e.dataTransfer.setData('text/plain', card.dataset.id);
      e.dataTransfer.effectAllowed = 'copyMove';
      card.classList.add('is-dragging');

      const dropzone = document.getElementById('floating-remove-dropzone');
      if (dropzone) dropzone.classList.add('drag-active');
    }
  });

  mediaContainer.addEventListener('dragend', (e) => {
    state.isDragging = false;
    draggedItemId = null;
    const card = e.target.closest('.media-card, .media-list-row, .media-poster-card');
    if (card) {
      card.classList.remove('is-dragging');
    }

    const dropzone = document.getElementById('floating-remove-dropzone');
    if (dropzone) {
      dropzone.classList.remove('drag-active', 'drag-over');
    }

    flushDeferredRender();
  });
}

function initSidebarCollectionsDelegation(onRenderActiveView) {
  const collectionsList = document.getElementById('custom-collections-list');
  if (!collectionsList || collectionsList.dataset.delegated === 'true') return;
  collectionsList.dataset.delegated = 'true';

  collectionsList.addEventListener('dragover', (e) => {
    const row = e.target.closest('.custom-collection-row');
    if (row) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      row.classList.add('drag-over');
    }
  });

  collectionsList.addEventListener('dragleave', (e) => {
    const row = e.target.closest('.custom-collection-row');
    if (row && (!e.relatedTarget || !row.contains(e.relatedTarget))) {
      row.classList.remove('drag-over');
    }
  });

  collectionsList.addEventListener('drop', (e) => {
    const row = e.target.closest('.custom-collection-row');
    if (row) {
      e.preventDefault();
      row.classList.remove('drag-over');
      const colName = row.dataset.collection;
      const itemId = draggedItemId || e.dataTransfer.getData('text/plain');

      if (itemId && colName) {
        const added = addItemToCollection(itemId, colName);
        if (added) {
          showToast(`Obra agregada a "${colName}"`);
          renderSidebarCollections();
          if (state.activeCollectionFilter === colName) {
            renderCollection({ preserveScroll: true });
          }
        } else {
          showToast(`Esta obra ya pertenece a "${colName}".`, 'info');
        }
      }
      draggedItemId = null;
    }
  });

  collectionsList.addEventListener('click', (e) => {
    const deleteBtn = e.target.closest('.btn-delete-collection');
    if (deleteBtn) {
      e.stopPropagation();
      const colName = deleteBtn.dataset.collection;
      deleteCustomCollection(colName);
      if (typeof onRenderActiveView === 'function') onRenderActiveView();
      showToast(`Colección "${colName}" eliminada.`);
      return;
    }

    const row = e.target.closest('.custom-collection-row');
    if (row) {
      const colName = row.dataset.collection;
      if (state.activeCollectionFilter === colName) {
        state.activeCollectionFilter = null;
      } else {
        state.activeCollectionFilter = colName;
        state.isWishlistFilterActive = false;
        document.getElementById('filter-wishlist')?.classList.remove('active');
      }

      state.currentActiveView = 'library';
      document.querySelectorAll('.tab-btn[data-view]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === 'library');
      });

      if (typeof onRenderActiveView === 'function') onRenderActiveView();
    }
  });
}

/**
 * Inicializa la delegación de colección, sidebar y red de seguridad de drag & drop.
 * @param {Function} onRenderActiveView - Callback del orquestador para refrescar la vista activa.
 */
export function initCollectionEvents(onRenderActiveView) {
  if (collectionEventsInitialized) return;
  collectionEventsInitialized = true;

  initCollectionEventDelegation();
  initSidebarCollectionsDelegation(onRenderActiveView);

  const resetDraggingState = () => {
    if (state.isDragging) {
      state.isDragging = false;
      draggedItemId = null;
      document.querySelectorAll('.is-dragging').forEach(el => el.classList.remove('is-dragging'));
      const dropzone = document.getElementById('floating-remove-dropzone');
      if (dropzone) {
        dropzone.classList.remove('drag-active', 'drag-over');
      }
      flushDeferredRender();
    }
  };

  window.addEventListener('dragend', resetDraggingState);
  window.addEventListener('mouseup', resetDraggingState);
  window.addEventListener('drop', resetDraggingState);

  document.getElementById('btn-clear-collection-filter')?.addEventListener('click', () => {
    state.activeCollectionFilter = null;
    renderSidebarCollections();
    renderCollection();
  });

  document.getElementById('btn-clear-tag-filter')?.addEventListener('click', () => {
    state.activeTagFilter = null;
    renderCollection();
  });
}
// ============================================================================
// SRC/VIEWS.JS - Orquestador de Perspectivas y Barril Público de Vistas
// ============================================================================

import {
  state,
  refreshLucide,
  queueDeferredRender
} from './state.js';

import { initOrUpdateAtlas, destroyAtlas } from './atlas.js';
import { initOrUpdateGraph, pauseGraph } from './graph.js';

import { filterAndSortItems } from './views/search.js';
import {
  cleanupCollectionObserver,
  renderCollection,
  renderSidebarCollections,
  initCollectionEvents
} from './views/collection.js';
import {
  renderTimelineSection,
  renderCalendar,
  initTimelineEvents
} from './views/timeline.js';
import { renderStatsDashboard } from './views/stats.js';

let viewsEventsInitialized = false;

/**
 * Conmuta la vista activa, suspende motores inactivos y libera DOM fuera de pantalla.
 */
export function renderActiveView() {
  if (state.isDragging) {
    queueDeferredRender(renderActiveView);
    return;
  }

  // Solo pausar el motor gráfico si salimos de la pestaña Grafo
  if (state.currentActiveView !== 'graph') {
    pauseGraph();
  }
  if (state.currentActiveView !== 'map') {
    destroyAtlas();
  }

  const mediaContainer = document.getElementById('media-container');
  const timelineView = document.getElementById('timeline-view');
  const graphView = document.getElementById('graph-view');
  const mapView = document.getElementById('map-view');
  const statsView = document.getElementById('stats-view');
  const viewModeToggle = document.getElementById('view-mode-toggle');
  const sortSelect = document.getElementById('sort-select');
  const mainContent = document.querySelector('.main-content');
  const topNavBar = document.querySelector('.top-nav-bar');
  const subHeader = document.querySelector('.sub-header');

  // Vaciar el DOM de imágenes de vistas inactivas para que WebView2 suelte bitmaps en GPU
  if (state.currentActiveView !== 'library' && mediaContainer) {
    cleanupCollectionObserver();
    mediaContainer.innerHTML = '';
    document.getElementById('floating-remove-dropzone')?.remove();
  }
  if (state.currentActiveView !== 'timeline') {
    const calGrid = document.getElementById('calendar-grid-days');
    const tlStream = document.getElementById('timeline-stream');
    if (calGrid) calGrid.innerHTML = '';
    if (tlStream) tlStream.innerHTML = '';
  }

  // Asegurar que la barra superior nunca quede bloqueada permanentemente
  topNavBar?.classList.remove('hidden');

  if (state.currentActiveView === 'graph') {
    mainContent?.classList.add('graph-immersive');
    subHeader?.classList.add('hidden');
  } else {
    mainContent?.classList.remove('graph-immersive');
    subHeader?.classList.remove('hidden');
  }

  mediaContainer?.classList.add('hidden');
  timelineView?.classList.add('hidden');
  graphView?.classList.add('hidden');
  mapView?.classList.add('hidden');
  statsView?.classList.add('hidden');
  viewModeToggle?.classList.add('hidden');
  sortSelect?.classList.add('hidden');

  renderSidebarCollections();

  if (state.currentActiveView === 'library') {
    mediaContainer?.classList.remove('hidden');
    viewModeToggle?.classList.remove('hidden');
    sortSelect?.classList.remove('hidden');
    renderCollection();
  } else if (state.currentActiveView === 'timeline') {
    timelineView?.classList.remove('hidden');
    renderTimelineSection();
  } else if (state.currentActiveView === 'graph') {
    graphView?.classList.remove('hidden');
    initOrUpdateGraph();
  } else if (state.currentActiveView === 'map') {
    mapView?.classList.remove('hidden');
    initOrUpdateAtlas();
  } else if (state.currentActiveView === 'stats') {
    statsView?.classList.remove('hidden');
    renderStatsDashboard();
  }

  refreshLucide();
}

/**
 * Inicializa de forma idempotente los eventos de todas las vistas.
 */
export function initViewsEvents() {
  if (viewsEventsInitialized) return;
  viewsEventsInitialized = true;

  initCollectionEvents(renderActiveView);
  initTimelineEvents();
}

// Re-exportaciones públicas compatibles con main.js y modals/*.js
export {
  filterAndSortItems,
  renderCollection,
  renderSidebarCollections,
  renderTimelineSection,
  renderCalendar,
  renderStatsDashboard
};

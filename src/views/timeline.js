// ============================================================================
// SRC/VIEWS/TIMELINE.JS - Cronología (Calendario Mensual y Diario Vertical)
// ============================================================================

import {
  state,
  library,
  getStatusIconName,
  refreshLucide
} from '../state.js';

import {
  escapeHtml,
  openDetailModal,
  openDayInspectorModal
} from '../modals.js';

import { resolveCoverUrl, formatRatingPill } from './search.js';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

let timelineEventsInitialized = false;

/**
 * Conmuta y renderiza el submodo activo de cronología (calendario, consumo o estreno).
 */
export function renderTimelineSection() {
  const calendarWrapper = document.getElementById('calendar-wrapper');
  const timelineStream = document.getElementById('timeline-stream');

  const btnCal = document.getElementById('btn-timeline-calendar');
  const btnCons = document.getElementById('btn-timeline-consumption');
  const btnRel = document.getElementById('btn-timeline-release');

  btnCal?.classList.toggle('active', state.timelineSubMode === 'calendar');
  btnCons?.classList.toggle('active', state.timelineSubMode === 'consumption');
  btnRel?.classList.toggle('active', state.timelineSubMode === 'release');

  if (state.timelineSubMode === 'calendar') {
    calendarWrapper?.classList.remove('hidden');
    timelineStream?.classList.add('hidden');
    renderCalendar();
  } else {
    calendarWrapper?.classList.add('hidden');
    timelineStream?.classList.remove('hidden');
    renderVerticalTimeline();
  }
  refreshLucide();
}

/**
 * Renderiza la cuadrícula mensual del calendario de actividad cultural.
 */
export function renderCalendar() {
  const calendarMonthTitle = document.getElementById('calendar-month-title');
  const calendarGridDays = document.getElementById('calendar-grid-days');
  if (!calendarMonthTitle || !calendarGridDays) return;

  calendarMonthTitle.textContent = `${MONTH_NAMES[state.calMonth]} ${state.calYear}`;

  const fragment = document.createDocumentFragment();

  const firstDayIndex = (new Date(state.calYear, state.calMonth, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(state.calYear, state.calMonth + 1, 0).getDate();
  const prevMonthDays = new Date(state.calYear, state.calMonth, 0).getDate();
  const todayStr = new Date().toISOString().split('T')[0];

  for (let i = firstDayIndex - 1; i >= 0; i--) {
    const cell = document.createElement('div');
    cell.className = 'calendar-day-cell other-month';
    cell.innerHTML = `<span class="cal-day-num">${prevMonthDays - i}</span>`;
    fragment.appendChild(cell);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dayPadded = String(day).padStart(2, '0');
    const monthPadded = String(state.calMonth + 1).padStart(2, '0');
    const dateStr = `${state.calYear}-${monthPadded}-${dayPadded}`;

    const dayItems = library.filter(item => {
      const rawItemDate = item.dateFinished || item.dateStarted || item.createdAt || '';
      const cleanItemDate = rawItemDate.split('T')[0].trim();
      const matchesDate = (cleanItemDate === dateStr);
      const matchesType = state.calTypeFilter === 'all' || item.type === state.calTypeFilter;
      return matchesDate && matchesType;
    });

    const isToday = (dateStr === todayStr);

    const cell = document.createElement('div');
    cell.className = `calendar-day-cell ${isToday ? 'today' : ''}`;
    cell.dataset.date = dateStr;

    let itemsHtml = '';
    dayItems.slice(0, 2).forEach(it => {
      const resolvedCover = resolveCoverUrl(it);
      const hasCover = Boolean(resolvedCover);
      const safeTitle = escapeHtml(it.title || 'Sin título');
      const thumbHtml = hasCover
        ? `<img src="${escapeHtml(resolvedCover)}" alt="${safeTitle}" class="cal-mini-thumb" loading="lazy" decoding="async" />`
        : ``;

      const creator = escapeHtml(it.details?.author || it.details?.director || it.details?.artist || it.creator || '');
      const statusIcon = getStatusIconName(it.type, it.status);

      const ratingHtml = it.userRating
        ? `<span style="margin-left:auto; font-size:0.65rem; color:var(--star-gold); font-weight:700; flex-shrink:0;">★ ${Number(it.userRating).toFixed(it.userRating % 1 === 0 ? 0 : (it.userRating % 0.5 === 0 ? 1 : 2))}</span>`
        : '';

      itemsHtml += `
        <div class="cal-item-card" title="${safeTitle} - ${creator}">
          ${thumbHtml}
          <div class="cal-mini-info" style="flex:1; min-width:0;">
            <span class="cal-mini-title"><i data-lucide="${statusIcon}"></i> ${safeTitle}</span>
            <span class="cal-mini-creator">${creator}</span>
          </div>
          ${ratingHtml}
        </div>
      `;
    });

    if (dayItems.length > 2) itemsHtml += `<span class="cal-more-badge">+${dayItems.length - 2} más</span>`;

    cell.innerHTML = `<span class="cal-day-num">${day}</span><div class="cal-day-items">${itemsHtml}</div>`;
    fragment.appendChild(cell);
  }

  const totalCells = firstDayIndex + daysInMonth;
  const remainingCells = (7 - (totalCells % 7)) % 7;
  for (let j = 1; j <= remainingCells; j++) {
    const cell = document.createElement('div');
    cell.className = 'calendar-day-cell other-month';
    cell.innerHTML = `<span class="cal-day-num">${j}</span>`;
    fragment.appendChild(cell);
  }

  calendarGridDays.replaceChildren(fragment);
  refreshLucide();
}

function renderVerticalTimeline() {
  const timelineStream = document.getElementById('timeline-stream');
  if (!timelineStream) return;
  timelineStream.innerHTML = '';

  if (library.length === 0) {
    timelineStream.innerHTML = `<div style="text-align:center; color:var(--text-muted); padding: 40px;">Tu línea de tiempo está vacía.</div>`;
    return;
  }

  const groups = {};
  if (state.timelineSubMode === 'consumption') {
    const sorted = [...library].sort((a, b) => {
      const dateA = a.dateFinished || a.dateStarted || a.createdAt || '2000-01-01';
      const dateB = b.dateFinished || b.dateStarted || b.createdAt || '2000-01-01';
      return dateB.localeCompare(dateA);
    });

    sorted.forEach(item => {
      const rawDate = item.dateFinished || item.dateStarted;
      let groupKey = 'Sin fecha registrada';
      let formattedPill = 'Fecha no fijada';

      if (rawDate) {
        const cleanDate = rawDate.split('T')[0].trim();
        const parts = cleanDate.split('-');
        if (parts.length === 3) {
          const [y, m, d] = parts;
          const monthName = MONTH_NAMES[parseInt(m, 10) - 1] || '';
          groupKey = `${monthName} ${y}`.trim();
          formattedPill = `${parseInt(d, 10)} de ${monthName}, ${y}`;
        }
      }
      if (!groups[groupKey]) groups[groupKey] = [];
      groups[groupKey].push({ item, pill: formattedPill });
    });
  } else {
    const sorted = [...library].sort((a, b) => (b.releaseYear || 0) - (a.releaseYear || 0));
    sorted.forEach(item => {
      const yearKey = item.releaseYear ? `Año ${item.releaseYear}` : 'Año Desconocido';
      if (!groups[yearKey]) groups[yearKey] = [];
      groups[yearKey].push({ item, pill: `Estreno: ${item.releaseYear || 'N/A'}` });
    });
  }

  const fragment = document.createDocumentFragment();

  for (const [groupTitle, entries] of Object.entries(groups)) {
    const groupDiv = document.createElement('div');
    groupDiv.className = 'timeline-group';
    groupDiv.innerHTML = `
      <div class="timeline-group-header"><span class="timeline-node-dot"></span><span>${escapeHtml(groupTitle)}</span></div>
      <div class="timeline-items-list"></div>
    `;
    const listDiv = groupDiv.querySelector('.timeline-items-list');

    entries.forEach(({ item, pill }) => {
      const card = document.createElement('div');
      card.className = 'timeline-card';
      card.dataset.id = item.id;

      const resolvedCover = resolveCoverUrl(item);
      const hasCover = Boolean(resolvedCover);
      const typeIcon = item.type === 'book' ? 'book' : (item.type === 'movie' ? 'film' : 'disc');

      const safeTitle = escapeHtml(item.title || 'Sin título');
      const thumbHtml = hasCover
        ? `<img src="${escapeHtml(resolvedCover)}" alt="${safeTitle}" class="timeline-card-thumb" loading="lazy" decoding="async" />`
        : `<div class="timeline-thumb-placeholder"><i data-lucide="${typeIcon}"></i></div>`;

      const creator = escapeHtml(item.details?.author || item.details?.director || item.details?.artist || item.creator || 'Creador');
      const starsPill = formatRatingPill(item.userRating);
      const statusIcon = getStatusIconName(item.type, item.status);
      const tagsHtml = (item.tags || []).map(t => `<span class="tag-badge">${escapeHtml(t)}</span>`).join(' ');
      const safeCountry = escapeHtml(item.country || 'N/A');

      card.innerHTML = `
        ${thumbHtml}
        <div class="timeline-card-content">
          <div class="timeline-card-top">
            <div class="timeline-card-title"><i data-lucide="${statusIcon}"></i> ${safeTitle}</div>
            <span class="timeline-date-pill">${escapeHtml(pill)}</span>
          </div>
          <div class="timeline-card-creator">${creator} • 📍 ${safeCountry} ${starsPill ? `• <span style="color:var(--star-gold); font-weight:700;">${escapeHtml(starsPill)}</span>` : ''}</div>
          ${tagsHtml ? `<div class="card-tags" style="margin-top:4px; padding-top:0;">${tagsHtml}</div>` : ''}
          ${item.userNotes ? `<div class="timeline-card-notes">“${escapeHtml(item.userNotes)}”</div>` : ''}
        </div>
      `;

      listDiv.appendChild(card);
    });

    fragment.appendChild(groupDiv);
  }

  timelineStream.replaceChildren(fragment);
  refreshLucide();
}

/**
 * Inicializa los controladores de eventos de la vista Cronología y Calendario.
 */
export function initTimelineEvents() {
  if (timelineEventsInitialized) return;
  timelineEventsInitialized = true;

  const calendarGridDays = document.getElementById('calendar-grid-days');
  calendarGridDays?.addEventListener('click', (e) => {
    const cell = e.target.closest('.calendar-day-cell:not(.other-month)');
    if (cell && cell.dataset.date) {
      const dateStr = cell.dataset.date;
      const dayItems = library.filter(item => {
        const rawItemDate = item.dateFinished || item.dateStarted || item.createdAt || '';
        const cleanItemDate = rawItemDate.split('T')[0].trim();
        return cleanItemDate === dateStr && (state.calTypeFilter === 'all' || item.type === state.calTypeFilter);
      });
      if (dayItems.length > 0) {
        openDayInspectorModal(dateStr, dayItems);
      }
    }
  });

  const timelineStream = document.getElementById('timeline-stream');
  timelineStream?.addEventListener('click', (e) => {
    const card = e.target.closest('.timeline-card');
    if (card && card.dataset.id) {
      openDetailModal(card.dataset.id);
    }
  });

  document.getElementById('btn-timeline-calendar')?.addEventListener('click', () => {
    state.timelineSubMode = 'calendar';
    renderTimelineSection();
  });

  document.getElementById('btn-timeline-consumption')?.addEventListener('click', () => {
    state.timelineSubMode = 'consumption';
    renderTimelineSection();
  });

  document.getElementById('btn-timeline-release')?.addEventListener('click', () => {
    state.timelineSubMode = 'release';
    renderTimelineSection();
  });

  document.getElementById('btn-cal-prev')?.addEventListener('click', () => {
    state.calMonth--;
    if (state.calMonth < 0) {
      state.calMonth = 11;
      state.calYear--;
    }
    renderCalendar();
  });

  document.getElementById('btn-cal-next')?.addEventListener('click', () => {
    state.calMonth++;
    if (state.calMonth > 11) {
      state.calMonth = 0;
      state.calYear++;
    }
    renderCalendar();
  });

  document.getElementById('btn-cal-today')?.addEventListener('click', () => {
    const now = new Date();
    state.calYear = now.getFullYear();
    state.calMonth = now.getMonth();
    renderCalendar();
  });

  document.querySelectorAll('.cal-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cal-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.calTypeFilter = btn.dataset.caltype;
      renderCalendar();
    });
  });
}

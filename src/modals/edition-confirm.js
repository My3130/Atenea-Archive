// ============================================================================
// SRC/MODALS/EDITION-CONFIRM.JS - Confirmación Curatorial de Edición / Duplicado
// ============================================================================

import { cleanEditionValue, refreshLucide } from '../state.js';
import { escapeHtml } from './utils.js';

let activeResolve = null;
let eventsInitialized = false;

function formatIncomingSummary(candidate = {}) {
  const details = candidate.details || {};
  const parts = [];
  const pub = cleanEditionValue(details.publisher || candidate.publisher || details.studio);
  const ed = cleanEditionValue(details.editionNumber || details.edition);
  const fmt = cleanEditionValue(details.format);
  const edYear = details.editionYear || candidate.releaseYear || '';
  const isbn = cleanEditionValue(details.isbn);

  if (pub) parts.push(pub);
  const edLabel = ed && fmt && ed.toLowerCase() !== fmt.toLowerCase() ? `${ed} · ${fmt}` : (ed || fmt);
  if (edLabel) parts.push(edLabel);
  if (edYear) parts.push(String(edYear));
  if (isbn) parts.push(`ISBN ${isbn}`);

  const creator = details.author || details.director || details.artist || candidate.creator || '';
  const titleLine = `${candidate.title || 'Sin título'}${creator ? ` — ${creator}` : ''}`;
  return parts.length > 0 ? `${titleLine} (${parts.join(' · ')})` : titleLine;
}

function finishDialog(confirmed) {
  const modal = document.getElementById('edition-confirm-modal');
  const pubInput = document.getElementById('edition-confirm-publisher');
  const edInput = document.getElementById('edition-confirm-edition');

  const resolve = activeResolve;
  activeResolve = null;

  if (modal?.open) modal.close();
  if (resolve) {
    resolve({
      confirmed,
      publisher: pubInput?.value.trim() || '',
      edition: edInput?.value.trim() || ''
    });
  }
}

export function initEditionConfirmEvents() {
  if (eventsInitialized) return;
  eventsInitialized = true;

  const modal = document.getElementById('edition-confirm-modal');
  document.getElementById('btn-close-edition-confirm')?.addEventListener('click', () => finishDialog(false));
  document.getElementById('btn-cancel-edition-confirm')?.addEventListener('click', () => finishDialog(false));
  document.getElementById('btn-accept-edition-confirm')?.addEventListener('click', () => finishDialog(true));

  modal?.addEventListener('cancel', (e) => {
    e.preventDefault();
    finishDialog(false);
  });

  modal?.addEventListener('close', () => {
    if (activeResolve) {
      const resolve = activeResolve;
      activeResolve = null;
      resolve({ confirmed: false, publisher: '', edition: '' });
    }
  });
}

/**
 * Abre la confirmación curatorial monocroma para distinguir entre otra edición
 * y un posible duplicado accidental de la misma edición.
 * @param {{ candidate: object, dupResult: { status: string, existingSummary: string } }} opts
 * @returns {Promise<{ confirmed: boolean, publisher: string, edition: string }>}
 */
export function openEditionConfirmModal({ candidate, dupResult }) {
  initEditionConfirmEvents();

  const modal = document.getElementById('edition-confirm-modal');
  const titleEl = document.getElementById('edition-confirm-title');
  const subtitleEl = document.getElementById('edition-confirm-subtitle');
  const iconEl = document.getElementById('edition-confirm-icon');
  const warningEl = document.getElementById('edition-confirm-warning');
  const existingEl = document.getElementById('edition-confirm-existing');
  const incomingEl = document.getElementById('edition-confirm-incoming');
  const pubInput = document.getElementById('edition-confirm-publisher');
  const edInput = document.getElementById('edition-confirm-edition');
  const acceptBtn = document.getElementById('btn-accept-edition-confirm');

  if (!modal) {
    return Promise.resolve({ confirmed: false, publisher: '', edition: '' });
  }

  const isDiff = dupResult?.status === 'different_edition';

  if (titleEl) {
    titleEl.textContent = isDiff ? 'Otra edición detectada' : 'Posible duplicado de la misma edición';
  }
  if (subtitleEl) {
    subtitleEl.textContent = isDiff
      ? 'Esta obra ya está en tu colección, pero los datos indican una edición distinta.'
      : 'Esta obra ya coincide con una entrada existente sin datos suficientes para distinguirla.';
  }
  if (iconEl) {
    iconEl.innerHTML = `<i data-lucide="${isDiff ? 'layers' : 'alert-triangle'}"></i>`;
  }

  if (warningEl) {
    if (isDiff) {
      warningEl.classList.add('hidden');
      warningEl.textContent = '';
    } else {
      warningEl.classList.remove('hidden');
      warningEl.innerHTML = `<strong>Aviso:</strong> Podrías estar duplicando exactamente la misma edición. Si realmente es otro ejemplar o formato, puedes etiquetarlo abajo antes de añadirlo.`;
    }
  }

  if (existingEl) {
    existingEl.innerHTML = escapeHtml(dupResult?.existingSummary || 'Obra registrada en biblioteca');
  }
  if (incomingEl) {
    incomingEl.innerHTML = escapeHtml(formatIncomingSummary(candidate));
  }

  const details = candidate?.details || {};
  const prefillPublisher = cleanEditionValue(details.publisher || candidate?.publisher || details.studio);
  const prefillEdition = cleanEditionValue(details.editionNumber || details.edition || details.format);

  if (pubInput) pubInput.value = prefillPublisher;
  if (edInput) edInput.value = prefillEdition;

  if (acceptBtn) {
    acceptBtn.className = isDiff ? 'btn-primary' : 'btn-secondary edition-force-btn';
    acceptBtn.textContent = isDiff ? 'Añadir nueva edición' : 'Añadir de todos modos';
  }

  if (activeResolve) {
    activeResolve({ confirmed: false, publisher: '', edition: '' });
    activeResolve = null;
  }

  modal.showModal();
  refreshLucide();

  return new Promise((resolve) => {
    activeResolve = resolve;
  });
}

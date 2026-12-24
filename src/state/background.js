// ============================================================================
// SRC/STATE/BACKGROUND.JS - Motor de Fondos Ambientales y Estaciones
// ============================================================================

import {
  state,
  BG_THEME_STORAGE,
  BG_AUTO_STORAGE
} from './store.js';

import { getCustomBackgroundBlob } from './vault-db.js';

export const BG_PRESETS = {
  winter: {
    id: 'winter',
    label: 'Invierno / Nieve',
    icon: 'snowflake',
    src: './assets/backgrounds/invierno.mp4',
    seasonMonths: [11, 0, 1]
  },
  spring: {
    id: 'spring',
    label: 'Primavera / Renacer',
    icon: 'flower-2',
    src: './assets/backgrounds/primavera.mp4',
    seasonMonths: [2, 3, 4]
  },
  summer: {
    id: 'summer',
    label: 'Verano / Atardecer',
    icon: 'sun-medium',
    src: './assets/backgrounds/verano.mp4',
    seasonMonths: [5, 6, 7]
  },
  autumn: {
    id: 'autumn',
    label: 'Otoño / Hojas',
    icon: 'trees',
    src: './assets/backgrounds/otono.mp4',
    seasonMonths: [8, 9, 10]
  },
  rain: {
    id: 'rain',
    label: 'Lluvia / Tormenta',
    icon: 'cloud-rain',
    src: './assets/backgrounds/lluvia.mp4'
  },
  night: {
    id: 'night',
    label: 'Noche Despejada',
    icon: 'moon-star',
    src: './assets/backgrounds/noche.mp4'
  },
  custom: {
    id: 'custom',
    label: 'Imagen Personalizada',
    icon: 'image',
    src: ''
  },
  none: {
    id: 'none',
    label: 'Desactivado (Obsidian Puro)',
    icon: 'ban',
    src: ''
  }
};

export function isSouthernHemisphere() {
  try {
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').toLowerCase();
    const southernPrefixes = [
      'america/argentina', 'america/buenos_aires', 'america/catamarca', 'america/cordoba',
      'america/jujuy', 'america/mendoza', 'america/santiago', 'america/punta_arenas',
      'america/montevideo', 'america/asuncion', 'america/la_paz', 'america/lima',
      'america/sao_paulo', 'america/rio_branco', 'america/manaus', 'america/belem',
      'america/fortaleza', 'america/recife', 'america/cuiaba', 'australia/',
      'pacific/auckland', 'pacific/chatham', 'pacific/fiji', 'africa/johannesburg',
      'africa/windhoek', 'africa/gaborone', 'africa/maputo', 'africa/harare'
    ];
    return southernPrefixes.some(prefix => tz.startsWith(prefix));
  } catch (e) {
    return false;
  }
}

export function detectSeasonByMonth(monthIndex = new Date().getMonth()) {
  let effectiveMonth = monthIndex;
  if (isSouthernHemisphere()) {
    effectiveMonth = (monthIndex + 6) % 12;
  }
  if (effectiveMonth === 11 || effectiveMonth === 0 || effectiveMonth === 1) return 'winter';
  if (effectiveMonth >= 2 && effectiveMonth <= 4) return 'spring';
  if (effectiveMonth >= 5 && effectiveMonth <= 7) return 'summer';
  return 'autumn';
}

let currentCustomBlobUrl = null;

export async function applyBackgroundTheme(themeKey, isAuto = null) {
  const videoEl = document.getElementById('bg-video');
  const imageEl = document.getElementById('bg-image');
  const containerEl = document.getElementById('bg-video-container');
  if (!containerEl) return;

  if (isAuto !== null) {
    state.isBgAutoEnabled = isAuto;
    localStorage.setItem(BG_AUTO_STORAGE, isAuto ? 'true' : 'false');
  }

  let effectiveTheme = themeKey;
  if (state.isBgAutoEnabled && (themeKey === 'auto' || !themeKey)) {
    effectiveTheme = detectSeasonByMonth();
  }

  state.activeBgTheme = effectiveTheme;
  localStorage.setItem(BG_THEME_STORAGE, state.isBgAutoEnabled ? 'auto' : effectiveTheme);

  if (currentCustomBlobUrl) {
    URL.revokeObjectURL(currentCustomBlobUrl);
    currentCustomBlobUrl = null;
  }

  if (effectiveTheme === 'none') {
    if (videoEl) {
      videoEl.pause();
      videoEl.removeAttribute('src');
      videoEl.load();
      videoEl.classList.add('hidden');
    }
    if (imageEl) {
      imageEl.removeAttribute('src');
      imageEl.classList.add('hidden');
    }
    containerEl.classList.add('bg-hidden');
    return;
  }

  if (effectiveTheme === 'custom') {
    const customBlob = await getCustomBackgroundBlob();
    if (customBlob) {
      currentCustomBlobUrl = URL.createObjectURL(customBlob);
      if (videoEl) {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
        videoEl.classList.add('hidden');
      }
      if (imageEl) {
        imageEl.src = currentCustomBlobUrl;
        imageEl.classList.remove('hidden');
      }
      containerEl.classList.remove('bg-hidden');
      return;
    } else {
      effectiveTheme = detectSeasonByMonth();
    }
  }

  if (imageEl) {
    imageEl.removeAttribute('src');
    imageEl.classList.add('hidden');
  }

  const targetSrc = BG_PRESETS[effectiveTheme]?.src || '';
  if (targetSrc && videoEl) {
    videoEl.classList.remove('hidden');
    containerEl.classList.remove('bg-hidden');
    if (videoEl.getAttribute('src') !== targetSrc) {
      videoEl.src = targetSrc;
      videoEl.load();
    }
    const playPromise = videoEl.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {});
    }
  } else {
    containerEl.classList.add('bg-hidden');
  }
}

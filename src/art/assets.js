// Asset manifest and preloader for real ttn.brk paintings & paper cutouts

export const ART_MANIFEST = {
  originals: [
    'avatar',
    'frog',
    'daisies',
    'sardines',
    'beetle',
    'house',
    'plant_man',
    'sheep',
    'skull',
    'lighthouse',
    'doodle_spread',
    'misty_pines',
    'clover_fish',
    'forest_ink',
    'portrait_veil',
  ],
  cutouts: [
    'frog',
    'daisies',
    'sardines',
    'beetle',
    'house',
    'scooter',
    'plant_man',
    'sheep',
    'skull',
    'lighthouse',
    'avatar',
  ],
};

const imageStore = {
  originals: new Map(),
  cutouts: new Map(),
};

let preloadPromise = null;

function loadSingleImage(category, id) {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve();
      return;
    }
    const existing = imageStore[category]?.get(id);
    if (existing && existing.complete) {
      resolve();
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    const done = () => resolve();
    img.onload = done;
    img.onerror = done;
    img.src = `assets/art/${category}/${id}.png`;
    imageStore[category].set(id, img);
  });
}

/**
 * Preloads all originals and cutout artworks into Image objects.
 * Never rejects; resolves cleanly even if any single image fails.
 */
export function preloadArtAssets() {
  if (preloadPromise) return preloadPromise;
  const tasks = [];
  for (const id of ART_MANIFEST.originals) {
    tasks.push(loadSingleImage('originals', id));
  }
  for (const id of ART_MANIFEST.cutouts) {
    tasks.push(loadSingleImage('cutouts', id));
  }
  preloadPromise = Promise.all(tasks).then(() => undefined);
  return preloadPromise;
}

/**
 * Returns the loaded HTMLImageElement if ready, or null otherwise.
 */
export function getArtImage(category, id) {
  const map = imageStore[category];
  if (!map) return null;
  const img = map.get(id);
  if (img && img.complete && img.naturalWidth > 0) {
    return img;
  }
  return null;
}

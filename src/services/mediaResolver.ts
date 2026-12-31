/**
 * Deterministic Media Helper — APEX // PITCH.
 * Zero web-scraping or photo guessing (Wikipedia / Wikimedia Commons / TheSportsDB removed).
 *
 * Clean Photo Priority for F1 Drivers:
 * 1. Local override folder: `public/drivers/{id}.png` (or `.webp` / `.jpg`)
 * 2. Official OpenF1 `headshot_url` / official Formula 1 Media CDN URL
 * 3. Clean theme-matched `#number` / initials monogram badge
 */

export type MediaEntityType =
  | 'f1-driver'
  | 'f1-team-logo'
  | 'f1-team-photo'
  | 'football-player'
  | 'football-club-logo'
  | 'football-team-photo'
  | 'league-logo';

const LEGACY_CACHE_PREFIX = 'apex_media_cache_';
let purgedLegacy = false;

/**
 * Removes all legacy `apex_media_cache_*` entries created by the old guessing resolver.
 */
export function purgeLegacyMediaCaches(): void {
  if (purgedLegacy || typeof window === 'undefined') return;
  purgedLegacy = true;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(LEGACY_CACHE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }
}

// Run immediately on module boot
purgeLegacyMediaCaches();

export function toDriverFileSlug(raw?: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Returns local photo candidates in `public/drivers/` for any F1 driver.
 * Example for Rafael Câmara (`CAM`): ['/drivers/cam.png', '/drivers/cam.webp', '/drivers/cam.jpg']
 */
export function getLocalDriverPhotoCandidates(driverCodeOrId?: string): string[] {
  const slug = toDriverFileSlug(driverCodeOrId);
  if (!slug) return [];
  return [
    `/drivers/${slug}.png`,
    `/drivers/${slug}.webp`,
    `/drivers/${slug}.jpg`,
  ];
}

/**
 * Strips Cloudinary's grey silhouette fallback modifier and OpenF1's 1col transform
 * so missing rookies/reserves return a clean HTTP 404 instead of a grey silhouette.
 */
export function stripF1SilhouetteTransform(url: string): string {
  return url
    .trim()
    .replace(/\/d_driver_fallback_image\.png(?=\/)/i, '')
    .replace(/\.transform\/1col\/image\.png$/i, '');
}

export function isValidOfficialMediaUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = stripF1SilhouetteTransform(url);
  if (!trimmed) return false;
  if (/silhouette|placeholder|no_image|default_driver|mystery/i.test(trimmed)) {
    return false;
  }
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  );
}

/**
 * Deterministic stub kept for import compatibility — never scrapes external sites.
 */
export function getCachedEntityMedia(): string | null {
  return null;
}

export async function resolveEntityMedia(
  _name: string,
  _type: MediaEntityType,
  primaryUrl?: string
): Promise<string | null> {
  return isValidOfficialMediaUrl(primaryUrl) ? primaryUrl.trim() : null;
}

/**
 * Universal 3-Tier Automatic Photo & Logo Resolver for APEX // PITCH.
 * Zero hardcoding: automatically fetches, verifies, and caches missing photos/logos
 * for F1 rookies/drivers, football players, clubs, constructors, team photos & leagues.
 *
 * Pipeline:
 * - Tier 1: Primary Live API URL (OpenF1, ESPN, Jolpica)
 * - Tier 2: TheSportsDB Public API (badges, logos, team photos, transparent player cutouts)
 * - Tier 3: Wikipedia / Wikimedia REST API (CORS-safe universal fallback)
 */

export type MediaEntityType =
  | 'f1-driver'
  | 'f1-team-logo'
  | 'f1-team-photo'
  | 'football-player'
  | 'football-club-logo'
  | 'football-team-photo'
  | 'league-logo';

const MEDIA_CACHE_KEY = 'apex_media_cache_v1';
const FOUND_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const NOT_FOUND_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours (retries next day)
const FETCH_TIMEOUT_MS = 4500;
const NOT_FOUND_SENTINEL = '__NOT_FOUND__';

interface MediaCacheEntry {
  url: string;
  cachedAtMs: number;
  source: 'thesportsdb' | 'wikipedia' | 'not_found';
}

type MediaCacheStore = Record<string, MediaCacheEntry>;

const inFlightRequests = new Map<string, Promise<string | null>>();
let memoryCache: MediaCacheStore | null = null;

function normalizeKey(name: string, type: MediaEntityType): string {
  const clean = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${type}::${clean}`;
}

function loadCache(): MediaCacheStore {
  if (memoryCache) return memoryCache;
  if (typeof window === 'undefined') {
    memoryCache = {};
    return memoryCache;
  }
  try {
    const raw = window.localStorage.getItem(MEDIA_CACHE_KEY);
    if (!raw) {
      memoryCache = {};
      return memoryCache;
    }
    const parsed = JSON.parse(raw);
    memoryCache = parsed && typeof parsed === 'object' ? (parsed as MediaCacheStore) : {};
    return memoryCache;
  } catch {
    memoryCache = {};
    return memoryCache;
  }
}

function saveCache(store: MediaCacheStore): void {
  memoryCache = store;
  if (typeof window === 'undefined') return;
  try {
    // Keep cache compact (prune expired entries if store grows large)
    const keys = Object.keys(store);
    if (keys.length > 500) {
      const now = Date.now();
      for (const k of keys) {
        const entry = store[k];
        const ttl = entry.source === 'not_found' ? NOT_FOUND_TTL_MS : FOUND_TTL_MS;
        if (!entry || now - entry.cachedAtMs > ttl) {
          delete store[k];
        }
      }
    }
    window.localStorage.setItem(MEDIA_CACHE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

function isUsableUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  );
}

/**
 * Reads a non-expired resolved URL synchronously from cache (returns undefined if missing/expired, null if cached not_found).
 */
export function getCachedEntityMedia(
  name: string,
  type: MediaEntityType
): string | null | undefined {
  if (!name?.trim()) return null;
  const key = normalizeKey(name, type);
  const store = loadCache();
  const entry = store[key];
  if (!entry) return undefined;
  const ttl = entry.source === 'not_found' ? NOT_FOUND_TTL_MS : FOUND_TTL_MS;
  if (Date.now() - entry.cachedAtMs > ttl) {
    delete store[key];
    return undefined;
  }
  return entry.url === NOT_FOUND_SENTINEL ? null : entry.url;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<T | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      signal: controller?.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Tier 2: TheSportsDB Public API (best for badges, logos, team fanart & transparent player cutouts).
 */
async function resolveFromTheSportsDB(
  name: string,
  type: MediaEntityType
): Promise<string | null> {
  const encoded = encodeURIComponent(name.trim());

  if (type === 'f1-driver' || type === 'football-player') {
    const data = await fetchJsonWithTimeout<{ player?: Array<Record<string, string | null>> | null }>(
      `https://www.thesportsdb.com/api/v1/json/3/searchplayers.php?p=${encoded}`
    );
    const players = Array.isArray(data?.player) ? data.player : [];
    const targetLower = name.trim().toLowerCase();
    const match =
      players.find((p) => {
        const sport = (p.strSport || '').toLowerCase();
        if (type === 'f1-driver') return sport.includes('motor') || sport.includes('racing') || sport.includes('formula');
        return sport.includes('soccer') || sport.includes('football');
      }) ||
      players.find((p) => (p.strPlayer || '').toLowerCase().includes(targetLower)) ||
      players[0];

    if (!match) return null;
    const candidate = match.strCutout || match.strThumb || match.strRender;
    return isUsableUrl(candidate) ? candidate : null;
  }

  // Clubs, F1 teams, team photos & leagues
  const data = await fetchJsonWithTimeout<{ teams?: Array<Record<string, string | null>> | null }>(
    `https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=${encoded}`
  );
  const teams = Array.isArray(data?.teams) ? data.teams : [];
  if (teams.length === 0) return null;

  const match =
    teams.find((t) => {
      const sport = (t.strSport || '').toLowerCase();
      if (type === 'f1-team-logo' || type === 'f1-team-photo') {
        return sport.includes('motor') || sport.includes('racing') || sport.includes('formula');
      }
      return sport.includes('soccer') || sport.includes('football');
    }) || teams[0];

  if (!match) return null;
  if (type === 'football-team-photo' || type === 'f1-team-photo') {
    const photo = match.strTeamFanart1 || match.strEquipment || match.strBanner || match.strTeamFanart2;
    return isUsableUrl(photo) ? photo : null;
  }
  const logo = match.strBadge || match.strLogo;
  return isUsableUrl(logo) ? logo : null;
}

function buildWikipediaQuery(name: string, type: MediaEntityType): string {
  const clean = name.trim();
  switch (type) {
    case 'f1-driver':
      return `"${clean}" racing driver`;
    case 'f1-team-logo':
    case 'f1-team-photo':
      return `"${clean}" Formula One`;
    case 'football-player':
      return `"${clean}" footballer`;
    case 'football-club-logo':
    case 'football-team-photo':
      return `"${clean}" F.C.`;
    case 'league-logo':
      return `"${clean}" football league`;
    default:
      return clean;
  }
}

/**
 * Tier 3: Wikipedia / Wikimedia REST API (free, CORS-safe universal fallback).
 */
async function resolveFromWikipedia(
  name: string,
  type: MediaEntityType
): Promise<string | null> {
  const contextualQuery = encodeURIComponent(buildWikipediaQuery(name, type));
  const searchRes = await fetchJsonWithTimeout<{
    query?: { search?: Array<{ title?: string }> };
  }>(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${contextualQuery}&format=json&origin=*&srlimit=3`
  );

  let titles = (searchRes?.query?.search || [])
    .map((s) => s.title)
    .filter((t): t is string => Boolean(t));

  // Unquoted fallback search when strict quoted query yields nothing (e.g., new rookie diacritics)
  if (titles.length === 0) {
    const broadQuery = encodeURIComponent(
      `${name.trim()} ${type.startsWith('f1') ? 'racing' : 'football'}`
    );
    const broadRes = await fetchJsonWithTimeout<{
      query?: { search?: Array<{ title?: string }> };
    }>(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${broadQuery}&format=json&origin=*&srlimit=2`
    );
    titles = (broadRes?.query?.search || [])
      .map((s) => s.title)
      .filter((t): t is string => Boolean(t));
  }

  for (const title of titles.slice(0, 2)) {
    const summary = await fetchJsonWithTimeout<{
      thumbnail?: { source?: string };
      originalimage?: { source?: string };
    }>(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
    );
    const imgUrl = summary?.thumbnail?.source || summary?.originalimage?.source;
    if (isUsableUrl(imgUrl) && !/No_image_available|Commons-logo|Flag_of_/i.test(imgUrl)) {
      return imgUrl;
    }
  }
  return null;
}

/**
 * Resolves the best real photo or logo URL for any sports entity across 3 tiers:
 * Tier 1 (Primary API URL) -> Tier 2 (TheSportsDB) -> Tier 3 (Wikipedia REST API).
 * Results are cached in `localStorage` (`apex_media_cache_v1`) with 14d TTL (24h for not_found).
 */
export async function resolveEntityMedia(
  name: string,
  type: MediaEntityType,
  primaryUrl?: string,
  options?: { skipPrimary?: boolean }
): Promise<string | null> {
  if (!options?.skipPrimary && isUsableUrl(primaryUrl)) {
    return primaryUrl.trim();
  }

  const trimmedName = (name || '').trim();
  if (!trimmedName || trimmedName.length < 2) return null;

  const cached = getCachedEntityMedia(trimmedName, type);
  if (cached !== undefined) {
    return cached;
  }

  const key = normalizeKey(trimmedName, type);
  const existingInFlight = inFlightRequests.get(key);
  if (existingInFlight) {
    return existingInFlight;
  }

  const task = (async (): Promise<string | null> => {
    try {
      // Tier 2: TheSportsDB
      const sdbUrl = await resolveFromTheSportsDB(trimmedName, type);
      if (sdbUrl) {
        const store = loadCache();
        store[key] = { url: sdbUrl, cachedAtMs: Date.now(), source: 'thesportsdb' };
        saveCache(store);
        return sdbUrl;
      }

      // Tier 3: Wikipedia / Wikimedia REST API
      const wikiUrl = await resolveFromWikipedia(trimmedName, type);
      if (wikiUrl) {
        const store = loadCache();
        store[key] = { url: wikiUrl, cachedAtMs: Date.now(), source: 'wikipedia' };
        saveCache(store);
        return wikiUrl;
      }

      // Cache miss for 24h so newly announced rookies / clubs retry tomorrow
      const store = loadCache();
      store[key] = {
        url: NOT_FOUND_SENTINEL,
        cachedAtMs: Date.now(),
        source: 'not_found',
      };
      saveCache(store);
      return null;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, task);
  return task;
}

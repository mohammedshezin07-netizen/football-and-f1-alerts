/**
 * Universal 4-Tier Automatic Photo & Logo Resolver (v2) — APEX // PITCH.
 * Zero hardcoding: automatically resolves diacritic/accented names, rookies, transfers,
 * newly promoted clubs, rebranded constructors, and leagues.
 *
 * Pipeline:
 * - Tier 1: Primary Live API URL (OpenF1 headshot_url, ESPN logos/headshots, Jolpica)
 * - Tier 2: Wikipedia `pageimages` API (single-call redirect & diacritic-safe)
 * - Tier 3: TheSportsDB Public API (badges, logos, team photos, transparent cutouts)
 * - Tier 4: Wikimedia Commons API (fallback for brand-new rookies with no infobox photo yet)
 */

export type MediaEntityType =
  | 'f1-driver'
  | 'f1-team-logo'
  | 'f1-team-photo'
  | 'football-player'
  | 'football-club-logo'
  | 'football-team-photo'
  | 'league-logo';

const MEDIA_CACHE_KEY = 'apex_media_cache_v4';
const LEGACY_CACHE_KEYS = ['apex_media_cache_v1', 'apex_media_cache_v2', 'apex_media_cache_v3'];
const FOUND_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const NOT_FOUND_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours (retries quickly when new assets appear)
const FETCH_TIMEOUT_MS = 5000;
const NOT_FOUND_SENTINEL = '__NOT_FOUND__';

interface MediaCacheEntry {
  url: string;
  cachedAtMs: number;
  source: 'wikipedia' | 'thesportsdb' | 'commons' | 'not_found';
}

type MediaCacheStore = Record<string, MediaCacheEntry>;

const inFlightRequests = new Map<string, Promise<string | null>>();
let memoryCache: MediaCacheStore | null = null;
let legacyPurged = false;

function stripDiacritics(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeKey(name: string, type: MediaEntityType): string {
  const clean = stripDiacritics(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${type}::${clean}`;
}

function purgeLegacyMediaCaches(): void {
  if (legacyPurged || typeof window === 'undefined') return;
  legacyPurged = true;
  try {
    for (const k of LEGACY_CACHE_KEYS) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }
}

function loadCache(): MediaCacheStore {
  purgeLegacyMediaCaches();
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
    // Ignore quota errors
  }
}

function isUsableUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/No_image_available|Commons-logo|Flag_of_|Disambig/i.test(trimmed)) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  );
}

/**
 * Reads a non-expired resolved URL synchronously from `apex_media_cache_v2`.
 * Returns `undefined` if missing/expired, `null` if cached genuine `not_found`.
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

interface FetchResult<T> {
  ok: boolean;
  data: T | null;
}

async function fetchJsonWithStatus<T>(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<FetchResult<T>> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      signal: controller?.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { ok: false, data: null };
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('json')) return { ok: false, data: null };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, data: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function buildWikipediaSearchQuery(name: string, type: MediaEntityType): string {
  switch (type) {
    case 'f1-driver':
      return `${name} Formula One OR racing driver`;
    case 'f1-team-logo':
    case 'f1-team-photo':
      return `${name} Formula One`;
    case 'football-player':
      return `${name} footballer`;
    case 'football-club-logo':
    case 'football-team-photo':
      return `${name} F.C.`;
    case 'league-logo':
      return `${name} football league`;
    default:
      return name;
  }
}

/**
 * Verifies that a returned title, filename, or player name strictly contains
 * BOTH the first and last name tokens for multi-word driver/player names so
 * unrelated people or teammates are never swapped.
 */
function strictlyMatchesEntityName(candidateText: string | undefined, targetName: string): boolean {
  if (!candidateText) return false;
  const candNorm = stripDiacritics(candidateText).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const targetTokens = stripDiacritics(targetName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (targetTokens.length === 0) return false;
  if (targetTokens.length === 1) return candNorm.includes(targetTokens[0]);
  const first = targetTokens[0];
  const last = targetTokens[targetTokens.length - 1];
  return candNorm.includes(first) && candNorm.includes(last);
}

/**
 * Tier 2: Wikipedia `pageimages` API (single-call, redirect & diacritic safe).
 */
async function resolveFromWikipediaPageImages(
  rawName: string,
  asciiName: string,
  type: MediaEntityType
): Promise<{ ok: boolean; url: string | null }> {
  const queries = [buildWikipediaSearchQuery(rawName, type)];
  if (asciiName.toLowerCase() !== rawName.toLowerCase()) {
    queries.push(buildWikipediaSearchQuery(asciiName, type));
  }

  let anyOk = false;
  const targetNorm = stripDiacritics(rawName).toLowerCase().trim();

  for (const q of queries) {
    const apiUrl =
      `https://en.wikipedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(q)}&gsrlimit=4` +
      `&prop=pageimages&pithumbsize=400&piprop=thumbnail&redirects=1&format=json&origin=*`;

    const res = await fetchJsonWithStatus<{
      query?: {
        pages?: Record<string, { title?: string; index?: number; thumbnail?: { source?: string } }>;
      };
    }>(apiUrl);

    if (!res.ok) continue;
    anyOk = true;

    const pages = Object.values(res.data?.query?.pages || {}).sort(
      (a, b) => (a.index ?? 99) - (b.index ?? 99)
    );

    // Strongly prefer the page whose normalized title STRICTLY matches first + last name
    const strictMatch = pages.find((p) =>
      isUsableUrl(p.thumbnail?.source) && strictlyMatchesEntityName(p.title, rawName)
    );
    if (strictMatch?.thumbnail?.source) {
      return { ok: true, url: strictMatch.thumbnail.source };
    }
  }

  return { ok: anyOk, url: null };
}

/**
 * Tier 3: TheSportsDB Public API (uses diacritic-stripped ASCII name).
 */
async function resolveFromTheSportsDB(
  asciiName: string,
  type: MediaEntityType
): Promise<{ ok: boolean; url: string | null }> {
  const encoded = encodeURIComponent(asciiName.trim());

  if (type === 'f1-driver' || type === 'football-player') {
    const res = await fetchJsonWithStatus<{ player?: Array<Record<string, string | null>> | null }>(
      `https://www.thesportsdb.com/api/v1/json/3/searchplayers.php?p=${encoded}`
    );
    if (!res.ok) return { ok: false, url: null };
    const players = Array.isArray(res.data?.player) ? res.data.player : [];
    const targetLower = asciiName.trim().toLowerCase();
    const match = players.find((p) => {
      if (!strictlyMatchesEntityName(p.strPlayer || '', asciiName)) return false;
      const sport = (p.strSport || '').toLowerCase();
      if (type === 'f1-driver') return sport.includes('motor') || sport.includes('racing') || sport.includes('formula');
      return sport.includes('soccer') || sport.includes('football');
    });

    const candidate = match?.strCutout || match?.strThumb || match?.strRender;
    return { ok: true, url: isUsableUrl(candidate) ? candidate : null };
  }

  const res = await fetchJsonWithStatus<{ teams?: Array<Record<string, string | null>> | null }>(
    `https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=${encoded}`
  );
  if (!res.ok) return { ok: false, url: null };
  const teams = Array.isArray(res.data?.teams) ? res.data.teams : [];
  const match =
    teams.find((t) => {
      const sport = (t.strSport || '').toLowerCase();
      if (type === 'f1-team-logo' || type === 'f1-team-photo') {
        return sport.includes('motor') || sport.includes('racing') || sport.includes('formula');
      }
      return sport.includes('soccer') || sport.includes('football');
    }) || teams[0];

  if (!match) return { ok: true, url: null };
  if (type === 'football-team-photo' || type === 'f1-team-photo') {
    const photo = match.strTeamFanart1 || match.strEquipment || match.strBanner || match.strTeamFanart2;
    return { ok: true, url: isUsableUrl(photo) ? photo : null };
  }
  const logo = match.strBadge || match.strLogo;
  return { ok: true, url: isUsableUrl(logo) ? logo : null };
}

/**
 * Tier 4: Wikimedia Commons dynamic fallback for brand-new rookies without a Wikipedia infobox photo yet.
 */
async function resolveFromWikimediaCommons(
  asciiName: string,
  type: MediaEntityType
): Promise<{ ok: boolean; url: string | null }> {
  const sportTerms =
    type === 'f1-driver'
      ? 'racing OR F1 OR F2 OR F3'
      : type.startsWith('f1')
      ? 'Formula One OR F1'
      : 'football OR soccer';
  const query = `${asciiName.trim()} ${sportTerms}`;
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=3` +
    `&prop=imageinfo&iiprop=url&iiurlwidth=400&format=json&origin=*`;

  const res = await fetchJsonWithStatus<{
    query?: { pages?: Record<string, { imageinfo?: Array<{ thumburl?: string; url?: string }> }> };
  }>(url);

  if (!res.ok) return { ok: false, url: null };
  const pages = Object.values(res.data?.query?.pages || {});
  for (const p of pages) {
    const fileTitle = (p as { title?: string }).title || '';
    const img = p.imageinfo?.[0]?.thumburl || p.imageinfo?.[0]?.url;
    if (
      isUsableUrl(img) &&
      ((type !== 'f1-driver' && type !== 'football-player') ||
        strictlyMatchesEntityName(fileTitle, asciiName))
    ) {
      return { ok: true, url: img };
    }
  }
  return { ok: true, url: null };
}

/**
 * Resolves the best real photo or logo URL across 4 tiers:
 * Tier 1 (Primary API URL) -> Tier 2 (Wikipedia pageimages) -> Tier 3 (TheSportsDB) -> Tier 4 (Wikimedia Commons).
 * Never caches transient network/CORS failures as `not_found`.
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

  const rawName = (name || '').trim();
  if (!rawName || rawName.length < 2) return null;
  // Never query media APIs with a 3-letter code like "CAM" or "HIR" for drivers/players
  if (
    (type === 'f1-driver' || type === 'football-player') &&
    rawName.length <= 3 &&
    !rawName.includes(' ')
  ) {
    return null;
  }
  const asciiName = stripDiacritics(rawName);

  const cached = getCachedEntityMedia(rawName, type);
  if (cached !== undefined) {
    return cached;
  }

  const key = normalizeKey(rawName, type);
  const existingInFlight = inFlightRequests.get(key);
  if (existingInFlight) {
    return existingInFlight;
  }

  const task = (async (): Promise<string | null> => {
    try {
      // Tier 2: Wikipedia pageimages (single-call, redirect & diacritic safe)
      const wiki = await resolveFromWikipediaPageImages(rawName, asciiName, type);
      if (wiki.url) {
        const store = loadCache();
        store[key] = { url: wiki.url, cachedAtMs: Date.now(), source: 'wikipedia' };
        saveCache(store);
        return wiki.url;
      }

      // Tier 3: TheSportsDB Public API
      const sdb = await resolveFromTheSportsDB(asciiName, type);
      if (sdb.url) {
        const store = loadCache();
        store[key] = { url: sdb.url, cachedAtMs: Date.now(), source: 'thesportsdb' };
        saveCache(store);
        return sdb.url;
      }

      // Tier 4: Wikimedia Commons dynamic fallback
      const commons = await resolveFromWikimediaCommons(asciiName, type);
      if (commons.url) {
        const store = loadCache();
        store[key] = { url: commons.url, cachedAtMs: Date.now(), source: 'commons' };
        saveCache(store);
        return commons.url;
      }

      // ONLY cache `not_found` (6h TTL) if all upstream endpoints responded cleanly with no transient failures
      if (wiki.ok && sdb.ok && commons.ok) {
        const store = loadCache();
        store[key] = {
          url: NOT_FOUND_SENTINEL,
          cachedAtMs: Date.now(),
          source: 'not_found',
        };
        saveCache(store);
      }

      return null;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, task);
  return task;
}

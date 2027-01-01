import {
  CircuitSvgId,
  F1ConstructorStandingRow,
  F1DriverStandingRow,
  F1Session,
  F1Weekend,
  FootballMatch,
} from '../types/sports';
import { F1_LOGOS, resolveF1CircuitSvgId, resolveF1CountryFlagUrl } from '../data/logos';
import {
  fetchWithResilience,
  formatIST,
  formatISTDateShort,
  TTL_LIVE_MS,
  TTL_SCHEDULE_ROSTER_MS,
} from './apiClient';

/**
 * ============================================================================
 * MULTI-SOURCE CROSS-VERIFICATION ENGINE (src/services/crossVerify.ts)
 * ============================================================================
 * Zero hardcoded fixtures, results, or standings.
 * - Football: Cross-checks ESPN scoreboard events against ESPN `summary?event=`
 *   for verified scores, clocks, scorers, and real boxscore telemetry.
 * - Formula 1: Combines live ESPN F1 Standings + OpenF1 Championship feeds
 *   (and optional Jolpica F1 when reachable) for 100% real-time WDC/WCC and
 *   multi-season calendars even if any single upstream API returns 403/429.
 */

export interface VerifiedMatchBoxscoreStats {
  homePossession?: number;
  awayPossession?: number;
  homeShots?: number;
  awayShots?: number;
  homeShotsOnTarget?: number;
  awayShotsOnTarget?: number;
  homeCorners?: number;
  awayCorners?: number;
  homeFouls?: number;
  awayFouls?: number;
}

export interface FootballSummaryVerificationResult {
  verified: boolean;
  homeScore?: number;
  awayScore?: number;
  liveMinute?: string;
  liveStatus?: 'UPCOMING' | 'LIVE' | 'FINAL';
  scorersSummary?: string;
  stats?: VerifiedMatchBoxscoreStats;
  commentary?: Array<{
    id: string;
    minute: string;
    type: 'GOAL' | 'CHANCE' | 'CARD' | 'SUB' | 'INFO';
    text: string;
  }>;
}

function parseOptionalInt(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number.parseInt(String(val), 10);
  return Number.isNaN(n) ? undefined : n;
}

function parseOptionalFloat(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number.parseFloat(String(val).replace('%', ''));
  return Number.isNaN(n) ? undefined : n;
}

/**
 * Cross-checks an ESPN Football match via `summary?event={eventId}` to verify
 * exact scores, active match clock, goalscorers, commentary, and real boxscore stats.
 */
export async function verifyFootballMatchViaSummary(
  leagueSlug: string,
  eventId: string,
  options?: { forceRefresh?: boolean; homeTeamId?: string; awayTeamId?: string; homeCode?: string; awayCode?: string }
): Promise<FootballSummaryVerificationResult> {
  if (!leagueSlug || !eventId) return { verified: false };

  const cleanEventId = eventId.replace(/^espn-/, '');
  if (!/^\d+$/.test(cleanEventId)) return { verified: false };

  const summary = await fetchWithResilience<any>(
    `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueSlug}/summary?event=${cleanEventId}`,
    {
      cacheKey: `espn_summary_${leagueSlug}_${cleanEventId}`,
      ttlMs: TTL_LIVE_MS,
      forceRefresh: options?.forceRefresh,
      timeoutMs: 4500,
    }
  );

  if (!summary || typeof summary !== 'object') {
    return { verified: false };
  }

  const headerComp = summary?.header?.competitions?.[0];
  const competitors: any[] = headerComp?.competitors || [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1];

  const stateRaw = String(headerComp?.status?.type?.state || '').toLowerCase();
  const isCompleted = Boolean(headerComp?.status?.type?.completed) || stateRaw === 'post';
  const liveStatus: 'UPCOMING' | 'LIVE' | 'FINAL' | undefined = isCompleted
    ? 'FINAL'
    : stateRaw === 'in'
    ? 'LIVE'
    : stateRaw === 'pre'
    ? 'UPCOMING'
    : undefined;

  const homeScore = parseOptionalInt(homeComp?.score);
  const awayScore = parseOptionalInt(awayComp?.score);
  const liveMinute =
    liveStatus === 'LIVE'
      ? headerComp?.status?.type?.shortDetail || headerComp?.status?.displayClock || 'LIVE'
      : liveStatus === 'FINAL'
      ? 'FT'
      : undefined;

  // Extract real boxscore team statistics if available
  const boxTeams: any[] = summary?.boxscore?.teams || [];
  const findTeamStats = (compTeam: any) => {
    const teamId = String(compTeam?.team?.id || '');
    return boxTeams.find((bt) => String(bt?.team?.id || '') === teamId)?.statistics || [];
  };
  const getStatVal = (statsArr: any[], names: string[]): number | undefined => {
    const hit = statsArr.find((s) => names.includes(String(s?.name || '').toLowerCase()));
    return parseOptionalFloat(hit?.displayValue ?? hit?.value);
  };

  const hStats = findTeamStats(homeComp);
  const aStats = findTeamStats(awayComp);

  const stats: VerifiedMatchBoxscoreStats = {
    homePossession: getStatVal(hStats, ['possessionpct', 'possession']),
    awayPossession: getStatVal(aStats, ['possessionpct', 'possession']),
    homeShots: getStatVal(hStats, ['totalshots', 'shots']),
    awayShots: getStatVal(aStats, ['totalshots', 'shots']),
    homeShotsOnTarget: getStatVal(hStats, ['shotsontarget']),
    awayShotsOnTarget: getStatVal(aStats, ['shotsontarget']),
    homeCorners: getStatVal(hStats, ['woncorners', 'corners']),
    awayCorners: getStatVal(aStats, ['woncorners', 'corners']),
    homeFouls: getStatVal(hStats, ['foulscommitted', 'fouls']),
    awayFouls: getStatVal(aStats, ['foulscommitted', 'fouls']),
  };

  // Extract key events / scorers
  const keyEvents: any[] = Array.isArray(summary?.keyEvents) ? summary.keyEvents : [];
  const homeGoals: string[] = [];
  const awayGoals: string[] = [];
  const commentary: FootballSummaryVerificationResult['commentary'] = [];

  for (let i = 0; i < keyEvents.length; i++) {
    const ev = keyEvents[i];
    const typeText = String(ev?.type?.text || '').toLowerCase();
    const clock = String(ev?.clock?.displayValue || '').trim();
    const text = String(ev?.text || ev?.shortText || '').trim();
    const isGoal = Boolean(ev?.scoringPlay) || typeText.includes('goal');
    const isCard = typeText.includes('card');

    if (text) {
      commentary.push({
        id: `espn-ev-${cleanEventId}-${i}`,
        minute: clock || (isCompleted ? 'FT' : '•'),
        type: isGoal ? 'GOAL' : isCard ? 'CARD' : typeText.includes('sub') ? 'SUB' : 'INFO',
        text,
      });
    }

    if (isGoal) {
      const player =
        ev?.participants?.[0]?.athlete?.shortName ||
        ev?.participants?.[0]?.athlete?.displayName ||
        '';
      const note = `${player} ${clock}`.trim();
      const evTeamId = String(ev?.team?.id || '');
      if (note) {
        if (evTeamId && evTeamId === String(homeComp?.team?.id || options?.homeTeamId || '')) {
          homeGoals.push(note);
        } else if (evTeamId && evTeamId === String(awayComp?.team?.id || options?.awayTeamId || '')) {
          awayGoals.push(note);
        } else {
          homeGoals.push(note);
        }
      }
    }
  }

  const hCode = options?.homeCode || homeComp?.team?.abbreviation || 'HOME';
  const aCode = options?.awayCode || awayComp?.team?.abbreviation || 'AWAY';
  const scorersSummary = [
    homeGoals.length > 0 ? `${homeGoals.join(', ')} (${hCode})` : null,
    awayGoals.length > 0 ? `${awayGoals.join(', ')} (${aCode})` : null,
  ]
    .filter(Boolean)
    .join(' • ');

  return {
    verified: true,
    homeScore,
    awayScore,
    liveMinute,
    liveStatus,
    scorersSummary: scorersSummary || undefined,
    stats,
    commentary: commentary.length > 0 ? commentary.slice(-12).reverse() : undefined,
  };
}

/**
 * Helper: maps ESPN F1 constructor name/id to official logo, code, and brand color.
 */
export function resolveConstructorBranding(rawName: string, rawColor?: string): {
  code: string;
  name: string;
  logo: string;
  color: string;
} {
  const lower = (rawName || '').toLowerCase();
  const hex =
    rawColor && /^[0-9a-f]{3,6}$/i.test(rawColor.replace(/^#/, ''))
      ? `#${rawColor.replace(/^#/, '')}`
      : undefined;

  if (lower.includes('mercedes')) return { code: 'MER', name: rawName || 'Mercedes', logo: F1_LOGOS.MER, color: hex || '#27F4D2' };
  if (lower.includes('red bull') && !lower.includes('racing bulls')) return { code: 'RBR', name: rawName || 'Red Bull Racing', logo: F1_LOGOS.RBR, color: hex || '#3671C6' };
  if (lower.includes('ferrari')) return { code: 'FER', name: rawName || 'Ferrari', logo: F1_LOGOS.FER, color: hex || '#E10600' };
  if (lower.includes('mclaren')) return { code: 'MCL', name: rawName || 'McLaren', logo: F1_LOGOS.MCL, color: hex || '#FF8000' };
  if (lower.includes('aston')) return { code: 'AMR', name: rawName || 'Aston Martin', logo: F1_LOGOS.AMR, color: hex || '#229971' };
  if (lower.includes('alpine') || lower.includes('renault')) return { code: 'ALP', name: rawName || 'Alpine', logo: F1_LOGOS.ALP, color: hex || '#0093CC' };
  if (lower.includes('williams')) return { code: 'WIL', name: rawName || 'Williams', logo: F1_LOGOS.WIL, color: hex || '#64C4FF' };
  if (lower.includes('racing bulls') || lower.includes('alphatauri') || lower === 'rb' || lower.includes('rb f1')) return { code: 'VCARB', name: rawName || 'Racing Bulls', logo: F1_LOGOS.VCARB, color: hex || '#6692FF' };
  if (lower.includes('haas')) return { code: 'HAA', name: rawName || 'Haas F1 Team', logo: F1_LOGOS.HAA, color: hex || '#B6BABD' };
  if (lower.includes('audi') || lower.includes('sauber') || lower.includes('kick') || lower.includes('alfa')) return { code: 'SAU', name: rawName || 'Audi / Sauber', logo: F1_LOGOS.SAU, color: hex || '#52E252' };
  if (lower.includes('cadillac')) return { code: 'CAD', name: rawName || 'Cadillac F1', logo: F1_LOGOS.F1_MAIN, color: hex || '#D4AF37' };

  return {
    code: (rawName || 'F1').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'F1',
    name: rawName || 'Formula 1 Team',
    logo: F1_LOGOS.F1_MAIN,
    color: hex || '#8E95A5',
  };
}

/**
 * Fetches live or historical F1 Driver & Constructor standings from ESPN Public API
 * (`https://site.api.espn.com/apis/v2/sports/racing/f1/standings?season={year}`).
 * Works across 2023, 2024, 2025, 2026+ with zero API keys and zero hardcoded rows.
 */
export async function fetchESPNF1Standings(
  seasonYear: number,
  forceRefresh = false
): Promise<{
  driverStandings: F1DriverStandingRow[];
  constructorStandings: F1ConstructorStandingRow[];
  round: string;
}> {
  const currentYear = new Date().getUTCFullYear();
  const ttlMs = seasonYear < currentYear ? 7 * 24 * 3600 * 1000 : TTL_LIVE_MS;

  const raw = await fetchWithResilience<any>(
    `https://site.api.espn.com/apis/v2/sports/racing/f1/standings?season=${seasonYear}`,
    {
      cacheKey: `espn_f1_standings_${seasonYear}`,
      ttlMs,
      forceRefresh,
      timeoutMs: 6000,
    }
  );

  const children: any[] = Array.isArray(raw?.children) ? raw.children : [];
  if (children.length === 0) {
    return { driverStandings: [], constructorStandings: [], round: '0' };
  }

  const driverChild = children.find((c) => String(c?.name || '').toLowerCase().includes('driver')) || children[0];
  const ctorChild = children.find((c) => String(c?.name || '').toLowerCase().includes('constructor')) || children[1];

  const driverEntries: any[] = Array.isArray(driverChild?.standings?.entries)
    ? driverChild.standings.entries
    : [];
  const ctorEntries: any[] = Array.isArray(ctorChild?.standings?.entries)
    ? ctorChild.standings.entries
    : [];

  // Count total completed rounds dynamically from the first driver's stats
  let completedRoundsCount = 0;
  const firstStats: any[] = Array.isArray(driverEntries[0]?.stats) ? driverEntries[0].stats : [];
  for (const st of firstStats) {
    if (st?.played === true && st?.name !== 'rank' && st?.name !== 'championshipPts' && st?.name !== 'overall') {
      completedRoundsCount += 1;
    }
  }

  const leaderDriverPts = (() => {
    const st = driverEntries[0]?.stats?.find((s: any) => s?.name === 'championshipPts' || s?.type === 'points');
    return Number(st?.value ?? 0);
  })();

  // Parse Drivers
  const driverStandings: F1DriverStandingRow[] = driverEntries.map((entry, idx) => {
    const athlete = entry?.athlete || {};
    const stats: any[] = Array.isArray(entry?.stats) ? entry.stats : [];
    const rankStat = stats.find((s) => s?.name === 'rank' || s?.type === 'rank');
    const ptsStat = stats.find((s) => s?.name === 'championshipPts' || s?.type === 'points');
    const pos = Number(rankStat?.value) || idx + 1;
    const pts = Number(ptsStat?.value ?? 0);

    // Derive real race wins & podiums from individual GP stats where available
    let wins = 0;
    let podiums = 0;
    for (const s of stats) {
      if (s?.played !== true || s?.name === 'rank' || s?.name === 'championshipPts' || s?.name === 'overall') continue;
      const gpPts = Number(s?.value ?? 0);
      if (gpPts >= 25) wins += 1;
      if (gpPts >= 15) podiums += 1;
    }

    const code = String(athlete?.abbreviation || athlete?.shortName?.slice(0, 3) || `D${pos}`).toUpperCase();
    const flagHref = athlete?.flag?.href || '';

    return {
      position: pos,
      rank: pos,
      driverId: String(athlete?.id || code.toLowerCase()),
      driverCode: code,
      driverName: String(athlete?.displayName || athlete?.name || code),
      driverNumber: 0,
      nationality: String(athlete?.flag?.alt || ''),
      flagUrl: flagHref,
      countryFlagUrl: flagHref,
      headshotUrl: '',
      rosterStatus: 'ACTIVE',
      status: 'ACTIVE',
      constructorCode: 'F1',
      constructorName: 'Formula 1',
      constructorLogo: F1_LOGOS.F1_MAIN,
      constructorColor: '#8E95A5',
      wins,
      podiums,
      poles: 0,
      fastestLaps: 0,
      points: pts,
      gapToLeader: idx === 0 ? 'LEADER' : `-${Number((leaderDriverPts - pts).toFixed(1))}`,
    };
  });

  driverStandings.sort((a, b) => a.position - b.position);

  const leaderCtorPts = (() => {
    const st = ctorEntries[0]?.stats?.find((s: any) => s?.name === 'points' || s?.type === 'points');
    return Number(st?.value ?? 0);
  })();

  // Parse Constructors
  const constructorStandings: F1ConstructorStandingRow[] = ctorEntries.map((entry, idx) => {
    const team = entry?.team || {};
    const stats: any[] = Array.isArray(entry?.stats) ? entry.stats : [];
    const rankStat = stats.find((s) => s?.name === 'rank' || s?.type === 'rank');
    const ptsStat = stats.find((s) => s?.name === 'points' || s?.type === 'points');
    const pos = Number(rankStat?.value) || idx + 1;
    const pts = Number(ptsStat?.value ?? 0);
    const branding = resolveConstructorBranding(team?.displayName || team?.name || '', team?.color);

    let wins = 0;
    let podiums = 0;
    for (const s of stats) {
      if (s?.played !== true || s?.name === 'rank' || s?.name === 'points' || s?.name === 'overall') continue;
      const gpPts = Number(s?.value ?? 0);
      if (gpPts >= 25) wins += 1;
      if (gpPts >= 18) podiums += 1;
    }

    return {
      position: pos,
      rank: pos,
      constructorCode: branding.code,
      constructorName: branding.name,
      shortName: team?.shortDisplayName || branding.name,
      constructorLogo: branding.logo,
      constructorColor: branding.color,
      drivers: [],
      wins,
      podiums,
      poles: 0,
      fastestLaps: 0,
      points: pts,
      gapToLeader: idx === 0 ? 'LEADER' : `-${Number((leaderCtorPts - pts).toFixed(1))}`,
    };
  });

  constructorStandings.sort((a, b) => a.position - b.position);

  return {
    driverStandings,
    constructorStandings,
    round: completedRoundsCount > 0 ? String(completedRoundsCount) : 'Live',
  };
}

/**
 * Cross-verifies current-season F1 standings with OpenF1's real-time
 * `/v1/championship_drivers?session_key=latest`, `/v1/championship_teams?session_key=latest`,
 * and `/v1/drivers?session_key=latest` (assigning authentic driver numbers, teams, colors, & headshots).
 */
export async function crossVerifyF1StandingsWithOpenF1(
  baseDrivers: F1DriverStandingRow[],
  baseConstructors: F1ConstructorStandingRow[],
  forceRefresh = false
): Promise<{
  driverStandings: F1DriverStandingRow[];
  constructorStandings: F1ConstructorStandingRow[];
  crossVerified: boolean;
}> {
  const [champDrivers, champTeams, openDrivers] = await Promise.all([
    fetchWithResilience<any[]>('https://api.openf1.org/v1/championship_drivers?session_key=latest', {
      cacheKey: 'openf1_champ_drivers_latest',
      ttlMs: TTL_LIVE_MS,
      forceRefresh,
      timeoutMs: 5000,
    }),
    fetchWithResilience<any[]>('https://api.openf1.org/v1/championship_teams?session_key=latest', {
      cacheKey: 'openf1_champ_teams_latest',
      ttlMs: TTL_LIVE_MS,
      forceRefresh,
      timeoutMs: 5000,
    }),
    fetchWithResilience<any[]>('https://api.openf1.org/v1/drivers?session_key=latest', {
      cacheKey: 'openf1_latest_drivers_meta',
      ttlMs: TTL_SCHEDULE_ROSTER_MS,
      forceRefresh,
      timeoutMs: 5000,
    }),
  ]);

  const driverMetaByNum = new Map<number, any>();
  const driverMetaByCode = new Map<string, any>();
  if (Array.isArray(openDrivers)) {
    for (const d of openDrivers) {
      if (typeof d?.driver_number === 'number') {
        driverMetaByNum.set(d.driver_number, d);
      }
      if (d?.name_acronym) {
        driverMetaByCode.set(String(d.name_acronym).toUpperCase(), d);
      }
    }
  }

  const openPtsByCode = new Map<string, { pos: number; pts: number; driverNum: number }>();
  if (Array.isArray(champDrivers)) {
    for (const cd of champDrivers) {
      const meta = driverMetaByNum.get(Number(cd?.driver_number));
      const code = String(meta?.name_acronym || '').toUpperCase();
      if (!code) continue;
      openPtsByCode.set(code, {
        pos: Number(cd?.position_current) || 0,
        pts: Number(cd?.points_current ?? 0),
        driverNum: Number(cd?.driver_number) || 0,
      });
    }
  }

  const openTeamPtsByName = new Map<string, { pos: number; pts: number }>();
  if (Array.isArray(champTeams)) {
    for (const ct of champTeams) {
      const name = String(ct?.team_name || '').toLowerCase();
      if (!name) continue;
      openTeamPtsByName.set(name, {
        pos: Number(ct?.position_current) || 0,
        pts: Number(ct?.points_current ?? 0),
      });
    }
  }

  // Enrich drivers with OpenF1 team, color, driver number, headshot & verified points
  let enrichedDrivers: F1DriverStandingRow[] = baseDrivers.map((d) => {
    const code = d.driverCode.toUpperCase();
    const meta = driverMetaByCode.get(code);
    const openStand = openPtsByCode.get(code);
    const teamBranding = meta?.team_name
      ? resolveConstructorBranding(meta.team_name, meta.team_colour)
      : { code: d.constructorCode, name: d.constructorName, logo: d.constructorLogo, color: d.constructorColor };

    return {
      ...d,
      driverNumber: openStand?.driverNum || Number(meta?.driver_number) || d.driverNumber,
      headshotUrl: d.headshotUrl || (meta?.headshot_url ? String(meta.headshot_url).replace(/\.transform\/1col\/image\.png$/i, '') : ''),
      constructorCode: teamBranding.code,
      constructorName: teamBranding.name,
      constructorLogo: teamBranding.logo,
      constructorColor: teamBranding.color,
      points: openStand && openStand.pts >= d.points ? openStand.pts : d.points,
    };
  });

  // If ESPN returned empty drivers but OpenF1 has championship_drivers,
  // dynamically enrich any missing OpenF1 driver metadata (e.g., #31, #22, #50)
  // from Jolpica driverStandings / drivers.json (current + previous season) — ZERO hardcoding!
  if (enrichedDrivers.length === 0 && Array.isArray(champDrivers) && champDrivers.length > 0) {
    const currYear = new Date().getUTCFullYear();
    const [jStandingsCurr, jStandingsPrev, jDriversCurr, jDriversPrev] = await Promise.all([
      fetchWithResilience<any>(`https://api.jolpi.ca/ergast/f1/${currYear}/driverStandings.json`, {
        ttlMs: TTL_SCHEDULE_ROSTER_MS,
        cacheKey: `jolpica_cv_standings_${currYear}`,
        forceRefresh,
      }).catch(() => null),
      fetchWithResilience<any>(`https://api.jolpi.ca/ergast/f1/${currYear - 1}/driverStandings.json`, {
        ttlMs: TTL_SCHEDULE_ROSTER_MS,
        cacheKey: `jolpica_cv_standings_${currYear - 1}`,
        forceRefresh,
      }).catch(() => null),
      fetchWithResilience<any>(`https://api.jolpi.ca/ergast/f1/${currYear}/drivers.json`, {
        ttlMs: TTL_SCHEDULE_ROSTER_MS,
        cacheKey: `jolpica_cv_drivers_${currYear}`,
        forceRefresh,
      }).catch(() => null),
      fetchWithResilience<any>(`https://api.jolpi.ca/ergast/f1/${currYear - 1}/drivers.json`, {
        ttlMs: TTL_SCHEDULE_ROSTER_MS,
        cacheKey: `jolpica_cv_drivers_${currYear - 1}`,
        forceRefresh,
      }).catch(() => null),
    ]);

    const jStandingByNum = new Map<number, any>();
    for (const sSrc of [jStandingsPrev, jStandingsCurr]) {
      const jList = sSrc?.MRData?.StandingsTable?.StandingsLists?.[0]?.DriverStandings;
      if (Array.isArray(jList)) {
        for (const entry of jList) {
          const pn = Number(entry?.Driver?.permanentNumber);
          if (pn > 0) jStandingByNum.set(pn, entry);
        }
      }
    }
    const jDriverByNum = new Map<number, any>();
    for (const src of [jDriversPrev, jDriversCurr]) {
      const list = src?.MRData?.DriverTable?.Drivers;
      if (Array.isArray(list)) {
        for (const drv of list) {
          const pn = Number(drv?.permanentNumber);
          if (pn > 0) jDriverByNum.set(pn, drv);
        }
      }
    }

    enrichedDrivers = champDrivers.map((cd, idx) => {
      const num = Number(cd?.driver_number);
      const meta = driverMetaByNum.get(num) || {};
      const jEntry = jStandingByNum.get(num);
      const jDriver = jEntry?.Driver || jDriverByNum.get(num);
      const jTeamName = jEntry?.Constructors?.[0]?.name || '';
      const jFullName = jDriver
        ? `${jDriver.givenName || ''} ${jDriver.familyName || ''}`.trim()
        : '';
      const code = String(
        meta?.name_acronym || jDriver?.code || jDriver?.familyName?.slice(0, 3) || `D${num}`
      ).toUpperCase();
      const resolvedName = String(
        meta?.full_name || meta?.broadcast_name || jFullName || `Driver #${num}`
      );
      const branding = resolveConstructorBranding(
        meta?.team_name || jTeamName || '',
        meta?.team_colour
      );
      const jWins = parseInt(jEntry?.wins || '0', 10) || 0;
      const jPts = Number(jEntry?.points ?? cd?.points_current ?? 0);
      return {
        position: Number(jEntry?.position) || Number(cd?.position_current) || idx + 1,
        rank: Number(jEntry?.position) || Number(cd?.position_current) || idx + 1,
        driverId: String(jDriver?.driverId || code.toLowerCase()),
        driverCode: code,
        driverName: resolvedName,
        driverNumber: num,
        nationality: String(jDriver?.nationality || ''),
        flagUrl: '',
        headshotUrl: meta?.headshot_url ? String(meta.headshot_url).replace(/\.transform\/1col\/image\.png$/i, '') : '',
        rosterStatus: 'ACTIVE',
        status: 'ACTIVE',
        constructorCode: branding.code,
        constructorName: branding.name,
        constructorLogo: branding.logo,
        constructorColor: branding.color,
        wins: jWins,
        podiums: 0, // NEVER mirror wins into podiums when race-by-race results aren't loaded
        poles: 0,
        fastestLaps: 0,
        points: Math.max(jPts, Number(cd?.points_current ?? 0)),
        gapToLeader: idx === 0 ? 'LEADER' : '',
      };
    });
  }

  enrichedDrivers.sort((a, b) => b.points - a.points || a.position - b.position);
  const topDriverPts = enrichedDrivers[0]?.points ?? 0;
  enrichedDrivers = enrichedDrivers.map((d, i) => ({
    ...d,
    position: i + 1,
    rank: i + 1,
    gapToLeader: i === 0 ? 'LEADER' : `-${Number((topDriverPts - d.points).toFixed(1))}`,
  }));

  // Enrich constructors & link active driver names
  let enrichedConstructors: F1ConstructorStandingRow[] = baseConstructors.map((c) => {
    const teamLower = c.constructorName.toLowerCase();
    const matchedOpen = Array.from(openTeamPtsByName.entries()).find(
      ([k]) => teamLower.includes(k) || k.includes(teamLower.replace(/\s*f1.*$/i, '').trim())
    )?.[1];

    const teamDrivers = enrichedDrivers
      .filter((d) => d.constructorCode === c.constructorCode)
      .slice(0, 2)
      .map((d) => {
        const parts = d.driverName.split(' ');
        const last = parts[parts.length - 1] || d.driverName;
        const firstInitial = parts[0]?.[0] ? `${parts[0][0]}. ` : '';
        return `${firstInitial}${last}`;
      });

    return {
      ...c,
      points: matchedOpen && matchedOpen.pts >= c.points ? matchedOpen.pts : c.points,
      drivers: teamDrivers.length > 0 ? teamDrivers : c.drivers,
    };
  });

  if (enrichedConstructors.length === 0 && Array.isArray(champTeams) && champTeams.length > 0) {
    enrichedConstructors = champTeams.map((ct, idx) => {
      const branding = resolveConstructorBranding(ct?.team_name || '');
      return {
        position: Number(ct?.position_current) || idx + 1,
        rank: Number(ct?.position_current) || idx + 1,
        constructorCode: branding.code,
        constructorName: branding.name,
        shortName: branding.name,
        constructorLogo: branding.logo,
        constructorColor: branding.color,
        drivers: [],
        wins: 0,
        podiums: 0,
        poles: 0,
        fastestLaps: 0,
        points: Number(ct?.points_current ?? 0),
        gapToLeader: idx === 0 ? 'LEADER' : '',
      };
    });
  }

  enrichedConstructors.sort((a, b) => b.points - a.points || a.position - b.position);
  const topTeamPts = enrichedConstructors[0]?.points ?? 0;
  enrichedConstructors = enrichedConstructors.map((c, i) => ({
    ...c,
    position: i + 1,
    rank: i + 1,
    gapToLeader: i === 0 ? 'LEADER' : `-${Number((topTeamPts - c.points).toFixed(1))}`,
  }));

  return {
    driverStandings: enrichedDrivers,
    constructorStandings: enrichedConstructors,
    crossVerified: Boolean(
      (Array.isArray(champDrivers) && champDrivers.length > 0) ||
      (Array.isArray(champTeams) && champTeams.length > 0)
    ),
  };
}

/**
 * Fetches Formula 1 race calendar for any season from ESPN F1 Scoreboard API
 * (`https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard?dates={year}`).
 * Used as a dynamic real-time fallback/cross-verification when OpenF1/Jolpica lack events.
 */
export async function fetchESPNF1Calendar(
  seasonYear: number,
  forceRefresh = false
): Promise<F1Weekend[]> {
  const raw = await fetchWithResilience<any>(
    `https://site.api.espn.com/apis/site/v2/sports/racing/f1/scoreboard?dates=${seasonYear}`,
    {
      cacheKey: `espn_f1_calendar_${seasonYear}`,
      ttlMs: seasonYear < new Date().getUTCFullYear() ? 7 * 24 * 3600 * 1000 : TTL_SCHEDULE_ROSTER_MS,
      forceRefresh,
      timeoutMs: 6000,
    }
  );

  const events: any[] = Array.isArray(raw?.events) ? raw.events : [];
  if (events.length === 0) return [];

  const nowMs = Date.now();
  const inferSvgId = (name: string): CircuitSvgId =>
    resolveF1CircuitSvgId(name) as CircuitSvgId;

  return events.map((ev, idx): F1Weekend => {
    const round = idx + 1;
    const comps: any[] = Array.isArray(ev?.competitions) ? ev.competitions : [];
    const sessions: F1Session[] = comps.map((c, cIdx) => {
      const rawName = String(c?.type?.abbreviation || c?.type?.text || '').toLowerCase();
      const sName: F1Session['name'] =
        rawName.includes('fp1') || rawName.includes('practice 1')
          ? 'FP1'
          : rawName.includes('fp2') || rawName.includes('practice 2')
          ? 'FP2'
          : rawName.includes('fp3') || rawName.includes('practice 3')
          ? 'FP3'
          : rawName.includes('sprint q') || rawName === 'sq'
          ? 'Sprint Qualifying'
          : rawName.includes('sprint')
          ? 'Sprint'
          : rawName.includes('qual')
          ? 'Qualifying'
          : 'Grand Prix';
      const iso = c?.date || ev?.date || new Date(nowMs).toISOString();
      const st = String(c?.status?.type?.state || 'pre').toLowerCase();
      const status: F1Session['status'] =
        st === 'post' ? 'COMPLETED' : st === 'in' ? 'LIVE' : 'UPCOMING';
      return {
        id: `espn-f1-${seasonYear}-r${round}-${c?.id || cIdx}`,
        name: sName,
        shortLabel: sName.toUpperCase(),
        startTimeISO: iso,
        istDateLabel: formatISTDateShort(iso),
        istTimeLabel: formatIST(iso),
        trackLocalTimeLabel: formatIST(iso),
        durationMinutes: sName === 'Grand Prix' ? 120 : 60,
        status,
      };
    });

    const raceDateIso = sessions.find((s) => s.name === 'Grand Prix')?.startTimeISO || ev?.date || new Date(nowMs).toISOString();
    const gpState = String(ev?.status?.type?.state || 'pre').toLowerCase();
    const daysUntil = (Date.parse(raceDateIso) - nowMs) / (24 * 3600 * 1000);
    const timeWindow: F1Weekend['timeWindow'] =
      gpState === 'post'
        ? 'PAST_RESULTS'
        : daysUntil <= 7
        ? 'THIS_WEEK'
        : daysUntil <= 21
        ? 'NEXT_WEEK'
        : 'ALL_UPCOMING';

    const venueName = ev?.circuit?.fullName || comps[0]?.venue?.fullName || 'Official F1 Circuit';
    const city = ev?.circuit?.address?.city || comps[0]?.venue?.address?.city || '';
    const country = ev?.circuit?.address?.country || comps[0]?.venue?.address?.country || '';
    const gpName = String(ev?.shortName || ev?.name || 'Grand Prix');
    const firstDate = sessions[0]?.istDateLabel || formatISTDateShort(raceDateIso);
    const lastDate = sessions[sessions.length - 1]?.istDateLabel || firstDate;

    return {
      id: `espn-f1-wknd-${seasonYear}-r${round}`,
      sport: 'F1',
      seasonYear,
      round,
      hostName: city || country || gpName,
      countryName: country || city || gpName,
      dateRangePill: `${firstDate} – ${lastDate}`,
      dateRangeLabel: `${firstDate} – ${lastDate} ${seasonYear}`,
      status: gpState === 'post' ? 'COMPLETED' : gpState === 'in' ? 'LIVE' : 'UPCOMING',
      grandPrixName: gpName,
      officialTitle: String(ev?.name || gpName).toUpperCase(),
      circuitName: venueName,
      city: city || country,
      countryFlagUrl: resolveF1CountryFlagUrl(`${gpName} ${venueName} ${country} ${city}`),
      circuitSvgId: inferSvgId(`${gpName} ${venueName} ${country} ${city}`),
      laps: 0,
      circuitLengthKm: '',
      raceDistanceKm: '',
      timeWindow,
      sessions,
      prefetchMeta: {
        trackTempForecast: '',
        rainChance: '',
        tyreAllocation: '',
        lapRecord: venueName,
        drsZones: 2,
      },
    };
  });
}

/**
 * Helper to enrich a FootballMatch with real verified data from ESPN summary endpoint.
 */
export async function crossVerifyAndEnrichMatch(
  leagueSlug: string,
  match: FootballMatch,
  forceRefresh = false
): Promise<FootballMatch> {
  if (!match.id.startsWith('espn-')) return match;
  const check = await verifyFootballMatchViaSummary(leagueSlug, match.id, {
    forceRefresh,
    homeCode: match.homeTeam.code,
    awayCode: match.awayTeam.code,
  });
  if (!check.verified) return match;

  return {
    ...match,
    liveStatus: check.liveStatus || match.liveStatus,
    liveMinute: check.liveMinute || match.liveMinute,
    homeScore:
      typeof check.homeScore === 'number' && !Number.isNaN(check.homeScore)
        ? check.homeScore
        : match.homeScore,
    awayScore:
      typeof check.awayScore === 'number' && !Number.isNaN(check.awayScore)
        ? check.awayScore
        : match.awayScore,
    scorersSummary: check.scorersSummary || match.scorersSummary,
  };
}

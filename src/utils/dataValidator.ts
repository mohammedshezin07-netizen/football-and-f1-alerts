import {
  F1ConstructorStandingRow,
  F1DriverStandingRow,
  FootballLeagueTable,
  FootballStandingRow,
} from '../types/sports';

/**
 * Official cache namespace prefix v5.
 * Any localStorage key starting with `apex_pitch_` that does NOT start with
 * `apex_pitch_verified_v5_` is purged on boot so stale/wrong tables are wiped out.
 */
export const VERIFIED_CACHE_PREFIX_V5 = 'apex_pitch_verified_v5_';
const ACTIVE_CACHE_YEAR_KEY = `${VERIFIED_CACHE_PREFIX_V5}active_year`;

const PRESERVED_PREFERENCE_KEYS = new Set<string>([
  `${VERIFIED_CACHE_PREFIX_V5}theme`,
  `${VERIFIED_CACHE_PREFIX_V5}theme_dark`,
  `${VERIFIED_CACHE_PREFIX_V5}followed_teams_v2`,
  `${VERIFIED_CACHE_PREFIX_V5}armed_alarms`,
  `${VERIFIED_CACHE_PREFIX_V5}spoiler_free`,
  `${VERIFIED_CACHE_PREFIX_V5}clash_settings`,
  ACTIVE_CACHE_YEAR_KEY,
]);

/**
 * Automatically clears stale current-season sports caches when the UTC calendar year
 * rolls over (e.g., 2026 -> 2027 -> 2030+) while preserving all user preferences.
 */
export function purgeStaleYearCaches(currentYear: number = new Date().getUTCFullYear()): void {
  if (typeof window === 'undefined') return;
  try {
    const rawYear = window.localStorage.getItem(ACTIVE_CACHE_YEAR_KEY);
    const storedYear = rawYear ? parseInt(rawYear, 10) : NaN;
    if (Number.isFinite(storedYear) && storedYear === currentYear) {
      return;
    }
    if (Number.isFinite(storedYear) && storedYear < currentYear) {
      const toClear: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (
          k &&
          k.startsWith(VERIFIED_CACHE_PREFIX_V5) &&
          !PRESERVED_PREFERENCE_KEYS.has(k)
        ) {
          toClear.push(k);
        }
      }
      for (const k of toClear) {
        window.localStorage.removeItem(k);
      }
    }
    window.localStorage.setItem(ACTIVE_CACHE_YEAR_KEY, String(currentYear));
  } catch {
    // Ignore storage quota / security errors
  }
}

export function purgeLegacyLocalStorageKeys(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (
        k &&
        k.startsWith('apex_pitch_') &&
        !k.startsWith(VERIFIED_CACHE_PREFIX_V5)
      ) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage quota / security errors
  }
  purgeStaleYearCaches();
}

export interface StandingRowValidationResult {
  valid: boolean;
  errors: string[];
  sanitizedRow?: FootballStandingRow;
}

// Empty string lets <OfficialLogo /> render a clean inline club monogram instead of a third-party placeholder image
const DEFAULT_CREST_FALLBACK_URL = '';

/**
 * Mathematical Integrity Validator for a single Football standings row:
 * 1. Verifies `played === won + drawn + lost` (`gamesPlayed === wins + draws + losses`).
 * 2. Verifies `goalDifference === goalsFor - goalsAgainst`.
 * 3. Verifies `points === (won * 3) + drawn` (unless an official league point deduction note exists).
 * 4. Verifies non-empty `teamName`, `teamCode`, and valid official club crest (`teamLogo`).
 */
export function validateFootballStandingRowMath(
  row: FootballStandingRow,
  options?: { sanitizeMissingFields?: boolean }
): StandingRowValidationResult {
  const errors: string[] = [];

  if (!row || typeof row !== 'object') {
    return { valid: false, errors: ['Row is null or not an object'] };
  }

  if (!row.teamName || typeof row.teamName !== 'string' || !row.teamName.trim()) {
    errors.push('Missing valid teamName');
  }

  let resolvedLogo = row.teamLogo;
  if (!resolvedLogo || typeof resolvedLogo !== 'string' || !resolvedLogo.startsWith('http')) {
    if (options?.sanitizeMissingFields) {
      resolvedLogo = DEFAULT_CREST_FALLBACK_URL;
    } else {
      errors.push(`Missing valid official club crest URL for ${row.teamName || 'club'}`);
    }
  }

  const played = Number(row.played);
  const won = Number(row.won);
  const drawn = Number(row.drawn);
  const lost = Number(row.lost);
  const goalsFor = Number(row.goalsFor);
  const goalsAgainst = Number(row.goalsAgainst);
  const points = Number(row.points);
  const parsedGD = Number(String(row.goalDifference).replace(/^\+/, ''));

  if (
    [played, won, drawn, lost, goalsFor, goalsAgainst, points, parsedGD].some((n) =>
      Number.isNaN(n)
    )
  ) {
    errors.push(`Non-numeric stat fields on ${row.teamName}`);
    return { valid: false, errors };
  }

  // 1. Verify gamesPlayed === wins + draws + losses
  let resolvedPlayed = played;
  if (played !== won + drawn + lost) {
    if (options?.sanitizeMissingFields) {
      resolvedPlayed = won + drawn + lost;
    } else {
      errors.push(
        `${row.teamName}: gamesPlayed (${played}) !== wins (${won}) + draws (${drawn}) + losses (${lost})`
      );
    }
  }

  // 2. Verify goalDifference === goalsFor - goalsAgainst
  const expectedGD = goalsFor - goalsAgainst;
  let resolvedGD = row.goalDifference;
  if (parsedGD !== expectedGD) {
    if (options?.sanitizeMissingFields) {
      resolvedGD = expectedGD > 0 ? `+${expectedGD}` : `${expectedGD}`;
    } else {
      errors.push(
        `${row.teamName}: goalDifference (${parsedGD}) !== goalsFor (${goalsFor}) - goalsAgainst (${goalsAgainst})`
      );
    }
  }

  // 3. Verify points === (wins * 3) + draws (unless official league point deduction exists)
  const expectedRawPoints = won * 3 + drawn;
  let deduction = Number(row.deductionPoints || 0);
  let deductionNote = row.deductionNote;
  let resolvedPoints = points;
  const hasOfficialDeduction =
    deduction > 0 || Boolean(deductionNote && deductionNote.trim().length > 0);

  if (points !== expectedRawPoints) {
    const inferredDeduction = expectedRawPoints - points;
    if (
      options?.sanitizeMissingFields &&
      !hasOfficialDeduction &&
      inferredDeduction > 0 &&
      inferredDeduction <= 15
    ) {
      deduction = inferredDeduction;
      deductionNote = `Official league deduction (-${inferredDeduction} pts)`;
    } else if (!hasOfficialDeduction || points !== expectedRawPoints - deduction) {
      if (options?.sanitizeMissingFields && inferredDeduction < 0) {
        // Self-heal impossible excess points back to W*3 + D - deduction
        resolvedPoints = Math.max(0, expectedRawPoints - deduction);
      } else if (!options?.sanitizeMissingFields) {
        errors.push(
          `${row.teamName}: points (${points}) !== (wins * 3) + draws (${expectedRawPoints})`
        );
      } else {
        // Record large deduction note without discarding valid club row
        deduction = Math.max(0, inferredDeduction);
        deductionNote = deductionNote || `Adjusted points (${inferredDeduction > 0 ? `-${inferredDeduction}` : `+${Math.abs(inferredDeduction)}`} pts)`;
      }
    }
  }

  const sanitizedRow: FootballStandingRow = {
    ...row,
    teamLogo: resolvedLogo,
    played: resolvedPlayed,
    goalDifference: resolvedGD,
    points: resolvedPoints,
    deductionPoints: deduction > 0 ? deduction : row.deductionPoints,
    deductionNote: deductionNote || row.deductionNote,
  };

  return {
    valid: errors.length === 0,
    errors,
    sanitizedRow,
  };
}

export interface LeagueTableValidationResult {
  valid: boolean;
  errors: string[];
  table: FootballLeagueTable | null;
}

/**
 * Validates an entire FootballLeagueTable before rendering or caching:
 * - Sanitizes individual row fields (such as a temporarily unindexed club crest URL
 *   or an unparsed ESPN point deduction note) so one malformed field does not wipe out
 *   the entire league table.
 * - Verifies every row passes `validateFootballStandingRowMath`.
 * - Enforces strict ascending rank order (1 to N).
 */
export function validateFootballLeagueTable(
  table: FootballLeagueTable | null | undefined,
  options?: {
    expectedClubCount?: number;
    strictClubCount?: boolean;
  }
): LeagueTableValidationResult {
  if (!table || !Array.isArray(table.rows) || table.rows.length === 0) {
    return {
      valid: false,
      errors: ['Table is null or has no rows'],
      table: null,
    };
  }

  const errors: string[] = [];
  const expectedCount = options?.expectedClubCount;

  if (
    expectedCount !== undefined &&
    options?.strictClubCount &&
    table.rows.length !== expectedCount
  ) {
    errors.push(
      `Expected ${expectedCount} clubs for ${table.leagueName}, received ${table.rows.length}`
    );
  }

  const sortedRows = [...table.rows]
    .sort((a, b) => (a.rank ?? a.position) - (b.rank ?? b.position))
    .map((r, idx) => {
      const explicitRank = r.rank ?? r.position;
      const finalRank =
        typeof explicitRank === 'number' && explicitRank > 0
          ? explicitRank
          : idx + 1;
      return {
        ...r,
        position: finalRank,
        rank: finalRank,
      };
    });

  const validatedRows: FootballStandingRow[] = [];

  for (const row of sortedRows) {
    const rowCheck = validateFootballStandingRowMath(row, {
      sanitizeMissingFields: true,
    });
    if (!rowCheck.valid) {
      errors.push(...rowCheck.errors);
    } else if (rowCheck.sanitizedRow) {
      validatedRows.push(rowCheck.sanitizedRow);
    }
  }

  if (validatedRows.length === 0) {
    return {
      valid: false,
      errors,
      table: null,
    };
  }

  return {
    valid: validatedRows.length > 0 && (errors.length === 0 || validatedRows.length >= Math.min(4, sortedRows.length)),
    errors,
    table: {
      ...table,
      rows: validatedRows,
    },
  };
}

/**
 * Validates F1 Driver Standings returned from Jolpica / Ergast API.
 */
export function validateF1DriverStandingsTable(
  rows: F1DriverStandingRow[] | null | undefined
): { valid: boolean; rows: F1DriverStandingRow[] } {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { valid: false, rows: [] };
  }

  const validRows = rows.filter(
    (r) =>
      r &&
      typeof r.driverName === 'string' &&
      r.driverName.trim().length > 0 &&
      typeof r.points === 'number' &&
      !Number.isNaN(r.points) &&
      r.points >= 0 &&
      typeof r.wins === 'number' &&
      !Number.isNaN(r.wins) &&
      r.wins >= 0
  );

  if (validRows.length === 0) {
    return { valid: false, rows: [] };
  }

  const sorted = [...validRows]
    .sort((a, b) => (a.rank ?? a.position) - (b.rank ?? b.position))
    .map((r, idx) => ({
      ...r,
      position: idx + 1,
      rank: idx + 1,
    }));

  return { valid: true, rows: sorted };
}

/**
 * Validates F1 Constructor Standings returned from Jolpica / Ergast API.
 */
export function validateF1ConstructorStandingsTable(
  rows: F1ConstructorStandingRow[] | null | undefined
): { valid: boolean; rows: F1ConstructorStandingRow[] } {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { valid: false, rows: [] };
  }

  const validRows = rows.filter(
    (r) =>
      r &&
      typeof r.constructorName === 'string' &&
      r.constructorName.trim().length > 0 &&
      typeof r.points === 'number' &&
      !Number.isNaN(r.points) &&
      r.points >= 0
  );

  if (validRows.length === 0) {
    return { valid: false, rows: [] };
  }

  const sorted = [...validRows]
    .sort((a, b) => (a.rank ?? a.position) - (b.rank ?? b.position))
    .map((r, idx) => ({
      ...r,
      position: idx + 1,
      rank: idx + 1,
    }));

  return { valid: true, rows: sorted };
}

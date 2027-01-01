import {
  ArchiveItem,
  ArmedAlarm,
  ClashDetectorSettings,
  ClashFilterMode,
  ClashPair,
  F1Session,
  F1Weekend,
  FootballMatch,
  PrefetchCacheEntry,
  SportFilter,
  TimeWindow,
} from '../types/sports';
import { F1_LOGOS } from '../data/logos';
import { toStrictUTCDate } from '../services/apiClient';
import { fuzzyScore, matchesFuzzy, rankFuzzyItems } from './fuzzySearch';

/**
 * Formats an ISO UTC timestamp into a 12-hour IST time string (e.g., "10:30 PM IST" or "01:30 AM IST")
 * using Intl.DateTimeFormat with timeZone: 'Asia/Kolkata'.
 */
export function formatISOToIST12Hour(isoString: string): string {
  const dateObj = toStrictUTCDate(isoString);
  if (Number.isNaN(dateObj.getTime())) return 'TBD';

  const parts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(dateObj);

  const hour = (parts.find((p) => p.type === 'hour')?.value ?? '12').padStart(2, '0');
  const minute = (parts.find((p) => p.type === 'minute')?.value ?? '00').padStart(2, '0');
  const dayPeriodRaw = parts.find((p) => p.type === 'dayPeriod')?.value ?? 'PM';
  const period = dayPeriodRaw.toUpperCase().includes('P') ? 'PM' : 'AM';
  return `${hour}:${minute} ${period} IST`;
}

export const formatISOTo12HourIST = formatISOToIST12Hour;

/**
 * Formats an ISO UTC timestamp into an IST Date Label (e.g., "SUN, 08 NOV")
 * using Intl.DateTimeFormat with timeZone: 'Asia/Kolkata'.
 */
export function formatISOToISTDateLabel(isoString: string): string {
  const dateObj = toStrictUTCDate(isoString);
  if (Number.isNaN(dateObj.getTime())) return 'TBD';

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).formatToParts(dateObj);

  const dayName = (parts.find((p) => p.type === 'weekday')?.value ?? '').toUpperCase();
  const dayNum = (parts.find((p) => p.type === 'day')?.value ?? '01').padStart(2, '0');
  const monthName = (parts.find((p) => p.type === 'month')?.value ?? '').toUpperCase();
  return dayName && monthName ? `${dayName}, ${dayNum} ${monthName}` : `${dayNum} ${monthName}`.trim();
}

/**
 * Converts any "HH:MM TZ" 24-hour label into 12-hour format "HH:MM AM/PM TZ" if not already 12-hour.
 * Preserves "TBD" when kickoff time is not yet declared by the league and normalizes 24:00 midnight rollover.
 */
export function ensure12HourTimeLabel(label: string): string {
  if (!label || /\bTBD\b|NOT DECLARED/i.test(label)) return 'TBD';
  if (/AM|PM/i.test(label)) return label;
  const match = label.match(/(\d{1,2}):(\d{2})\s*(.*)/);
  if (!match) return label;
  const rawH24 = parseInt(match[1], 10);
  const h24 = rawH24 >= 24 ? rawH24 % 24 : rawH24;
  const mins = match[2];
  const suffix = match[3] ? ` ${match[3].trim()}` : '';
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mins} ${period}${suffix}`;
}

/**
 * Detects time overlaps in IST between Football matches and Formula 1 sessions.
 * Supports adjustable ClashFilterMode & ClashDetectorSettings:
 * - 'MCI_SAN_ONLY': Only detect clashes if Manchester City (MCI) or Santos FC (SAN) matches collide with F1
 * - 'FOLLOWED_ONLY': Detect clashes for user-followed Football clubs colliding with F1
 * - 'CUSTOM_TEAMS': Detect clashes for custom selected club codes colliding with F1
 * - 'ALL_MATCHES': Detect clashes for all Football matches colliding with F1
 * - keySessionsOnly: Only check Qualifying, Sprint, and Grand Prix Race sessions
 * - bufferMinutes: Pre/post broadcast buffer in minutes (0, 15, or 30)
 * - dismissedClashIds: Clash IDs hidden by the user
 */
export function detectScheduleClashes(
  matches: FootballMatch[],
  weekends: F1Weekend[],
  followedTeamCodes?: string[],
  clashFilterMode: ClashFilterMode = 'FOLLOWED_ONLY',
  customClashTeamCodes?: string[],
  clashSettings?: ClashDetectorSettings
): ClashPair[] {
  if (clashSettings && !clashSettings.enabled) {
    return [];
  }

  const effectiveMode = clashSettings?.filterMode ?? clashFilterMode;
  const clashTypeMode = clashSettings?.clashTypeMode ?? 'ALL_CLASHES';
  const effectiveCustomTeams =
    clashSettings?.customTeamCodes ?? customClashTeamCodes;
  const keySessionsOnly = Boolean(clashSettings?.keySessionsOnly);
  const bufferMs = Math.max(0, clashSettings?.bufferMinutes ?? 0) * 60 * 1000;
  const dismissedIds = new Set(clashSettings?.dismissedClashIds ?? []);

  const activeClubFilter: string[] | null = (() => {
    if (effectiveMode === 'MCI_SAN_ONLY') {
      return ['MCI', 'SAN', 'KBFC'];
    }
    if (effectiveMode === 'CUSTOM_TEAMS') {
      return effectiveCustomTeams && effectiveCustomTeams.length > 0
        ? effectiveCustomTeams
        : ['MCI', 'SAN', 'KBFC'];
    }
    if (effectiveMode === 'ALL_MATCHES') {
      return null;
    }
    return followedTeamCodes && followedTeamCodes.length > 0
      ? followedTeamCodes
      : null;
  })();

  const doesMatchPassFilter = (match: FootballMatch): boolean => {
    // Never generate upcoming clash alerts for already finished matches
    if (match.liveStatus === 'FINAL' || match.timeWindow === 'PAST_RESULTS') {
      return false;
    }
    if (
      activeClubFilter &&
      activeClubFilter.length > 0 &&
      !activeClubFilter.includes(match.homeTeam.code) &&
      !activeClubFilter.includes(match.awayTeam.code)
    ) {
      return false;
    }
    return true;
  };

  const formatCompactISTTime = (ms: number): string => {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return 'TBD';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
      .format(d)
      .toUpperCase();
  };

  // Canonical durations for real time-overlap math (never flag same-day non-overlapping events):
  // Football match = 120m, F1 Grand Prix = 120m, F1 Qualifying/Sprint/Practice = 60m.
  const FOOTBALL_DURATION_MIN = 120;
  const getF1SessionDurationMin = (session: F1Session): number => {
    const nameLower = (session.name || '').toLowerCase();
    const shortUpper = (session.shortLabel || '').toUpperCase();
    if (nameLower.includes('grand prix') || shortUpper === 'RACE' || shortUpper === 'GP') {
      return 120;
    }
    return 60;
  };

  const clashesWithSort: Array<{ sortStartMs: number; pair: ClashPair }> = [];

  // 1. Football × Formula 1 Clashes
  if (clashTypeMode === 'ALL_CLASHES' || clashTypeMode === 'FOOTBALL_VS_F1') {
    for (const match of matches) {
      if (!doesMatchPassFilter(match)) {
        continue;
      }

      const isMatchTBD =
        Boolean(match.isTimeTBD) ||
        /\bTBD\b|NOT DECLARED/i.test(match.istTimeLabel || '');
      // Skip TBD fixtures so placeholder/undeclared kickoffs never cause false time clashes
      if (isMatchTBD) {
        continue;
      }

      const matchBaseStartMs = toStrictUTCDate(match.startTimeISO).getTime();
      if (Number.isNaN(matchBaseStartMs)) continue;
      const matchBaseEndMs = matchBaseStartMs + FOOTBALL_DURATION_MIN * 60 * 1000;
      const matchStartMs = matchBaseStartMs - bufferMs;
      const matchEndMs = matchBaseEndMs + bufferMs;

      for (const wknd of weekends) {
        if (wknd.status === 'COMPLETED' || wknd.timeWindow === 'PAST_RESULTS') {
          continue;
        }
        for (const session of wknd.sessions) {
          if (session.status === 'COMPLETED') {
            continue;
          }
          if (keySessionsOnly) {
            const isKeySession =
              session.name === 'Grand Prix' ||
              session.name === 'Qualifying' ||
              session.name === 'Sprint' ||
              session.shortLabel === 'RACE' ||
              session.shortLabel === 'Q' ||
              session.shortLabel === 'SPR';
            if (!isKeySession) {
              continue;
            }
          }

          const clashId = `clash-${match.id}-${session.id}`;
          if (dismissedIds.has(clashId)) {
            continue;
          }

          const sessionBaseStartMs = toStrictUTCDate(session.startTimeISO).getTime();
          if (Number.isNaN(sessionBaseStartMs)) continue;
          const sessionDurationMin = getF1SessionDurationMin(session);
          const sessionBaseEndMs = sessionBaseStartMs + sessionDurationMin * 60 * 1000;
          const sessionStartMs = sessionBaseStartMs - bufferMs;
          const sessionEndMs = sessionBaseEndMs + bufferMs;

          // Strict real time-window intersection: A.start < B.end && B.start < A.end
          const hasRealOverlap = matchStartMs < sessionEndMs && sessionStartMs < matchEndMs;
          if (!hasRealOverlap) continue;

          const overlapStart = Math.max(matchBaseStartMs, sessionBaseStartMs);
          const overlapEnd = Math.min(matchBaseEndMs, sessionBaseEndMs);
          const effOverlapStart = overlapEnd > overlapStart ? overlapStart : Math.max(matchStartMs, sessionStartMs);
          const effOverlapEnd = overlapEnd > overlapStart ? overlapEnd : Math.min(matchEndMs, sessionEndMs);
          const overlapMinutes = Math.max(1, Math.round((effOverlapEnd - effOverlapStart) / 60_000));

          const matchTime12h = formatCompactISTTime(matchBaseStartMs);
          const matchEnd12h = formatCompactISTTime(matchBaseEndMs);
          const sessionTime12h = formatCompactISTTime(sessionBaseStartMs);
          const sessionEnd12h = formatCompactISTTime(sessionBaseEndMs);
          const overlapRangeIST = `${formatCompactISTTime(effOverlapStart)} – ${formatCompactISTTime(effOverlapEnd)}`;

          clashesWithSort.push({
            sortStartMs: effOverlapStart,
            pair: {
              id: clashId,
              clashType: 'FOOTBALL_VS_F1',
              isCompleted: false,
              footballMatchId: match.id,
              f1WeekendId: wknd.id,
              f1SessionId: session.id,
              overlapWindowIST: `${match.istDateLabel} • ${overlapRangeIST}`,
              overlapMinutes,
              overlapStartISO: new Date(effOverlapStart).toISOString(),
              overlapEndISO: new Date(effOverlapEnd).toISOString(),
              overlapRangeIST,
              eventADurationMinutes: FOOTBALL_DURATION_MIN,
              eventBDurationMinutes: sessionDurationMin,
              eventAEndTimeIST: matchEnd12h,
              eventBEndTimeIST: sessionEnd12h,
              eventBOfficialTitle: wknd.officialTitle || wknd.grandPrixName,
              description: `${match.homeTeam.code} vs ${match.awayTeam.code} (${matchTime12h}–${matchEnd12h}) overlaps with ${wknd.grandPrixName} ${session.name} (${sessionTime12h}–${sessionEnd12h}) for ${overlapMinutes} min`,
              footballInfo: {
                competition: match.competition,
                competitionLogo: match.competitionLogo,
                homeCode: match.homeTeam.code,
                homeName: match.homeTeam.name,
                homeLogo: match.homeTeam.logo,
                awayCode: match.awayTeam.code,
                awayName: match.awayTeam.name,
                awayLogo: match.awayTeam.logo,
                istTime12h: matchTime12h,
                istDateLabel: match.istDateLabel,
                startTimeISO: match.startTimeISO,
                venue: match.venue,
                isTimeTBD: false,
                homeScore: match.homeScore,
                awayScore: match.awayScore,
                liveStatus: match.liveStatus,
              },
              f1Info: {
                grandPrixName: wknd.grandPrixName,
                sessionName: session.name,
                sessionShortLabel: session.shortLabel,
                countryFlagUrl: wknd.countryFlagUrl,
                f1LogoUrl: F1_LOGOS.F1_MAIN,
                circuitName: wknd.circuitName,
                istTime12h: sessionTime12h,
                istDateLabel: session.istDateLabel,
                startTimeISO: session.startTimeISO,
              },
            },
          });
        }
      }
    }
  }

  // 2. Football × Football Simultaneous Match Clashes (between 2+ followed/selected teams)
  if (
    clashTypeMode === 'ALL_CLASHES' ||
    clashTypeMode === 'FOOTBALL_VS_FOOTBALL'
  ) {
    const eligibleMatches = matches.filter(doesMatchPassFilter);
    for (let i = 0; i < eligibleMatches.length; i++) {
      const m1 = eligibleMatches[i];
      const isM1TBD =
        Boolean(m1.isTimeTBD) ||
        /\bTBD\b|NOT DECLARED/i.test(m1.istTimeLabel || '');
      if (isM1TBD) continue;

      const m1BaseStartMs = toStrictUTCDate(m1.startTimeISO).getTime();
      if (Number.isNaN(m1BaseStartMs)) continue;
      const m1BaseEndMs = m1BaseStartMs + FOOTBALL_DURATION_MIN * 60 * 1000;
      const m1StartMs = m1BaseStartMs - bufferMs;
      const m1EndMs = m1BaseEndMs + bufferMs;

      for (let j = i + 1; j < eligibleMatches.length; j++) {
        const m2 = eligibleMatches[j];
        if (m1.id === m2.id) continue;

        const isM2TBD =
          Boolean(m2.isTimeTBD) ||
          /\bTBD\b|NOT DECLARED/i.test(m2.istTimeLabel || '');
        if (isM2TBD) continue;

        const m2BaseStartMs = toStrictUTCDate(m2.startTimeISO).getTime();
        if (Number.isNaN(m2BaseStartMs)) continue;
        const m2BaseEndMs = m2BaseStartMs + FOOTBALL_DURATION_MIN * 60 * 1000;
        const m2StartMs = m2BaseStartMs - bufferMs;
        const m2EndMs = m2BaseEndMs + bufferMs;

        // Strict real time-window intersection: A.start < B.end && B.start < A.end
        const hasRealOverlap = m1StartMs < m2EndMs && m2StartMs < m1EndMs;
        if (!hasRealOverlap) continue;

        const clashId = `clash-fb-${m1.id}-${m2.id}`;
        if (dismissedIds.has(clashId)) continue;

        const overlapStart = Math.max(m1BaseStartMs, m2BaseStartMs);
        const overlapEnd = Math.min(m1BaseEndMs, m2BaseEndMs);
        const effOverlapStart = overlapEnd > overlapStart ? overlapStart : Math.max(m1StartMs, m2StartMs);
        const effOverlapEnd = overlapEnd > overlapStart ? overlapEnd : Math.min(m1EndMs, m2EndMs);
        const overlapMinutes = Math.max(1, Math.round((effOverlapEnd - effOverlapStart) / 60_000));

        const m1Time12h = formatCompactISTTime(m1BaseStartMs);
        const m1End12h = formatCompactISTTime(m1BaseEndMs);
        const m2Time12h = formatCompactISTTime(m2BaseStartMs);
        const m2End12h = formatCompactISTTime(m2BaseEndMs);
        const overlapRangeIST = `${formatCompactISTTime(effOverlapStart)} – ${formatCompactISTTime(effOverlapEnd)}`;

        clashesWithSort.push({
          sortStartMs: effOverlapStart,
          pair: {
            id: clashId,
            clashType: 'FOOTBALL_VS_FOOTBALL',
            isCompleted: false,
            footballMatchId: m1.id,
            secondFootballMatchId: m2.id,
            f1WeekendId: '',
            f1SessionId: m2.id,
            overlapWindowIST: `${m1.istDateLabel} • ${overlapRangeIST}`,
            overlapMinutes,
            overlapStartISO: new Date(effOverlapStart).toISOString(),
            overlapEndISO: new Date(effOverlapEnd).toISOString(),
            overlapRangeIST,
            eventADurationMinutes: FOOTBALL_DURATION_MIN,
            eventBDurationMinutes: FOOTBALL_DURATION_MIN,
            eventAEndTimeIST: m1End12h,
            eventBEndTimeIST: m2End12h,
            description: `${m1.homeTeam.code} vs ${m1.awayTeam.code} (${m1Time12h}–${m1End12h}) overlaps with ${m2.homeTeam.code} vs ${m2.awayTeam.code} (${m2Time12h}–${m2End12h}) for ${overlapMinutes} min`,
            footballInfo: {
              competition: m1.competition,
              competitionLogo: m1.competitionLogo,
              homeCode: m1.homeTeam.code,
              homeName: m1.homeTeam.name,
              homeLogo: m1.homeTeam.logo,
              awayCode: m1.awayTeam.code,
              awayName: m1.awayTeam.name,
              awayLogo: m1.awayTeam.logo,
              istTime12h: m1Time12h,
              istDateLabel: m1.istDateLabel,
              startTimeISO: m1.startTimeISO,
              venue: m1.venue,
              isTimeTBD: false,
              homeScore: m1.homeScore,
              awayScore: m1.awayScore,
              liveStatus: m1.liveStatus,
            },
            secondFootballInfo: {
              competition: m2.competition,
              competitionLogo: m2.competitionLogo,
              homeCode: m2.homeTeam.code,
              homeName: m2.homeTeam.name,
              homeLogo: m2.homeTeam.logo,
              awayCode: m2.awayTeam.code,
              awayName: m2.awayTeam.name,
              awayLogo: m2.awayTeam.logo,
              istTime12h: m2Time12h,
              istDateLabel: m2.istDateLabel,
              startTimeISO: m2.startTimeISO,
              venue: m2.venue,
              isTimeTBD: false,
              homeScore: m2.homeScore,
              awayScore: m2.awayScore,
              liveStatus: m2.liveStatus,
            },
            f1Info: {
              grandPrixName: `${m2.homeTeam.name} vs ${m2.awayTeam.name}`,
              sessionName: m2.competition,
              sessionShortLabel: `${m2.homeTeam.code} v ${m2.awayTeam.code}`,
              countryFlagUrl: m2.competitionLogo,
              f1LogoUrl: m2.competitionLogo,
              circuitName: m2.venue,
              istTime12h: m2Time12h,
              istDateLabel: m2.istDateLabel,
              startTimeISO: m2.startTimeISO,
            },
          },
        });
      }
    }
  }

  clashesWithSort.sort((a, b) => a.sortStartMs - b.sortStartMs);
  return clashesWithSort.map((item) => item.pair);
}

/**
 * Evaluates the real-time status of an individual Formula 1 session (FP1, FP2/PS2, FP3, Sprint, Qualifying, Grand Prix).
 * - If `referenceNowMs > endMs`, returns `'COMPLETED'` (displayed as `DONE` in the UI).
 * - If `referenceNowMs >= startMs && referenceNowMs <= endMs`, returns `'LIVE'` (displayed as `LIVE` in the UI).
 * - If `referenceNowMs < startMs`, returns `'UPCOMING'`.
 */
export function evaluateF1SessionRuntimeStatus(
  session: F1Session,
  referenceNowMs: number = Date.now()
): 'UPCOMING' | 'LIVE' | 'COMPLETED' {
  const startMs = toStrictUTCDate(session.startTimeISO).getTime();
  if (Number.isNaN(startMs)) {
    return session.status || 'UPCOMING';
  }
  const durationMs = Math.max(30, session.durationMinutes || 60) * 60 * 1000;
  const endMs = startMs + durationMs;
  const maxLiveWindowMs = Math.max(endMs, startMs + 4 * 60 * 60 * 1000);

  if (referenceNowMs < startMs) {
    return 'UPCOMING';
  }
  if (session.status === 'LIVE' && referenceNowMs <= maxLiveWindowMs) {
    return 'LIVE';
  }
  if (referenceNowMs > endMs) {
    return 'COMPLETED';
  }
  if (referenceNowMs >= startMs && referenceNowMs <= endMs) {
    return 'LIVE';
  }
  return 'UPCOMING';
}

/**
 * Evaluates whether an entire Formula 1 Grand Prix weekend is currently LIVE.
 * Once the first event/session (FP1) starts until the final Grand Prix session finishes,
 * the entire F1 race weekend is marked as 'LIVE' everywhere.
 */
export function evaluateF1WeekendLiveStatus(
  weekend: F1Weekend,
  referenceNowMs: number = Date.now()
): 'UPCOMING' | 'LIVE' | 'COMPLETED' {
  if (!weekend.sessions || weekend.sessions.length === 0) {
    return weekend.status || 'UPCOMING';
  }

  let firstSessionStartMs = Number.POSITIVE_INFINITY;
  let finalGrandPrixEndMs = Number.NEGATIVE_INFINITY;

  for (const s of weekend.sessions) {
    const startMs = new Date(s.startTimeISO).getTime();
    if (Number.isNaN(startMs)) continue;
    const durationMs = Math.max(60, s.durationMinutes || 90) * 60 * 1000;
    const endMs = startMs + durationMs;
    if (startMs < firstSessionStartMs) firstSessionStartMs = startMs;
    if (endMs > finalGrandPrixEndMs) finalGrandPrixEndMs = endMs;
  }

  if (
    !Number.isFinite(firstSessionStartMs) ||
    !Number.isFinite(finalGrandPrixEndMs)
  ) {
    return weekend.status || 'UPCOMING';
  }

  const allCompleted = weekend.sessions.every(
    (s) => evaluateF1SessionRuntimeStatus(s, referenceNowMs) === 'COMPLETED'
  );
  if (allCompleted || referenceNowMs > finalGrandPrixEndMs) {
    return 'COMPLETED';
  }

  const hasStartedAnySession =
    referenceNowMs >= firstSessionStartMs ||
    weekend.sessions.some((s) => {
      const runtimeStatus = evaluateF1SessionRuntimeStatus(s, referenceNowMs);
      return runtimeStatus === 'LIVE' || runtimeStatus === 'COMPLETED';
    });

  if (hasStartedAnySession && referenceNowMs <= finalGrandPrixEndMs) {
    return 'LIVE';
  }

  return 'UPCOMING';
}

const TEAM_SEARCH_ALIASES: Record<string, string[]> = {
  MCI: ['manchester city', 'man city', 'mancity', 'city', 'mci', 'mnc', 'citizens', 'sky blues'],
  MUN: ['manchester united', 'man utd', 'man united', 'manutd', 'united', 'utd', 'mun', 'red devils'],
  ARS: ['arsenal', 'arsenal fc', 'ars', 'gunners'],
  LIV: ['liverpool', 'liverpool fc', 'liv', 'reds'],
  CHE: ['chelsea', 'chelsea fc', 'che', 'blues'],
  TOT: ['tottenham hotspur', 'tottenham', 'spurs', 'tot', 'hotspur'],
  NEW: ['newcastle united', 'newcastle', 'newcastle utd', 'united', 'new', 'magpies'],
  AVL: ['aston villa', 'villa', 'avl', 'villans'],
  BHA: ['brighton & hove albion', 'brighton and hove albion', 'brighton', 'albion', 'bha', 'seagulls'],
  NFO: ['nottingham forest', 'nottm forest', 'forest', 'nottingham', 'nfo'],
  FUL: ['fulham', 'fulham fc', 'ful', 'cottagers'],
  CRY: ['crystal palace', 'palace', 'cry', 'eagles'],
  BRE: ['brentford', 'brentford fc', 'bre', 'bees'],
  HUL: ['hull city', 'hull', 'city', 'hul', 'tigers'],
  COV: ['coventry city', 'coventry', 'city', 'cov', 'sky blues'],
  RMA: ['real madrid', 'real', 'madrid', 'rma', 'los blancos'],
  BAR: ['fc barcelona', 'barcelona', 'barca', 'barça', 'bar', 'blaugrana'],
  ATM: ['atletico madrid', 'atlético madrid', 'atletico', 'atleti', 'madrid', 'atm'],
  VAL: ['valencia', 'valencia cf', 'val'],
  CEL: ['celta vigo', 'celta', 'vigo', 'cel'],
  ALA: ['deportivo alaves', 'alaves', 'ala'],
  LPA: ['ud las palmas', 'las palmas', 'palmas', 'lpa'],
  BAY: ['bayern munich', 'bayern munchen', 'fc bayern', 'bayern', 'munich', 'bay'],
  BVB: ['borussia dortmund', 'dortmund', 'borussia', 'bvb'],
  RBL: ['rb leipzig', 'leipzig', 'red bull leipzig', 'rbl'],
  INT: ['inter milan', 'internazionale', 'inter', 'milan', 'int', 'nerazzurri'],
  JUV: ['juventus', 'juve', 'juv'],
  NAP: ['ssc napoli', 'napoli', 'nap'],
  COMO: ['como 1907', 'como'],
  PSG: ['paris saint-germain', 'paris saint germain', 'paris sg', 'paris', 'psg'],
  PSV: ['psv eindhoven', 'psv', 'eindhoven'],
  AEK: ['aek athens', 'aek', 'athens'],
  FEN: ['fenerbahce', 'fenerbahçe', 'fener', 'fen'],
  SLP: ['slavia prague', 'slavia praha', 'slavia', 'prague', 'slp'],
  SAN: ['santos fc', 'santos', 'san', 'peixe'],
  FLA: ['flamengo', 'cr flamengo', 'fla', 'mengao'],
  PAL: ['palmeiras', 'se palmeiras', 'pal', 'verdao'],
  BOT: ['botafogo', 'bot', 'fogo'],
  GRE: ['gremio', 'grêmio', 'gre'],
  VIT: ['vitoria', 'vitória', 'ec vitoria', 'vit'],
  CFC: ['coritiba', 'coxa', 'cfc'],
  BRA: ['red bull bragantino', 'rb bragantino', 'bragantino', 'bra'],
  KBFC: ['kerala blasters fc', 'kerala blasters', 'kerala', 'blasters', 'kbfc', 'ker', 'manjappada'],
  MBSG: ['mohun bagan super giant', 'mohun bagan sg', 'mohun bagan', 'bagan', 'mbsg', 'mariners'],
  EBFC: ['east bengal fc', 'east bengal', 'eastbengal', 'bengal', 'ebfc', 'red and gold'],
  CFC_ISL: ['chennaiyin fc', 'chennaiyin', 'chennai', 'cfc', 'cfc_isl', 'marina machans'],
  BFC: ['bengaluru fc', 'bengaluru', 'bangalore', 'bfc', 'blues'],
  MCFC: ['mumbai city fc', 'mumbai city', 'mumbai', 'city', 'mcfc', 'islanders'],
  FCG: ['fc goa', 'goa', 'fcg', 'gaurs'],
  OFC: ['odisha fc', 'odisha', 'ofc', 'juggernauts'],
  NEUFC: ['northeast united fc', 'northeast united', 'northeast utd', 'northeast', 'north east', 'united', 'neufc', 'neu', 'highlanders'],
  PFC: ['punjab fc', 'punjab', 'pfc', 'shers'],
  JFC: ['jamshedpur fc', 'jamshedpur', 'jfc', 'men of steel'],
  ITKA: ['inter kashi', 'kashi', 'inter', 'itka'],
  CHU: ['churchill brothers', 'churchill bros', 'churchill', 'chu', 'red machines'],
  SCD: ['sporting club delhi', 'sc delhi', 'sporting delhi', 'delhi', 'scd'],
  MSC: ['mohammedan sc', 'mohammedan sporting', 'mohammedan', 'msc', 'moh', 'black panthers'],
  HYD: ['hyderabad fc', 'hyderabad', 'hyd', 'nizams'],
};

function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildTeamSearchablePhrases(team: { code: string; name: string }): string[] {
  const codeUpper = (team.code || '').trim().toUpperCase();
  const baseName = normalizeSearchText(team.name || '');
  const strippedName = baseName
    .replace(/\b(fc|sc|cf|ud|ssc|rb|ac|cd|ec|cr|se)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const dynamicAliases: string[] = [
    baseName,
    strippedName,
    normalizeSearchText(codeUpper),
    baseName.replace(/\s+/g, ''),
    strippedName.replace(/\s+/g, ''),
  ];

  if (baseName.includes('manchester')) {
    dynamicAliases.push(baseName.replace('manchester', 'man'));
    dynamicAliases.push(strippedName.replace('manchester', 'man'));
    dynamicAliases.push(strippedName.replace('manchester', 'man').replace(/\s+/g, ''));
  }
  if (baseName.includes('united')) {
    dynamicAliases.push(baseName.replace('united', 'utd'));
    dynamicAliases.push(strippedName.replace('united', 'utd'));
  }

  const staticAliases = (TEAM_SEARCH_ALIASES[codeUpper] || []).map(normalizeSearchText);
  return Array.from(new Set([...dynamicAliases, ...staticAliases].filter(Boolean)));
}

/**
 * Checks whether a FootballMatch matches a user's team/fixture search query.
 * Supports searching by full club name ("Manchester City", "Kerala Blasters FC", "East Bengal FC"),
 * short/common name ("Man City", "Man Utd", "East Bengal", "Chennaiyin"),
 * city/nickname token ("City", "Blasters", "Kerala", "Madrid", "United"), or club code ("MCI", "KBFC", "EBFC").
 */
export function matchesTeamSearchQuery(
  match: FootballMatch,
  rawQuery: string
): boolean {
  const query = normalizeSearchText(rawQuery || '');
  if (!query) return true;

  // Evaluate home team, away team, and competition SEPARATELY so multi-word queries
  // never falsely match by splitting tokens across opposing clubs.
  const homeMatch = matchesFuzzy(query, [
    match.homeTeam.name,
    match.homeTeam.code,
    ...buildTeamSearchablePhrases(match.homeTeam),
  ]);
  if (homeMatch) return true;

  const awayMatch = matchesFuzzy(query, [
    match.awayTeam.name,
    match.awayTeam.code,
    ...buildTeamSearchablePhrases(match.awayTeam),
  ]);
  if (awayMatch) return true;

  return matchesFuzzy(query, [match.competition]);
}

const IST_OFFSET_MS = 330 * 60 * 1000; // Asia/Kolkata is permanently UTC+05:30 (no DST)

export interface ISTWeekBoundaries {
  todayStartMs: number;
  thisMondayStartMs: number;
  thisSundayEndMs: number;
  nextMondayStartMs: number;
  nextSundayEndMs: number;
}

/**
 * Computes exact Monday 00:00:00.000 -> Sunday 23:59:59.999 IST (`Asia/Kolkata`)
 * week boundaries dynamically from `nowMs`, handling month & year rollovers safely.
 */
export function getISTWeekBoundaries(nowMs: number = Date.now()): ISTWeekBoundaries {
  const istShifted = new Date(nowMs + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = istShifted.getUTCMonth();
  const date = istShifted.getUTCDate();
  const dayOfWeek = istShifted.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const daysSinceMonday = (dayOfWeek + 6) % 7;

  const todayStartMs = Date.UTC(year, month, date, 0, 0, 0, 0) - IST_OFFSET_MS;
  const thisMondayStartMs =
    Date.UTC(year, month, date - daysSinceMonday, 0, 0, 0, 0) - IST_OFFSET_MS;
  const thisSundayEndMs =
    Date.UTC(year, month, date - daysSinceMonday + 6, 23, 59, 59, 999) - IST_OFFSET_MS;
  const nextMondayStartMs = thisSundayEndMs + 1;
  const nextSundayEndMs =
    Date.UTC(year, month, date - daysSinceMonday + 13, 23, 59, 59, 999) - IST_OFFSET_MS;

  return {
    todayStartMs,
    thisMondayStartMs,
    thisSundayEndMs,
    nextMondayStartMs,
    nextSundayEndMs,
  };
}

/**
 * Returns the strict dynamic IST calendar bucket for a given UTC ISO timestamp.
 */
export function classifyTimestampToISTWindow(
  startTimeISO: string,
  nowMs: number = Date.now()
): 'PAST' | 'THIS_WEEK' | 'NEXT_WEEK' | 'LATER' | 'INVALID' {
  const startMs = toStrictUTCDate(startTimeISO).getTime();
  if (Number.isNaN(startMs)) return 'INVALID';
  const bounds = getISTWeekBoundaries(nowMs);
  if (startMs < bounds.todayStartMs) return 'PAST';
  if (startMs <= bounds.thisSundayEndMs) return 'THIS_WEEK';
  if (startMs >= bounds.nextMondayStartMs && startMs <= bounds.nextSundayEndMs) {
    return 'NEXT_WEEK';
  }
  return 'LATER';
}

/**
 * Filters Football matches by strict IST calendar week boundaries, sportFilter,
 * selectedTeamCode, and optional searchQuery.
 * Ordering rules:
 * - 'PAST_RESULTS': Most recently finished matches FIRST (descending by startTimeISO).
 * - 'THIS_WEEK': Strictly live or upcoming fixtures from start of today IST through this Sunday 23:59:59 IST.
 * - 'NEXT_WEEK': Strictly fixtures from next Monday 00:00:00 IST through next Sunday 23:59:59 IST.
 * - 'ALL_UPCOMING' (Full Matches): Complete schedule ordered chronologically by date (ascending by startTimeISO).
 */
export function filterFootballMatches(
  matches: FootballMatch[],
  timeWindow: TimeWindow,
  sportFilter: SportFilter,
  selectedTeamCode: string | 'ALL_FOLLOWED' | 'ALL_TEAMS',
  followedTeamCodes: string[],
  searchQuery: string = '',
  nowMs: number = Date.now()
): FootballMatch[] {
  if (sportFilter === 'F1') return [];

  const hasSearchQuery = normalizeSearchText(searchQuery).length > 0;
  const bounds = getISTWeekBoundaries(nowMs);

  const filtered = matches.filter((m) => {
    if (hasSearchQuery) {
      return matchesTeamSearchQuery(m, searchQuery);
    }

    const startMs = toStrictUTCDate(m.startTimeISO).getTime();
    const hasValidStart = !Number.isNaN(startMs);
    const isFinished =
      m.liveStatus === 'FINAL' || m.timeWindow === 'PAST_RESULTS';
    const isLiveNow = m.liveStatus === 'LIVE';

    let matchesWindow = false;
    if (timeWindow === 'ALL_UPCOMING') {
      // Strictly upcoming or currently LIVE fixtures (completed FT matches live in Past / Archive)
      matchesWindow = !isFinished;
    } else if (timeWindow === 'PAST_RESULTS') {
      matchesWindow = isFinished;
    } else if (timeWindow === 'THIS_WEEK') {
      // Strictly today (IST 00:00) through this Sunday 23:59:59.999 IST.
      // Never bleed matches from next Monday or later into This Week.
      if (!hasValidStart) {
        matchesWindow = false;
      } else if (isLiveNow && startMs <= bounds.thisSundayEndMs) {
        matchesWindow = true;
      } else {
        matchesWindow =
          !isFinished &&
          startMs >= bounds.todayStartMs &&
          startMs <= bounds.thisSundayEndMs;
      }
    } else if (timeWindow === 'NEXT_WEEK') {
      // Strictly next Monday 00:00:00.000 IST through next Sunday 23:59:59.999 IST.
      // Never bleed matches from this week or beyond next Sunday into Next Week.
      matchesWindow =
        hasValidStart &&
        !isFinished &&
        startMs >= bounds.nextMondayStartMs &&
        startMs <= bounds.nextSundayEndMs;
    }
    if (!matchesWindow) return false;

    if (selectedTeamCode === 'ALL_TEAMS') {
      return true;
    }

    if (selectedTeamCode === 'ALL_FOLLOWED') {
      if (followedTeamCodes.length === 0) return true;
      return (
        followedTeamCodes.includes(m.homeTeam.code) ||
        followedTeamCodes.includes(m.awayTeam.code)
      );
    }

    return (
      m.homeTeam.code === selectedTeamCode ||
      m.awayTeam.code === selectedTeamCode
    );
  });

  return [...filtered].sort((a, b) => {
    const timeA = new Date(a.startTimeISO).getTime();
    const timeB = new Date(b.startTimeISO).getTime();

    if (hasSearchQuery) {
      const scoreA = fuzzyScore(searchQuery, [
        a.homeTeam.name,
        a.homeTeam.code,
        a.awayTeam.name,
        a.awayTeam.code,
        a.competition,
        ...buildTeamSearchablePhrases(a.homeTeam),
        ...buildTeamSearchablePhrases(a.awayTeam),
      ]);
      const scoreB = fuzzyScore(searchQuery, [
        b.homeTeam.name,
        b.homeTeam.code,
        b.awayTeam.name,
        b.awayTeam.code,
        b.competition,
        ...buildTeamSearchablePhrases(b.homeTeam),
        ...buildTeamSearchablePhrases(b.awayTeam),
      ]);
      if (scoreB !== scoreA) return scoreB - scoreA;
      // Tie-break: Upcoming & Live fixtures first (chronological), then Completed Results (most recent first).
      const isFinishedA =
        a.liveStatus === 'FINAL' || a.timeWindow === 'PAST_RESULTS';
      const isFinishedB =
        b.liveStatus === 'FINAL' || b.timeWindow === 'PAST_RESULTS';
      if (isFinishedA !== isFinishedB) {
        return isFinishedA ? 1 : -1;
      }
      if (!isFinishedA) {
        return timeA - timeB;
      }
      return timeB - timeA;
    }

    if (timeWindow === 'PAST_RESULTS') {
      // Most recently finished matches FIRST
      return timeB - timeA;
    }

    if (timeWindow === 'THIS_WEEK' || timeWindow === 'NEXT_WEEK') {
      // Upcoming / Live matches FIRST, finished matches after
      const isFinishedA =
        a.liveStatus === 'FINAL' || a.timeWindow === 'PAST_RESULTS';
      const isFinishedB =
        b.liveStatus === 'FINAL' || b.timeWindow === 'PAST_RESULTS';
      if (isFinishedA !== isFinishedB) {
        return isFinishedA ? 1 : -1;
      }
      if (!isFinishedA) {
        return timeA - timeB;
      }
      return timeB - timeA;
    }

    // ALL_UPCOMING (Full Calendar): strictly chronological order by date
    return timeA - timeB;
  });
}

/**
 * Filters Formula 1 weekends by strict IST calendar week boundaries, sportFilter, and selectedTeamCode.
 * Deduplicates by round/id so each race weekend appears at most once.
 */
export function filterF1Weekends(
  weekends: F1Weekend[],
  timeWindow: TimeWindow,
  sportFilter: SportFilter,
  selectedTeamCode: string | 'ALL_FOLLOWED' | 'ALL_TEAMS',
  f1ConstructorCodes: string[],
  nowMs: number = Date.now()
): F1Weekend[] {
  if (sportFilter === 'FOOTBALL') return [];

  if (
    selectedTeamCode !== 'ALL_FOLLOWED' &&
    selectedTeamCode !== 'ALL_TEAMS' &&
    !f1ConstructorCodes.includes(selectedTeamCode)
  ) {
    return [];
  }

  const bounds = getISTWeekBoundaries(nowMs);
  const seenRounds = new Set<string>();
  return weekends.filter((w) => {
    const isCompleted =
      w.status === 'COMPLETED' || w.timeWindow === 'PAST_RESULTS';
    const sessionTimes = (w.sessions || [])
      .map((s) => toStrictUTCDate(s.startTimeISO).getTime())
      .filter((t) => !Number.isNaN(t))
      .sort((a, b) => a - b);
    const gpSession = (w.sessions || []).find((s) => s.name === 'Grand Prix');
    const gpStartMs = gpSession
      ? toStrictUTCDate(gpSession.startTimeISO).getTime()
      : sessionTimes[sessionTimes.length - 1] ?? NaN;
    const hasValidGp = !Number.isNaN(gpStartMs);

    let matchesWindow = false;
    if (timeWindow === 'ALL_UPCOMING') {
      // Strictly upcoming or live F1 weekends (completed GPs live in Past / Archive)
      matchesWindow = !isCompleted;
    } else if (timeWindow === 'PAST_RESULTS') {
      matchesWindow = isCompleted;
    } else if (timeWindow === 'THIS_WEEK') {
      // Include only weekends whose Grand Prix (or active session) falls in [todayStart, thisSundayEnd] IST
      const overlapsThisWeek = sessionTimes.some(
        (t) => t >= bounds.todayStartMs && t <= bounds.thisSundayEndMs
      );
      matchesWindow =
        !isCompleted &&
        hasValidGp &&
        (overlapsThisWeek ||
          (gpStartMs >= bounds.todayStartMs && gpStartMs <= bounds.thisSundayEndMs));
    } else if (timeWindow === 'NEXT_WEEK') {
      // Strictly next Monday 00:00:00.000 IST through next Sunday 23:59:59.999 IST
      const overlapsNextWeek = sessionTimes.some(
        (t) => t >= bounds.nextMondayStartMs && t <= bounds.nextSundayEndMs
      );
      matchesWindow =
        !isCompleted &&
        hasValidGp &&
        ((gpStartMs >= bounds.nextMondayStartMs && gpStartMs <= bounds.nextSundayEndMs) ||
          (overlapsNextWeek && gpStartMs <= bounds.nextSundayEndMs));
    }
    if (!matchesWindow) return false;

    const dedupKey = `${w.seasonYear || 'curr'}-r${w.round}-${w.circuitSvgId}`;
    if (seenRounds.has(dedupKey)) return false;
    seenRounds.add(dedupKey);
    return true;
  });
}

/**
 * Determines whether an upcoming event should be pre-fetched.
 */
export function shouldPrefetchEvent(
  eventId: string,
  isOnline: boolean,
  cacheMap: Record<string, PrefetchCacheEntry>,
  nowMs: number = Date.now(),
  cacheTTLMinutes: number = 60
): boolean {
  if (!isOnline) {
    return false;
  }

  const existing = cacheMap[eventId];
  if (!existing) {
    return true;
  }

  const cachedAtMs = new Date(existing.cachedAtISO).getTime();
  if (Number.isNaN(cachedAtMs)) {
    return true;
  }

  const ageMinutes = (nowMs - cachedAtMs) / (1000 * 60);
  return ageMinutes >= cacheTTLMinutes;
}

/**
 * Computes the next N upcoming event IDs to pre-fetch based on current scroll index / visible item ID.
 */
export function getUpcomingEventsToPrefetch(
  orderedEventIds: string[],
  currentVisibleIndex: number,
  lookaheadCount: number,
  isOnline: boolean,
  cacheMap: Record<string, PrefetchCacheEntry>,
  nowMs: number = Date.now()
): string[] {
  if (!isOnline || orderedEventIds.length === 0) return [];

  const startIdx = Math.max(0, currentVisibleIndex);
  const endIdx = Math.min(
    orderedEventIds.length,
    startIdx + lookaheadCount + 1
  );

  const candidates = orderedEventIds.slice(startIdx, endIdx);
  return candidates.filter((id) =>
    shouldPrefetchEvent(id, isOnline, cacheMap, nowMs)
  );
}

/**
 * Builds a structured offline-first PrefetchCacheEntry for a Football match or F1 weekend.
 */
export function buildPrefetchEntry(
  item: FootballMatch | F1Weekend,
  source: PrefetchCacheEntry['source'] = 'PREFETCH_ENGINE',
  nowISO: string = new Date().toISOString()
): PrefetchCacheEntry {
  if (item.sport === 'FOOTBALL') {
    return {
      eventId: item.id,
      sport: 'FOOTBALL',
      cachedAtISO: nowISO,
      source,
      payloadSummary: `H2H, Win Prob (${item.prefetchMeta.winProbability.home}%/${item.prefetchMeta.winProbability.draw}%/${item.prefetchMeta.winProbability.away}%) & Lineups Cached`,
      details: {
        referee: item.prefetchMeta.referee,
        weather: item.prefetchMeta.weather,
        headToHead: item.prefetchMeta.headToHeadSummary,
        keyPlayers: item.prefetchMeta.keyPlayersToWatch,
      },
    };
  }

  return {
    eventId: item.id,
    sport: 'F1',
    cachedAtISO: nowISO,
    source,
    payloadSummary: `Telemetry, Tyres (${item.prefetchMeta.tyreAllocation}) & Weather Cached`,
    details: {
      trackTempForecast: item.prefetchMeta.trackTempForecast,
      rainChance: item.prefetchMeta.rainChance,
      tyreAllocation: item.prefetchMeta.tyreAllocation,
      lapRecord: item.prefetchMeta.lapRecord,
      drsZones: item.prefetchMeta.drsZones,
    },
  };
}

/**
 * Formats an ISO UTC string into ICS timestamp format YYYYMMDDTHHMMSSZ
 */
export function toICSTimestamp(isoString: string): string {
  const date = toStrictUTCDate(isoString);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    safeDate.getUTCFullYear().toString() +
    pad(safeDate.getUTCMonth() + 1) +
    pad(safeDate.getUTCDate()) +
    'T' +
    pad(safeDate.getUTCHours()) +
    pad(safeDate.getUTCMinutes()) +
    pad(safeDate.getUTCSeconds()) +
    'Z'
  );
}

function escapeICSText(input: string): string {
  return String(input || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Generates an RFC 5545 .ics calendar payload for one or multiple sports events
 * with IST (Asia/Kolkata) timezone metadata and VALARM reminder.
 */
export function generateICSContent(
  events: {
    id: string;
    title: string;
    description: string;
    location: string;
    startTimeISO: string;
    durationMinutes: number;
    leadTimeMinutes?: number;
  }[]
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//APEX PITCH//IST Sports Companion//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-TIMEZONE:Asia/Kolkata',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Kolkata',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0530',
    'TZOFFSETTO:+0530',
    'TZNAME:IST',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  for (const ev of events) {
    const startDate = toStrictUTCDate(ev.startTimeISO);
    if (Number.isNaN(startDate.getTime())) continue;
    const durationMin = Math.max(15, Number(ev.durationMinutes) || 90);
    const endISO = new Date(startDate.getTime() + durationMin * 60 * 1000).toISOString();
    const leadMin =
      typeof ev.leadTimeMinutes === 'number' && Number.isFinite(ev.leadTimeMinutes) && ev.leadTimeMinutes >= 0
        ? Math.round(ev.leadTimeMinutes)
        : 15;
    const istTimeLabel = formatISOToIST12Hour(startDate.toISOString());
    const descriptionWithIST = ev.description?.includes('IST')
      ? ev.description
      : `${ev.description ? `${ev.description} | ` : ''}Start: ${istTimeLabel}`;

    lines.push(
      'BEGIN:VEVENT',
      `UID:${ev.id}@apexpitch.app`,
      `DTSTAMP:${toICSTimestamp(new Date().toISOString())}`,
      `DTSTART:${toICSTimestamp(startDate.toISOString())}`,
      `DTEND:${toICSTimestamp(endISO)}`,
      `SUMMARY:${escapeICSText(ev.title)}`,
      `DESCRIPTION:${escapeICSText(descriptionWithIST)}`,
      `LOCATION:${escapeICSText(ev.location)}`,
      'BEGIN:VALARM',
      `TRIGGER:-PT${leadMin}M`,
      'ACTION:DISPLAY',
      `DESCRIPTION:Event starting in ${leadMin} minutes!`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/**
 * Generates a Google Calendar deep-link URL for a single match or F1 session locked to Asia/Kolkata.
 */
export function generateGoogleCalendarUrl(event: {
  title: string;
  description: string;
  location: string;
  startTimeISO: string;
  durationMinutes: number;
}): string {
  const startDate = toStrictUTCDate(event.startTimeISO);
  const safeStartDate = Number.isNaN(startDate.getTime()) ? new Date() : startDate;
  const durationMin = Math.max(15, Number(event.durationMinutes) || 90);
  const endISO = new Date(safeStartDate.getTime() + durationMin * 60 * 1000).toISOString();
  const dates = `${toICSTimestamp(safeStartDate.toISOString())}/${toICSTimestamp(endISO)}`;

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates,
    details: event.description,
    location: event.location,
    ctz: 'Asia/Kolkata',
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Calculates remaining hours and minutes until an armed alarm triggers.
 */
export function calculateAlarmCountdown(
  alarm: Pick<ArmedAlarm, 'eventStartTimeISO' | 'leadTimeMinutes'>,
  nowMs: number
): {
  triggerTimeMs: number;
  remainingMs: number;
  formattedCountdown: string;
} {
  const eventStartMs = new Date(alarm.eventStartTimeISO).getTime();
  const triggerTimeMs = eventStartMs - alarm.leadTimeMinutes * 60 * 1000;
  const diffMs = Math.max(0, triggerTimeMs - nowMs);

  const totalMinutes = Math.floor(diffMs / (1000 * 60));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const formattedCountdown =
    days > 0
      ? `${days}D ${pad(hours)}H ${pad(mins)}M`
      : `${pad(hours)}H ${pad(mins)}M`;

  return {
    triggerTimeMs,
    remainingMs: diffMs,
    formattedCountdown,
  };
}

/**
 * Searches and filters Archive Vault items by query string and sport filter.
 */
export function filterArchiveItems(
  items: ArchiveItem[],
  query: string,
  sportFilter: SportFilter
): ArchiveItem[] {
  const bySport = items.filter((item) =>
    sportFilter === 'ALL' ? true : item.sport === sportFilter
  );
  if (!query.trim()) return bySport;

  return rankFuzzyItems(bySport, query, (item) => {
    if (item.sport === 'FOOTBALL') {
      return [
        item.competition,
        item.matchweek,
        item.homeTeam.name,
        item.homeTeam.code,
        item.awayTeam.name,
        item.awayTeam.code,
        item.venue,
        ...item.timeline.map((t) => t.player),
      ];
    }
    return [
      item.grandPrixName,
      item.circuitName,
      item.fastestLap.driverName,
      item.fastestLap.driverCode,
      ...item.podium.flatMap((p) => [p.driverName, p.driverCode, p.constructorName]),
      ...item.classificationTop10.flatMap((c) => [
        c.driverName,
        c.driverCode,
        c.constructorName,
      ]),
    ];
  });
}

/**
 * Formats a given UTC timestamp into a live 12-hour IST Clock string "HH:MM:SS AM/PM IST" (UTC+5:30).
 */
export function formatISTClock(nowMs: number = Date.now()): string {
  // IST is UTC + 5 hours 30 minutes (19800000 ms)
  const istDate = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hours24 = istDate.getUTCHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const hh = pad(hours12);
  const mm = pad(istDate.getUTCMinutes());
  const ss = pad(istDate.getUTCSeconds());
  return `${hh}:${mm}:${ss} ${period} IST`;
}

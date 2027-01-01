import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bell,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  EyeOff,
  MapPin,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import {
  ArmedAlarm,
  ClashDetectorSettings,
  ClashFilterMode,
  ClashPair,
  ClashTypeMode,
  F1Weekend,
  FootballMatch,
  PrefetchCacheEntry,
  SportFilter,
  TeamInfo,
  TimeWindow,
} from '../types/sports';
import {
  buildPrefetchEntry,
  detectScheduleClashes,
  evaluateF1SessionRuntimeStatus,
  evaluateF1WeekendLiveStatus,
  filterF1Weekends,
  filterFootballMatches,
  getUpcomingEventsToPrefetch,
} from '../utils/scheduleLogic';
import { formatSimpleCardTime, evaluateStrictEventStatus } from '../services/apiClient';
import {
  enrichF1WeekendWithStartingGrids,
  fetchF1SeasonCalendar,
} from '../services/f1AutoSync';
import { matchesFuzzy, rankFuzzyItems } from '../utils/fuzzySearch';
import { getPlatformAlarmLabels, buildAppleShortcutsUrl } from '../utils/platform';
import { OfficialLogo } from './OfficialLogo';
import { TyreCompoundBadge, WhiteTrackMap } from './CircuitSvg';
import { F1_LOGOS } from '../data/logos';

const DEFAULT_CLASH_SETTINGS: ClashDetectorSettings = {
  enabled: true,
  filterMode: 'FOLLOWED_ONLY',
  clashTypeMode: 'ALL_CLASHES',
  customTeamCodes: ['MCI', 'SAN', 'KBFC', 'RMA', 'BAR', 'ARS', 'LIV'],
  keySessionsOnly: false,
  bufferMinutes: 0,
  dismissedClashIds: [],
};

interface ScheduleTabProps {
  matches: FootballMatch[];
  f1Weekends: F1Weekend[];
  allTeams: TeamInfo[];
  followedTeamCodes: string[];
  armedAlarms: ArmedAlarm[];
  isOnline: boolean;
  isSyncingLiveApi: boolean;
  liveApiSources: string[];
  onSyncLiveSportsApi: () => void;
  prefetchCache: Record<string, PrefetchCacheEntry>;
  onRegisterPrefetchedEntries: (entries: PrefetchCacheEntry[]) => void;
  onOpenAlarmDrawer: (target: {
    id: string;
    parentId?: string;
    sport: 'FOOTBALL' | 'F1';
    title: string;
    subtitle: string;
    eventStartTimeISO: string;
    istTimeLabel: string;
  }) => void;
  onToggleSamsungAlarm?: (target: {
    id: string;
    parentId?: string;
    sport: 'FOOTBALL' | 'F1';
    title: string;
    subtitle: string;
    eventStartTimeISO: string;
    istTimeLabel: string;
  }) => void;
  onArmDualClashAlarms: (clash: ClashPair) => void;
  onExportSingleCalendarEvent: (event: {
    id: string;
    parentId?: string;
    sport?: 'FOOTBALL' | 'F1';
    title: string;
    description: string;
    location: string;
    startTimeISO: string;
    durationMinutes: number;
    mode?: 'ICS' | 'GOOGLE_CALENDAR';
  }) => void;
  onExportArmedSessionsICS?: () => void;
  onExportFullScheduleICS?: (
    customEvents?: {
      id: string;
      title: string;
      description: string;
      location: string;
      startTimeISO: string;
      durationMinutes: number;
    }[]
  ) => void;
  clashSettings?: ClashDetectorSettings;
  onUpdateClashSettings?: (
    updater: (prev: ClashDetectorSettings) => ClashDetectorSettings
  ) => void;
  showClashDetector?: boolean;
  quickClubCodes?: string[];
}

export type ScheduleFilter =
  | { type: 'ALL_SPORTS' }
  | { type: 'FOOTBALL' }
  | { type: 'F1' }
  | { type: 'ALL_CLUBS' }
  | { type: 'MY_FEED' }
  | { type: 'CLUB'; clubId: string };

const SCHEDULE_FILTERS_STORAGE_KEY = 'apex_pitch_verified_v5_schedule_filter_v2';

interface PersistedScheduleFilters {
  filter: ScheduleFilter;
  customSports: Array<'FOOTBALL' | 'F1'>;
  customTeamCodes: string[];
}

function isValidScheduleFilter(raw: unknown): raw is ScheduleFilter {
  if (!raw || typeof raw !== 'object') return false;
  const f = raw as Record<string, unknown>;
  if (
    f.type === 'ALL_SPORTS' ||
    f.type === 'FOOTBALL' ||
    f.type === 'F1' ||
    f.type === 'ALL_CLUBS' ||
    f.type === 'MY_FEED'
  ) {
    return true;
  }
  return f.type === 'CLUB' && typeof f.clubId === 'string' && f.clubId.trim().length > 0;
}

function loadScheduleFilters(): PersistedScheduleFilters {
  const defaults: PersistedScheduleFilters = {
    filter: { type: 'ALL_SPORTS' },
    customSports: ['FOOTBALL', 'F1'],
    customTeamCodes: [],
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(SCHEDULE_FILTERS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedScheduleFilters>;
    return {
      filter: isValidScheduleFilter(parsed.filter)
        ? parsed.filter
        : { type: 'ALL_SPORTS' },
      customSports: Array.isArray(parsed.customSports)
        ? parsed.customSports.filter((s): s is 'FOOTBALL' | 'F1' => s === 'FOOTBALL' || s === 'F1')
        : ['FOOTBALL', 'F1'],
      customTeamCodes: Array.isArray(parsed.customTeamCodes)
        ? parsed.customTeamCodes.filter((c): c is string => typeof c === 'string' && c.length > 0)
        : [],
    };
  } catch {
    return defaults;
  }
}

export const ScheduleTab: React.FC<ScheduleTabProps> = ({
  matches,
  f1Weekends,
  allTeams,
  followedTeamCodes,
  armedAlarms,
  isOnline,
  isSyncingLiveApi,
  prefetchCache,
  onRegisterPrefetchedEntries,
  onOpenAlarmDrawer,
  onToggleSamsungAlarm,
  onArmDualClashAlarms,
  onExportSingleCalendarEvent,
  onExportArmedSessionsICS,
  onExportFullScheduleICS,
  clashSettings: externalClashSettings,
  onUpdateClashSettings,
  showClashDetector = true,
  quickClubCodes = [],
}) => {
  const [initialFilters] = useState<PersistedScheduleFilters>(() => loadScheduleFilters());
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('THIS_WEEK');
  // Single-source-of-truth unified filter state machine (zero competing states!)
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>(initialFilters.filter);
  const [customSports, setCustomSports] = useState<Array<'FOOTBALL' | 'F1'>>(initialFilters.customSports);
  const [customTeamCodes, setCustomTeamCodes] = useState<string[]>(initialFilters.customTeamCodes);
  const [showCustomFeedModal, setShowCustomFeedModal] = useState<boolean>(false);

  // Pure derived read-only projections (impossible to go out of sync with scheduleFilter!)
  const sportFilter: SportFilter =
    scheduleFilter.type === 'F1'
      ? 'F1'
      : scheduleFilter.type === 'FOOTBALL' ||
        scheduleFilter.type === 'ALL_CLUBS' ||
        scheduleFilter.type === 'CLUB'
      ? 'FOOTBALL'
      : 'ALL';
  const selectedTeamCode: string =
    scheduleFilter.type === 'MY_FEED'
      ? 'CUSTOM'
      : scheduleFilter.type === 'CLUB'
      ? scheduleFilter.clubId
      : 'ALL_TEAMS';
  const showFootballSection =
    scheduleFilter.type === 'ALL_SPORTS' ||
    scheduleFilter.type === 'FOOTBALL' ||
    scheduleFilter.type === 'ALL_CLUBS' ||
    scheduleFilter.type === 'CLUB' ||
    (scheduleFilter.type === 'MY_FEED' && customSports.includes('FOOTBALL'));
  const showF1Section =
    scheduleFilter.type === 'ALL_SPORTS' ||
    scheduleFilter.type === 'F1' ||
    (scheduleFilter.type === 'MY_FEED' && customSports.includes('F1'));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const payload: PersistedScheduleFilters = {
        filter: scheduleFilter,
        customSports,
        customTeamCodes,
      };
      window.localStorage.setItem(SCHEDULE_FILTERS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [scheduleFilter, customSports, customTeamCodes]);
  const [teamSearchQuery, setTeamSearchQuery] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [localClashSettings, setLocalClashSettings] =
    useState<ClashDetectorSettings>(DEFAULT_CLASH_SETTINGS);
  const [clashHubExpanded, setClashHubExpanded] = useState<boolean>(false);
  const [showClashManager, setShowClashManager] = useState<boolean>(false);
  const [expandedClashId, setExpandedClashId] = useState<string | null>(null);
  const [showAllClashes, setShowAllClashes] = useState<boolean>(false);
  const [showExportCalendarModal, setShowExportCalendarModal] =
    useState<boolean>(false);

  const effectiveClashSettings = externalClashSettings ?? localClashSettings;
  const updateClashSettings = (
    updater: (prev: ClashDetectorSettings) => ClashDetectorSettings
  ) => {
    if (onUpdateClashSettings) {
      onUpdateClashSettings(updater);
    } else {
      setLocalClashSettings(updater);
    }
  };

  // Dynamic F1 Season Switcher: Current Season + Last 2 Years + Next Season (e.g. 2024 | 2025 | 2026 | 2027, or in 2030 -> 2028 | 2029 | 2030 | 2031)
  const currentSeasonYear = new Date().getUTCFullYear();
  const availableF1Seasons = useMemo(
    () => [
      currentSeasonYear - 2,
      currentSeasonYear - 1,
      currentSeasonYear,
      currentSeasonYear + 1,
    ],
    [currentSeasonYear]
  );
  const [selectedF1Season, setSelectedF1Season] =
    useState<number>(currentSeasonYear);
  const [seasonWeekendsMap, setSeasonWeekendsMap] = useState<
    Record<number, F1Weekend[]>
  >({});

  // Progressive Disclosure Detail Bottom Sheets / Modals
  const [selectedMatchModal, setSelectedMatchModal] =
    useState<FootballMatch | null>(null);
  const [matchActionTray, setMatchActionTray] = useState<'NONE' | 'CALENDAR' | 'ALARM'>('NONE');
  const [selectedWeekendModal, setSelectedWeekendModal] =
    useState<F1Weekend | null>(null);
  const [expandedModalSessionId, setExpandedModalSessionId] =
    useState<string | null>(null);

  const openF1WeekendModal = (wknd: F1Weekend, preferredSessionId?: string) => {
    setSelectedWeekendModal(wknd);
    // Only expand a session's results if the user explicitly pressed that session
    setExpandedModalSessionId(preferredSessionId || null);
  };

  const [activeVisibleIndex, setActiveVisibleIndex] = useState<number>(0);
  const [visibleMatchLimit, setVisibleMatchLimit] = useState<number>(30);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  // Reset pagination when filters change so users always start at the top of the new view
  useEffect(() => {
    setVisibleMatchLimit(30);
  }, [timeWindow, scheduleFilter, teamSearchQuery]);

  // Sync dynamic F1 calendar from OpenF1 when season changes
  useEffect(() => {
    let cancelled = false;
    fetchF1SeasonCalendar(selectedF1Season)
      .then((weekends) => {
        if (!cancelled && Array.isArray(weekends) && weekends.length > 0) {
          setSeasonWeekendsMap((prev) => ({
            ...prev,
            [selectedF1Season]: weekends,
          }));
        }
      })
      .catch(() => {
        // Fallback already in state
      });
    return () => {
      cancelled = true;
    };
  }, [selectedF1Season]);

  const f1ConstructorCodes = useMemo(
    () => allTeams.filter((t) => t.sport === 'F1').map((t) => t.code),
    [allTeams]
  );

  const footballClubObjects = useMemo(
    () => allTeams.filter((t) => t.sport === 'FOOTBALL'),
    [allTeams]
  );

  const followedTeamObjects = useMemo(
    () => allTeams.filter((t) => followedTeamCodes.includes(t.code)),
    [allTeams, followedTeamCodes]
  );

  const filteredMatches = useMemo(() => {
    if (selectedTeamCode === 'CUSTOM') {
      if (!customSports.includes('FOOTBALL')) return [];
      const base = filterFootballMatches(
        matches,
        timeWindow,
        'FOOTBALL',
        'ALL_TEAMS',
        followedTeamCodes,
        teamSearchQuery
      );
      if (customTeamCodes.length === 0) return base;
      const selectedCodesUpper = new Set(customTeamCodes.map((c) => c.toUpperCase()));
      const selectedNormNames = new Set(
        allTeams
          .filter((t) => selectedCodesUpper.has(t.code.toUpperCase()))
          .map((t) =>
            (t.name || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .trim()
          )
          .filter(Boolean)
      );
      return base.filter((m) => {
        const hCode = (m.homeTeam.code || '').toUpperCase();
        const aCode = (m.awayTeam.code || '').toUpperCase();
        const hName = (m.homeTeam.name || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();
        const aName = (m.awayTeam.name || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();
        return (
          selectedCodesUpper.has(hCode) ||
          selectedCodesUpper.has(aCode) ||
          selectedNormNames.has(hName) ||
          selectedNormNames.has(aName)
        );
      });
    }
    return filterFootballMatches(
      matches,
      timeWindow,
      sportFilter,
      selectedTeamCode,
      followedTeamCodes,
      teamSearchQuery
    );
  }, [
    matches,
    allTeams,
    timeWindow,
    sportFilter,
    selectedTeamCode,
    followedTeamCodes,
    teamSearchQuery,
    customSports,
    customTeamCodes,
  ]);

  // Auto-focus search input when user taps the compact search icon button
  useEffect(() => {
    if (isSearchOpen) {
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 40);
    }
  }, [isSearchOpen]);

  // NOTE: Legacy rogue useEffect that reset selectedTeamCode when not in followedTeamCodes
  // has been removed permanently because it silently overwrote My Feed ('MY_FEED') on every render!

  // For Formula 1 calendar display, use the selected season's full calendar enriched with any synced sessions and post-penalty starting grids
  const activeF1SeasonCalendar = useMemo(() => {
    const nowMs = Date.now();
    if (selectedF1Season === currentSeasonYear) {
      const baseCurrent = seasonWeekendsMap[currentSeasonYear]?.length
        ? seasonWeekendsMap[currentSeasonYear]
        : f1Weekends;
      return baseCurrent.map((wknd) => {
        const syncedMatch = f1Weekends.find(
          (fw) =>
            fw.id === wknd.id ||
            (fw.round === wknd.round &&
              (fw.seasonYear ?? currentSeasonYear) ===
                (wknd.seasonYear ?? currentSeasonYear))
        );
        if (!syncedMatch || !syncedMatch.sessions?.length) {
          return enrichF1WeekendWithStartingGrids(wknd, nowMs);
        }
        const isSprint = Boolean(
          syncedMatch.isSprintWeekend ?? wknd.isSprintWeekend
        );
        const mergedSessions = wknd.sessions.map((baseSess, idx) => {
          const syncedSess =
            syncedMatch.sessions.find(
              (ss) => ss.id === baseSess.id || ss.name === baseSess.name
            ) || syncedMatch.sessions[idx];
          if (!syncedSess) return baseSess;

          const startMs = Date.parse(
            syncedSess.startTimeISO || baseSess.startTimeISO
          );
          const isFutureSess = Number.isFinite(startMs) && startMs > nowMs;

          // Always prefer live-synced OpenF1 sessionResults over static base
          const bestResults = isFutureSess
            ? undefined
            : syncedSess.sessionResults && syncedSess.sessionResults.length > 0
            ? syncedSess.sessionResults
            : baseSess.sessionResults;

          return {
            ...baseSess,
            ...syncedSess,
            name:
              isSprint && idx === 1
                ? ('Sprint Qualifying' as const)
                : isSprint && idx === 2
                ? ('Sprint' as const)
                : baseSess.name,
            status: isFutureSess
              ? ('UPCOMING' as const)
              : syncedSess.status === 'COMPLETED' ||
                baseSess.status === 'COMPLETED'
              ? ('COMPLETED' as const)
              : syncedSess.status || baseSess.status,
            fastestOrWinnerSummary: isFutureSess
              ? undefined
              : syncedSess.fastestOrWinnerSummary ||
                baseSess.fastestOrWinnerSummary,
            sessionResults: bestResults,
          };
        });

        const gpSess = mergedSessions.find((s) => s.name === 'Grand Prix');
        const gpStartMs = gpSess ? Date.parse(gpSess.startTimeISO) : NaN;
        const isFutureGP = Number.isFinite(gpStartMs) && gpStartMs > nowMs;

        return enrichF1WeekendWithStartingGrids(
          {
            ...wknd,
            status: isFutureGP
              ? mergedSessions.some(
                  (s) => s.status === 'LIVE' || s.status === 'COMPLETED'
                )
                ? 'LIVE'
                : 'UPCOMING'
              : gpSess?.status === 'COMPLETED'
              ? 'COMPLETED'
              : syncedMatch.status || wknd.status,
            winnerSummary: isFutureGP
              ? undefined
              : gpSess?.fastestOrWinnerSummary ||
                syncedMatch.winnerSummary ||
                wknd.winnerSummary,
            isSprintWeekend: isSprint,
            startingGrid: syncedMatch.startingGrid || wknd.startingGrid,
            gridPenalties: syncedMatch.gridPenalties || wknd.gridPenalties,
            sessions: mergedSessions,
          },
          nowMs
        );
      });
    }
    return (seasonWeekendsMap[selectedF1Season] || []).map((wknd) =>
      enrichF1WeekendWithStartingGrids(wknd, nowMs)
    );
  }, [selectedF1Season, currentSeasonYear, seasonWeekendsMap, f1Weekends]);

  // Keep selectedWeekendModal synced when OpenF1 finishes loading results
  useEffect(() => {
    if (!selectedWeekendModal) return;
    const updated = activeF1SeasonCalendar.find(
      (w) =>
        w.id === selectedWeekendModal.id ||
        (w.round === selectedWeekendModal.round &&
          w.seasonYear === selectedWeekendModal.seasonYear)
    );
    if (updated && updated.id === selectedWeekendModal.id && updated !== selectedWeekendModal) {
      const prevSig = `${selectedWeekendModal.status}-${selectedWeekendModal.winnerSummary}-${selectedWeekendModal.sessions.map((s) => `${s.status}:${s.sessionResults?.length || 0}`).join(',')}`;
      const nextSig = `${updated.status}-${updated.winnerSummary}-${updated.sessions.map((s) => `${s.status}:${s.sessionResults?.length || 0}`).join(',')}`;
      if (prevSig !== nextSig) {
        setSelectedWeekendModal(updated);
      }
    }
  }, [activeF1SeasonCalendar, selectedWeekendModal]);

  const filteredWeekends = useMemo(() => {
    if (sportFilter === 'FOOTBALL' && selectedTeamCode !== 'CUSTOM') return [];
    if (selectedTeamCode === 'CUSTOM' && !customSports.includes('F1')) return [];
    const normalizedQuery = teamSearchQuery.trim();
    if (normalizedQuery.length > 0) {
      const f1Teams = allTeams.filter((t) => t.sport === 'F1');
      const matchesAnyF1Constructor = f1Teams.some((t) =>
        matchesFuzzy(normalizedQuery, [t.name, t.shortName, t.code])
      );
      if (matchesAnyF1Constructor) {
        return activeF1SeasonCalendar;
      }
      return rankFuzzyItems(activeF1SeasonCalendar, normalizedQuery, (w) => [
        w.grandPrixName,
        w.officialTitle,
        w.circuitName,
        w.hostName,
        w.countryName,
        w.city,
        `round ${w.round}`,
        `r${w.round}`,
      ]);
    }
    if (selectedF1Season !== currentSeasonYear) {
      return activeF1SeasonCalendar;
    }
    if (timeWindow === 'ALL_UPCOMING') {
      return activeF1SeasonCalendar;
    }
    if (timeWindow === 'PAST_RESULTS') {
      return activeF1SeasonCalendar
        .filter(
          (w) =>
            evaluateF1WeekendLiveStatus(w) === 'COMPLETED' ||
            w.timeWindow === 'PAST_RESULTS'
        )
        .sort((a, b) => b.round - a.round);
    }
    return filterF1Weekends(
      activeF1SeasonCalendar,
      timeWindow,
      selectedTeamCode === 'CUSTOM' ? 'F1' : sportFilter,
      selectedTeamCode === 'ALL_TEAMS' || selectedTeamCode === 'CUSTOM'
        ? 'ALL_FOLLOWED'
        : selectedTeamCode,
      f1ConstructorCodes
    );
  }, [
    activeF1SeasonCalendar,
    timeWindow,
    sportFilter,
    selectedTeamCode,
    f1ConstructorCodes,
    selectedF1Season,
    teamSearchQuery,
    allTeams,
    customSports,
  ]);

  // Adjustable Clash Detector (Match × Match, Match × F1, or All Collisions)
  const clashes: ClashPair[] = useMemo(
    () =>
      detectScheduleClashes(
        matches,
        f1Weekends,
        followedTeamCodes,
        effectiveClashSettings.filterMode,
        effectiveClashSettings.customTeamCodes,
        effectiveClashSettings
      ),
    [matches, f1Weekends, followedTeamCodes, effectiveClashSettings]
  );

  const clashByMatchId = useMemo(() => {
    const map: Record<string, ClashPair[]> = {};
    for (const c of clashes) {
      if (!map[c.footballMatchId]) map[c.footballMatchId] = [];
      map[c.footballMatchId].push(c);
      if (c.secondFootballMatchId) {
        if (!map[c.secondFootballMatchId]) map[c.secondFootballMatchId] = [];
        map[c.secondFootballMatchId].push(c);
      }
    }
    return map;
  }, [clashes]);

  // Unified ordered event IDs for offline-first scroll lookahead pre-fetching
  const orderedEvents = useMemo(
    () => [...filteredMatches, ...filteredWeekends],
    [filteredMatches, filteredWeekends]
  );

  const orderedEventIds = useMemo(
    () => orderedEvents.map((e) => e.id),
    [orderedEvents]
  );

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const eventId = entry.target.getAttribute('data-event-id');
            if (eventId) {
              const idx = orderedEventIds.indexOf(eventId);
              if (idx !== -1) setActiveVisibleIndex(idx);
            }
          }
        }
      },
      { threshold: 0.25 }
    );

    Object.values(cardRefs.current).forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [orderedEventIds]);

  useEffect(() => {
    const toPrefetchIds = getUpcomingEventsToPrefetch(
      orderedEventIds,
      activeVisibleIndex,
      3,
      isOnline,
      prefetchCache,
      Date.now()
    );
    if (toPrefetchIds.length === 0) return;

    const newEntries: PrefetchCacheEntry[] = [];
    for (const id of toPrefetchIds) {
      const found = orderedEvents.find((ev) => ev.id === id);
      if (found) {
        newEntries.push(buildPrefetchEntry(found, 'PREFETCH_ENGINE'));
      }
    }
    if (newEntries.length > 0) {
      onRegisterPrefetchedEntries(newEntries);
    }
  }, [
    orderedEventIds,
    orderedEvents,
    activeVisibleIndex,
    isOnline,
    prefetchCache,
    onRegisterPrefetchedEntries,
  ]);

  const isAlarmArmed = (id: string) => armedAlarms.some((a) => a.id === id);

  // Group football matches by date label (paginated cleanly for 60fps mobile rendering on full-season calendars)
  const visibleMatches = useMemo(
    () =>
      timeWindow === 'ALL_UPCOMING' && teamSearchQuery.trim().length === 0
        ? filteredMatches.slice(0, visibleMatchLimit)
        : filteredMatches,
    [filteredMatches, timeWindow, visibleMatchLimit, teamSearchQuery]
  );
  const remainingMatchesCount = Math.max(
    0,
    filteredMatches.length - visibleMatches.length
  );

  const matchesByDate = useMemo(() => {
    const groups: { dateLabel: string; monthLabel: string; items: FootballMatch[] }[] = [];
    for (const m of visibleMatches) {
      const isFinished =
        m.liveStatus === 'FINAL' || m.timeWindow === 'PAST_RESULTS';
      const groupLabel =
        (timeWindow === 'THIS_WEEK' || timeWindow === 'NEXT_WEEK') && isFinished
          ? `${m.istDateLabel} • COMPLETED`
          : m.istDateLabel;
      const startDt = new Date(m.startTimeISO);
      const monthLabel = Number.isNaN(startDt.getTime())
        ? ''
        : startDt
            .toLocaleDateString('en-US', {
              timeZone: 'Asia/Kolkata',
              month: 'long',
              year: 'numeric',
            })
            .toUpperCase();
      const existing = groups.find((g) => g.dateLabel === groupLabel);
      if (existing) {
        existing.items.push(m);
      } else {
        groups.push({ dateLabel: groupLabel, monthLabel, items: [m] });
      }
    }
    return groups;
  }, [visibleMatches, timeWindow]);

  // Identify the active LIVE or Next Up F1 Grand Prix (e.g. Round 21 Brazil in 2026)
  const nextHeroWeekend = useMemo(() => {
    const liveWknd = filteredWeekends.find(
      (w) => evaluateF1WeekendLiveStatus(w) === 'LIVE'
    );
    if (liveWknd) return liveWknd;
    const explicitNext = filteredWeekends.find((w) => w.isNextRace);
    if (explicitNext) return explicitNext;
    const upcoming = filteredWeekends.find(
      (w) => evaluateF1WeekendLiveStatus(w) === 'UPCOMING'
    );
    return upcoming || null;
  }, [filteredWeekends]);

  const activeClashTypeMode: ClashTypeMode =
    effectiveClashSettings.clashTypeMode || 'ALL_CLASHES';

  return (
    <div className="pb-24 space-y-4">
      {/* Top Filter Controls: Time Window + Collapsible Search Icon + Minimal Filter Chips */}
      <div className="bg-[#121316] border-b border-[#1E2028] px-4 py-3 space-y-2.5">
        <div className="flex items-center gap-1.5">
          {/* Time Window Segmented Switcher */}
          <div
            role="tablist"
            aria-label="Schedule Time Window"
            className="flex-1 grid grid-cols-4 bg-[#0A0A0C] p-1 rounded-xl border border-[#1E2028] gap-1"
          >
            {(
              [
                { id: 'PAST_RESULTS', label: 'Past' },
                { id: 'THIS_WEEK', label: 'This Week' },
                { id: 'NEXT_WEEK', label: 'Next Week' },
                { id: 'ALL_UPCOMING', label: 'All' },
              ] as const
            ).map((tab) => {
              const active = timeWindow === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTimeWindow(tab.id)}
                  className={`min-h-[32px] px-1 py-1 text-[10px] min-[380px]:text-[11px] font-semibold rounded-lg transition-colors truncate cursor-pointer ${
                    active
                      ? 'bg-[#181A20] text-[#F8FAFC] shadow-sm font-bold'
                      : 'text-[#8E95A5] hover:text-[#F8FAFC]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Compact Icon-Only Collapsible Search Trigger */}
          <button
            type="button"
            onClick={() => {
              if (isSearchOpen && !teamSearchQuery.trim()) {
                setIsSearchOpen(false);
              } else {
                setIsSearchOpen((prev) => !prev);
              }
            }}
            data-testid="toggle-schedule-search-btn"
            aria-expanded={isSearchOpen}
            aria-label={isSearchOpen ? 'Close search' : 'Search clubs and Grand Prix'}
            className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 active:scale-[0.95] transition-all cursor-pointer"
            style={{
              backgroundColor:
                isSearchOpen || teamSearchQuery.trim().length > 0
                  ? 'var(--accent-primary-soft)'
                  : 'var(--bg-primary)',
              border: `1px solid ${
                isSearchOpen || teamSearchQuery.trim().length > 0
                  ? 'var(--accent-primary)'
                  : 'var(--border-subtle)'
              }`,
              color:
                isSearchOpen || teamSearchQuery.trim().length > 0
                  ? 'var(--accent-primary)'
                  : 'var(--text-muted)',
            }}
          >
            <Search className="w-4 h-4 stroke-[2]" />
          </button>
        </div>

        {/* Expandable Search Input (hidden by default until 🔍 is tapped) */}
        {(isSearchOpen || teamSearchQuery.trim().length > 0) && (
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={teamSearchQuery}
              onChange={(e) => setTeamSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setTeamSearchQuery('');
                  setIsSearchOpen(false);
                }
              }}
              placeholder="Search club or Grand Prix (e.g., Man City, Santos, KBFC)..."
              aria-label="Search fixtures by team or Grand Prix"
              data-testid="schedule-team-search-input"
              className="w-full h-9 pl-8 pr-20 rounded-xl bg-[var(--bg-primary)] border border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 transition-colors"
            />
            <div className="absolute right-2 flex items-center gap-1">
              {teamSearchQuery.trim().length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[var(--accent-primary)]/15 border border-[var(--accent-primary)]/30 text-[10px] font-bold text-[var(--accent-primary)] tabular-nums">
                  {filteredMatches.length + filteredWeekends.length}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setTeamSearchQuery('');
                  setIsSearchOpen(false);
                }}
                aria-label="Clear and close search"
                data-testid="clear-team-search-btn"
                className="w-6 h-6 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] active:scale-[0.95] transition-all cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Minimal Streamlined Filter Bar (ONLY Sport Filters + Quick Club Chips — no Export Calendar clutter) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { type: 'ALL_SPORTS', label: 'All Sports' },
              { type: 'FOOTBALL', label: 'Football' },
              { type: 'F1', label: 'Formula 1' },
            ] as const
          ).map((sport) => {
            const active = scheduleFilter.type === sport.type;
            return (
              <button
                key={sport.type}
                type="button"
                onClick={() => setScheduleFilter({ type: sport.type })}
                className={`min-h-[30px] px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 active:scale-[0.97] transition-all cursor-pointer ${
                  active
                    ? sport.type === 'F1'
                      ? 'bg-[#E10600] text-[#F8FAFC]'
                      : 'bg-[#F8FAFC] text-[#0A0A0C]'
                    : 'bg-[#181A20] text-[#8E95A5] hover:text-[#F8FAFC] border border-[#1E2028]'
                }`}
              >
                {sport.label}
              </button>
            );
          })}

          <span className="h-4 w-[1px] bg-[#1E2028] shrink-0 mx-0.5" />

          <button
            type="button"
            data-testid="filter-all-teams-btn"
            onClick={() => setScheduleFilter({ type: 'ALL_CLUBS' })}
            className={`min-h-[30px] px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 active:scale-[0.97] transition-all cursor-pointer ${
              scheduleFilter.type === 'ALL_CLUBS'
                ? 'bg-[#F8FAFC] text-[#0A0A0C] font-bold'
                : 'bg-[#181A20] text-[#8E95A5] hover:text-[#F8FAFC] border border-[#1E2028]'
            }`}
          >
            All Clubs
          </button>

          {quickClubCodes.map((code) => {
            const clubObj = allTeams.find((t) => t.code === code && t.sport === 'FOOTBALL');
            if (!clubObj) return null;
            const isSelected =
              scheduleFilter.type === 'CLUB' && scheduleFilter.clubId === clubObj.code;
            return (
              <button
                key={clubObj.code}
                type="button"
                data-testid={`quick-club-${clubObj.code.toLowerCase()}`}
                onClick={() =>
                  setScheduleFilter(
                    isSelected
                      ? { type: 'ALL_CLUBS' }
                      : { type: 'CLUB', clubId: clubObj.code }
                  )
                }
                aria-pressed={isSelected}
                className={`min-h-[30px] px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.97] transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#F8FAFC] text-[#0A0A0C] font-bold'
                    : 'bg-[#181A20] text-[#F8FAFC] border border-[#1E2028] hover:border-[#8E95A5]/40'
                }`}
              >
                <OfficialLogo
                  src={clubObj.logoUrl}
                  alt={clubObj.shortName}
                  size="xs"
                  fallbackCode={clubObj.code}
                />
                <span>{clubObj.shortName}</span>
              </button>
            );
          })}

          <span className="h-4 w-[1px] bg-[#1E2028] shrink-0 mx-0.5" />

          {/* Minimal Custom Filter ("My Feed") Pill */}
          <div className="inline-flex items-center shrink-0">
            <button
              type="button"
              data-testid="custom-feed-filter-btn"
              onClick={(e) => {
                e.stopPropagation();
                if (scheduleFilter.type === 'MY_FEED') {
                  setShowCustomFeedModal(true);
                } else {
                  setScheduleFilter({ type: 'MY_FEED' });
                }
              }}
              aria-pressed={scheduleFilter.type === 'MY_FEED'}
              className={`min-h-[30px] pl-2.5 pr-2 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 active:scale-[0.97] transition-all cursor-pointer ${
                scheduleFilter.type === 'MY_FEED'
                  ? 'bg-emerald-500 text-[#0A0A0C] font-bold'
                  : 'bg-[#181A20] text-[#F8FAFC] border border-[#1E2028] hover:border-emerald-500/40'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3 stroke-[2]" />
              <span>My Feed</span>
            </button>
            <button
              type="button"
              data-testid="custom-feed-edit-btn"
              onClick={(e) => {
                e.stopPropagation();
                setShowCustomFeedModal(true);
              }}
              aria-label="Customize My Feed clubs and sports"
              title="Customize My Feed"
              className={`ml-1 h-[30px] w-[30px] rounded-full border flex items-center justify-center shrink-0 active:scale-[0.95] transition-all cursor-pointer ${
                scheduleFilter.type === 'MY_FEED'
                  ? 'bg-[#181A20] border-emerald-500/50 text-emerald-400'
                  : 'bg-[#181A20] border-[#1E2028] text-[#8E95A5] hover:text-[#F8FAFC]'
              }`}
            >
              <Settings2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Lightweight Custom "My Feed" Checklist Modal rendered via Portal so header overflow/blur never clips it */}
      {showCustomFeedModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Customize My Feed"
            data-testid="custom-feed-modal"
            onClick={() => setShowCustomFeedModal(false)}
            className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[430px] max-h-[82vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-[#1E2028] bg-[#121316] text-[#F8FAFC] p-4 space-y-4 shadow-2xl pb-[calc(1rem+env(safe-area-inset-bottom))]"
            >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-extrabold">Customize My Feed</h3>
                <p className="text-[11px] text-[#8E95A5]">
                  Pick the exact sports &amp; clubs shown in your Custom view.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomFeedModal(false)}
                aria-label="Close My Feed editor"
                className="w-8 h-8 rounded-full border border-[#1E2028] bg-[#181A20] flex items-center justify-center text-[#8E95A5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8E95A5]">
                Sports
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'FOOTBALL', label: 'Football' },
                    { id: 'F1', label: 'Formula 1' },
                  ] as const
                ).map((sp) => {
                  const checked = customSports.includes(sp.id);
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        setCustomSports((prev) =>
                          prev.includes(sp.id)
                            ? prev.filter((x) => x !== sp.id)
                            : [...prev, sp.id]
                        )
                      }
                      className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-between cursor-pointer ${
                        checked
                          ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                          : 'bg-[#181A20] border-[#1E2028] text-[#8E95A5]'
                      }`}
                    >
                      <span>{sp.label}</span>
                      {checked && <Check className="w-3.5 h-3.5" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#8E95A5]">
                  Football Clubs ({customTeamCodes.length} selected)
                </span>
                {customTeamCodes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCustomTeamCodes([])}
                    className="text-[10px] font-semibold text-amber-400 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5 max-h-[260px] overflow-y-auto pr-0.5">
                {allTeams
                  .filter((t) => t.sport === 'FOOTBALL')
                  .map((team) => {
                    const checked = customTeamCodes.includes(team.code);
                    return (
                      <button
                        key={team.code}
                        type="button"
                        onClick={() =>
                          setCustomTeamCodes((prev) =>
                            prev.includes(team.code)
                              ? prev.filter((c) => c !== team.code)
                              : [...prev, team.code]
                          )
                        }
                        className={`px-2.5 py-2 rounded-xl border text-[11px] font-semibold flex items-center gap-2 text-left cursor-pointer ${
                          checked
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-[#F8FAFC]'
                            : 'bg-[#181A20] border-[#1E2028] text-[#8E95A5]'
                        }`}
                      >
                        {team.logoUrl && (
                          <OfficialLogo
                            src={team.logoUrl}
                            alt={team.shortName}
                            size="xs"
                            fallbackCode={team.code}
                          />
                        )}
                        <span className="truncate flex-1">{team.shortName}</span>
                        {checked && <Check className="w-3 h-3 text-emerald-400 shrink-0" />}
                      </button>
                    );
                  })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setScheduleFilter({ type: 'MY_FEED' });
                setShowCustomFeedModal(false);
              }}
              className="w-full py-2.5 rounded-xl bg-emerald-500 text-[#0A0A0C] text-xs font-extrabold cursor-pointer"
            >
              Apply My Feed
            </button>
            </div>
          </div>,
          document.body
        )}

      {/* BULK CALENDAR EXPORT MODAL (OPTION A: ARMED SESSIONS ONLY | OPTION B: FULL SEASON / WEEKEND SCHEDULE) */}
      {showExportCalendarModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Export Calendar Options"
          data-testid="bulk-export-calendar-modal"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-[430px] rounded-t-2xl sm:rounded-2xl border border-[#1E2028] bg-[#121316] text-[#F8FAFC] shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]">
            <div className="px-4 py-3.5 border-b border-[#1E2028] bg-[#181A20] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <CalendarPlus className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-[#F8FAFC] truncate">
                    Export &amp; Sync Calendar (.ICS)
                  </h3>
                  <p className="text-[11px] text-[#8E95A5] truncate">
                    Includes 15-minute VALARM popup reminders
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExportCalendarModal(false)}
                aria-label="Close Export Calendar Modal"
                className="h-8 w-8 rounded-lg border border-[#1E2028] flex items-center justify-center text-[#8E95A5] hover:text-[#F8FAFC]"
              >
                <X className="w-4 h-4 stroke-[1.5]" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {/* Option A: Export Armed Sessions Only */}
              <button
                type="button"
                data-testid="export-armed-sessions-only-btn"
                onClick={() => {
                  setShowExportCalendarModal(false);
                  if (onExportArmedSessionsICS) {
                    onExportArmedSessionsICS();
                  }
                }}
                className="w-full text-left p-3.5 rounded-xl border border-[#1E2028] bg-[#181A20] hover:border-amber-400/50 transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#F8FAFC] flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Export Armed Sessions Only</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/30 text-[10px] font-bold text-amber-300 tabular-nums">
                    {armedAlarms.length} Armed
                  </span>
                </div>
                <p className="text-[11px] text-[#8E95A5] leading-relaxed">
                  Generates a multi-event .ics file containing solely matches and F1 sessions with active/armed alerts.
                </p>
              </button>

              {/* Option B: Export Full Season / Weekend Schedule */}
              <button
                type="button"
                data-testid="export-full-schedule-btn"
                onClick={() => {
                  setShowExportCalendarModal(false);
                  const upcomingMatchesToExport = (
                    filteredMatches.length > 0 ? filteredMatches : matches
                  )
                    .filter(
                      (m) =>
                        m.liveStatus !== 'FINAL' &&
                        m.timeWindow !== 'PAST_RESULTS'
                    )
                    .map((m) => ({
                      id: m.id,
                      title: `${m.homeTeam.name} vs ${m.awayTeam.name} (${m.competition})`,
                      description: `${m.competition} (${m.matchweek})`,
                      location: `${m.venue}, ${m.city}`,
                      startTimeISO: m.startTimeISO,
                      durationMinutes: m.durationMinutes,
                    }));

                  const upcomingF1ToExport = (
                    filteredWeekends.length > 0 ? filteredWeekends : f1Weekends
                  )
                    .filter((w) => w.status !== 'COMPLETED')
                    .flatMap((w) =>
                      w.sessions.map((s) => ({
                        id: s.id,
                        title: `F1 ${w.grandPrixName} — ${s.name}`,
                        description: `${w.officialTitle} (${s.shortLabel})`,
                        location: `${w.circuitName}, ${w.city}`,
                        startTimeISO: s.startTimeISO,
                        durationMinutes: s.durationMinutes,
                      }))
                    );

                  const combined = [
                    ...upcomingMatchesToExport,
                    ...upcomingF1ToExport,
                  ];
                  if (onExportFullScheduleICS) {
                    onExportFullScheduleICS(combined);
                  }
                }}
                className="w-full text-left p-3.5 rounded-xl border border-[#1E2028] bg-[#181A20] hover:border-emerald-400/50 transition-colors space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#F8FAFC] flex items-center gap-1.5">
                    <CalendarPlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Export Full Season / Weekend Schedule</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300">
                    Multi-Event .ICS
                  </span>
                </div>
                <p className="text-[11px] text-[#8E95A5] leading-relaxed">
                  Compiles all upcoming Football fixtures and F1 weekend sessions for your current view into a complete .ics calendar bundle.
                </p>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Smooth non-shifting background sync skeleton bar */}
      {isSyncingLiveApi && (
        <div className="px-4" aria-live="polite">
          <div className="rounded-xl border border-[#1E2028] bg-[#121316] px-3.5 py-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#8E95A5]">
              Updating live schedules &amp; IST kickoffs...
            </span>
            <div className="w-20 h-1.5 rounded-md bg-[#181A20] overflow-hidden">
              <div className="h-full w-1/2 bg-emerald-400 animate-pulse rounded-md" />
            </div>
          </div>
        </div>
      )}

      {/* ADJUSTABLE CLASH DETECTOR (Visibility controlled cleanly from Settings) */}
      {showClashDetector && timeWindow !== 'PAST_RESULTS' && (
        <section className="px-4" aria-label="Schedule Clash Detector">
          <div
            data-testid="clash-detector-banner"
            className="rounded-xl border border-amber-500/40 bg-[#121316] overflow-hidden"
          >
            {/* Clash Header & Mode Filter */}
            <div className="p-3 bg-amber-500/10 border-b border-amber-500/20 space-y-2.5">
              <div className="flex items-center justify-between gap-2 overflow-hidden">
                <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                  <span className="w-6 h-6 rounded-lg bg-amber-400 text-[#0A0A0C] flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-3.5 h-3.5 stroke-[2]" />
                  </span>
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="text-[11px] font-bold text-amber-400 flex items-center gap-1 whitespace-nowrap">
                      <span className="shrink-0">CLASH</span>
                      <span className="shrink-0">•</span>
                      <span className="shrink-0 tabular-nums">
                        {effectiveClashSettings.enabled
                          ? `${clashes.length} OVERLAPS`
                          : 'OFF'}
                      </span>
                    </div>
                    <div className="text-[10px] text-[#8E95A5] truncate">
                      Match × Match &amp; Match × F1 Collision Manager
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid="clash-detector-manage-btn"
                    onClick={() => setShowClashManager((prev) => !prev)}
                    aria-expanded={showClashManager}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors shrink-0 ${
                      showClashManager
                        ? 'bg-amber-400 text-[#0A0A0C] border-amber-400 font-bold'
                        : 'border-amber-400/30 bg-[#181A20] text-[#F8FAFC] hover:border-amber-400'
                    }`}
                  >
                    <Settings2 className="w-3 h-3 stroke-[1.75]" />
                    <span>Manage</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setClashHubExpanded((prev) => !prev)}
                    aria-expanded={clashHubExpanded}
                    className="px-2 py-1 rounded-lg border border-amber-400/30 bg-[#181A20] text-[11px] font-semibold text-[#F8FAFC] flex items-center gap-1 shrink-0"
                  >
                    <Tv className="w-3 h-3 stroke-[1.5] text-amber-400" />
                    <span>{clashHubExpanded ? 'Hide' : 'Show'}</span>
                    {clashHubExpanded ? (
                      <ChevronUp className="w-3 h-3 stroke-[1.5]" />
                    ) : (
                      <ChevronDown className="w-3 h-3 stroke-[1.5]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Clash Team Scope Selector Badges (Visible only when expanded via Show) */}
              {clashHubExpanded && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400 shrink-0 mr-0.5" />
                  {(
                    [
                      {
                        id: 'FOLLOWED_ONLY' as ClashFilterMode,
                        label: 'My Favorites Only',
                      },
                      {
                        id: 'MCI_SAN_ONLY' as ClashFilterMode,
                        label: 'Man City, Santos & Blasters',
                      },
                      {
                        id: 'CUSTOM_TEAMS' as ClashFilterMode,
                        label: 'Custom Clubs',
                      },
                      {
                        id: 'ALL_MATCHES' as ClashFilterMode,
                        label: 'All Matches',
                      },
                    ] as const
                  ).map((mode) => {
                    const active = effectiveClashSettings.filterMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          updateClashSettings((prev) => ({
                            ...prev,
                            enabled: true,
                            filterMode: mode.id,
                          }));
                          if (mode.id === 'CUSTOM_TEAMS') {
                            setShowClashManager(true);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-amber-400 text-[#0A0A0C] font-bold'
                            : 'bg-[#181A20] text-[#8E95A5] border border-[#1E2028] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Expandable Clash Detector Management Drawer */}
              {showClashManager && (
                <div
                  data-testid="clash-detector-management-panel"
                  className="p-3 rounded-xl bg-[#121316] border border-amber-400/30 space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#F8FAFC]">
                      Clash Detection Engine
                    </span>
                    <button
                      type="button"
                      data-testid="clash-detector-toggle-enabled"
                      onClick={() =>
                        updateClashSettings((prev) => ({
                          ...prev,
                          enabled: !prev.enabled,
                        }))
                      }
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                        effectiveClashSettings.enabled
                          ? 'bg-emerald-400 text-[#0A0A0C]'
                          : 'bg-[#181A20] text-[#8E95A5] border border-[#1E2028]'
                      }`}
                    >
                      {effectiveClashSettings.enabled ? 'ACTIVE' : 'DISABLED'}
                    </button>
                  </div>

                  {/* Collision Type Filter (All Collisions vs Match×Match vs Match×F1) */}
                  <div className="space-y-1.5 pt-1 border-t border-[#1E2028]">
                    <span className="text-[#8E95A5] text-[11px] font-semibold">
                      When to Detect Clashes (Collision Type)
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          {
                            id: 'ALL_CLASHES' as ClashTypeMode,
                            label: 'All Collisions',
                          },
                          {
                            id: 'FOOTBALL_VS_FOOTBALL' as ClashTypeMode,
                            label: 'Match × Match',
                          },
                          {
                            id: 'FOOTBALL_VS_F1' as ClashTypeMode,
                            label: 'Match × F1',
                          },
                        ] as const
                      ).map((ct) => {
                        const active = activeClashTypeMode === ct.id;
                        return (
                          <button
                            key={ct.id}
                            type="button"
                            onClick={() =>
                              updateClashSettings((prev) => ({
                                ...prev,
                                enabled: true,
                                clashTypeMode: ct.id,
                              }))
                            }
                            className={`py-1 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                              active
                                ? 'bg-amber-400 text-[#0A0A0C] font-bold'
                                : 'bg-[#181A20] text-[#8E95A5]'
                            }`}
                          >
                            {ct.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Clubs Selector when filterMode === CUSTOM_TEAMS */}
                  {effectiveClashSettings.filterMode === 'CUSTOM_TEAMS' && (
                    <div className="space-y-1.5 pt-1 border-t border-[#1E2028]">
                      <span className="text-[#8E95A5] text-[11px] font-semibold">
                        Monitored Clubs (Tap to toggle):
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {footballClubObjects.map((club) => {
                          const currentCustom =
                            effectiveClashSettings.customTeamCodes || [];
                          const selected = currentCustom.includes(club.code);
                          return (
                            <button
                              key={club.code}
                              type="button"
                              onClick={() =>
                                updateClashSettings((prev) => {
                                  const prevCodes = prev.customTeamCodes || [];
                                  const exists = prevCodes.includes(club.code);
                                  const nextCodes = exists
                                    ? prevCodes.filter((c) => c !== club.code)
                                    : [...prevCodes, club.code];
                                  return {
                                    ...prev,
                                    customTeamCodes:
                                      nextCodes.length > 0
                                        ? nextCodes
                                        : [club.code],
                                  };
                                })
                              }
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold flex items-center gap-1 border ${
                                selected
                                  ? 'bg-emerald-500/20 border-emerald-400 text-[#F8FAFC] font-bold'
                                  : 'bg-[#181A20] border-[#1E2028] text-[#8E95A5]'
                              }`}
                            >
                              <span>{club.code}</span>
                              {selected && (
                                <Check className="w-2.5 h-2.5 text-emerald-400" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1E2028]">
                    <span className="text-[#8E95A5]">F1 Session Filter</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateClashSettings((prev) => ({
                            ...prev,
                            keySessionsOnly: false,
                          }))
                        }
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          !effectiveClashSettings.keySessionsOnly
                            ? 'bg-amber-400 text-[#0A0A0C] font-bold'
                            : 'bg-[#181A20] text-[#8E95A5]'
                        }`}
                      >
                        All Sessions
                      </button>
                      <button
                        type="button"
                        data-testid="clash-key-sessions-only-btn"
                        onClick={() =>
                          updateClashSettings((prev) => ({
                            ...prev,
                            keySessionsOnly: true,
                          }))
                        }
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          effectiveClashSettings.keySessionsOnly
                            ? 'bg-amber-400 text-[#0A0A0C] font-bold'
                            : 'bg-[#181A20] text-[#8E95A5]'
                        }`}
                      >
                        Quali / Sprint / Race Only
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1E2028]">
                    <span className="text-[#8E95A5]">
                      Pre/Post Overlap Buffer
                    </span>
                    <div className="flex items-center gap-1">
                      {([0, 15, 30] as const).map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() =>
                            updateClashSettings((prev) => ({
                              ...prev,
                              bufferMinutes: mins,
                            }))
                          }
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${
                            effectiveClashSettings.bufferMinutes === mins
                              ? 'bg-amber-400 text-[#0A0A0C] font-bold'
                              : 'bg-[#181A20] text-[#8E95A5]'
                          }`}
                        >
                          {mins === 0 ? 'Exact (0m)' : `+${mins}m`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {effectiveClashSettings.dismissedClashIds.length > 0 && (
                    <div className="flex items-center justify-between pt-1 border-t border-[#1E2028]">
                      <span className="text-[#8E95A5] text-[11px]">
                        {effectiveClashSettings.dismissedClashIds.length}{' '}
                        dismissed clash(es) hidden
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateClashSettings((prev) => ({
                            ...prev,
                            dismissedClashIds: [],
                          }))
                        }
                        className="px-2 py-0.5 rounded-md bg-[#181A20] text-amber-400 border border-amber-400/30 text-[11px] font-semibold flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore All</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Clash Cards */}
            {clashHubExpanded && (
              <div className="p-3 space-y-2.5 divide-y divide-[#1E2028]">
                {!effectiveClashSettings.enabled ? (
                  <div className="text-center py-2 text-xs text-[#8E95A5] flex items-center justify-center gap-2">
                    <span>Clash Detector is currently paused.</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateClashSettings((prev) => ({
                          ...prev,
                          enabled: true,
                        }))
                      }
                      className="px-2 py-0.5 rounded-md bg-amber-400 text-[#0A0A0C] font-bold text-[11px]"
                    >
                      Enable
                    </button>
                  </div>
                ) : clashes.length === 0 ? (
                  <div className="text-center py-2 text-xs text-[#8E95A5]">
                    No overlapping fixtures
                  </div>
                ) : (
                  (() => {
                    // Pick top 2 representative clashes (1 Match×F1 + 1 Match×Match when both exist) unless showAllClashes is true
                    let displayedClashes = clashes;
                    if (!showAllClashes && clashes.length > 2) {
                      const firstF1Clash = clashes.find(
                        (c) => c.clashType !== 'FOOTBALL_VS_FOOTBALL'
                      );
                      const firstFbClash = clashes.find(
                        (c) => c.clashType === 'FOOTBALL_VS_FOOTBALL'
                      );
                      if (firstF1Clash && firstFbClash) {
                        displayedClashes = [firstF1Clash, firstFbClash];
                      } else {
                        displayedClashes = clashes.slice(0, 2);
                      }
                    }

                    const compactSessionLabel = (name?: string, short?: string): string => {
                      const clean = (name || short || 'Session').replace(/\s*\([^)]*\)/g, '').trim();
                      return clean || 'Session';
                    };

                    return (
                      <>
                        {displayedClashes.map((clash) => {
                          const isMatchVsMatch =
                            clash.clashType === 'FOOTBALL_VS_FOOTBALL' &&
                            Boolean(clash.secondFootballInfo);
                          const isExpanded = expandedClashId === clash.id;
                          const secondEventId =
                            clash.secondFootballMatchId || clash.f1SessionId;
                          const bothArmed =
                            isAlarmArmed(clash.footballMatchId) &&
                            isAlarmArmed(secondEventId);
                          const fbSimpleTime = formatSimpleCardTime(
                            clash.footballInfo.istTime12h,
                            clash.footballInfo.startTimeISO,
                            clash.footballInfo.isTimeTBD
                          );
                          const fbEndTime = clash.eventAEndTimeIST || '';
                          const f1SimpleTime = formatSimpleCardTime(
                            clash.f1Info.istTime12h,
                            clash.f1Info.startTimeISO
                          );
                          const f1EndTime = clash.eventBEndTimeIST || '';
                          const secondFbSimpleTime = clash.secondFootballInfo
                            ? formatSimpleCardTime(
                                clash.secondFootballInfo.istTime12h,
                                clash.secondFootballInfo.startTimeISO,
                                clash.secondFootballInfo.isTimeTBD
                              )
                            : f1SimpleTime;
                          const secondFbEndTime = clash.eventBEndTimeIST || '';
                          const rightTimeLabel = isMatchVsMatch ? secondFbSimpleTime : f1SimpleTime;
                          const rightEndTime = isMatchVsMatch ? secondFbEndTime : f1EndTime;
                          const rightSubLabel = isMatchVsMatch
                            ? clash.secondFootballInfo?.competition || 'Football'
                            : compactSessionLabel(clash.f1Info.sessionName, clash.f1Info.sessionShortLabel);
                          const overlapMinsLabel =
                            typeof clash.overlapMinutes === 'number' && clash.overlapMinutes > 0
                              ? `${clash.overlapMinutes} min overlap`
                              : 'Time overlap';

                          return (
                            <div
                              key={clash.id}
                              className="pt-2.5 first:pt-0 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-amber-400 font-semibold whitespace-nowrap truncate">
                                    {clash.footballInfo.istDateLabel}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase whitespace-nowrap shrink-0 ${
                                      isMatchVsMatch
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                        : 'bg-[#E10600]/20 text-[#E10600] border border-[#E10600]/40'
                                    }`}
                                  >
                                    {isMatchVsMatch ? 'MATCH × MATCH' : 'MATCH × F1'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!clash.isCompleted && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onArmDualClashAlarms(clash);
                                      }}
                                      aria-pressed={bothArmed}
                                      title={bothArmed ? 'Tap to cancel dual alert' : 'Set dual alert'}
                                      className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                        bothArmed
                                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                                          : 'bg-amber-400 text-[#0A0A0C]'
                                      }`}
                                    >
                                      <Bell className="w-2.5 h-2.5 stroke-[2]" />
                                      <span>{bothArmed ? 'Alert Set ✓' : 'Set Dual Alert'}</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    title="Dismiss this clash"
                                    aria-label={`Dismiss clash ${clash.footballInfo.homeCode} vs ${clash.footballInfo.awayCode}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updateClashSettings((prev) => ({
                                        ...prev,
                                        dismissedClashIds: [
                                          ...prev.dismissedClashIds,
                                          clash.id,
                                        ],
                                      }));
                                    }}
                                    className="p-1 rounded-md bg-[#181A20] text-[#8E95A5] hover:text-[#F8FAFC] border border-[#1E2028] shrink-0 cursor-pointer"
                                  >
                                    <EyeOff className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>

                              <div
                                className={`bg-[#181A20] rounded-xl border transition-colors overflow-hidden ${
                                  isExpanded ? 'border-amber-400/50' : 'border-[#1E2028]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedClashId((prev) =>
                                      prev === clash.id ? null : clash.id
                                    )
                                  }
                                  aria-expanded={isExpanded}
                                  data-testid={`clash-card-${clash.id}`}
                                  className="w-full p-2.5 text-left grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 hover:bg-white/[0.02] transition-colors cursor-pointer"
                                >
                                  {/* Left: First Football Match (Competition line + non-truncating time pill) */}
                                  <div className="space-y-1 min-w-0">
                                    <div className="flex items-center gap-1 min-w-0">
                                      <OfficialLogo
                                        src={clash.footballInfo.homeLogo}
                                        alt={clash.footballInfo.homeName}
                                        size="xs"
                                        fallbackCode={clash.footballInfo.homeCode}
                                      />
                                      <span className="text-xs font-bold text-[#F8FAFC] whitespace-nowrap">
                                        {clash.footballInfo.homeCode}
                                      </span>
                                      <span className="text-[10px] text-[#8E95A5] shrink-0">v</span>
                                      <OfficialLogo
                                        src={clash.footballInfo.awayLogo}
                                        alt={clash.footballInfo.awayName}
                                        size="xs"
                                        fallbackCode={clash.footballInfo.awayCode}
                                      />
                                      <span className="text-xs font-bold text-[#F8FAFC] whitespace-nowrap">
                                        {clash.footballInfo.awayCode}
                                      </span>
                                    </div>
                                    <div className="text-[10px] text-[#8E95A5] truncate">
                                      {clash.footballInfo.competition}
                                    </div>
                                    <div className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#0A0A0C] border border-[#1E2028] text-[10px] font-bold text-[#F8FAFC] tabular-nums whitespace-nowrap shrink-0">
                                      {fbSimpleTime}
                                    </div>
                                  </div>

                                  {/* Center Overlap Badge + Expand Chevron */}
                                  <div className="flex flex-col items-center gap-1 shrink-0">
                                    <span className="px-1.5 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[9px] font-bold whitespace-nowrap">
                                      {clash.overlapMinutes ? `${clash.overlapMinutes}M` : 'CLASH'}
                                    </span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3 h-3 text-amber-400" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3 text-[#8E95A5]" />
                                    )}
                                  </div>

                                  {/* Right: Second Football Match OR F1 Session (Session line + non-truncating time pill) */}
                                  {isMatchVsMatch && clash.secondFootballInfo ? (
                                    <div className="space-y-1 min-w-0 text-right flex flex-col items-end">
                                      <div className="flex items-center justify-end gap-1 min-w-0">
                                        <OfficialLogo
                                          src={clash.secondFootballInfo.homeLogo}
                                          alt={clash.secondFootballInfo.homeName}
                                          size="xs"
                                          fallbackCode={clash.secondFootballInfo.homeCode}
                                        />
                                        <span className="text-xs font-bold text-[#F8FAFC] whitespace-nowrap">
                                          {clash.secondFootballInfo.homeCode}
                                        </span>
                                        <span className="text-[10px] text-[#8E95A5] shrink-0">v</span>
                                        <OfficialLogo
                                          src={clash.secondFootballInfo.awayLogo}
                                          alt={clash.secondFootballInfo.awayName}
                                          size="xs"
                                          fallbackCode={clash.secondFootballInfo.awayCode}
                                        />
                                        <span className="text-xs font-bold text-[#F8FAFC] whitespace-nowrap">
                                          {clash.secondFootballInfo.awayCode}
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-emerald-400 truncate max-w-full">
                                        {rightSubLabel}
                                      </div>
                                      <div className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#0A0A0C] border border-emerald-500/30 text-[10px] font-bold text-emerald-300 tabular-nums whitespace-nowrap shrink-0">
                                        {rightTimeLabel}
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="space-y-1 min-w-0 text-right flex flex-col items-end">
                                      <div className="flex items-center justify-end gap-1.5 min-w-0 max-w-full">
                                        <OfficialLogo
                                          src={clash.f1Info.countryFlagUrl}
                                          alt={clash.f1Info.grandPrixName}
                                          shape="Flag"
                                          size="xs"
                                        />
                                        <span className="text-xs font-bold text-[#F8FAFC] truncate">
                                          {clash.f1Info.grandPrixName.replace(' Grand Prix', ' GP')}
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-[#E10600] font-semibold truncate max-w-full">
                                        {rightSubLabel}
                                      </div>
                                      <div className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#0A0A0C] border border-[#E10600]/30 text-[10px] font-bold text-[#F8FAFC] tabular-nums whitespace-nowrap shrink-0">
                                        {rightTimeLabel}
                                      </div>
                                    </div>
                                  )}
                                </button>

                                {/* Tap-to-Expand Full Clash Details Panel */}
                                {isExpanded && (
                                  <div className="border-t border-[#1E2028] bg-[#121316]/90 p-3 space-y-2.5 text-[11px]">
                                    <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 font-semibold flex items-center justify-between gap-2 flex-wrap">
                                      <span className="whitespace-nowrap">
                                        Overlaps {clash.overlapRangeIST || `${fbSimpleTime}`}
                                      </span>
                                      <span className="text-[10px] font-bold uppercase tracking-wide whitespace-nowrap">
                                        {overlapMinsLabel}
                                      </span>
                                    </div>

                                    <div className="space-y-2">
                                      <div className="p-2.5 rounded-lg bg-[#181A20] border border-[#1E2028] space-y-1">
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-bold text-[#F8FAFC]">
                                            {clash.footballInfo.homeName} vs {clash.footballInfo.awayName}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const found = matches.find((m) => m.id === clash.footballMatchId);
                                              if (found) setSelectedMatchModal(found);
                                            }}
                                            className="px-2 py-0.5 rounded bg-[#0A0A0C] border border-[#1E2028] text-[10px] font-semibold text-emerald-400 hover:border-emerald-400/50 whitespace-nowrap shrink-0 cursor-pointer"
                                          >
                                            View Match
                                          </button>
                                        </div>
                                        <div className="text-[#8E95A5]">
                                          {clash.footballInfo.competition} • {fbSimpleTime}{fbEndTime ? ` – ${fbEndTime}` : ''} IST
                                        </div>
                                        {clash.footballInfo.venue && (
                                          <div className="text-[10px] text-[#8E95A5]/80">
                                            {clash.footballInfo.venue}
                                          </div>
                                        )}
                                      </div>

                                      <div className="p-2.5 rounded-lg bg-[#181A20] border border-[#1E2028] space-y-1">
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-bold text-[#F8FAFC]">
                                            {isMatchVsMatch && clash.secondFootballInfo
                                              ? `${clash.secondFootballInfo.homeName} vs ${clash.secondFootballInfo.awayName}`
                                              : clash.eventBOfficialTitle || clash.f1Info.grandPrixName}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (isMatchVsMatch && clash.secondFootballMatchId) {
                                                const found = matches.find((m) => m.id === clash.secondFootballMatchId);
                                                if (found) setSelectedMatchModal(found);
                                              } else if (clash.f1WeekendId) {
                                                const foundW = f1Weekends.find((w) => w.id === clash.f1WeekendId);
                                                if (foundW) openF1WeekendModal(foundW);
                                              }
                                            }}
                                            className="px-2 py-0.5 rounded bg-[#0A0A0C] border border-[#1E2028] text-[10px] font-semibold text-amber-300 hover:border-amber-400/50 whitespace-nowrap shrink-0 cursor-pointer"
                                          >
                                            {isMatchVsMatch ? 'View Match' : 'View GP'}
                                          </button>
                                        </div>
                                        <div className="text-[#8E95A5]">
                                          {isMatchVsMatch
                                            ? clash.secondFootballInfo?.competition
                                            : clash.f1Info.sessionName}{' '}
                                          • {rightTimeLabel}{rightEndTime ? ` – ${rightEndTime}` : ''} IST
                                        </div>
                                        {(isMatchVsMatch ? clash.secondFootballInfo?.venue : clash.f1Info.circuitName) && (
                                          <div className="text-[10px] text-[#8E95A5]/80">
                                            {isMatchVsMatch ? clash.secondFootballInfo?.venue : clash.f1Info.circuitName}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}

                        {clashes.length > 2 && (
                          <div className="pt-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => setShowAllClashes((prev) => !prev)}
                              className="w-full py-1.5 rounded-lg bg-[#181A20] hover:bg-white/10 border border-[#1E2028] text-[11px] font-semibold text-amber-300 transition-colors"
                            >
                              {showAllClashes
                                ? 'Show Top 2 Overlaps Only'
                                : `Show All ${clashes.length} Overlaps (Match × Match & Match × F1)`}
                            </button>
                          </div>
                        )}
                      </>
                    );
                  })()
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* SECTION 1: FOOTBALL FIXTURES (CLEAN 3-COLUMN APPLE SPORTS / FOTMOB LAYOUT) */}
      {showFootballSection && (
        <section
          className="px-4 space-y-3"
          aria-label="Upcoming Football Matches"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#8E95A5]">
              Football Fixtures ({filteredMatches.length})
            </h2>
            <span className="text-[11px] text-[#8E95A5]">
              Tap any match for details
            </span>
          </div>

          {matchesByDate.length === 0 ? (
            <div className="bg-[#121316] rounded-xl p-4 border border-[#1E2028] text-center space-y-2">
              <p className="text-xs text-[#8E95A5] font-medium">
                {selectedTeamCode === 'CUSTOM'
                  ? timeWindow === 'THIS_WEEK'
                    ? 'No My Feed fixtures this week.'
                    : timeWindow === 'NEXT_WEEK'
                    ? 'No My Feed fixtures next week.'
                    : 'No My Feed fixtures in this window.'
                  : timeWindow === 'THIS_WEEK'
                  ? 'No fixtures scheduled for this week.'
                  : timeWindow === 'NEXT_WEEK'
                  ? 'No fixtures scheduled for next week.'
                  : 'No scheduled fixtures in this window for the selected filter.'}
              </p>
              {timeWindow !== 'ALL_UPCOMING' && (
                <button
                  type="button"
                  onClick={() => setTimeWindow('ALL_UPCOMING')}
                  className="px-3 py-1.5 rounded-lg bg-[#F8FAFC] text-[#0A0A0C] text-xs font-bold cursor-pointer"
                >
                  Switch to All
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {matchesByDate.map((group, gIdx) => {
                const prevMonth = gIdx > 0 ? matchesByDate[gIdx - 1].monthLabel : '';
                const showMonthHeader =
                  timeWindow === 'ALL_UPCOMING' &&
                  group.monthLabel &&
                  group.monthLabel !== prevMonth;
                return (
                <div key={group.dateLabel} className="space-y-2">
                  {showMonthHeader && (
                    <div className="pt-2 pb-1 px-1 flex items-center gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-emerald-400 whitespace-nowrap">
                        {group.monthLabel}
                      </span>
                      <span className="h-[1px] flex-1 bg-[#1E2028]" />
                    </div>
                  )}
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#8E95A5] px-1">
                    {group.dateLabel}
                  </div>

                  <div className="space-y-2">
                    {group.items.map((match) => {
                      const matchClashes = clashByMatchId[match.id] ?? [];
                      const hasClash = matchClashes.length > 0;
                      const isTBD =
                        Boolean(match.isTimeTBD) ||
                        /\bTBD\b|NOT DECLARED/i.test(match.istTimeLabel || '');
                      const simpleTime = formatSimpleCardTime(
                        match.istTimeLabel,
                        isTBD ? undefined : match.startTimeISO,
                        isTBD
                      );
                      const strictStatus = isTBD
                        ? 'UPCOMING'
                        : evaluateStrictEventStatus(
                            match.startTimeISO,
                            match.durationMinutes,
                            match.liveStatus === 'LIVE',
                            match.liveStatus === 'FINAL'
                          );
                      const isFinished =
                        match.liveStatus === 'FINAL' ||
                        match.timeWindow === 'PAST_RESULTS' ||
                        strictStatus === 'FINAL';
                      const isLive =
                        !isFinished &&
                        (match.liveStatus === 'LIVE' ||
                          strictStatus === 'LIVE');
                      const armed = !isFinished && isAlarmArmed(match.id);
                      const hasScore =
                        typeof match.homeScore === 'number' &&
                        !Number.isNaN(match.homeScore) &&
                        typeof match.awayScore === 'number' &&
                        !Number.isNaN(match.awayScore);

                      return (
                        <div
                          key={match.id}
                          data-event-id={match.id}
                          ref={(el) => {
                            cardRefs.current[match.id] = el;
                          }}
                          onClick={() => setSelectedMatchModal(match)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedMatchModal(match);
                            }
                          }}
                          className={`bg-[#121316] rounded-xl px-4 py-3.5 border transition-colors cursor-pointer hover:bg-[#181A20] ${
                            isLive
                              ? 'border-[#E10600]/60'
                              : hasClash && !isFinished
                              ? 'border-amber-400/50'
                              : 'border-[#1E2028]'
                          }`}
                        >
                          {/* Subtle Competition Header */}
                          <div className="flex items-center justify-between gap-2 mb-2 text-[11px] text-[#8E95A5] overflow-hidden">
                            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                              <OfficialLogo
                                src={match.competitionLogo}
                                alt={match.competition}
                                size="xs"
                              />
                              <span className="truncate min-w-0">
                                {match.competition}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                              {isFinished && (
                                <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded-md uppercase whitespace-nowrap">
                                  FINAL • FT
                                </span>
                              )}
                              {isLive && (
                                <span className="text-[10px] font-bold text-[#F8FAFC] bg-[#E10600] px-1.5 py-0.5 rounded-md uppercase animate-pulse whitespace-nowrap">
                                  LIVE {match.liveMinute || ''}
                                </span>
                              )}
                              {isTBD && !isFinished && (
                                <span className="text-[10px] font-semibold text-amber-300 bg-amber-400/10 border border-amber-400/30 px-1.5 py-0.5 rounded-md whitespace-nowrap">
                                  Time Not Declared
                                </span>
                              )}
                              {hasClash && !isTBD && !isFinished && (
                                <span className="text-[10px] font-semibold text-amber-400 whitespace-nowrap">
                                  {matchClashes.some(
                                    (c) =>
                                      c.clashType === 'FOOTBALL_VS_FOOTBALL'
                                  )
                                    ? 'Match Clash'
                                    : 'F1 Clash'}
                                </span>
                              )}
                              {armed && !isFinished && (
                                <span
                                  data-testid={`armed-badge-${match.id}`}
                                  className="px-1.5 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/40 text-[10px] font-bold text-amber-300 flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Bell className="w-2.5 h-2.5 text-amber-400 stroke-[2.2] shrink-0" />
                                  <span>Active / Armed</span>
                                </span>
                              )}
                              {!isFinished && (
                                <button
                                  type="button"
                                  data-testid={`card-calendar-export-${match.id}`}
                                  aria-label={`Add ${match.homeTeam.name} vs ${match.awayTeam.name} to Calendar`}
                                  title="Export Event to Calendar & Arm Alert"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onExportSingleCalendarEvent({
                                      id: match.id,
                                      sport: 'FOOTBALL',
                                      title: `${match.homeTeam.name} vs ${match.awayTeam.name} (${match.competition})`,
                                      description: `${match.competition} (${match.matchweek})`,
                                      location: `${match.venue}, ${match.city}`,
                                      startTimeISO: match.startTimeISO,
                                      durationMinutes: match.durationMinutes,
                                      mode: 'ICS',
                                    });
                                  }}
                                  className="h-6 w-6 rounded-md bg-[#181A20] border border-[#1E2028] hover:border-emerald-400/50 text-[#8E95A5] hover:text-[#F8FAFC] flex items-center justify-center transition-colors shrink-0"
                                >
                                  <CalendarPlus className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* STRICT 3-COLUMN GRID: Home | Score or Time Badge | Away */}
                          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 min-[380px]:gap-3 overflow-hidden">
                            {/* Left (Home): Official Club Crest (24px) + Team Name */}
                            <div className="flex items-center gap-2 min-w-0 overflow-hidden">
                              <OfficialLogo
                                src={match.homeTeam.logo}
                                alt={match.homeTeam.name}
                                size="sm"
                                fallbackCode={match.homeTeam.code}
                              />
                              <span className="text-xs min-[380px]:text-sm font-medium text-[#F8FAFC] truncate min-w-0">
                                {match.homeTeam.name}
                              </span>
                            </div>

                            {/* Center (Score / Live / Time): Compact Badge */}
                            <div
                              className={`text-[11px] min-[380px]:text-xs font-semibold px-2 min-[380px]:px-2.5 py-1 rounded-md whitespace-nowrap tabular-nums shrink-0 ${
                                isFinished
                                  ? 'text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 font-extrabold'
                                  : isLive
                                  ? 'text-[#F8FAFC] bg-[#E10600] font-extrabold'
                                  : isTBD
                                  ? 'text-amber-300 bg-amber-400/15 border border-amber-400/30 font-bold'
                                  : 'text-[#F8FAFC] bg-[#181A20] border border-[#1E2028]'
                              }`}
                            >
                              {isFinished
                                ? hasScore
                                  ? `FT  ${match.homeScore} – ${match.awayScore}`
                                  : 'FT'
                                : isLive
                                ? hasScore
                                  ? `LIVE  ${match.homeScore} – ${match.awayScore}`
                                  : match.liveMinute || 'LIVE'
                                : simpleTime}
                            </div>

                            {/* Right (Away): Team Name + Official Club Crest (24px) */}
                            <div className="flex items-center justify-end gap-2 min-w-0 overflow-hidden">
                              <span className="text-xs min-[380px]:text-sm font-medium text-[#F8FAFC] truncate text-right min-w-0">
                                {match.awayTeam.name}
                              </span>
                              <OfficialLogo
                                src={match.awayTeam.logo}
                                alt={match.awayTeam.name}
                                size="sm"
                                fallbackCode={match.awayTeam.code}
                              />
                            </div>
                          </div>

                          {/* Verified Final Scorers Summary for Completed Matches */}
                          {isFinished && match.scorersSummary && (
                            <div className="mt-2 pt-1.5 border-t border-[#1E2028] text-[11px] text-[#8E95A5] truncate">
                              ⚽ {match.scorersSummary}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                );
              })}

              {remainingMatchesCount > 0 && (
                <button
                  type="button"
                  data-testid="load-more-matches-btn"
                  onClick={() => setVisibleMatchLimit((prev) => prev + 30)}
                  className="w-full min-h-[42px] rounded-xl border border-[#1E2028] bg-[#121316] hover:bg-[#181A20] text-xs font-bold text-[#F8FAFC] active:scale-[0.98] transition-all cursor-pointer tabular-nums"
                >
                  Load more matches ({remainingMatchesCount} remaining)
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: OFFICIAL FORMULA 1 APP CALENDAR UI, SEASON SWITCHER & WHITE TRACK MAPS */}
      {showF1Section && (
        <section
          className="space-y-3.5"
          aria-label="Official Formula 1 Race Calendar"
        >
          {/* Official F1 App Season Switcher Bar with Red Bottom Border (Current Season + Last 2 Years + Next Year) */}
          <div className="bg-[#121316] border-y border-[#1E2028] border-b-2 border-b-[#E10600] px-3 py-2.5 flex items-center justify-between gap-2 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                const idx = availableF1Seasons.indexOf(selectedF1Season);
                if (idx > 0) setSelectedF1Season(availableF1Seasons[idx - 1]);
              }}
              disabled={selectedF1Season === availableF1Seasons[0]}
              aria-label="Previous F1 Season"
              className="p-1 text-[#8E95A5] hover:text-[#F8FAFC] disabled:opacity-30 shrink-0"
            >
              <ChevronLeft className="w-4 h-4 stroke-[2]" />
            </button>

            <div className="flex items-center gap-1 min-[380px]:gap-2 overflow-x-auto no-scrollbar">
              {availableF1Seasons.map((yr) => {
                const active = selectedF1Season === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setSelectedF1Season(yr)}
                    data-testid={`f1-season-tab-${yr}`}
                    className={`text-[11px] min-[380px]:text-xs font-display font-bold tracking-wide px-2 min-[380px]:px-2.5 py-1 rounded-md whitespace-nowrap transition-colors ${
                      active
                        ? 'text-[#F8FAFC] bg-[#E10600]'
                        : 'text-[#8E95A5] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {yr}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                const idx = availableF1Seasons.indexOf(selectedF1Season);
                if (idx !== -1 && idx < availableF1Seasons.length - 1) {
                  setSelectedF1Season(availableF1Seasons[idx + 1]);
                }
              }}
              disabled={
                selectedF1Season ===
                availableF1Seasons[availableF1Seasons.length - 1]
              }
              aria-label="Next F1 Season"
              className="p-1 text-[#8E95A5] hover:text-[#F8FAFC] disabled:opacity-30 shrink-0"
            >
              <ChevronRight className="w-4 h-4 stroke-[2]" />
            </button>
          </div>

          <div className="px-4 space-y-3">
            {/* Season Status Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <OfficialLogo
                  src={F1_LOGOS.F1_MAIN}
                  alt="Formula 1"
                  size="xs"
                />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#8E95A5]">
                  {selectedF1Season} FIA Formula 1 Calendar (
                  {filteredWeekends.length})
                </h2>
              </div>

              {selectedF1Season > currentSeasonYear && (
                <span className="px-2 py-0.5 rounded-md bg-[#E10600]/20 border border-[#E10600]/50 text-[10px] font-bold text-[#F8FAFC] uppercase tracking-wider shrink-0">
                  FIA {selectedF1Season} PROVISIONAL
                </span>
              )}
            </div>

            {/* OFFICIAL F1 RACE CARDS WITH WHITE TRACK MAPS (SINGLE CARD PER RACE — NO DUPLICATES) */}
            <div className="space-y-2.5">
              {filteredWeekends.length === 0 && (
                <div className="bg-[#121316] rounded-xl p-4 border border-[#1E2028] text-center space-y-2">
                  <p className="text-xs text-[#8E95A5] font-medium">
                    {timeWindow === 'THIS_WEEK'
                      ? 'No Formula 1 sessions scheduled for this week.'
                      : timeWindow === 'NEXT_WEEK'
                      ? 'No Formula 1 sessions scheduled for next week.'
                      : 'No Formula 1 weekends found for the selected filter.'}
                  </p>
                  {timeWindow !== 'ALL_UPCOMING' && (
                    <button
                      type="button"
                      onClick={() => setTimeWindow('ALL_UPCOMING')}
                      className="px-3 py-1.5 rounded-lg bg-[#F8FAFC] text-[#0A0A0C] text-xs font-bold cursor-pointer"
                    >
                      View Full Matches
                    </button>
                  )}
                </div>
              )}
              {filteredWeekends.map((wknd) => {
                const hostLabel =
                  wknd.hostName || wknd.countryName || wknd.city;
                const roundLabel = wknd.isTesting
                  ? 'TESTING'
                  : `ROUND ${wknd.round}`;
                const computedDatePill =
                  wknd.dateRangeLabel ||
                  wknd.dateRangePill ||
                  (wknd.sessions?.length
                    ? `${wknd.sessions[0].istDateLabel} – ${wknd.sessions[wknd.sessions.length - 1].istDateLabel}`
                    : `${selectedF1Season} FIA CALENDAR`);

                const wkndLiveStatus = evaluateF1WeekendLiveStatus(wknd);
                const isWeekendLive = wkndLiveStatus === 'LIVE';
                const isWeekendCompleted = wkndLiveStatus === 'COMPLETED';
                const isHeroCard = nextHeroWeekend?.id === wknd.id;
                const gpSession =
                  wknd.sessions?.find((s) => s.name === 'Grand Prix') ||
                  wknd.sessions?.[wknd.sessions.length - 1];
                const winnerBannerText =
                  gpSession?.fastestOrWinnerSummary || wknd.winnerSummary;

                return (
                  <div
                    key={wknd.id}
                    data-event-id={wknd.id}
                    data-testid={
                      isHeroCard ? 'f1-next-up-hero-card' : undefined
                    }
                    ref={(el) => {
                      cardRefs.current[wknd.id] = el;
                    }}
                    onClick={() => openF1WeekendModal(wknd)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openF1WeekendModal(wknd);
                      }
                    }}
                    className={`rounded-2xl px-4 py-3.5 border transition-all active:scale-[0.985] cursor-pointer ${
                      isWeekendLive
                        ? 'bg-gradient-to-br from-[#181A20] via-[#121316] to-[#2D0B0E] border-[#E10600]/80 shadow-lg'
                        : isHeroCard
                        ? 'bg-gradient-to-br from-[#181A20] via-[#121316] to-[#2D0B0E] border-[#1E2028] shadow-lg'
                        : 'bg-[#121316] border-[#1E2028] hover:border-[#8E95A5]/40'
                    }`}
                  >
                    {/* Ultra-minimalist F1 Reference Layout — Tap card to expand FP1–GP, grid, alarms & export */}
                    <div className="flex items-end justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center flex-wrap gap-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#8E95A5] whitespace-nowrap shrink-0">
                            {roundLabel}
                          </span>
                          {isWeekendLive && (
                            <span
                              data-testid="f1-live-weekend-badge"
                              className="px-1.5 py-0.5 rounded-full bg-[#E10600] text-[#F8FAFC] text-[9px] font-extrabold uppercase tracking-wider animate-pulse whitespace-nowrap shrink-0"
                            >
                              LIVE
                            </span>
                          )}
                          {!isWeekendLive && wknd.isSprintWeekend && (
                            <span
                              data-testid={`sprint-weekend-badge-${wknd.id}`}
                              className="px-1.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[9px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0"
                            >
                              SPRINT
                            </span>
                          )}
                          {!isWeekendLive && isHeroCard && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#E10600]/20 border border-[#E10600]/45 text-[#F8FAFC] text-[9px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0">
                              NEXT
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className="w-5 h-5 rounded-full overflow-hidden shrink-0 inline-flex items-center justify-center"
                            style={{ border: '1px solid var(--border-strong)' }}
                          >
                            <OfficialLogo
                              src={wknd.countryFlagUrl}
                              alt={hostLabel}
                              shape="Flag"
                              size="sm"
                              className="w-5 h-5 rounded-full border-0"
                            />
                          </span>
                          <h3 className="font-display text-[19px] font-extrabold tracking-tight text-[#F8FAFC] leading-none truncate">
                            {hostLabel}
                          </h3>
                        </div>

                        <p className="text-[11px] uppercase tracking-wide text-[#8E95A5] leading-snug line-clamp-2">
                          {wknd.officialTitle && wknd.officialTitle.toLowerCase() !== hostLabel.toLowerCase()
                            ? wknd.officialTitle
                            : wknd.circuitName}
                        </p>

                        <div className="pt-2 flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[12px] font-bold tracking-wide text-[#F8FAFC] tabular-nums whitespace-nowrap">
                            {computedDatePill}
                          </span>
                          {isWeekendCompleted && winnerBannerText && (
                            <span className="text-[10px] font-semibold text-emerald-400 truncate max-w-[160px]">
                              · {winnerBannerText}
                            </span>
                          )}
                        </div>
                      </div>

                      <WhiteTrackMap
                        circuitId={wknd.circuitSvgId}
                        hostName={hostLabel}
                        alt={wknd.circuitName || hostLabel}
                        isHero={isHeroCard || isWeekendLive}
                        className="w-[104px] h-[64px] shrink-0"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* PROGRESSIVE DISCLOSURE MODAL 1: FOOTBALL MATCH DETAIL BOTTOM SHEET */}
      {selectedMatchModal &&
        (() => {
          const isModalTBD =
            Boolean(selectedMatchModal.isTimeTBD) ||
            /\bTBD\b|NOT DECLARED/i.test(selectedMatchModal.istTimeLabel || '');
          const modalStrictStatus = isModalTBD
            ? 'UPCOMING'
            : evaluateStrictEventStatus(
                selectedMatchModal.startTimeISO,
                selectedMatchModal.durationMinutes,
                selectedMatchModal.liveStatus === 'LIVE',
                selectedMatchModal.liveStatus === 'FINAL'
              );
          const isModalMatchFinished =
            selectedMatchModal.liveStatus === 'FINAL' ||
            selectedMatchModal.timeWindow === 'PAST_RESULTS' ||
            modalStrictStatus === 'FINAL';
          const isModalMatchLive =
            !isModalMatchFinished &&
            (selectedMatchModal.liveStatus === 'LIVE' ||
              modalStrictStatus === 'LIVE');

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${selectedMatchModal.homeTeam.name} vs ${selectedMatchModal.awayTeam.name} Match Details`}
              className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            >
              <div className="w-full max-w-[430px] max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[#1E2028] bg-[#121316] text-[#F8FAFC] shadow-2xl pb-[env(safe-area-inset-bottom)]">
                <div className="px-4 py-3.5 border-b border-[#1E2028] bg-[#181A20] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <OfficialLogo
                      src={selectedMatchModal.competitionLogo}
                      alt={selectedMatchModal.competition}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold text-[#F8FAFC] truncate">
                        {selectedMatchModal.competition}
                        {selectedMatchModal.matchweek &&
                        !/verified|espn|synced/i.test(selectedMatchModal.matchweek) &&
                        selectedMatchModal.matchweek.toLowerCase() !==
                          selectedMatchModal.competition.toLowerCase()
                          ? ` • ${selectedMatchModal.matchweek}`
                          : ''}
                      </h3>
                      {(selectedMatchModal.venue || selectedMatchModal.city) && (
                        <p className="text-[11px] text-[#8E95A5] truncate">
                          {[selectedMatchModal.venue, selectedMatchModal.city]
                            .filter(Boolean)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedMatchModal(null)}
                    aria-label="Close Match Details Modal"
                    className="h-8 w-8 rounded-lg border border-[#1E2028] flex items-center justify-center text-[#8E95A5] hover:text-[#F8FAFC]"
                  >
                    <X className="w-4 h-4 stroke-[1.5]" />
                  </button>
                </div>

                <div className="p-4 space-y-4">
                  {/* Matchup Header */}
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 py-2">
                    <div className="flex flex-col items-center text-center gap-2 min-w-0">
                      <OfficialLogo
                        src={selectedMatchModal.homeTeam.logo}
                        alt={selectedMatchModal.homeTeam.name}
                        size="lg"
                        fallbackCode={selectedMatchModal.homeTeam.code}
                      />
                      <span className="text-sm font-bold text-[#F8FAFC] truncate max-w-full">
                        {selectedMatchModal.homeTeam.name}
                      </span>
                    </div>

                    <div className="text-center space-y-1">
                      {isModalMatchFinished ? (
                        <>
                          <div className="px-3.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-lg font-extrabold text-emerald-300 tabular-nums">
                            {selectedMatchModal.homeScore ?? 0} –{' '}
                            {selectedMatchModal.awayScore ?? 0}
                          </div>
                          <div className="text-[10px] font-bold uppercase text-emerald-400">
                            FINAL • OFFICIAL RESULT
                          </div>
                        </>
                      ) : isModalMatchLive ? (
                        <>
                          <div className="px-3.5 py-1.5 rounded-lg bg-[#E10600] text-lg font-extrabold text-[#F8FAFC] tabular-nums">
                            {selectedMatchModal.homeScore ?? 0} –{' '}
                            {selectedMatchModal.awayScore ?? 0}
                          </div>
                          <div className="text-[10px] font-bold uppercase text-[#E10600]">
                            LIVE • {selectedMatchModal.liveMinute || 'IN PLAY'}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="px-3 py-1.5 rounded-lg bg-[#181A20] border border-[#1E2028] text-sm font-bold text-[#F8FAFC] tabular-nums">
                            {formatSimpleCardTime(
                              selectedMatchModal.istTimeLabel,
                              selectedMatchModal.isTimeTBD
                                ? undefined
                                : selectedMatchModal.startTimeISO,
                              selectedMatchModal.isTimeTBD
                            )}
                          </div>
                          {selectedMatchModal.isTimeTBD && (
                            <div className="text-[10px] font-semibold text-amber-300">
                              Time Not Declared
                            </div>
                          )}
                        </>
                      )}
                      <div className="text-[11px] text-[#8E95A5]">
                        {selectedMatchModal.istDateLabel}
                      </div>
                    </div>

                    <div className="flex flex-col items-center text-center gap-2 min-w-0">
                      <OfficialLogo
                        src={selectedMatchModal.awayTeam.logo}
                        alt={selectedMatchModal.awayTeam.name}
                        size="lg"
                        fallbackCode={selectedMatchModal.awayTeam.code}
                      />
                      <span className="text-sm font-bold text-[#F8FAFC] truncate max-w-full">
                        {selectedMatchModal.awayTeam.name}
                      </span>
                    </div>
                  </div>

                  {isModalMatchFinished &&
                    selectedMatchModal.scorersSummary && (
                      <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 text-center font-medium">
                        ⚽ {selectedMatchModal.scorersSummary}
                      </div>
                    )}

                  {/* Action Buttons: Clean Primary Set Reminder + Compact Icon-Only Expandable Trays */}
                  {isModalMatchFinished ? (
                    <div
                      data-testid="completed-match-status-banner"
                      className="p-3 rounded-xl bg-[#181A20] border border-emerald-500/30 flex items-center justify-center gap-2 text-xs text-emerald-400 font-semibold"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Full Time</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const match = selectedMatchModal;
                            setSelectedMatchModal(null);
                            setMatchActionTray('NONE');
                            onOpenAlarmDrawer({
                              id: match.id,
                              sport: 'FOOTBALL',
                              title: `${match.homeTeam.name} vs ${match.awayTeam.name}`,
                              subtitle: `${match.competition} • ${match.istDateLabel}`,
                              eventStartTimeISO: match.startTimeISO,
                              istTimeLabel: formatSimpleCardTime(
                                match.istTimeLabel,
                                match.isTimeTBD ? undefined : match.startTimeISO,
                                match.isTimeTBD
                              ),
                            });
                          }}
                          className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-amber-400 text-[#0A0A0C] text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
                        >
                          <Bell className="w-3.5 h-3.5 stroke-[2.2]" />
                          <span>
                            {isAlarmArmed(selectedMatchModal.id)
                              ? 'Reminder Active'
                              : 'Set Reminder'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setMatchActionTray((prev) =>
                              prev === 'CALENDAR' ? 'NONE' : 'CALENDAR'
                            )
                          }
                          aria-label="Calendar export options"
                          aria-expanded={matchActionTray === 'CALENDAR'}
                          title="Add to Calendar"
                          className="h-[42px] w-[42px] rounded-xl border flex items-center justify-center shrink-0 active:scale-[0.95] transition-all cursor-pointer"
                          style={{
                            backgroundColor:
                              matchActionTray === 'CALENDAR'
                                ? 'var(--accent-primary-soft)'
                                : 'var(--bg-elevated)',
                            borderColor:
                              matchActionTray === 'CALENDAR'
                                ? 'var(--accent-primary)'
                                : 'var(--border-subtle)',
                            color:
                              matchActionTray === 'CALENDAR'
                                ? 'var(--accent-primary)'
                                : 'var(--text-primary)',
                          }}
                        >
                          <CalendarPlus className="w-4 h-4 stroke-[2]" />
                        </button>

                        {onToggleSamsungAlarm && (
                          <button
                            type="button"
                            data-testid="samsung-native-alarm-toggle-btn"
                            onClick={() =>
                              setMatchActionTray((prev) =>
                                prev === 'ALARM' ? 'NONE' : 'ALARM'
                              )
                            }
                            aria-label="Device clock alarm options"
                            aria-expanded={matchActionTray === 'ALARM'}
                            title="Device Alarm"
                            className="h-[42px] w-[42px] rounded-xl border flex items-center justify-center shrink-0 active:scale-[0.95] transition-all cursor-pointer"
                            style={{
                              backgroundColor:
                                matchActionTray === 'ALARM'
                                  ? 'rgba(245,158,11,0.16)'
                                  : 'var(--bg-elevated)',
                              borderColor:
                                matchActionTray === 'ALARM'
                                  ? '#F59E0B'
                                  : 'var(--border-subtle)',
                              color:
                                matchActionTray === 'ALARM'
                                  ? '#F59E0B'
                                  : 'var(--text-primary)',
                            }}
                          >
                            <Clock className="w-4 h-4 stroke-[2]" />
                          </button>
                        )}
                      </div>

                      {matchActionTray === 'CALENDAR' && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              onExportSingleCalendarEvent({
                                id: selectedMatchModal.id,
                                sport: 'FOOTBALL',
                                title: `${selectedMatchModal.homeTeam.name} vs ${selectedMatchModal.awayTeam.name} (${selectedMatchModal.competition})`,
                                description: selectedMatchModal.competition,
                                location: [selectedMatchModal.venue, selectedMatchModal.city]
                                  .filter(Boolean)
                                  .join(', '),
                                startTimeISO: selectedMatchModal.startTimeISO,
                                durationMinutes: selectedMatchModal.durationMinutes,
                                mode: 'GOOGLE_CALENDAR',
                              })
                            }
                            className="min-h-[38px] px-3 py-2 rounded-xl border border-[#1E2028] bg-[#181A20] text-[#F8FAFC] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <CalendarPlus className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Google Cal</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onExportSingleCalendarEvent({
                                id: selectedMatchModal.id,
                                sport: 'FOOTBALL',
                                title: `${selectedMatchModal.homeTeam.name} vs ${selectedMatchModal.awayTeam.name} (${selectedMatchModal.competition})`,
                                description: selectedMatchModal.competition,
                                location: [selectedMatchModal.venue, selectedMatchModal.city]
                                  .filter(Boolean)
                                  .join(', '),
                                startTimeISO: selectedMatchModal.startTimeISO,
                                durationMinutes: selectedMatchModal.durationMinutes,
                                mode: 'ICS',
                              })
                            }
                            className="min-h-[38px] px-3 py-2 rounded-xl border border-[#1E2028] bg-[#181A20] text-[#F8FAFC] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <CalendarPlus className="w-3.5 h-3.5" />
                            <span>Save .ICS</span>
                          </button>
                        </div>
                      )}

                      {matchActionTray === 'ALARM' && onToggleSamsungAlarm && (() => {
                        const platformLabels = getPlatformAlarmLabels();
                        const armed = isAlarmArmed(selectedMatchModal.id);
                        return (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (platformLabels.useAppleCalendarFlow) {
                                  onExportSingleCalendarEvent({
                                    id: selectedMatchModal.id,
                                    sport: 'FOOTBALL',
                                    title: `${selectedMatchModal.homeTeam.name} vs ${selectedMatchModal.awayTeam.name} (${selectedMatchModal.competition})`,
                                    description: selectedMatchModal.competition,
                                    location: [selectedMatchModal.venue, selectedMatchModal.city]
                                      .filter(Boolean)
                                      .join(', '),
                                    startTimeISO: selectedMatchModal.startTimeISO,
                                    durationMinutes: selectedMatchModal.durationMinutes,
                                    mode: 'ICS',
                                  });
                                  return;
                                }
                                onToggleSamsungAlarm({
                                  id: selectedMatchModal.id,
                                  sport: 'FOOTBALL',
                                  title: `${selectedMatchModal.homeTeam.name} vs ${selectedMatchModal.awayTeam.name}`,
                                  subtitle: `${selectedMatchModal.competition} • ${selectedMatchModal.istDateLabel}`,
                                  eventStartTimeISO: selectedMatchModal.startTimeISO,
                                  istTimeLabel: formatSimpleCardTime(
                                    selectedMatchModal.istTimeLabel,
                                    selectedMatchModal.isTimeTBD
                                      ? undefined
                                      : selectedMatchModal.startTimeISO,
                                    selectedMatchModal.isTimeTBD
                                  ),
                                });
                              }}
                              className={`w-full min-h-[38px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                                !platformLabels.useAppleCalendarFlow && armed
                                  ? 'bg-[#E10600]/15 border-[#E10600]/50 text-[#E10600]'
                                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              }`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>
                                {!platformLabels.useAppleCalendarFlow && armed
                                  ? platformLabels.removeAction
                                  : platformLabels.syncAction}
                              </span>
                            </button>

                            {platformLabels.supportsShortcuts && (
                              <a
                                href={buildAppleShortcutsUrl(
                                  'APEX Match Alert',
                                  `${selectedMatchModal.homeTeam.name} vs ${selectedMatchModal.awayTeam.name} • ${selectedMatchModal.istDateLabel}`
                                )}
                                className="w-full min-h-[34px] px-3 py-1.5 rounded-xl border border-[#1E2028] bg-[#181A20] text-[#F8FAFC] text-[11px] font-semibold flex items-center justify-center gap-1.5"
                              >
                                <Bell className="w-3 h-3 text-amber-400" />
                                <span>Trigger Apple Shortcuts Alert</span>
                              </a>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* Match Preview — ONLY renders verified real details (no fake referee/weather/team-as-player filler) */}
                  {(() => {
                    const meta = selectedMatchModal.prefetchMeta;
                    const prob = meta?.winProbability;
                    const hasRealProb = Boolean(
                      prob && prob.home + prob.draw + prob.away > 0
                    );
                    const hasRealSummary = Boolean(
                      meta?.headToHeadSummary &&
                        !/synced from espn|official espn/i.test(meta.headToHeadSummary)
                    );
                    const realPlayers = (meta?.keyPlayersToWatch || []).filter(
                      (p) =>
                        p &&
                        p.toLowerCase() !== selectedMatchModal.homeTeam.name.toLowerCase() &&
                        p.toLowerCase() !== selectedMatchModal.awayTeam.name.toLowerCase()
                    );
                    const hasRealReferee = Boolean(
                      meta?.referee && !/official match referee/i.test(meta.referee)
                    );
                    const hasRealWeather = Boolean(
                      meta?.weather && !/matchday broadcast conditions/i.test(meta.weather)
                    );
                    if (
                      !hasRealProb &&
                      !hasRealSummary &&
                      realPlayers.length === 0 &&
                      !hasRealReferee &&
                      !hasRealWeather
                    ) {
                      return null;
                    }
                    return (
                      <div className="p-3.5 rounded-xl bg-[#181A20] border border-[#1E2028] space-y-2.5 text-xs">
                        {hasRealProb && prob && (
                          <div className="flex items-center justify-between text-[11px] font-semibold text-[#F8FAFC] tabular-nums">
                            <span>
                              {selectedMatchModal.homeTeam.code} {prob.home}%
                            </span>
                            <span className="text-[#8E95A5]">Draw {prob.draw}%</span>
                            <span>
                              {selectedMatchModal.awayTeam.code} {prob.away}%
                            </span>
                          </div>
                        )}
                        {hasRealSummary && (
                          <p className="text-[#F8FAFC] leading-relaxed">
                            {meta.headToHeadSummary}
                          </p>
                        )}
                        {(realPlayers.length > 0 || hasRealReferee || hasRealWeather) && (
                          <div className="pt-2 border-t border-[#1E2028] space-y-1 text-[11px] text-[#8E95A5]">
                            {realPlayers.length > 0 && (
                              <div>
                                <strong className="text-[#F8FAFC]">Key Players: </strong>
                                {realPlayers.join(' · ')}
                              </div>
                            )}
                            {(hasRealReferee || hasRealWeather) && (
                              <div>
                                {hasRealReferee && (
                                  <>
                                    <strong className="text-[#F8FAFC]">Referee: </strong>
                                    {meta.referee}
                                  </>
                                )}
                                {hasRealReferee && hasRealWeather && ' • '}
                                {hasRealWeather && meta.weather}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          );
        })()}

      {/* PROGRESSIVE DISCLOSURE MODAL 2: FORMULA 1 GRAND PRIX WEEKEND BOTTOM SHEET */}
      {selectedWeekendModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedWeekendModal.grandPrixName} Weekend Schedule`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-[430px] max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[#1E2028] bg-[#121316] text-[#F8FAFC] shadow-2xl pb-[env(safe-area-inset-bottom)]">
            <div className="px-4 py-3.5 border-b border-[#1E2028] bg-[#181A20] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <OfficialLogo
                  src={selectedWeekendModal.countryFlagUrl}
                  alt={
                    selectedWeekendModal.hostName ||
                    selectedWeekendModal.countryName ||
                    selectedWeekendModal.city
                  }
                  shape="Flag"
                  size="xs"
                />
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-[#F8FAFC] truncate">
                    {selectedWeekendModal.grandPrixName}
                  </h3>
                  <p className="text-[11px] text-[#8E95A5] truncate">
                    {selectedWeekendModal.circuitName} •{' '}
                    {selectedWeekendModal.dateRangeLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedWeekendModal(null)}
                aria-label="Close Grand Prix Weekend Modal"
                className="h-8 w-8 rounded-lg border border-[#1E2028] flex items-center justify-center text-[#8E95A5] hover:text-[#F8FAFC]"
              >
                <X className="w-4 h-4 stroke-[1.5]" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {/* Circuit Map + Track Specs */}
              <div className="p-3.5 rounded-xl bg-[#181A20] border border-[#1E2028] flex items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  <div className="text-[10px] uppercase tracking-wider text-[#8E95A5] font-semibold">
                    {selectedWeekendModal.isTesting
                      ? 'PRE-SEASON TESTING'
                      : `ROUND ${selectedWeekendModal.round} • ${
                          selectedWeekendModal.seasonYear || selectedF1Season
                        }`}
                  </div>
                  <div className="font-bold text-[#F8FAFC]">
                    {selectedWeekendModal.circuitName}
                  </div>
                  <div className="text-[11px] text-[#8E95A5] flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    <span>{selectedWeekendModal.city}</span>
                  </div>
                </div>

                <WhiteTrackMap
                  circuitId={selectedWeekendModal.circuitSvgId}
                  hostName={
                    selectedWeekendModal.hostName ||
                    selectedWeekendModal.countryName
                  }
                  className="w-28 h-20 shrink-0"
                />
              </div>

              {/* Weekend Sessions Schedule & Completed Session Results */}
              {selectedWeekendModal.sessions.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#8E95A5]">
                      Session Schedule &amp; Results
                    </div>
                    <span className="text-[10px] text-[#8E95A5]">
                      Tap completed session for Full Grid
                    </span>
                  </div>

                  {/* Quick Completed Session Switcher Strip */}
                  {(selectedWeekendModal.sessions.some(
                    (s) =>
                      (selectedWeekendModal.status === 'COMPLETED' ||
                        evaluateF1SessionRuntimeStatus(s) === 'COMPLETED') &&
                      s.sessionResults &&
                      s.sessionResults.length > 0
                  ) ||
                    (selectedWeekendModal.startingGrid &&
                      selectedWeekendModal.startingGrid.length > 0)) && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      {selectedWeekendModal.sessions
                        .filter(
                          (s) =>
                            (selectedWeekendModal.status === 'COMPLETED' ||
                              evaluateF1SessionRuntimeStatus(s) ===
                                'COMPLETED') &&
                            s.sessionResults &&
                            s.sessionResults.length > 0
                        )
                        .map((doneSess) => {
                          const isSelectedTab =
                            expandedModalSessionId === doneSess.id;
                          return (
                            <button
                              key={doneSess.id}
                              type="button"
                              onClick={() =>
                                setExpandedModalSessionId((prev) =>
                                  prev === doneSess.id ? null : doneSess.id
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 ${
                                isSelectedTab
                                  ? 'bg-emerald-500 text-[#0A0A0C]'
                                  : 'bg-[#181A20] text-[#F8FAFC] border border-[#1E2028] hover:border-emerald-400/50'
                              }`}
                            >
                              <span>{doneSess.name} Results</span>
                              <Check className="w-3 h-3 stroke-[2.5]" />
                            </button>
                          );
                        })}

                      {selectedWeekendModal.startingGrid &&
                        selectedWeekendModal.startingGrid.length > 0 && (
                          <button
                            type="button"
                            data-testid="modal-starting-grid-pill"
                            onClick={() =>
                              setExpandedModalSessionId((prev) =>
                                prev === '__STARTING_GRID__'
                                  ? null
                                  : '__STARTING_GRID__'
                              )
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 ${
                              expandedModalSessionId === '__STARTING_GRID__'
                                ? 'bg-amber-400 text-[#0A0A0C]'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/40 hover:border-amber-400'
                            }`}
                          >
                            <span>🏁 Starting Grid (After Penalties)</span>
                          </button>
                        )}
                    </div>
                  )}

                  <div className="divide-y divide-[#1E2028] rounded-xl bg-[#181A20] border border-[#1E2028] overflow-hidden">
                    {selectedWeekendModal.sessions.map((session) => {
                      const simpleSessionTime = formatSimpleCardTime(
                        session.startTimeISO
                      );
                      const sessionRuntimeStatus =
                        evaluateF1SessionRuntimeStatus(session);
                      const isSessionLive = sessionRuntimeStatus === 'LIVE';
                      const isSessionFinished =
                        selectedWeekendModal.status === 'COMPLETED' ||
                        sessionRuntimeStatus === 'COMPLETED';
                      const sessionArmed =
                        !isSessionFinished &&
                        !isSessionLive &&
                        isAlarmArmed(session.id);
                      const hasSessionResults =
                        isSessionFinished &&
                        Array.isArray(session.sessionResults) &&
                        session.sessionResults.length > 0;
                      const isSessionExpanded =
                        hasSessionResults &&
                        expandedModalSessionId === session.id;

                      const isMainQualiWithGrid =
                        session.name === 'Qualifying' &&
                        isSessionFinished &&
                        Array.isArray(selectedWeekendModal.startingGrid) &&
                        selectedWeekendModal.startingGrid.length > 0;

                      const isSprintQualiWithGrid =
                        session.name === 'Sprint Qualifying' &&
                        isSessionFinished &&
                        Array.isArray(
                          selectedWeekendModal.sprintStartingGrid
                        ) &&
                        selectedWeekendModal.sprintStartingGrid.length > 0;

                      const gridSectionKey = isMainQualiWithGrid
                        ? '__STARTING_GRID__'
                        : isSprintQualiWithGrid
                        ? '__SPRINT_STARTING_GRID__'
                        : null;
                      const activeGridRows = isMainQualiWithGrid
                        ? selectedWeekendModal.startingGrid
                        : isSprintQualiWithGrid
                        ? selectedWeekendModal.sprintStartingGrid
                        : null;
                      const isGridExpanded =
                        gridSectionKey !== null &&
                        expandedModalSessionId === gridSectionKey;
                      const relevantPenalties = (
                        selectedWeekendModal.gridPenalties || []
                      ).filter((p) =>
                        isSprintQualiWithGrid
                          ? p.appliesTo === 'SPRINT'
                          : !p.appliesTo || p.appliesTo === 'RACE'
                      );

                      return (
                        <React.Fragment key={session.id}>
                          <div
                            className={`${
                              isSessionLive ? 'bg-[#E10600]/15' : ''
                            }`}
                          >
                            <div
                              onClick={() => {
                                if (hasSessionResults) {
                                  setExpandedModalSessionId((prev) =>
                                    prev === session.id ? null : session.id
                                  );
                                }
                              }}
                              className={`px-3.5 py-2.5 space-y-1.5 ${
                                hasSessionResults
                                  ? 'cursor-pointer hover:bg-white/[0.03]'
                                  : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 overflow-hidden">
                                <div className="min-w-0 flex-1 overflow-hidden">
                                  <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                                    <span
                                      className={`text-xs font-bold truncate min-w-0 ${
                                        session.name === 'Grand Prix'
                                          ? 'text-[#E10600]'
                                          : 'text-[#F8FAFC]'
                                      }`}
                                    >
                                      {session.name}
                                    </span>
                                    <span className="text-[11px] text-[#8E95A5] whitespace-nowrap shrink-0">
                                      • {session.istDateLabel}
                                    </span>
                                  </div>
                                  <div className="text-xs font-semibold text-[#F8FAFC] tabular-nums mt-0.5 flex items-center gap-1 whitespace-nowrap">
                                    <Clock className="w-3 h-3 text-[#8E95A5] shrink-0" />
                                    <span>{simpleSessionTime}</span>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                                  {isSessionLive ? (
                                    <span className="px-2 py-0.5 rounded-md bg-[#E10600] text-[#F8FAFC] text-[10px] font-extrabold uppercase animate-pulse whitespace-nowrap">
                                      LIVE
                                    </span>
                                  ) : isSessionFinished ? (
                                    <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-400 uppercase whitespace-nowrap">
                                        DONE
                                      </span>
                                      {hasSessionResults && (
                                        <button
                                          type="button"
                                          data-testid={`toggle-session-results-${session.id}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setExpandedModalSessionId((prev) =>
                                              prev === session.id
                                                ? null
                                                : session.id
                                            );
                                          }}
                                          className="px-2 py-0.5 rounded-md bg-[#121316] border border-[#1E2028] text-[10px] font-semibold text-[#F8FAFC] flex items-center gap-1 whitespace-nowrap"
                                        >
                                          <span>
                                            {isSessionExpanded
                                              ? 'Hide'
                                              : 'Results'}
                                          </span>
                                          {isSessionExpanded ? (
                                            <ChevronUp className="w-3 h-3 shrink-0" />
                                          ) : (
                                            <ChevronDown className="w-3 h-3 shrink-0" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const wknd = selectedWeekendModal;
                                          setSelectedWeekendModal(null);
                                          onOpenAlarmDrawer({
                                            id: session.id,
                                            parentId: wknd.id,
                                            sport: 'F1',
                                            title: `${wknd.grandPrixName} • ${session.name}`,
                                            subtitle: `${wknd.circuitName} • ${session.istDateLabel}`,
                                            eventStartTimeISO:
                                              session.startTimeISO,
                                            istTimeLabel: simpleSessionTime,
                                          });
                                        }}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 ${
                                          sessionArmed
                                            ? 'bg-amber-400 text-[#0A0A0C] font-bold'
                                            : 'bg-[#121316] text-[#F8FAFC] border border-[#1E2028]'
                                        }`}
                                      >
                                        <Bell className="w-3 h-3" />
                                        <span>
                                          {sessionArmed
                                            ? 'Active / Armed'
                                            : 'Remind'}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          onExportSingleCalendarEvent({
                                            id: session.id,
                                            parentId: selectedWeekendModal.id,
                                            sport: 'F1',
                                            title: `F1 ${selectedWeekendModal.grandPrixName} — ${session.name}`,
                                            description:
                                              selectedWeekendModal.officialTitle,
                                            location: `${selectedWeekendModal.circuitName}, ${selectedWeekendModal.city}`,
                                            startTimeISO: session.startTimeISO,
                                            durationMinutes:
                                              session.durationMinutes,
                                            mode: 'GOOGLE_CALENDAR',
                                          })
                                        }
                                        aria-label={`Add ${session.name} to Google Calendar`}
                                        title="Add to Google Calendar & Arm Alert"
                                        className="px-2 py-1 rounded-lg bg-[#121316] text-emerald-400 border border-[#1E2028] hover:text-[#F8FAFC] text-[10px] font-semibold flex items-center gap-1"
                                      >
                                        <CalendarPlus className="w-3 h-3" />
                                        <span>GCal</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          onExportSingleCalendarEvent({
                                            id: session.id,
                                            parentId: selectedWeekendModal.id,
                                            sport: 'F1',
                                            title: `F1 ${selectedWeekendModal.grandPrixName} — ${session.name}`,
                                            description:
                                              selectedWeekendModal.officialTitle,
                                            location: `${selectedWeekendModal.circuitName}, ${selectedWeekendModal.city}`,
                                            startTimeISO: session.startTimeISO,
                                            durationMinutes:
                                              session.durationMinutes,
                                            mode: 'ICS',
                                          })
                                        }
                                        aria-label={`Export ${session.name} to Calendar`}
                                        title="Download Single .ICS & Arm Alert"
                                        className="p-1.5 rounded-lg bg-[#121316] text-[#8E95A5] border border-[#1E2028] hover:text-[#F8FAFC]"
                                      >
                                        <CalendarPlus className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>

                              {isSessionExpanded &&
                                session.fastestOrWinnerSummary && (
                                  <div className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-semibold text-emerald-300 flex items-center justify-between gap-2">
                                    <span className="truncate">
                                      ⚡ {session.fastestOrWinnerSummary}
                                    </span>
                                  </div>
                                )}
                            </div>

                            {/* Expandable Top 10 / 22-Driver Session Classification Leaderboard */}
                            {isSessionExpanded && session.sessionResults && (
                              <div
                                data-testid={`modal-session-classification-${session.id}`}
                                className="bg-[#0A0A0C] border-t border-[#1E2028] px-3 py-2.5 space-y-1.5"
                              >
                                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#8E95A5] px-1">
                                  <span>
                                    POS / DRIVER ({session.name} •{' '}
                                    {session.sessionResults.length} DRIVERS)
                                  </span>
                                  <div className="flex items-center gap-3">
                                    <span>TIME / GAP</span>
                                    <span>TYRE / LAPS</span>
                                  </div>
                                </div>
                                <div className="divide-y divide-[#1E2028]/80 rounded-lg border border-[#1E2028] bg-[#121316] overflow-hidden">
                                  {session.sessionResults.map((entry) => (
                                    <div
                                      key={`${session.id}-${entry.driverCode}`}
                                      className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs"
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span
                                          className={`w-4 tabular-nums font-bold text-[11px] shrink-0 ${
                                            entry.pos === 1
                                              ? 'text-emerald-400'
                                              : 'text-[#8E95A5]'
                                          }`}
                                        >
                                          {entry.pos}
                                        </span>
                                        <span
                                          className="w-1 h-5 rounded-full shrink-0"
                                          style={{
                                            backgroundColor:
                                              entry.constructorColor,
                                          }}
                                        />
                                        <div className="min-w-0">
                                          <div className="font-bold text-[#F8FAFC] truncate flex items-center gap-1">
                                            <span>{entry.driverName}</span>
                                            <span className="text-[10px] text-[#8E95A5] font-normal">
                                              #{entry.driverNumber}
                                            </span>
                                          </div>
                                          <div className="text-[10px] text-[#8E95A5] truncate">
                                            {entry.constructorName}
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                                        <div className="text-right">
                                          <div
                                            className={`text-[11px] font-bold ${
                                              entry.statusText === 'DNF' ||
                                              entry.statusText === 'DNS' ||
                                              entry.statusText === 'DSQ' ||
                                              entry.timeOrGap === 'DNF' ||
                                              entry.timeOrGap === 'DNS' ||
                                              entry.timeOrGap === 'DSQ'
                                                ? 'text-rose-400'
                                                : entry.pos === 1
                                                ? 'text-emerald-400'
                                                : 'text-[#F8FAFC]'
                                            }`}
                                          >
                                            {entry.timeOrGap}
                                          </div>
                                          {entry.bestLapTime &&
                                            entry.bestLapTime !== '—' &&
                                            entry.bestLapTime !== 'NO TIME' &&
                                            entry.pos > 1 && (
                                              <div className="text-[9px] text-[#8E95A5]">
                                                {entry.bestLapTime}
                                              </div>
                                            )}
                                          {entry.tyreStints &&
                                            entry.tyreStints.length > 1 && (
                                              <div className="text-[9px] text-amber-300/90 font-semibold">
                                                {entry.tyreStints.join(' → ')}
                                              </div>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1">
                                          <TyreCompoundBadge
                                            compound={entry.tyreCompound}
                                            ageLaps={entry.lapsCompleted}
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* POST-QUALIFYING OFFICIAL STARTING GRID (AFTER PENALTIES) */}
                          {gridSectionKey && activeGridRows && (
                            <div className="bg-amber-500/[0.06] border-t border-[#1E2028]">
                              <button
                                type="button"
                                data-testid={`modal-toggle-${gridSectionKey}`}
                                onClick={() =>
                                  setExpandedModalSessionId((prev) =>
                                    prev === gridSectionKey
                                      ? null
                                      : gridSectionKey
                                  )
                                }
                                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-amber-500/10 transition-colors overflow-hidden"
                              >
                                <div className="min-w-0 flex-1 overflow-hidden">
                                  <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                                    <span className="text-xs font-extrabold text-amber-300 truncate min-w-0">
                                      🏁{' '}
                                      {isMainQualiWithGrid
                                        ? 'Official Race Starting Grid (After Penalties)'
                                        : 'Official Sprint Starting Grid (After Penalties)'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-[#8E95A5] truncate mt-0.5">
                                    {relevantPenalties.length > 0
                                      ? `${relevantPenalties.length} FIA Steward Grid ${
                                          relevantPenalties.length === 1
                                            ? 'Penalty'
                                            : 'Penalties'
                                        } Applied • Tap to view all ${
                                          activeGridRows.length
                                        } starting slots`
                                      : `No Grid Drops • All ${activeGridRows.length} drivers start in Qualifying order`}
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                                  <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-[10px] font-bold text-amber-300 uppercase whitespace-nowrap">
                                    {isGridExpanded ? 'Hide ▲' : 'View Grid ▼'}
                                  </span>
                                </div>
                              </button>

                              {isGridExpanded && (
                                <div
                                  data-testid={`modal-starting-grid-table-${selectedWeekendModal.id}`}
                                  className="bg-[#0A0A0C] border-t border-amber-500/25 px-3 py-2.5 space-y-2"
                                >
                                  {relevantPenalties.length > 0 && (
                                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1">
                                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                                        FIA Stewards Grid Penalties Applied:
                                      </div>
                                      {relevantPenalties.map((pen) => (
                                        <div
                                          key={pen.driverCode}
                                          className="text-[11px] text-[#F8FAFC] flex items-center justify-between gap-2 overflow-hidden"
                                        >
                                          <span className="font-bold text-amber-200 shrink-0">
                                            {pen.driverCode}:
                                          </span>
                                          <span className="text-[#8E95A5] truncate flex-1 min-w-0">
                                            {pen.reason}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#8E95A5] px-1">
                                    <span>
                                      STARTING POS / DRIVER ({activeGridRows.length}{' '}
                                      CARS)
                                    </span>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <span>QUALI → GRID</span>
                                      <span>TIME</span>
                                    </div>
                                  </div>

                                  <div className="divide-y divide-[#1E2028]/80 rounded-lg border border-[#1E2028] bg-[#121316] overflow-hidden">
                                    {activeGridRows.map((slot) => (
                                      <div
                                        key={`grid-${slot.driverCode}`}
                                        className={`px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs overflow-hidden ${
                                          slot.penaltyReason
                                            ? 'bg-amber-500/[0.06]'
                                            : ''
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                                          <span
                                            className={`w-6 text-center tabular-nums font-extrabold text-[11px] shrink-0 rounded px-1 py-0.5 ${
                                              slot.isPitLaneStart
                                                ? 'bg-rose-500/20 text-rose-300'
                                                : slot.gridPos === 1
                                                ? 'bg-amber-400 text-[#0A0A0C]'
                                                : slot.gridPos <= 3
                                                ? 'bg-emerald-500/20 text-emerald-300'
                                                : 'text-[#F8FAFC]'
                                            }`}
                                          >
                                            {slot.isPitLaneStart
                                              ? 'PIT'
                                              : `P${slot.gridPos}`}
                                          </span>
                                          <span
                                            className="w-1 h-6 rounded-full shrink-0"
                                            style={{
                                              backgroundColor:
                                                slot.constructorColor,
                                            }}
                                          />
                                          <div className="min-w-0 flex-1 overflow-hidden">
                                            <div className="font-bold text-[#F8FAFC] truncate flex items-center gap-1">
                                              <span className="truncate">
                                                {slot.driverName}
                                              </span>
                                              <span className="text-[10px] text-[#8E95A5] font-normal shrink-0">
                                                #{slot.driverNumber}
                                              </span>
                                            </div>
                                            <div className="text-[10px] text-[#8E95A5] truncate">
                                              {slot.penaltyReason ? (
                                                <span className="text-amber-300 font-semibold">
                                                  ⚠️ {slot.penaltyReason}
                                                </span>
                                              ) : (
                                                slot.constructorName
                                              )}
                                            </div>
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0 tabular-nums whitespace-nowrap">
                                          <span
                                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                              slot.isPitLaneStart
                                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                                : slot.posDelta < 0
                                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                                : slot.posDelta > 0
                                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                                : 'bg-[#181A20] text-[#8E95A5]'
                                            }`}
                                          >
                                            {slot.isPitLaneStart
                                              ? `Q${slot.qualifiedPos} → PIT`
                                              : slot.posDelta < 0
                                              ? `Q${slot.qualifiedPos} → P${slot.gridPos} (${slot.posDelta})`
                                              : slot.posDelta > 0
                                              ? `Q${slot.qualifiedPos} → P${slot.gridPos} (+${slot.posDelta})`
                                              : `Q${slot.qualifiedPos}`}
                                          </span>
                                          <span className="text-[11px] font-semibold text-[#F8FAFC] w-16 text-right">
                                            {slot.qualifyingTime}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-[#181A20] border border-[#1E2028] text-xs text-[#F8FAFC] space-y-1">
                  <div className="font-semibold text-[#F8FAFC]">
                    Official FIA Weekend Window:{' '}
                    {selectedWeekendModal.dateRangeLabel ||
                      selectedWeekendModal.dateRangePill}
                  </div>
                  <p className="text-[#8E95A5]">
                    {selectedWeekendModal.circuitLengthKm ||
                      selectedWeekendModal.prefetchMeta.circuitLengthKm}{' '}
                    •{' '}
                    {selectedWeekendModal.laps ||
                      selectedWeekendModal.prefetchMeta.raceDistanceLaps}{' '}
                    Laps • Lap Record:{' '}
                    {selectedWeekendModal.prefetchMeta.lapRecord}
                  </p>
                </div>
              )}

              {/* Circuit Telemetry Specs */}
              <div className="p-3.5 rounded-xl bg-[#181A20] border border-[#1E2028] text-xs space-y-1.5">
                <div className="flex items-center justify-between text-[#8E95A5]">
                  <span>Circuit Length</span>
                  <span className="font-bold text-[#F8FAFC]">
                    {selectedWeekendModal.circuitLengthKm ||
                      selectedWeekendModal.prefetchMeta.circuitLengthKm}{' '}
                    (
                    {selectedWeekendModal.laps ||
                      selectedWeekendModal.prefetchMeta.raceDistanceLaps}{' '}
                    Laps)
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#8E95A5]">
                  <span>Tyre Allocation</span>
                  <span className="font-bold text-[#F8FAFC]">
                    {selectedWeekendModal.prefetchMeta.tyreAllocation}
                  </span>
                </div>
                <div className="pt-1 text-[11px] text-[#8E95A5]">
                  {selectedWeekendModal.prefetchMeta.lapRecord}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  F1ConstructorStandingRow,
  F1DriverCareerStats,
  F1DriverStandingRow,
  F1RosterTransferEvent,
  FootballLeagueTable,
} from '../types/sports';
import {
  F1_CONSTRUCTOR_STANDINGS_2026,
  F1_DRIVER_STANDINGS_2026,
  FOOTBALL_LEAGUE_TABLES,
  getCurrentFootballSeasonYear,
  SUPPORTED_FOOTBALL_LEAGUE_CONFIGS,
} from '../data/standingsData';
import { DRIVER_CAREER_REGISTRY } from '../data/seedData';
import {
  F1_RESERVE_DRIVERS_2026,
  VERIFIED_ROSTER_TRANSFERS,
  fetchF1StandingsBySeason,
  getBaselineDriverCareerProfile,
  getCanonicalDriverKey,
} from '../services/f1AutoSync';
import { fetchESPNLeagueStandings } from '../services/sportsApi';
import { OfficialLogo } from './OfficialLogo';
import {
  F1DriverAvatar,
  buildDriverAvatarFallbackUrls,
  sanitizeDriverHeadshotPrimaryUrl,
} from './CircuitSvg';
import { DriverCareerProfileModal } from './AlarmModalAndDrawers';
import { F1_LOGOS } from '../data/logos';
import { SmartAvatar } from './SmartAvatar';
import { rankFuzzyItems } from '../utils/fuzzySearch';

type StandingsPrimaryCategory = 'F1_WDC' | 'F1_WCC' | 'FOOTBALL_LEAGUES';

const CURRENT_F1_YEAR = new Date().getUTCFullYear();
const CURRENT_EURO_FOOTBALL_YEAR = getCurrentFootballSeasonYear('eng.1');

const F1_AVAILABLE_SEASONS: number[] = Array.from(
  { length: 6 },
  (_, idx) => CURRENT_F1_YEAR - idx
);

const FOOTBALL_AVAILABLE_SEASONS: Array<{ year: number; label: string }> = Array.from(
  { length: 4 },
  (_, idx) => {
    const yr = CURRENT_EURO_FOOTBALL_YEAR - idx;
    return {
      year: yr,
      label: `${yr}/${String((yr + 1) % 100).padStart(2, '0')}`,
    };
  }
);

interface StandingsTabProps {
  followedTeamCodes: string[];
  isOnline: boolean;
  driverStandings?: F1DriverStandingRow[];
  constructorStandings?: F1ConstructorStandingRow[];
  footballLeagueTables?: FootballLeagueTable[];
  driverCareerCache: Record<string, F1DriverCareerStats>;
  rosterTransfers?: F1RosterTransferEvent[];
  onCacheDriverStats: (driver: F1DriverCareerStats) => void;
}

export const StandingsTab: React.FC<StandingsTabProps> = ({
  followedTeamCodes,
  isOnline,
  driverStandings = F1_DRIVER_STANDINGS_2026,
  constructorStandings = F1_CONSTRUCTOR_STANDINGS_2026,
  footballLeagueTables = FOOTBALL_LEAGUE_TABLES,
  driverCareerCache,
  rosterTransfers = VERIFIED_ROSTER_TRANSFERS,
  onCacheDriverStats,
}) => {
  const [category, setCategory] =
    useState<StandingsPrimaryCategory>('F1_WDC');
  const [selectedLeagueId, setSelectedLeagueId] = useState<string>('league-pl');
  const [selectedFootballSeason, setSelectedFootballSeason] =
    useState<number>(CURRENT_EURO_FOOTBALL_YEAR);
  const [selectedF1Season, setSelectedF1Season] = useState<number>(CURRENT_F1_YEAR);
  const [showReserveDrivers, setShowReserveDrivers] = useState<boolean>(false);
  const [showTransfersDrawer, setShowTransfersDrawer] =
    useState<boolean>(false);
  const [selectedDriverModal, setSelectedDriverModal] =
    useState<F1DriverCareerStats | null>(null);
  const [standingsSearch, setStandingsSearch] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isSearchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [isSearchOpen]);

  // Dynamic Football Standings Cache keyed by `${leagueId}_${seasonYear}`
  const [syncedFootballTables, setSyncedFootballTables] = useState<
    Record<string, FootballLeagueTable>
  >(() => {
    const initial: Record<string, FootballLeagueTable> = {};
    for (const tbl of footballLeagueTables) {
      if (tbl.rows && tbl.rows.length > 0) {
        const yr = tbl.seasonYear || CURRENT_EURO_FOOTBALL_YEAR;
        initial[`${tbl.id}_${yr}`] = tbl;
      }
    }
    return initial;
  });
  const [isLoadingFootball, setIsLoadingFootball] = useState<boolean>(false);
  const [attemptedFootballKeys, setAttemptedFootballKeys] = useState<Record<string, boolean>>({});

  // Dynamic F1 Season Standings Cache keyed by season year (rolling 6-year window)
  const [f1SeasonCache, setF1SeasonCache] = useState<
    Record<
      number,
      {
        driverStandings: F1DriverStandingRow[];
        constructorStandings: F1ConstructorStandingRow[];
        round: string;
        verifiedAtIST: string;
      }
    >
  >(() => {
    if (driverStandings.length > 0 || constructorStandings.length > 0) {
      return {
        [CURRENT_F1_YEAR]: {
          driverStandings,
          constructorStandings,
          round: 'Live',
          verifiedAtIST: new Date()
            .toLocaleTimeString('en-IN', {
              timeZone: 'Asia/Kolkata',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            })
            .toUpperCase(),
        },
      };
    }
    return {};
  });
  const [isLoadingF1, setIsLoadingF1] = useState<boolean>(false);
  const [attemptedF1Seasons, setAttemptedF1Seasons] = useState<Record<number, boolean>>({});

  // Keep current-season F1 cache updated when parent props arrive
  useEffect(() => {
    if (driverStandings.length > 0 || constructorStandings.length > 0) {
      setF1SeasonCache((prev) => ({
        ...prev,
        [CURRENT_F1_YEAR]: {
          driverStandings:
            driverStandings.length > 0
              ? driverStandings
              : prev[CURRENT_F1_YEAR]?.driverStandings || [],
          constructorStandings:
            constructorStandings.length > 0
              ? constructorStandings
              : prev[CURRENT_F1_YEAR]?.constructorStandings || [],
          round: prev[CURRENT_F1_YEAR]?.round || 'Live',
          verifiedAtIST:
            prev[CURRENT_F1_YEAR]?.verifiedAtIST ||
            new Date()
              .toLocaleTimeString('en-IN', {
                timeZone: 'Asia/Kolkata',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
              })
              .toUpperCase(),
        },
      }));
    }
  }, [driverStandings, constructorStandings]);

  // Keep Football tables updated when parent props arrive
  useEffect(() => {
    setSyncedFootballTables((prev) => {
      const next = { ...prev };
      let updated = false;
      for (const tbl of footballLeagueTables) {
        if (tbl.rows && tbl.rows.length > 0) {
          const yr = tbl.seasonYear || CURRENT_EURO_FOOTBALL_YEAR;
          const key = `${tbl.id}_${yr}`;
          if (!next[key] || next[key].rows.length === 0) {
            next[key] = tbl;
            updated = true;
          }
        }
      }
      return updated ? next : prev;
    });
  }, [footballLeagueTables]);

  const loadF1Season = useCallback(
    async (year: number, forceRefresh = false) => {
      setIsLoadingF1(true);
      try {
        const res = await fetchF1StandingsBySeason(year, forceRefresh);
        if (
          res.driverStandings.length > 0 ||
          res.constructorStandings.length > 0
        ) {
          setF1SeasonCache((prev) => ({
            ...prev,
            [year]: {
              driverStandings: res.driverStandings,
              constructorStandings: res.constructorStandings,
              round: res.round,
              verifiedAtIST: res.verifiedAtIST,
            },
          }));
        }
      } catch {
        // Handled cleanly via attemptedF1Seasons empty fallback UI
      } finally {
        setAttemptedF1Seasons((prev) => ({ ...prev, [year]: true }));
        setIsLoadingF1(false);
      }
    },
    []
  );

  // Fetch selected F1 season when year changes and has not yet been attempted
  useEffect(() => {
    const existing = f1SeasonCache[selectedF1Season];
    const hasData =
      existing &&
      (existing.driverStandings.length > 0 ||
        existing.constructorStandings.length > 0);
    if (!hasData && !attemptedF1Seasons[selectedF1Season]) {
      void loadF1Season(selectedF1Season, false);
    }
  }, [selectedF1Season, f1SeasonCache, attemptedF1Seasons, loadF1Season]);

  const loadFootballLeagueSeason = useCallback(
    async (leagueId: string, seasonYear: number, forceRefresh = false) => {
      const key = `${leagueId}_${seasonYear}`;
      setIsLoadingFootball(true);
      try {
        const table = await fetchESPNLeagueStandings(
          leagueId,
          seasonYear,
          forceRefresh
        );
        if (table && table.rows.length > 0) {
          setSyncedFootballTables((prev) => ({
            ...prev,
            [key]: table,
          }));
        }
      } catch {
        // Handled cleanly via attemptedFootballKeys empty fallback UI
      } finally {
        setAttemptedFootballKeys((prev) => ({ ...prev, [key]: true }));
        setIsLoadingFootball(false);
      }
    },
    []
  );

  // Fetch selected Football league + season when selection changes and not yet attempted
  useEffect(() => {
    const key = `${selectedLeagueId}_${selectedFootballSeason}`;
    const existing = syncedFootballTables[key];
    if ((!existing || existing.rows.length === 0) && !attemptedFootballKeys[key]) {
      void loadFootballLeagueSeason(
        selectedLeagueId,
        selectedFootballSeason,
        false
      );
    }
  }, [
    selectedLeagueId,
    selectedFootballSeason,
    syncedFootballTables,
    attemptedFootballKeys,
    loadFootballLeagueSeason,
  ]);

  const leagueSelectorList = useMemo(() => {
    return SUPPORTED_FOOTBALL_LEAGUE_CONFIGS.map((cfg) => {
      const fromProps = footballLeagueTables.find((l) => l.id === cfg.id);
      const seasonLabel =
        cfg.espnSlug === 'bra.1'
          ? String(cfg.defaultSeasonYear)
          : `${cfg.defaultSeasonYear}/${String((cfg.defaultSeasonYear + 1) % 100).padStart(2, '0')}`;
      return (
        fromProps || {
          id: cfg.id,
          name: cfg.name,
          shortName: cfg.shortName,
          leagueName: cfg.leagueName,
          season: seasonLabel,
          seasonLabel,
          seasonYear: cfg.defaultSeasonYear,
          country: cfg.country,
          competitionLogo: cfg.competitionLogo,
          espnSlug: cfg.espnSlug,
          matchweekLabel: 'Official Table',
          rows: [],
        }
      );
    });
  }, [footballLeagueTables]);

  const activeLeague: FootballLeagueTable = useMemo(() => {
    const key = `${selectedLeagueId}_${selectedFootballSeason}`;
    if (syncedFootballTables[key] && syncedFootballTables[key].rows.length > 0) {
      return syncedFootballTables[key];
    }
    const cfg =
      SUPPORTED_FOOTBALL_LEAGUE_CONFIGS.find((c) => c.id === selectedLeagueId) ||
      SUPPORTED_FOOTBALL_LEAGUE_CONFIGS[0];
    const seasonLabel =
      cfg.espnSlug === 'bra.1'
        ? `${selectedFootballSeason} Série A`
        : `${selectedFootballSeason}/${String(selectedFootballSeason + 1).slice(-2)}`;
    return {
      id: cfg.id,
      name: cfg.name,
      shortName: cfg.shortName,
      leagueName: cfg.leagueName,
      season: seasonLabel,
      seasonLabel,
      seasonYear: selectedFootballSeason,
      country: cfg.country,
      competitionLogo: cfg.competitionLogo,
      espnSlug: cfg.espnSlug,
      matchweekLabel: 'Official Table',
      rows: [],
    };
  }, [selectedLeagueId, selectedFootballSeason, syncedFootballTables]);

  const activeF1Data = f1SeasonCache[selectedF1Season];
  const activeF1Drivers = activeF1Data?.driverStandings || [];
  const activeF1Constructors = activeF1Data?.constructorStandings || [];

  // Strictly split F1 drivers into Main Grid vs Reserve/Substitute/Former drivers.
  // If a cached snapshot predates `isReserve` classification, fall back to a
  // dynamic 2-seats-per-constructor rule (never mixing everyone into one flat list).
  const isMarkedReserve = (d: F1DriverStandingRow): boolean =>
    d.isReserve === true ||
    d.status === 'FORMER / RESERVE' ||
    d.rosterStatus === 'FORMER' ||
    d.rosterStatus === 'RESERVE';

  const { mainGridDrivers, reserveDrivers } = useMemo(() => {
    const seenCodes = new Set<string>();
    const mainRows: F1DriverStandingRow[] = [];
    const reserveRows: F1DriverStandingRow[] = [];
    const hasExplicitReserveFlags = activeF1Drivers.some((d) => isMarkedReserve(d));
    const seatsByConstructor = new Map<string, number>();

    for (const d of activeF1Drivers) {
      const code = (d.driverCode || d.driverId).toUpperCase();
      if (seenCodes.has(code)) continue;
      seenCodes.add(code);

      if (isMarkedReserve(d)) {
        reserveRows.push({
          ...d,
          isReserve: true,
          rosterStatus: d.rosterStatus === 'FORMER' ? 'FORMER' : 'RESERVE',
          status: 'FORMER / RESERVE',
        });
        continue;
      }

      // Dynamic safety net for cached snapshots missing `isReserve` flags:
      // keep at most 2 race seats per constructor on the Main Grid.
      const teamKey = (d.constructorCode || d.constructorName || '').toUpperCase();
      if (!hasExplicitReserveFlags && teamKey && teamKey !== 'NEW' && teamKey !== 'F1') {
        const usedSeats = seatsByConstructor.get(teamKey) || 0;
        if (usedSeats >= 2) {
          reserveRows.push({
            ...d,
            isReserve: true,
            rosterStatus: 'RESERVE',
            status: 'FORMER / RESERVE',
          });
          continue;
        }
        seatsByConstructor.set(teamKey, usedSeats + 1);
      }

      mainRows.push(d);
    }

    // For current season, also include reserve/former pool entries not already listed
    if (selectedF1Season === CURRENT_F1_YEAR) {
      for (const res of F1_RESERVE_DRIVERS_2026) {
        const code = res.driverCode.toUpperCase();
        if (seenCodes.has(code)) continue;
        seenCodes.add(code);
        reserveRows.push({
          ...res,
          position: 0,
          rank: undefined,
          isReserve: true,
          status: 'FORMER / RESERVE',
          rosterStatus: res.rosterStatus === 'FORMER' ? 'FORMER' : 'RESERVE',
        });
      }

      for (const profile of Object.values(driverCareerCache)) {
        const code = (profile.code || profile.id).toUpperCase();
        const isReserveOrFormer =
          profile.status === 'FORMER / RESERVE' ||
          profile.rosterStatus === 'FORMER' ||
          profile.rosterStatus === 'RESERVE';
        if (isReserveOrFormer && !seenCodes.has(code)) {
          seenCodes.add(code);
          reserveRows.push({
            position: profile.seasonPosition || 0,
            rank: profile.seasonPosition || undefined,
            driverId: profile.code || profile.id,
            driverCode: code,
            driverName: profile.name,
            driverNumber: profile.number,
            nationality: profile.nationality,
            flagUrl: profile.flagUrl || profile.countryFlagUrl || '',
            countryFlagUrl: profile.countryFlagUrl || profile.flagUrl,
            headshotUrl: profile.headshotUrl,
            isReserve: true,
            status: 'FORMER / RESERVE',
            rosterStatus: 'RESERVE',
            constructorName: profile.constructorName,
            constructorCode: profile.constructorCode,
            constructorLogo: profile.constructorLogo,
            constructorColor: profile.constructorColor,
            points: profile.seasonPoints ?? 0,
            wins: profile.seasonWins ?? 0,
            podiums: profile.seasonPodiums ?? 0,
            poles: profile.seasonPoles ?? 0,
          });
        }
      }
    }

    const sortByOfficialRank = (rows: F1DriverStandingRow[]) =>
      [...rows].sort((a, b) => {
        const aRank = a.rank ?? a.position;
        const bRank = b.rank ?? b.position;
        if (aRank > 0 && bRank > 0) return aRank - bRank;
        if (aRank > 0) return -1;
        if (bRank > 0) return 1;
        return (b.points || 0) - (a.points || 0);
      });

    const matcher = (d: F1DriverStandingRow) => [
      d.driverName,
      d.driverCode,
      d.constructorName,
      d.constructorCode,
      d.nationality,
    ];

    return {
      mainGridDrivers: rankFuzzyItems(sortByOfficialRank(mainRows), standingsSearch, matcher),
      reserveDrivers: rankFuzzyItems(sortByOfficialRank(reserveRows), standingsSearch, matcher),
    };
  }, [activeF1Drivers, selectedF1Season, driverCareerCache, standingsSearch]);

  const displayedConstructors = useMemo(
    () =>
      rankFuzzyItems(activeF1Constructors, standingsSearch, (t) => [
        t.constructorName,
        t.constructorCode,
      ]),
    [activeF1Constructors, standingsSearch]
  );

  const displayedFootballRows = useMemo(
    () =>
      rankFuzzyItems(activeLeague.rows, standingsSearch, (r) => [
        r.teamName,
        r.teamCode,
      ]),
    [activeLeague.rows, standingsSearch]
  );

  const handleOpenDriverProfile = (row: F1DriverStandingRow) => {
    const canonicalKey = getCanonicalDriverKey(row);
    const cachedProfile =
      driverCareerCache[canonicalKey] ||
      driverCareerCache[row.driverCode] ||
      driverCareerCache[row.driverId];
    // Strictly verify cached profile belongs to THIS exact driver (never allow stale collision!)
    const isExactMatch = (p?: F1DriverCareerStats): boolean => {
      if (!p) return false;
      const a = (p.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const b = (row.driverName || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      return Boolean(a && b && a === b);
    };
    const verifiedCached = isExactMatch(cachedProfile) ? cachedProfile : undefined;
    const registryCandidate =
      DRIVER_CAREER_REGISTRY[row.driverCode] || DRIVER_CAREER_REGISTRY[row.driverId];
    const verifiedRegistry = isExactMatch(registryCandidate) ? registryCandidate : undefined;
    const profile: F1DriverCareerStats =
      verifiedCached ||
      verifiedRegistry ||
      getBaselineDriverCareerProfile(row.driverCode, row);

    setSelectedDriverModal({
      ...profile,
      id: canonicalKey,
      code: row.driverCode,
      name: row.driverName || profile.name,
      number: row.driverNumber || profile.number,
      nationality: row.nationality || profile.nationality,
      flagUrl: row.flagUrl || profile.flagUrl,
      headshotUrl: row.headshotUrl || profile.headshotUrl,
      constructorName:
        (row.constructorName &&
        !/^formula\s*1(\s+(team|constructor))?$/i.test(row.constructorName.trim())
          ? row.constructorName
          : profile.constructorName) || '',
      constructorCode: row.constructorCode || profile.constructorCode,
      constructorLogo:
        row.constructorCode === 'CAD'
          ? F1_LOGOS.CAD
          : row.constructorLogo || profile.constructorLogo,
      constructorColor: row.constructorColor || profile.constructorColor,
      seasonYear: selectedF1Season,
      seasonPosition: row.position,
      seasonPoints: row.points,
      seasonWins: row.wins,
      seasonPodiums: row.podiums,
      seasonPoles: row.poles,
      seasonTop10s: row.top10s ?? 0,
      fastestLaps: row.fastestLaps ?? profile.fastestLaps,
      topSpeedKph: row.topSpeedKph ?? profile.topSpeedKph,
    });
  };

  return (
    <div className="pb-24 space-y-4">
      {/* Top Category Switcher + Collapsible Icon-Only Search */}
      <div className="bg-[#121316] border-b border-[#1E2028] px-4 py-3 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <div
            role="tablist"
            aria-label="Championship Standings Category"
            className="flex-1 grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0A0A0C] border border-[#1E2028]"
          >
            {(
              [
                { id: 'F1_WDC', label: 'F1 Drivers' },
                { id: 'F1_WCC', label: 'F1 Teams' },
                { id: 'FOOTBALL_LEAGUES', label: 'Football' },
              ] as { id: StandingsPrimaryCategory; label: string }[]
            ).map((tab) => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(tab.id)}
                  className={`min-h-[32px] px-2 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? tab.id === 'FOOTBALL_LEAGUES'
                        ? 'bg-emerald-500 text-[#0A0A0C] font-bold'
                        : 'bg-[#E10600] text-[#F8FAFC] font-bold'
                      : 'text-[#8E95A5] hover:text-[#F8FAFC]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              if (isSearchOpen && !standingsSearch.trim()) {
                setIsSearchOpen(false);
              } else {
                setIsSearchOpen((prev) => !prev);
              }
            }}
            data-testid="toggle-standings-search-btn"
            aria-expanded={isSearchOpen}
            aria-label={isSearchOpen ? 'Close standings search' : 'Search standings'}
            className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 active:scale-[0.95] transition-all cursor-pointer"
            style={{
              backgroundColor:
                isSearchOpen || standingsSearch.trim().length > 0
                  ? 'var(--accent-primary-soft)'
                  : 'var(--bg-primary)',
              border: `1px solid ${
                isSearchOpen || standingsSearch.trim().length > 0
                  ? 'var(--accent-primary)'
                  : 'var(--border-subtle)'
              }`,
              color:
                isSearchOpen || standingsSearch.trim().length > 0
                  ? 'var(--accent-primary)'
                  : 'var(--text-muted)',
            }}
          >
            <Search className="w-4 h-4 stroke-[2]" />
          </button>
        </div>

        {(isSearchOpen || standingsSearch.trim().length > 0) && (
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={standingsSearch}
              onChange={(e) => setStandingsSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setStandingsSearch('');
                  setIsSearchOpen(false);
                }
              }}
              placeholder={
                category === 'F1_WDC'
                  ? 'Search drivers (e.g., verstapen, yuki, camara)...'
                  : category === 'F1_WCC'
                  ? 'Search constructors (e.g., ferari, mclaren, rbr)...'
                  : 'Search clubs (e.g., man cty, barca, kerala blster)...'
              }
              aria-label="Search standings"
              data-testid="standings-search-input"
              className="w-full h-9 pl-8 pr-10 rounded-xl bg-[var(--bg-primary)] border border-[var(--accent-primary)] focus:outline-none text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/75 transition-colors"
            />
            <button
              type="button"
              onClick={() => {
                setStandingsSearch('');
                setIsSearchOpen(false);
              }}
              aria-label="Clear and close standings search"
              className="absolute right-2 w-6 h-6 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] active:scale-[0.95] transition-all cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* VIEW 1: FORMULA 1 DRIVERS WORLD CHAMPIONSHIP (WDC) */}
      {category === 'F1_WDC' && (
        <section
          className="px-4 space-y-3"
          aria-label="Formula 1 World Drivers Championship"
        >
          {/* F1 Season Year Selector (2026 - 2021) */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#121316] border border-[#1E2028] overflow-x-auto no-scrollbar max-w-full">
              {F1_AVAILABLE_SEASONS.map((yr) => {
                const active = selectedF1Season === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setSelectedF1Season(yr)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums transition-colors shrink-0 ${
                      active
                        ? 'bg-[#E10600] text-[#F8FAFC]'
                        : 'text-[#8E95A5] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {yr}
                  </button>
                );
              })}
            </div>

            {activeF1Data?.verifiedAtIST && false && (
              <span />
            )}
          </div>

          {/* Header + Roster & Seat Changes Button */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <OfficialLogo src={F1_LOGOS.F1_MAIN} alt="Formula 1" size="xs" />
              <div>
                <h2 className="font-display text-sm font-bold uppercase tracking-tight text-[#F8FAFC]">
                  {selectedF1Season} F1 Drivers Championship
                </h2>
                <p className="text-[11px] text-[#8E95A5]">
                  {activeF1Data?.round
                    ? `Official FIA Standings • Round ${activeF1Data.round}`
                    : 'Tap any driver for Official Career Profile'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {(reserveDrivers.length > 0 || selectedF1Season === CURRENT_F1_YEAR) && (
                <button
                  type="button"
                  onClick={() => setShowReserveDrivers((prev) => !prev)}
                  data-testid="toggle-reserve-drivers-btn"
                  aria-pressed={showReserveDrivers}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    showReserveDrivers
                      ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                      : 'bg-[#121316] border-[#1E2028] text-[#8E95A5] hover:text-[#F8FAFC]'
                  }`}
                >
                  {showReserveDrivers
                    ? 'Hide Reserves'
                    : `Show Reserves${reserveDrivers.length > 0 ? ` (${reserveDrivers.length})` : ''}`}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowTransfersDrawer(true)}
                data-testid="roster-seat-changes-btn"
                className="px-3 py-1 rounded-lg bg-[#F8FAFC] text-[#0A0A0C] text-[11px] font-bold flex items-center gap-1.5 hover:bg-zinc-200 transition-colors"
              >
                <ArrowLeftRight className="w-3 h-3 stroke-[2]" />
                <span>Roster &amp; Seat Changes</span>
              </button>
            </div>
          </div>

          {/* Drivers Table (Main Grid Only by Default) */}
          <div className="rounded-xl border border-[#1E2028] bg-[#121316] overflow-hidden">
            <div className="px-4 py-2 bg-[#0A0A0C] border-b border-[#1E2028] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#8E95A5]">
              <span>POS / DRIVER</span>
              <div className="flex items-center gap-4">
                <span>W / POD</span>
                <span>PTS</span>
              </div>
            </div>

            {mainGridDrivers.length === 0 ? (
              <div className="px-4 py-12 text-center space-y-3">
                <RefreshCw
                  className={`w-5 h-5 mx-auto text-[#8E95A5] ${
                    isLoadingF1 ? 'animate-spin text-[#E10600]' : ''
                  }`}
                />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#F8FAFC]">
                    {isLoadingF1
                      ? 'Syncing...'
                      : standingsSearch.trim()
                      ? 'No Matching Main Grid Drivers'
                      : 'Standings Unavailable'}
                  </p>
                  <p className="text-[11px] text-[#8E95A5]">
                    {isLoadingF1
                      ? `Syncing official ${selectedF1Season} F1 Drivers standings...`
                      : standingsSearch.trim()
                      ? showReserveDrivers
                        ? 'Check the Reserve & Substitute Drivers section below.'
                        : 'Try toggling Show Reserves to search substitute and reserve drivers.'
                      : `Could not reach live F1 standings feeds for ${selectedF1Season}. Tap below to retry.`}
                  </p>
                </div>
                {!standingsSearch.trim() && (
                  <button
                    type="button"
                    onClick={() => void loadF1Season(selectedF1Season, true)}
                    className="px-3 py-1.5 rounded-lg bg-[#181A20] border border-[#1E2028] text-xs font-semibold text-[#F8FAFC] hover:bg-[#1E2028] transition-colors"
                  >
                    Retry Live Sync
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#1E2028]">
                {mainGridDrivers.map((drv) => {
                  const isFollowedTeam = followedTeamCodes.includes(
                    drv.constructorCode
                  );
                  const canonicalKey = getCanonicalDriverKey(drv);
                  const cachedProfile =
                    driverCareerCache[canonicalKey] ||
                    driverCareerCache[drv.driverCode] ||
                    driverCareerCache[drv.driverId];
                  const isSameDriver = (p?: F1DriverCareerStats): boolean => {
                    if (!p) return false;
                    const a = (p.name || '')
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .toLowerCase()
                      .trim();
                    const b = (drv.driverName || '')
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .toLowerCase()
                      .trim();
                    return Boolean(a && b && a === b);
                  };
                  const profile =
                    (isSameDriver(cachedProfile) ? cachedProfile : undefined) ||
                    (isSameDriver(DRIVER_CAREER_REGISTRY[drv.driverCode])
                      ? DRIVER_CAREER_REGISTRY[drv.driverCode]
                      : undefined) ||
                    (isSameDriver(DRIVER_CAREER_REGISTRY[drv.driverId])
                      ? DRIVER_CAREER_REGISTRY[drv.driverId]
                      : undefined);
                  const safeRowConstructor =
                    drv.constructorName &&
                    !/^formula\s*1(\s+(team|constructor))?$/i.test(drv.constructorName.trim())
                      ? drv.constructorName
                      : profile?.constructorName ||
                        getBaselineDriverCareerProfile(drv.driverCode, drv).constructorName ||
                        '';
                  const safeConstructorLogo =
                    drv.constructorCode === 'CAD'
                      ? F1_LOGOS.CAD
                      : drv.constructorLogo || profile?.constructorLogo || '';
                  const headshot = sanitizeDriverHeadshotPrimaryUrl(
                    drv.headshotUrl || profile?.headshotUrl,
                    (drv.driverCode || '').toUpperCase(),
                    drv.driverName
                  );
                  const fallbackUrls = buildDriverAvatarFallbackUrls(
                    drv.driverName,
                    (drv.driverCode || '').toUpperCase()
                  );
                  const number =
                    (drv.driverNumber && drv.driverNumber > 0 ? drv.driverNumber : 0) ||
                    (profile?.number && profile.number > 0 ? profile.number : 0) ||
                    getBaselineDriverCareerProfile(drv.driverCode, drv).number ||
                    0;
                  const pos = drv.rank ?? drv.position;

                  return (
                    <button
                      key={`${selectedF1Season}-main-${drv.driverId}-${pos}`}
                      type="button"
                      onClick={() => handleOpenDriverProfile(drv)}
                      className={`w-full px-4 py-3 flex items-center justify-between gap-2 text-left transition-colors hover:bg-[#181A20] ${
                        isFollowedTeam ? 'bg-white/[0.02]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 tabular-nums text-xs font-bold text-[#8E95A5]">
                          {pos > 0 ? pos : '—'}
                        </span>

                        <span
                          className="w-1 h-9 rounded-full shrink-0"
                          style={{ backgroundColor: drv.constructorColor }}
                        />

                        <div
                          className="relative w-8 h-8 rounded-full overflow-hidden bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-end justify-center shrink-0"
                          style={{ borderBottomColor: drv.constructorColor, borderBottomWidth: '2px' }}
                        >
                          <SmartAvatar
                            name={drv.driverName}
                            type="f1-driver"
                            driverIdOrCode={drv.driverCode}
                            primaryUrl={headshot}
                            fallbackUrls={fallbackUrls}
                            fallbackLabel={number > 0 ? `#${number}` : drv.driverCode}
                            alt={drv.driverName}
                            className="w-full h-full"
                            onMinDimensionCheck={(naturalWidth) =>
                              naturalWidth === 0 || naturalWidth > 100
                            }
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-[#F8FAFC] truncate">
                              {drv.driverName}
                            </span>
                            {number > 0 && (
                              <span
                                className="font-display text-xs font-extrabold italic tabular-nums shrink-0"
                                style={{ color: drv.constructorColor }}
                              >
                                #{number}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px] text-[#8E95A5]">
                            <OfficialLogo
                              src={safeConstructorLogo}
                              alt={safeRowConstructor || drv.constructorName}
                              size="xs"
                              fallbackCode={drv.constructorCode}
                              mediaType="f1-team-logo"
                            />
                            <span className="truncate">
                              {safeRowConstructor || drv.constructorName}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 shrink-0 tabular-nums">
                        <div className="text-right text-xs text-[#8E95A5]">
                          <span className="text-[#F8FAFC] font-semibold">
                            {drv.wins}W
                          </span>{' '}
                          · {drv.podiums}P
                        </div>
                        <div className="min-w-[44px] px-2.5 py-1 rounded-md bg-[#181A20] border border-[#1E2028] text-center text-xs font-bold text-[#F8FAFC]">
                          {drv.points}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Separated Reserve & Substitute Drivers Section (Shown Only When Toggled ON) */}
          {showReserveDrivers && reserveDrivers.length > 0 && (
            <div
              className="rounded-xl border border-amber-500/25 bg-[#121316] overflow-hidden"
              data-testid="reserve-drivers-section"
            >
              <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Reserve &amp; Substitute Drivers
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-200 text-[10px] font-bold tabular-nums">
                    {reserveDrivers.length}
                  </span>
                </div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8E95A5]">
                  W / POD · PTS
                </span>
              </div>

              <div className="divide-y divide-[#1E2028]">
                {reserveDrivers.map((drv) => {
                  const canonicalKey = getCanonicalDriverKey(drv);
                  const cachedProfile =
                    driverCareerCache[canonicalKey] ||
                    driverCareerCache[drv.driverCode] ||
                    driverCareerCache[drv.driverId];
                  const isSameDriver = (p?: F1DriverCareerStats): boolean => {
                    if (!p) return false;
                    const a = (p.name || '')
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .toLowerCase()
                      .trim();
                    const b = (drv.driverName || '')
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .toLowerCase()
                      .trim();
                    return Boolean(a && b && a === b);
                  };
                  const profile =
                    (isSameDriver(cachedProfile) ? cachedProfile : undefined) ||
                    (isSameDriver(DRIVER_CAREER_REGISTRY[drv.driverCode])
                      ? DRIVER_CAREER_REGISTRY[drv.driverCode]
                      : undefined) ||
                    (isSameDriver(DRIVER_CAREER_REGISTRY[drv.driverId])
                      ? DRIVER_CAREER_REGISTRY[drv.driverId]
                      : undefined);
                  const safeRowConstructor =
                    drv.constructorName &&
                    !/^formula\s*1(\s+(team|constructor))?$/i.test(drv.constructorName.trim())
                      ? drv.constructorName
                      : profile?.constructorName ||
                        getBaselineDriverCareerProfile(drv.driverCode, drv).constructorName ||
                        '';
                  const safeConstructorLogo =
                    drv.constructorCode === 'CAD'
                      ? F1_LOGOS.CAD
                      : drv.constructorLogo || profile?.constructorLogo || '';
                  const headshot = sanitizeDriverHeadshotPrimaryUrl(
                    drv.headshotUrl || profile?.headshotUrl,
                    (drv.driverCode || '').toUpperCase(),
                    drv.driverName
                  );
                  const fallbackUrls = buildDriverAvatarFallbackUrls(
                    drv.driverName,
                    (drv.driverCode || '').toUpperCase()
                  );
                  const number =
                    (drv.driverNumber && drv.driverNumber > 0 ? drv.driverNumber : 0) ||
                    (profile?.number && profile.number > 0 ? profile.number : 0) ||
                    getBaselineDriverCareerProfile(drv.driverCode, drv).number ||
                    0;
                  const pos = drv.rank ?? drv.position;
                  const badgeLabel = pos > 0 && drv.points >= 0 && drv.rosterStatus !== 'FORMER' && drv.gapToLeader !== 'RESERVE'
                    ? 'SUB'
                    : 'RESERVE';

                  return (
                    <button
                      key={`${selectedF1Season}-res-${drv.driverId}-${drv.driverCode}`}
                      type="button"
                      onClick={() => handleOpenDriverProfile(drv)}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left transition-colors hover:bg-[#181A20]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 tabular-nums text-[11px] font-bold text-amber-300/90">
                          {pos > 0 ? `P${pos}` : 'RES'}
                        </span>

                        <span
                          className="w-1 h-9 rounded-full shrink-0 opacity-75"
                          style={{ backgroundColor: drv.constructorColor }}
                        />

                        <div
                          className="relative w-8 h-8 rounded-full overflow-hidden bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-end justify-center shrink-0"
                          style={{ borderBottomColor: drv.constructorColor, borderBottomWidth: '2px' }}
                        >
                          <SmartAvatar
                            name={drv.driverName}
                            type="f1-driver"
                            driverIdOrCode={drv.driverCode}
                            primaryUrl={headshot}
                            fallbackUrls={fallbackUrls}
                            fallbackLabel={number > 0 ? `#${number}` : drv.driverCode}
                            alt={drv.driverName}
                            className="w-full h-full"
                            onMinDimensionCheck={(naturalWidth) =>
                              naturalWidth === 0 || naturalWidth > 100
                            }
                          />
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-[#F8FAFC] truncate">
                              {drv.driverName}
                            </span>
                            {number > 0 && (
                              <span
                                className="font-display text-xs font-extrabold italic tabular-nums shrink-0"
                                style={{ color: drv.constructorColor }}
                              >
                                #{number}
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase shrink-0">
                              {badgeLabel}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px] text-[#8E95A5]">
                            <OfficialLogo
                              src={safeConstructorLogo}
                              alt={safeRowConstructor || drv.constructorName}
                              size="xs"
                              fallbackCode={drv.constructorCode}
                              mediaType="f1-team-logo"
                            />
                            <span className="truncate">
                              {safeRowConstructor || drv.constructorName}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 shrink-0 tabular-nums">
                        <div className="text-right text-xs text-[#8E95A5]">
                          <span className="text-[#F8FAFC] font-semibold">
                            {drv.wins}W
                          </span>{' '}
                          · {drv.podiums}P
                        </div>
                        <div className="min-w-[44px] px-2.5 py-1 rounded-md bg-[#181A20] border border-[#1E2028] text-center text-xs font-bold text-[#F8FAFC]">
                          {drv.points}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* VIEW 2: FORMULA 1 WORLD CONSTRUCTORS CHAMPIONSHIP (WCC) */}
      {category === 'F1_WCC' && (
        <section
          className="px-4 space-y-3"
          aria-label="Formula 1 World Constructors Championship"
        >
          {/* F1 Season Year Selector (2026 - 2021) */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#121316] border border-[#1E2028] overflow-x-auto no-scrollbar max-w-full">
              {F1_AVAILABLE_SEASONS.map((yr) => {
                const active = selectedF1Season === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setSelectedF1Season(yr)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums transition-colors shrink-0 ${
                      active
                        ? 'bg-[#E10600] text-[#F8FAFC]'
                        : 'text-[#8E95A5] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {yr}
                  </button>
                );
              })}
            </div>

            {activeF1Data?.verifiedAtIST && false && (
              <span />
            )}
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <OfficialLogo src={F1_LOGOS.F1_MAIN} alt="Formula 1" size="xs" />
              <h2 className="font-display text-sm font-bold uppercase tracking-tight text-[#F8FAFC]">
                {selectedF1Season} F1 Constructors Championship
              </h2>
            </div>
            <span className="text-[11px] text-[#8E95A5]">
              {activeF1Data?.round ? `Round ${activeF1Data.round}` : 'Official FIA'}
            </span>
          </div>

          <div className="rounded-xl border border-[#1E2028] bg-[#121316] overflow-hidden">
            <div className="px-4 py-2 bg-[#0A0A0C] border-b border-[#1E2028] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#8E95A5]">
              <span>POS / CONSTRUCTOR</span>
              <div className="flex items-center gap-4">
                <span>W / POD / POLES</span>
                <span>PTS</span>
              </div>
            </div>

            {activeF1Constructors.length === 0 ? (
              <div className="px-4 py-12 text-center space-y-3">
                <RefreshCw
                  className={`w-5 h-5 mx-auto text-[#8E95A5] ${
                    isLoadingF1 ? 'animate-spin text-[#E10600]' : ''
                  }`}
                />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#F8FAFC]">
                    {isLoadingF1 ? 'Syncing...' : 'Standings Unavailable'}
                  </p>
                  <p className="text-[11px] text-[#8E95A5]">
                    {isLoadingF1
                      ? `Syncing official ${selectedF1Season} FIA Constructors standings...`
                      : `Could not reach Jolpica F1 API for ${selectedF1Season}. Tap below to retry.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadF1Season(selectedF1Season, true)}
                  className="px-3 py-1.5 rounded-lg bg-[#181A20] border border-[#1E2028] text-xs font-semibold text-[#F8FAFC] hover:bg-[#1E2028] transition-colors"
                >
                  Retry Live Sync
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#1E2028]">
                {displayedConstructors.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                    No constructors match “{standingsSearch}”.
                  </div>
                ) : displayedConstructors.map((team) => {
                  const isFollowed = followedTeamCodes.includes(
                    team.constructorCode
                  );
                  const pos = team.rank ?? team.position;
                  return (
                    <div
                      key={`${selectedF1Season}-${team.constructorCode}-${pos}`}
                      className={`px-4 py-3.5 flex items-center justify-between gap-2 ${
                        isFollowed ? 'bg-[#E10600]/10' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 tabular-nums text-xs font-bold text-[#8E95A5]">
                          {pos}
                        </span>

                        <span
                          className="w-1 h-9 rounded-full shrink-0"
                          style={{ backgroundColor: team.constructorColor }}
                        />

                        <OfficialLogo
                          src={team.constructorLogo}
                          alt={team.constructorName}
                          size="sm"
                          fallbackCode={team.constructorCode}
                        />

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-[#F8FAFC] truncate">
                              {team.constructorName}
                            </span>
                            {isFollowed && (
                              <span className="px-1.5 py-0.2 rounded-md bg-[#E10600] text-[#F8FAFC] text-[9px] font-bold uppercase">
                                FAV
                              </span>
                            )}
                          </div>
                          {team.drivers.length > 0 && (
                            <div className="text-[11px] text-[#8E95A5] truncate">
                              {team.drivers.join(' • ')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-4 shrink-0 tabular-nums">
                        <div className="text-right text-xs text-[#8E95A5]">
                          <span className="text-[#F8FAFC] font-semibold">
                            {team.wins}W
                          </span>{' '}
                          · {team.podiums}P · {team.poles}PL
                        </div>
                        <div className="min-w-[46px] px-2.5 py-1 rounded-md bg-[#181A20] border border-[#1E2028] text-center text-xs font-bold text-[#F8FAFC]">
                          {team.points}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* VIEW 3: FOOTBALL LEAGUE TABLES (PREMIER LEAGUE, ISL, UCL, LA LIGA, SERIE A, BUNDESLIGA, BRASILEIRÃO) */}
      {category === 'FOOTBALL_LEAGUES' && (
        <section
          className="px-4 space-y-3"
          aria-label="Football League Standings"
        >
          {/* League Selector Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {leagueSelectorList.map((lg) => {
              const active = lg.id === selectedLeagueId;
              const lgLabel = lg.name || lg.shortName || lg.leagueName;
              return (
                <button
                  key={lg.id}
                  type="button"
                  onClick={() => setSelectedLeagueId(lg.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#F8FAFC] text-[#0A0A0C] font-bold'
                      : 'bg-[#121316] text-[#8E95A5] border border-[#1E2028] hover:text-[#F8FAFC]'
                  }`}
                >
                  <OfficialLogo
                    src={lg.competitionLogo}
                    alt={lgLabel}
                    size="xs"
                  />
                  <span>{lgLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Football Season Year Selector */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#121316] border border-[#1E2028]">
              {FOOTBALL_AVAILABLE_SEASONS.map((s) => {
                const active = selectedFootballSeason === s.year;
                const label =
                  activeLeague.espnSlug === 'bra.1'
                    ? String(s.year)
                    : s.label;
                return (
                  <button
                    key={s.year}
                    type="button"
                    onClick={() => setSelectedFootballSeason(s.year)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                      active
                        ? 'bg-emerald-400 text-[#0A0A0C]'
                        : 'text-[#8E95A5] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {activeLeague.verifiedAtIST && false && (
              <span />
            )}
          </div>

          <div className="rounded-xl border border-[#1E2028] bg-[#121316] overflow-hidden">
            {/* League Header */}
            <div className="px-4 py-3 border-b border-[#1E2028] bg-[#181A20]/70 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <OfficialLogo
                  src={activeLeague.competitionLogo}
                  alt={activeLeague.name || activeLeague.leagueName}
                  size="sm"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-bold text-[#F8FAFC] truncate">
                    {activeLeague.name || activeLeague.leagueName}
                  </h2>
                  <p className="text-[11px] text-[#8E95A5]">
                    {activeLeague.country} •{' '}
                    {activeLeague.season || activeLeague.seasonLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  void loadFootballLeagueSeason(
                    selectedLeagueId,
                    selectedFootballSeason,
                    true
                  )
                }
                title="Refresh Official League Table"
                className="p-1.5 rounded-lg bg-[#0A0A0C] border border-[#1E2028] text-[#8E95A5] hover:text-[#F8FAFC] transition-colors"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    isLoadingFootball ? 'animate-spin text-emerald-400' : ''
                  }`}
                />
              </button>
            </div>

            {/* Table Column Header */}
            <div className="px-2.5 min-[380px]:px-3 py-2 bg-[#0A0A0C] border-b border-[#1E2028] grid grid-cols-[20px_minmax(0,1fr)_22px_22px_22px_22px_30px_32px] min-[390px]:grid-cols-[24px_minmax(0,1fr)_28px_28px_28px_28px_36px_38px] items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#8E95A5] tabular-nums">
              <span>#</span>
              <span>CLUB</span>
              <span className="text-center">P</span>
              <span className="text-center">W</span>
              <span className="text-center">D</span>
              <span className="text-center">L</span>
              <span className="text-center">GD</span>
              <span className="text-right">PTS</span>
            </div>

            {/* Table Rows or Syncing State */}
            {activeLeague.rows.length === 0 ? (
              <div className="px-4 py-12 text-center space-y-3">
                <RefreshCw
                  className={`w-5 h-5 mx-auto text-[#8E95A5] ${
                    isLoadingFootball ? 'animate-spin text-emerald-400' : ''
                  }`}
                />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[#F8FAFC]">
                    {isLoadingFootball ? 'Syncing...' : 'Table Temporarily Unavailable'}
                  </p>
                  <p className="text-[11px] text-[#8E95A5]">
                    {isLoadingFootball
                      ? 'Syncing official league table...'
                      : 'ESPN standings could not be loaded right now. Tap below to retry.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void loadFootballLeagueSeason(
                      selectedLeagueId,
                      selectedFootballSeason,
                      true
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#181A20] border border-[#1E2028] text-xs font-semibold text-[#F8FAFC] hover:bg-[#1E2028] transition-colors"
                >
                  Retry Live Sync
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#1E2028]">
                {displayedFootballRows.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                    No clubs match “{standingsSearch}”.
                  </div>
                ) : displayedFootballRows.map((row, idx) => {
                  const isFavorite =
                    followedTeamCodes.includes(row.teamCode) ||
                    row.teamCode === 'SAN' ||
                    row.teamCode === 'MCI' ||
                    row.teamCode === 'KBFC';
                  const zone = row.zone ?? row.qualificationZone;
                  const pos = row.rank ?? row.position ?? idx + 1;

                  return (
                    <div
                      key={`${row.teamCode}-${pos}`}
                      className={`px-2.5 min-[380px]:px-3 py-2.5 grid grid-cols-[20px_minmax(0,1fr)_22px_22px_22px_22px_30px_32px] min-[390px]:grid-cols-[24px_minmax(0,1fr)_28px_28px_28px_28px_36px_38px] items-center gap-1 text-xs tabular-nums ${
                        isFavorite ? 'bg-emerald-500/10' : ''
                      }`}
                    >
                      <span
                        className={`font-bold ${
                          zone === 'CHAMPIONS_LEAGUE' || zone === 'LIBERTADORES'
                            ? 'text-emerald-400'
                            : zone === 'RELEGATION'
                            ? 'text-[#E10600]'
                            : 'text-[#8E95A5]'
                        }`}
                      >
                        {pos}
                      </span>

                      <div className="flex items-center gap-1.5 min-w-0 overflow-hidden pr-1">
                        <OfficialLogo
                          src={row.teamLogo}
                          alt={row.teamName}
                          size="xs"
                          fallbackCode={row.teamCode}
                        />
                        <div className="min-w-0 flex-1 flex items-center gap-1 overflow-hidden">
                          <span
                            className={`truncate ${
                              isFavorite
                                ? 'font-bold text-[#F8FAFC]'
                                : 'font-medium text-[#F8FAFC]/90'
                            }`}
                          >
                            {row.teamName}
                          </span>
                          {row.deductionPoints && row.deductionPoints > 0 && (
                            <span
                              title={
                                row.deductionNote ||
                                `${row.deductionPoints} pts deducted`
                              }
                              className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold shrink-0"
                            >
                              -{row.deductionPoints}
                            </span>
                          )}
                        </div>
                      </div>

                      <span className="text-center text-[#F8FAFC]/80">
                        {row.played}
                      </span>
                      <span className="text-center text-[#F8FAFC]/80">
                        {row.won}
                      </span>
                      <span className="text-center text-[#8E95A5]">
                        {row.drawn}
                      </span>
                      <span className="text-center text-[#8E95A5]">
                        {row.lost}
                      </span>
                      <span
                        className={`text-center font-medium ${
                          row.goalDifference.startsWith('+')
                            ? 'text-emerald-400'
                            : row.goalDifference.startsWith('-')
                            ? 'text-[#E10600]'
                            : 'text-[#8E95A5]'
                        }`}
                      >
                        {row.goalDifference}
                      </span>
                      <span className="text-right font-bold text-[#F8FAFC]">
                        {row.points}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ROSTER & SEAT CHANGES DRAWER / MODAL */}
      {showTransfersDrawer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="F1 Roster and Seat Changes Timeline"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-[430px] max-h-[85vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[#1E2028] bg-[#121316] text-[#F8FAFC] shadow-2xl pb-[env(safe-area-inset-bottom)]">
            <div className="px-4 py-3.5 border-b border-[#1E2028] bg-[#181A20] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-[#E10600] shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-[#F8FAFC] truncate">
                    F1 Roster &amp; Seat Changes
                  </h3>
                  <p className="text-xs text-[#8E95A5] truncate">
                    Official FIA Driver Transfers, Swaps &amp; Rookie Promotions
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowTransfersDrawer(false)}
                aria-label="Close Roster Transfers Drawer"
                className="h-8 w-8 rounded-lg border border-[#1E2028] flex items-center justify-center text-[#8E95A5] hover:text-[#F8FAFC]"
              >
                <X className="w-4 h-4 stroke-[1.5]" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {rosterTransfers.map((tr) => (
                <div
                  key={tr.id}
                  className="p-3.5 rounded-xl bg-[#181A20] border border-[#1E2028] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F8FAFC]">
                      {tr.driverName} ({tr.driverCode})
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#E10600]/20 border border-[#E10600]/40 text-[10px] font-bold text-[#F8FAFC] uppercase">
                      {tr.changeType.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-[#F8FAFC]">
                    <span className="text-[#8E95A5]">
                      {tr.previousTeam || tr.fromTeam}
                    </span>
                    <span className="text-amber-400 font-bold">→</span>
                    <span className="font-semibold text-emerald-400">
                      {tr.newTeam || tr.toTeam}
                    </span>
                  </div>

                  <p className="text-xs text-[#8E95A5] leading-relaxed">
                    {tr.summary}
                  </p>

                  <div className="text-[10px] text-[#8E95A5] font-medium">
                    Effective: {tr.effectiveRound || tr.dateLabel} (
                    {tr.dateLabel})
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* OFFICIAL F1 APP DRIVER CAREER PROFILE MODAL */}
      <DriverCareerProfileModal
        driver={selectedDriverModal}
        isOnline={isOnline}
        onClose={() => setSelectedDriverModal(null)}
        onUpdateCachedDriver={onCacheDriverStats}
      />
    </div>
  );
};


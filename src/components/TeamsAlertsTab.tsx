import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  ExternalLink,
  Flag,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  ArmedAlarm,
  ClashDetectorSettings,
  ClashFilterMode,
  ClashTypeMode,
  F1Weekend,
  FootballMatch,
  PrefetchCacheEntry,
  TeamInfo,
} from '../types/sports';
import {
  calculateAlarmCountdown,
  generateGoogleCalendarUrl,
} from '../utils/scheduleLogic';
import { getPlatformAlarmLabels } from '../utils/platform';
import { OfficialLogo } from './OfficialLogo';
import { rankFuzzyItems } from '../utils/fuzzySearch';
import {
  AnimatedBellIcon,
  AnimatedCalendarIcon,
  AnimatedCheckeredFlagIcon,
  AnimatedOrbitSyncIcon,
  AnimatedPitchIcon,
  AnimatedRadarIcon,
} from './AnimatedIcons';

type ExpandableSectionId =
  | 'FOOTBALL_CLUBS'
  | 'F1_CONSTRUCTORS'
  | 'EVENT_REMINDERS'
  | 'CLASH_DETECTOR'
  | 'DATA_SYNC'
  | 'CALENDAR_SYNC';

interface TeamsAlertsTabProps {
  allTeams: TeamInfo[];
  followedTeamCodes: string[];
  onToggleFollowTeam: (code: string) => void;
  armedAlarms: ArmedAlarm[];
  onRemoveAlarm: (id: string) => void;
  onTriggerTestAlarmOverlay: (alarm?: ArmedAlarm) => void;
  matches: FootballMatch[];
  f1Weekends: F1Weekend[];
  onExportAllFollowedICS: () => void;
  onExportArmedSessionsICS?: () => void;
  onOpenAppSettingsModal?: () => void;
  isOnline: boolean;
  logoCacheStatus: { cachedCount: number; totalCount: number };
  prefetchCache: Record<string, PrefetchCacheEntry>;
  cachedPlayerCount: number;
  cachedDriverCount: number;
  archiveCount: number;
  lastSyncedAtIST: string;
  onForceRefreshCache: () => void;
  clashSettings?: ClashDetectorSettings;
  onUpdateClashSettings?: (
    updater: (prev: ClashDetectorSettings) => ClashDetectorSettings
  ) => void;
  showClashDetector?: boolean;
  onToggleShowClashDetector?: () => void;
  quickClubCodes?: string[];
  onToggleQuickClubCode?: (code: string) => void;
}

export const TeamsAlertsTab: React.FC<TeamsAlertsTabProps> = ({
  allTeams,
  followedTeamCodes,
  onToggleFollowTeam,
  armedAlarms,
  onRemoveAlarm,
  onTriggerTestAlarmOverlay,
  matches,
  f1Weekends,
  onExportAllFollowedICS,
  onExportArmedSessionsICS,
  onOpenAppSettingsModal,
  isOnline,
  logoCacheStatus,
  prefetchCache,
  cachedPlayerCount,
  cachedDriverCount,
  archiveCount,
  lastSyncedAtIST,
  onForceRefreshCache,
  clashSettings,
  onUpdateClashSettings,
  showClashDetector = true,
  onToggleShowClashDetector,
  quickClubCodes = [],
  onToggleQuickClubCode,
}) => {
  const [expandedSections, setExpandedSections] = useState<
    Record<ExpandableSectionId, boolean>
  >({
    FOOTBALL_CLUBS: false,
    F1_CONSTRUCTORS: false,
    EVENT_REMINDERS: false,
    CLASH_DETECTOR: false,
    DATA_SYNC: false,
    CALENDAR_SYNC: false,
  });
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [clubSearch, setClubSearch] = useState<string>('');
  const [f1Search, setF1Search] = useState<string>('');
  const [calendarExportMode, setCalendarExportMode] = useState<'SAVED_REMINDERS' | 'FOLLOWED_SCHEDULE'>('SAVED_REMINDERS');

  const toggleSection = (id: ExpandableSectionId) => {
    setExpandedSections((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const footballClubs = useMemo(
    () => allTeams.filter((t) => t.sport === 'FOOTBALL'),
    [allTeams]
  );
  const f1Constructors = useMemo(
    () => allTeams.filter((t) => t.sport === 'F1'),
    [allTeams]
  );

  const filteredFootballClubs = useMemo(
    () =>
      rankFuzzyItems(footballClubs, clubSearch, (c) => [c.name, c.shortName, c.code]),
    [footballClubs, clubSearch]
  );

  const filteredF1Constructors = useMemo(
    () =>
      rankFuzzyItems(f1Constructors, f1Search, (c) => [c.name, c.shortName, c.code]),
    [f1Constructors, f1Search]
  );

  const followedFootballCount = footballClubs.filter((c) =>
    followedTeamCodes.includes(c.code)
  ).length;
  const followedF1Count = f1Constructors.filter((c) =>
    followedTeamCodes.includes(c.code)
  ).length;

  const totalSessionsCount = f1Weekends.reduce(
    (acc, w) => acc + w.sessions.length,
    0
  );

  const upcomingOnlyMatches = matches.filter(
    (m) => m.liveStatus !== 'FINAL' && m.timeWindow !== 'PAST_RESULTS'
  );
  const nextPriorityMatch =
    upcomingOnlyMatches.find((m) =>
      followedTeamCodes.includes(m.homeTeam.code)
    ) ||
    upcomingOnlyMatches[0] ||
    matches[0];

  const gcalUrl = nextPriorityMatch
    ? generateGoogleCalendarUrl({
        title: `${nextPriorityMatch.homeTeam.name} vs ${nextPriorityMatch.awayTeam.name} (${nextPriorityMatch.competition})`,
        description: `${nextPriorityMatch.competition} • Kickoff at ${nextPriorityMatch.istTimeLabel}`,
        location: `${nextPriorityMatch.venue}, ${nextPriorityMatch.city}`,
        startTimeISO: nextPriorityMatch.startTimeISO,
        durationMinutes: nextPriorityMatch.durationMinutes,
      })
    : '';

  const handleForceRefresh = () => {
    setIsRefreshing(true);
    onForceRefreshCache();
    setSyncFeedback('Schedules & standings updated in IST');
    window.setTimeout(() => setIsRefreshing(false), 1200);
    window.setTimeout(() => setSyncFeedback(null), 4000);
  };

  const anyExpanded = Object.values(expandedSections).some(Boolean);

  return (
    <div className="pb-28 px-4 pt-3.5 space-y-3.5">
      {/* Minimal Header with Integrated Spinning Sync Pill */}
      <div className="flex items-center justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <h1
            className="font-display text-lg font-extrabold tracking-tight leading-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            My Teams &amp; Alerts
          </h1>
          <p className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Clubs, alarms, clash rules &amp; calendar sync
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {anyExpanded && (
            <button
              type="button"
              onClick={() =>
                setExpandedSections({
                  FOOTBALL_CLUBS: false,
                  F1_CONSTRUCTORS: false,
                  EVENT_REMINDERS: false,
                  CLASH_DETECTOR: false,
                  DATA_SYNC: false,
                  CALENDAR_SYNC: false,
                })
              }
              className="h-8 px-2.5 rounded-full text-[11px] font-semibold active:scale-[0.97] transition-all cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-muted)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              Collapse
            </button>
          )}
          <button
            type="button"
            onClick={handleForceRefresh}
            data-testid="verify-sync-now-btn"
            className="h-8 px-3 rounded-full text-[11px] font-semibold flex items-center gap-1.5 active:scale-[0.96] transition-all shrink-0 cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-primary-soft)',
              color: 'var(--accent-primary)',
              border: '1px solid var(--accent-primary)',
            }}
          >
            <RefreshCw className={`w-3.5 h-3.5 stroke-[2.2] ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Syncing' : 'Sync'}</span>
          </button>
        </div>
      </div>

      {syncFeedback && (
        <div
          role="status"
          data-testid="verify-sync-toast"
          className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-400 font-semibold flex items-center justify-center gap-1.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{syncFeedback}</span>
        </div>
      )}

      {/* SLEEK FULL-WIDTH GROUPED SETTINGS LIST (Zero Truncation) */}
      <div
        className="rounded-2xl overflow-hidden divide-y"
        role="group"
        aria-label="My Teams and Alerts Options"
        style={{
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
          boxShadow: 'var(--card-shadow)',
        }}
      >
        {(
          [
            {
              id: 'FOOTBALL_CLUBS' as ExpandableSectionId,
              testId: 'toggle-football-clubs-btn',
              title: 'Football Clubs',
              subtitle: 'Manage followed clubs across leagues',
              pill: `${followedFootballCount}/${footballClubs.length} Followed`,
              pillColor: 'var(--accent-primary)',
              pillBg: 'var(--accent-primary-soft)',
              icon: (
                <AnimatedPitchIcon className="w-[18px] h-[18px]" color="#10B981" />
              ),
              iconBg: 'rgba(16,185,129,0.14)',
              show: true,
            },
            {
              id: 'F1_CONSTRUCTORS' as ExpandableSectionId,
              testId: 'toggle-f1-constructors-btn',
              title: 'Formula 1 Teams',
              subtitle: 'Live grid constructors & garages',
              pill: `${followedF1Count}/${f1Constructors.length} Followed`,
              pillColor: '#E10600',
              pillBg: 'rgba(225,6,0,0.14)',
              icon: (
                <AnimatedCheckeredFlagIcon className="w-[18px] h-[18px]" color="#E10600" />
              ),
              iconBg: 'rgba(225,6,0,0.14)',
              show: true,
            },
            {
              id: 'EVENT_REMINDERS' as ExpandableSectionId,
              testId: 'toggle-event-reminders-btn',
              title: 'Event Reminders',
              subtitle: 'Native alarms & kickoff alert tones',
              pill: `${armedAlarms.length} Active`,
              pillColor: 'var(--accent-gold)',
              pillBg: 'rgba(245,158,11,0.14)',
              icon: (
                <AnimatedBellIcon
                  className="w-[18px] h-[18px]"
                  color="#F59E0B"
                  active={armedAlarms.length > 0}
                />
              ),
              iconBg: 'rgba(245,158,11,0.14)',
              show: true,
            },
            {
              id: 'CLASH_DETECTOR' as ExpandableSectionId,
              testId: 'toggle-clash-detector-btn',
              title: 'Clash Detector',
              subtitle: 'Overlap alerts for Match × Match & F1',
              pill: clashSettings?.enabled ? 'Active' : 'Paused',
              pillColor: clashSettings?.enabled ? '#F59E0B' : 'var(--text-muted)',
              pillBg: clashSettings?.enabled ? 'rgba(245,158,11,0.14)' : 'var(--bg-elevated)',
              icon: (
                <AnimatedRadarIcon
                  className="w-[18px] h-[18px]"
                  color="#F59E0B"
                  active={Boolean(clashSettings?.enabled)}
                />
              ),
              iconBg: 'rgba(245,158,11,0.14)',
              show: Boolean(clashSettings && onUpdateClashSettings),
            },
            {
              id: 'DATA_SYNC' as ExpandableSectionId,
              testId: 'toggle-data-sync-btn',
              title: 'Schedule & Standings Sync',
              subtitle: `Last synced ${lastSyncedAtIST}`,
              pill: `${matches.length + totalSessionsCount} Events`,
              pillColor: 'var(--text-secondary)',
              pillBg: 'var(--bg-elevated)',
              icon: (
                <AnimatedOrbitSyncIcon
                  className="w-[18px] h-[18px]"
                  color="#10B981"
                  active={isRefreshing}
                />
              ),
              iconBg: 'rgba(16,185,129,0.14)',
              show: true,
            },
            {
              id: 'CALENDAR_SYNC' as ExpandableSectionId,
              testId: 'toggle-calendar-sync-btn',
              title: 'Calendar Sync',
              subtitle: 'Export .ICS bundle or Google Calendar',
              pill: '.ICS / GCal',
              pillColor: 'var(--text-secondary)',
              pillBg: 'var(--bg-elevated)',
              icon: (
                <AnimatedCalendarIcon className="w-[18px] h-[18px]" color="#10B981" />
              ),
              iconBg: 'rgba(16,185,129,0.14)',
              show: true,
            },
          ] as const
        )
          .filter((item) => item.show)
          .map((item) => {
            const isOpen = expandedSections[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleSection(item.id)}
                aria-expanded={isOpen}
                data-testid={item.testId}
                className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left active:scale-[0.99] transition-all cursor-pointer"
                style={{
                  backgroundColor: isOpen ? 'var(--bg-elevated)' : 'transparent',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: item.iconBg }}
                  >
                    {item.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-[13px] font-bold leading-tight"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {item.title}
                    </div>
                    <div
                      className="text-[11px] leading-snug mt-0.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.subtitle}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className="px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums whitespace-nowrap"
                    style={{
                      backgroundColor: item.pillBg,
                      color: item.pillColor,
                    }}
                  >
                    {item.pill}
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-primary)' }} />
                  ) : (
                    <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  )}
                </div>
              </button>
            );
          })}
      </div>

      {/* EXPANDED PANEL 1: FOLLOWED FOOTBALL CLUBS */}
      {expandedSections.FOOTBALL_CLUBS && (
        <section
          className="rounded-2xl p-4 space-y-3"
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
          }}
          aria-label="Followed Football Clubs"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Followed Football Clubs ({followedFootballCount}/{footballClubs.length})
            </h2>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Tap to toggle
            </span>
          </div>

          <div className="relative flex items-center">
            <Search
              className="w-3.5 h-3.5 absolute left-3 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={clubSearch}
              onChange={(e) => setClubSearch(e.target.value)}
              placeholder="Search clubs (e.g., man cty, barca, kerala blster)..."
              aria-label="Search football clubs"
              className="w-full h-9 pl-8 pr-9 rounded-xl text-xs focus:outline-none transition-colors"
              style={{
                backgroundColor: 'var(--bg-primary)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {clubSearch && (
              <button
                type="button"
                onClick={() => setClubSearch('')}
                aria-label="Clear club search"
                className="absolute right-2.5 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {filteredFootballClubs.length === 0 ? (
            <div className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No clubs match “{clubSearch}”.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {filteredFootballClubs.map((club) => {
                const followed = followedTeamCodes.includes(club.code);
                return (
                  <button
                    key={club.id}
                    type="button"
                    onClick={() => onToggleFollowTeam(club.code)}
                    aria-pressed={followed}
                    className="min-h-[44px] p-2.5 rounded-xl border text-left flex items-center justify-between gap-1.5 active:scale-[0.97] transition-all cursor-pointer"
                    style={{
                      backgroundColor: followed
                        ? 'var(--accent-primary-soft)'
                        : 'var(--bg-elevated)',
                      borderColor: followed
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                      color: followed
                        ? 'var(--text-primary)'
                        : 'var(--text-muted)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <OfficialLogo
                        src={club.logoUrl}
                        alt={club.name}
                        size="xs"
                        fallbackCode={club.code}
                      />
                      <span className="text-xs font-bold truncate">
                        {club.code}
                      </span>
                    </div>
                    {followed && (
                      <Check
                        className="w-3.5 h-3.5 stroke-[2.2] shrink-0"
                        style={{ color: 'var(--accent-primary)' }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* EXPANDED PANEL 2: FORMULA 1 CONSTRUCTORS */}
      {expandedSections.F1_CONSTRUCTORS && (
        <section
          className="rounded-2xl p-4 space-y-3"
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
          }}
          aria-label="Followed Formula 1 Constructors"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Formula 1 Teams ({followedF1Count}/{f1Constructors.length})
            </h2>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Tap to toggle
            </span>
          </div>

          <div className="relative flex items-center">
            <Search
              className="w-3.5 h-3.5 absolute left-3 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={f1Search}
              onChange={(e) => setF1Search(e.target.value)}
              placeholder="Search F1 teams (e.g., ferari, rbr, merc)..."
              aria-label="Search Formula 1 constructors"
              className="w-full h-9 pl-8 pr-9 rounded-xl text-xs focus:outline-none transition-colors"
              style={{
                backgroundColor: 'var(--bg-primary)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {f1Search && (
              <button
                type="button"
                onClick={() => setF1Search('')}
                aria-label="Clear F1 search"
                className="absolute right-2.5 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {filteredF1Constructors.length === 0 ? (
            <div className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No F1 teams match “{f1Search}”.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {filteredF1Constructors.map((team) => {
                const followed = followedTeamCodes.includes(team.code);
                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => onToggleFollowTeam(team.code)}
                    aria-pressed={followed}
                    className="min-h-[44px] p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 active:scale-[0.97] transition-all cursor-pointer"
                    style={{
                      backgroundColor: followed
                        ? 'rgba(225,6,0,0.14)'
                        : 'var(--bg-elevated)',
                      borderColor: followed ? '#E10600' : 'var(--border-subtle)',
                      color: followed
                        ? 'var(--text-primary)'
                        : 'var(--text-muted)',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <OfficialLogo
                        src={team.logoUrl}
                        alt={team.name}
                        size="xs"
                        fallbackCode={team.code}
                      />
                      <span className="text-xs font-bold truncate">
                        {team.shortName}
                      </span>
                    </div>
                    {followed && (
                      <Check className="w-3.5 h-3.5 stroke-[2.2] text-[#E10600] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* EXPANDED PANEL 3: ACTIVE EVENT REMINDERS */}
      {expandedSections.EVENT_REMINDERS && (
        <section
          className="rounded-xl border border-[#1E2028] bg-[#121316] overflow-hidden"
          aria-label="Active Event Reminders"
        >
          <div className="px-4 py-3 border-b border-[#1E2028] bg-[#181A20] flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
                Event Reminders ({armedAlarms.length})
              </h2>
            </div>

            {armedAlarms.length > 0 && (
              <div className="flex items-center gap-1.5">
                {onExportArmedSessionsICS && (
                  <button
                    type="button"
                    data-testid="reminders-quick-export-btn"
                    onClick={onExportArmedSessionsICS}
                    className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-[11px] font-bold flex items-center gap-1 active:scale-[0.97] transition-all cursor-pointer"
                  >
                    <Download className="w-3 h-3 stroke-[2.2]" />
                    <span>Export to Calendar</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onTriggerTestAlarmOverlay(armedAlarms[0])}
                  className="px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[11px] font-bold flex items-center gap-1 active:scale-[0.97] transition-all cursor-pointer"
                >
                  <BellRing className="w-3 h-3 stroke-[2]" />
                  <span>Preview</span>
                </button>
              </div>
            )}
          </div>

          <div className="divide-y divide-[#1E2028]">
            {armedAlarms.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#8E95A5]">
                No reminders set. Tap any match or Grand Prix card in the{' '}
                {getPlatformAlarmLabels().emptyHint}
              </div>
            ) : (
              armedAlarms.map((alarm) => {
                const countdown = calculateAlarmCountdown(alarm, Date.now());
                return (
                  <div
                    key={alarm.id}
                    className="p-3.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold ${
                            alarm.sport === 'FOOTBALL'
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'bg-[#E10600]/20 text-[#E10600]'
                          }`}
                        >
                          {alarm.sport}
                        </span>
                        <span className="text-xs font-bold text-[#F8FAFC] truncate">
                          {alarm.title}
                        </span>
                      </div>
                      <div className="text-xs text-[#8E95A5] truncate">
                        {alarm.customLabel} •{' '}
                        {alarm.leadTimeMinutes === 0
                          ? 'At Start'
                          : `${alarm.leadTimeMinutes}m Before`}
                      </div>
                      <div className="tabular-nums text-[11px] text-amber-400 font-semibold">
                        {alarm.istTimeLabel} • Starts in{' '}
                        {countdown.formattedCountdown}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveAlarm(alarm.id)}
                      aria-label={`Delete alarm ${alarm.title}`}
                      className="h-9 w-9 rounded-lg border border-[#1E2028] flex items-center justify-center text-[#8E95A5] hover:text-[#E10600] shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5 stroke-[1.5]" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* Compact Settings Controls: Clash Detector Visibility + Quick Club Shortcuts */}
      <section
        className="rounded-xl border border-[#1E2028] bg-[#121316] p-4 space-y-4"
        aria-label="Schedule Display Settings"
      >
        <div className="flex items-center gap-2">
          <Settings className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
            Schedule Preferences
          </h2>
        </div>

        {/* Show Clash Detector Toggle */}
        {onToggleShowClashDetector && (
          <div className="flex items-center justify-between gap-3 py-2 px-3 rounded-xl bg-[#181A20] border border-[#1E2028]">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F8FAFC]">
                Show Clash Detector
              </div>
              <div className="text-[11px] text-[#8E95A5]">
                Display overlapping fixture alerts on Schedule
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={showClashDetector}
              data-testid="settings-toggle-clash-detector"
              onClick={onToggleShowClashDetector}
              className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                showClashDetector ? 'bg-emerald-500' : 'bg-[#2E3442]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  showClashDetector ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        )}

        {/* Quick Club Shortcuts (Dynamically populated from followed/available clubs) */}
        {onToggleQuickClubCode && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#F8FAFC]">
                Quick Club Shortcuts
              </span>
              <span className="text-[10px] text-[#8E95A5] tabular-nums">
                {quickClubCodes.length} pinned on Schedule bar
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-[160px] overflow-y-auto pr-0.5">
              {allTeams
                .filter((t) => t.sport === 'FOOTBALL')
                .map((club) => {
                  const pinned = quickClubCodes.includes(club.code);
                  return (
                    <button
                      key={club.code}
                      type="button"
                      onClick={() => onToggleQuickClubCode(club.code)}
                      aria-pressed={pinned}
                      className={`px-2.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                        pinned
                          ? 'bg-emerald-500/20 border-emerald-500/50 text-[#F8FAFC]'
                          : 'bg-[#181A20] border-[#1E2028] text-[#8E95A5] hover:text-[#F8FAFC]'
                      }`}
                    >
                      <OfficialLogo
                        src={club.logoUrl}
                        alt={club.shortName}
                        size="xs"
                        fallbackCode={club.code}
                      />
                      <span>{club.shortName}</span>
                      {pinned && <Check className="w-3 h-3 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </section>

      {/* EXPANDED PANEL 4: CLASH DETECTOR MANAGEMENT */}
      {expandedSections.CLASH_DETECTOR &&
        clashSettings &&
        onUpdateClashSettings && (
          <section
            data-testid="teams-clash-detector-management"
            className="rounded-xl border border-[#1E2028] bg-[#121316] p-4 space-y-3"
            aria-label="Clash Detector Management"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
                  Clash Detector Preferences
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateClashSettings((prev) => ({
                    ...prev,
                    enabled: !prev.enabled,
                  }))
                }
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                  clashSettings.enabled
                    ? 'bg-emerald-400 text-black'
                    : 'bg-[#181A20] text-[#8E95A5] border border-[#1E2028]'
                }`}
              >
                {clashSettings.enabled ? 'ENABLED' : 'PAUSED'}
              </button>
            </div>

            <p className="text-xs text-[#8E95A5]">
              Detect simultaneous overlaps between your favorite Football
              matches and Formula 1 sessions.
            </p>

            {/* Collision Type Mode Selector */}
            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#8E95A5] flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                <span>Collision Type</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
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
                  const currentType =
                    clashSettings.clashTypeMode || 'ALL_CLASHES';
                  const active = currentType === ct.id;
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() =>
                        onUpdateClashSettings((prev) => ({
                          ...prev,
                          enabled: true,
                          clashTypeMode: ct.id,
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-amber-400 text-black font-bold'
                          : 'bg-[#181A20] text-[#8E95A5] border border-[#1E2028]'
                      }`}
                    >
                      {ct.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Club Filter Scope */}
            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#8E95A5] flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                <span>Monitored Clubs</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    {
                      id: 'FOLLOWED_ONLY' as ClashFilterMode,
                      label: 'My Favorites',
                    },
                    {
                      id: 'MCI_SAN_ONLY' as ClashFilterMode,
                      label: 'MCI, Santos & KBFC',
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
                ).map((m) => {
                  const active = clashSettings.filterMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onUpdateClashSettings((prev) => ({
                          ...prev,
                          enabled: true,
                          filterMode: m.id,
                        }))
                      }
                      className={`py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-emerald-400 text-black font-bold'
                          : 'bg-[#181A20] text-[#8E95A5] border border-[#1E2028]'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {clashSettings.filterMode === 'CUSTOM_TEAMS' && (
              <div className="p-2.5 rounded-xl bg-[#181A20] border border-[#1E2028] space-y-2">
                <div className="text-[11px] font-semibold text-[#F8FAFC]">
                  Select Custom Clubs for Clash Detection:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {footballClubs.map((club) => {
                    const currentCustom = clashSettings.customTeamCodes || [];
                    const selected = currentCustom.includes(club.code);
                    return (
                      <button
                        key={club.code}
                        type="button"
                        onClick={() =>
                          onUpdateClashSettings((prev) => {
                            const prevCodes = prev.customTeamCodes || [];
                            const exists = prevCodes.includes(club.code);
                            const nextCodes = exists
                              ? prevCodes.filter((c) => c !== club.code)
                              : [...prevCodes, club.code];
                            return {
                              ...prev,
                              customTeamCodes:
                                nextCodes.length > 0 ? nextCodes : [club.code],
                            };
                          })
                        }
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border ${
                          selected
                            ? 'bg-amber-400/20 border-amber-400 text-[#F8FAFC] font-bold'
                            : 'bg-[#121316] border-[#1E2028] text-[#8E95A5]'
                        }`}
                      >
                        <span>{club.code}</span>
                        {selected && (
                          <Check className="w-3 h-3 text-amber-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onUpdateClashSettings((prev) => ({
                    ...prev,
                    keySessionsOnly: !prev.keySessionsOnly,
                  }))
                }
                className={`p-2.5 rounded-xl border text-left text-xs transition-colors ${
                  clashSettings.keySessionsOnly
                    ? 'bg-amber-400/15 border-amber-400 text-[#F8FAFC] font-semibold'
                    : 'bg-[#181A20] border-[#1E2028] text-[#8E95A5]'
                }`}
              >
                <div className="text-[10px] text-[#8E95A5] uppercase">
                  F1 Sessions
                </div>
                <div className="font-bold mt-0.5 text-[#F8FAFC]">
                  {clashSettings.keySessionsOnly
                    ? 'Quali / Sprint / Race'
                    : 'All Sessions'}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateClashSettings((prev) => ({
                    ...prev,
                    bufferMinutes:
                      prev.bufferMinutes === 0
                        ? 15
                        : prev.bufferMinutes === 15
                        ? 30
                        : 0,
                  }))
                }
                className="p-2.5 rounded-xl border border-[#1E2028] bg-[#181A20] text-left text-xs text-[#F8FAFC]"
              >
                <div className="text-[10px] text-[#8E95A5] uppercase">
                  Overlap Buffer
                </div>
                <div className="font-bold mt-0.5 text-amber-400 tabular-nums">
                  {clashSettings.bufferMinutes === 0
                    ? 'Exact Window (0m)'
                    : `+${clashSettings.bufferMinutes} Mins Buffer`}
                </div>
              </button>
            </div>

            {clashSettings.dismissedClashIds.length > 0 && (
              <div className="flex items-center justify-between pt-2 border-t border-[#1E2028] text-xs">
                <span className="text-[#8E95A5]">
                  {clashSettings.dismissedClashIds.length} dismissed clash(es)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClashSettings((prev) => ({
                      ...prev,
                      dismissedClashIds: [],
                    }))
                  }
                  className="px-2.5 py-1 rounded-md bg-[#181A20] text-amber-400 border border-amber-400/30 text-[11px] font-semibold flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restore Dismissed</span>
                </button>
              </div>
            )}
          </section>
        )}

      {/* EXPANDED PANEL 5: SCHEDULE & STANDINGS SYNC */}
      {expandedSections.DATA_SYNC && (
        <section
          className="rounded-xl border border-[#1E2028] bg-[#121316] p-4 space-y-3"
          aria-label="Schedule and Standings Sync"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
                Schedule &amp; Standings Sync
              </h2>
            </div>
            <span className="text-[11px] text-[#8E95A5] tabular-nums">
              Updated {lastSyncedAtIST}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-[#181A20] border border-[#1E2028] space-y-1.5 text-xs tabular-nums text-[#8E95A5]">
            <div className="text-[#F8FAFC] font-semibold">
              {matches.length} Football Fixtures &amp; {f1Weekends.length}{' '}
              Formula 1 Weekends
            </div>
            <div className="text-[11px]">
              Status: {isOnline ? 'Online · Live sync active' : 'Offline · Cached data'} · All times in IST (UTC+5:30).
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleForceRefresh}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#F8FAFC] text-[#0A0A0C] text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 stroke-[2] ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Force Sync</span>
            </button>

            {onOpenAppSettingsModal && (
              <button
                type="button"
                onClick={onOpenAppSettingsModal}
                data-testid="settings-open-updates-btn"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-[#1E2028] bg-[#181A20] text-[#F8FAFC] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                <span>Updates &amp; Share</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* EXPANDED PANEL 6: PERSONALIZED CALENDAR EXPORT (SAVED REMINDERS & FOLLOWED SCHEDULE) */}
      {expandedSections.CALENDAR_SYNC && (
        <section
          className="rounded-2xl border border-[#1E2028] bg-[#121316] p-4 space-y-3"
          aria-label="Calendar Synchronization"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
                Calendar Sync
              </h2>
            </div>
            <span className="text-[10px] font-semibold text-[#8E95A5] tabular-nums">
              {armedAlarms.length} Saved
            </span>
          </div>

          {/* Segmented Selector: My Saved Reminders | Followed Teams Schedule */}
          <div
            role="tablist"
            aria-label="Calendar Export Source"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0A0A0C] border border-[#1E2028]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={calendarExportMode === 'SAVED_REMINDERS'}
              data-testid="calendar-mode-saved-reminders"
              onClick={() => setCalendarExportMode('SAVED_REMINDERS')}
              className={`min-h-[32px] px-2 rounded-lg text-[11px] font-bold transition-colors truncate cursor-pointer ${
                calendarExportMode === 'SAVED_REMINDERS'
                  ? 'bg-[#181A20] text-[#F8FAFC] shadow-sm'
                  : 'text-[#8E95A5] hover:text-[#F8FAFC]'
              }`}
            >
              My Saved Reminders ({armedAlarms.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={calendarExportMode === 'FOLLOWED_SCHEDULE'}
              data-testid="calendar-mode-followed-schedule"
              onClick={() => setCalendarExportMode('FOLLOWED_SCHEDULE')}
              className={`min-h-[32px] px-2 rounded-lg text-[11px] font-bold transition-colors truncate cursor-pointer ${
                calendarExportMode === 'FOLLOWED_SCHEDULE'
                  ? 'bg-[#181A20] text-[#F8FAFC] shadow-sm'
                  : 'text-[#8E95A5] hover:text-[#F8FAFC]'
              }`}
            >
              Followed Teams Schedule
            </button>
          </div>

          {calendarExportMode === 'SAVED_REMINDERS' ? (
            armedAlarms.length === 0 ? (
              <div className="space-y-3">
                <div className="p-4 rounded-xl bg-[#181A20] border border-[#1E2028] text-center text-xs text-[#8E95A5] leading-relaxed">
                  No saved reminders yet — tap the bell on any match or F1 session to save one.
                </div>
                <button
                  type="button"
                  disabled
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#181A20] border border-[#1E2028] text-[#8E95A5] text-xs font-semibold flex items-center justify-center gap-1.5 opacity-60 cursor-not-allowed"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .ICS Bundle</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[11px] text-[#8E95A5] leading-relaxed">
                  Exports {armedAlarms.length} saved reminder{armedAlarms.length === 1 ? '' : 's'} with exact UTC timestamps, stable UIDs, and each event&apos;s custom alert lead time.
                </p>

                <button
                  type="button"
                  data-testid="download-saved-reminders-ics-btn"
                  onClick={() => onExportArmedSessionsICS?.()}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-emerald-500 text-[#06140F] text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 stroke-[2.2]" />
                  <span>Download .ICS Bundle ({armedAlarms.length})</span>
                </button>

                <div className="divide-y divide-[#1E2028] rounded-xl border border-[#1E2028] bg-[#181A20]/60 overflow-hidden">
                  {armedAlarms.map((alarm) => {
                    const eventGcalUrl = generateGoogleCalendarUrl({
                      title: alarm.title,
                      description: `${alarm.subtitle || alarm.customLabel} • Alert: ${alarm.leadTimeMinutes === 0 ? 'At start' : `${alarm.leadTimeMinutes}m before`}`,
                      location: alarm.subtitle || 'APEX PITCH Schedule',
                      startTimeISO: alarm.eventStartTimeISO,
                      durationMinutes: alarm.sport === 'F1' ? 120 : 115,
                    });
                    return (
                      <div
                        key={`gcal-${alarm.id}`}
                        className="px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[#F8FAFC] truncate">
                            {alarm.title}
                          </div>
                          <div className="text-[10px] text-[#8E95A5] tabular-nums truncate">
                            {alarm.istTimeLabel} · {alarm.leadTimeMinutes === 0 ? 'At start' : `${alarm.leadTimeMinutes}m alert`}
                          </div>
                        </div>
                        <a
                          href={eventGcalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg border border-[#1E2028] bg-[#121316] text-[10px] font-bold text-[#F8FAFC] hover:border-emerald-400/50 flex items-center gap-1 shrink-0 whitespace-nowrap active:scale-[0.96] transition-all"
                        >
                          <ExternalLink className="w-3 h-3 text-emerald-400" />
                          <span>Add to GCal</span>
                        </a>
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[#8E95A5] leading-relaxed">
                Export upcoming fixtures for your {followedTeamCodes.length}{' '}
                followed Football clubs and Formula 1 sessions to your device
                calendar.
              </p>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onExportAllFollowedICS}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-400 text-black text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 stroke-[2]" />
                  <span>Download .ICS</span>
                </button>

                {gcalUrl ? (
                  <a
                    href={gcalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-[#1E2028] bg-[#181A20] text-[#F8FAFC] text-xs font-semibold flex items-center justify-center gap-1.5 hover:border-white/25 transition-colors whitespace-nowrap active:scale-[0.98]"
                  >
                    <ExternalLink className="w-3.5 h-3.5 stroke-[1.5]" />
                    <span>Google Calendar</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-[#1E2028] bg-[#181A20] text-[#8E95A5] text-xs font-semibold flex items-center justify-center gap-1.5 opacity-60 cursor-not-allowed whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 stroke-[1.5]" />
                    <span>Sync Fixtures First</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};


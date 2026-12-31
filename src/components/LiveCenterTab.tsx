import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Clock,
  Eye,
  Radio,
} from 'lucide-react';
import {
  F1DriverCareerStats,
  F1Weekend,
  FootballMatch,
  FootballPlayerStats,
  LiveF1State,
  LiveFootballState,
} from '../types/sports';
import { OfficialLogo } from './OfficialLogo';
import { WhiteTrackMap } from './CircuitSvg';
import {
  evaluateStrictEventStatus,
  formatSimpleCardTime,
} from '../services/apiClient';
import {
  calculateAlarmCountdown,
  evaluateF1SessionRuntimeStatus,
  evaluateF1WeekendLiveStatus,
} from '../utils/scheduleLogic';

type LiveSportViewMode = 'ALL' | 'FOOTBALL' | 'F1';

interface LiveCenterTabProps {
  liveFootball: LiveFootballState;
  liveF1: LiveF1State;
  spoilerFree: boolean;
  isOnline: boolean;
  playerStatsCache: Record<string, FootballPlayerStats>;
  driverCareerCache: Record<string, F1DriverCareerStats>;
  onCachePlayerStats: (player: FootballPlayerStats) => void;
  onCacheDriverStats: (driver: F1DriverCareerStats) => void;
  upcomingMatches?: FootballMatch[];
  upcomingF1Weekends?: F1Weekend[];
  followedTeamCodes?: string[];
  onOpenArchive?: () => void;
}

/**
 * Strictly Live Center:
 * - Shows ONLY actively LIVE Football matches & LIVE F1 sessions in real time.
 * - When idle (STANDBY), displays a clean status card + Next Upcoming Broadcast countdown.
 * - Completed / past results live strictly inside the Archive tab.
 */
export const LiveCenterTab: React.FC<LiveCenterTabProps> = ({
  spoilerFree,
  upcomingMatches = [],
  upcomingF1Weekends = [],
  followedTeamCodes = [],
  onOpenArchive,
}) => {
  const [sportViewMode, setSportViewMode] = useState<LiveSportViewMode>('ALL');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [expandedWeekendId, setExpandedWeekendId] = useState<string | null>(null);

  const nowMs = Date.now();

  const liveMatches = useMemo(() => {
    return upcomingMatches.filter(
      (m) =>
        evaluateStrictEventStatus(
          m.startTimeISO,
          m.durationMinutes,
          m.liveStatus === 'LIVE',
          m.liveStatus === 'FINAL',
          nowMs
        ) === 'LIVE'
    );
  }, [upcomingMatches, nowMs]);

  const liveWeekends = useMemo(() => {
    return upcomingF1Weekends.filter(
      (w) => evaluateF1WeekendLiveStatus(w, nowMs) === 'LIVE'
    );
  }, [upcomingF1Weekends, nowMs]);

  const showFootball = sportViewMode === 'ALL' || sportViewMode === 'FOOTBALL';
  const showF1 = sportViewMode === 'ALL' || sportViewMode === 'F1';

  const visibleLiveMatches = showFootball ? liveMatches : [];
  const visibleLiveWeekends = showF1 ? liveWeekends : [];
  const hasVisibleLive =
    visibleLiveMatches.length > 0 || visibleLiveWeekends.length > 0;

  // Next Upcoming Broadcast (prioritizing followed clubs when in Football / All view)
  const nextUpcomingPreview = useMemo(() => {
    const followedSet = new Set(followedTeamCodes.map((c) => c.toUpperCase()));
    const futureMatches = [...upcomingMatches]
      .filter(
        (m) =>
          Date.parse(m.startTimeISO) > nowMs &&
          m.liveStatus !== 'FINAL' &&
          m.timeWindow !== 'PAST_RESULTS'
      )
      .sort((a, b) => Date.parse(a.startTimeISO) - Date.parse(b.startTimeISO));
    const nextMatch =
      futureMatches.find(
        (m) =>
          followedSet.has(m.homeTeam.code.toUpperCase()) ||
          followedSet.has(m.awayTeam.code.toUpperCase())
      ) || futureMatches[0];

    const nextF1Session = upcomingF1Weekends
      .flatMap((w) => w.sessions.map((s) => ({ weekend: w, session: s })))
      .filter((item) => Date.parse(item.session.startTimeISO) > nowMs)
      .sort(
        (a, b) =>
          Date.parse(a.session.startTimeISO) - Date.parse(b.session.startTimeISO)
      )[0];

    if (sportViewMode === 'F1' && nextF1Session) {
      return { type: 'F1' as const, f1: nextF1Session };
    }
    if (sportViewMode === 'FOOTBALL' && nextMatch) {
      return { type: 'FOOTBALL' as const, match: nextMatch };
    }
    if (nextMatch && nextF1Session) {
      return Date.parse(nextMatch.startTimeISO) <=
        Date.parse(nextF1Session.session.startTimeISO)
        ? { type: 'FOOTBALL' as const, match: nextMatch }
        : { type: 'F1' as const, f1: nextF1Session };
    }
    if (nextMatch) return { type: 'FOOTBALL' as const, match: nextMatch };
    if (nextF1Session) return { type: 'F1' as const, f1: nextF1Session };
    return null;
  }, [upcomingMatches, upcomingF1Weekends, sportViewMode, followedTeamCodes, nowMs]);

  return (
    <div className="pb-24 space-y-4">
      {/* Minimal Sport Switcher */}
      <div className="bg-[#121316] border-b border-[#1E2028] px-4 py-2.5">
        <div
          role="tablist"
          aria-label="Filter Live Center by Sport"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0A0A0C] border border-[#1E2028]"
        >
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'FOOTBALL', label: 'Football' },
              { id: 'F1', label: 'Formula 1' },
            ] as { id: LiveSportViewMode; label: string }[]
          ).map((tab) => {
            const active = sportViewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSportViewMode(tab.id)}
                className={`min-h-[32px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? tab.id === 'F1'
                      ? 'bg-[#E10600] text-[#F8FAFC]'
                      : 'bg-[#181A20] text-[#F8FAFC] shadow-sm'
                    : 'text-[#8E95A5] hover:text-[#F8FAFC]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* LIVE FOOTBALL MATCHES */}
      {visibleLiveMatches.length > 0 && (
        <section className="px-4 space-y-2.5" aria-label="Live Football Matches">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#E10600] animate-pulse" />
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#F8FAFC]">
              Live Football ({visibleLiveMatches.length})
            </h2>
          </div>

          <div className="space-y-2.5">
            {visibleLiveMatches.map((match) => {
              const masked = spoilerFree && !revealedIds[match.id];
              return (
                <div
                  key={match.id}
                  data-testid={`live-match-card-${match.id}`}
                  className="rounded-2xl border border-[#E10600]/60 bg-[#121316] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <OfficialLogo
                        src={match.competitionLogo}
                        alt={match.competition}
                        size="xs"
                      />
                      <span className="font-semibold text-[#8E95A5] truncate">
                        {match.competition}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#E10600] text-[#F8FAFC] text-[10px] font-extrabold uppercase tracking-wider animate-pulse shrink-0 tabular-nums">
                      LIVE · {match.liveMinute || 'IN PLAY'}
                    </span>
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <OfficialLogo
                        src={match.homeTeam.logo}
                        alt={match.homeTeam.name}
                        size="sm"
                        fallbackCode={match.homeTeam.code}
                      />
                      <span className="text-xs font-bold text-[#F8FAFC] leading-tight line-clamp-2">
                        {match.homeTeam.name}
                      </span>
                    </div>

                    {masked ? (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [match.id]: true }))
                        }
                        className="px-3 py-1.5 rounded-lg border border-amber-400/50 bg-amber-500/10 text-amber-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Reveal</span>
                      </button>
                    ) : (
                      <div className="px-3 py-1.5 rounded-lg bg-[#E10600]/15 border border-[#E10600]/45 text-lg font-extrabold text-[#F8FAFC] tabular-nums whitespace-nowrap">
                        {match.homeScore ?? 0} – {match.awayScore ?? 0}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 min-w-0 text-right">
                      <span className="text-xs font-bold text-[#F8FAFC] leading-tight line-clamp-2">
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

                  {!masked && match.scorersSummary && (
                    <div className="pt-2 border-t border-[#1E2028] text-[11px] text-[#8E95A5] text-center leading-relaxed">
                      {match.scorersSummary}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* LIVE F1 RACE WEEKENDS */}
      {visibleLiveWeekends.length > 0 && (
        <section className="px-4 space-y-2.5" aria-label="Live Formula 1 Weekend">
          {visibleLiveWeekends.map((wknd) => {
            const liveSess = wknd.sessions.find(
              (s) => evaluateF1SessionRuntimeStatus(s, nowMs) === 'LIVE'
            );
            const nextSess = wknd.sessions.find(
              (s) => evaluateF1SessionRuntimeStatus(s, nowMs) === 'UPCOMING'
            );
            const activeSess = liveSess || nextSess;
            const isExpanded = expandedWeekendId === wknd.id;

            return (
              <div
                key={wknd.id}
                data-testid="live-f1-weekend-banner"
                className="rounded-2xl p-4 border border-[#E10600]/70 bg-gradient-to-br from-[#181A20] via-[#121316] to-[#2D0B0E] space-y-3"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedWeekendId((prev) => (prev === wknd.id ? null : wknd.id))
                  }
                  className="w-full flex items-end justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-full bg-[#E10600] text-[#F8FAFC] text-[9px] font-extrabold uppercase tracking-wider animate-pulse">
                        LIVE
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#8E95A5]">
                        ROUND {wknd.round}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className="w-5 h-5 rounded-full overflow-hidden shrink-0 inline-flex items-center justify-center"
                        style={{ border: '1px solid var(--border-strong)' }}
                      >
                        <OfficialLogo
                          src={wknd.countryFlagUrl}
                          alt={wknd.hostName || wknd.countryName || wknd.city}
                          shape="Flag"
                          size="sm"
                          className="w-5 h-5 rounded-full border-0"
                        />
                      </span>
                      <h2 className="font-display text-lg font-extrabold text-[#F8FAFC] truncate">
                        {wknd.hostName || wknd.grandPrixName}
                      </h2>
                    </div>
                    {activeSess && (
                      <p className="text-xs font-semibold text-[#F8FAFC] tabular-nums">
                        {liveSess ? `Live: ${liveSess.name}` : `Next: ${activeSess.name}`} ·{' '}
                        {formatSimpleCardTime(activeSess.startTimeISO)}
                      </p>
                    )}
                  </div>

                  <WhiteTrackMap
                    circuitId={wknd.circuitSvgId}
                    hostName={wknd.hostName}
                    alt={wknd.circuitName}
                    isHero
                    className="w-24 h-14 shrink-0"
                  />
                </button>

                {isExpanded && (
                  <div className="pt-2.5 border-t border-white/10 space-y-1.5">
                    {wknd.sessions.map((sess) => {
                      const st = evaluateF1SessionRuntimeStatus(sess, nowMs);
                      return (
                        <div
                          key={sess.id}
                          className="px-3 py-2 rounded-xl bg-black/25 border border-white/10 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-semibold text-[#F8FAFC]">{sess.name}</span>
                          {st === 'LIVE' ? (
                            <span className="px-2 py-0.5 rounded-full bg-[#E10600] text-[#F8FAFC] text-[9px] font-extrabold uppercase animate-pulse">
                              LIVE
                            </span>
                          ) : st === 'COMPLETED' ? (
                            <span className="text-[10px] font-bold text-emerald-400">
                              Finished
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#8E95A5] tabular-nums">
                              {sess.istDateLabel} · {formatSimpleCardTime(sess.startTimeISO)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* STANDBY + NEXT UPCOMING BROADCAST (Shown when nothing is live) */}
      {!hasVisibleLive && (
        <section className="px-4 space-y-3" aria-label="Live Broadcast Status">
          <div
            data-testid="empty-live-state-card"
            className="bg-[#121316] rounded-2xl px-4 py-3.5 border border-[#1E2028] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#181A20] border border-[#1E2028] flex items-center justify-center text-[#8E95A5] shrink-0">
                <Radio className="w-4 h-4 stroke-[2]" />
              </div>
              <h2 className="font-display text-sm font-bold text-[#F8FAFC]">
                No Live Events Right Now
              </h2>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-[#181A20] border border-[#1E2028] text-[10px] font-bold uppercase tracking-wider text-[#8E95A5] shrink-0">
              Standby
            </span>
          </div>

          {nextUpcomingPreview && (
            <div
              data-testid="next-upcoming-preview-card"
              className="bg-[#121316] rounded-2xl p-4 border border-[#1E2028] space-y-3"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                <span className="font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>Next Up</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#181A20] border border-[#1E2028] text-[#F8FAFC] font-semibold tabular-nums flex items-center gap-1 shrink-0">
                  <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>
                    Starts in{' '}
                    {
                      calculateAlarmCountdown(
                        {
                          eventStartTimeISO:
                            nextUpcomingPreview.type === 'FOOTBALL'
                              ? nextUpcomingPreview.match.startTimeISO
                              : nextUpcomingPreview.f1.session.startTimeISO,
                          leadTimeMinutes: 0,
                        },
                        nowMs
                      ).formattedCountdown
                    }
                  </span>
                </span>
              </div>

              {nextUpcomingPreview.type === 'FOOTBALL' ? (
                <div className="space-y-2.5">
                  <div className="text-[11px] text-[#8E95A5] flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      {nextUpcomingPreview.match.competition}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {nextUpcomingPreview.match.istDateLabel}
                    </span>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <OfficialLogo
                        src={nextUpcomingPreview.match.homeTeam.logo}
                        alt={nextUpcomingPreview.match.homeTeam.name}
                        size="sm"
                        fallbackCode={nextUpcomingPreview.match.homeTeam.code}
                      />
                      <span className="text-xs font-bold text-[#F8FAFC] leading-tight line-clamp-2 break-words">
                        {nextUpcomingPreview.match.homeTeam.name}
                      </span>
                    </div>

                    <div className="text-[11px] font-bold text-[#F8FAFC] bg-[#181A20] border border-[#1E2028] px-2.5 py-1 rounded-lg whitespace-nowrap tabular-nums shrink-0">
                      {formatSimpleCardTime(nextUpcomingPreview.match.startTimeISO)}
                    </div>

                    <div className="flex items-center justify-end gap-2 min-w-0 text-right">
                      <span className="text-xs font-bold text-[#F8FAFC] leading-tight line-clamp-2 break-words">
                        {nextUpcomingPreview.match.awayTeam.name}
                      </span>
                      <OfficialLogo
                        src={nextUpcomingPreview.match.awayTeam.logo}
                        alt={nextUpcomingPreview.match.awayTeam.name}
                        size="sm"
                        fallbackCode={nextUpcomingPreview.match.awayTeam.code}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-5 h-5 rounded-full overflow-hidden shrink-0 inline-flex items-center justify-center"
                        style={{ border: '1px solid var(--border-strong)' }}
                      >
                        <OfficialLogo
                          src={nextUpcomingPreview.f1.weekend.countryFlagUrl}
                          alt={nextUpcomingPreview.f1.weekend.hostName || nextUpcomingPreview.f1.weekend.city}
                          shape="Flag"
                          size="sm"
                          className="w-5 h-5 rounded-full border-0"
                        />
                      </span>
                      <span className="text-sm font-bold text-[#F8FAFC] leading-tight">
                        {nextUpcomingPreview.f1.weekend.hostName ||
                          nextUpcomingPreview.f1.weekend.grandPrixName}
                      </span>
                    </div>
                    <div className="text-xs text-[#E10600] font-semibold tabular-nums">
                      {nextUpcomingPreview.f1.session.name} ·{' '}
                      {nextUpcomingPreview.f1.session.istDateLabel} ·{' '}
                      {formatSimpleCardTime(nextUpcomingPreview.f1.session.startTimeISO)}
                    </div>
                  </div>
                  <WhiteTrackMap
                    circuitId={nextUpcomingPreview.f1.weekend.circuitSvgId}
                    hostName={nextUpcomingPreview.f1.weekend.hostName}
                    className="w-20 h-12 shrink-0"
                  />
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Subtle Single Link to Past Results in Archive */}
      {onOpenArchive && (
        <div className="px-4 pt-1 flex justify-center">
          <button
            type="button"
            onClick={onOpenArchive}
            data-testid="live-open-archive-link"
            className="px-3.5 py-2 rounded-full text-xs font-semibold text-[#8E95A5] hover:text-[#F8FAFC] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>View past results in Archive</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

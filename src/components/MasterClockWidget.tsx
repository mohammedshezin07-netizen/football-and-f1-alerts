import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Clock,
  Globe,
  Settings2,
  Timer,
  X,
} from 'lucide-react';
import { AlarmLeadTime, F1Weekend, FootballMatch } from '../types/sports';
import { toStrictUTCDate } from '../services/apiClient';
import { detectPlatform } from '../utils/platform';

export type MasterClockMode = 'DIGITAL' | 'COUNTDOWN' | 'DUAL_TZ';
export type MasterClockStyle = 'MINIMAL_GLASS' | 'RACING_TELEMETRY' | 'COMPACT_PILL';
export type MasterClockAccent = 'THEME' | 'EMERALD' | 'F1_RED' | 'CYAN' | 'GOLD' | 'WHITE';

export interface MasterClockPrefs {
  visible: boolean;
  collapsed: boolean;
  mode: MasterClockMode;
  style: MasterClockStyle;
  hour24: boolean;
  showSeconds: boolean;
  accent: MasterClockAccent;
  defaultLeadMinutes: AlarmLeadTime;
}

export const MASTER_CLOCK_STORAGE_KEY = 'apex_pitch_verified_v5_master_clock_v1';

export const DEFAULT_MASTER_CLOCK_PREFS: MasterClockPrefs = {
  visible: true,
  collapsed: false,
  mode: 'DIGITAL',
  style: 'MINIMAL_GLASS',
  hour24: false,
  showSeconds: false,
  accent: 'THEME',
  defaultLeadMinutes: 15,
};

export function loadMasterClockPrefs(): MasterClockPrefs {
  if (typeof window === 'undefined') return DEFAULT_MASTER_CLOCK_PREFS;
  try {
    const raw = window.localStorage.getItem(MASTER_CLOCK_STORAGE_KEY);
    if (!raw) return DEFAULT_MASTER_CLOCK_PREFS;
    const parsed = JSON.parse(raw) as Partial<MasterClockPrefs>;
    return {
      ...DEFAULT_MASTER_CLOCK_PREFS,
      ...parsed,
    };
  } catch {
    return DEFAULT_MASTER_CLOCK_PREFS;
  }
}

export function saveMasterClockPrefs(prefs: MasterClockPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MASTER_CLOCK_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

const ACCENT_HEX_MAP: Record<MasterClockAccent, string> = {
  THEME: 'var(--accent-primary)',
  EMERALD: '#10B981',
  F1_RED: '#E10600',
  CYAN: '#06B6D4',
  GOLD: '#F59E0B',
  WHITE: '#F8FAFC',
};

const ACCENT_OPTIONS: Array<{ id: MasterClockAccent; label: string; swatch: string }> = [
  { id: 'THEME', label: 'Theme', swatch: 'var(--accent-primary)' },
  { id: 'EMERALD', label: 'Emerald', swatch: '#10B981' },
  { id: 'F1_RED', label: 'F1 Red', swatch: '#E10600' },
  { id: 'CYAN', label: 'Cyan', swatch: '#06B6D4' },
  { id: 'GOLD', label: 'Gold', swatch: '#F59E0B' },
  { id: 'WHITE', label: 'White', swatch: '#F8FAFC' },
];

const LEAD_OPTIONS: AlarmLeadTime[] = [5, 10, 15, 30, 60];

interface NextEventTarget {
  label: string;
  subLabel: string;
  startMs: number;
  sport: 'FOOTBALL' | 'F1';
  venueTz: string;
  venueTzLabel: string;
}

function inferVenueTimezone(text: string): { tz: string; label: string } {
  const s = (text || '').toLowerCase();
  if (/melbourne|australia|albert park/.test(s)) return { tz: 'Australia/Melbourne', label: 'MEL' };
  if (/suzuka|japan/.test(s)) return { tz: 'Asia/Tokyo', label: 'JPN' };
  if (/shanghai|china/.test(s)) return { tz: 'Asia/Shanghai', label: 'CHN' };
  if (/singapore|marina bay/.test(s)) return { tz: 'Asia/Singapore', label: 'SGP' };
  if (/bahrain|sakhir|qatar|lusail|jeddah|saudi/.test(s)) return { tz: 'Asia/Riyadh', label: 'AST' };
  if (/abu dhabi|yas marina|uae|baku|azerbaijan/.test(s)) return { tz: 'Asia/Dubai', label: 'GST' };
  if (/miami|montreal|canada/.test(s)) return { tz: 'America/New_York', label: 'ET' };
  if (/austin|mexico/.test(s)) return { tz: 'America/Chicago', label: 'CT' };
  if (/las vegas/.test(s)) return { tz: 'America/Los_Angeles', label: 'PT' };
  if (/brazil|sao paulo|santos|interlagos|brasile/.test(s)) return { tz: 'America/Sao_Paulo', label: 'BRT' };
  if (/kerala|india|kochi|mumbai|bengaluru|goa|isl/.test(s)) return { tz: 'Asia/Kolkata', label: 'IST' };
  if (/spain|madrid|barcelona|italy|monza|monaco|belgium|spa|hungary|austria|netherlands|germany|france|serie a|la liga|bundesliga|ligue 1|champions|europa/.test(s)) {
    return { tz: 'Europe/Paris', label: 'CET' };
  }
  return { tz: 'Europe/London', label: 'UK' };
}

function formatClockTime(
  date: Date,
  timeZone: string,
  hour24: boolean,
  showSeconds: boolean
): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      hour: hour24 ? '2-digit' : 'numeric',
      minute: '2-digit',
      second: showSeconds ? '2-digit' : undefined,
      hour12: !hour24,
    })
      .format(date)
      .toUpperCase();
  } catch {
    return '--:--';
  }
}

function formatClockDate(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    })
      .format(date)
      .toUpperCase();
  } catch {
    return '';
  }
}

function formatCountdownParts(diffMs: number, showSeconds: boolean): string {
  const safeMs = Math.max(0, diffMs);
  const totalSeconds = Math.floor(safeMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (days > 0) {
    return showSeconds ? `${days}d ${hh}h ${mm}m ${ss}s` : `${days}d ${hh}h ${mm}m`;
  }
  return showSeconds ? `${hh}h ${mm}m ${ss}s` : `${hh}h ${mm}m`;
}

interface MasterClockWidgetProps {
  prefs: MasterClockPrefs;
  onUpdatePrefs: (next: MasterClockPrefs) => void;
  matches: FootballMatch[];
  f1Weekends: F1Weekend[];
  followedTeamCodes: string[];
}

export const MasterClockWidget: React.FC<MasterClockWidgetProps> = ({
  prefs,
  onUpdatePrefs,
  matches,
  f1Weekends,
  followedTeamCodes,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [customizerOpen, setCustomizerOpen] = useState<boolean>(false);
  const { isIOS } = useMemo(() => detectPlatform(), []);

  useEffect(() => {
    if (!prefs.visible) return;
    const intervalMs = prefs.showSeconds ? 1000 : 15_000;
    const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [prefs.visible, prefs.showSeconds]);

  const nextEvent: NextEventTarget | null = useMemo(() => {
    const candidates: NextEventTarget[] = [];

    for (const m of matches) {
      if (m.liveStatus === 'FINAL' || m.isTimeTBD) continue;
      const startMs = toStrictUTCDate(m.startTimeISO).getTime();
      if (Number.isNaN(startMs) || startMs < nowMs - 15 * 60_000) continue;
      const isFollowed =
        followedTeamCodes.length === 0 ||
        followedTeamCodes.includes(m.homeTeam.code) ||
        followedTeamCodes.includes(m.awayTeam.code);
      if (!isFollowed) continue;
      const tzInfo = inferVenueTimezone(`${m.competition} ${m.venue} ${m.city || ''}`);
      candidates.push({
        label: `${m.homeTeam.code} vs ${m.awayTeam.code}`,
        subLabel: m.competition,
        startMs,
        sport: 'FOOTBALL',
        venueTz: tzInfo.tz,
        venueTzLabel: tzInfo.label,
      });
    }

    for (const w of f1Weekends) {
      if (w.status === 'COMPLETED') continue;
      for (const s of w.sessions || []) {
        if (s.status === 'COMPLETED') continue;
        const startMs = toStrictUTCDate(s.startTimeISO).getTime();
        if (Number.isNaN(startMs) || startMs < nowMs - 15 * 60_000) continue;
        const tzInfo = inferVenueTimezone(`${w.countryName || ''} ${w.hostName || ''} ${w.city} ${w.circuitName}`);
        candidates.push({
          label: `${w.grandPrixName.replace(' Grand Prix', ' GP')} • ${s.name}`,
          subLabel: `Round ${w.round}`,
          startMs,
          sport: 'F1',
          venueTz: tzInfo.tz,
          venueTzLabel: tzInfo.label,
        });
      }
    }

    candidates.sort((a, b) => a.startMs - b.startMs);
    return candidates[0] || null;
  }, [matches, f1Weekends, followedTeamCodes, nowMs]);

  if (!prefs.visible) return null;

  const nowDate = new Date(nowMs);
  const accentColor = ACCENT_HEX_MAP[prefs.accent] || ACCENT_HEX_MAP.THEME;
  const istTime = formatClockTime(nowDate, 'Asia/Kolkata', prefs.hour24, prefs.showSeconds);
  const istDate = formatClockDate(nowDate, 'Asia/Kolkata');
  const venueTz = nextEvent?.venueTz || 'Europe/London';
  const venueTzLabel = nextEvent?.venueTzLabel || 'UK';
  const venueTime = formatClockTime(nowDate, venueTz, prefs.hour24, prefs.showSeconds);
  const countdownText = nextEvent
    ? nextEvent.startMs <= nowMs
      ? 'LIVE NOW'
      : formatCountdownParts(nextEvent.startMs - nowMs, prefs.showSeconds)
    : 'No Upcoming Event';

  const containerStyle: React.CSSProperties =
    prefs.style === 'RACING_TELEMETRY'
      ? {
          backgroundColor: 'var(--bg-card)',
          borderColor: accentColor,
          borderLeftWidth: '3px',
        }
      : {
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
        };

  const patch = (partial: Partial<MasterClockPrefs>) =>
    onUpdatePrefs({ ...prefs, ...partial });

  return (
    <div
      className="px-3.5 pt-2 pb-1 shrink-0"
      data-testid="master-clock-widget"
    >
      <div
        className={`rounded-2xl border backdrop-blur-xl transition-all overflow-hidden ${
          prefs.style === 'COMPACT_PILL' ? 'px-3 py-1.5' : 'px-3.5 py-2.5'
        }`}
        style={containerStyle}
      >
        {/* Top Row: Live Display */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5 flex-1">
            <button
              type="button"
              onClick={() => patch({ visible: false })}
              data-testid="master-clock-dock-btn"
              title="Dock Clock to Header"
              aria-label="Dock Master Clock to Top Header"
              className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.94] transition-all"
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                color: accentColor,
              }}
            >
              {prefs.mode === 'COUNTDOWN' ? (
                <Timer className="w-3.5 h-3.5 stroke-[2]" />
              ) : prefs.mode === 'DUAL_TZ' ? (
                <Globe className="w-3.5 h-3.5 stroke-[2]" />
              ) : (
                <Clock className="w-3.5 h-3.5 stroke-[2]" />
              )}
            </button>

            {prefs.mode === 'DIGITAL' && (
              <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
                <span
                  className={`font-display font-extrabold tabular-nums tracking-tight whitespace-nowrap ${
                    prefs.style === 'COMPACT_PILL' ? 'text-sm' : 'text-lg leading-none'
                  }`}
                  style={{ color: accentColor }}
                >
                  {istTime}
                </span>
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap"
                  style={{ color: 'var(--text-muted)' }}
                >
                  IST • {istDate}
                </span>
              </div>
            )}

            {prefs.mode === 'COUNTDOWN' && (
              <div className="min-w-0 flex flex-col">
                <span
                  className={`font-display font-extrabold tabular-nums tracking-tight leading-none whitespace-nowrap ${
                    prefs.style === 'COMPACT_PILL' ? 'text-sm' : 'text-base'
                  }`}
                  style={{ color: accentColor }}
                >
                  {countdownText}
                </span>
                <span
                  className="text-[10px] font-medium truncate mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {nextEvent ? `${nextEvent.label}` : 'All caught up'}
                </span>
              </div>
            )}

            {prefs.mode === 'DUAL_TZ' && (
              <div className="min-w-0 flex items-center gap-3 flex-wrap">
                <div className="flex items-baseline gap-1">
                  <span
                    className="font-display text-sm font-extrabold tabular-nums whitespace-nowrap"
                    style={{ color: accentColor }}
                  >
                    {istTime}
                  </span>
                  <span className="text-[9px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                    IST
                  </span>
                </div>
                <span className="text-[10px]" style={{ color: 'var(--border-strong)' }}>|</span>
                <div className="flex items-baseline gap-1">
                  <span
                    className="font-display text-sm font-extrabold tabular-nums whitespace-nowrap"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {venueTime}
                  </span>
                  <span className="text-[9px] font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                    {venueTzLabel}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => patch({ collapsed: !prefs.collapsed })}
              aria-label={prefs.collapsed ? 'Expand clock controls' : 'Collapse clock controls'}
              className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer active:scale-[0.95] transition-all"
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              {prefs.collapsed ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setCustomizerOpen((prev) => !prev)}
              data-testid="master-clock-customize-btn"
              aria-label="Customize Master Clock Widget"
              aria-expanded={customizerOpen}
              className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer active:scale-[0.95] transition-all"
              style={{
                backgroundColor: customizerOpen ? accentColor : 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
                color: customizerOpen ? '#0A0A0C' : 'var(--text-primary)',
              }}
            >
              <Settings2 className="w-3.5 h-3.5 stroke-[2]" />
            </button>
          </div>
        </div>

        {/* Mode Quick Pills (Hidden when collapsed or Compact Pill without customizer) */}
        {!prefs.collapsed && prefs.style !== 'COMPACT_PILL' && (
          <div className="mt-2 pt-2 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'DIGITAL', label: 'Clock' },
                  { id: 'COUNTDOWN', label: 'Next Up' },
                  { id: 'DUAL_TZ', label: 'Dual TZ' },
                ] as const
              ).map((m) => {
                const active = prefs.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => patch({ mode: m.id })}
                    className="px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: active ? accentColor : 'var(--bg-card)',
                      color: active ? '#0A0A0C' : 'var(--text-muted)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            <span
              className="text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              <Bell className="w-2.5 h-2.5" style={{ color: accentColor }} />
              <span>{prefs.defaultLeadMinutes}m lead</span>
            </span>
          </div>
        )}
      </div>

      {/* iOS-Style Customization Bottom Sheet */}
      {customizerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customize Master Clock Widget"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="w-full max-w-[430px] max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border p-4 space-y-4 shadow-2xl pb-[calc(1rem+env(safe-area-inset-bottom))]"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-extrabold">
                  Master Clock Widget
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {isIOS ? 'iOS StandBy & Alert Preferences' : 'Style, Timezone & Alert Lead Time'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizerOpen(false)}
                aria-label="Close clock customization"
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Display Mode */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Display Mode
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'DIGITAL', label: 'Match Clock' },
                    { id: 'COUNTDOWN', label: 'Countdown' },
                    { id: 'DUAL_TZ', label: 'Dual Timezone' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => patch({ mode: m.id })}
                    className="py-2 px-2 rounded-xl text-[11px] font-bold border cursor-pointer"
                    style={{
                      backgroundColor: prefs.mode === m.id ? accentColor : 'var(--bg-elevated)',
                      color: prefs.mode === m.id ? '#0A0A0C' : 'var(--text-primary)',
                      borderColor: prefs.mode === m.id ? accentColor : 'var(--border-subtle)',
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Clock Style */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Clock Style
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'MINIMAL_GLASS', label: 'Minimal Glass' },
                    { id: 'RACING_TELEMETRY', label: 'Telemetry' },
                    { id: 'COMPACT_PILL', label: 'Compact Pill' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => patch({ style: st.id })}
                    className="py-2 px-2 rounded-xl text-[11px] font-bold border cursor-pointer"
                    style={{
                      backgroundColor: prefs.style === st.id ? accentColor : 'var(--bg-elevated)',
                      color: prefs.style === st.id ? '#0A0A0C' : 'var(--text-primary)',
                      borderColor: prefs.style === st.id ? accentColor : 'var(--border-subtle)',
                    }}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Time Format & Seconds */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => patch({ hour24: !prefs.hour24 })}
                className="py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-between cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <span>Format</span>
                <span style={{ color: accentColor }}>
                  {prefs.hour24 ? '24-Hour' : '12-Hour'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => patch({ showSeconds: !prefs.showSeconds })}
                className="py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-between cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <span>Seconds</span>
                <span style={{ color: prefs.showSeconds ? accentColor : 'var(--text-muted)' }}>
                  {prefs.showSeconds ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            {/* Accent Color */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Accent Color
              </span>
              <div className="grid grid-cols-6 gap-1.5">
                {ACCENT_OPTIONS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => patch({ accent: a.id })}
                    className="py-1.5 rounded-xl border flex flex-col items-center gap-1 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: prefs.accent === a.id ? a.swatch : 'var(--border-subtle)',
                    }}
                  >
                    <span
                      className="w-4 h-4 rounded-full ring-1 ring-black/25"
                      style={{ backgroundColor: a.swatch }}
                    />
                    <span className="text-[9px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                      {a.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Alert Lead Time */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Default Alert Lead Time
              </span>
              <div className="grid grid-cols-5 gap-1.5">
                {LEAD_OPTIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => patch({ defaultLeadMinutes: mins })}
                    className="py-2 rounded-xl text-[11px] font-bold border cursor-pointer tabular-nums"
                    style={{
                      backgroundColor: prefs.defaultLeadMinutes === mins ? accentColor : 'var(--bg-elevated)',
                      color: prefs.defaultLeadMinutes === mins ? '#0A0A0C' : 'var(--text-primary)',
                      borderColor: prefs.defaultLeadMinutes === mins ? accentColor : 'var(--border-subtle)',
                    }}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>

            {/* Hide Widget Option */}
            <button
              type="button"
              onClick={() => {
                setCustomizerOpen(false);
                patch({ visible: false });
              }}
              className="w-full py-2.5 rounded-xl border text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              Hide Clock Widget (re-enable via Clock icon in header)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

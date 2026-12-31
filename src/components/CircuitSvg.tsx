import React from 'react';
import { CircuitSvgId, TyreCompound } from '../types/sports';
import {
  F1_DRIVER_HEADSHOTS,
  buildOfficialF1HeadshotUrlFromFullName,
} from '../services/f1AutoSync';
import { stripF1SilhouetteTransform } from '../services/mediaResolver';
import { SmartAvatar } from './SmartAvatar';

interface CircuitSvgProps {
  circuitId: CircuitSvgId | string;
  className?: string;
  strokeColorClass?: string;
  cutoutColor?: string;
}

/**
 * Official-style F1 circuit outline silhouettes (viewBox 0 0 120 76)
 * Traced faithfully against the 24-race reference schedule screenshots.
 * Rendered as a crisp double-rail hollow outline (bold outer rail + inner card cutout).
 */
const CIRCUIT_PATHS: Record<string, string> = {
  // Round 1 — Bahrain International Circuit (Sakhir)
  bahrain:
    'M 14 60 L 103 60 C 108 60, 109 54, 105 49 L 87 30 C 83 26, 78 27, 75 32 L 69 43 C 66 47, 60 45, 59 40 L 58 26 C 57 21, 51 20, 48 25 L 40 39 C 38 43, 33 41, 32 36 L 28 17 C 27 12, 20 13, 18 19 L 11 53 C 10 57, 11 60, 14 60 Z',

  // Round 2 — Jeddah Corniche Circuit (Saudi Arabia)
  jeddah:
    'M 11 62 L 26 57 C 31 55, 36 51, 41 47 L 56 36 C 62 31, 69 27, 76 23 L 94 14 C 102 10, 109 13, 105 18 L 93 26 C 85 32, 76 37, 67 43 L 52 50 C 44 54, 37 58, 29 61 L 16 64 C 11 65, 9 63, 11 62 Z',

  // Round 3 — Albert Park (Australia / Melbourne)
  albert_park:
    'M 16 40 L 16 25 C 16 17, 25 13, 33 17 L 43 22 C 47 24, 52 24, 56 26 L 68 35 C 74 39, 82 40, 91 41 L 103 43 C 108 44, 109 50, 104 54 L 91 58 C 82 60, 74 59, 64 56 L 48 53 C 39 51, 31 50, 22 48 C 17 47, 16 44, 16 40 Z',

  // Round 4 — Suzuka Circuit (Japan — iconic figure-8 crossover)
  suzuka:
    'M 11 26 L 23 30 C 31 32, 39 32, 47 28 L 57 22 C 63 18, 70 19, 76 23 L 88 32 C 95 37, 102 44, 107 52 C 109 56, 105 61, 99 58 L 89 48 C 82 41, 74 36, 66 36 C 59 36, 54 41, 48 45 L 41 49 C 35 53, 28 48, 26 42 L 24 34 L 13 30 C 9 28, 9 25, 11 26 Z',

  // Round 5 — Shanghai International Circuit (China)
  shanghai:
    'M 11 60 L 107 60 C 110 60, 110 56, 106 54 L 91 48 C 84 45, 81 38, 86 33 L 96 24 C 99 21, 96 15, 90 16 L 78 19 C 72 20, 68 24, 66 30 L 62 42 C 60 47, 52 46, 50 40 L 49 23 C 49 14, 59 11, 65 15 C 70 18, 69 25, 62 27 L 55 29 C 50 30, 48 34, 46 39 L 38 52 L 13 54 C 9 54, 8 60, 11 60 Z',

  // Round 6 — Miami International Autodrome
  miami:
    'M 13 48 L 41 48 L 52 41 C 57 38, 62 39, 66 43 L 77 45 L 97 44 C 106 43, 109 35, 104 29 L 94 21 C 89 17, 81 18, 76 23 L 66 31 C 61 35, 55 34, 49 30 L 35 22 C 29 19, 22 22, 18 28 L 12 40 C 10 45, 10 48, 13 48 Z',

  // Round 7 — Circuit Gilles Villeneuve (Canada / Montreal)
  montreal:
    'M 12 24 L 38 29 C 54 32, 72 37, 89 44 L 106 51 C 110 53, 109 57, 103 57 L 83 55 C 67 53, 50 49, 34 44 L 22 39 C 16 37, 13 33, 12 28 C 11 25, 11 24, 12 24 Z',

  // Round 8 — Circuit de Monaco
  monaco:
    'M 12 58 C 10 52, 12 43, 18 35 L 28 24 C 35 17, 45 14, 56 15 L 72 17 C 81 18, 88 21, 96 22 C 105 23, 108 29, 102 35 L 91 40 C 83 43, 76 41, 69 36 C 63 32, 57 34, 52 39 L 41 46 C 34 51, 29 50, 23 55 L 17 61 C 14 63, 13 61, 12 58 Z',

  // Round 9 — Autódromo Internacional do Algarve (Portugal / Portimão)
  portimao:
    'M 16 58 L 102 58 C 108 58, 109 52, 105 47 L 91 31 C 85 24, 76 22, 68 26 L 61 30 C 56 32, 52 29, 51 24 L 50 18 C 48 13, 40 13, 35 17 L 23 26 C 17 30, 14 38, 14 48 C 14 55, 14 58, 16 58 Z',

  // Round 10 — Silverstone Circuit (Great Britain)
  silverstone:
    'M 14 46 L 26 24 C 29 19, 36 17, 43 20 L 58 26 C 64 28, 70 25, 74 20 L 82 14 C 89 10, 96 14, 98 22 L 104 42 C 106 49, 102 56, 94 58 L 76 61 C 67 62, 60 58, 53 53 L 40 48 C 33 46, 26 51, 20 55 C 14 58, 11 52, 14 46 Z',

  // Round 11 — Red Bull Ring (Austria / Spielberg)
  red_bull_ring:
    'M 13 24 L 68 17 C 75 16, 80 21, 78 27 L 70 40 C 67 45, 71 50, 77 50 L 97 50 C 105 50, 108 56, 101 60 L 66 63 C 56 64, 48 59, 41 52 L 16 32 C 11 28, 10 25, 13 24 Z',

  // Round 12 — Spa-Francorchamps (Belgium)
  spa:
    'M 11 61 L 31 39 L 47 20 C 52 14, 60 13, 68 16 L 94 26 C 104 30, 109 38, 105 45 L 95 57 C 90 62, 82 60, 76 54 L 66 44 C 61 39, 55 41, 50 46 L 37 56 C 30 61, 22 61, 14 63 C 10 64, 9 63, 11 61 Z',

  // Round 13 — Hungaroring (Hungary / Budapest)
  hungaroring:
    'M 28 15 L 28 57 C 28 62, 34 64, 40 62 L 62 56 C 72 53, 81 51, 89 48 C 96 45, 99 39, 96 33 L 89 23 C 85 18, 78 19, 73 24 L 67 32 C 62 38, 54 37, 49 32 L 38 19 C 34 14, 28 12, 28 15 Z',

  // Round 14 — Autodromo Nazionale Monza (Italy)
  monza:
    'M 15 17 L 19 42 C 21 51, 28 58, 38 59 L 100 61 C 107 61, 109 56, 104 52 L 88 45 C 76 40, 63 39, 50 38 L 35 37 C 29 36, 26 32, 25 25 L 24 17 C 23 12, 14 12, 15 17 Z',

  // Round 15 — Madring (Spain / Madrid)
  madrid:
    'M 18 62 L 18 39 C 18 32, 24 27, 32 27 L 48 27 C 55 27, 61 23, 66 19 C 72 14, 81 13, 89 15 L 102 18 C 108 20, 109 27, 104 31 L 94 35 C 88 37, 83 34, 78 33 C 71 31, 66 36, 62 42 L 56 51 C 52 57, 46 59, 39 59 L 25 64 C 20 66, 18 65, 18 62 Z',

  // Round 16 — Baku City Circuit (Azerbaijan)
  baku:
    'M 11 26 L 26 20 L 42 25 C 50 28, 57 32, 66 36 L 104 54 C 109 56, 108 62, 102 61 L 60 44 C 52 41, 45 43, 39 46 L 22 46 C 14 46, 10 40, 10 34 C 10 30, 10 27, 11 26 Z',

  // Round 17 — Istanbul Park (Türkiye)
  istanbul:
    'M 13 59 L 97 59 C 105 59, 108 53, 103 48 L 89 40 C 85 37, 87 31, 93 29 L 103 24 C 108 21, 106 14, 99 14 L 82 15 C 72 16, 64 21, 58 29 L 47 41 C 41 47, 33 48, 24 50 L 14 53 C 10 54, 10 59, 13 59 Z',

  // Round 18 — Marina Bay Street Circuit (Singapore)
  marina_bay:
    'M 12 46 L 18 30 C 21 22, 29 19, 38 22 L 54 27 C 63 30, 72 28, 82 28 L 99 28 C 106 28, 109 34, 105 40 L 96 51 C 90 57, 82 57, 74 52 L 62 45 C 55 41, 47 43, 40 49 L 25 56 C 16 59, 10 54, 12 46 Z',

  // Round 19 — Circuit of the Americas (United States / Austin)
  cota:
    'M 11 40 L 34 61 C 38 64, 43 62, 46 57 L 54 44 C 58 38, 65 37, 71 42 L 80 48 C 86 52, 92 49, 98 44 L 106 36 C 110 32, 107 26, 101 25 L 81 20 C 69 17, 56 17, 45 20 L 24 27 C 16 29, 12 34, 11 40 Z',

  // Round 20 — Autódromo Hermanos Rodríguez (Mexico City)
  mexico:
    'M 13 21 L 78 21 C 88 21, 95 27, 97 37 L 100 54 C 101 60, 96 63, 90 61 L 78 56 C 72 54, 67 56, 62 60 C 56 63, 49 61, 45 55 L 41 47 C 38 41, 32 39, 25 39 L 15 39 C 10 39, 10 32, 14 29 L 22 25 L 13 21 Z',

  // Round 21 — Interlagos (Brazil / São Paulo)
  interlagos:
    'M 18 54 C 11 47, 11 33, 21 23 C 33 13, 56 12, 78 16 C 95 19, 107 28, 105 40 C 103 50, 90 56, 75 56 C 63 56, 56 49, 57 40 C 58 33, 66 29, 73 32 C 80 35, 79 44, 68 48 L 39 58 C 29 61, 22 58, 18 54 Z',

  // Round 22 — Las Vegas Strip Circuit
  vegas:
    'M 12 58 L 103 58 C 109 58, 110 52, 108 45 L 103 25 C 102 20, 97 19, 92 22 L 84 26 L 46 26 C 40 26, 37 22, 37 16 C 37 12, 31 12, 29 17 L 26 28 C 25 33, 19 36, 13 36 C 9 36, 9 42, 11 48 L 12 58 Z',

  // Round 23 — Lusail International Circuit (Qatar)
  lusail:
    'M 13 58 L 36 58 C 44 58, 52 55, 59 49 L 76 35 C 83 30, 91 31, 96 37 L 103 45 C 107 49, 110 45, 108 39 L 102 22 C 99 15, 91 13, 85 18 L 76 26 C 70 30, 62 28, 58 21 L 54 14 C 50 9, 43 12, 43 19 L 44 35 C 44 41, 38 44, 32 42 L 19 37 C 13 35, 9 40, 10 48 C 10 54, 11 58, 13 58 Z',

  // Round 24 — Yas Marina Circuit (Abu Dhabi)
  yas_marina:
    'M 13 59 L 38 56 C 44 55, 50 56, 56 54 L 96 46 C 104 44, 108 38, 103 33 L 86 20 C 78 14, 67 13, 56 17 L 41 24 C 33 28, 25 34, 21 42 L 12 55 C 10 58, 11 59, 13 59 Z M 55 24 L 66 24 L 66 47 L 55 47 Z',

  // Historical Circuits (2024 / 2025 Seasons)
  barcelona:
    'M 14 55 L 101 55 C 108 55, 109 47, 103 40 L 89 24 C 82 17, 72 15, 62 18 L 36 27 C 24 31, 14 39, 12 49 C 11 53, 12 55, 14 55 Z',

  imola:
    'M 12 47 L 42 35 L 72 22 C 84 17, 97 19, 105 28 C 110 34, 106 43, 98 46 L 62 54 L 18 59 C 11 60, 9 52, 12 47 Z',
};

export const CircuitSvg: React.FC<CircuitSvgProps> = ({
  circuitId,
  className = 'w-16 h-11',
  strokeColorClass = 'text-[var(--text-primary)]',
  cutoutColor = 'var(--track-cutout, var(--bg-card))',
}) => {
  const normalizedId = circuitId === 'catalunya' ? 'barcelona' : circuitId;
  const dPath = CIRCUIT_PATHS[normalizedId];

  if (!dPath) {
    return (
      <svg
        viewBox="0 0 120 76"
        fill="none"
        className={className}
        aria-label={`${circuitId} circuit layout placeholder`}
      >
        <rect
          x="16"
          y="18"
          width="88"
          height="40"
          rx="18"
          stroke="currentColor"
          strokeWidth="3"
          strokeDasharray="6 6"
          className={`${strokeColorClass} opacity-45`}
        />
        <line
          x1="48"
          y1="38"
          x2="72"
          y2="38"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          className={`${strokeColorClass} opacity-55`}
        />
      </svg>
    );
  }

  // Iconic official F1 double-rail hollow outline:
  // Outer thick stroke in theme foreground + inner stroke matching card surface.
  return (
    <svg
      viewBox="0 0 120 76"
      fill="none"
      className={className}
      aria-label={`${circuitId} Circuit Track Map`}
    >
      <path
        d={dPath}
        stroke="currentColor"
        strokeWidth="6.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={strokeColorClass}
      />
      <path
        d={dPath}
        stroke={cutoutColor}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

/**
 * Official-Style F1 Circuit Silhouette Component.
 * Uses the crisp double-lined hollow SVG outline directly for instant rendering,
 * razor-sharp scaling on every DPI, offline support, and seamless 5-theme contrast.
 */
export const WhiteTrackMap: React.FC<{
  circuitId: CircuitSvgId | string;
  trackMapUrl?: string;
  hostName?: string;
  alt?: string;
  className?: string;
  isHero?: boolean;
}> = ({
  circuitId,
  alt = 'Circuit layout',
  className = 'w-[96px] h-[58px]',
  isHero = false,
}) => {
  return (
    <div
      className={`relative flex items-center justify-center shrink-0 ${className}`}
      title={alt}
    >
      <CircuitSvg
        circuitId={circuitId}
        className="w-full h-full"
        strokeColorClass={isHero ? 'text-[#F8FAFC]' : 'text-[var(--text-primary)]'}
        cutoutColor={isHero ? 'var(--hero-cutout, #141216)' : 'var(--bg-card)'}
      />
    </div>
  );
};

/**
 * Official F1 Driver Headshot Avatar with team color accent & offline fallback.
 */
export function sanitizeDriverHeadshotPrimaryUrl(
  candidateSrc: string | undefined,
  driverCode: string,
  driverName?: string
): string {
  const raw = candidateSrc ? stripF1SilhouetteTransform(candidateSrc) : '';
  const isInvalidOrSilhouette =
    !raw || /silhouette|placeholder|no_image|default_driver|mystery/i.test(raw);
  if (!isInvalidOrSilhouette) return raw;
  const known = F1_DRIVER_HEADSHOTS[driverCode];
  if (
    known &&
    !/silhouette|placeholder|no_image|default_driver|mystery/i.test(known)
  ) {
    return stripF1SilhouetteTransform(known);
  }
  return driverName ? buildOfficialF1HeadshotUrlFromFullName(driverName) : '';
}

export function buildDriverAvatarFallbackUrls(
  driverName: string,
  driverCode: string
): string[] {
  const urls: string[] = [];
  const known = F1_DRIVER_HEADSHOTS[(driverCode || '').toUpperCase()];
  if (known) urls.push(stripF1SilhouetteTransform(known));
  const dynamicUrl = buildOfficialF1HeadshotUrlFromFullName(driverName);
  if (dynamicUrl && !urls.includes(dynamicUrl)) urls.push(dynamicUrl);
  return urls;
}

export const F1DriverAvatar: React.FC<{
  driverCode?: string;
  code?: string;
  driverName?: string;
  name?: string;
  driverNumber?: number;
  headshotUrl?: string;
  src?: string;
  teamColor?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}> = ({
  driverCode,
  code,
  driverName,
  name,
  driverNumber,
  headshotUrl,
  src,
  teamColor = '#E10600',
  size = 'md',
  className = '',
}) => {
  const resolvedCode = (driverCode || code || 'F1').toUpperCase();
  const resolvedName = driverName || name || resolvedCode;
  const resolvedSrc = sanitizeDriverHeadshotPrimaryUrl(
    headshotUrl || src,
    resolvedCode,
    resolvedName
  );
  const fallbackUrls = buildDriverAvatarFallbackUrls(resolvedName, resolvedCode);

  const sizeMap = {
    sm: 'w-8 h-8 text-[10px]',
    md: 'w-10 h-10 text-xs',
    lg: 'w-14 h-14 text-sm',
    xl: 'w-24 h-24 text-xl',
  };

  return (
    <div
      className={`relative rounded-full overflow-hidden bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-end justify-center shrink-0 ${sizeMap[size]} ${className}`}
      style={{ borderBottomColor: teamColor, borderBottomWidth: '2px' }}
    >
      <SmartAvatar
        name={resolvedName}
        type="f1-driver"
        driverIdOrCode={resolvedCode}
        primaryUrl={resolvedSrc}
        fallbackUrls={fallbackUrls}
        fallbackLabel={driverNumber ? `#${driverNumber}` : resolvedCode}
        alt={resolvedName}
        className="w-full h-full"
        onMinDimensionCheck={(naturalWidth) =>
          naturalWidth === 0 || naturalWidth > 100
        }
      />
    </div>
  );
};

interface TyreBadgeProps {
  compound: TyreCompound;
  ageLaps?: number;
}

export const TyreCompoundBadge: React.FC<TyreBadgeProps> = ({
  compound,
  ageLaps,
}) => {
  const ringColors: Record<TyreCompound, string> = {
    S: 'border-[#E10600] text-[#E10600]',
    M: 'border-[#F59E0B] text-[#F59E0B]',
    H: 'border-zinc-300 text-zinc-100',
    I: 'border-[#00D66C] text-[#00D66C]',
    W: 'border-[#3B82F6] text-[#3B82F6]',
  };

  return (
    <div className="inline-flex items-center gap-1 tabular-nums">
      <span
        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center text-[10px] font-bold bg-[var(--bg-elevated)] ${ringColors[compound]}`}
        title={`Tyre Compound ${compound}`}
      >
        {compound}
      </span>
      {typeof ageLaps === 'number' && (
        <span className="text-[11px] text-zinc-400">{ageLaps}L</span>
      )}
    </div>
  );
};

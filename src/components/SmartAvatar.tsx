import React, { useEffect, useMemo, useState } from 'react';
import {
  MediaEntityType,
  getLocalDriverPhotoCandidates,
  isValidOfficialMediaUrl,
} from '../services/mediaResolver';

interface SmartAvatarProps {
  name: string;
  type: MediaEntityType;
  primaryUrl?: string;
  driverIdOrCode?: string;
  fallbackLabel?: string;
  className?: string;
  imgClassName?: string;
  alt?: string;
  onMinDimensionCheck?: (naturalWidth: number) => boolean;
}

/**
 * Clean, deterministic avatar & logo component (ZERO web-scraping or photo guessing).
 * Priority for `f1-driver`:
 * 1. Local override in `public/drivers/{driverId}.png` / `.webp` / `.jpg`
 * 2. Verified official OpenF1 `headshot_url` / official Formula 1 Media CDN URL
 * 3. Crisp theme-matched `#number` / initials monogram badge
 */
export const SmartAvatar: React.FC<SmartAvatarProps> = ({
  name,
  type,
  primaryUrl,
  driverIdOrCode,
  fallbackLabel,
  className = '',
  imgClassName = '',
  alt,
  onMinDimensionCheck,
}) => {
  const isLogoType =
    type === 'f1-team-logo' ||
    type === 'football-club-logo' ||
    type === 'league-logo';

  const candidates = useMemo<string[]>(() => {
    const list: string[] = [];
    if (type === 'f1-driver' && driverIdOrCode) {
      list.push(...getLocalDriverPhotoCandidates(driverIdOrCode));
    }
    if (isValidOfficialMediaUrl(primaryUrl)) {
      list.push(primaryUrl.trim());
    }
    return list;
  }, [type, driverIdOrCode, primaryUrl]);

  const candidatesKey = candidates.join('|');
  const [idx, setIdx] = useState<number>(0);
  const [loaded, setLoaded] = useState<boolean>(false);

  useEffect(() => {
    setIdx(0);
    setLoaded(false);
  }, [candidatesKey]);

  const currentSrc = candidates[idx] || '';

  const advanceCandidate = () => {
    setLoaded(false);
    setIdx((prev) => prev + 1);
  };

  const monogram = (
    fallbackLabel ||
    (name || '')
      .replace(/[^A-Za-z0-9 ]/g, '')
      .split(' ')
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .slice(0, 3)
  ).toUpperCase();

  const fitClass = isLogoType
    ? 'object-contain select-none'
    : 'object-cover object-top select-none';

  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden ${className}`}
      title={alt || name}
    >
      {currentSrc ? (
        <img
          key={currentSrc}
          src={currentSrc}
          alt={alt || name}
          referrerPolicy="no-referrer"
          loading="eager"
          onLoad={(e) => {
            if (
              onMinDimensionCheck &&
              !onMinDimensionCheck(e.currentTarget.naturalWidth)
            ) {
              advanceCandidate();
              return;
            }
            setLoaded(true);
          }}
          onError={advanceCandidate}
          className={`w-full h-full ${fitClass} transition-opacity duration-150 ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      ) : null}

      {(!currentSrc || !loaded) && (
        <span
          className={`absolute inset-0 flex items-center justify-center font-mono text-[9px] font-bold tracking-tighter leading-none select-none ${
            isLogoType ? 'text-[#0D0F12]' : 'text-[var(--text-primary)]'
          }`}
        >
          {monogram || '?'}
        </span>
      )}
    </span>
  );
};

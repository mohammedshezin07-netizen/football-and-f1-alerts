import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MediaEntityType,
  getLocalDriverPhotoCandidates,
  isValidOfficialMediaUrl,
  stripF1SilhouetteTransform,
} from '../services/mediaResolver';

interface SmartAvatarProps {
  name: string;
  type: MediaEntityType;
  primaryUrl?: string;
  fallbackUrls?: string[];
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
 * 1. Local override in `public/drivers/{code}.png` / `.webp` / `.jpg`
 * 2. Live official OpenF1 `headshot_url` (with silhouette/1col modifiers stripped)
 * 3. Official Formula 1 Media CDN URL (registry or dynamically constructed)
 * 4. Crisp theme-matched `#number` / initials monogram badge
 */
export const SmartAvatar: React.FC<SmartAvatarProps> = ({
  name,
  type,
  primaryUrl,
  fallbackUrls,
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

  const fallbackUrlsKey = (fallbackUrls || []).join('|');

  const candidates = useMemo<string[]>(() => {
    const seen = new Set<string>();
    const addUnique = (raw?: string | null) => {
      if (!isValidOfficialMediaUrl(raw)) return;
      const cleaned = stripF1SilhouetteTransform(raw);
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        list.push(cleaned);
      }
    };
    const list: string[] = [];
    if (type === 'f1-driver' && driverIdOrCode) {
      for (const localCandidate of getLocalDriverPhotoCandidates(driverIdOrCode)) {
        addUnique(localCandidate);
      }
    }
    addUnique(primaryUrl);
    if (fallbackUrls && fallbackUrls.length > 0) {
      for (const fb of fallbackUrls) {
        addUnique(fb);
      }
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, driverIdOrCode, primaryUrl, fallbackUrlsKey]);

  const candidatesKey = candidates.join('|');
  const [idx, setIdx] = useState<number>(0);
  const [loaded, setLoaded] = useState<boolean>(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setIdx(0);
    setLoaded(false);
  }, [candidatesKey]);

  const currentSrc = candidates[idx] || '';

  // Immediately reveal browser-cached images so crests never stick at opacity-0 behind text monograms
  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      if (!onMinDimensionCheck || onMinDimensionCheck(el.naturalWidth)) {
        setLoaded(true);
      }
    }
  }, [currentSrc, onMinDimensionCheck]);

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
          ref={imgRef}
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

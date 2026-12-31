import React, { useEffect, useState } from 'react';
import {
  MediaEntityType,
  getCachedEntityMedia,
  resolveEntityMedia,
} from '../services/mediaResolver';

interface SmartAvatarProps {
  name: string;
  type: MediaEntityType;
  primaryUrl?: string;
  fallbackLabel?: string;
  className?: string;
  imgClassName?: string;
  alt?: string;
  accentColor?: string;
  onMinDimensionCheck?: (naturalWidth: number) => boolean;
}

/**
 * Universal self-healing media component for drivers, players, clubs, F1 constructors,
 * team photos, and league badges.
 * - Renders `primaryUrl` immediately when valid.
 * - On missing URL or `onError`, automatically resolves via TheSportsDB -> Wikipedia REST API.
 * - Fades in cleanly on load; shows crisp initials/number monogram while loading or when unavailable.
 */
export const SmartAvatar: React.FC<SmartAvatarProps> = ({
  name,
  type,
  primaryUrl,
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

  const getInitialUrl = (): string => {
    if (primaryUrl && primaryUrl.trim()) return primaryUrl.trim();
    const cached = getCachedEntityMedia(name, type);
    return cached || '';
  };

  const [currentSrc, setCurrentSrc] = useState<string>(getInitialUrl);
  const [loaded, setLoaded] = useState<boolean>(false);
  const [attemptedFallback, setAttemptedFallback] = useState<boolean>(false);
  const [exhausted, setExhausted] = useState<boolean>(false);

  // Reset when entity identity or primary URL changes
  useEffect(() => {
    const next =
      primaryUrl && primaryUrl.trim()
        ? primaryUrl.trim()
        : getCachedEntityMedia(name, type) || '';
    setCurrentSrc(next);
    setLoaded(false);
    setAttemptedFallback(false);
    setExhausted(false);
  }, [name, type, primaryUrl]);

  // Automatically kick off Tier 2 -> Tier 3 lookup when primaryUrl is missing
  useEffect(() => {
    if (currentSrc || attemptedFallback || exhausted || !name?.trim()) return;
    let cancelled = false;
    setAttemptedFallback(true);
    void resolveEntityMedia(name, type, undefined, { skipPrimary: true }).then(
      (resolved) => {
        if (cancelled) return;
        if (resolved) {
          setCurrentSrc(resolved);
          setLoaded(false);
        } else {
          setExhausted(true);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [currentSrc, attemptedFallback, exhausted, name, type]);

  const handleImageError = () => {
    setLoaded(false);
    if (!attemptedFallback && name?.trim()) {
      setAttemptedFallback(true);
      setCurrentSrc('');
      void resolveEntityMedia(name, type, undefined, { skipPrimary: true }).then(
        (resolved) => {
          if (resolved && resolved !== currentSrc) {
            setCurrentSrc(resolved);
          } else {
            setExhausted(true);
          }
        }
      );
    } else {
      setExhausted(true);
      setCurrentSrc('');
    }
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
      {currentSrc && !exhausted ? (
        <img
          src={currentSrc}
          alt={alt || name}
          referrerPolicy="no-referrer"
          loading="eager"
          onLoad={(e) => {
            if (
              onMinDimensionCheck &&
              !onMinDimensionCheck(e.currentTarget.naturalWidth)
            ) {
              handleImageError();
              return;
            }
            setLoaded(true);
          }}
          onError={handleImageError}
          className={`w-full h-full ${fitClass} transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      ) : null}

      {(!currentSrc || !loaded || exhausted) && (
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

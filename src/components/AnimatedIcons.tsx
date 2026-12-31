import React from 'react';

interface IconProps {
  className?: string;
  color?: string;
  active?: boolean;
}

/**
 * Football Clubs — Minimal pitch crest with subtle breathing center-circle pulse.
 */
export const AnimatedPitchIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
  color = 'currentColor',
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3"
      y="5"
      width="18"
      height="14"
      rx="3"
      stroke={color}
      strokeWidth="1.7"
    />
    <line x1="12" y1="5" x2="12" y2="19" stroke={color} strokeWidth="1.4" opacity="0.7" />
    <circle
      cx="12"
      cy="12"
      r="2.8"
      stroke={color}
      strokeWidth="1.5"
      className="apex-anim-pulse"
    />
    <circle cx="12" cy="12" r="0.9" fill={color} className="apex-anim-dot" />
  </svg>
);

/**
 * Formula 1 Teams — Smooth waving checkered flag silhouette.
 */
export const AnimatedCheckeredFlagIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
  color = 'currentColor',
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <line x1="5.5" y1="4.5" x2="5.5" y2="20" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
    <g className="apex-anim-wave" style={{ transformOrigin: '5.5px 9px' }}>
      <path
        d="M6.5 5.5C9.5 4.2 12 6.8 15 5.5C16.8 4.7 18.2 4.8 19.2 5.4V13.2C18.2 12.6 16.8 12.5 15 13.3C12 14.6 9.5 12 6.5 13.3V5.5Z"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M6.5 5.5H10.7V9.4H6.5V5.5Z" fill={color} opacity="0.9" />
      <path d="M10.7 9.4H14.9V13.3H10.7V9.4Z" fill={color} opacity="0.9" />
      <path d="M14.9 5.5H19.1V9.4H14.9V5.5Z" fill={color} opacity="0.9" />
    </g>
  </svg>
);

/**
 * Event Reminders — Gentle ringing bell micro-animation when alarms are armed.
 */
export const AnimatedBellIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
  color = 'currentColor',
  active = false,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={`${className} ${active ? 'apex-anim-ring' : ''}`}
    style={{ transformOrigin: '12px 4px' }}
    aria-hidden="true"
  >
    <path
      d="M12 3.8A5.2 5.2 0 0 0 6.8 9v3.6L5.1 15.6a.9.9 0 0 0 .8 1.3h12.2a.9.9 0 0 0 .8-1.3L17.2 12.6V9A5.2 5.2 0 0 0 12 3.8Z"
      stroke={color}
      strokeWidth="1.65"
      strokeLinejoin="round"
    />
    <path
      d="M9.8 18.2a2.3 2.3 0 0 0 4.4 0"
      stroke={color}
      strokeWidth="1.65"
      strokeLinecap="round"
    />
    {active && (
      <circle cx="17.8" cy="6.2" r="2.2" fill={color} className="apex-anim-dot" />
    )}
  </svg>
);

/**
 * Clash Detector — Subtle expanding radar wave rings.
 */
export const AnimatedRadarIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
  color = 'currentColor',
  active = true,
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="2.1" fill={color} />
    <circle
      cx="12"
      cy="12"
      r="5.4"
      stroke={color}
      strokeWidth="1.5"
      opacity="0.7"
      className={active ? 'apex-anim-radar-1' : ''}
    />
    <circle
      cx="12"
      cy="12"
      r="8.8"
      stroke={color}
      strokeWidth="1.3"
      opacity="0.35"
      className={active ? 'apex-anim-radar-2' : ''}
    />
  </svg>
);

/**
 * Schedule & Standings Sync — Smooth orbital sync indicator.
 */
export const AnimatedOrbitSyncIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
  color = 'currentColor',
  active = false,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={`${className} ${active ? 'apex-anim-orbit-fast' : 'apex-anim-orbit'}`}
    aria-hidden="true"
  >
    <path
      d="M12 4.2a7.8 7.8 0 0 1 7.3 5.1"
      stroke={color}
      strokeWidth="1.7"
      strokeLinecap="round"
    />
    <path
      d="M12 19.8a7.8 7.8 0 0 1-7.3-5.1"
      stroke={color}
      strokeWidth="1.7"
      strokeLinecap="round"
    />
    <circle cx="19.3" cy="9.3" r="1.5" fill={color} />
    <circle cx="4.7" cy="14.7" r="1.5" fill={color} />
    <circle cx="12" cy="12" r="1.8" stroke={color} strokeWidth="1.4" opacity="0.65" />
  </svg>
);

/**
 * Calendar Sync — Crisp calendar with subtly highlighted active day dot.
 */
export const AnimatedCalendarIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
  color = 'currentColor',
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="4" y="6" width="16" height="14" rx="3" stroke={color} strokeWidth="1.65" />
    <line x1="8" y1="3.8" x2="8" y2="7.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <line x1="16" y1="3.8" x2="16" y2="7.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
    <line x1="4" y1="10.2" x2="20" y2="10.2" stroke={color} strokeWidth="1.4" opacity="0.65" />
    <circle cx="9.2" cy="14.8" r="1.2" fill={color} opacity="0.45" />
    <circle cx="14.8" cy="14.8" r="1.5" fill={color} className="apex-anim-dot" />
  </svg>
);

/**
 * Shared platform detection & platform-aware clock/alarm branding utility.
 * Guarantees iOS users NEVER see "Samsung Clock", "Samsung Alarm", or Android SET_ALARM text.
 */

export interface PlatformInfo {
  isIOS: boolean;
  isAndroid: boolean;
  isSamsung: boolean;
  isStandalonePWA: boolean;
}

export function detectPlatform(customUserAgent?: string): PlatformInfo {
  const hasNav = typeof navigator !== 'undefined';
  const ua = (
    customUserAgent ?? (hasNav ? navigator.userAgent || '' : '')
  ).trim();
  const platform = hasNav ? navigator.platform || '' : '';
  const maxTouchPoints = hasNav ? navigator.maxTouchPoints || 0 : 0;

  const isIPadOSDesktopUA =
    !customUserAgent && platform === 'MacIntel' && maxTouchPoints > 1;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || isIPadOSDesktopUA;
  const isAndroid = !isIOS && /Android/i.test(ua);
  const isSamsung =
    isAndroid && /SamsungBrowser|SM-[A-Z0-9]|SAMSUNG/i.test(ua);

  let isStandalonePWA = false;
  if (typeof window !== 'undefined') {
    const mqStandalone =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches;
    const navStandalone = Boolean((navigator as { standalone?: boolean }).standalone);
    isStandalonePWA = mqStandalone || navStandalone;
  }

  return { isIOS, isAndroid, isSamsung, isStandalonePWA };
}

export interface PlatformAlarmLabels {
  clockName: string;
  syncAction: string;
  removeAction: string;
  syncedTitle: string;
  removedTitle: string;
  dualTitle: string;
  setToast: (istTimeFormatted: string, leadSuffix: string, within24h: boolean) => string;
  removedToast: string;
  dualSetMessage: (eventALabel: string, eventBLabel: string) => string;
  emptyHint: string;
  useAppleCalendarFlow: boolean;
  supportsShortcuts: boolean;
}

export function getPlatformAlarmLabels(customUserAgent?: string): PlatformAlarmLabels {
  const { isIOS, isSamsung } = detectPlatform(customUserAgent);

  if (isIOS) {
    return {
      clockName: 'iOS Alert',
      syncAction: 'Add to Apple Calendar (.ICS)',
      removeAction: 'Remove iOS Alert',
      syncedTitle: 'iOS Alert Reminder Set',
      removedTitle: 'iOS Alert Removed',
      dualTitle: 'Dual iOS Alert Reminders Set',
      setToast: (istTimeFormatted, leadSuffix) =>
        `iOS alert reminder saved for ${istTimeFormatted} IST${leadSuffix} — add to Apple Calendar for native alerts.`,
      removedToast: 'iOS alert reminder removed',
      dualSetMessage: (a, b) =>
        `iOS alert reminders saved for ${a} & ${b}. Export .ICS to Apple Calendar for native alerts.`,
      emptyHint: 'Schedule to set an iOS alert reminder.',
      useAppleCalendarFlow: true,
      supportsShortcuts: true,
    };
  }

  if (isSamsung) {
    return {
      clockName: 'Samsung Clock',
      syncAction: 'Sync to Samsung Clock',
      removeAction: 'Remove Samsung Clock Alarm',
      syncedTitle: 'Samsung Clock Synchronized',
      removedTitle: 'Samsung System Alarm Removed',
      dualTitle: 'Dual Clash Reminders Set',
      setToast: (istTimeFormatted, leadSuffix, within24h) =>
        within24h
          ? `Samsung system alarm set for ${istTimeFormatted} IST${leadSuffix}`
          : `Samsung system alarm set for ${istTimeFormatted} IST${leadSuffix} (syncs to Clock within 24h)`,
      removedToast: 'Samsung system alarm removed',
      dualSetMessage: (a, b) => `Samsung system alarms set for ${a} & ${b}.`,
      emptyHint: 'Schedule to set a Samsung Clock reminder.',
      useAppleCalendarFlow: false,
      supportsShortcuts: false,
    };
  }

  return {
    clockName: 'System Clock',
    syncAction: 'Sync to System Clock',
    removeAction: 'Remove System Clock Alarm',
    syncedTitle: 'System Clock Synchronized',
    removedTitle: 'System Alarm Removed',
    dualTitle: 'Dual Clash Reminders Set',
    setToast: (istTimeFormatted, leadSuffix, within24h) =>
      within24h
        ? `System alarm set for ${istTimeFormatted} IST${leadSuffix}`
        : `System alarm set for ${istTimeFormatted} IST${leadSuffix} (syncs to Clock within 24h)`,
    removedToast: 'System alarm removed',
    dualSetMessage: (a, b) => `System alarms set for ${a} & ${b}.`,
    emptyHint: 'Schedule to set a reminder.',
    useAppleCalendarFlow: false,
    supportsShortcuts: false,
  };
}

/**
 * Builds an optional Apple Shortcuts URL scheme trigger for iOS users.
 */
export function buildAppleShortcutsUrl(
  shortcutName: string = 'APEX Match Alert',
  inputText?: string
): string {
  const encodedName = encodeURIComponent(shortcutName);
  if (inputText) {
    return `shortcuts://run-shortcut?name=${encodedName}&input=text&text=${encodeURIComponent(inputText)}`;
  }
  return `shortcuts://run-shortcut?name=${encodedName}`;
}

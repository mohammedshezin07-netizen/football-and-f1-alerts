import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock, Eye, EyeOff, Palette, Share2, WifiOff, X } from 'lucide-react';
import { subscribeRateLimitBanner } from '../services/apiClient';
import { APP_THEMES, ThemeId } from '../utils/theme';

interface TopUtilityBarProps {
  isOnline: boolean;
  onToggleOnline?: () => void;
  spoilerFree: boolean;
  onToggleSpoilerFree: () => void;
  themeId: ThemeId;
  onSelectTheme: (id: ThemeId) => void;
  lastVerifiedIST?: string;
  onOpenInstallAndSyncModal?: () => void;
  showClockRestoreButton?: boolean;
  onShowClockWidget?: () => void;
}

export const TopUtilityBar: React.FC<TopUtilityBarProps> = ({
  isOnline,
  spoilerFree,
  onToggleSpoilerFree,
  themeId,
  onSelectTheme,
  onOpenInstallAndSyncModal,
  showClockRestoreButton,
  onShowClockWidget,
}) => {
  const [rateLimitMessage, setRateLimitMessage] = useState<string | null>(null);
  const [themePickerOpen, setThemePickerOpen] = useState<boolean>(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return subscribeRateLimitBanner((state) => {
      setRateLimitMessage(state.active ? state.message : null);
    });
  }, []);

  useEffect(() => {
    if (!themePickerOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(ev.target as Node)) {
        setThemePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [themePickerOpen]);

  const showOfflineSnackbar = !isOnline || Boolean(rateLimitMessage);

  return (
    <header
      className="shrink-0 z-30 pt-[env(safe-area-inset-top)] backdrop-blur-xl border-b transition-colors duration-200 relative"
      style={{
        backgroundColor: 'var(--bg-header)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Primary Brand & Minimal Utility Bar */}
      <div className="px-3.5 min-h-[54px] py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
          <img
            src="/assets/aistudio/Gemini_Generated_Image_rawui5rawui5rawu_94856f7b.png"
            alt="APEX PITCH Logo"
            className="w-7 h-7 rounded-xl object-cover shrink-0 shadow-sm"
            style={{ border: '1px solid var(--border-strong)' }}
          />
          <span
            className="font-display text-[15px] min-[380px]:text-base font-extrabold tracking-tight truncate"
            style={{ color: 'var(--text-primary)' }}
          >
            APEX PITCH
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0" ref={pickerRef}>
          {showClockRestoreButton && onShowClockWidget && (
            <button
              type="button"
              onClick={onShowClockWidget}
              aria-label="Show Master Clock Widget"
              title="Show Master Clock"
              className="h-8 w-8 rounded-full flex items-center justify-center active:scale-[0.95] transition-all shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--accent-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <Clock className="w-3.5 h-3.5 stroke-[2]" />
            </button>
          )}
          {/* Spoiler-Free Toggle Pill */}
          <button
            type="button"
            onClick={onToggleSpoilerFree}
            data-testid="avoid-spoilers-change-btn"
            aria-pressed={spoilerFree}
            title="Toggle Avoid Spoilers Mode"
            className="h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 active:scale-[0.97] transition-all shrink-0 cursor-pointer"
            style={{
              backgroundColor: spoilerFree
                ? 'rgba(245, 158, 11, 0.16)'
                : 'var(--bg-elevated)',
              color: spoilerFree ? 'var(--accent-gold)' : 'var(--text-secondary)',
              border: `1px solid ${
                spoilerFree ? 'rgba(245, 158, 11, 0.42)' : 'var(--border-subtle)'
              }`,
            }}
          >
            {spoilerFree ? (
              <>
                <EyeOff className="w-3.5 h-3.5 stroke-[2] shrink-0" />
                <span className="whitespace-nowrap">Spoiler-Free</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 stroke-[1.9] shrink-0 opacity-80" />
                <span className="whitespace-nowrap">Scores On</span>
              </>
            )}
          </button>

          {/* Share / Install Compact Icon+Label Pill */}
          {onOpenInstallAndSyncModal && (
            <button
              type="button"
              onClick={onOpenInstallAndSyncModal}
              data-testid="open-apk-ota-modal-btn"
              title="Install App, Check Updates & Share"
              aria-label="Share or Install App"
              className="h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 active:scale-[0.97] transition-all shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <Share2
                className="w-3.5 h-3.5 stroke-[2] shrink-0"
                style={{ color: 'var(--accent-secondary)' }}
              />
              <span className="hidden min-[390px]:inline whitespace-nowrap">
                Share
              </span>
            </button>
          )}

          {/* Theme Palette Picker Trigger */}
          <button
            type="button"
            onClick={() => setThemePickerOpen((prev) => !prev)}
            data-testid="theme-toggle-btn"
            aria-expanded={themePickerOpen}
            aria-label="Change App Theme"
            title="Switch Theme"
            className="h-8 w-8 rounded-full flex items-center justify-center active:scale-[0.95] transition-all shrink-0 cursor-pointer"
            style={{
              backgroundColor: themePickerOpen
                ? 'var(--accent-primary-soft)'
                : 'var(--bg-elevated)',
              color: themePickerOpen
                ? 'var(--accent-primary)'
                : 'var(--text-primary)',
              border: `1px solid ${
                themePickerOpen
                  ? 'var(--accent-primary)'
                  : 'var(--border-subtle)'
              }`,
            }}
          >
            <Palette className="w-3.5 h-3.5 stroke-[2]" />
          </button>

          {/* Dynamic 5-Theme Selector Popover */}
          {themePickerOpen && (
            <div
              role="dialog"
              aria-label="Select Color Theme"
              data-testid="theme-picker-popover"
              className="absolute right-3 top-[58px] w-[272px] rounded-2xl p-2 shadow-2xl z-50 backdrop-blur-xl"
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <div className="px-2.5 py-1.5 flex items-center justify-between">
                <span
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Appearance · 5 Themes
                </span>
                <button
                  type="button"
                  onClick={() => setThemePickerOpen(false)}
                  aria-label="Close theme picker"
                  className="w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1 mt-1">
                {APP_THEMES.map((t) => {
                  const selected = t.id === themeId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      data-testid={`theme-option-${t.id}`}
                      onClick={() => {
                        onSelectTheme(t.id);
                        setThemePickerOpen(false);
                      }}
                      className="w-full px-2.5 py-2.5 rounded-xl flex items-center justify-between gap-2.5 text-left active:scale-[0.98] transition-all cursor-pointer"
                      style={{
                        backgroundColor: selected
                          ? 'var(--accent-primary-soft)'
                          : 'transparent',
                        border: `1px solid ${
                          selected ? 'var(--accent-primary)' : 'transparent'
                        }`,
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex items-center -space-x-1 shrink-0">
                          {t.swatches.map((hex, idx) => (
                            <span
                              key={`${t.id}-${idx}`}
                              className="w-4 h-4 rounded-full ring-1 ring-black/25 shadow-xs"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <div className="min-w-0">
                          <div
                            className="text-xs font-bold leading-tight truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {t.name}
                          </div>
                          <div
                            className="text-[10px] leading-tight truncate mt-0.5"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {t.subtitle}
                          </div>
                        </div>
                      </div>
                      {selected && (
                        <Check
                          className="w-4 h-4 stroke-[2.5] shrink-0"
                          style={{ color: 'var(--accent-primary)' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Subtle Non-Intrusive Offline / Rate-Limit Snackbar */}
      {showOfflineSnackbar && (
        <div
          role="status"
          data-testid="offline-cache-snackbar"
          className="px-4 py-1.5 text-[11px] font-medium flex items-center justify-center gap-1.5 border-t"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <WifiOff
            className="w-3 h-3 shrink-0"
            style={{ color: 'var(--accent-gold)' }}
          />
          <span>Using offline cache — live sync pending</span>
        </div>
      )}
    </header>
  );
};

import React from 'react';
import {
  Cpu,
  Database,
  Mic,
  Radio,
  SlidersHorizontal,
} from 'lucide-react';
import type { NavSection } from '../types/moshi';

interface MoshiNavigationProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  unreadCount?: number;
}

const NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'HOME', label: 'Core', icon: Radio },
  { id: 'CHAT', label: 'Chat', icon: Mic },
  { id: 'MEMORY', label: 'Memory', icon: Database },
  { id: 'AUTOMATION', label: 'Agent', icon: Cpu },
  { id: 'SETTINGS', label: 'Settings', icon: SlidersHorizontal },
];

export const MoshiNavigation: React.FC<MoshiNavigationProps> = ({
  activeSection,
  onSelect,
  unreadCount = 0,
}) => {
  return (
    <>
      {/* Desktop Floating Detached Circular Icon Rail (Anime-OS Bento Style) */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex md:flex-col md:items-center md:justify-between md:shrink-0 md:w-[88px] py-6 pl-4 pr-2 z-30"
      >
        <div className="sticky top-16 moshi-glass-rail rounded-[32px] p-2.5 flex flex-col items-center gap-3">
          {/* Brand Monogram */}
          <button
            type="button"
            onClick={() => onSelect('HOME')}
            aria-label="MOSHI Home"
            className="w-12 h-12 rounded-full moshi-primary-cta flex items-center justify-center text-base italic tracking-wider cursor-pointer transition-transform hover:scale-105 active:scale-95"
          >
            M
          </button>

          <div className="w-6 h-px bg-[var(--moshi-divider)]" aria-hidden="true" />

          <nav className="flex flex-col items-center gap-2">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`group relative w-12 h-12 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer ${
                    active
                      ? 'moshi-glass-accent text-[var(--moshi-text)] scale-105 shadow-[0_0_24px_rgba(var(--moshi-accent-rgb),0.4)]'
                      : 'text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] hover:bg-[var(--moshi-surface-tint)] border border-transparent'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute -left-2.5 top-1/2 -translate-y-1/2 w-1 h-5 rounded-full bg-[var(--moshi-accent)] shadow-[0_0_12px_var(--moshi-accent)]"
                    />
                  )}
                  <Icon
                    className={`w-[20px] h-[20px] shrink-0 transition-transform group-hover:scale-110 ${
                      active ? 'text-[var(--moshi-accent)]' : ''
                    }`}
                  />
                  {item.id === 'CHAT' && unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full moshi-primary-cta text-[9px] flex items-center justify-center tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-14 px-2.5 py-1 rounded-full moshi-glass-chrome text-[10px] tracking-[0.08em] text-[var(--moshi-text)] whitespace-nowrap shadow-lg">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Mobile Floating Pill Dock (Exact Reference Floating Icon Capsule) */}
      <div
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 px-4 pointer-events-none"
        style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
      >
        <nav
          aria-label="Mobile navigation"
          className="pointer-events-auto moshi-glass-rail rounded-full max-w-[340px] mx-auto grid grid-cols-5 h-[58px] items-center px-1.5"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                onClick={() => onSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative h-[46px] mx-0.5 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer ${
                  active
                    ? 'moshi-primary-cta shadow-[0_0_20px_rgba(var(--moshi-accent-rgb),0.45)]'
                    : 'text-[var(--moshi-muted)] hover:text-[var(--moshi-text)]'
                }`}
              >
                <Icon className="w-[19px] h-[19px] shrink-0" />
                {item.id === 'CHAT' && unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-white" />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
};

import React from 'react';
import type { AccentTone } from '../types/moshi';
import { ACCENT_TONE_STYLES } from '../theme/moshiTheme';
import sakuraArtUrl from '../assets/images/theme_sakura_art_1797944084849.jpg';
import goldenArtUrl from '../assets/images/theme_golden_art_1797944085472.jpg';
import ultronArtUrl from '../assets/images/theme_ultron_art_1797944085119.jpg';

interface ThemeBackdropProps {
  accentTone: AccentTone;
  isActive: boolean;
  reducedMotion: boolean;
}

interface ParticleSpec {
  id: number;
  left: string;
  size: number;
  duration: number;
  delay: number;
  sway: number;
  drift: number;
  opacity: number;
  blur: number;
  variant: number;
  staticTop: number;
  staticRotate: number;
}

function buildParticles(
  count: number,
  seedOffset: number,
  minSize: number,
  maxSize: number,
  minDur: number,
  maxDur: number,
  opts?: { blurMax?: number; minOpacity?: number; maxOpacity?: number; driftBias?: number }
): ParticleSpec[] {
  const items: ParticleSpec[] = [];
  const blurMax = opts?.blurMax ?? 0;
  const minOp = opts?.minOpacity ?? 0.2;
  const maxOp = opts?.maxOpacity ?? 0.56;
  const driftBias = opts?.driftBias ?? 0;

  for (let i = 0; i < count; i++) {
    const a = Math.sin((i + 1 + seedOffset) * 12.9898) * 43758.5453;
    const b = Math.sin((i + 1 + seedOffset) * 78.233) * 19283.1234;
    const c = Math.sin((i + 1 + seedOffset) * 45.164) * 29384.5678;
    const r1 = a - Math.floor(a);
    const r2 = b - Math.floor(b);
    const r3 = c - Math.floor(c);

    const isForeground = blurMax > 0 && i % 5 === 0;
    const isFar = blurMax > 0 && i % 4 === 1 && !isForeground;
    const sizeScale = isForeground ? 1.5 : isFar ? 0.55 : 1;
    const blur = isForeground ? blurMax : isFar ? Math.max(1.2, blurMax * 0.4) : 0.6;

    items.push({
      id: i,
      left: `${(r1 * 94 + 3).toFixed(1)}%`,
      size: Math.round((minSize + r2 * (maxSize - minSize)) * sizeScale),
      duration: Number(((minDur + r3 * (maxDur - minDur)) * (isForeground ? 0.78 : isFar ? 1.25 : 1)).toFixed(2)),
      delay: Number((-(r2 * maxDur)).toFixed(2)),
      sway: Math.round((r3 > 0.5 ? 1 : -1) * (28 + r1 * 50)),
      drift: Math.round((r2 - 0.3) * 90 + driftBias),
      opacity: Number((isForeground ? maxOp * 0.65 : isFar ? minOp : minOp + r3 * (maxOp - minOp)).toFixed(2)),
      blur,
      variant: i % 3,
      staticTop: Math.round(8 + r2 * 84),
      staticRotate: Math.round(r3 * 360),
    });
  }
  return items;
}

const SAKURA_PETALS = buildParticles(14, 11, 14, 24, 10, 18, {
  blurMax: 3.5,
  minOpacity: 0.24,
  maxOpacity: 0.62,
  driftBias: 48,
});

const BOTANICAL_MOTES = buildParticles(16, 47, 10, 32, 11, 20, {
  blurMax: 6,
  minOpacity: 0.16,
  maxOpacity: 0.42,
  driftBias: 28,
});

const GOLDEN_MOTES = buildParticles(14, 73, 8, 28, 12, 22, {
  blurMax: 7,
  minOpacity: 0.18,
  maxOpacity: 0.46,
  driftBias: -18,
});

const ULTRON_EMBERS = buildParticles(14, 109, 2, 5, 6.5, 13, {
  minOpacity: 0.24,
  maxOpacity: 0.64,
  driftBias: 54,
});

function SoftPetal({ size, variant }: { size: number; variant: number }) {
  const fills = ['#FFF5F8', '#FFD7E6', '#FFB8D2'];
  const fill = fills[variant % fills.length];
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path
        d="M14 2.5C9.5 6.8 5.2 12.2 6.8 19.2C7.9 24.2 11.8 25.8 14 23.8C16.2 25.8 20.1 24.2 21.2 19.2C22.8 12.2 18.5 6.8 14 2.5Z"
        fill={fill}
        fillOpacity="0.9"
      />
    </svg>
  );
}

export const ThemeBackdrop: React.FC<ThemeBackdropProps> = ({
  accentTone,
  isActive,
  reducedMotion,
}) => {
  const activeTheme = ACCENT_TONE_STYLES[accentTone] ?? ACCENT_TONE_STYLES.ultron;
  const isLight = activeTheme.scheme === 'light';

  const isSakura = accentTone === 'sakura';
  const isBotanical = accentTone === 'botanical';
  const isGolden = accentTone === 'diner';
  const isDarkTheme = !isSakura && !isBotanical && !isGolden;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0 select-none"
    >
      {/* 1. SAKURA PETALS — Full-bleed Leica macro cherry blossom photography */}
      {isSakura && (
        <>
          <img
            src={sakuraArtUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover object-center scale-[1.03] transition-opacity duration-500"
            style={{ opacity: 0.92 }}
          />
          {/* Luminous porcelain scrim preserving airy high-key contrast for frosted glass */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 68% 62% at 46% 48%, rgba(255,248,251,0.52) 0%, rgba(249,214,228,0.28) 54%, rgba(226,158,186,0.34) 100%)',
            }}
          />
          {SAKURA_PETALS.map((p) => (
            <div
              key={p.id}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: p.left,
                      top: `${p.staticTop}%`,
                      opacity: p.opacity * 0.6,
                      filter: `blur(${p.blur}px)`,
                      transform: `rotate(${p.staticRotate}deg)`,
                    }
                  : ({
                      position: 'absolute',
                      left: p.left,
                      top: '-6%',
                      filter: `blur(${p.blur}px)`,
                      '--p-sway': `${p.sway}px`,
                      '--p-drift': `${p.drift}px`,
                      '--p-opacity': p.opacity,
                      animation: `moshi-petal-fall ${p.duration}s ease-in-out ${p.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            >
              <SoftPetal size={p.size} variant={p.variant} />
            </div>
          ))}
        </>
      )}

      {/* 2. EMERALD LEAF — Sunlit botanical conservatory mist & warm dappled sunbeams */}
      {isBotanical && (
        <>
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 75% 65% at 24% 16%, rgba(248,255,240,0.92) 0%, transparent 62%), radial-gradient(ellipse 68% 58% at 88% 82%, rgba(16,120,88,0.38) 0%, transparent 65%), radial-gradient(ellipse 58% 54% at 14% 88%, rgba(52,168,122,0.28) 0%, transparent 64%), linear-gradient(142deg, #e7f6ee 0%, #c1e6d4 46%, #74b89c 100%)',
            }}
          />
          {/* Soft diagonal glasshouse sunlight shafts */}
          <div
            className="absolute inset-0 opacity-65"
            style={{
              background:
                'linear-gradient(122deg, rgba(255,255,238,0.68) 0%, transparent 28%, rgba(255,255,238,0.28) 44%, transparent 62%, rgba(226,255,242,0.24) 80%, transparent 100%)',
            }}
          />
          {BOTANICAL_MOTES.map((m) => (
            <div
              key={m.id}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: m.left,
                      top: `${m.staticTop}%`,
                      width: `${m.size}px`,
                      height: `${m.size}px`,
                      borderRadius: '999px',
                      background:
                        m.variant === 0
                          ? 'radial-gradient(circle, rgba(255,255,240,0.9) 0%, rgba(167,243,208,0.28) 65%, transparent 100%)'
                          : 'radial-gradient(circle, rgba(16,185,129,0.28) 0%, transparent 72%)',
                      filter: `blur(${m.blur}px)`,
                      opacity: m.opacity,
                    }
                  : ({
                      position: 'absolute',
                      left: m.left,
                      top: `${m.staticTop}%`,
                      width: `${m.size}px`,
                      height: `${m.size}px`,
                      borderRadius: '999px',
                      background:
                        m.variant === 0
                          ? 'radial-gradient(circle, rgba(255,255,240,0.92) 0%, rgba(167,243,208,0.28) 65%, transparent 100%)'
                          : 'radial-gradient(circle, rgba(16,185,129,0.32) 0%, transparent 72%)',
                      filter: `blur(${m.blur}px)`,
                      '--p-drift': `${m.drift}px`,
                      '--p-opacity': m.opacity,
                      animation: `moshi-mote-float ${m.duration}s ease-in-out ${m.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            />
          ))}
        </>
      )}

      {/* 3. GOLDEN FEAST — Warm golden-hour fluted crystal & silk editorial backdrop */}
      {isGolden && (
        <>
          <img
            src={goldenArtUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover object-center scale-[1.06] blur-[2px] transition-opacity duration-500"
            style={{ opacity: 0.94 }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 72% 64% at 48% 42%, rgba(255,250,234,0.48) 0%, rgba(253,230,168,0.24) 56%, rgba(202,138,4,0.28) 100%)',
            }}
          />
          {GOLDEN_MOTES.map((m) => (
            <div
              key={m.id}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: m.left,
                      top: `${m.staticTop}%`,
                      width: `${m.size}px`,
                      height: `${m.size}px`,
                      borderRadius: '999px',
                      background:
                        'radial-gradient(circle, rgba(255,252,232,0.92) 0%, rgba(251,191,36,0.28) 65%, transparent 100%)',
                      filter: `blur(${m.blur}px)`,
                      opacity: m.opacity,
                    }
                  : ({
                      position: 'absolute',
                      left: m.left,
                      top: `${m.staticTop}%`,
                      width: `${m.size}px`,
                      height: `${m.size}px`,
                      borderRadius: '999px',
                      background:
                        'radial-gradient(circle, rgba(255,252,232,0.92) 0%, rgba(251,191,36,0.28) 65%, transparent 100%)',
                      filter: `blur(${m.blur}px)`,
                      '--p-drift': `${m.drift}px`,
                      '--p-opacity': m.opacity,
                      animation: `moshi-mote-float ${m.duration}s ease-in-out ${m.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            />
          ))}
        </>
      )}

      {/* 4. ULTRON PRIME & DARK THEMES — Cinematic obsidian volumetric mist + crimson horizon */}
      {isDarkTheme && (
        <>
          <img
            src={ultronArtUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover object-center scale-[1.12] blur-[9px] transition-opacity duration-500"
            style={{ opacity: 0.9 }}
          />
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 68% 58% at 50% 46%, ${activeTheme.primaryHex}22 0%, rgba(10,12,18,0.52) 52%, rgba(6,7,11,0.84) 100%)`,
            }}
          />
          {ULTRON_EMBERS.map((p) => (
            <div
              key={p.id}
              style={
                reducedMotion
                  ? {
                      position: 'absolute',
                      left: p.left,
                      top: `${p.staticTop}%`,
                      width: `${Math.max(2, p.size)}px`,
                      height: `${Math.max(2, p.size)}px`,
                      borderRadius: '999px',
                      opacity: p.opacity * 0.45,
                      background: activeTheme.energyHex,
                      boxShadow: `0 0 10px ${activeTheme.primaryHex}`,
                    }
                  : ({
                      position: 'absolute',
                      left: p.left,
                      bottom: '-4%',
                      width: `${Math.max(2, p.size)}px`,
                      height: `${Math.max(2, p.size)}px`,
                      borderRadius: '999px',
                      background: activeTheme.energyHex,
                      boxShadow: `0 0 12px ${activeTheme.primaryHex}`,
                      '--p-drift': `${p.drift}px`,
                      '--p-opacity': p.opacity,
                      animation: `moshi-ultron-spark ${p.duration}s linear ${p.delay}s infinite`,
                      willChange: 'transform, opacity',
                    } as React.CSSProperties)
              }
            />
          ))}
        </>
      )}

      {/* Subtle reactive breathing aura synced to live mic/speaking state */}
      <div
        className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[680px] h-[680px] rounded-full blur-3xl transition-opacity duration-500 ${
          isActive ? 'opacity-90' : 'opacity-45'
        }`}
        style={{
          background: isLight
            ? `radial-gradient(circle, rgba(255,255,255,0.58) 0%, ${activeTheme.energyHex}28 40%, transparent 72%)`
            : `radial-gradient(circle, ${activeTheme.primaryHex}2C 0%, ${activeTheme.secondaryHex}14 44%, transparent 72%)`,
        }}
      />
    </div>
  );
};

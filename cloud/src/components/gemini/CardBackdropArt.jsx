import React, { useId } from 'react';
import { cn } from '../../lib/cn.js';

/**
 * Pure-SVG background artwork clipped inside Gemini tonal cards.
 * Uses the official 4-color Gemini spark palette (#4285F4, #34A853, #FBBC04, #EA4335)
 * softly masked behind foreground ink so copy stays effortlessly readable.
 */
export function CardBackdropArt({ variant = 'pqc', active = false, className }) {
  const uid = useId().replace(/:/g, '');
  const gradMain = `vga-${uid}-m`;
  const gradGlow = `vga-${uid}-g`;

  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none select-none absolute inset-0 overflow-hidden rounded-[inherit]',
        className
      )}
    >
      {/* Subtle clipped ambient gradient bloom anchored top-right */}
      <svg
        viewBox="0 0 360 240"
        preserveAspectRatio="xMaxYMin slice"
        className={cn(
          'absolute inset-0 h-full w-full transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none motion-reduce:transform-none',
          active
            ? 'opacity-95 scale-[1.03]'
            : 'opacity-72 dark:opacity-82 group-hover:opacity-100 group-hover:scale-[1.03]'
        )}
      >
        <defs>
          <radialGradient id={gradGlow} cx="84%" cy="18%" r="68%">
            <stop offset="0%" stopColor="#4285f4" stopOpacity="0.28" />
            <stop offset="42%" stopColor="#34a853" stopOpacity="0.14" />
            <stop offset="75%" stopColor="#fbbc04" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#ea4335" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={gradMain} x1="100%" y1="0%" x2="10%" y2="100%">
            <stop offset="0%" stopColor="#4285f4" stopOpacity="0.72" />
            <stop offset="38%" stopColor="#34a853" stopOpacity="0.52" />
            <stop offset="72%" stopColor="#fbbc04" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#ea4335" stopOpacity="0.24" />
          </linearGradient>
        </defs>

        <rect width="360" height="240" fill={`url(#${gradGlow})`} />

        {variant === 'pqc' && (
          <g fill="none" stroke={`url(#${gradMain})`} strokeWidth="1.2">
            <circle cx="305" cy="46" r="44" />
            <circle cx="305" cy="46" r="78" strokeOpacity="0.75" />
            <circle cx="305" cy="46" r="114" strokeOpacity="0.5" />
            <circle cx="305" cy="46" r="152" strokeOpacity="0.26" />
            <path d="M225 46 L305 -34 L385 46 L305 126 Z" strokeOpacity="0.55" />
            <path d="M255 46 L305 -4 L355 46 L305 96 Z" strokeOpacity="0.7" />
          </g>
        )}

        {variant === 'ast' && (
          <g fill="none" stroke={`url(#${gradMain})`} strokeWidth="1.25">
            <path d="M332 16 C295 40, 270 52, 232 94" strokeOpacity="0.6" />
            <path d="M332 16 C285 68, 290 96, 260 156" strokeOpacity="0.5" />
            <path d="M294 42 C258 44, 230 34, 196 52" strokeOpacity="0.45" />
            <path d="M276 88 C236 106, 210 120, 178 112" strokeOpacity="0.35" />
            <circle cx="332" cy="16" r="6" fill="#4285f4" fillOpacity="0.42" />
            <circle cx="294" cy="42" r="5" fill="#34a853" fillOpacity="0.38" />
            <circle cx="232" cy="94" r="7" fill="#fbbc04" fillOpacity="0.34" />
            <circle cx="260" cy="156" r="5" fill="#ea4335" fillOpacity="0.3" />
            <circle cx="196" cy="52" r="4" fill="#4285f4" fillOpacity="0.28" />
          </g>
        )}

        {variant === 'tui' && (
          <g>
            {[24, 42, 60, 78, 96, 114, 132].map((y, i) => (
              <rect
                key={y}
                x={208 + (i % 3) * 18}
                y={y}
                width={126 - i * 8}
                height="4"
                rx="2"
                fill={`url(#${gradMain})`}
                fillOpacity={0.44 - i * 0.05}
              />
            ))}
            {[0, 1, 2, 3, 4].map((col) => (
              <rect
                key={col}
                x={252 + col * 20}
                y={16}
                width="3"
                height={150 - col * 14}
                rx="1.5"
                fill="#4285f4"
                fillOpacity={0.14}
              />
            ))}
          </g>
        )}

        {variant === 'speed' && (
          <g fill="none" stroke={`url(#${gradMain})`} strokeWidth="1.4">
            <path d="M180 120 Q235 30 300 58 T370 20" />
            <path d="M180 148 Q242 54 306 82 T370 46" strokeOpacity="0.55" />
            <path d="M180 176 Q248 80 312 108 T370 72" strokeOpacity="0.3" />
          </g>
        )}

        {variant === 'precision' && (
          <g fill="none" stroke={`url(#${gradMain})`} strokeWidth="1.2">
            <circle cx="304" cy="52" r="24" />
            <circle cx="304" cy="52" r="52" strokeOpacity="0.72" />
            <circle cx="304" cy="52" r="82" strokeOpacity="0.46" />
            <circle cx="304" cy="52" r="114" strokeOpacity="0.24" />
            <line x1="205" y1="52" x2="360" y2="52" strokeOpacity="0.32" />
            <line x1="304" y1="0" x2="304" y2="152" strokeOpacity="0.32" />
          </g>
        )}

        {variant === 'local' && (
          <g fill="none" stroke={`url(#${gradMain})`} strokeWidth="1.1">
            {[0, 1, 2, 3, 4].map((i) => (
              <path
                key={i}
                d={`M${200 + i * 24} 0 L${360} ${96 - i * 12}`}
                strokeOpacity={0.22 + i * 0.1}
              />
            ))}
            {[0, 1, 2, 3, 4].map((i) => (
              <path
                key={`b-${i}`}
                d={`M${210 + i * 26} 160 L${360} ${42 + i * 18}`}
                strokeOpacity={0.18 + i * 0.08}
              />
            ))}
          </g>
        )}

        {variant === 'features' && (
          <g fill="none" stroke={`url(#${gradMain})`} strokeWidth="1.3">
            {[0, 1, 2, 3, 4].map((i) => (
              <path
                key={i}
                d={`M150 ${48 + i * 24} C215 ${10 + i * 18}, 280 ${106 + i * 12}, 370 ${26 + i * 18}`}
                strokeOpacity={0.58 - i * 0.09}
              />
            ))}
          </g>
        )}

        {variant === 'docs' && (
          <g>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <rect
                key={i}
                x={216}
                y={22 + i * 20}
                width={i % 2 === 0 ? 124 : 92}
                height="6"
                rx="3"
                fill={`url(#${gradMain})`}
                fillOpacity={0.42 - i * 0.05}
              />
            ))}
            <rect
              x="196"
              y="18"
              width="4"
              height="120"
              rx="2"
              fill="#4285f4"
              fillOpacity="0.34"
            />
          </g>
        )}

        {variant === 'pricing' && (
          <g>
            <rect x="210" y="96" width="38" height="100" rx="10" fill={`url(#${gradMain})`} fillOpacity="0.18" />
            <rect x="258" y="60" width="38" height="136" rx="10" fill={`url(#${gradMain})`} fillOpacity="0.28" />
            <rect x="306" y="24" width="38" height="172" rx="10" fill={`url(#${gradMain})`} fillOpacity="0.4" />
          </g>
        )}
      </svg>

      {/* Soft readability scrim so text in bottom-left always maintains crisp contrast */}
      <div className="absolute inset-0 bg-gradient-to-tr from-surface-low/95 via-surface-low/58 to-transparent" />
    </div>
  );
}

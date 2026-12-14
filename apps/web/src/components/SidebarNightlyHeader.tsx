"use client";

import { useId } from "react";

const NIGHTLY_STARS: ReadonlyArray<{
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly opacity: number;
}> = [
  { cx: 14, cy: 10, r: 0.6, opacity: 0.85 },
  { cx: 38, cy: 22, r: 0.4, opacity: 0.55 },
  { cx: 58, cy: 8, r: 0.5, opacity: 0.7 },
  { cx: 84, cy: 16, r: 0.4, opacity: 0.5 },
  { cx: 104, cy: 7, r: 0.6, opacity: 0.8 },
  { cx: 126, cy: 20, r: 0.4, opacity: 0.55 },
  { cx: 148, cy: 11, r: 0.5, opacity: 0.7 },
  { cx: 170, cy: 24, r: 0.4, opacity: 0.5 },
  { cx: 192, cy: 9, r: 0.6, opacity: 0.8 },
  { cx: 214, cy: 18, r: 0.4, opacity: 0.55 },
  { cx: 236, cy: 8, r: 0.5, opacity: 0.7 },
  { cx: 258, cy: 20, r: 0.45, opacity: 0.6 },
  { cx: 278, cy: 11, r: 0.55, opacity: 0.75 },
  { cx: 26, cy: 34, r: 0.4, opacity: 0.45 },
  { cx: 118, cy: 34, r: 0.4, opacity: 0.45 },
  { cx: 202, cy: 32, r: 0.4, opacity: 0.5 },
  { cx: 268, cy: 34, r: 0.4, opacity: 0.45 },
];

const NIGHTLY_SPARKLES: ReadonlyArray<{ readonly x: number; readonly y: number }> = [
  { x: 70, y: 28 },
  { x: 160, y: 36 },
  { x: 246, y: 26 },
];

function T3Wordmark({ className }: { readonly className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="15.5309 37 94.3941 56.96"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M33.4509 93V47.56H15.5309V37H64.3309V47.56H46.4109V93H33.4509ZM86.7253 93.96C82.832 93.96 78.9653 93.4533 75.1253 92.44C71.2853 91.3733 68.032 89.88 65.3653 87.96L70.4053 78.04C72.5386 79.5867 75.0186 80.8133 77.8453 81.72C80.672 82.6267 83.5253 83.08 86.4053 83.08C89.6586 83.08 92.2186 82.44 94.0853 81.16C95.952 79.88 96.8853 78.12 96.8853 75.88C96.8853 73.7467 96.0586 72.0667 94.4053 70.84C92.752 69.6133 90.0853 69 86.4053 69H80.4853V60.44L96.0853 42.76L97.5253 47.4H68.1653V37H107.365V45.4L91.8453 63.08L85.2853 59.32H89.0453C95.9253 59.32 101.125 60.8667 104.645 63.96C108.165 67.0533 109.925 71.0267 109.925 75.88C109.925 79.0267 109.099 81.9867 107.445 84.76C105.792 87.48 103.259 89.6933 99.8453 91.4C96.432 93.1067 92.0586 93.96 86.7253 93.96Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function SidebarNightlyBackdrop() {
  const idPrefix = useId().replaceAll(":", "");
  const skyId = `${idPrefix}-stage-night-sky`;
  const glowId = `${idPrefix}-stage-night-glow`;
  const cloudId = `${idPrefix}-stage-night-cloud`;
  const softId = `${idPrefix}-stage-night-soft`;
  const starsId = `${idPrefix}-stage-night-stars`;
  const glowsId = `${idPrefix}-stage-night-glows`;

  return (
    <div
      aria-hidden="true"
      className="vault-nightly-backdrop pointer-events-none absolute inset-x-0 top-0 z-0 h-20 overflow-hidden select-none"
    >
      <svg
        data-stage-art="nightly"
        className="h-full w-full"
        fill="none"
        preserveAspectRatio="xMinYMin slice"
        viewBox="0 0 8192 96"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient
            id={skyId}
            x1="24"
            y1="0"
            x2="264"
            y2="96"
            gradientUnits="userSpaceOnUse"
            spreadMethod="reflect"
          >
            <stop style={{ stopColor: "var(--stage-night-bottom)" }} />
            <stop offset="0.5" style={{ stopColor: "var(--stage-night-mid)" }} />
            <stop offset="1" style={{ stopColor: "var(--stage-night-top)" }} />
          </linearGradient>
          <radialGradient
            id={glowId}
            cx="0"
            cy="0"
            r="1"
            gradientTransform="translate(216 18) rotate(137) scale(120 84)"
            gradientUnits="userSpaceOnUse"
          >
            <stop style={{ stopColor: "var(--stage-night-glow-highlight)" }} stopOpacity="0.4" />
            <stop
              offset="0.5"
              style={{ stopColor: "var(--stage-night-glow-secondary)" }}
              stopOpacity="0.16"
            />
            <stop offset="1" style={{ stopColor: "var(--stage-night-bottom)" }} stopOpacity="0" />
          </radialGradient>
          <linearGradient
            id={cloudId}
            x1="0"
            y1="60"
            x2="288"
            y2="96"
            gradientUnits="userSpaceOnUse"
          >
            <stop style={{ stopColor: "var(--stage-night-highlight)" }} stopOpacity="0.5" />
            <stop
              offset="0.52"
              style={{ stopColor: "var(--stage-night-secondary)" }}
              stopOpacity="0.62"
            />
            <stop
              offset="1"
              style={{ stopColor: "var(--stage-night-tertiary)" }}
              stopOpacity="0.5"
            />
          </linearGradient>
          <filter id={softId} x="-24" y="-24" width="336" height="144" filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          <pattern id={starsId} width="288" height="96" patternUnits="userSpaceOnUse">
            <g style={{ fill: "var(--stage-night-line)" }}>
              {NIGHTLY_STARS.map((star) => (
                <circle
                  key={`${star.cx}-${star.cy}`}
                  cx={star.cx}
                  cy={star.cy}
                  r={star.r}
                  fillOpacity={star.opacity}
                />
              ))}
            </g>
            <g
              style={{ stroke: "var(--stage-night-sparkle)" }}
              strokeLinecap="round"
              strokeOpacity="0.7"
              strokeWidth="0.6"
            >
              {NIGHTLY_SPARKLES.map((sparkle) => (
                <g key={`${sparkle.x}-${sparkle.y}`}>
                  <path d={`M${sparkle.x - 1.5} ${sparkle.y}H${sparkle.x + 1.5}`} />
                  <path d={`M${sparkle.x} ${sparkle.y - 1.5}V${sparkle.y + 1.5}`} />
                </g>
              ))}
            </g>
          </pattern>
          <pattern id={glowsId} width="640" height="96" patternUnits="userSpaceOnUse">
            <rect width="640" height="96" fill={`url(#${glowId})`} />
          </pattern>
        </defs>

        <rect width="100%" height="96" fill={`url(#${skyId})`} />
        <rect width="100%" height="96" fill={`url(#${glowsId})`} />
        <rect width="100%" height="96" fill={`url(#${starsId})`} />

        <g filter={`url(#${softId})`}>
          <path
            d="M-12 88C-12 74 0 63 14 63C18 50 30 41 44 41C58 41 70 49 74 62C79 57 86 54 94 54C110 54 123 66 124 82C132 83 138 88 141 96H-12V88Z"
            fill={`url(#${cloudId})`}
          />
        </g>
        <g filter={`url(#${softId})`}>
          <path
            d="M150 96C151 84 161 75 173 75C176 64 186 57 198 57C210 57 220 64 223 75C231 75 238 80 241 87C250 87 257 91 260 96H150Z"
            fill={`url(#${cloudId})`}
            fillOpacity="0.8"
          />
        </g>
      </svg>
    </div>
  );
}

export function SidebarBrandMark() {
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1.5 text-sm font-medium tracking-tight text-white">
      <T3Wordmark className="h-[1cap] w-auto shrink-0" />
      <span className="sr-only">T3</span>
      <span className="truncate font-normal text-white/75">Obsidian</span>
    </span>
  );
}

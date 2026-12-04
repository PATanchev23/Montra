import { useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { cn } from '../../lib/cn';

/*
 * MAI's presence, as on the phone: columns of ink dots that stand tallest and
 * darkest just left of centre and fade outwards, like a waveform seen through
 * the dashboard's horizon. They breathe while MAI waits, a wave runs through
 * them while it reads the figures, and they flutter while it answers. They rise
 * as the panel opens, and fold into a thin band once a conversation starts,
 * where the middle dots keep speaking for it. With reduced motion they stand
 * still at their resting shape; while the figures cannot be reached they rest
 * low and faint.
 *
 * Drawn on one SVG whose paths are rewritten each frame outside React, so the
 * conversation never re-renders for it.
 */

/** What MAI is doing: waiting, reading the figures, answering, or out of reach. */
export type MaiMood = 'idle' | 'thinking' | 'speaking' | 'offline';

const COLS = 17;
/** Dots above (and below) a column's middle dot at full height. */
const HALF = 4;
/** The open height and the folded band's. */
const TALL = 168;
const BAND = 40;
const GAP = 20;
const WIDTH = GAP * (COLS - 1) + 24;
/** How long the moods take to blend into each other, and the fold to close (seconds). */
const BLEND_S = 0.45;
const FOLD_S = 0.52;
const RISE_S = 0.6;

/** The waveform's resting outline across the columns: uneven, tallest just left of centre. */
const OUTLINE = [1, 2, 1, 3, 4, 6, 7, 9, 6, 8, 5, 5, 4, 3, 1, 2, 1].map((n) => n / 9);

const MOODS: MaiMood[] = ['idle', 'thinking', 'speaking', 'offline'];

/** Ease in and out, cubic. */
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/** One column's dots, as a single path, for the moment `t` and the state blend. */
function columnPath(
  col: number,
  t: number,
  w: Record<MaiMood, number>,
  folded: number,
  rise: number,
  still: boolean,
) {
  const tau = Math.PI * 2;
  const centre = 1 - Math.abs(col - (COLS - 1) / 2) / ((COLS - 1) / 2);
  const size = 4 + 4 * centre;
  const x = 12 + col * GAP;
  const breathe = 0.78 + 0.22 * Math.sin((tau * t) / 5 + col * 0.55);
  const wave = 0.3 + 0.7 * Math.max(0, Math.sin((tau * t) / 1.5 - col * 0.48));
  const flutter = 0.62 + 0.38 * Math.sin((tau * t) / 0.6 + col * 1.9);
  const level = still
    ? 1 - 0.55 * w.offline
    : w.idle * breathe + w.thinking * wave + w.speaking * flutter + w.offline * 0.45;
  // How many dots this column lights, out from its middle one.
  const lit = OUTLINE[col]! * level * (HALF - (HALF - 1) * folded) * rise;
  const spacing = GAP - (GAP - 9) * folded;
  const height = TALL + (BAND - TALL) * folded;
  // Every other column sits half a step lower, as dot screens do; flat when folded.
  const offset = col % 2 === 1 ? (spacing / 2) * (1 - folded) : 0;
  let d = '';
  for (let k = -HALF; k <= HALF; k++) {
    const reach = Math.abs(k);
    // The middle dot always shows, swelling with the level, so the folded band still moves.
    const on =
      reach === 0
        ? (0.55 + 0.45 * Math.min(1, level)) * rise
        : Math.min(1, Math.max(0, lit - reach + 1));
    if (on < 0.05) continue;
    const r = (size / 2) * (0.45 + 0.55 * on);
    const y = height / 2 + k * spacing + offset;
    d += `M${(x - r).toFixed(2)},${y.toFixed(2)}a${r.toFixed(2)},${r.toFixed(2)} 0 1,0 ${(2 * r).toFixed(2)},0a${r.toFixed(2)},${r.toFixed(2)} 0 1,0 ${(-2 * r).toFixed(2)},0`;
  }
  return d || 'M0,0';
}

export function MaiDots({
  mood,
  folded,
  className,
}: {
  mood: MaiMood;
  /** A conversation is on: a thin band at the top. */
  folded: boolean;
  className?: string;
}) {
  const still = useReducedMotion() === true;
  const frame = useRef<HTMLDivElement>(null);
  const paths = useRef<(SVGPathElement | null)[]>([]);
  // The latest wishes, read by the drawing loop without restarting it.
  const target = useRef({ mood, folded });
  useEffect(() => {
    target.current = { mood, folded };
  }, [mood, folded]);
  // Moving, the loop reads each change itself; standing still, it draws again only on one.
  const redraw = still ? `${mood}-${folded}` : '';

  useEffect(() => {
    const weights: Record<MaiMood, number> = { idle: 0, thinking: 0, speaking: 0, offline: 0 };
    weights[target.current.mood] = 1;
    let fold = target.current.folded ? 1 : 0;
    let foldFrom = fold;
    let foldAt = 0;
    let lastFolded = target.current.folded;
    const start = performance.now();
    let last = start;
    let raf = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;
      const want = target.current;

      // Each mood moves towards its share at a steady pace.
      for (const key of MOODS) {
        const goal = key === want.mood ? 1 : 0;
        const step = still ? 1 : dt / BLEND_S;
        weights[key] += Math.max(-step, Math.min(step, goal - weights[key]));
      }
      if (want.folded !== lastFolded) {
        lastFolded = want.folded;
        foldFrom = fold;
        foldAt = t;
      }
      const progress = still ? 1 : Math.min(1, (t - foldAt) / FOLD_S);
      fold = foldFrom + ((want.folded ? 1 : 0) - foldFrom) * ease(progress);
      const rise = still ? 1 : ease(Math.min(1, t / RISE_S));

      const height = TALL + (BAND - TALL) * fold;
      if (frame.current) frame.current.style.height = `${height}px`;
      paths.current.forEach((path, col) =>
        path?.setAttribute('d', columnPath(col, still ? 0 : t, weights, fold, rise, still)),
      );
      if (!still || progress < 1) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [still, redraw]);

  return (
    <div
      ref={frame}
      aria-hidden
      className={cn('pointer-events-none flex shrink-0 justify-center overflow-hidden', className)}
      style={{ height: folded ? BAND : TALL }}
    >
      <svg
        width={WIDTH}
        height={TALL}
        viewBox={`0 0 ${WIDTH} ${TALL}`}
        className="max-w-full shrink-0 text-ink"
      >
        {OUTLINE.map((_, col) => {
          const centre = 1 - Math.abs(col - (COLS - 1) / 2) / ((COLS - 1) / 2);
          return (
            <path
              key={col}
              ref={(el) => {
                paths.current[col] = el;
              }}
              d="M0,0"
              fill="currentColor"
              fillOpacity={0.22 + 0.78 * centre}
            />
          );
        })}
      </svg>
    </div>
  );
}

/**
 * MAI's orb, small: an ink disc with a few of its waveform's columns in the
 * page's colour, as the phone draws it at Home's edge. The top bar's way in.
 */
export function MaiOrb({ size = 22, className }: { size?: number; className?: string }) {
  // Five columns of 1, 3, 5, 3 and 1 dots, centred.
  const columns = [1, 3, 5, 3, 1];
  const dot = 2;
  const gap = 1.25;
  const step = dot + gap;
  const left = 11 - (step * (columns.length - 1)) / 2;
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 22 22"
      className={cn('shrink-0', className)}
    >
      <circle cx={11} cy={11} r={11} className="fill-ink" />
      {columns.map((count, c) =>
        Array.from({ length: count }, (_, k) => (
          <circle
            key={`${c}-${k}`}
            cx={left + c * step}
            cy={11 + (k - (count - 1) / 2) * step}
            r={dot / 2}
            className="fill-canvas"
            fillOpacity={c === 2 && k === 2 ? 1 : 0.85}
          />
        )),
      )}
    </svg>
  );
}

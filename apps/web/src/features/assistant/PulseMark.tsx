import { motion, useReducedMotion, type Transition } from 'motion/react';
import { cn } from '../../lib/cn';

/**
 * Ask Montra's presence: four capsules from the capsule chart, centred on one
 * line like a voice's waveform, so it never reads as a chart (or as the Cash
 * flow icon beside it in the tab bar).
 *
 *   idle       each capsule breathes on its own slow cycle, out of step
 *   listening  every keystroke nudges them, then they settle
 *   thinking   a wave runs through them while the figures are read
 *   speaking   a quicker, shallower flutter while the answer streams in
 *   offline    lowered and still
 *
 * With reduced motion they stand still at their resting heights.
 */
export type PulseMood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'offline';

const SIZES = {
  sm: { height: 16, width: 3, gap: 2 },
  md: { height: 22, width: 4, gap: 2.5 },
  lg: { height: 48, width: 9, gap: 6 },
} as const;

/** Resting heights, as a share of the mark's height: an uneven waveform, tallest inside. */
const REST = [0.46, 1, 0.72, 0.58];

/** A cheap, stable pseudo-random value in [0, 1) for a beat and a capsule. */
function noise(beat: number, index: number) {
  const x = Math.sin(beat * 12.9898 + index * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function PulseMark({
  mood = 'idle',
  beat = 0,
  size = 'md',
  className,
}: {
  mood?: PulseMood;
  /** Changes on every keystroke while listening. */
  beat?: number;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const { height, width, gap } = SIZES[size];
  const floor = width; // A capsule is never shorter than it is wide.

  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center', className)}
      style={{ height, gap }}
    >
      {REST.map((rest, i) => {
        const full = Math.max(floor, rest * height);
        let animate: { height: number | number[]; opacity?: number };
        let transition: Transition;

        if (reduceMotion) {
          animate = { height: mood === 'offline' ? Math.max(floor, full * 0.45) : full };
          transition = { duration: 0 };
        } else if (mood === 'thinking') {
          animate = { height: [floor, height, floor] };
          transition = {
            duration: 0.95,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: i * 0.13,
          };
        } else if (mood === 'speaking') {
          const lo = Math.max(floor, full * 0.55);
          animate = { height: [lo, full, Math.max(floor, full * 0.72), full * 0.95, lo] };
          transition = { duration: 1 + i * 0.12, repeat: Infinity, ease: 'easeInOut' };
        } else if (mood === 'listening') {
          // A nudge from the keystroke, then back to rest.
          const bump = Math.max(floor, Math.min(height, full * (0.7 + noise(beat, i) * 0.6)));
          animate = { height: [bump, full] };
          transition = { duration: 0.42, ease: [0.22, 1, 0.36, 1] };
        } else if (mood === 'offline') {
          animate = { height: Math.max(floor, full * 0.45), opacity: 0.45 };
          transition = { duration: 0.4 };
        } else {
          animate = { height: [full * 0.8, full, full * 0.8], opacity: 1 };
          transition = {
            duration: 2.6 + i * 0.37,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: i * 0.21,
          };
        }

        return (
          <motion.span
            key={i}
            className="block rounded-full bg-chart-1"
            style={{ width }}
            initial={false}
            animate={animate}
            transition={transition}
          />
        );
      })}
    </span>
  );
}

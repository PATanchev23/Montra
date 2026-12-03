import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedProps } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { useColors } from '../theme';
import { CategoryTile } from './CategoryTile';
import { useReveal } from './charts';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** A category's face inside a ring that fills as its budget is used; red once past the limit. */
export function CategoryRing({
  category,
  value,
  limit,
  size = 56,
  delay = 0,
}: {
  category: string;
  value: number;
  limit: number;
  size?: number;
  delay?: number;
}) {
  const c = useColors();
  const stroke = 3;
  const r = (size - stroke) / 2;
  const around = 2 * Math.PI * r;
  const share = limit > 0 ? Math.min(value / limit, 1) : 0;
  const reveal = useReveal(delay, 800);
  const fill = useAnimatedProps(() => ({
    strokeDashoffset: around * (1 - share * reveal.value),
  }));
  return (
    <View
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={c.chartTrack}
          strokeWidth={stroke}
        />
        {share > 0 && (
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={value > limit ? c.negative : c.ink}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${around} ${around}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            animatedProps={fill}
          />
        )}
      </Svg>
      <CategoryTile category={category} size={size - 14} />
    </View>
  );
}

const DOTS = 37;

/** The month's budget as an arc of dots, lit as far as it is used; its reading sits inside. */
export function DotGauge({
  value,
  limit,
  label,
  children,
}: {
  value: number;
  limit: number;
  label: string;
  children: ReactNode;
}) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const size = Math.min(width, 300);
  const r = size / 2 - 8;
  const share = limit > 0 ? Math.min(value / limit, 1) : 0;
  const over = value > limit;
  // A little past a half circle, so the arc cups what it holds.
  const from = Math.PI * 1.1;
  const sweep = Math.PI * 1.2;
  return (
    <View
      style={{ alignItems: 'center' }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={label}
    >
      {size > 0 && (
        <View style={{ width: size, height: size * 0.68 }}>
          <Svg width={size} height={size * 0.68} style={{ position: 'absolute' }}>
            {Array.from({ length: DOTS }, (_, i) => {
              const u = i / (DOTS - 1);
              const angle = from - u * sweep;
              const lit = value > 0 && u <= share;
              return (
                <Circle
                  key={i}
                  cx={size / 2 + Math.cos(angle) * r}
                  cy={size / 2 - Math.sin(angle) * r}
                  r={lit ? 4.5 : 3}
                  fill={lit ? (over ? c.negative : c.ink) : c.lineStrong}
                />
              );
            })}
          </Svg>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 34 }}>
            {children}
          </View>
        </View>
      )}
    </View>
  );
}

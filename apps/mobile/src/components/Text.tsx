import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { tabular, type as scale, useColors } from '../theme';

type Variant = keyof typeof scale;
type Tone = 'ink' | 'ink2' | 'muted' | 'positive' | 'negative' | 'warning' | 'accentInk';

/** Text in Montra's scale and tones; figures and money set tabular. */
export function Text({
  variant = 'body',
  tone = 'ink',
  numeric,
  weight,
  align,
  style,
  ...props
}: TextProps & {
  variant?: Variant;
  tone?: Tone;
  /** Tabular lining figures: amounts, dates, counts. */
  numeric?: boolean;
  weight?: TextStyle['fontWeight'];
  align?: TextStyle['textAlign'];
}) {
  const c = useColors();
  return (
    <RNText
      {...props}
      style={[
        scale[variant],
        { color: c[tone] },
        numeric && tabular,
        weight && { fontWeight: weight },
        align && { textAlign: align },
        style,
      ]}
    />
  );
}

import { View } from 'react-native';
import { categoryLook } from '../theme/categories';
import { radius, useColors } from '../theme';
import { Glyph } from './Icon';

/**
 * A category's face, as on the website: its icon in the second ink on a quiet
 * tile. Colour stays with the money. Decoration; the name beside it speaks.
 */
export function CategoryTile({ category, size = 40 }: { category: string; size?: number }) {
  const c = useColors();
  const look = categoryLook(category);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: radius.pill,
        backgroundColor: c.sunken,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Glyph glyph={look.glyph} size={Math.round(size * 0.46)} color={c.ink2} />
    </View>
  );
}

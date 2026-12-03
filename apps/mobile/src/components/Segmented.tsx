import NativeSegmentedControl from '@react-native-segmented-control/segmented-control';
import * as Haptics from 'expo-haptics';
import type { ComponentType } from 'react';
import {
  Platform,
  StyleSheet,
  View,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { radius, touch, useColors } from '../theme';
import { Icon } from './Icon';
import { Press } from './Pressable';
import { Text } from './Text';

type NativeProps = {
  values: string[];
  selectedIndex: number;
  onChange: (event: NativeSyntheticEvent<{ selectedSegmentIndex: number }>) => void;
  style?: StyleProp<ViewStyle>;
  appearance?: 'light' | 'dark';
};

// The library's class typings predate React 19's JSX types; its props are as above.
const Control = NativeSegmentedControl as unknown as ComponentType<NativeProps>;

/** The platform's segmented control: UISegmentedControl on iOS, Material's on Android. */
export function Segmented({
  values,
  selected,
  onChange,
  style,
}: {
  values: string[];
  selected: number;
  onChange: (index: number) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  if (Platform.OS !== 'ios')
    return (
      <View
        accessibilityRole="radiogroup"
        style={[styles.group, { backgroundColor: c.hover }, style]}
      >
        {values.map((value, i) => {
          const on = i === selected;
          return (
            <Press
              key={value}
              haptic
              scaleTo={1}
              onPress={() => onChange(i)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.segment, on && { backgroundColor: c.selected }]}
            >
              {on && <Icon name="check" size={16} color={c.ink} />}
              <Text variant="subhead" weight="500" numberOfLines={1} style={{ flexShrink: 1 }}>
                {value}
              </Text>
            </Press>
          );
        })}
      </View>
    );
  return (
    <Control
      values={values}
      selectedIndex={selected}
      appearance={c.scheme}
      style={[{ minHeight: 34 }, style]}
      onChange={(e) => {
        Haptics.selectionAsync().catch(() => {});
        onChange(e.nativeEvent.selectedSegmentIndex);
      }}
    />
  );
}

const styles = StyleSheet.create({
  group: {
    flexDirection: 'row',
    minHeight: touch,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
    overflow: 'hidden',
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: radius.pill,
  },
});

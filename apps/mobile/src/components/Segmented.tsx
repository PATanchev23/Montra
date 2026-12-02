import NativeSegmentedControl from '@react-native-segmented-control/segmented-control';
import * as Haptics from 'expo-haptics';
import type { ComponentType } from 'react';
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from 'react-native';
import { useColors } from '../theme';

type NativeProps = {
  values: string[];
  selectedIndex: number;
  onChange: (event: NativeSyntheticEvent<{ selectedSegmentIndex: number }>) => void;
  style?: StyleProp<ViewStyle>;
  appearance?: 'light' | 'dark';
};

// The library's class typings predate React 19's JSX types; its props are as above.
const Control = NativeSegmentedControl as unknown as ComponentType<NativeProps>;

/** The platform's segmented control (UISegmentedControl on iOS), with a selection tick. */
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

import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';
import { useT } from '../../src/i18n';
import { usePushTaps } from '../../src/notifications/taps';
import { useColors } from '../../src/theme';

/** The platform's own tab bar: iOS's, Material's navigation bar on Android. Ink marks where you are. */
export default function TabsLayout() {
  const t = useT();
  const c = useColors();
  usePushTaps();
  return (
    <NativeTabs
      tintColor={c.accent}
      backgroundColor={Platform.OS === 'android' ? c.sunken : undefined}
      indicatorColor={c.hover}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>{t.tabs.home}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="transactions">
        <NativeTabs.Trigger.Label>{t.tabs.transactions}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'list.bullet.rectangle', selected: 'list.bullet.rectangle.fill' }}
          md="receipt_long"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="budgets">
        <NativeTabs.Trigger.Label>{t.tabs.budgets}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'chart.bar', selected: 'chart.bar.fill' }}
          md="bar_chart"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="cashflow">
        <NativeTabs.Trigger.Label>{t.tabs.cashFlow}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'chart.line.uptrend.xyaxis', selected: 'chart.line.uptrend.xyaxis' }}
          md="show_chart"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="ask">
        <NativeTabs.Trigger.Label>{t.tabs.ask}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'waveform', selected: 'waveform' }}
          md="graphic_eq"
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

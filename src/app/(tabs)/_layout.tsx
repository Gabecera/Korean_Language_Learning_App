import { NativeTabs } from 'expo-router/native-tabs';

import { useTheme } from '../../constants/colors';

// The tab bar: Home · Groups · Progress (native iOS tab bar; Liquid Glass on iOS 26).
// Other screens (review, add words, settings, a group's page…) open on top from the root stack.
export default function TabsLayout() {
  const c = useTheme();
  return (
    <NativeTabs tintColor={c.ink} labelStyle={{ color: c.textSecondary }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="groups">
        <NativeTabs.Trigger.Label>Groups</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'square.stack', selected: 'square.stack.fill' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="progress">
        <NativeTabs.Trigger.Label>Progress</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.bar', selected: 'chart.bar.fill' }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

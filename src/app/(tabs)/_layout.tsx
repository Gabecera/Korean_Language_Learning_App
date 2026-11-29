import { Slot } from 'expo-router';

// No tab bar yet: it comes back when the Groups, Practice and Progress tabs exist
// (components/app-tabs.tsx has the tab setup ready).
export default function TabsLayout() {
  return <Slot />;
}

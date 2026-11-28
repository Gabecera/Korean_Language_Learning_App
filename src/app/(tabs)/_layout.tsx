import AppTabs from '@/components/app-tabs';

// The bottom tabs (Home, Explore for now). Study screens like /review live
// outside this group, so the tab bar is hidden while you study.
export default function TabsLayout() {
  return <AppTabs />;
}

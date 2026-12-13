// The few react-native pieces src/lib touches. AppState starts 'active'; the harness can switch it.
const listeners = new Set();
export const AppState = {
  currentState: 'active',
  addEventListener(_type, fn) {
    listeners.add(fn);
    return { remove: () => listeners.delete(fn) };
  },
};
export function setAppState(state) {
  AppState.currentState = state;
  for (const fn of [...listeners]) fn(state);
}
export const Alert = { alert: (title) => console.log(`[sim] Alert: ${title}`), prompt: () => {} };
export const ActionSheetIOS = { showActionSheetWithOptions: () => {} };
export const Platform = { OS: 'ios', select: (o) => o.ios ?? o.default };

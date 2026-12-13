// Navigation does nothing in the simulator: the harness calls the screens' steps directly
export const router = { push() {}, replace() {}, back() {}, canGoBack: () => false, navigate() {} };

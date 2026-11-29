// Daily limits. A Settings screen will let you change these later.
export const NEW_PER_DAY = 15;       // new words introduced per day
export const REVIEWS_PER_DAY = 40;   // review cards per day

// A card due again within this window (a "Repeat" or a short learning step)
// comes back later in the same session instead of waiting for another day.
export const RELEARN_WINDOW_MS = 20 * 60 * 1000;

// Where "Email it" sends problem reports. Leave empty to only save reports on the phone.
// (Use a support address here before sharing the app, not a personal one.)
export const SUPPORT_EMAIL = '';

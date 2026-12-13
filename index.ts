// The app's entry. The bot-phone viewer's boot (development builds only, lib/viewer/boot.ts) runs before
// any other app code, so a bot's phone gets its database, clock and network guard from the very start.
import './src/lib/viewer/boot';
import 'expo-router/entry';

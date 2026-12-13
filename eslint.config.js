// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'supabase/*', 'scripts/sim/runs/*'], // runs/ = generated simulator bundles // supabase/ is Deno code for Supabase, not the app
  },
]);

// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'supabase/*', 'scripts/sim/runs/*'], // runs/ = generated simulator bundles // supabase/ is Deno code for Supabase, not the app
  },
  // One font everywhere (Pretendard): text goes through components/ui/text.tsx
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/ui/text.tsx'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{
          name: 'react-native',
          importNames: ['Text', 'TextInput'],
          message: "Use Text / TextInput from '@/components/ui/text' (Pretendard).",
        }],
      }],
    },
  },
]);

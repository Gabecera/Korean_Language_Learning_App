// Text contrast check for the theme (Glass Part 6a). Run: node scripts/contrast.mjs
// Reads src/constants/colors.ts and prints each text color's contrast on the page background and on
// a glass card, for light and dark. WCAG: 4.5 for small text, 3 for big text and icons.
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/constants/colors.ts', import.meta.url), 'utf8');
const block = (name) => src.slice(src.indexOf(`  ${name}: {`), src.indexOf('\n  },', src.indexOf(`  ${name}: {`)));
const token = (b, key) => b.match(new RegExp(`\\b${key}: '([^']+)'`))?.[1];

const parse = (s) => {
  if (s.startsWith('#')) return { rgb: [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)), a: 1 };
  const m = s.match(/rgba?\(([^)]+)\)/);
  const [r, g, b, a = '1'] = m[1].split(',').map((x) => x.trim());
  return { rgb: [+r, +g, +b], a: +a };
};
const over = (fg, bg) => fg.rgb.map((v, i) => Math.round(v * fg.a + bg[i] * (1 - fg.a)));
const lum = (rgb) => {
  const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

// [token, minimum]: text tokens need 4.5, icon / line tokens 3
const CHECKS = [['ink', 4.5], ['textSecondary', 4.5], ['muted', 4.5], ['goodText', 4.5], ['haeyoText', 4.5], ['milestoneText', 4.5], ['boostText', 4.5], ['boostLine', 3], ['missText', 4.5], ['missLine', 3], ['gradeC', 3], ['gradeB', 3], ['gradeA', 3], ['gradeAPlus', 3], ['amberText', 4.5], ['danger', 4.5], ['good', 3], ['amberLine', 3], ['milestone', 3], ['foe', 3], ['goalLine', 3], ['catchUpLine', 3], ['actHomework', 3], ['actReviews', 3], ['actCram', 3], ['actExtra', 3]];
let failed = 0;
for (const mode of ['light', 'dark']) {
  const b = block(mode);
  const page = parse(token(b, 'background')).rgb;
  const card = over(parse(token(b, 'glassFill')), page);
  console.log(`\n${mode}            page   glass card`);
  for (const [key, min] of CHECKS) {
    const v = token(b, key);
    if (!v) continue;
    const c = parse(v);
    const [p, g] = [ratio(over(c, page), page), ratio(over(c, card), card)];
    const bad = Math.min(p, g) < min;
    if (bad) failed++;
    console.log(`${key.padEnd(15)} ${p.toFixed(1).padStart(5)} ${g.toFixed(1).padStart(8)}   ${bad ? `✗ needs ${min}` : '✓'}`);
  }
}
console.log(failed ? `\n${failed} below the line` : '\nAll pass');
process.exitCode = failed ? 1 : 0;

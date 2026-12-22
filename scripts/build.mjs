import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const r = (...p) => path.join(root, ...p);

const common = { bundle: true, sourcemap: true, logLevel: 'warning' };
const jobs = [];

if (fs.existsSync(r('src/main/main.ts'))) {
  jobs.push(build({ ...common, entryPoints: [r('src/main/main.ts')], outfile: r('dist/main.js'), platform: 'node', format: 'cjs', target: 'node22', external: ['electron', 'koffi'] }));
}
if (fs.existsSync(r('src/preload/preload.ts'))) {
  jobs.push(build({ ...common, entryPoints: [r('src/preload/preload.ts')], outfile: r('dist/preload.js'), platform: 'node', format: 'cjs', target: 'node22', external: ['electron'] }));
}
jobs.push(
  build({
    ...common,
    entryPoints: [r('src/renderer/main.tsx')],
    outfile: r('dist/renderer/app.js'),
    platform: 'browser',
    format: 'iife',
    target: 'chrome130',
    jsx: 'automatic',
    jsxImportSource: 'preact',
  }),
);

await Promise.all(jobs);
fs.mkdirSync(r('dist/renderer'), { recursive: true });
for (const f of ['index.html', 'styles.css']) fs.copyFileSync(r('src/renderer', f), r('dist/renderer', f));

// フォントと記号はアプリに同梱する（ネットにつながっていなくても同じ見た目にする）
const FONTS = [
  ['Instrument Sans', '@fontsource/instrument-sans/files/instrument-sans-latin-400-normal.woff2', 400],
  ['Instrument Sans', '@fontsource/instrument-sans/files/instrument-sans-latin-500-normal.woff2', 500],
  ['Instrument Sans', '@fontsource/instrument-sans/files/instrument-sans-latin-600-normal.woff2', 600],
  ['Wix Madefor Display', '@fontsource/wix-madefor-display/files/wix-madefor-display-latin-600-normal.woff2', 600],
  ['Wix Madefor Display', '@fontsource/wix-madefor-display/files/wix-madefor-display-latin-700-normal.woff2', 700],
  ['Source Code Pro', '@fontsource/source-code-pro/files/source-code-pro-latin-400-normal.woff2', 400],
  ['Source Code Pro', '@fontsource/source-code-pro/files/source-code-pro-latin-500-normal.woff2', 500],
  ['Material Symbols Outlined', 'material-symbols/material-symbols-outlined.woff2', '100 700'],
];
fs.mkdirSync(r('dist/renderer/fonts'), { recursive: true });
const faces = FONTS.map(([family, file, weight]) => {
  const name = path.basename(file);
  fs.copyFileSync(r('node_modules', file), r('dist/renderer/fonts', name));
  return `@font-face { font-family: '${family}'; font-style: normal; font-weight: ${weight}; font-display: block; src: url('fonts/${name}') format('woff2'); }`;
});
fs.writeFileSync(r('dist/renderer/fonts.css'), faces.join('\n') + '\n');
console.log('build: ok');

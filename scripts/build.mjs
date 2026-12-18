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
console.log('build: ok');

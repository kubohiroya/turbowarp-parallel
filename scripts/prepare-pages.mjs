import {existsSync} from 'node:fs';
import console from 'node:console';
import {cp, mkdir, rm} from 'node:fs/promises';
import {URL, fileURLToPath} from 'node:url';
import {buildSamples, manifest} from './build-samples.mjs';

const root = new URL('../', import.meta.url);
const output = new URL('_site/', root);
await buildSamples({check: true});
await rm(output, {recursive: true, force: true});
await cp(new URL('docs/', root), output, {recursive: true});
await cp(new URL('dist/', root), new URL('dist/', output), {recursive: true});
await mkdir(new URL('samples/', output), {recursive: true});
for (const {name} of manifest.samples) {
  await cp(new URL(`samples/${name}.sb3`, root), new URL(`samples/${name}.sb3`, output));
}
// The standalone sample distribution omits tests and development dependencies.
const cases = new URL('tests/gpu-cases.mjs', root);
if (existsSync(cases)) {
  const {build} = await import('esbuild');
  await build({
    entryPoints: [fileURLToPath(cases)], bundle: true, format: 'iife',
    globalName: 'gpuLab', outfile: fileURLToPath(new URL('gpu-cases.js', output))
  });
  await build({
    stdin: {contents: "export * from './src/arrays.ts'; export * from './src/compute.ts';", resolveDir: fileURLToPath(root)},
    bundle: true, format: 'iife', globalName: 'lab', outfile: fileURLToPath(new URL('lab.js', output))
  });
} else {
  await rm(new URL('lab.html', output), {force: true});
  await rm(new URL('gpu-check.html', output), {force: true});
}
console.log('GitHub Pages artifact: _site/');

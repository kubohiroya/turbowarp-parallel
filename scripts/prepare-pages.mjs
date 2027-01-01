import console from 'node:console';
import {URL, fileURLToPath} from 'node:url';
import {preparePages} from '@kubohiroya/turbowarp-extension-tools';
import {build} from 'esbuild';

const root = new URL('../', import.meta.url);
const output = new URL('_site/', root);
await preparePages(fileURLToPath(root));
await build({
  entryPoints: [fileURLToPath(new URL('tests/gpu-cases.mjs', root))], bundle: true, format: 'iife',
  globalName: 'gpuLab', outfile: fileURLToPath(new URL('gpu-cases.js', output))
});
await build({
  stdin: {contents: "export * from './src/arrays.ts'; export * from './src/compute.ts';", resolveDir: fileURLToPath(root)},
  bundle: true, format: 'iife', globalName: 'lab', outfile: fileURLToPath(new URL('lab.js', output))
});
console.log('GitHub Pages artifact: _site/');

import source from './builtin-source.js';
import type {WorkerModule} from './runner.js';

const pixels = {buffers: ['pixels']}, numbers = {buffers: ['numbers']};

/** They share one script. As modules of their own, they could move to other extensions under the same names. */
export const builtinModules: readonly WorkerModule[] = [
  {id: 'parallel', source, methods: ['mandelbrot', 'average'], uses: {average: pixels}},
  {id: 'image', source, methods: ['adjust', 'edges', 'difference', 'regions'],
    uses: {adjust: pixels, edges: pixels, difference: {buffers: ['pixels', 'other']}, regions: pixels}},
  {id: 'numbers', source, methods: ['statistics', 'sort', 'shuffle', 'swap', 'spectrum'],
    uses: {statistics: numbers, sort: numbers, shuffle: numbers, swap: {buffers: ['numbers', 'first', 'second']}, spectrum: numbers}}
];

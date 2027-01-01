import source from './builtin-source.js';
import type {WorkerModule} from './runner.js';

export const builtinModule: WorkerModule = {id: 'parallel', source, methods: ['mandelbrot', 'average'], uses: {average: {buffers: ['pixels']}}};

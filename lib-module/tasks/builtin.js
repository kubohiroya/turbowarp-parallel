import source from './builtin-source.js';
export const builtinModule = { id: 'parallel', source, methods: ['mandelbrot', 'average'], uses: { average: { buffers: ['pixels'] } } };

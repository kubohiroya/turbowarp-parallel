import source from './worker-source.js';
export function makeWorker(code = source) {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    try {
        return new Worker(url);
    }
    finally {
        URL.revokeObjectURL(url);
    }
}

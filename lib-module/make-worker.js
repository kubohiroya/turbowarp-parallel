import source from './worker-source.js';
export function makeWorker() {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
        return new Worker(url);
    }
    finally {
        URL.revokeObjectURL(url);
    }
}

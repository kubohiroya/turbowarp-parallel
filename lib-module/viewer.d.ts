import type { Metrics } from './metrics.js';
export interface Observation {
    metrics: Metrics;
    state: string;
    size: number;
    error: string;
    count: number;
    image: Uint8ClampedArray<ArrayBuffer>;
}
export declare function timeline(m: Metrics, limit?: number): {
    rows: {
        id: number;
        t: {
            [x: string]: number;
        };
    }[];
    ends: {
        id: number;
        t: {
            [x: string]: number;
        };
    }[];
    origin: number;
    elapsed: number;
    frames: {
        bytes: number;
        work: number;
        task: number;
    }[];
    order: Map<number, number>;
    dropped: number;
};
export declare function observe(host: HTMLElement, job: Observation, comparison: string, stage: boolean): () => void;

import {releaseProxy, wrap, type Remote} from 'comlink';
import {integer, render, validate, type Params} from './kernel.js';
import {makeWorker} from './make-worker.js';
import type {WorkerApi} from './worker.js';

import {WasmKernel} from './wasm.js';

export interface Options {
  workers: number;
  rows: number;
  mode: 'main' | 'yield' | 'static' | 'dynamic' | 'wasm-main' | 'wasm-static' | 'wasm-dynamic';
  transfer: boolean;
}

interface Band {
  task: number;
  worker: number;
  start: number;
  end: number;
}

export interface PoolEvent extends Band {
  kind: 'queued' | 'assigned' | 'started' | 'finished' | 'received' | 'drawn' | 'cancelled' | 'failed';
  /** Milliseconds relative to the host's performance.timeOrigin. */
  time: number;
  /** Size of this task's output, not a cumulative counter. */
  bytes: number;
  /** Directional payload deltas, counted only on assignment / successful receipt. */
  sentBytes?: number;
  receivedBytes?: number;
  transport?: 'copy' | 'transfer';
  /** Per-band Wasm setup and output copy, excluded from the compute interval. */
  initMs?: number;
  copyMs?: number;
}

function split(start: number, end: number, options: Options): Band[] {
  const {mode, rows, workers} = options;
  integer(workers, 1, 8, 'workers');
  integer(rows, 1, 1024, 'rows');
  if (!['main', 'yield', 'static', 'dynamic'].includes(mode)) throw new RangeError('Unknown execution mode');
  const size = end - start;
  const count = mode === 'static' ? Math.min(workers, size) :
    mode === 'main' ? 1 : mode === 'yield' ? size : Math.ceil(size / rows);
  const boundary = (i: number) => mode === 'dynamic' ?
    Math.min(end, start + i * rows) : start + Math.floor(i * size / count);
  return Array.from({length: count}, (_, i) => ({
    task: i + 1, worker: 0, start: boundary(i), end: boundary(i + 1)
  }));
}

function check(signal: AbortSignal) {
  if (signal.aborted) throw signal.reason;
}

// Termination alone leaves pending Comlink calls unresolved. Reject the wait
// explicitly, and remove all temporary listeners on every exit path.
async function request(worker: Worker, api: Remote<WorkerApi>, args: Parameters<WorkerApi['calculate']>,
  signal: AbortSignal) {
  check(signal);
  const scope = new AbortController();
  const listeners = {signal: scope.signal};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const failure = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Worker timeout')), 30000);
    signal.addEventListener('abort', () => reject(signal.reason), listeners);
    worker.addEventListener('error', e => reject(new Error(e.message || 'Worker failed to start')), listeners);
    worker.addEventListener('messageerror', () => reject(new Error('Unreadable Worker response')), listeners);
  });
  try {
    return await Promise.race([failure, api.calculate(...args)]);
  } finally {
    clearTimeout(timer);
    scope.abort();
  }
}

const encoder = new TextEncoder();

export class Pool {
  constructor(private readonly wasm = new WasmKernel()) {}

  private active: AbortController | undefined;

  public cancel(): void {
    this.wasm.clear();
    this.active?.abort(new DOMException('Cancelled', 'AbortError'));
  }

  public async run(params: Params, options: Options,
    onRow: (start: number, rgba: Uint8ClampedArray<ArrayBuffer>) => void,
    emit: (event: PoolEvent) => void, [start, end]: [number, number] = [0, params.height]): Promise<void> {
    const p = {...params};
    validate(p, start, end);
    const {transfer, workers} = options;
    const useWasm = ['wasm-main', 'wasm-static', 'wasm-dynamic'].includes(options.mode);
    const mode = useWasm ? options.mode.slice(5) as Options['mode'] : options.mode;
    const bands = split(start, end, {...options, mode});
    if (this.active) this.cancel();
    const run = this.active = new AbortController();
    const {signal} = run;
    const pending = new Set(bands);
    const record = (b: Band, kind: PoolEvent['kind'], time = performance.now(),
      detail: Pick<PoolEvent, 'initMs' | 'copyMs' | 'sentBytes' | 'receivedBytes'> = {}) => {
      try {
        emit({...b, ...detail, kind, time, bytes: (b.end - b.start) * p.width * 4,
          ...(mode === 'dynamic' || mode === 'static' ? {transport: transfer ? 'transfer' : 'copy'} : {})});
      } catch {
        // Observers are optional and cannot change the result.
      }
    };
    for (const b of bands) record(b, 'queued');
    const accept = (b: Band, rgba: Uint8ClampedArray<ArrayBuffer>) => {
      check(signal);
      if (!pending.has(b) || rgba.length !== (b.end - b.start) * p.width * 4) {
        throw new Error('Duplicate or incomplete result');
      }
      record(b, 'received', performance.now(), {receivedBytes: b.worker ? rgba.byteLength : 0});
      check(signal);
      onRow(b.start, rgba);
      pending.delete(b);
      record(b, 'drawn');
    };
    let cursor = 0;
    const lane = async (id: number) => {
      check(signal);
      const worker = makeWorker();
      let api: Remote<WorkerApi> | undefined;
      try {
        api = wrap<WorkerApi>(worker);
        while (cursor < bands.length) {
          check(signal);
          // No await between claiming a band and advancing the shared cursor.
          const b = bands[cursor++]!;
          b.worker = id;
          const args: Parameters<WorkerApi['calculate']> = [p, b.start, b.end, transfer, useWasm];
          // Measure the logical arguments, not the browser-specific structured-clone framing.
          const sentBytes = encoder.encode(JSON.stringify(args)).byteLength;
          record(b, 'assigned', performance.now(), {sentBytes});
          const result = await request(worker, api, args, signal);
          check(signal);
          const offset = result.origin - performance.timeOrigin;
          record(b, 'started', offset + result.started);
          record(b, 'finished', offset + result.finished,
            result.initMs !== undefined && result.copyMs !== undefined ? {initMs: result.initMs, copyMs: result.copyMs} : {});
          accept(b, result.rgba);
          if (mode === 'static') break;
        }
      } finally {
        try {
          api?.[releaseProxy]();
        } finally {
          worker.terminate();
        }
      }
    };
    try {
      if (mode === 'main' || mode === 'yield') {
        for (const b of bands) {
          check(signal);
          record(b, 'assigned');
          if (useWasm) {
            const {started, finished, initMs, copyMs, rgba} = this.wasm.render(p, b.start, b.end);
            record(b, 'started', started);
            record(b, 'finished', finished, {initMs, copyMs});
            accept(b, rgba);
            continue;
          }
          record(b, 'started');
          const rgba = render(p, b.start, b.end);
          record(b, 'finished');
          accept(b, rgba);
          if (mode === 'yield' && b.end < end) await new Promise(resolve => setTimeout(resolve, 0));
        }
      } else {
        await Promise.all(Array.from({length: Math.min(workers, bands.length)}, (_, i) => lane(i + 1)));
      }
      check(signal);
      if (pending.size) throw new Error('Missing rows');
    } catch (error) {
      const kind = signal.aborted ? 'cancelled' : 'failed';
      run.abort(error);
      for (const b of pending) record(b, kind);
      throw error;
    } finally {
      if (this.active === run) this.active = undefined;
    }
  }
}

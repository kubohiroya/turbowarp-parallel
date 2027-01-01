# TurboWarp-Parallel

<img src="assets/block-icon.svg" alt="" width="48" height="48">

English | [日本語](README.ja.md)

Compare scheduling strategies for a Mandelbrot image in TurboWarp Plus. Measure the elapsed time, check identical pixels and watch the stage clock.

## What it does

Open [compare.sb3](samples/compare.sb3) in Plus Editor and click the green flag. The demo runs main, yield, one Worker, four static Workers and a dynamic queue. Expect “Same pixels?” to read “yes” and “Status” to read “done”. Change COUNT or ROWS on a submit block, stop and repeat. Time depends on the device.
If a Worker fails, read Error and Try. Compare Main ms and Yield ms and watch the clock during those first two runs. Later Worker runs are skipped. The green flag clears the message and retries.

After Pages deployment: [open in TurboWarp Plus Editor](https://kubohiroya.github.io/turbowarp-plus-editor/editor.html?lang=en&project_url=https://kubohiroya.github.io/turbowarp-parallel/samples/compare.sb3) · [SB3](https://kubohiroya.github.io/turbowarp-parallel/samples/compare.sb3).

## Requirements and safety

Use a browser that permits Blob Workers. No external Worker URL, runtime compilation of user text or remote data collection. The extension needs unsandboxed VM events and a canvas overlay. Main blocks the UI until completion. Use small inputs first. A failed Worker job reports its error and never silently changes the mode. Keep at most 16 jobs, 8 active Workers, 1024×1024 pixels per image and 4096 iterations. Earlier completed jobs may be evicted. Stop clears the jobs and overlay.

## Use from other extensions

Other extensions can register their own JavaScript or Wasm tasks and run them in Workers, with progress and partial results on the way and arrays that are transferred instead of copied. See the [design and usage, in Japanese](docs/worker-tasks.ja.md).

## Development

Created from [extension-template 03c8c59](https://github.com/kubohiroya/turbowarp-extension-template/tree/03c8c59f8919ea754b592ca2d45b18455348bc8b). Use pnpm install --frozen-lockfile, pnpm run build, pnpm run docs, pnpm run samples:build, then pnpm run check on the committed tree. Restart dev when editing Worker sources. The Worker is prebundled so the standalone file and ESM factory use identical bytes. Output is dist/parallel.js. Package target after release is @kubohiroya/turbowarp-parallel@0.4.0.

See [measurement and event contract](docs/metrics.md) and [third-party notices](docs/NOTICES.txt). License MPL-2.0.

## Block reference

<!-- BEGIN GENERATED BLOCKS -->

### `support for [NAME]`

Probe JS, Wasm and WebGPU modes. Actual device and policy checks take place on submission.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `available` |
| `NAME` | String, default: `dynamic` |

### `logical processors`

A browser hint. The pool is limited to eight Workers.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `cores` |

### `Mandelbrot [SIZE] iterations [ITER] rows [FROM] to [TO] mode [MODE] workers [COUNT] band [ROWS] send [SEND]`

Use main, yield, static, dynamic, wasm-main, wasm-static, wasm-dynamic or gpu. Rows start at zero, end exclusive, -1 for full height. Send by copy or transfer.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `submit` |
| `SIZE` | Number, default: `320` |
| `ITER` | Number, default: `512` |
| `FROM` | Number, default: `0` |
| `TO` | Number, default: `-1` |
| `MODE` | String, default: `dynamic` |
| `COUNT` | Number, default: `4` |
| `ROWS` | Number, default: `10` |
| `SEND` | String, default: `transfer` |

### `last job ID`

Most recent job in this script.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `last` |

### `wait for job [ID]`

Use last for the current script.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `waitJob` |
| `ID` | String, default: `last` |

### `wait for all jobs`

Wait for the current target’s pending jobs.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `waitAll` |

### `cancel job [ID]`

Stop work and settle waiters.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `abort` |
| `ID` | String, default: `last` |

### `job [ID] field [FIELD]`

state, error, requested, actual, ms, compute, wait, roundtrip, draw, bytes, sentBytes (Worker arguments as UTF-8 JSON), receivedBytes (Worker RGBA), frame, progress, tasks, workers, speedup, efficiency, median or match. Also mismatch, firstMismatch, wasmInit, wasmCopy, gpuInit, gpuUpload, gpuCompute, gpuReadback, display, withDisplay.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `metric` |
| `ID` | String, default: `last` |
| `FIELD` | String, default: `ms` |

### `job [ID] task [TASK] field [FIELD]`

One-based task. Inspect start, end, worker, bytes, sentBytes, receivedBytes and lifecycle timestamps.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `task` |
| `ID` | String, default: `last` |
| `TASK` | Number, default: `1` |
| `FIELD` | String, default: `worker` |

### `job [ID] pixel x [X] y [Y]`

RGB as a packed integer. Empty for unavailable pixels.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `pixel` |
| `ID` | String, default: `last` |
| `X` | Number, default: `0` |
| `Y` | Number, default: `0` |

### `show job [ID] on stage`

Show the result with a stage overlay. Stop to remove.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `show` |
| `ID` | String, default: `last` |

### `when parallel completed`

Read the event job ID inside this script.

| Property | Value |
|---|---|
| Type | Hat |
| Opcode | `completed` |

### `when parallel failed`

Read the event job ID inside this script.

| Property | Value |
|---|---|
| Type | Hat |
| Opcode | `failed` |

### `when parallel idle`

Read the event job ID inside this script.

| Property | Value |
|---|---|
| Type | Hat |
| Opcode | `idle` |

### `when parallel allDone`

Read the event job ID inside this script.

| Property | Value |
|---|---|
| Type | Hat |
| Opcode | `allDone` |

### `event job ID`

Job for this event thread.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `eventJob` |

### `inspect job [ID] in stage`

Review task timing and row ownership. Scroll through completions without repeating work.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `inspect` |
| `ID` | String, default: `last` |

### `inspect job [ID] in editor`

Review task timing and row ownership. Scroll through completions without repeating work.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `panel` |
| `ID` | String, default: `last` |

### `structured array [NAME] [OP] delta [DELTA] workers [COUNT]`

Read a named JSON array. Compare sum or brightness with sequential execution. Returns JSON or an error.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `arrayCompare` |
| `NAME` | String, default: `pixels` |
| `OP` | String, default: `sum` |
| `DELTA` | Number, default: `20` |
| `COUNT` | Number, default: `3` |

### `compare brightness [PIXELS] delta [DELTA] via typed blocks`

Compile a bounded brightness program and compare reference and Worker outputs. Input is a JSON byte array.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `computeCompare` |
| `PIXELS` | String, default: `[0,64,128,255]` |
| `DELTA` | Number, default: `20` |

<!-- END GENERATED BLOCKS -->

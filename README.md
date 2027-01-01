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

## Blocks for tasks in Workers

Blocks can run the tasks that extensions have registered, and receive progress and partial results by events. Arrays and functions are given to a task as variables of a `scope` block. [draw-and-blur.sb3](samples/draw-and-blur.sb3) draws a Mandelbrot set while it is computed, then blurs it. It needs [Named Values](https://github.com/kubohiroya/turbowarp-named-values) 0.10.0 or later and [Events](https://github.com/kubohiroya/turbowarp-events).

## Use from other extensions

Other extensions can register their own JavaScript or Wasm tasks and run them in Workers, with progress and partial results on the way and arrays that are transferred instead of copied. See the [design and usage, in Japanese](docs/worker-tasks.ja.md).

## Development

Created from [extension-template 03c8c59](https://github.com/kubohiroya/turbowarp-extension-template/tree/03c8c59f8919ea754b592ca2d45b18455348bc8b). Use pnpm install --frozen-lockfile, pnpm run build, pnpm run docs, pnpm run samples:build, then pnpm run check on the committed tree. Restart dev when editing Worker sources. The Worker is prebundled so the standalone file and ESM factory use identical bytes. Output is dist/parallel.js. Package target after release is @kubohiroya/turbowarp-parallel@0.5.0.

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

### `start task [TASK] with [DATA] notify [EVENT]`

Runs a registered task in a Worker and goes on at once. The settings are JSON. Progress, partial results and the end arrive as notices, by an event of Named Values that the extension Events receives. Arrays and functions that the task declares come from the scopes around the block, by name.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `startTask` |
| `TASK` | String, default: `parallel/mandelbrot` |
| `DATA` | String, default: `{"params":{"width":320,"height":240,"iterations":256}}` |
| `EVENT` | String, default: `` |

### `start task [TASK] with [DATA]`

Starts a task and returns a reference for the block "await" of Named Functions. It gives the task, its data and its arrays, or the error.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `promiseTask` |
| `TASK` | String, default: `parallel/mandelbrot` |
| `DATA` | String, default: `{"params":{"width":320,"height":240,"iterations":256}}` |

### `[MODE] array [ARRAY]`

Put this into a scope variable to give an array to a task without a copy. A lent array comes back when the task ends. An array that is handed over cannot be used any more. Without this block the task gets a copy.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `passArray` |
| `ARRAY` | String, default: `` |
| `MODE` | String, default: `lend` |

### `last started task`

The task that this script started last. Empty if the start failed.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `lastTask` |

### `[INFO] of task [TASK]`

The state is queued, running, done, failed or cancelled.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `taskInfo` |
| `TASK` | String, default: `` |
| `INFO` | String, default: `state` |

### `array [NAME] in result of task [TASK]`

An array of a task that is done. It stays until it is deleted or the project stops.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `taskArray` |
| `TASK` | String, default: `` |
| `NAME` | String, default: `rgba` |

### `wait until task [TASK] ends`

Goes on when the task is done, failed or cancelled.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `waitTask` |
| `TASK` | String, default: `` |

### `cancel task [TASK]`

Does nothing for a task that has ended.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `cancelTask` |
| `TASK` | String, default: `` |

### `[INFO] of notice`

For a script below "when event arrives" of Events. The kind is progress, done, failed, cancelled, or a name that the task chose, such as band.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `notice` |
| `INFO` | String, default: `kind` |

### `data [NAME] of notice`

One item of the data. Without a name, all data as JSON.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `noticeData` |
| `NAME` | String, default: `start` |

### `array [NAME] of notice`

The array of a partial result is deleted when all receiving scripts have ended. Copy it to keep it.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `noticeArray` |
| `NAME` | String, default: `rgba` |

### `array of [NUMBERS] as [TYPE]`

Makes an array from a JSON list and returns a reference to it.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `makeArray` |
| `NUMBERS` | String, default: `[1,2,3]` |
| `TYPE` | String, default: `f64` |

### `number [INDEX] (from 0) of array [ARRAY]`

Empty if the array is lent or there is no such number. The error says why.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `arrayItem` |
| `ARRAY` | String, default: `` |
| `INDEX` | Number, default: `0` |

### `length of array [ARRAY]`

How many numbers the array has.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `arrayLength` |
| `ARRAY` | String, default: `` |

### `copy of array [ARRAY]`

A new array with the same numbers.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `copyArray` |
| `ARRAY` | String, default: `` |

### `delete array [ARRAY]`

Frees the memory. All arrays together can take 256 MiB.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `deleteArray` |
| `ARRAY` | String, default: `` |

### `show array [ARRAY] as image with width [WIDTH] from row [TOP]`

Draws RGBA rows behind the sprites, as wide as the stage. Row 0 is the top. Stop removes the image.

| Property | Value |
|---|---|
| Type | Command |
| Opcode | `showArray` |
| `ARRAY` | String, default: `` |
| `WIDTH` | Number, default: `320` |
| `TOP` | Number, default: `0` |

### `last task error`

Why the last block of a task or an array failed in this script. It starts with a code such as LENT. Empty after a success.

| Property | Value |
|---|---|
| Type | Reporter |
| Opcode | `lastTaskError` |

<!-- END GENERATED BLOCKS -->

// src/extension-config.json
var extension_config_default = {
  id: "kubohiroyaparallel",
  slug: "parallel",
  name: "TurboWarp-Parallel",
  description: "Explore JS, Wasm and WebGPU scheduling, Worker communication and task timelines in TurboWarp.",
  author: "Hiroya Kubo",
  license: "MPL-2.0",
  unsandboxed: true,
  docsURI: "https://kubohiroya.github.io/turbowarp-parallel/",
  blockIconURI: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0OCA0OCI+PHJlY3Qgd2lkdGg9IjQ4IiBoZWlnaHQ9IjQ4IiByeD0iMTAiIGZpbGw9IiMxMDM3NTUiLz48cGF0aCBzdHJva2U9IiM3ZGY2ZDUiIGZpbGw9Im5vbmUiIHN0cm9rZS13aWR0aD0iNCIgZD0iTTQgMjRoNDBNMTAgMjRsOC0xM2gxMmw4IDEzLTggMTNIMThaIi8+PGNpcmNsZSBjeD0iMjQiIGN5PSIyNCIgcj0iNSIgZmlsbD0iI2ZmY2I1OCIvPjwvc3ZnPgo="
};

// src/config.ts
var extensionConfig = Object.freeze(extension_config_default);

// src/arrays.ts
function structuredArray(runtime, target, name, signal) {
  const key2 = Symbol.for("@kubohiroya/turbowarp-named-data/registry");
  const ref = { namespace: "structured", kind: "structured", scope: "target", name };
  const matches = (r) => r.name === name && r.namespace === ref.namespace && r.kind === ref.kind && r.scope === ref.scope;
  const context = { target, signal };
  return async () => {
    signal.throwIfAborted();
    const registry = Reflect.get(runtime, key2);
    if (!registry?.openBody || !name.trim()) throw Error("Missing named-data registry or name");
    const candidate = registry.listObservationCandidates?.("target", context).find((c) => matches(c.reference));
    const opened = await registry.openBody(ref, "json", context);
    let ok = false;
    try {
      if (!matches(opened.reference) || opened.representation !== "json" || !(opened.body instanceof Uint8Array) || opened.body.byteLength > 256 * 1024 || typeof opened.revision !== "string") throw Error("Invalid structured JSON binding");
      const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(opened.body));
      ok = true;
      return { name, value, revision: opened.revision, current: () => Reflect.get(runtime, key2) === registry && (!candidate || !registry.isObservationCurrent || registry.isObservationCurrent(candidate, context)) };
    } finally {
      await opened.release(ok ? "complete" : "error");
    }
  };
}
function arrayKernel(values, operation, delta) {
  if (operation === "sum") return values.reduce((a, b) => a + b, 0);
  return values.map((x) => Math.min(255, Math.max(0, x + delta)));
}
async function split(values, operation, delta, parts, signal) {
  if (!parts) return [];
  const code = "self.onmessage = e => self.postMessage((" + arrayKernel.toString() + ")(...e.data))";
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  const pool = [];
  let timer;
  let abort = () => void 0;
  try {
    const stop = new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => reject(Error("Array worker timed out")), 3e4);
    });
    const tasks = Array.from({ length: parts }, (_, i) => new Promise((resolve, reject) => {
      const worker = new Worker(url);
      pool.push(worker);
      worker.onmessage = (e) => resolve(e.data);
      worker.onerror = worker.onmessageerror = () => reject(Error("Array worker failed"));
      worker.postMessage([values.slice(
        Math.floor(i * values.length / parts),
        Math.floor((i + 1) * values.length / parts)
      ), operation, delta]);
    }));
    return await Promise.race([Promise.all(tasks), stop]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    for (const worker of pool) worker.terminate();
    URL.revokeObjectURL(url);
  }
}
async function runArray(read, { operation, delta = 0, workers }, signal, commit) {
  signal.throwIfAborted();
  if (!Number.isInteger(workers) || workers < 1 || workers > 8 || !["sum", "brightness"].includes(operation) || !Number.isInteger(delta) || Math.abs(delta) > 255)
    throw RangeError("Invalid array options");
  const source = read();
  const { name, revision, value, current } = "then" in source ? await source : source;
  signal.throwIfAborted();
  if (typeof name !== "string" || !name.trim() || !(typeof revision === "string" ? revision.trim() : Number.isSafeInteger(revision) && revision >= 0) || !Array.isArray(value) || value.length > 5e4) throw Error("Invalid array binding");
  const values = Array.from(value);
  if (values.some((x) => !Number.isFinite(x) || operation === "brightness" && (!Number.isInteger(x) || x < 0 || x > 255)))
    throw TypeError("Expected finite numbers or grayscale bytes");
  const parts = Math.min(workers, values.length);
  const sequential = arrayKernel(values, operation, delta);
  const chunks = await split(values, operation, delta, parts, signal);
  const parallel = operation === "sum" ? chunks.reduce((a, b) => a + b, 0) : chunks.flat();
  if (operation === "sum" && (!Number.isFinite(sequential) || !Number.isFinite(parallel)))
    throw RangeError("Non-finite sum");
  signal.throwIfAborted();
  const check2 = read();
  const latest = "then" in check2 ? await check2 : check2;
  const next = latest.value;
  if (latest.name !== name || latest.revision !== revision || !Array.isArray(next) || next.length !== values.length || !values.every((x, i) => Object.is(next[i], x)) || current?.() === false || latest.current?.() === false) throw Error("Stale array snapshot");
  signal.throwIfAborted();
  const result = { sequential, parallel, parts };
  commit?.(result);
  return result;
}

// src/compute.ts
function brightnessBlocks(delta = 20) {
  return [
    { op: "input" },
    { op: "constant", value: delta },
    { op: "add", left: 0, right: 1 },
    { op: "constant", value: 0 },
    { op: "less", left: 2, right: 3 },
    { op: "select", condition: 4, yes: 3, no: 2 },
    { op: "constant", value: 255 },
    { op: "less", left: 6, right: 5 },
    { op: "select", condition: 7, yes: 6, no: 5 },
    { op: "output", source: 8 }
  ];
}
function lower(blocks, typed) {
  if (!Array.isArray(blocks) || blocks.length < 2 || blocks.length > 64) {
    throw new Error("Expected 2..64 compute blocks");
  }
  const instructions = [];
  const ranges = [];
  for (let i = 0; i < blocks.length; i++) {
    const fail = (reason) => {
      throw new Error(`Block ${i}: ${reason}`);
    };
    const block = blocks[i];
    if (!block || typeof block !== "object" || Array.isArray(block)) fail("expected object");
    const ref = (key2, type = "i32") => {
      const n = block[key2];
      if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= i) {
        return fail(key2 + " must reference an earlier block");
      }
      if (instructions[n]?.type !== type) fail(key2 + " requires " + type);
      return n;
    };
    const emit = (b, type, range) => {
      if (typed && block.type !== type) fail("expected type " + type);
      const keys = [...Object.keys(b), ...typed ? ["type"] : []];
      if (Object.keys(block).length !== keys.length || !keys.every((k) => Object.prototype.hasOwnProperty.call(block, k))) fail("unexpected fields");
      if (range[0] < -2147483648 || range[1] > 2147483647) fail("possible i32 overflow");
      ranges.push(range);
      instructions.push({ ...b, type });
    };
    const op = block.op;
    switch (op) {
      case "input":
        if (i !== 0) fail("input must be first");
        emit({ op }, "i32", [0, 255]);
        break;
      case "constant": {
        const value = block.value;
        if (typeof value !== "number" || !Number.isInteger(value) || Math.abs(value) > 255) {
          return fail("constant must be an integer in -255..255");
        }
        emit({ op, value }, "i32", [value, value]);
        break;
      }
      case "add":
      case "less": {
        const left = ref("left"), right = ref("right");
        const a = ranges[left], b = ranges[right];
        if (op === "add") emit({ op, left, right }, "i32", [a[0] + b[0], a[1] + b[1]]);
        else emit({ op, left, right }, "bool", [0, 1]);
        break;
      }
      case "select": {
        const condition = ref("condition", "bool"), yes = ref("yes"), no = ref("no");
        const a = ranges[yes], b = ranges[no];
        emit({ op, condition, yes, no }, "i32", [Math.min(a[0], b[0]), Math.max(a[1], b[1])]);
        break;
      }
      case "output":
        if (i !== blocks.length - 1) fail("output must be last");
        emit({ op, source: ref("source") }, "u8", [0, 255]);
        break;
      default:
        fail("unsupported opcode");
    }
    if (!i && op !== "input") fail("expected input");
    if (i === blocks.length - 1 && op !== "output") fail("expected output");
  }
  return { version: 1, instructions };
}
function compileBlocks(blocks) {
  return lower(blocks, false);
}
function prepare(ir, pixels2) {
  if (!ir || typeof ir !== "object" || !("version" in ir) || ir.version !== 1 || !("instructions" in ir) || Object.keys(ir).length !== 2) throw new Error("Invalid IR version or shape");
  const { instructions } = lower(ir.instructions, true);
  if (!Array.isArray(pixels2) || pixels2.length > 1048576) throw new Error("Expected at most 1048576 samples");
  const values = new Array(pixels2.length);
  for (let i = 0; i < pixels2.length; i++) {
    const v = pixels2[i];
    if (!Number.isInteger(v) || v < 0 || v > 255) throw new Error(`Pixel ${i}: expected u8`);
    values[i] = v;
  }
  return { instructions, values };
}
function interpret({ instructions, values }) {
  const registers = [];
  for (let i = 0; i < values.length; i++) {
    for (let j = 0; j < instructions.length; j++) {
      const b = instructions[j];
      switch (b.op) {
        case "input":
          registers[j] = values[i];
          break;
        case "constant":
          registers[j] = b.value;
          break;
        case "add":
          registers[j] = registers[b.left] + registers[b.right];
          break;
        case "less":
          registers[j] = Number(registers[b.left] < registers[b.right]);
          break;
        case "select":
          registers[j] = registers[b.condition] ? registers[b.yes] : registers[b.no];
          break;
        case "output":
          values[i] = Math.max(0, Math.min(255, registers[b.source]));
          break;
      }
    }
  }
  return values;
}
function evaluateIR(ir, pixels2) {
  return interpret(prepare(ir, pixels2));
}
async function evaluateWorker(ir, pixels2, signal) {
  signal?.throwIfAborted();
  const job = prepare(ir, pixels2);
  const code = `self.onmessage = e => self.postMessage((${interpret.toString()})(e.data));`;
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  let worker;
  let abort;
  try {
    const w = worker = new Worker(url);
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener("abort", abort, { once: true });
      w.onerror = (e) => reject(new Error(e.message || "Compute worker failed"));
      w.onmessageerror = () => reject(new Error("Invalid compute worker message"));
      w.onmessage = (e) => resolve(e.data);
      w.postMessage(job);
    });
  } finally {
    if (abort) signal?.removeEventListener("abort", abort);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}

// src/block-definitions.json
var block_definitions_default = {
  extensionName: "TurboWarp-Parallel",
  blocks: [
    {
      opcode: "available",
      blockType: "REPORTER",
      text: "support for [NAME]",
      description: "Probe JS, Wasm and WebGPU modes. Actual device and policy checks take place on submission.",
      arguments: {
        NAME: {
          type: "STRING",
          defaultValue: "dynamic"
        }
      }
    },
    {
      opcode: "cores",
      blockType: "REPORTER",
      text: "logical processors",
      description: "A browser hint. The pool is limited to eight Workers.",
      arguments: {}
    },
    {
      opcode: "submit",
      blockType: "COMMAND",
      text: "Mandelbrot [SIZE] iterations [ITER] rows [FROM] to [TO] mode [MODE] workers [COUNT] band [ROWS] send [SEND]",
      description: "Use main, yield, static, dynamic, wasm-main, wasm-static, wasm-dynamic or gpu. Rows start at zero, end exclusive, -1 for full height. Send by copy or transfer.",
      arguments: {
        SIZE: {
          type: "NUMBER",
          defaultValue: 320
        },
        ITER: {
          type: "NUMBER",
          defaultValue: 512
        },
        FROM: {
          type: "NUMBER",
          defaultValue: 0
        },
        TO: {
          type: "NUMBER",
          defaultValue: -1
        },
        MODE: {
          type: "STRING",
          defaultValue: "dynamic"
        },
        COUNT: {
          type: "NUMBER",
          defaultValue: 4
        },
        ROWS: {
          type: "NUMBER",
          defaultValue: 10
        },
        SEND: {
          type: "STRING",
          defaultValue: "transfer"
        }
      }
    },
    {
      opcode: "last",
      blockType: "REPORTER",
      text: "last job ID",
      description: "Most recent job in this script.",
      arguments: {}
    },
    {
      opcode: "waitJob",
      blockType: "COMMAND",
      text: "wait for job [ID]",
      description: "Use last for the current script.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        }
      }
    },
    {
      opcode: "waitAll",
      blockType: "COMMAND",
      text: "wait for all jobs",
      description: "Wait for the current target\u2019s pending jobs.",
      arguments: {}
    },
    {
      opcode: "abort",
      blockType: "COMMAND",
      text: "cancel job [ID]",
      description: "Stop work and settle waiters.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        }
      }
    },
    {
      opcode: "metric",
      blockType: "REPORTER",
      text: "job [ID] field [FIELD]",
      description: "state, error, requested, actual, ms, compute, wait, roundtrip, draw, bytes, sentBytes (Worker arguments as UTF-8 JSON), receivedBytes (Worker RGBA), frame, progress, tasks, workers, speedup, efficiency, median or match. Also mismatch, firstMismatch, wasmInit, wasmCopy, gpuInit, gpuUpload, gpuCompute, gpuReadback, display, withDisplay.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        },
        FIELD: {
          type: "STRING",
          defaultValue: "ms"
        }
      }
    },
    {
      opcode: "task",
      blockType: "REPORTER",
      text: "job [ID] task [TASK] field [FIELD]",
      description: "One-based task. Inspect start, end, worker, bytes, sentBytes, receivedBytes and lifecycle timestamps.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        },
        TASK: {
          type: "NUMBER",
          defaultValue: 1
        },
        FIELD: {
          type: "STRING",
          defaultValue: "worker"
        }
      }
    },
    {
      opcode: "pixel",
      blockType: "REPORTER",
      text: "job [ID] pixel x [X] y [Y]",
      description: "RGB as a packed integer. Empty for unavailable pixels.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        },
        X: {
          type: "NUMBER",
          defaultValue: 0
        },
        Y: {
          type: "NUMBER",
          defaultValue: 0
        }
      }
    },
    {
      opcode: "show",
      blockType: "COMMAND",
      text: "show job [ID] on stage",
      description: "Show the result with a stage overlay. Stop to remove.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        }
      }
    },
    {
      opcode: "completed",
      blockType: "HAT",
      text: "when parallel completed",
      description: "Read the event job ID inside this script.",
      arguments: {}
    },
    {
      opcode: "failed",
      blockType: "HAT",
      text: "when parallel failed",
      description: "Read the event job ID inside this script.",
      arguments: {}
    },
    {
      opcode: "idle",
      blockType: "HAT",
      text: "when parallel idle",
      description: "Read the event job ID inside this script.",
      arguments: {}
    },
    {
      opcode: "allDone",
      blockType: "HAT",
      text: "when parallel allDone",
      description: "Read the event job ID inside this script.",
      arguments: {}
    },
    {
      opcode: "eventJob",
      blockType: "REPORTER",
      text: "event job ID",
      description: "Job for this event thread.",
      arguments: {}
    },
    {
      opcode: "inspect",
      text: "inspect job [ID] in stage",
      blockType: "COMMAND",
      description: "Review task timing and row ownership. Scroll through completions without repeating work.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        }
      }
    },
    {
      opcode: "panel",
      text: "inspect job [ID] in editor",
      blockType: "COMMAND",
      description: "Review task timing and row ownership. Scroll through completions without repeating work.",
      arguments: {
        ID: {
          type: "STRING",
          defaultValue: "last"
        }
      }
    },
    {
      opcode: "arrayCompare",
      blockType: "REPORTER",
      text: "structured array [NAME] [OP] delta [DELTA] workers [COUNT]",
      description: "Read a named JSON array. Compare sum or brightness with sequential execution. Returns JSON or an error.",
      arguments: {
        NAME: {
          type: "STRING",
          defaultValue: "pixels"
        },
        OP: {
          type: "STRING",
          defaultValue: "sum"
        },
        DELTA: {
          type: "NUMBER",
          defaultValue: 20
        },
        COUNT: {
          type: "NUMBER",
          defaultValue: 3
        }
      }
    },
    {
      opcode: "computeCompare",
      blockType: "REPORTER",
      text: "compare brightness [PIXELS] delta [DELTA] via typed blocks",
      description: "Compile a bounded brightness program and compare reference and Worker outputs. Input is a JSON byte array.",
      arguments: {
        PIXELS: {
          type: "STRING",
          defaultValue: "[0,64,128,255]"
        },
        DELTA: {
          type: "NUMBER",
          defaultValue: 20
        }
      }
    },
    {
      opcode: "startTask",
      blockType: "COMMAND",
      text: "start task [TASK] with [DATA] notify [EVENT]",
      ja: "\u51E6\u7406\u3092\u958B\u59CB [TASK] \u8A2D\u5B9A [DATA] \u901A\u77E5\u5148 [EVENT]",
      description: "Runs a registered task in a Worker and goes on at once. The settings are JSON. Progress, partial results and the end arrive as notices, by an event of Named Values that the extension Events receives. Arrays and functions that the task declares come from the scopes around the block, by name.",
      arguments: {
        TASK: {
          type: "STRING",
          defaultValue: "parallel/mandelbrot",
          menu: "tasks"
        },
        DATA: {
          type: "STRING",
          defaultValue: '{"params":{"width":320,"height":240,"iterations":256}}'
        },
        EVENT: {
          type: "STRING",
          defaultValue: "none",
          menu: "taskEvents"
        }
      }
    },
    {
      opcode: "promiseTask",
      blockType: "REPORTER",
      text: "start task [TASK] with [DATA]",
      ja: "\u51E6\u7406\u3092\u958B\u59CB [TASK] \u8A2D\u5B9A [DATA]",
      description: 'Starts a task and returns a reference for the block "await" of Named Functions. It gives the task, its data and its arrays, or the error.',
      arguments: {
        TASK: {
          type: "STRING",
          defaultValue: "parallel/mandelbrot",
          menu: "tasks"
        },
        DATA: {
          type: "STRING",
          defaultValue: '{"params":{"width":320,"height":240,"iterations":256}}'
        }
      }
    },
    {
      opcode: "passArray",
      blockType: "REPORTER",
      text: "[MODE] array [ARRAY]",
      ja: "\u914D\u5217\u30C7\u30FC\u30BF [ARRAY] \u3092 [MODE]",
      description: "Put this into a scope variable to give an array to a task without a copy. A lent array comes back when the task ends. An array that is handed over cannot be used any more. Without this block the task gets a copy.",
      arguments: {
        ARRAY: {
          type: "STRING",
          defaultValue: ""
        },
        MODE: {
          type: "STRING",
          defaultValue: "lend",
          menu: "passModes"
        }
      }
    },
    {
      opcode: "lastTask",
      blockType: "REPORTER",
      text: "last started task",
      ja: "\u6700\u5F8C\u306B\u958B\u59CB\u3057\u305F\u51E6\u7406",
      description: "The task that this script started last. Empty if the start failed.",
      arguments: {}
    },
    {
      opcode: "taskInfo",
      blockType: "REPORTER",
      text: "[INFO] of task [TASK]",
      ja: "\u51E6\u7406 [TASK] \u306E [INFO]",
      description: "The state is queued, running, done, failed or cancelled.",
      arguments: {
        TASK: {
          type: "STRING",
          defaultValue: ""
        },
        INFO: {
          type: "STRING",
          defaultValue: "state",
          menu: "taskInfo"
        }
      }
    },
    {
      opcode: "taskArray",
      blockType: "REPORTER",
      text: "array [NAME] in result of task [TASK]",
      ja: "\u51E6\u7406 [TASK] \u306E\u7D50\u679C\u306E\u914D\u5217 [NAME]",
      description: "An array of a task that is done. It stays until it is deleted or the project stops.",
      arguments: {
        TASK: {
          type: "STRING",
          defaultValue: ""
        },
        NAME: {
          type: "STRING",
          defaultValue: "rgba"
        }
      }
    },
    {
      opcode: "waitTask",
      blockType: "COMMAND",
      text: "wait until task [TASK] ends",
      ja: "\u51E6\u7406 [TASK] \u304C\u7D42\u308F\u308B\u307E\u3067\u5F85\u3064",
      description: "Goes on when the task is done, failed or cancelled.",
      arguments: {
        TASK: {
          type: "STRING",
          defaultValue: ""
        }
      }
    },
    {
      opcode: "cancelTask",
      blockType: "COMMAND",
      text: "cancel task [TASK]",
      ja: "\u51E6\u7406 [TASK] \u3092\u53D6\u308A\u6D88\u3059",
      description: "Does nothing for a task that has ended.",
      arguments: {
        TASK: {
          type: "STRING",
          defaultValue: ""
        }
      }
    },
    {
      opcode: "notice",
      blockType: "REPORTER",
      text: "[INFO] of notice",
      ja: "\u901A\u77E5\u306E [INFO]",
      description: 'For a script below "when event arrives" of Events. The kind is progress, done, failed, cancelled, or a name that the task chose, such as band.',
      arguments: {
        INFO: {
          type: "STRING",
          defaultValue: "kind",
          menu: "noticeInfo"
        }
      }
    },
    {
      opcode: "noticeData",
      blockType: "REPORTER",
      text: "data [NAME] of notice",
      ja: "\u901A\u77E5\u306E\u30C7\u30FC\u30BF [NAME]",
      description: "One item of the data. Without a name, all data as JSON.",
      arguments: {
        NAME: {
          type: "STRING",
          defaultValue: "start"
        }
      }
    },
    {
      opcode: "noticeArray",
      blockType: "REPORTER",
      text: "array [NAME] of notice",
      ja: "\u901A\u77E5\u306E\u914D\u5217 [NAME]",
      description: "The array of a partial result is deleted when all receiving scripts have ended. Copy it with TurboWarp Arrays to keep it.",
      arguments: {
        NAME: {
          type: "STRING",
          defaultValue: "rgba"
        }
      }
    },
    {
      opcode: "lastTaskError",
      blockType: "REPORTER",
      text: "last task error",
      ja: "\u51E6\u7406\u306E\u6700\u5F8C\u306E\u30A8\u30E9\u30FC",
      description: "Why the last block of a task failed in this script. It starts with a code such as LENT. Empty after a success. In `try` of Named Functions, a block that fails goes to `if it fails` instead.",
      arguments: {}
    }
  ],
  menus: {
    tasks: {
      acceptReporters: true,
      items: "taskMenu"
    },
    taskEvents: {
      acceptReporters: true,
      items: "taskEventMenu"
    },
    passModes: {
      acceptReporters: false,
      items: [
        {
          text: "lend",
          value: "lend"
        },
        {
          text: "hand over",
          value: "move"
        }
      ]
    },
    taskInfo: {
      acceptReporters: false,
      items: [
        {
          text: "state",
          value: "state"
        },
        {
          text: "progress (%)",
          value: "progress"
        },
        {
          text: "time (ms)",
          value: "time"
        },
        {
          text: "result",
          value: "result"
        },
        {
          text: "error",
          value: "error"
        }
      ]
    },
    noticeInfo: {
      acceptReporters: false,
      items: [
        {
          text: "kind",
          value: "kind"
        },
        {
          text: "task",
          value: "task"
        },
        {
          text: "progress (%)",
          value: "progress"
        },
        {
          text: "error",
          value: "error"
        }
      ]
    }
  }
};

// node_modules/.pnpm/comlink@4.4.2/node_modules/comlink/dist/esm/comlink.mjs
var proxyMarker = Symbol("Comlink.proxy");
var createEndpoint = Symbol("Comlink.endpoint");
var releaseProxy = Symbol("Comlink.releaseProxy");
var finalizer = Symbol("Comlink.finalizer");
var throwMarker = Symbol("Comlink.thrown");
var isObject = (val) => typeof val === "object" && val !== null || typeof val === "function";
var proxyTransferHandler = {
  canHandle: (val) => isObject(val) && val[proxyMarker],
  serialize(obj) {
    const { port1, port2 } = new MessageChannel();
    expose(obj, port1);
    return [port2, [port2]];
  },
  deserialize(port2) {
    port2.start();
    return wrap(port2);
  }
};
var throwTransferHandler = {
  canHandle: (value) => isObject(value) && throwMarker in value,
  serialize({ value }) {
    let serialized;
    if (value instanceof Error) {
      serialized = {
        isError: true,
        value: {
          message: value.message,
          name: value.name,
          stack: value.stack
        }
      };
    } else {
      serialized = { isError: false, value };
    }
    return [serialized, []];
  },
  deserialize(serialized) {
    if (serialized.isError) {
      throw Object.assign(new Error(serialized.value.message), serialized.value);
    }
    throw serialized.value;
  }
};
var transferHandlers = /* @__PURE__ */ new Map([
  ["proxy", proxyTransferHandler],
  ["throw", throwTransferHandler]
]);
function isAllowedOrigin(allowedOrigins, origin) {
  for (const allowedOrigin of allowedOrigins) {
    if (origin === allowedOrigin || allowedOrigin === "*") {
      return true;
    }
    if (allowedOrigin instanceof RegExp && allowedOrigin.test(origin)) {
      return true;
    }
  }
  return false;
}
function expose(obj, ep = globalThis, allowedOrigins = ["*"]) {
  ep.addEventListener("message", function callback(ev) {
    if (!ev || !ev.data) {
      return;
    }
    if (!isAllowedOrigin(allowedOrigins, ev.origin)) {
      console.warn(`Invalid origin '${ev.origin}' for comlink proxy`);
      return;
    }
    const { id, type, path } = Object.assign({ path: [] }, ev.data);
    const argumentList = (ev.data.argumentList || []).map(fromWireValue);
    let returnValue;
    try {
      const parent = path.slice(0, -1).reduce((obj2, prop) => obj2[prop], obj);
      const rawValue = path.reduce((obj2, prop) => obj2[prop], obj);
      switch (type) {
        case "GET":
          {
            returnValue = rawValue;
          }
          break;
        case "SET":
          {
            parent[path.slice(-1)[0]] = fromWireValue(ev.data.value);
            returnValue = true;
          }
          break;
        case "APPLY":
          {
            returnValue = rawValue.apply(parent, argumentList);
          }
          break;
        case "CONSTRUCT":
          {
            const value = new rawValue(...argumentList);
            returnValue = proxy(value);
          }
          break;
        case "ENDPOINT":
          {
            const { port1, port2 } = new MessageChannel();
            expose(obj, port2);
            returnValue = transfer(port1, [port1]);
          }
          break;
        case "RELEASE":
          {
            returnValue = void 0;
          }
          break;
        default:
          return;
      }
    } catch (value) {
      returnValue = { value, [throwMarker]: 0 };
    }
    Promise.resolve(returnValue).catch((value) => {
      return { value, [throwMarker]: 0 };
    }).then((returnValue2) => {
      const [wireValue, transferables] = toWireValue(returnValue2);
      ep.postMessage(Object.assign(Object.assign({}, wireValue), { id }), transferables);
      if (type === "RELEASE") {
        ep.removeEventListener("message", callback);
        closeEndPoint(ep);
        if (finalizer in obj && typeof obj[finalizer] === "function") {
          obj[finalizer]();
        }
      }
    }).catch((error) => {
      const [wireValue, transferables] = toWireValue({
        value: new TypeError("Unserializable return value"),
        [throwMarker]: 0
      });
      ep.postMessage(Object.assign(Object.assign({}, wireValue), { id }), transferables);
    });
  });
  if (ep.start) {
    ep.start();
  }
}
function isMessagePort(endpoint) {
  return endpoint.constructor.name === "MessagePort";
}
function closeEndPoint(endpoint) {
  if (isMessagePort(endpoint))
    endpoint.close();
}
function wrap(ep, target) {
  const pendingListeners = /* @__PURE__ */ new Map();
  ep.addEventListener("message", function handleMessage(ev) {
    const { data } = ev;
    if (!data || !data.id) {
      return;
    }
    const resolver = pendingListeners.get(data.id);
    if (!resolver) {
      return;
    }
    try {
      resolver(data);
    } finally {
      pendingListeners.delete(data.id);
    }
  });
  return createProxy(ep, pendingListeners, [], target);
}
function throwIfProxyReleased(isReleased) {
  if (isReleased) {
    throw new Error("Proxy has been released and is not useable");
  }
}
function releaseEndpoint(ep) {
  return requestResponseMessage(ep, /* @__PURE__ */ new Map(), {
    type: "RELEASE"
  }).then(() => {
    closeEndPoint(ep);
  });
}
var proxyCounter = /* @__PURE__ */ new WeakMap();
var proxyFinalizers = "FinalizationRegistry" in globalThis && new FinalizationRegistry((ep) => {
  const newCount = (proxyCounter.get(ep) || 0) - 1;
  proxyCounter.set(ep, newCount);
  if (newCount === 0) {
    releaseEndpoint(ep);
  }
});
function registerProxy(proxy2, ep) {
  const newCount = (proxyCounter.get(ep) || 0) + 1;
  proxyCounter.set(ep, newCount);
  if (proxyFinalizers) {
    proxyFinalizers.register(proxy2, ep, proxy2);
  }
}
function unregisterProxy(proxy2) {
  if (proxyFinalizers) {
    proxyFinalizers.unregister(proxy2);
  }
}
function createProxy(ep, pendingListeners, path = [], target = function() {
}) {
  let isProxyReleased = false;
  const proxy2 = new Proxy(target, {
    get(_target, prop) {
      throwIfProxyReleased(isProxyReleased);
      if (prop === releaseProxy) {
        return () => {
          unregisterProxy(proxy2);
          releaseEndpoint(ep);
          pendingListeners.clear();
          isProxyReleased = true;
        };
      }
      if (prop === "then") {
        if (path.length === 0) {
          return { then: () => proxy2 };
        }
        const r = requestResponseMessage(ep, pendingListeners, {
          type: "GET",
          path: path.map((p) => p.toString())
        }).then(fromWireValue);
        return r.then.bind(r);
      }
      return createProxy(ep, pendingListeners, [...path, prop]);
    },
    set(_target, prop, rawValue) {
      throwIfProxyReleased(isProxyReleased);
      const [value, transferables] = toWireValue(rawValue);
      return requestResponseMessage(ep, pendingListeners, {
        type: "SET",
        path: [...path, prop].map((p) => p.toString()),
        value
      }, transferables).then(fromWireValue);
    },
    apply(_target, _thisArg, rawArgumentList) {
      throwIfProxyReleased(isProxyReleased);
      const last = path[path.length - 1];
      if (last === createEndpoint) {
        return requestResponseMessage(ep, pendingListeners, {
          type: "ENDPOINT"
        }).then(fromWireValue);
      }
      if (last === "bind") {
        return createProxy(ep, pendingListeners, path.slice(0, -1));
      }
      const [argumentList, transferables] = processArguments(rawArgumentList);
      return requestResponseMessage(ep, pendingListeners, {
        type: "APPLY",
        path: path.map((p) => p.toString()),
        argumentList
      }, transferables).then(fromWireValue);
    },
    construct(_target, rawArgumentList) {
      throwIfProxyReleased(isProxyReleased);
      const [argumentList, transferables] = processArguments(rawArgumentList);
      return requestResponseMessage(ep, pendingListeners, {
        type: "CONSTRUCT",
        path: path.map((p) => p.toString()),
        argumentList
      }, transferables).then(fromWireValue);
    }
  });
  registerProxy(proxy2, ep);
  return proxy2;
}
function myFlat(arr) {
  return Array.prototype.concat.apply([], arr);
}
function processArguments(argumentList) {
  const processed = argumentList.map(toWireValue);
  return [processed.map((v) => v[0]), myFlat(processed.map((v) => v[1]))];
}
var transferCache = /* @__PURE__ */ new WeakMap();
function transfer(obj, transfers) {
  transferCache.set(obj, transfers);
  return obj;
}
function proxy(obj) {
  return Object.assign(obj, { [proxyMarker]: true });
}
function toWireValue(value) {
  for (const [name, handler] of transferHandlers) {
    if (handler.canHandle(value)) {
      const [serializedValue, transferables] = handler.serialize(value);
      return [
        {
          type: "HANDLER",
          name,
          value: serializedValue
        },
        transferables
      ];
    }
  }
  return [
    {
      type: "RAW",
      value
    },
    transferCache.get(value) || []
  ];
}
function fromWireValue(value) {
  switch (value.type) {
    case "HANDLER":
      return transferHandlers.get(value.name).deserialize(value.value);
    case "RAW":
      return value.value;
  }
}
function requestResponseMessage(ep, pendingListeners, msg, transfers) {
  return new Promise((resolve) => {
    const id = generateUUID();
    pendingListeners.set(id, resolve);
    if (ep.start) {
      ep.start();
    }
    ep.postMessage(Object.assign({ id }, msg), transfers);
  });
}
function generateUUID() {
  return new Array(4).fill(0).map(() => Math.floor(Math.random() * Number.MAX_SAFE_INTEGER).toString(16)).join("-");
}

// src/kernel.ts
function integer(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer in [${min}, ${max}]`);
  }
}
function validate(p, start, end) {
  integer(p.width, 1, 1024, "width");
  integer(p.height, 1, 1024, "height");
  integer(p.iterations, 1, 4096, "iterations");
  integer(start, 0, p.height - 1, "start");
  integer(end, start + 1, p.height, "end");
  const { minX = -2, maxX = 1, minY = -1.2, maxY = 1.2 } = p;
  if (![minX, maxX, minY, maxY, maxX - minX, maxY - minY].every(Number.isFinite) || maxX <= minX || maxY <= minY) throw new RangeError("Invalid complex plane bounds");
}
function counts(p, start = 0, end = p.height) {
  validate(p, start, end);
  const { width, height, iterations, minX = -2, maxX = 1, minY = -1.2, maxY = 1.2 } = p;
  const result = new Uint16Array(width * (end - start));
  let index = 0;
  for (let row = start; row < end; row++) {
    const cy = minY + (maxY - minY) * row / height;
    for (let column = 0; column < width; column++) {
      const cx = minX + (maxX - minX) * column / width;
      let x = 0, y = 0, n = 0;
      while (n < iterations && x * x + y * y <= 4) {
        const next = x * x - y * y + cx;
        y = 2 * x * y + cy;
        x = next;
        n++;
      }
      result[index++] = n;
    }
  }
  return result;
}
function colorize(values, iterations) {
  const result = new Uint8ClampedArray(4 * values.length);
  let i = 0;
  for (const value of values) {
    const red = value === iterations ? 0 : value * 12 % 256;
    result[i++] = red;
    result[i++] = red >> 1;
    result[i++] = red >> 2;
    result[i++] = 255;
  }
  return result;
}
function render(p, start = 0, end = p.height) {
  return colorize(counts(p, start, end), p.iterations);
}

// src/worker-source.ts
var worker_source_default = '"use strict";(()=>{var z=Symbol("Comlink.proxy"),F=Symbol("Comlink.endpoint"),j=Symbol("Comlink.releaseProxy"),O=Symbol("Comlink.finalizer"),x=Symbol("Comlink.thrown"),N=e=>typeof e=="object"&&e!==null||typeof e=="function",$={canHandle:e=>N(e)&&e[z],serialize(e){let{port1:r,port2:t}=new MessageChannel;return P(e,r),[t,[t]]},deserialize(e){return e.start(),q(e)}},G={canHandle:e=>N(e)&&x in e,serialize({value:e}){let r;return e instanceof Error?r={isError:!0,value:{message:e.message,name:e.name,stack:e.stack}}:r={isError:!1,value:e},[r,[]]},deserialize(e){throw e.isError?Object.assign(new Error(e.value.message),e.value):e.value}},W=new Map([["proxy",$],["throw",G]]);function K(e,r){for(let t of e)if(r===t||t==="*"||t instanceof RegExp&&t.test(r))return!0;return!1}function P(e,r=globalThis,t=["*"]){r.addEventListener("message",function s(n){if(!n||!n.data)return;if(!K(t,n.origin)){console.warn(`Invalid origin \'${n.origin}\' for comlink proxy`);return}let{id:i,type:o,path:u}=Object.assign({path:[]},n.data),l=(n.data.argumentList||[]).map(g),a;try{let c=u.slice(0,-1).reduce((m,h)=>m[h],e),f=u.reduce((m,h)=>m[h],e);switch(o){case"GET":a=f;break;case"SET":c[u.slice(-1)[0]]=g(n.data.value),a=!0;break;case"APPLY":a=f.apply(c,l);break;case"CONSTRUCT":{let m=new f(...l);a=ee(m)}break;case"ENDPOINT":{let{port1:m,port2:h}=new MessageChannel;P(e,h),a=k(m,[m])}break;case"RELEASE":a=void 0;break;default:return}}catch(c){a={value:c,[x]:0}}Promise.resolve(a).catch(c=>({value:c,[x]:0})).then(c=>{let[f,m]=M(c);r.postMessage(Object.assign(Object.assign({},f),{id:i}),m),o==="RELEASE"&&(r.removeEventListener("message",s),Y(r),O in e&&typeof e[O]=="function"&&e[O]())}).catch(c=>{let[f,m]=M({value:new TypeError("Unserializable return value"),[x]:0});r.postMessage(Object.assign(Object.assign({},f),{id:i}),m)})}),r.start&&r.start()}function B(e){return e.constructor.name==="MessagePort"}function Y(e){B(e)&&e.close()}function q(e,r){let t=new Map;return e.addEventListener("message",function(n){let{data:i}=n;if(!i||!i.id)return;let o=t.get(i.id);if(o)try{o(i)}finally{t.delete(i.id)}}),T(e,t,[],r)}function p(e){if(e)throw new Error("Proxy has been released and is not useable")}function X(e){return y(e,new Map,{type:"RELEASE"}).then(()=>{Y(e)})}var E=new WeakMap,A="FinalizationRegistry"in globalThis&&new FinalizationRegistry(e=>{let r=(E.get(e)||0)-1;E.set(e,r),r===0&&X(e)});function J(e,r){let t=(E.get(r)||0)+1;E.set(r,t),A&&A.register(e,r,e)}function Q(e){A&&A.unregister(e)}function T(e,r,t=[],s=function(){}){let n=!1,i=new Proxy(s,{get(o,u){if(p(n),u===j)return()=>{Q(i),X(e),r.clear(),n=!0};if(u==="then"){if(t.length===0)return{then:()=>i};let l=y(e,r,{type:"GET",path:t.map(a=>a.toString())}).then(g);return l.then.bind(l)}return T(e,r,[...t,u])},set(o,u,l){p(n);let[a,c]=M(l);return y(e,r,{type:"SET",path:[...t,u].map(f=>f.toString()),value:a},c).then(g)},apply(o,u,l){p(n);let a=t[t.length-1];if(a===F)return y(e,r,{type:"ENDPOINT"}).then(g);if(a==="bind")return T(e,r,t.slice(0,-1));let[c,f]=v(l);return y(e,r,{type:"APPLY",path:t.map(m=>m.toString()),argumentList:c},f).then(g)},construct(o,u){p(n);let[l,a]=v(u);return y(e,r,{type:"CONSTRUCT",path:t.map(c=>c.toString()),argumentList:l},a).then(g)}});return J(i,e),i}function Z(e){return Array.prototype.concat.apply([],e)}function v(e){let r=e.map(M);return[r.map(t=>t[0]),Z(r.map(t=>t[1]))]}var I=new WeakMap;function k(e,r){return I.set(e,r),e}function ee(e){return Object.assign(e,{[z]:!0})}function M(e){for(let[r,t]of W)if(t.canHandle(e)){let[s,n]=t.serialize(e);return[{type:"HANDLER",name:r,value:s},n]}return[{type:"RAW",value:e},I.get(e)||[]]}function g(e){switch(e.type){case"HANDLER":return W.get(e.name).deserialize(e.value);case"RAW":return e.value}}function y(e,r,t,s){return new Promise(n=>{let i=re();r.set(i,n),e.start&&e.start(),e.postMessage(Object.assign({id:i},t),s)})}function re(){return new Array(4).fill(0).map(()=>Math.floor(Math.random()*Number.MAX_SAFE_INTEGER).toString(16)).join("-")}function w(e,r,t,s){if(!Number.isInteger(e)||e<r||e>t)throw new RangeError(`${s} must be an integer in [${r}, ${t}]`)}function U(e,r,t){w(e.width,1,1024,"width"),w(e.height,1,1024,"height"),w(e.iterations,1,4096,"iterations"),w(r,0,e.height-1,"start"),w(t,r+1,e.height,"end");let{minX:s=-2,maxX:n=1,minY:i=-1.2,maxY:o=1.2}=e;if(![s,n,i,o,n-s,o-i].every(Number.isFinite)||n<=s||o<=i)throw new RangeError("Invalid complex plane bounds")}function te(e,r=0,t=e.height){U(e,r,t);let{width:s,height:n,iterations:i,minX:o=-2,maxX:u=1,minY:l=-1.2,maxY:a=1.2}=e,c=new Uint16Array(s*(t-r)),f=0;for(let m=r;m<t;m++){let h=l+(a-l)*m/n;for(let R=0;R<s;R++){let _=o+(u-o)*R/s,b=0,d=0,S=0;for(;S<i&&b*b+d*d<=4;){let D=b*b-d*d+_;d=2*b*d+h,b=D,S++}c[f++]=S}}return c}function ne(e,r){let t=new Uint8ClampedArray(4*e.length),s=0;for(let n of e){let i=n===r?0:n*12%256;t[s++]=i,t[s++]=i>>1,t[s++]=i>>2,t[s++]=255}return t}function H(e,r=0,t=e.height){return ne(te(e,r,t),e.iterations)}var V=new Uint8Array([0,97,115,109,1,0,0,0,1,13,1,96,9,127,127,127,127,127,124,124,124,124,0,3,2,1,0,5,4,1,1,1,65,7,19,2,6,114,101,110,100,101,114,0,0,6,109,101,109,111,114,121,2,0,10,245,1,1,242,1,2,3,127,6,124,65,128,128,4,33,11,3,64,32,3,32,4,72,4,64,32,7,32,8,32,7,161,32,3,183,162,32,1,183,163,160,33,14,65,0,33,10,3,64,32,0,32,10,74,4,64,32,5,32,6,32,5,161,32,10,183,162,32,0,183,163,160,33,15,68,0,0,0,0,0,0,0,0,33,12,68,0,0,0,0,0,0,0,0,33,13,65,0,33,9,3,64,32,2,32,9,74,32,12,32,12,162,34,16,32,13,32,13,162,34,17,160,68,0,0,0,0,0,0,16,64,101,113,4,64,32,12,32,12,160,32,13,162,32,14,160,33,13,32,16,32,17,161,32,15,160,33,12,32,9,65,1,106,33,9,12,1,11,11,32,11,32,9,65,12,108,65,255,1,113,65,0,32,2,32,9,71,27,34,9,65,1,117,65,8,116,32,9,114,32,9,65,2,117,65,16,116,114,65,128,128,128,120,114,54,2,0,32,11,65,4,106,33,11,32,10,65,1,106,33,10,12,1,11,11,32,3,65,1,106,33,3,12,1,11,11,11]);var L=65536,C=class{clear(){this.instance=void 0}render(r,t=0,s=r.height){U(r,t,s);let n=4*r.width*(s-t),i=performance.now();try{this.instance??(this.instance=new WebAssembly.Instance(new WebAssembly.Module(V)).exports);let a=this.instance.memory,c=Math.ceil((L+n-a.buffer.byteLength)/L);c>0&&a.grow(c)}catch(a){throw new Error(`WebAssembly unavailable: ${String(a)}`)}let o=performance.now();this.instance.render(r.width,r.height,r.iterations,t,s,r.minX??-2,r.maxX??1,r.minY??-1.2,r.maxY??1.2);let u=performance.now();return{rgba:new Uint8ClampedArray(this.instance.memory.buffer,L,n).slice(),started:o,finished:u,initMs:o-i,copyMs:performance.now()-u}}};var se=new C,ie={calculate(e,r,t,s,n=!1){if(n){let l={origin:performance.timeOrigin,...se.render(e,r,t)};return s?k(l,[l.rgba.buffer]):l}let i=performance.now(),o=H(e,r,t),u={origin:performance.timeOrigin,started:i,finished:performance.now(),rgba:o};return s?k(u,[o.buffer]):u}};P(ie);})();\n/*! Adapted from https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu/blob/1e2c298d597e73099a5b82afee1a232abe367606/src/mandelbrot.ts\nbenchmark-webworker-wasm-webgpu is published under the MIT License (MIT).\n\n(c) 2025 Hiroya Kubo\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n*/\n/*! Bundled license information:\n\ncomlink/dist/esm/comlink.mjs:\n  (**\n   * @license\n   * Copyright 2019 Google LLC\n   * SPDX-License-Identifier: Apache-2.0\n   *)\n*/\n';

// src/make-worker.ts
function makeWorker(code = worker_source_default) {
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// src/wasm-bytes.ts
var wasm_bytes_default = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 13, 1, 96, 9, 127, 127, 127, 127, 127, 124, 124, 124, 124, 0, 3, 2, 1, 0, 5, 4, 1, 1, 1, 65, 7, 19, 2, 6, 114, 101, 110, 100, 101, 114, 0, 0, 6, 109, 101, 109, 111, 114, 121, 2, 0, 10, 245, 1, 1, 242, 1, 2, 3, 127, 6, 124, 65, 128, 128, 4, 33, 11, 3, 64, 32, 3, 32, 4, 72, 4, 64, 32, 7, 32, 8, 32, 7, 161, 32, 3, 183, 162, 32, 1, 183, 163, 160, 33, 14, 65, 0, 33, 10, 3, 64, 32, 0, 32, 10, 74, 4, 64, 32, 5, 32, 6, 32, 5, 161, 32, 10, 183, 162, 32, 0, 183, 163, 160, 33, 15, 68, 0, 0, 0, 0, 0, 0, 0, 0, 33, 12, 68, 0, 0, 0, 0, 0, 0, 0, 0, 33, 13, 65, 0, 33, 9, 3, 64, 32, 2, 32, 9, 74, 32, 12, 32, 12, 162, 34, 16, 32, 13, 32, 13, 162, 34, 17, 160, 68, 0, 0, 0, 0, 0, 0, 16, 64, 101, 113, 4, 64, 32, 12, 32, 12, 160, 32, 13, 162, 32, 14, 160, 33, 13, 32, 16, 32, 17, 161, 32, 15, 160, 33, 12, 32, 9, 65, 1, 106, 33, 9, 12, 1, 11, 11, 32, 11, 32, 9, 65, 12, 108, 65, 255, 1, 113, 65, 0, 32, 2, 32, 9, 71, 27, 34, 9, 65, 1, 117, 65, 8, 116, 32, 9, 114, 32, 9, 65, 2, 117, 65, 16, 116, 114, 65, 128, 128, 128, 120, 114, 54, 2, 0, 32, 11, 65, 4, 106, 33, 11, 32, 10, 65, 1, 106, 33, 10, 12, 1, 11, 11, 32, 3, 65, 1, 106, 33, 3, 12, 1, 11, 11, 11]);

// src/wasm.ts
var page = 65536;
var WasmKernel = class {
  clear() {
    this.instance = void 0;
  }
  render(p, start = 0, end = p.height) {
    validate(p, start, end);
    const length = 4 * p.width * (end - start);
    const before = performance.now();
    try {
      this.instance ??= new WebAssembly.Instance(new WebAssembly.Module(wasm_bytes_default)).exports;
      const memory = this.instance.memory;
      const extra = Math.ceil((page + length - memory.buffer.byteLength) / page);
      if (extra > 0) memory.grow(extra);
    } catch (error) {
      throw new Error(`WebAssembly unavailable: ${String(error)}`);
    }
    const started = performance.now();
    this.instance.render(
      p.width,
      p.height,
      p.iterations,
      start,
      end,
      p.minX ?? -2,
      p.maxX ?? 1,
      p.minY ?? -1.2,
      p.maxY ?? 1.2
    );
    const finished = performance.now();
    const rgba = new Uint8ClampedArray(this.instance.memory.buffer, page, length).slice();
    return { rgba, started, finished, initMs: started - before, copyMs: performance.now() - finished };
  }
};

// src/pool.ts
function split2(start, end, options) {
  const { mode, rows, workers } = options;
  integer(workers, 1, 8, "workers");
  integer(rows, 1, 1024, "rows");
  if (!["main", "yield", "static", "dynamic"].includes(mode)) throw new RangeError("Unknown execution mode");
  const size = end - start;
  const count = mode === "static" ? Math.min(workers, size) : mode === "main" ? 1 : mode === "yield" ? size : Math.ceil(size / rows);
  const boundary = (i) => mode === "dynamic" ? Math.min(end, start + i * rows) : start + Math.floor(i * size / count);
  return Array.from({ length: count }, (_, i) => ({
    task: i + 1,
    worker: 0,
    start: boundary(i),
    end: boundary(i + 1)
  }));
}
function check(signal) {
  if (signal.aborted) throw signal.reason;
}
async function request(worker, api, args, signal) {
  check(signal);
  const scope = new AbortController();
  const listeners = { signal: scope.signal };
  let timer;
  const failure = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Worker timeout")), 3e4);
    signal.addEventListener("abort", () => reject(signal.reason), listeners);
    worker.addEventListener("error", (e) => reject(new Error(e.message || "Worker failed to start")), listeners);
    worker.addEventListener("messageerror", () => reject(new Error("Unreadable Worker response")), listeners);
  });
  try {
    return await Promise.race([failure, api.calculate(...args)]);
  } finally {
    clearTimeout(timer);
    scope.abort();
  }
}
var encoder = new TextEncoder();
var Pool = class {
  constructor(wasm = new WasmKernel()) {
    this.wasm = wasm;
  }
  cancel() {
    this.wasm.clear();
    this.active?.abort(new DOMException("Cancelled", "AbortError"));
  }
  async run(params, options, onRow, emit, [start, end] = [0, params.height]) {
    const p = { ...params };
    validate(p, start, end);
    const { transfer: transfer2, workers } = options;
    const useWasm = ["wasm-main", "wasm-static", "wasm-dynamic"].includes(options.mode);
    const mode = useWasm ? options.mode.slice(5) : options.mode;
    const bands = split2(start, end, { ...options, mode });
    if (this.active) this.cancel();
    const run = this.active = new AbortController();
    const { signal } = run;
    const pending = new Set(bands);
    const record = (b, kind, time = performance.now(), detail = {}) => {
      try {
        emit({
          ...b,
          ...detail,
          kind,
          time,
          bytes: (b.end - b.start) * p.width * 4,
          ...mode === "dynamic" || mode === "static" ? { transport: transfer2 ? "transfer" : "copy" } : {}
        });
      } catch {
      }
    };
    for (const b of bands) record(b, "queued");
    const accept = (b, rgba) => {
      check(signal);
      if (!pending.has(b) || rgba.length !== (b.end - b.start) * p.width * 4) {
        throw new Error("Duplicate or incomplete result");
      }
      record(b, "received", performance.now(), { receivedBytes: b.worker ? rgba.byteLength : 0 });
      check(signal);
      onRow(b.start, rgba);
      pending.delete(b);
      record(b, "drawn");
    };
    let cursor = 0;
    const lane = async (id) => {
      check(signal);
      const worker = makeWorker();
      let api;
      try {
        api = wrap(worker);
        while (cursor < bands.length) {
          check(signal);
          const b = bands[cursor++];
          b.worker = id;
          const args = [p, b.start, b.end, transfer2, useWasm];
          const sentBytes = encoder.encode(JSON.stringify(args)).byteLength;
          record(b, "assigned", performance.now(), { sentBytes });
          const result = await request(worker, api, args, signal);
          check(signal);
          const offset = result.origin - performance.timeOrigin;
          record(b, "started", offset + result.started);
          record(
            b,
            "finished",
            offset + result.finished,
            result.initMs !== void 0 && result.copyMs !== void 0 ? { initMs: result.initMs, copyMs: result.copyMs } : {}
          );
          accept(b, result.rgba);
          if (mode === "static") break;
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
      if (mode === "main" || mode === "yield") {
        for (const b of bands) {
          check(signal);
          record(b, "assigned");
          if (useWasm) {
            const { started, finished, initMs, copyMs, rgba: rgba2 } = this.wasm.render(p, b.start, b.end);
            record(b, "started", started);
            record(b, "finished", finished, { initMs, copyMs });
            accept(b, rgba2);
            continue;
          }
          record(b, "started");
          const rgba = render(p, b.start, b.end);
          record(b, "finished");
          accept(b, rgba);
          if (mode === "yield" && b.end < end) await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } else {
        await Promise.all(Array.from({ length: Math.min(workers, bands.length) }, (_, i) => lane(i + 1)));
      }
      check(signal);
      if (pending.size) throw new Error("Missing rows");
    } catch (error) {
      const kind = signal.aborted ? "cancelled" : "failed";
      run.abort(error);
      for (const b of pending) record(b, kind);
      throw error;
    } finally {
      if (this.active === run) this.active = void 0;
    }
  }
};

// src/metrics.ts
var Metrics = class {
  constructor(job, targetId, threadId, mode, sink) {
    this.job = job;
    this.targetId = targetId;
    this.threadId = threadId;
    this.mode = mode;
    this.sink = sink;
    this.tasks = /* @__PURE__ */ new Map();
    this.bytes = 0;
    this.sentBytes = 0;
    this.receivedBytes = 0;
    this.frame = 0;
    this.ms = 0;
  }
  record(e) {
    const t = this.tasks.get(e.task) ?? { sentBytes: 0, receivedBytes: 0 };
    const sentBytes = e.sentBytes ?? 0;
    const receivedBytes = e.receivedBytes ?? 0;
    this.sentBytes += sentBytes;
    this.receivedBytes += receivedBytes;
    t.sentBytes = (t.sentBytes ?? 0) + sentBytes;
    t.receivedBytes = (t.receivedBytes ?? 0) + receivedBytes;
    Object.assign(t, { start: e.start, end: e.end, worker: e.worker, [e.kind]: e.time });
    if (e.kind === "received") {
      t.bytes = e.bytes;
      this.bytes += e.bytes;
    }
    if (e.initMs !== void 0) {
      this.initMs = (this.initMs ?? 0) + e.initMs;
      t.initMs = e.initMs;
    }
    if (e.copyMs !== void 0) {
      this.copyMs = (this.copyMs ?? 0) + e.copyMs;
      t.copyMs = e.copyMs;
    }
    this.tasks.set(e.task, t);
    const key2 = { targetId: this.targetId, name: "parallel" };
    try {
      if (this.sink?.hasSubscribers(key2))
        this.sink.emit({ ...key2, threadId: this.threadId, op: "mark" }, () => ({
          diff: { version: 2, job: this.job, mode: this.mode, ...e, sentBytes, receivedBytes }
        }));
    } catch {
    }
  }
  duration(from, to) {
    let sum = 0;
    for (const t of this.tasks.values()) {
      const a = t[from], b = t[to];
      if (a === void 0 || b === void 0) return "";
      sum += Math.max(0, b - a);
    }
    return this.tasks.size ? sum : "";
  }
};
function median(times) {
  if (!times.length) return "";
  const a = times.slice().sort((x, y) => x - y);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}
function ratio(one, ms, p) {
  return one > 0 && ms > 0 && p > 0 ? one / ms / p : "";
}

// src/gpu.ts
var MAP_READ = 1;
var COPY_SRC = 4;
var COPY_DST = 8;
var UNIFORM = 64;
var STORAGE = 128;
var shader = `
struct Region {
  width: u32, height: u32, first: u32, rows: u32,
  iterations: u32, minX: f32, minY: f32, spanX: f32, spanY: f32,
}
@group(0) @binding(0) var<uniform> p: Region;
@group(0) @binding(1) var<storage, read_write> pixels: array<u32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= p.width || id.y >= p.rows) { return; }
  let cx = p.minX + p.spanX * f32(id.x) / f32(p.width);
  let cy = p.minY + p.spanY * f32(p.first + id.y) / f32(p.height);
  var x = 0.0f;
  var y = 0.0f;
  var n = 0u;
  while (n < p.iterations && x*x + y*y <= 4.0) {
    let next = x*x - y*y + cx;
    y = 2.0*x*y + cy;
    x = next;
    n++;
  }
  let red = select((n * 12u) & 255u, 0u, n == p.iterations);
  pixels[id.y * p.width + id.x] =
    red | ((red >> 1u) << 8u) | ((red >> 2u) << 16u) | 0xff000000u;
}`;
function acquire(request2, signal, discard) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    request2.then((resource) => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) discard?.(resource);
      else resolve(resource);
    }, (error) => {
      signal.removeEventListener("abort", abort);
      reject(error);
    });
  });
}
async function renderGPU(p, start, end, signal, inspectAdapter) {
  const t0 = performance.now();
  validate(p, start, end);
  signal.throwIfAborted();
  const gpu = globalThis.navigator?.gpu;
  if (!gpu) throw new Error("WebGPU unavailable");
  const { width, height, iterations, minX = -2, maxX = 1, minY = -1.2, maxY = 1.2 } = p;
  const rows = end - start;
  const size = width * rows * 4;
  const nx = Math.ceil(width / 8), ny = Math.ceil(rows / 8);
  const data = new ArrayBuffer(48);
  new Uint32Array(data).set([width, height, start, rows, iterations]);
  const bounds = new Float32Array(data, 20, 4);
  bounds.set([minX, minY, maxX - minX, maxY - minY]);
  if (!bounds.every(Number.isFinite) || !bounds[2] || !bounds[3] || !Number.isFinite(Math.fround(bounds[2] * width)) || !Number.isFinite(Math.fround(bounds[3] * height))) {
    throw new RangeError("Plane outside WebGPU f32 range");
  }
  const adapter = await acquire(gpu.requestAdapter(), signal);
  signal.throwIfAborted();
  if (!adapter) throw new Error("WebGPU adapter unavailable");
  inspectAdapter?.(adapter);
  const device = await acquire(adapter.requestDevice(), signal, (d) => d.destroy());
  const buffers = [];
  let stop;
  const cancelled = new Promise((_, reject) => {
    stop = () => reject(signal.reason);
  });
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    const limits = device.limits;
    if (size > Math.min(limits.maxBufferSize, limits.maxStorageBufferBindingSize) || Math.max(nx, ny) > limits.maxComputeWorkgroupsPerDimension) {
      throw new RangeError("WebGPU dispatch exceeds device limits");
    }
    const lost = device.lost.then((info) => {
      throw new Error("WebGPU device lost: " + info.message);
    });
    void lost.catch(() => {
    });
    const wait = async (pending) => {
      const value = await Promise.race([pending, lost, cancelled]);
      signal.throwIfAborted();
      return value;
    };
    const allocate = (size2, usage) => {
      const buffer = device.createBuffer({ size: size2, usage });
      buffers.push(buffer);
      return buffer;
    };
    for (const filter of ["validation", "out-of-memory", "internal"]) device.pushErrorScope(filter);
    const uniform = allocate(data.byteLength, UNIFORM | COPY_DST);
    const pixels2 = allocate(size, STORAGE | COPY_SRC);
    const staging = allocate(size, MAP_READ | COPY_DST);
    const pipeline = await wait(device.createComputePipelineAsync({
      layout: "auto",
      compute: { module: device.createShaderModule({ code: shader }), entryPoint: "main" }
    }));
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [uniform, pixels2].map((buffer, binding) => ({ binding, resource: { buffer } }))
    });
    const t1 = performance.now();
    device.queue.writeBuffer(uniform, 0, data);
    await wait(device.queue.onSubmittedWorkDone());
    const t2 = performance.now();
    const compute = device.createCommandEncoder();
    const pass = compute.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(nx, ny);
    pass.end();
    device.queue.submit([compute.finish()]);
    await wait(device.queue.onSubmittedWorkDone());
    const t3 = performance.now();
    const copy = device.createCommandEncoder();
    copy.copyBufferToBuffer(pixels2, 0, staging, 0, size);
    device.queue.submit([copy.finish()]);
    await wait(staging.mapAsync(MAP_READ));
    let rgba;
    try {
      rgba = new Uint8ClampedArray(staging.getMappedRange().slice(0));
    } finally {
      staging.unmap();
    }
    const t4 = performance.now();
    for (let i = 0; i < 3; i++) {
      const error = await wait(device.popErrorScope());
      if (error) throw new Error("WebGPU: " + error.message);
    }
    return { rgba, gpuInit: t1 - t0, gpuUpload: t2 - t1, gpuCompute: t3 - t2, gpuReadback: t4 - t3 };
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
    for (const buffer of buffers) buffer.destroy();
    device.destroy();
  }
}

// node_modules/.pnpm/@kubohiroya+turbowarp-algorithm-trace@0.2.0/node_modules/@kubohiroya/turbowarp-algorithm-trace/dist/history.js
var empty = () => ({ read: 0, write: 0, insert: 0, delete: 0, swap: 0, compare: 0, failed: 0 });
function createHistory({ limit = 1e3, capacity = 2097152 } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 0 || !Number.isSafeInteger(capacity) || capacity < 0) {
    throw new RangeError("Expected non-negative history limits");
  }
  const frames = [];
  const counts2 = empty();
  let bytes = 0;
  let value;
  let imageBytes = 0;
  let dropped = 0;
  return {
    frames,
    counts: counts2,
    get dropped() {
      return dropped;
    },
    get bytes() {
      return bytes;
    },
    append(event, elapsed) {
      if (event.error || event.op === "error")
        counts2.failed++;
      else if (Object.hasOwn(counts2, event.op))
        counts2[event.op]++;
      if (!limit || !capacity)
        return;
      const diff = event.diff;
      const change = !event.error && ["snapshot", "write", "insert", "delete", "swap"].includes(event.op);
      if (change) {
        value = diff?.deleted ? void 0 : diff?.value;
        imageBytes = value === void 0 ? 0 : 3 * JSON.stringify(value).length;
        if (imageBytes > capacity)
          value = void 0;
      }
      const size = 192 + 3 * JSON.stringify(event).length + (change ? 0 : imageBytes);
      while (frames.length && (frames.length >= limit || bytes + size > capacity)) {
        bytes -= frames.shift().bytes;
        dropped++;
      }
      if (size > capacity) {
        dropped++;
        return;
      }
      frames.push({ event, counts: { ...counts2 }, elapsed, value, bytes: size });
      bytes += size;
    }
  };
}

// node_modules/.pnpm/@kubohiroya+turbowarp-algorithm-trace@0.2.0/node_modules/@kubohiroya/turbowarp-algorithm-trace/dist/index.js
var key = Symbol.for("@kubohiroya/turbowarp-algorithm-trace/v1");

// src/viewer.ts
var colors = ["#1d6483", "#026451", "#924119", "#6d479d", "#8d234b", "#415e14", "#3a5191", "#795601", "#454848"];
var ended = (r) => r.drawn ?? r.failed ?? r.cancelled;
function timeline(m, limit = 1024) {
  const rows = [...m.tasks].map(([id, t]) => ({ id, t: { ...t } }));
  const completed = rows.filter((r) => ended(r.t) !== void 0).sort((a, b) => ended(a.t) - ended(b.t));
  const origin = Math.min(...rows.map((r) => r.t.queued ?? Infinity));
  const history = createHistory({ limit, capacity: 4 * 1024 * 1024 });
  let bytes = 0, work = 0, sequence = 0;
  for (const { id, t } of completed) {
    if (t.worker || m.mode === "gpu") bytes += t.bytes ?? 0;
    if (t.finished !== void 0 && t.started !== void 0) work += Math.max(0, t.finished - t.started);
    history.append({
      version: 1,
      runId: "parallel-" + m.job,
      sequence: ++sequence,
      targetId: m.targetId,
      threadId: m.threadId,
      name: "parallel",
      op: "mark",
      diff: { task: id, bytes, work }
    }, ended(t) - origin);
  }
  const ends = completed.slice(history.dropped);
  const last = ends.at(-1);
  const elapsed = Math.max(1e-3, (last ? ended(last.t) : performance.now()) - origin);
  const frames = [{ bytes: 0, work: 0, task: 0 }];
  const order = /* @__PURE__ */ new Map();
  for (const { event } of history.frames) {
    const frame = event.diff;
    frames.push(frame);
    order.set(frame.task, frames.length - 1);
  }
  return { rows, ends, origin, elapsed, frames, order, dropped: history.dropped };
}
function observe(host, job, comparison, stage) {
  const doc = host.ownerDocument;
  const box = doc.createElement("section");
  box.setAttribute("aria-label", "\u4E26\u5217\u51E6\u7406\u306E\u8A18\u9332");
  box.style.cssText = "pointer-events:auto;background:#f2f8f9;color:#122f40;font:13px/1.45 system-ui;box-shadow:0 3px 22px #1235;border-radius:9px;padding:8px;overflow:auto;box-sizing:border-box;text-align:left;" + (stage ? "position:absolute;inset:2%;z-index:30" : "position:fixed;bottom:14px;right:14px;width:min(600px,95vw);max-height:85vh;z-index:10000");
  const head = doc.createElement("strong"), chart = doc.createElement("canvas"), details = doc.createElement("div");
  chart.width = 960;
  chart.height = 340;
  chart.style.width = "100%";
  chart.style.display = "block";
  const controls = doc.createElement("div");
  controls.style.cssText = "display:flex;gap:4px;align-items:center;flex-wrap:wrap";
  const slider = doc.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.setAttribute("aria-label", "\u5B8C\u4E86\u3057\u305F\u30BF\u30B9\u30AF\u306E\u6570");
  slider.style.cssText = "flex:1;min-width:60px";
  let model = timeline(job.metrics), index = model.ends.length, follow = true, playing = false, disposed = false;
  let timer;
  const close = () => {
    disposed = true;
    clearTimeout(timer);
    box.remove();
  };
  const button = (text, fn) => {
    const b = doc.createElement("button");
    b.textContent = text;
    b.type = "button";
    b.onclick = fn;
    b.style.cssText = "cursor:pointer;background:#113e56;color:white;border:0;border-radius:4px;padding:4px 7px;font-size:12px";
    controls.append(b);
    return b;
  };
  const select = (n) => {
    follow = playing = false;
    index = Math.max(0, Math.min(n, model.ends.length));
    paint();
  };
  button("\u524D\u3078", () => select(index - 1));
  controls.append(slider);
  button("\u6B21\u3078", () => select(index + 1));
  const play = button("\u518D\u751F", () => {
    if (playing) {
      select(index);
      return;
    }
    follow = false;
    playing = true;
    if (index === model.ends.length) index = 0;
    refresh();
  });
  button("\u6700\u65B0", () => {
    follow = true;
    playing = false;
    refresh();
  });
  button("\u9589\u3058\u308B", close);
  slider.oninput = () => select(Number(slider.value));
  box.append(head, chart, controls, details);
  host.append(box);
  const g = chart.getContext("2d");
  const bitmap = doc.createElement("canvas");
  let version = -1;
  const paint = () => {
    const { rows, ends, frames, origin, elapsed, order } = model;
    const frame = frames[index], focus = ends[index - 1]?.t;
    const stop = follow ? Infinity : focus ? ended(focus) : origin;
    const lanes = Number.isInteger(job.count) && job.count > 0 && job.count <= 8 ? job.count : 1, h = 238 / lanes;
    const x = (v) => 72 + Math.min(1, Math.max(0, (v - origin) / elapsed)) * 600;
    slider.max = String(ends.length);
    slider.value = String(index);
    play.textContent = playing ? "\u505C\u6B62" : "\u518D\u751F";
    head.textContent = "#" + job.metrics.job + "  " + job.metrics.mode + "  \xB7  " + job.state + "  \xB7  \u6B8B\u308A " + (rows.length - index - model.dropped) + " / " + rows.length + "  \xB7  " + frame.bytes + " B" + (model.dropped ? "  \xB7  \u5C65\u6B74\u304B\u3089\u9664\u5916 " + model.dropped + "\u4EF6" : "");
    g.clearRect(0, 0, 960, 340);
    g.font = "19px sans-serif";
    g.fillStyle = "#103248";
    g.fillText("\u5F85\u6A5F \u2591   \u8A08\u7B97 \u25B0   \u53D7\u6E21\u3057 \u25A8   \u4E2D\u6B62\u30FB\u5931\u6557 \xD7", 10, 25);
    g.fillText("\u62C5\u5F53\u884C / \u30BF\u30B9\u30AF", 717, 25);
    for (let i = 0; i < lanes; i++) {
      const y = 42 + i * h;
      g.fillStyle = "#dfe9ee";
      g.fillRect(72, y, 600, h - 3);
      g.fillStyle = "#103248";
      g.fillText(job.count ? "W" + (i + 1) : job.metrics.mode === "gpu" ? "GPU" : "CPU", 5, y + h / 2 + 6);
    }
    const band = (a, b, y, color, pattern = false) => {
      if (a === void 0 || b === void 0 || a > stop) return;
      const left = x(a), right = x(Math.min(stop, b));
      g.fillStyle = color;
      g.fillRect(left, y, Math.max(1, right - left), h - 4);
      if (pattern) {
        g.fillStyle = "#fff9";
        for (let j = left + 2; j < right; j += 6) g.fillRect(j, y, 2, h - 4);
      }
    };
    if (ends.length !== version && job.image.length && job.size <= 1024) {
      bitmap.width = bitmap.height = job.size;
      bitmap.getContext("2d")?.putImageData(new ImageData(job.image, job.size), 0, 0);
      version = ends.length;
    }
    for (const { id, t } of rows) {
      const lane = t.worker ?? 0;
      const y = 42 + Math.max(0, lane - 1) * h;
      if (t.assigned === void 0 || t.assigned > stop) continue;
      band(t.assigned, t.started, y, "#a7bfcb", true);
      band(t.finished, t.drawn, y, "#d18324", true);
      band(t.started, t.finished, y, colors[lane]);
      if ((t.cancelled ?? t.failed ?? Infinity) <= stop) {
        g.fillStyle = "#b13734";
        g.fillText("\xD7", x(t.cancelled ?? t.failed), y + h / 2 + 6);
      }
      if ((order.get(id) ?? Infinity) > index) continue;
      const top = 42 + 238 * t.start / job.size, height = 238 * (t.end - t.start) / job.size;
      g.fillStyle = colors[lane];
      g.fillRect(720, top, 220, Math.max(1, height));
      if (t.drawn !== void 0 && bitmap.width === job.size) {
        g.drawImage(bitmap, 0, t.start, job.size, t.end - t.start, 810, top, 130, Math.max(1, height));
      }
      if (height > 20) {
        g.fillStyle = "white";
        g.fillText("#" + id + " W" + lane, 723, top + 20, 84);
      }
      if (frame.task === id) {
        g.strokeStyle = "#ffbf24";
        g.lineWidth = 3;
        g.strokeRect(720, top, 220, Math.max(2, height));
        g.strokeRect(x(t.assigned), y, Math.max(3, x(ended(t)) - x(t.assigned)), h - 4);
      }
    }
    g.fillStyle = "#103248";
    g.fillText("0 ms", 72, 312);
    g.fillText(elapsed.toFixed(2) + " ms", 554, 312);
    if (focus && focus.assigned !== void 0 && focus.queued !== void 0) {
      g.fillStyle = "#758faa";
      g.fillRect(x(focus.queued), 278, Math.max(1, x(focus.assigned) - x(focus.queued)), 5);
    }
    const span = focus ? ended(focus) - origin : 0;
    const util = span > 0 && job.metrics.mode !== "gpu" ? (100 * frame.work / lanes / span).toFixed(1) + "%" : "\u2014";
    details.textContent = (focus ? "#" + frame.task + "  W" + focus.worker + "  \u884C [" + focus.start + ", " + focus.end + ")  " + (focus.cancelled !== void 0 ? "\u4E2D\u6B62" : focus.failed !== void 0 ? "\u5931\u6557" : "\u5B8C\u4E86") : "\u958B\u59CB") + "  \xB7  \u7A3C\u50CD\u7387 " + util + "  \xB7  " + comparison + " " + (job.error || (!rows.length ? "\u8A18\u9332\u306A\u3057" : ends.length + model.dropped < rows.length ? "\u672A\u5B8C\u4E86\u306E\u533A\u9593\u3042\u308A" : ""));
  };
  function refresh() {
    clearTimeout(timer);
    if (disposed) return;
    if (follow) {
      model = timeline(job.metrics);
      index = model.ends.length;
    }
    if (playing) {
      index = Math.min(index + 1, model.ends.length);
      if (index === model.ends.length) playing = false;
    }
    paint();
    if (playing || follow && job.state === "running") timer = setTimeout(refresh, playing ? 300 : 100);
  }
  refresh();
  return close;
}

// node_modules/.pnpm/@kubohiroya+turbowarp-arrays@0.1.2/node_modules/@kubohiroya/turbowarp-arrays/lib-module/errors.js
var ArrayError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "ArrayError";
  }
};

// node_modules/.pnpm/@kubohiroya+turbowarp-arrays@0.1.2/node_modules/@kubohiroya/turbowarp-arrays/lib-module/types.js
var KINDS = {
  f64: Float64Array,
  f32: Float32Array,
  i32: Int32Array,
  u32: Uint32Array,
  i16: Int16Array,
  u16: Uint16Array,
  i8: Int8Array,
  u8: Uint8Array,
  color: Uint8ClampedArray
};
var NAMES = {
  ...Object.fromEntries(Object.entries(KINDS).map(([kind, { name }]) => [name, kind])),
  BigInt64Array: "i64",
  BigUint64Array: "u64"
};
var tagOf = (array) => Object.prototype.toString.call(array).slice(8, -1);
var kindOf = (array) => NAMES[tagOf(array)];
var isNumberArray = (value) => ArrayBuffer.isView(value) && Object.hasOwn(NAMES, tagOf(value));
var isWhole = ({ buffer, byteLength }) => tagOf(buffer) === "ArrayBuffer" && buffer.byteLength === byteLength;
function checkShape(shape, length) {
  const fits = shape.length >= 1 && shape.length <= 3 && shape.every((size) => Number.isSafeInteger(size) && size >= 0) && shape.reduce((product, size) => product * size, 1) === length;
  if (!fits)
    throw new ArrayError("SHAPE", `${length} numbers do not have the shape ${shape.join(" x ")}.`);
  return Object.freeze([...shape]);
}

// node_modules/.pnpm/@kubohiroya+turbowarp-arrays@0.1.2/node_modules/@kubohiroya/turbowarp-arrays/lib-module/table.js
var MAX_BYTES = 256 * 1024 * 1024;
var MAX_ARRAYS = 4096;
var MAX_REMEMBERED = 256;
var PROBLEMS = {
  lent: ["LENT", "is lent to a task"],
  moved: ["MOVED", "was handed over to a task"],
  lost: ["LOST", "was lost together with the task it was lent to"]
};
var ArrayTable = class {
  constructor(maxBytes = MAX_BYTES) {
    this.maxBytes = maxBytes;
    this.version = 1;
    this.all = /* @__PURE__ */ new Map();
    this.gone = /* @__PURE__ */ new Set();
    this.visit = Math.random().toString(36).slice(2, 8).padEnd(6, "0");
    this.used = 0;
    this.nextId = 1;
  }
  /** Bytes of all arrays that are here or lent. */
  get bytes() {
    return this.used;
  }
  get count() {
    return this.all.size - this.gone.size;
  }
  adopt(given, { shape, owner = "", keep = "run" } = {}) {
    if (!isNumberArray(given))
      throw new ArrayError("INVALID_INPUT", "Only typed arrays can be kept.");
    if (this.count >= MAX_ARRAYS)
      throw new ArrayError("LIMIT", `There are ${MAX_ARRAYS} arrays already. Delete some of them.`);
    if (this.used + given.byteLength > this.maxBytes) {
      throw new ArrayError("LIMIT", `All arrays together can take ${this.maxBytes} bytes. Delete some of them.`);
    }
    const checked = checkShape(shape ?? [given.length], given.length);
    const id = `a${this.nextId++}-${this.visit}`;
    this.all.set(id, { owner, keep, state: "ready", ...measured(given, checked) });
    this.used += given.byteLength;
    return Object.freeze({ $array: id });
  }
  read(ref) {
    const { array, shape } = this.ready(ref);
    return { array, shape };
  }
  edit(ref) {
    return this.read(ref);
  }
  reshape(ref, shape) {
    const entry = this.ready(ref);
    entry.shape = checkShape(shape, entry.length);
  }
  info(ref) {
    const entry = this.all.get(ref?.$array);
    if (!entry)
      return void 0;
    const { state, type, shape, length, byteLength } = entry;
    return { state, type, shape, length, byteLength };
  }
  take(ref) {
    const entry = this.ready(ref);
    const { array, shape } = entry;
    this.useUp(ref.$array, entry, "moved");
    return { array, shape };
  }
  lend(ref) {
    const id = ref?.$array;
    const entry = this.ready(ref);
    const { array, shape } = entry;
    entry.array = void 0;
    entry.state = "lent";
    let open = true;
    const end = () => {
      const was = open;
      open = false;
      return was && this.all.get(id) === entry;
    };
    return {
      array,
      shape,
      restore: (given, newShape) => {
        if (!isNumberArray(given))
          throw new ArrayError("INVALID_INPUT", "Only typed arrays can be given back.");
        const checked = checkShape(newShape ?? (given.length === entry.length ? shape : [given.length]), given.length);
        if (!end())
          return;
        this.used += given.byteLength - entry.byteLength;
        Object.assign(entry, { state: "ready" }, measured(given, checked));
      },
      lose: () => {
        if (end())
          this.useUp(id, entry, "lost");
      }
    };
  }
  release(ref) {
    return this.remove(ref?.$array);
  }
  parse(value) {
    let given = value;
    if (typeof value === "string")
      try {
        given = JSON.parse(value);
      } catch {
      }
    const id = typeof given === "object" && given !== null ? given.$array : void 0;
    if (typeof id !== "string")
      throw new ArrayError("INVALID_INPUT", `${value === "" ? "An empty value" : "The value"} is not an array.`);
    return { $array: id };
  }
  releaseOwner(owner) {
    for (const [id, entry] of this.all)
      if (entry.owner === owner)
        this.remove(id);
  }
  endRun() {
    for (const [id, { keep }] of this.all)
      if (keep === "run")
        this.remove(id);
  }
  clear() {
    this.all.clear();
    this.gone.clear();
    this.used = 0;
  }
  ready(ref) {
    const entry = this.all.get(ref?.$array);
    if (!entry)
      throw new ArrayError("NOT_FOUND", `There is no array ${String(ref?.$array)}. It was deleted, or the project was stopped.`);
    if (entry.state !== "ready") {
      const [code, text] = PROBLEMS[entry.state];
      throw new ArrayError(code, `The array ${ref.$array} ${text}.`);
    }
    return entry;
  }
  useUp(id, entry, state) {
    this.used -= entry.byteLength;
    entry.array = void 0;
    entry.state = state;
    this.gone.add(id);
    if (this.gone.size > MAX_REMEMBERED)
      this.remove(this.gone.values().next().value);
  }
  remove(id) {
    const entry = this.all.get(id);
    if (!entry)
      return false;
    if (!this.gone.delete(id))
      this.used -= entry.byteLength;
    return this.all.delete(id);
  }
};
function measured(given, shape) {
  const array = isWhole(given) ? given : given.slice();
  return { array, shape, type: kindOf(array), length: array.length, byteLength: array.byteLength };
}

// node_modules/.pnpm/@kubohiroya+turbowarp-arrays@0.1.2/node_modules/@kubohiroya/turbowarp-arrays/lib-module/port.js
var ARRAYS_PORT = Symbol.for("@kubohiroya/turbowarp-arrays/arrays/v1");
function installArrays(runtime) {
  const existing = Reflect.get(runtime, ARRAYS_PORT);
  if (existing)
    return existing;
  const table = new ArrayTable();
  Object.defineProperty(runtime, ARRAYS_PORT, { value: table, configurable: true });
  runtime.on?.("PROJECT_STOP_ALL", () => table.endRun());
  runtime.on?.("RUNTIME_DISPOSED", () => table.clear());
  runtime.on?.("targetWasRemoved", (target) => {
    if (target)
      table.releaseOwner(target.id);
  });
  return table;
}

// src/tasks/buffers.ts
var buffersOf = (arrays) => Object.freeze({
  adopt: (array, owner = "") => arrays.adopt(array, { owner }),
  read: (ref) => arrays.read(ref).array,
  info: (ref) => arrays.info(ref),
  release: (ref) => arrays.release(ref)
});

// src/tasks/builtin-source.ts
var builtin_source_default = '"use strict";(()=>{var Z=Symbol("Comlink.proxy"),xe=Symbol("Comlink.endpoint"),Ee=Symbol("Comlink.releaseProxy"),z=Symbol("Comlink.finalizer"),U=Symbol("Comlink.thrown"),ee=e=>typeof e=="object"&&e!==null||typeof e=="function",Me={canHandle:e=>ee(e)&&e[Z],serialize(e){let{port1:r,port2:t}=new MessageChannel;return _(e,r),[t,[t]]},deserialize(e){return e.start(),V(e)}},ve={canHandle:e=>ee(e)&&U in e,serialize({value:e}){let r;return e instanceof Error?r={isError:!0,value:{message:e.message,name:e.name,stack:e.stack}}:r={isError:!1,value:e},[r,[]]},deserialize(e){throw e.isError?Object.assign(new Error(e.value.message),e.value):e.value}},re=new Map([["proxy",Me],["throw",ve]]);function Pe(e,r){for(let t of e)if(r===t||t==="*"||t instanceof RegExp&&t.test(r))return!0;return!1}function _(e,r=globalThis,t=["*"]){r.addEventListener("message",function s(a){if(!a||!a.data)return;if(!Pe(t,a.origin)){console.warn(`Invalid origin \'${a.origin}\' for comlink proxy`);return}let{id:n,type:c,path:m}=Object.assign({path:[]},a.data),l=(a.data.argumentList||[]).map(T),i;try{let u=m.slice(0,-1).reduce((o,h)=>o[h],e),f=m.reduce((o,h)=>o[h],e);switch(c){case"GET":i=f;break;case"SET":u[m.slice(-1)[0]]=T(a.data.value),i=!0;break;case"APPLY":i=f.apply(u,l);break;case"CONSTRUCT":{let o=new f(...l);i=Ue(o)}break;case"ENDPOINT":{let{port1:o,port2:h}=new MessageChannel;_(e,h),i=j(o,[o])}break;case"RELEASE":i=void 0;break;default:return}}catch(u){i={value:u,[U]:0}}Promise.resolve(i).catch(u=>({value:u,[U]:0})).then(u=>{let[f,o]=N(u);r.postMessage(Object.assign(Object.assign({},f),{id:n}),o),c==="RELEASE"&&(r.removeEventListener("message",s),te(r),z in e&&typeof e[z]=="function"&&e[z]())}).catch(u=>{let[f,o]=N({value:new TypeError("Unserializable return value"),[U]:0});r.postMessage(Object.assign(Object.assign({},f),{id:n}),o)})}),r.start&&r.start()}function Re(e){return e.constructor.name==="MessagePort"}function te(e){Re(e)&&e.close()}function V(e,r){let t=new Map;return e.addEventListener("message",function(a){let{data:n}=a;if(!n||!n.id)return;let c=t.get(n.id);if(c)try{c(n)}finally{t.delete(n.id)}}),H(e,t,[],r)}function I(e){if(e)throw new Error("Proxy has been released and is not useable")}function ne(e){return M(e,new Map,{type:"RELEASE"}).then(()=>{te(e)})}var L=new WeakMap,C="FinalizationRegistry"in globalThis&&new FinalizationRegistry(e=>{let r=(L.get(e)||0)-1;L.set(e,r),r===0&&ne(e)});function Oe(e,r){let t=(L.get(r)||0)+1;L.set(r,t),C&&C.register(e,r,e)}function Se(e){C&&C.unregister(e)}function H(e,r,t=[],s=function(){}){let a=!1,n=new Proxy(s,{get(c,m){if(I(a),m===Ee)return()=>{Se(n),ne(e),r.clear(),a=!0};if(m==="then"){if(t.length===0)return{then:()=>n};let l=M(e,r,{type:"GET",path:t.map(i=>i.toString())}).then(T);return l.then.bind(l)}return H(e,r,[...t,m])},set(c,m,l){I(a);let[i,u]=N(l);return M(e,r,{type:"SET",path:[...t,m].map(f=>f.toString()),value:i},u).then(T)},apply(c,m,l){I(a);let i=t[t.length-1];if(i===xe)return M(e,r,{type:"ENDPOINT"}).then(T);if(i==="bind")return H(e,r,t.slice(0,-1));let[u,f]=J(l);return M(e,r,{type:"APPLY",path:t.map(o=>o.toString()),argumentList:u},f).then(T)},construct(c,m){I(a);let[l,i]=J(m);return M(e,r,{type:"CONSTRUCT",path:t.map(u=>u.toString()),argumentList:l},i).then(T)}});return Oe(n,e),n}function Ie(e){return Array.prototype.concat.apply([],e)}function J(e){let r=e.map(N);return[r.map(t=>t[0]),Ie(r.map(t=>t[1]))]}var se=new WeakMap;function j(e,r){return se.set(e,r),e}function Ue(e){return Object.assign(e,{[Z]:!0})}function N(e){for(let[r,t]of re)if(t.canHandle(e)){let[s,a]=t.serialize(e);return[{type:"HANDLER",name:r,value:s},a]}return[{type:"RAW",value:e},se.get(e)||[]]}function T(e){switch(e.type){case"HANDLER":return re.get(e.name).deserialize(e.value);case"RAW":return e.value}}function M(e,r,t,s){return new Promise(a=>{let n=Le();r.set(n,a),e.start&&e.start(),e.postMessage(Object.assign({id:n},t),s)})}function Le(){return new Array(4).fill(0).map(()=>Math.floor(Math.random()*Number.MAX_SAFE_INTEGER).toString(16)).join("-")}var R=class extends Error{constructor(t,s){super(s);this.code=t;this.name="TaskError"}};function O(e={}){let r=new Set,t=0,s=Object.entries(e).map(([a,n])=>{if(!Ce(n))throw new R("INVALID_INPUT",`${a} is not a typed array.`);let c=Ne(n)&&!r.has(n.buffer)?n:n.slice();return r.add(c.buffer),t+=c.byteLength,[a,c]});return{arrays:Object.fromEntries(s),transfers:[...r],bytes:t}}function Ce(e){return ArrayBuffer.isView(e)&&!(e instanceof DataView)}function Ne({buffer:e,byteLength:r}){return e instanceof ArrayBuffer&&e.byteLength===r}var oe=e=>e instanceof Error?e.message:String(e);var _e=50,je=1024,Be=64*1024*1024;async function G(e,{method:r,data:t,arrays:s,shapes:a={},lent:n},c,m,l=O){let i=n.map(o=>({name:o,array:s[o],bytes:s[o].byteLength})),u=()=>Object.fromEntries(i.filter(({array:o,bytes:h})=>o.byteLength===h).map(({name:o,array:h})=>[o,h])),f=We(c,m,l);try{let o=Object.hasOwn(e,r)?e[r]:void 0;if(!o)throw new Error(`There is no task ${r}.`);m.throwIfAborted();let h=await o({data:t,arrays:s,shapes:a},f.context)??{};return await f.finish(),{ok:!0,data:h.data,arrays:{...u(),...h.arrays},shapes:h.shapes}}catch(o){return{ok:!1,message:oe(o),arrays:u()}}}function We(e,r,t){let s=new Set,a,n=0,c=0,m=-1/0,l;function i(h){let b=new Promise(p=>p(h())),y=b.then(()=>{},()=>{}).then(()=>{s.delete(y)});return s.add(y),b}let u=(h,b)=>{i(h).catch(y=>{a??(a={error:y})}).then(b)},f=(h,b)=>{l=void 0,m=performance.now(),u(()=>e.progress(h,b))};return{context:{signal:r,progress(h,b){performance.now()-m>=_e?f(h,b):l=[h,b]},post(h,b,y,p){let d=t(y);if(n>=je||n>0&&c+d.bytes>Be)throw new R("LIMIT","Too much was posted at once. Use emit, which waits.");n++,c+=d.bytes,u(()=>e.post(h,b,d.arrays,p),()=>{n--,c-=d.bytes})},async emit(h,b,y,p){r.throwIfAborted(),await Y(i(()=>e.emit(h,b,t(y).arrays,p)),r)},async call(h,b,y,p){return r.throwIfAborted(),Y(i(()=>e.call(h,b,t(y).arrays,p)),r)}},async finish(){for(l&&f(...l);s.size;)await Y(Promise.all(s),r);if(a)throw a.error}}}async function Y(e,r){let t,s=new Promise((a,n)=>{t=()=>n(r.reason)});r.addEventListener("abort",t,{once:!0}),r.aborted&&t();try{return await Promise.race([e,s])}finally{r.removeEventListener("abort",t)}}var v=e=>e,$e=e=>{let r=O(e);return j(r.arrays,r.transfers),r};function ie(e,r){let t=new Map;_({async run(a,n){if(a.protocol!==1)throw new Error(`This Worker module speaks protocol ${1}, not ${a.protocol}.`);let c=new AbortController;t.set(a.job,c);try{let m=await G(e,a,V(n),c.signal,$e),{arrays:l,transfers:i}=O(m.arrays);return j({...m,arrays:l},i)}finally{t.delete(a.job),n.close()}},cancel(a){t.get(a)?.abort(new DOMException("The task was cancelled.","AbortError"))}},r)}var Fe=65536;function ce(e,r){let t=Math.ceil((r-e.buffer.byteLength)/Fe);t>0&&e.grow(t)}function ue(e,r,t,s){return new r(e.buffer,t,s).slice()}function x(e,r,t,s){if(!Number.isInteger(e)||e<r||e>t)throw new RangeError(`${s} must be an integer in [${r}, ${t}]`)}function S(e,r,t){x(e.width,1,1024,"width"),x(e.height,1,1024,"height"),x(e.iterations,1,4096,"iterations"),x(r,0,e.height-1,"start"),x(t,r+1,e.height,"end");let{minX:s=-2,maxX:a=1,minY:n=-1.2,maxY:c=1.2}=e;if(![s,a,n,c,a-s,c-n].every(Number.isFinite)||a<=s||c<=n)throw new RangeError("Invalid complex plane bounds")}function Xe(e,r=0,t=e.height){S(e,r,t);let{width:s,height:a,iterations:n,minX:c=-2,maxX:m=1,minY:l=-1.2,maxY:i=1.2}=e,u=new Uint16Array(s*(t-r)),f=0;for(let o=r;o<t;o++){let h=l+(i-l)*o/a;for(let b=0;b<s;b++){let y=c+(m-c)*b/s,p=0,d=0,g=0;for(;g<n&&p*p+d*d<=4;){let A=p*p-d*d+y;d=2*p*d+h,p=A,g++}u[f++]=g}}return u}function De(e,r){let t=new Uint8ClampedArray(4*e.length),s=0;for(let a of e){let n=a===r?0:a*12%256;t[s++]=n,t[s++]=n>>1,t[s++]=n>>2,t[s++]=255}return t}function le(e,r=0,t=e.height){return De(Xe(e,r,t),e.iterations)}var fe=new Uint8Array([0,97,115,109,1,0,0,0,1,13,1,96,9,127,127,127,127,127,124,124,124,124,0,3,2,1,0,5,4,1,1,1,65,7,19,2,6,114,101,110,100,101,114,0,0,6,109,101,109,111,114,121,2,0,10,245,1,1,242,1,2,3,127,6,124,65,128,128,4,33,11,3,64,32,3,32,4,72,4,64,32,7,32,8,32,7,161,32,3,183,162,32,1,183,163,160,33,14,65,0,33,10,3,64,32,0,32,10,74,4,64,32,5,32,6,32,5,161,32,10,183,162,32,0,183,163,160,33,15,68,0,0,0,0,0,0,0,0,33,12,68,0,0,0,0,0,0,0,0,33,13,65,0,33,9,3,64,32,2,32,9,74,32,12,32,12,162,34,16,32,13,32,13,162,34,17,160,68,0,0,0,0,0,0,16,64,101,113,4,64,32,12,32,12,160,32,13,162,32,14,160,33,13,32,16,32,17,161,32,15,160,33,12,32,9,65,1,106,33,9,12,1,11,11,32,11,32,9,65,12,108,65,255,1,113,65,0,32,2,32,9,71,27,34,9,65,1,117,65,8,116,32,9,114,32,9,65,2,117,65,16,116,114,65,128,128,128,120,114,54,2,0,32,11,65,4,106,33,11,32,10,65,1,106,33,10,12,1,11,11,32,3,65,1,106,33,3,12,1,11,11,11]);var K=65536,B=class{clear(){this.instance=void 0}render(r,t=0,s=r.height){S(r,t,s);let a=4*r.width*(s-t),n=performance.now();try{this.instance??(this.instance=new WebAssembly.Instance(new WebAssembly.Module(fe)).exports);let i=this.instance.memory,u=Math.ceil((K+a-i.buffer.byteLength)/K);u>0&&i.grow(u)}catch(i){throw new Error(`WebAssembly unavailable: ${String(i)}`)}let c=performance.now();this.instance.render(r.width,r.height,r.iterations,t,s,r.minX??-2,r.maxX??1,r.minY??-1.2,r.maxY??1.2);let m=performance.now();return{rgba:new Uint8ClampedArray(this.instance.memory.buffer,K,a).slice(),started:c,finished:m,initMs:c-n,copyMs:performance.now()-m}}};var me=new Uint8Array([0,97,115,109,1,0,0,0,1,12,2,96,1,127,0,96,3,127,127,127,1,127,2,16,1,3,101,110,118,8,112,114,111,103,114,101,115,115,0,0,3,2,1,1,5,5,1,1,1,129,16,7,20,2,7,97,118,101,114,97,103,101,0,1,6,109,101,109,111,114,121,2,0,10,231,1,1,228,1,1,9,127,65,128,128,4,33,4,32,0,65,2,116,34,10,32,1,108,34,3,65,128,128,4,106,34,0,65,128,128,4,32,3,252,10,0,0,65,1,33,7,3,64,32,2,32,7,78,4,64,65,1,33,9,3,64,32,9,32,1,65,1,107,72,4,64,32,9,65,1,106,32,10,108,65,4,107,33,5,32,9,32,10,108,65,4,106,33,8,3,64,32,5,32,8,75,4,64,65,0,33,6,32,4,32,8,106,34,3,32,10,107,33,11,3,64,32,11,32,3,32,10,106,77,4,64,32,6,32,11,45,0,4,32,11,65,4,107,45,0,0,32,11,45,0,0,106,106,106,33,6,32,10,32,11,106,33,11,12,1,11,11,32,0,32,8,106,32,6,65,9,110,58,0,0,32,8,65,1,106,33,8,12,1,11,11,32,9,65,1,106,33,9,12,1,11,11,32,4,33,3,32,0,33,4,32,3,33,0,32,7,16,0,32,7,65,1,106,33,7,12,1,11,11,32,4,11]);function he(e,r,t,s,a){let n=e,c=e.slice(),m=r*4;for(let l=1;l<=s;l++){for(let i=1;i<t-1;i++)for(let u=i*m+4;u<(i+1)*m-4;u++){let f=0;for(let o=u-m;o<=u+m;o+=m)f+=n[o-4]+n[o]+n[o+4];c[u]=Math.floor(f/9)}[n,c]=[c,n],a(l)}return n}var w=class{constructor(r,t){if(r!==void 0&&(typeof r!="object"||r===null||Array.isArray(r)))throw new TypeError("The settings must be an object such as {}.");this.given=r??{};let s=Object.keys(this.given).find(a=>!t.includes(a));if(s!==void 0)throw new RangeError(`There is no setting ${s}. Use ${t.join(", ")}.`)}has(r){return this.get(r)!==void 0}get(r){return Object.hasOwn(this.given,r)?this.given[r]??void 0:void 0}number(r,t,s,a){let n=this.get(r)??t;if(typeof n!="number"||!(n>=s&&n<=a))throw new RangeError(`${r} must be a number from ${s} to ${a}.`);return n}whole(r,t,s,a){let n=this.number(r,t,s,a);if(!Number.isInteger(n))throw new RangeError(`${r} must be a whole number.`);return n}flag(r){let t=this.get(r)??!1;if(typeof t!="boolean")throw new TypeError(`${r} must be true or false.`);return t}};function k({arrays:e,shapes:r},t="pixels",s={}){let a=e[t],n=r[t],c=n?.length===3&&n[2]===4,m=Number(c?n[0]:s.height),l=Number(c?n[1]:s.width);if(!a||![l,m].every(i=>Number.isInteger(i)&&i>=1&&i<=4096)||a.length!==l*m*4)throw new RangeError(`${t} must be a picture of 1 to 4096 pixels in each direction, with four numbers for each pixel.`);if(!(a instanceof Uint8ClampedArray||a instanceof Uint8Array))throw new TypeError(`${t} must have the type color or u8.`);return{pixels:new Uint8ClampedArray(a.buffer,a.byteOffset,a.length),width:l,height:m,shape:[m,l,4]}}function be({arrays:e,shapes:r},t="numbers"){let s=W(e[t],t),a=r[t];if(a?.length!==3||a[2]!==4)return s;let n=new Float64Array(s.length/4*3);for(let c=0,m=0;c<s.length;c+=4)for(let l=0;l<3;l++)n[m++]=s[c+l];return n}function W(e,r){if(!e||e instanceof BigInt64Array||e instanceof BigUint64Array)throw new TypeError(`${r} must be an array without 64-bit integers.`);for(let t=0;t<e.length;t++)if(!Number.isFinite(e[t]))throw new RangeError(`${r} has no finite number at ${t}.`);return e}var pe=65536,ze,ye,de=v({async mandelbrot({data:e},r){let{params:t,start:s=0,end:a=t.height,rows:n=16,engine:c="js"}=e;if(S(t,s,a),!Number.isInteger(n)||n<1)throw new RangeError("rows must be a whole number from 1");let m=t.width*4,l=new Uint8ClampedArray((a-s)*m);for(let i=s;i<a;i+=n){r.signal.throwIfAborted();let u=Math.min(a,i+n),f=c==="wasm"?(ze??(ze=new B)).render(t,i,u).rgba:le(t,i,u);l.set(f,(i-s)*m),await r.emit("band",{start:i,end:u},{rgba:f},{rgba:[u-i,t.width,4]}),r.progress(u-s,a-s)}return{data:{start:s,end:a},arrays:{rgba:l},shapes:{rgba:[a-s,t.width,4]}}},average(e,r){let{times:t,engine:s="wasm",...a}=e.data,{pixels:n,width:c,height:m,shape:l}=k(e,"pixels",a);x(t,0,1e4,"times");let i={pixels:l},u=b=>r.progress(b,t);if(s==="js")return{arrays:{pixels:he(n,c,m,t,u)},shapes:i};ye??(ye=new WebAssembly.Module(me));let{memory:f,average:o}=new WebAssembly.Instance(ye,{env:{progress:u}}).exports;ce(f,pe+2*n.length),new Uint8Array(f.buffer).set(n,pe);let h=o(c,m,t);return{arrays:{pixels:ue(f,Uint8ClampedArray,h,n.length)},shapes:i}}});var ge=(e,r)=>.299*e[r]+.587*e[r+1]+.114*e[r+2],He=7,Ve=1e4,we=v({adjust(e){let r=new w(e.data,["brightness","contrast","gray","threshold","invert"]),{pixels:t,shape:s}=k(e),a=r.number("brightness",0,-255,255),n=r.number("contrast",1,0,100),c=r.flag("gray"),m=r.flag("invert"),l=r.has("threshold")?r.number("threshold",128,0,256):void 0,i=Uint8ClampedArray.from({length:256},(f,o)=>(o+a-127.5)*n+127.5),u=f=>m?255-f:f;for(let f=0;f<t.length;f+=4){for(let o=f;o<f+3;o++)t[o]=i[t[o]];if(c||l!==void 0){let o=ge(t,f);t.fill(u(l===void 0?o:o>=l?255:0),f,f+3)}else if(m)for(let o=f;o<f+3;o++)t[o]=255-t[o]}return{arrays:{pixels:t},shapes:{pixels:s}}},edges(e){let r=new w(e.data,["strength","invert"]),{pixels:t,width:s,height:a,shape:n}=k(e),c=r.number("strength",1,0,100)/4,m=r.flag("invert"),l=s+2,i=new Float32Array(l*(a+2));for(let u=-1;u<=a;u++)for(let f=-1;f<=s;f++){let o=(Math.min(a-1,Math.max(0,u))*s+Math.min(s-1,Math.max(0,f)))*4;i[(u+1)*l+f+1]=255+(ge(t,o)-255)*t[o+3]/255}for(let u=0;u<a;u++)for(let f=0;f<s;f++){let o=u*l+f,h=o+l,b=h+l,y=i[o+2]+2*i[h+2]+i[b+2]-i[o]-2*i[h]-i[b],p=i[b]+2*i[b+1]+i[b+2]-i[o]-2*i[o+1]-i[o+2],d=Math.min(255,Math.sqrt(y*y+p*p)*c),g=(u*s+f)*4;t.fill(m?d:255-d,g,g+3)}return{arrays:{pixels:t},shapes:{pixels:n}}},difference(e){let r=new w(e.data,["threshold"]),{pixels:t,width:s,height:a,shape:n}=k(e),c=k(e,"other");if(c.width!==s||c.height!==a)throw new RangeError("Both pictures must have the same size.");let m=r.number("threshold",30,0,255),l=new Uint8ClampedArray(t.length),i=0,u=s,f=a,o=-1,h=-1;for(let b=0;b<t.length;b+=4){let y=t[b+3]>0||c.pixels[b+3]>0,p=0;for(let A=b;A<b+4;A++)p=Math.max(p,Math.abs(t[A]-c.pixels[A]));if(!y||p<=m)continue;l[b]=l[b+3]=255,i++;let d=b/4%s,g=Math.floor(b/4/s);u=Math.min(u,d),o=Math.max(o,d),f=Math.min(f,g),h=Math.max(h,g)}return{data:{count:i,percent:100*i/(s*a),...i?{left:u,top:f,width:o-u+1,height:h-f+1}:{}},arrays:{marks:l},shapes:{marks:n}}},regions(e){let r=new w(e.data,["color","tolerance","smallest"]),{pixels:t,width:s,height:a}=k(e),n=Ye(r.get("color")??"#ff0000"),c=r.number("tolerance",60,0,255),m=r.number("smallest",20,1,s*a),l=new Uint8Array(s*a);for(let o=0,h=0;o<l.length;o++,h+=4)l[o]=Number(t[h+3]>=128&&n.every((b,y)=>Math.abs(t[h+y]-b)<=c));let i=[],u=new Int32Array(l.length);for(let o=0;o<l.length;o++){if(!l[o])continue;let h=1,b=0,y=0,p=0,d=s,g=a,A=0,$=0;for(u[0]=o,l[o]=0;h;){let Q=u[--h],E=Q%s,P=(Q-E)/s;b++,y+=E,p+=P,d=Math.min(d,E),A=Math.max(A,E),g=Math.min(g,P),$=Math.max($,P);for(let F=Math.max(0,P-1);F<=Math.min(a-1,P+1);F++)for(let X=Math.max(0,E-1);X<=Math.min(s-1,E+1);X++){let D=F*s+X;l[D]&&(l[D]=0,u[h++]=D)}}b>=m&&i.push([y/b,p/b,d,g,A-d+1,$-g+1,b])}let f=i.sort((o,h)=>h[6]-o[6]).slice(0,Ve);return{data:{count:i.length},arrays:{regions:Float64Array.from(f.flat())},shapes:{regions:[f.length,He]}}}});function Ye(e){let r=typeof e=="string"?/^#([\\da-f]{6})$/iu.exec(e)?.[1]:void 0;if(r)return[0,2,4].map(t=>parseInt(r.slice(t,t+2),16));if(Array.isArray(e)&&e.length===3&&e.every(t=>typeof t=="number"&&t>=0&&t<=255))return e;throw new RangeError("color must be like #ff0000 or [255,0,0].")}function Ae(e){let r=2654435769,t=608135816,s=3084996962,a=e|0,n=()=>{let c=r+t+a|0;return a=a+1|0,r=t^t>>>9,t=s+(s<<3)|0,s=(s<<21|s>>>11)+c|0,c>>>0};for(let c=0;c<15;c++)n();return c=>Math.floor(n()/2**32*c)}var ke=2**20,Te=v({statistics(e){let r=new w(e.data,["bins","from","to"]),t=be(e);if(!t.length)throw new RangeError("The array is empty.");let s=Float64Array.from(t).sort(),a=o=>{let h=(s.length-1)*o,b=Math.floor(h);return s[b]+(s[Math.min(b+1,s.length-1)]-s[b])*(h-b)},n=0,c=0;for(let o=0;o<s.length;o++){let h=s[o]-n;n+=h/(o+1),c+=h*(s[o]-n)}let m=r.whole("bins",10,1,65536),l=Number.MAX_VALUE,i=r.number("from",s[0],-l,l),u=r.number("to",s.at(-1),-l,l);if(i>u)throw new RangeError("from must not be larger than to.");let f=new Uint32Array(m);for(let o of s)o>=i&&o<=u&&f[u>i?Math.min(m-1,Math.floor((o-i)/(u-i)*m)):0]++;return{data:{median:a(.5),quarter:a(.25),threeQuarters:a(.75),deviation:Math.sqrt(c/s.length),from:i,to:u},arrays:{counts:f}}},sort(e){let r=new w(e.data,["descending","by"]),t=W(e.arrays.numbers,"numbers"),s=e.shapes.numbers??[t.length];if(s.length>2)throw new RangeError("A picture cannot be sorted.");let[a=0,n=1]=s,c=n>0?r.whole("by",0,0,n-1):0,m=r.flag("descending")?-1:1,l=Float64Array.from({length:a},(f,o)=>t[o*n+c]),i=Uint32Array.from({length:a},(f,o)=>o).sort((f,o)=>m*(l[f]-l[o])||f-o),u=t.slice();for(let f=0;f<a;f++){let o=i[f]*n;for(let h=0;h<n;h++)u[f*n+h]=t[o+h]}return{arrays:{numbers:u,order:i},shapes:{numbers:s}}},shuffle(e){let r=new w(e.data,["seed"]),t=q(e.arrays.numbers,"numbers"),s=e.shapes.numbers??[t.length];if(s.length>2)throw new RangeError("A picture cannot be shuffled.");let[a=0,n=1]=s,c=r.whole("seed",Math.floor(Math.random()*2**32),0,2**32-1),m=Ae(c),l=new Uint32Array(a);for(let u=0;u<a;u++)l[u]=u;for(let u=a-1;u>0;u--){let f=m(u+1),o=l[u];l[u]=l[f],l[f]=o}let i=t.slice();for(let u=0;u<a;u++){let f=l[u]*n;for(let o=0;o<n;o++)i[u*n+o]=t[f+o]}return{data:{seed:c},arrays:{numbers:i,order:l},shapes:{numbers:s}}},swap(e){new w(e.data,[]);let r=q(e.arrays.numbers,"numbers"),[t,s]=["first","second"].map(n=>{let c=q(e.arrays[n],n);for(let m=0;m<c.length;m++){let l=Number(c[m]);if(!(Number.isInteger(l)&&l>=0&&l<r.length))throw new RangeError(`${n} has ${l} at ${m}, but the places in numbers go from 0 to ${r.length-1}.`)}return c}),a=Math.min(t.length,s.length);for(let n=0;n<a;n++){let c=Number(t[n]),m=Number(s[n]),l=r[c];r[c]=r[m],r[m]=l}return{data:{count:a},arrays:{numbers:r},shapes:{numbers:e.shapes.numbers??[r.length]}}},spectrum(e){let r=new w(e.data,["rate"]),t=W(e.arrays.numbers,"numbers");if(t.length<4||t.length>ke)throw new RangeError(`The array must have 4 to ${ke} numbers.`);let s=r.number("rate",t.length,Number.MIN_VALUE,1e9),a=2**Math.ceil(Math.log2(t.length)),n=new Float64Array(a),c=new Float64Array(a),m=0,l=0;for(let o of t)m+=o/t.length;for(let o=0;o<t.length;o++){let h=.5-.5*Math.cos(2*Math.PI*o/t.length);l+=h,n[o]=(t[o]-m)*h}Ge(n,c);let i=Float64Array.from({length:a/2+1},(o,h)=>Math.hypot(n[h],c[h])/l),u=1;for(let o=2;o<i.length;o++)i[o]>i[u]&&(u=o);for(let o=1;o<a/2;o++)i[o]*=2;i[0]=Math.abs(m);let f=s/a;return{data:{peak:i[u]>1e-9*i[0]?u*f:0,level:i[u],step:f},arrays:{levels:i}}}});function q(e,r){if(!e)throw new TypeError(`${r} must be an array.`);return e}function Ge(e,r){let t=e.length;for(let n=1,c=0;n<t;n++){let m=t>>1;for(;c&m;m>>=1)c^=m;c^=m,!(n>=c)&&([e[n],e[c]]=[e[c],e[n]],[r[n],r[c]]=[r[c],r[n]])}let s=Float64Array.from({length:t/2},(n,c)=>Math.cos(2*Math.PI*c/t)),a=Float64Array.from({length:t/2},(n,c)=>-Math.sin(2*Math.PI*c/t));for(let n=1;n<t;n*=2){let c=t/n/2;for(let m=0;m<t;m+=2*n)for(let l=0;l<n;l++){let i=m+l,u=i+n,f=s[l*c],o=a[l*c],h=e[u]*f-r[u]*o,b=e[u]*o+r[u]*f;e[u]=e[i]-h,r[u]=r[i]-b,e[i]=e[i]+h,r[i]=r[i]+b}}}ie({...de,...we,...Te});})();\n/*! Adapted from https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu/blob/1e2c298d597e73099a5b82afee1a232abe367606/src/mandelbrot.ts\nbenchmark-webworker-wasm-webgpu is published under the MIT License (MIT).\n\n(c) 2025 Hiroya Kubo\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n*/\n/*! Adapted from https://github.com/kubohiroya/vite-react-comlink-worker-assemblyscript-webgpu-boilerplate/blob/1d24921/src/benchmark/js/applyAverageFilterDoubleBuffered.ts\nvite-react-comlink-worker-assemblyscript-webgpu-boilerplate is published under the MIT License (MIT).\n\n(c) 2024 Hiroya Kubo\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n*/\n/*! Bundled license information:\n\ncomlink/dist/esm/comlink.mjs:\n  (**\n   * @license\n   * Copyright 2019 Google LLC\n   * SPDX-License-Identifier: Apache-2.0\n   *)\n*/\n';

// src/tasks/builtin.ts
var pixels = { buffers: ["pixels"] };
var numbers = { buffers: ["numbers"] };
var builtinModules = [
  { id: "parallel", source: builtin_source_default, methods: ["mandelbrot", "average"], uses: { average: pixels } },
  {
    id: "image",
    source: builtin_source_default,
    methods: ["adjust", "edges", "difference", "regions"],
    uses: { adjust: pixels, edges: pixels, difference: { buffers: ["pixels", "other"] }, regions: pixels }
  },
  {
    id: "numbers",
    source: builtin_source_default,
    methods: ["statistics", "sort", "shuffle", "swap", "spectrum"],
    uses: { statistics: numbers, sort: numbers, shuffle: numbers, swap: { buffers: ["numbers", "first", "second"] }, spectrum: numbers }
  }
];

// src/tasks/protocol.ts
var TASK_PROTOCOL = 1;
var TaskError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "TaskError";
  }
};
function pack(arrays = {}) {
  const buffers = /* @__PURE__ */ new Set();
  let bytes = 0;
  const entries = Object.entries(arrays).map(([name, array]) => {
    if (!isTaskArray(array)) throw new TaskError("INVALID_INPUT", `${name} is not a typed array.`);
    const own = isWhole2(array) && !buffers.has(array.buffer) ? array : array.slice();
    buffers.add(own.buffer);
    bytes += own.byteLength;
    return [name, own];
  });
  return { arrays: Object.fromEntries(entries), transfers: [...buffers], bytes };
}
function isTaskArray(value) {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}
function isWhole2({ buffer, byteLength }) {
  return buffer instanceof ArrayBuffer && buffer.byteLength === byteLength;
}
function codeOf(error) {
  const code = error instanceof Error ? Reflect.get(error, "code") : void 0;
  return typeof code === "string" ? code : void 0;
}
var messageOf = (error) => error instanceof Error ? error.message : String(error);

// src/tasks/runner.ts
var DEFAULT_TIMEOUT_MS = 3e4;
var MAX_TIMEOUT_MS = 2 ** 31 - 1;
var NAME = /^[a-z0-9][a-z0-9._-]*$/iu;
var TaskRunner = class {
  constructor(options) {
    this.options = options;
    this.modules = /* @__PURE__ */ new Map();
    this.queue = [];
    this.slots = /* @__PURE__ */ new Set();
    this.nextId = 1;
    this.arrays = options.arrays ?? installArrays({});
    this.size = Math.max(1, options.workers ?? Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
    this.maxQueued = options.maxQueued ?? 256;
    this.idleMs = options.idleMs ?? 3e4;
    this.graceMs = options.graceMs ?? 200;
  }
  get liveWorkers() {
    return this.slots.size;
  }
  /** Registering the same module again changes nothing. Returns a function that removes it. */
  register({ id, source, methods, uses = {} }) {
    if (!NAME.test(id) || !source || !methods.length || !methods.every((name) => NAME.test(name))) {
      throw new TaskError("INVALID_INPUT", "A Worker module needs an id, a source and the names of its methods.");
    }
    if (!Object.keys(uses).every((name) => methods.includes(name))) {
      throw new TaskError("INVALID_INPUT", "Only a method of the module can declare what it uses.");
    }
    const known = this.modules.get(id);
    if (known && (known.source !== source || known.methods.join() !== methods.join() || JSON.stringify(known.uses) !== JSON.stringify(uses))) {
      throw new TaskError("DUPLICATE", `Another Worker module has the id ${id}.`);
    }
    const module = known ?? { id, source, methods: [...methods], uses: structuredClone(uses) };
    this.modules.set(id, module);
    return () => {
      if (this.modules.get(id) !== module) return;
      this.modules.delete(id);
      this.stopNow((job) => job.module === module, "The Worker module was removed.");
      for (const slot of [...this.slots]) if (slot.module === module) this.end(slot);
    };
  }
  has(task) {
    return this.find(task) !== void 0;
  }
  /** The names of all tasks. */
  list() {
    return [...this.modules.values()].flatMap(({ id, methods }) => methods.map((method) => `${id}/${method}`));
  }
  /** What a task declares. Undefined if there is no such task. */
  uses(task) {
    const found = this.find(task);
    return found && (Object.hasOwn(found.module.uses, found.method) ? found.module.uses[found.method] : {});
  }
  /** Throws without touching any array if the task cannot be queued. */
  submit(request2, hooks = {}) {
    const found = this.find(request2.task);
    if (!found) throw new TaskError("UNKNOWN_TASK", `There is no task ${request2.task}.`);
    const { timeoutMs = DEFAULT_TIMEOUT_MS, owner = "", data } = request2;
    if (!(timeoutMs >= 0)) throw new TaskError("INVALID_INPUT", "The time limit must be 0 or more.");
    if (this.queue.length >= this.maxQueued) throw new TaskError("QUEUE_FULL", `${this.maxQueued} tasks are waiting already.`);
    const { arrays, shapes, lent } = this.collect(request2.buffers ?? {});
    let finish;
    const done = new Promise((resolve) => {
      finish = resolve;
    });
    const job = {
      id: this.nextId++,
      ...found,
      data,
      owner,
      arrays,
      shapes,
      lent,
      hooks,
      finish,
      timeoutMs: Math.min(timeoutMs, MAX_TIMEOUT_MS),
      state: "queued",
      stopped: void 0,
      submitted: performance.now(),
      started: void 0,
      timer: void 0,
      port: void 0,
      slot: void 0
    };
    this.queue.push(job);
    this.pump();
    return {
      id: job.id,
      done,
      get state() {
        return job.state;
      },
      cancel: (reason = "The task was cancelled.") => this.stop(job, new TaskError("CANCELLED", reason))
    };
  }
  /** Ends the tasks of a sprite or clone that is no longer there. The arrays follow their owner by themselves. */
  releaseOwner(owner) {
    this.stopNow((job) => job.owner === owner, "The owner of the task was removed.");
  }
  /** Ends all tasks and Workers at once. Modules stay registered. */
  reset(reason = "The project was stopped.") {
    this.stopNow(() => true, reason);
    for (const slot of [...this.slots]) this.end(slot);
  }
  find(task) {
    const [id = "", method = "", ...rest] = String(task).split("/");
    const module = this.modules.get(id);
    return module?.methods.includes(method) && !rest.length ? { module, method } : void 0;
  }
  collect(inputs) {
    const entries = Object.entries(inputs).map(([name, { buffer, mode = "copy" }]) => ({ name, buffer, mode }));
    const uses = /* @__PURE__ */ new Map();
    const shapes = {};
    for (const { name, buffer, mode } of entries) {
      if (!["copy", "move", "lend"].includes(mode)) throw new TaskError("INVALID_INPUT", "Use copy, move or lend.");
      shapes[name] = this.arrays.read(buffer).shape;
      uses.set(buffer.$array, (uses.get(buffer.$array) ?? 0) + 1);
    }
    if (entries.some(({ buffer, mode }) => mode !== "copy" && uses.get(buffer.$array) > 1)) {
      throw new TaskError("INVALID_INPUT", "An array that is moved or lent can only be given once.");
    }
    const copies = new Map(entries.filter(({ mode }) => mode === "copy").map(({ name, buffer }) => [name, this.arrays.read(buffer).array.slice()]));
    const lent = [];
    const arrays = Object.fromEntries(entries.map(({ name, buffer, mode }) => {
      if (mode === "copy") return [name, copies.get(name)];
      if (mode === "move") return [name, this.arrays.take(buffer).array];
      const loan = this.arrays.lend(buffer);
      lent.push({ name, ref: buffer, loan, byteLength: loan.array.byteLength });
      return [name, loan.array];
    }));
    return { arrays, shapes, lent };
  }
  pump() {
    while (this.queue.length) {
      const job = this.queue[0];
      const slots = [...this.slots];
      let slot = slots.find((candidate) => !candidate.job && candidate.module === job.module);
      if (!slot) {
        if (slots.length >= this.size) {
          const unused = slots.find((candidate) => !candidate.job);
          if (!unused) return;
          this.end(unused);
        }
        try {
          slot = this.start(job.module);
        } catch (error) {
          this.queue.shift();
          this.settle(job, new TaskError("UNAVAILABLE", `A Worker cannot be started here: ${messageOf(error)}`));
          continue;
        }
      }
      this.queue.shift();
      void this.run(slot, job);
    }
  }
  start(module) {
    const worker = this.options.createWorker(module.source);
    const slot = {
      module,
      worker,
      api: wrap(worker),
      job: void 0,
      proven: false,
      idle: void 0,
      fail: void 0
    };
    const lost = (event) => {
      const { message = "" } = event;
      const detail = message ? `: ${message}` : ".";
      this.end(slot, slot.proven ? new TaskError("WORKER_LOST", `The Worker stopped${detail}`) : new TaskError("UNAVAILABLE", `A Worker cannot run here${detail}`));
    };
    worker.addEventListener("error", lost);
    worker.addEventListener("messageerror", lost);
    this.slots.add(slot);
    return slot;
  }
  async run(slot, job) {
    clearTimeout(slot.idle);
    slot.job = job;
    job.slot = slot;
    job.state = "running";
    job.started = performance.now();
    if (job.timeoutMs) {
      job.timer = setTimeout(() => this.stop(
        job,
        new TaskError("TIMEOUT", `The task did not finish within ${job.timeoutMs / 1e3} seconds.`)
      ), job.timeoutMs);
    }
    const { port1, port2 } = new MessageChannel();
    job.port = port1;
    expose(hostFor(job), port1);
    let response;
    try {
      const { arrays, transfers } = pack(job.arrays);
      const ended2 = new Promise((_, reject) => {
        slot.fail = reject;
      });
      response = await Promise.race([ended2, slot.api.run(transfer({
        protocol: TASK_PROTOCOL,
        job: job.id,
        method: job.method,
        data: job.data,
        arrays,
        shapes: job.shapes,
        lent: job.lent.map(({ name }) => name)
      }, transfers), transfer(port2, [port2]))]);
    } catch (error) {
      this.end(slot);
      this.settle(job, error instanceof TaskError ? error : new TaskError("TASK_FAILED", messageOf(error)));
      this.pump();
      return;
    }
    slot.proven = true;
    slot.job = void 0;
    slot.fail = void 0;
    if (!response.ok) this.end(slot);
    else slot.idle = setTimeout(() => this.end(slot), this.idleMs);
    this.settle(job, response);
    this.pump();
  }
  /** Lets a running task end by itself first, so that it can give back what it was lent. */
  stop(job, error) {
    if (job.stopped || job.state !== "queued" && job.state !== "running") return;
    job.stopped = error;
    clearTimeout(job.timer);
    const { slot } = job;
    if (!slot) {
      this.queue.splice(this.queue.indexOf(job), 1);
      this.settle(job, error);
      return;
    }
    void Promise.resolve(slot.api.cancel(job.id)).catch(() => void 0);
    job.timer = setTimeout(() => this.end(slot, error), this.graceMs);
  }
  stopNow(matches, reason) {
    const error = new TaskError("CANCELLED", reason);
    for (const job of this.queue.filter(matches)) this.stop(job, error);
    for (const slot of [...this.slots]) {
      const { job } = slot;
      if (!job || !matches(job)) continue;
      job.stopped ??= error;
      this.end(slot, job.stopped);
      this.settle(job, job.stopped);
    }
  }
  end(slot, error) {
    if (!this.slots.delete(slot)) return;
    clearTimeout(slot.idle);
    slot.worker.terminate();
    slot.api[releaseProxy]();
    slot.fail?.(error ?? new TaskError("WORKER_LOST", "The Worker was ended."));
  }
  settle(job, given) {
    if (job.state !== "queued" && job.state !== "running") return;
    clearTimeout(job.timer);
    job.port?.close();
    let result = given;
    const received = result instanceof TaskError ? {} : result.arrays;
    const shapes = !(result instanceof TaskError) && result.ok ? result.shapes ?? {} : {};
    for (const { name, loan, byteLength } of job.lent) {
      const back = Object.hasOwn(received, name) ? received[name] : loan.array.byteLength === byteLength ? loan.array : void 0;
      if (!back) loan.lose();
      else try {
        loan.restore(back, shapeOf(shapes, name));
      } catch (error) {
        loan.restore(back);
        result = asTaskError(error);
      }
    }
    const now = performance.now();
    const stats = { totalMs: now - job.submitted, runMs: job.started === void 0 ? 0 : now - job.started };
    const outcome = this.outcomeOf(job, result, shapes);
    job.state = outcome.state;
    job.arrays = {};
    job.finish({ ...outcome, stats });
  }
  outcomeOf(job, result, shapes) {
    const failed = (error) => ({ state: error.code === "CANCELLED" ? "cancelled" : "failed", error });
    if (job.stopped) return failed(job.stopped);
    if (result instanceof TaskError) return failed(result);
    if (!result.ok) return failed(new TaskError("TASK_FAILED", result.message));
    const buffers = Object.fromEntries(job.lent.map(({ name, ref }) => [name, ref]));
    const adopted = [];
    try {
      for (const [name, array] of Object.entries(result.arrays)) {
        if (Object.hasOwn(buffers, name)) continue;
        adopted.push(buffers[name] = this.arrays.adopt(array, { owner: job.owner, shape: shapeOf(shapes, name) }));
      }
    } catch (error) {
      for (const ref of adopted) this.arrays.release(ref);
      return failed(asTaskError(error));
    }
    return { state: "done", data: result.data, buffers };
  }
};
var shapeOf = (shapes, name) => Object.hasOwn(shapes, name) ? shapes[name] : void 0;
var asTaskError = (error) => new TaskError(codeOf(error) ?? "TASK_FAILED", messageOf(error));
function hostFor(job) {
  const live = () => job.state === "running" && !job.stopped;
  const check2 = () => {
    if (!live()) throw new TaskError("CANCELLED", "The task has ended.");
  };
  const notify = async (action) => {
    if (!live()) return;
    try {
      await action();
    } catch (error) {
      console.error(error);
    }
  };
  return {
    progress: (done, total) => notify(() => job.hooks.onProgress?.(done, total)),
    post: (name, data, arrays, shapes = {}) => notify(() => job.hooks.onPost?.(name, data, arrays, shapes)),
    async emit(name, data, arrays, shapes = {}) {
      check2();
      await job.hooks.onEmit?.(name, data, arrays, shapes);
    },
    async call(name, data, arrays, shapes = {}) {
      check2();
      if (!job.hooks.onCall) throw new TaskError("UNAVAILABLE", `Nothing answers the call ${name}.`);
      return job.hooks.onCall(name, data, arrays, shapes);
    }
  };
}

// src/tasks/port.ts
var WORKER_TASKS_PORT = Symbol.for("@kubohiroya/turbowarp-parallel/worker-tasks/v1");
function installWorkerTasks(runtime, given) {
  const existing = Reflect.get(runtime, WORKER_TASKS_PORT);
  if (existing) return existing;
  const arrays = installArrays(runtime);
  const runner = given ?? new TaskRunner({ createWorker: makeWorker, arrays });
  for (const module of builtinModules) runner.register(module);
  const port2 = Object.freeze({
    version: 1,
    register: (module) => runner.register(module),
    has: (task) => runner.has(task),
    list: () => runner.list(),
    uses: (task) => runner.uses(task),
    submit: (request2, hooks) => runner.submit(request2, hooks),
    buffers: buffersOf(arrays)
  });
  Object.defineProperty(runtime, WORKER_TASKS_PORT, { value: port2, configurable: true });
  for (const event of ["PROJECT_STOP_ALL", "PROJECT_LOADED", "RUNTIME_DISPOSED"]) runtime.on?.(event, () => runner.reset());
  runtime.on?.("targetWasRemoved", (target) => {
    if (target) runner.releaseOwner(target.id);
  });
  return port2;
}

// node_modules/.pnpm/@kubohiroya+turbowarp-runtime-adapter@0.8.4/node_modules/@kubohiroya/turbowarp-runtime-adapter/dist/ports.js
var SYMBOLS_PORT = Symbol.for("@kubohiroya/turbowarp-named-values/symbols/v1");
var FUNCTION_CALLS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/function-calls/v1");
var ERRORS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/errors/v1");
function catchesErrors(runtime, thread) {
  const port2 = runtime && Reflect.get(runtime, ERRORS_PORT);
  return thread !== void 0 && port2?.catches?.(thread) === true;
}

// src/tasks/providers.ts
var port = (key2) => (runtime) => runtime && Reflect.get(runtime, Symbol.for(key2));
var eventsOf = port("@kubohiroya/turbowarp-events/events/v1");
var symbolsOf = port("@kubohiroya/turbowarp-named-values/symbols/v1");
var scopesOf = port("@kubohiroya/turbowarp-named-values/scopes/v1");
var functionsOf = port("@kubohiroya/turbowarp-named-functions/function-calls/v1");
async function callFunction(calls, callee, args, targetId) {
  if (calls.callResult) {
    const result = await calls.callResult(callee, args, targetId);
    if (!result.ok) throw new Error(result.message);
    return result.value;
  }
  if (!calls.call) throw new TaskError("UNAVAILABLE", "This version of TurboWarp Named Functions offers no way to call a function.");
  return calls.call(callee, args, targetId);
}

// src/tasks/blocks.ts
var NO_EVENT = "none";
var RESERVED = /* @__PURE__ */ new Set(["progress", "done", "failed", "cancelled"]);
var MAX_RECORDS = 256;
var RETRY_MS = 50;
var TaskBlocks = class {
  constructor(api) {
    this.api = api;
    this.taskRecords = /* @__PURE__ */ new Map();
    this.startedBy = /* @__PURE__ */ new WeakMap();
    this.taskErrors = /* @__PURE__ */ new WeakMap();
    this.notices = /* @__PURE__ */ new WeakSet();
    this.taskCount = 0;
    this.vm = api.vm;
  }
  resetTasks() {
    for (const record of this.taskRecords.values()) record.silent = true;
    this.taskRecords.clear();
  }
  // Menus
  registerEventMenu() {
    const opcode = "kubohiroyaparallel_menu_taskEvents";
    symbolsOf(this.runtimeOfTasks)?.registerMenu?.({
      opcode: this.api.extensions?.projectOpcode?.("menu_taskEvents") ?? opcode,
      field: "taskEvents",
      use: "event"
    });
  }
  taskMenu() {
    const names = this.tasksPort()?.list() ?? [];
    return (names.length ? names : ["parallel/mandelbrot"]).map((name) => ({ text: name, value: name }));
  }
  taskEventMenu() {
    this.registerEventMenu();
    const target = this.vm?.editingTarget ?? this.runtimeOfTasks?.getEditingTarget?.();
    const none = { text: /^ja\b/iu.test(this.api.translate.language ?? "") ? "\u306A\u3057" : "none", value: NO_EVENT };
    return [none, ...target ? symbolsOf(this.runtimeOfTasks)?.menuItems?.(target.id, "event") ?? [] : []];
  }
  // Tasks
  startTask(args, util) {
    this.attempt(util, void 0, () => void this.begin(args, util, this.text(args.EVENT) === NO_EVENT ? "" : this.text(args.EVENT)));
  }
  promiseTask(args, util) {
    return this.attempt(util, "", () => {
      const functions = functionsOf(this.runtimeOfTasks);
      if (!functions?.adopt) throw new TaskError("UNAVAILABLE", "This block needs Named Functions. Use the one with an event.");
      const record = this.begin(args, util, "");
      return JSON.stringify(functions.adopt(record.handle.done.then((outcome) => {
        if (outcome.state !== "done") throw new Error(textOf(outcome.error));
        return { task: record.id, data: outcome.data, arrays: outcome.buffers };
      })));
    });
  }
  /**
   * Leaves errors to the block that starts the task. A scope works out its variables once more at its end, when
   * the array may be gone already, and that must neither look like an error nor hide one.
   */
  passArray({ ARRAY, MODE }) {
    try {
      return JSON.stringify({ ...this.refOf(ARRAY), mode: this.text(MODE) === "move" ? "move" : "lend" });
    } catch {
      return ARRAY;
    }
  }
  lastTask(_, { thread }) {
    return this.startedBy.get(thread) ?? "";
  }
  taskInfo({ INFO, TASK }, util) {
    return this.attempt(util, "", () => {
      const { handle, outcome, progress, started } = this.recordOf(TASK);
      switch (this.text(INFO)) {
        case "state":
          return handle.state;
        case "progress":
          return Math.round(progress);
        case "time":
          return Math.round((outcome?.stats.totalMs ?? performance.now() - started) * 100) / 100;
        case "result":
          return outcome?.state === "done" ? reported(outcome.data) : "";
        case "error":
          return outcome && outcome.state !== "done" ? textOf(outcome.error) : "";
        default:
          return "";
      }
    });
  }
  taskArray({ TASK, NAME: NAME2 }, util) {
    return this.attempt(util, "", () => {
      const { id, outcome } = this.recordOf(TASK);
      return arrayIn(outcome?.state === "done" ? outcome.buffers : {}, this.text(NAME2), `The result of task ${id}`);
    });
  }
  waitTask({ TASK }, util) {
    return this.attempt(util, void 0, () => {
      const record = this.recordOf(TASK);
      if (!record.outcome && this.noticeOf(util)?.task === record.id) {
        throw new TaskError("INVALID_INPUT", `Task ${record.id} waits for this script, so this script cannot wait for the task.`);
      }
      return record.handle.done.then(() => void 0);
    });
  }
  cancelTask({ TASK }, util) {
    this.attempt(util, void 0, () => this.recordOf(TASK).handle.cancel());
  }
  lastTaskError(_, { thread }) {
    return this.taskErrors.get(thread) ?? "";
  }
  // Notices
  notice({ INFO }, util) {
    return this.attempt(util, "", () => {
      const notice = this.needNotice(util);
      switch (this.text(INFO)) {
        case "kind":
          return notice.kind;
        case "task":
          return notice.task;
        case "progress":
          return Math.round(notice.progress);
        case "error":
          return notice.error;
        default:
          return "";
      }
    });
  }
  noticeData({ NAME: NAME2 }, util) {
    return this.attempt(util, "", () => {
      const { data } = this.needNotice(util);
      const name = this.text(NAME2);
      if (!name) return reported(data);
      return reported(typeof data === "object" && data !== null && Object.hasOwn(data, name) ? Reflect.get(data, name) : "");
    });
  }
  noticeArray({ NAME: NAME2 }, util) {
    return this.attempt(util, "", () => arrayIn(this.needNotice(util).arrays, this.text(NAME2), "This notice"));
  }
  // Starting
  begin({ TASK, DATA }, util, event) {
    const { target, thread } = util;
    this.startedBy.delete(thread);
    const tasks = this.needTasks();
    const task = this.text(TASK);
    const uses = tasks.uses(task);
    if (!uses) throw new TaskError("UNKNOWN_TASK", `There is no task ${task}.`);
    const data = typeof DATA === "object" ? DATA : readJson(this.text(DATA) || "{}");
    const { buffers, functions } = this.fromScopes(uses, util);
    const channel = event ? { event, sender: this.senderFor(event, target) } : void 0;
    const id = `t${++this.taskCount}`;
    const record = {
      id,
      targetId: target.id,
      started: performance.now(),
      outcome: void 0,
      progress: 0,
      progressWaits: false,
      channel,
      last: Promise.resolve(),
      silent: false,
      handle: tasks.submit({ task, data, buffers, owner: target.id }, {
        onProgress: (done, total) => this.progressed(record, done, total),
        onPost: (name, sent, arrays, shapes) => this.pass(record, name, sent, arrays, shapes),
        onEmit: (name, sent, arrays, shapes) => this.pass(record, name, sent, arrays, shapes),
        onCall: (name, sent, arrays, shapes) => this.callFor(record, functions, name, sent, arrays, shapes)
      })
    };
    this.remember(record);
    this.startedBy.set(thread, id);
    void record.handle.done.then((outcome) => {
      record.outcome = outcome;
      if (outcome.state === "done") record.progress = 100;
      void this.send(record, () => ({
        kind: outcome.state,
        ...outcome.state === "done" ? { data: outcome.data, arrays: outcome.buffers, error: "" } : { arrays: {}, error: textOf(outcome.error) }
      }));
    });
    return record;
  }
  /** The values now, from the scopes around the block. A task never gets a variable that it did not declare. */
  fromScopes({ buffers = [], functions = [] }, { thread, target }) {
    const names = [...buffers, ...functions];
    const given = { buffers: {}, functions: /* @__PURE__ */ new Map() };
    if (!names.length) return given;
    const read = scopesOf(this.runtimeOfTasks)?.read;
    if (!read) throw new TaskError("UNAVAILABLE", `The task takes ${names.join(", ")} from a scope. This needs Named Values 0.10.0.`);
    const values = read(names, thread.peekStack?.() ?? "", thread);
    const missing = names.filter((name) => !Object.hasOwn(values, name));
    if (missing.length) throw new TaskError("NOT_FOUND", `Put the block into a scope with ${missing.join(", ")}.`);
    for (const name of buffers) {
      const { mode, ...buffer } = this.refOf(values[name], name);
      given.buffers[name] = mode ? { buffer, mode } : { buffer };
    }
    if (functions.length) {
      const calls = functionsOf(this.runtimeOfTasks);
      if (!calls) throw new TaskError("UNAVAILABLE", "The task calls functions. This needs Named Functions.");
      for (const name of functions) {
        const callee = typeof values[name] === "object" ? JSON.stringify(values[name]) : this.text(values[name]);
        if (!callee || !resolves(calls, callee, target.id)) throw new TaskError("NOT_FOUND", `${name} is not a function here.`);
        given.functions.set(name, callee);
      }
    }
    return given;
  }
  senderFor(event, target) {
    const events = eventsOf(this.runtimeOfTasks);
    if (!events) throw new TaskError("UNAVAILABLE", "Notices need the extension Events.");
    const sender = events.forTarget(target);
    const found = sender.receivers(event);
    if (!found.ok) throw new TaskError("INVALID_INPUT", `The event cannot be used here: ${found.code}`);
    return sender;
  }
  remember(record) {
    this.taskRecords.set(record.id, record);
    if (this.taskRecords.size <= MAX_RECORDS) return;
    for (const { id, outcome } of this.taskRecords.values()) {
      if (!outcome) continue;
      this.taskRecords.delete(id);
      return;
    }
  }
  // While a task runs
  progressed(record, done, total) {
    record.progress = total > 0 ? Math.min(100, Math.max(0, 100 * done / total)) : 0;
    if (!record.channel || record.progressWaits) return;
    record.progressWaits = true;
    void this.send(record, () => {
      record.progressWaits = false;
      return record.outcome ? void 0 : { kind: "progress", arrays: {}, error: "" };
    });
  }
  /** The arrays last until all receivers are through. */
  async pass(record, kind, data, arrays, shapes) {
    if (RESERVED.has(kind)) throw new TaskError("INVALID_INPUT", `A task cannot use the name ${kind} for its own notices.`);
    if (!record.channel) return;
    let refs = {};
    try {
      await this.send(record, () => {
        if (record.outcome) return void 0;
        refs = this.adoptAll(record, arrays, shapes);
        return { kind, data, arrays: refs, error: "" };
      });
    } finally {
      this.releaseAll(refs);
    }
  }
  async callFor(record, functions, name, data, arrays, shapes) {
    const callee = functions.get(name);
    const calls = functionsOf(this.runtimeOfTasks);
    if (!callee || !calls) throw new TaskError("UNAVAILABLE", `The task did not declare that it calls ${name}.`);
    const isObject2 = typeof data === "object" && data !== null && !Array.isArray(data);
    if (Object.keys(arrays).length && data !== void 0 && !isObject2) {
      throw new TaskError("INVALID_INPUT", "Together with arrays, the arguments must be an object.");
    }
    const refs = this.adoptAll(record, arrays, shapes);
    try {
      return await callFunction(calls, callee, Object.keys(refs).length ? { ...data, ...refs } : data ?? {}, record.targetId);
    } finally {
      this.releaseAll(refs);
    }
  }
  /** Rejects only if the notice could not be made. */
  send(record, make) {
    const { channel } = record;
    if (!channel) return Promise.resolve();
    const sent = record.last.then(async () => {
      const made = record.silent ? void 0 : make();
      if (!made) return;
      const notice = Object.freeze({ task: record.id, progress: record.progress, ...made });
      this.notices.add(notice);
      for (; ; ) {
        const result = await channel.sender.sendAndWait(channel.event, notice);
        if (result.ok || result.code !== "FULL") return;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        if (record.silent) return;
      }
    });
    record.last = sent.catch(() => void 0);
    return sent;
  }
  adoptAll(record, arrays, shapes) {
    const refs = {};
    try {
      for (const [name, array] of Object.entries(arrays)) {
        refs[name] = this.needArrays().adopt(array, { owner: record.targetId, shape: shapeOf(shapes, name) });
      }
    } catch (error) {
      this.releaseAll(refs);
      throw error;
    }
    return refs;
  }
  releaseAll(refs) {
    for (const ref of Object.values(refs)) this.needArrays().release(ref);
  }
  // Reading arguments
  get runtimeOfTasks() {
    return this.vm?.runtime;
  }
  tasksPort() {
    const runtime = this.runtimeOfTasks;
    return runtime && Reflect.get(runtime, WORKER_TASKS_PORT);
  }
  needTasks() {
    const port2 = this.tasksPort();
    if (!port2) throw new TaskError("UNAVAILABLE", "Tasks cannot run without the VM.");
    return port2;
  }
  needArrays() {
    this.needTasks();
    return installArrays(this.runtimeOfTasks);
  }
  recordOf(task) {
    const record = this.taskRecords.get(this.text(task));
    if (!record) throw new TaskError("NOT_FOUND", `There is no task ${this.text(task) || '""'}.`);
    return record;
  }
  noticeOf({ thread }) {
    const data = eventsOf(this.runtimeOfTasks)?.contextFor(thread)?.data;
    return typeof data === "object" && data !== null && this.notices.has(data) ? data : void 0;
  }
  needNotice(util) {
    const notice = this.noticeOf(util);
    if (!notice) throw new TaskError("NOT_FOUND", "This script does not handle a notice of a task.");
    return notice;
  }
  refOf(value, name = "The value") {
    let given = value;
    if (typeof value === "string") try {
      given = JSON.parse(value);
    } catch {
    }
    const { $array, mode } = typeof given === "object" && given !== null ? given : {};
    if (typeof $array !== "string") throw new TaskError("INVALID_INPUT", `${name} is not an array.`);
    return { $array, ...mode === "move" || mode === "lend" ? { mode } : {} };
  }
  text(value) {
    return this.api.Cast.toString(value);
  }
  attempt({ thread }, otherwise, work) {
    this.taskErrors.delete(thread);
    try {
      return work();
    } catch (error) {
      if (catchesErrors(this.runtimeOfTasks, thread)) throw error;
      this.taskErrors.set(thread, textOf(error));
      return otherwise;
    }
  }
};
function resolves(calls, callee, targetId) {
  try {
    return calls.resolve(callee, targetId) !== void 0;
  } catch {
    return false;
  }
}
function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new TaskError("INVALID_INPUT", `This is not JSON: ${text.slice(0, 80)}`);
  }
}
function arrayIn(arrays, name, where) {
  if (!Object.hasOwn(arrays, name)) throw new TaskError("NOT_FOUND", `${where} has no array ${name || '""'}.`);
  return JSON.stringify(arrays[name]);
}
var textOf = (error) => `${codeOf(error) ?? "INVALID_INPUT"}: ${messageOf(error)}`;
function reported(value) {
  if (value === void 0 || value === null) return "";
  if (typeof value === "bigint") return String(value);
  return typeof value === "object" ? JSON.stringify(value) : value;
}

// src/japanese-labels.ts
var japaneseMenuTexts = {
  lend: "\u8CB8\u3059",
  "hand over": "\u6E21\u3057\u304D\u308B",
  state: "\u72B6\u614B",
  "progress (%)": "\u9032\u307F\uFF08%\uFF09",
  "time (ms)": "\u6642\u9593\uFF08\u30DF\u30EA\u79D2\uFF09",
  result: "\u7D50\u679C",
  error: "\u30A8\u30E9\u30FC",
  kind: "\u7A2E\u985E",
  task: "\u51E6\u7406"
};
function isJapanese(translate) {
  return /^ja\b/iu.test(translate.language ?? "");
}

// src/extension.ts
var ParallelExtension = class extends TaskBlocks {
  constructor(scratch) {
    super(scratch);
    this.scratch = scratch;
    this.jobs = /* @__PURE__ */ new Map();
    this.ids = /* @__PURE__ */ new WeakMap();
    this.events = /* @__PURE__ */ new WeakMap();
    this.seq = 0;
    this.wasm = new WasmKernel();
    this.threads = /* @__PURE__ */ new WeakMap();
    this.runtime = scratch.vm?.runtime;
    for (const name of ["PROJECT_STOP_ALL", "PROJECT_LOADED", "RUNTIME_DISPOSED"])
      this.runtime?.on?.(name, () => this.reset());
    if (this.runtime) installWorkerTasks(this.runtime);
  }
  connectTrace(port2) {
    this.port = port2;
  }
  // Only one advanced exercise can publish a result at a time.
  async compare(task) {
    this.experiment?.abort();
    const controller = new AbortController();
    this.experiment = controller;
    try {
      const result = await task(controller.signal);
      if (controller.signal.aborted) return "";
      return JSON.stringify(result);
    } catch (error) {
      return controller.signal.aborted ? "" : JSON.stringify({ error: String(error) });
    } finally {
      if (this.experiment === controller) this.experiment = void 0;
    }
  }
  arrayCompare(a, util) {
    return this.compare(async (signal) => {
      if (!this.runtime) throw Error("Runtime unavailable");
      const read = await structuredArray(this.runtime, util.target, String(a.NAME), signal);
      const workers = Number(a.COUNT);
      if (a.OP === "sum") return runArray(read, { operation: "sum", workers }, signal);
      if (a.OP !== "brightness") throw Error("Expected sum or brightness");
      return runArray(read, { operation: "brightness", delta: Number(a.DELTA), workers }, signal);
    });
  }
  computeCompare(a) {
    return this.compare(async (signal) => {
      const source = String(a.PIXELS);
      if (source.length > 1e6) throw Error("Input too large");
      const pixels2 = JSON.parse(source);
      const ir = compileBlocks(brightnessBlocks(Number(a.DELTA)));
      const sequential = evaluateIR(ir, pixels2);
      const parallel = await evaluateWorker(ir, pixels2, signal);
      return { sequential, parallel };
    });
  }
  reset() {
    this.resetTasks();
    this.experiment?.abort();
    for (const j of this.jobs.values()) {
      j.pool.cancel();
      j.abort.abort();
    }
    this.wasm.clear();
    this.closeView?.();
    this.closeView = void 0;
    this.jobs.clear();
    this.overlay?.remove();
    this.overlay = void 0;
    this.events = /* @__PURE__ */ new WeakMap();
    this.ids = /* @__PURE__ */ new WeakMap();
  }
  getInfo() {
    const japanese = isJapanese(this.scratch.translate);
    const label = (b) => (japanese ? b.ja : void 0) ?? this.scratch.translate(b.text);
    this.registerEventMenu();
    return {
      id: extensionConfig.id,
      name: this.scratch.translate(block_definitions_default.extensionName),
      docsURI: extensionConfig.docsURI,
      blockIconURI: extensionConfig.blockIconURI,
      blocks: block_definitions_default.blocks.map((b) => ({
        opcode: b.opcode,
        blockType: b.blockType === "HAT" ? "event" : this.scratch.BlockType[b.blockType],
        text: label(b),
        isEdgeActivated: false,
        shouldRestartExistingThreads: false,
        arguments: Object.fromEntries(
          Object.entries(b.arguments).map(([key2, a]) => [
            key2,
            { ...a, type: this.scratch.ArgumentType[a.type] }
          ])
        )
      })),
      menus: Object.fromEntries(
        Object.entries(block_definitions_default.menus).map(([name, { acceptReporters, items }]) => [
          name,
          {
            acceptReporters,
            items: typeof items === "string" ? items : items.map(({ text, value }) => ({
              value,
              text: (japanese ? japaneseMenuTexts[text] : void 0) ?? this.scratch.translate(text)
            }))
          }
        ])
      )
    };
  }
  available(a) {
    const name = String(a.NAME);
    if (name === "gpu") return globalThis.navigator && "gpu" in navigator ? "probe on run" : "WebGPU unavailable";
    if (["wasm-main", "wasm-static", "wasm-dynamic"].includes(name)) {
      if (typeof WebAssembly === "undefined") return "WebAssembly unavailable";
      if (name !== "wasm-main" && typeof Worker === "undefined") return "Worker unavailable";
      return "probe on run";
    }
    switch (name) {
      case "main":
      case "yield":
        return "yes";
      case "static":
      case "dynamic":
        return typeof Worker === "function" ? "probe on run" : "Worker unavailable";
      default:
        return "unsupported";
    }
  }
  cores() {
    return globalThis.navigator?.hardwareConcurrency ?? 1;
  }
  last(_, u) {
    return this.ids.get(u.thread) ?? 0;
  }
  eventJob(_, u) {
    return this.events.get(u.thread) ?? 0;
  }
  find(a, u) {
    const j = this.jobs.get(a.ID === "last" ? this.last(a, u) : Number(a.ID));
    return j?.owner === u.target.id ? j : void 0;
  }
  notify(name, j, target) {
    for (const thread of this.runtime?.startHats?.(extensionConfig.id + "_" + name, {}, target) ?? [])
      this.events.set(thread, j.id);
  }
  submit(a, u) {
    const { thread, target } = u;
    const owner = target.id, id = ++this.seq;
    this.ids.set(thread, id);
    if (!this.threads.has(thread)) this.threads.set(thread, "script-" + id);
    const mode = String(a.MODE), size = Number(a.SIZE), iterations = Number(a.ITER);
    const start = Number(a.FROM), end = Number(a.TO) === -1 ? size : Number(a.TO);
    const count = ["main", "yield", "wasm-main", "gpu"].includes(mode) ? 0 : Number(a.COUNT);
    const key2 = JSON.stringify([size, iterations, start, end]);
    const metrics = new Metrics(id, owner, this.threads.get(thread), mode, this.port);
    const pool = new Pool(this.wasm);
    const j = {
      id,
      owner,
      mode,
      size,
      count,
      key: key2,
      start,
      end,
      pool,
      abort: new AbortController(),
      metrics,
      series: JSON.stringify([key2, mode, a.ROWS, a.SEND]),
      state: "running",
      error: "",
      image: new Uint8ClampedArray(),
      rows: 0,
      done: Promise.resolve()
    };
    if (this.jobs.size >= 16) {
      const old = [...this.jobs.values()].find((x) => x.state !== "running");
      if (!old) {
        this.ids.set(thread, 0);
        return;
      }
      this.jobs.delete(old.id);
    }
    const others = [...this.jobs.values()].filter((x) => x.state === "running");
    this.jobs.set(id, j);
    const p = { width: size, height: size, iterations };
    const then = performance.now();
    let frame = 0, prev = then;
    const tick = () => {
      const t = performance.now();
      metrics.frame = Math.max(metrics.frame, t - prev);
      prev = t;
      frame = requestAnimationFrame(tick);
    };
    j.done = (async () => {
      try {
        validate(p, start, end);
        if (!["copy", "transfer"].includes(String(a.SEND))) throw Error("Use copy or transfer");
        if (others.reduce((s, x) => s + x.count, 0) + count > 8) throw Error("Maximum eight active Workers");
        if ((mode === "main" || mode === "wasm-main") && size * size * iterations > 27e8)
          throw Error("Reduce main workload");
        j.image = new Uint8ClampedArray(size * size * 4);
        if (typeof requestAnimationFrame === "function") frame = requestAnimationFrame(tick);
        if (mode === "gpu") {
          const info = { worker: 0, task: 1, start, end, bytes: (end - start) * size * 4 };
          const before = performance.now();
          metrics.record({ ...info, kind: "queued", time: before });
          metrics.record({ ...info, kind: "assigned", time: before });
          try {
            const { rgba, ...timing } = await renderGPU(p, start, end, j.abort.signal);
            j.abort.signal.throwIfAborted();
            j.gpu = timing;
            const t = before + timing.gpuInit + timing.gpuUpload;
            metrics.record({ ...info, kind: "started", time: t });
            metrics.record({ ...info, kind: "finished", time: t + timing.gpuCompute });
            metrics.record({ ...info, kind: "received", time: performance.now() });
            j.image.set(rgba, start * size * 4);
            j.rows = end - start;
            metrics.record({ ...info, kind: "drawn", time: performance.now() });
          } catch (err) {
            metrics.record({
              ...info,
              kind: j.abort.signal.aborted ? "cancelled" : "failed",
              time: performance.now()
            });
            throw err;
          }
        } else
          await pool.run(
            p,
            {
              mode,
              workers: ["main", "yield", "wasm-main"].includes(mode) ? 1 : count,
              rows: Number(a.ROWS),
              transfer: a.SEND === "transfer"
            },
            (row, pixels2) => {
              j.image.set(pixels2, row * size * 4);
              j.rows += pixels2.length / (size * 4);
            },
            (e) => metrics.record(e),
            [start, end]
          );
        j.state = "done";
      } catch (err) {
        j.error = String(err);
        j.state = err instanceof Error && err.name === "AbortError" ? "cancelled" : "failed";
      } finally {
        metrics.ms = performance.now() - then;
        if (frame) {
          cancelAnimationFrame(frame);
          metrics.frame = Math.max(metrics.frame, performance.now() - prev);
        }
      }
      await Promise.resolve();
      if (!this.jobs.has(id)) return;
      if (j.state !== "cancelled") this.notify(j.state === "done" ? "completed" : "failed", j, target);
      this.notify("idle", j, target);
      if (![...this.jobs.values()].some((x) => x.owner === owner && x.state === "running"))
        this.notify("allDone", j, target);
    })();
  }
  waitJob(a, u) {
    return this.find(a, u)?.done;
  }
  async waitAll(_, u) {
    await Promise.all([...this.jobs.values()].filter((j) => j.owner === u.target.id).map((j) => j.done));
  }
  abort(a, u) {
    const job = this.find(a, u);
    if (job?.state === "running") {
      job.abort.abort();
      job.pool.cancel();
    }
  }
  task(a, u) {
    const t = this.find(a, u)?.metrics.tasks.get(Number(a.TASK));
    return t && Object.hasOwn(t, String(a.FIELD)) ? t[String(a.FIELD)] : "";
  }
  metric(a, u) {
    const j = this.find(a, u);
    if (!j) return "unknown job";
    const m = j.metrics;
    const same = [...this.jobs.values()].filter(
      (x) => x.owner === j.owner && x.key === j.key && x.state === "done"
    );
    switch (a.FIELD) {
      case "gpuInit":
      case "gpuUpload":
      case "gpuCompute":
      case "gpuReadback":
        return j.gpu?.[a.FIELD] ?? "";
      case "wasmInit":
        return m.initMs ?? "";
      case "wasmCopy":
        return m.copyMs ?? "";
      case "display":
        return j.display ?? "";
      case "withDisplay":
        return j.display === void 0 ? "" : m.ms + j.display;
      case "mismatch":
      case "firstMismatch": {
        const ref = same.find((x) => x.mode === "main");
        if (!ref || j.state !== "done") return "";
        let count = 0;
        for (let i = j.start * j.size * 4; i < j.end * j.size * 4; i += 4) {
          if (ref.image[i] !== j.image[i] || ref.image[i + 1] !== j.image[i + 1] || ref.image[i + 2] !== j.image[i + 2]) {
            if (a.FIELD === "firstMismatch") return [i / 4 % j.size, Math.floor(i / 4 / j.size)].join(",");
            count++;
          }
        }
        return a.FIELD === "mismatch" ? count : "";
      }
      case "state":
        return j.state;
      case "error":
        return j.error;
      case "requested":
        return j.mode;
      case "actual":
        return j.rows ? j.mode : "";
      case "ms":
        return j.state === "done" ? Math.round(m.ms * 100) / 100 : "";
      case "sentBytes":
        return m.sentBytes;
      case "receivedBytes":
        return m.receivedBytes;
      case "bytes":
        return j.count || j.mode === "gpu" ? m.bytes : 0;
      case "frame":
        return m.frame || "";
      case "workers":
        return new Set([...m.tasks.values()].map((t) => t.worker).filter(Boolean)).size;
      case "tasks":
        return m.tasks.size;
      case "progress":
        return Math.round(100 * j.rows / (j.end - j.start)) || 0;
      case "compute":
        return m.duration("started", "finished");
      case "wait":
        return m.duration("queued", "assigned");
      case "roundtrip":
        return m.duration("assigned", "received");
      case "draw":
        return m.duration("received", "drawn");
      case "median":
        return median(same.filter((x) => x.count === j.count && x.series === j.series).map((x) => x.metrics.ms));
      case "speedup":
      case "efficiency": {
        const base = same.filter((x) => x.count === 1 && x.mode === j.mode && x.series === j.series).at(-1);
        return base ? ratio(base.metrics.ms, m.ms, a.FIELD === "efficiency" ? j.count : 1) : "";
      }
      case "match": {
        const ref = same.find((x) => x.mode === "main");
        return ref && j.state === "done" ? ref.image.every((v, i) => v === j.image[i]) ? "yes" : "no" : "";
      }
      default:
        return "";
    }
  }
  pixel(a, u) {
    const j = this.find(a, u), x = Number(a.X), y = Number(a.Y);
    if (!j || j.state !== "done" || ![x, y].every(Number.isInteger) || x < 0 || x >= j.size || y < j.start || y >= j.end)
      return "";
    const i = (y * j.size + x) * 4;
    return j.image[i] * 65536 + j.image[i + 1] * 256 + j.image[i + 2];
  }
  inspect(a, u) {
    this.openView(a, u, true);
  }
  panel(a, u) {
    this.openView(a, u, false);
  }
  openView(a, u, stage) {
    const j = this.find(a, u);
    if (!j || typeof document === "undefined") return;
    const parent = this.scratch.renderer?.canvas.parentElement;
    const main = [...this.jobs.values()].find(
      (x) => x.mode === "main" && x.key === j.key && x.owner === j.owner && x.state === "done"
    );
    this.closeView?.();
    this.closeView = observe(
      stage && parent ? parent : document.body,
      j,
      main && j.metrics.ms ? "\u9010\u6B21\u6BD4 " + (main.metrics.ms / j.metrics.ms).toFixed(2) + "\u500D" : "\u9010\u6B21\u6BD4 \u2014",
      Boolean(stage && parent)
    );
  }
  show(a, u) {
    const j = this.find(a, u);
    if (!j || j.state !== "done") return;
    const before = performance.now();
    const canvas = this.overlay ?? document.createElement("canvas");
    canvas.width = canvas.height = j.size;
    canvas.getContext("2d")?.putImageData(new ImageData(j.image, j.size), 0, 0);
    const renderer = this.scratch.renderer;
    const host = renderer?.canvas.parentElement;
    if (host) {
      canvas.style.cssText = "position:absolute;right:3%;top:23%;width:49%;pointer-events:none";
      host.append(canvas);
      this.overlay = canvas;
      j.display = performance.now() - before;
    }
  }
};

// src/bundle-module.ts
var bundleModuleMetadata = Object.freeze({
  formatVersion: 1,
  id: extensionConfig.id,
  unsandboxed: extensionConfig.unsandboxed ? "required" : "not-needed"
});
function createExtension(scratch) {
  return new ParallelExtension(scratch);
}
export {
  WORKER_TASKS_PORT,
  bundleModuleMetadata,
  createExtension
};
/*! Adapted from https://github.com/kubohiroya/benchmark-webworker-wasm-webgpu/blob/1e2c298d597e73099a5b82afee1a232abe367606/src/mandelbrot.ts
benchmark-webworker-wasm-webgpu is published under the MIT License (MIT).

(c) 2025 Hiroya Kubo

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/
/*! Bundled license information:

comlink/dist/esm/comlink.mjs:
  (**
   * @license
   * Copyright 2019 Google LLC
   * SPDX-License-Identifier: Apache-2.0
   *)
*/

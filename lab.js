var lab = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // <stdin>
  var stdin_exports = {};
  __export(stdin_exports, {
    arrayKernel: () => arrayKernel,
    brightnessBlocks: () => brightnessBlocks,
    compileBlocks: () => compileBlocks,
    evaluateIR: () => evaluateIR,
    evaluateWorker: () => evaluateWorker,
    runArray: () => runArray,
    structuredArray: () => structuredArray
  });

  // src/arrays.ts
  function structuredArray(runtime, target, name, signal) {
    const key = Symbol.for("@kubohiroya/turbowarp-named-data/registry");
    const ref = { namespace: "structured", kind: "structured", scope: "target", name };
    const matches = (r) => r.name === name && r.namespace === ref.namespace && r.kind === ref.kind && r.scope === ref.scope;
    const context = { target, signal };
    return async () => {
      signal.throwIfAborted();
      const registry = Reflect.get(runtime, key);
      if (!registry?.openBody || !name.trim()) throw Error("Missing named-data registry or name");
      const candidate = registry.listObservationCandidates?.("target", context).find((c) => matches(c.reference));
      const opened = await registry.openBody(ref, "json", context);
      let ok = false;
      try {
        if (!matches(opened.reference) || opened.representation !== "json" || !(opened.body instanceof Uint8Array) || opened.body.byteLength > 256 * 1024 || typeof opened.revision !== "string") throw Error("Invalid structured JSON binding");
        const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(opened.body));
        ok = true;
        return { name, value, revision: opened.revision, current: () => Reflect.get(runtime, key) === registry && (!candidate || !registry.isObservationCurrent || registry.isObservationCurrent(candidate, context)) };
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
    const check = read();
    const latest = "then" in check ? await check : check;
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
      const ref = (key, type = "i32") => {
        const n = block[key];
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n >= i) {
          return fail(key + " must reference an earlier block");
        }
        if (instructions[n]?.type !== type) fail(key + " requires " + type);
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
  function prepare(ir, pixels) {
    if (!ir || typeof ir !== "object" || !("version" in ir) || ir.version !== 1 || !("instructions" in ir) || Object.keys(ir).length !== 2) throw new Error("Invalid IR version or shape");
    const { instructions } = lower(ir.instructions, true);
    if (!Array.isArray(pixels) || pixels.length > 1048576) throw new Error("Expected at most 1048576 samples");
    const values = new Array(pixels.length);
    for (let i = 0; i < pixels.length; i++) {
      const v = pixels[i];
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
  function evaluateIR(ir, pixels) {
    return interpret(prepare(ir, pixels));
  }
  async function evaluateWorker(ir, pixels, signal) {
    signal?.throwIfAborted();
    const job = prepare(ir, pixels);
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
  return __toCommonJS(stdin_exports);
})();

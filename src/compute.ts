// Deliberately closed vocabulary. References are zero-based block positions.
export type ComputeBlock =
  | {op: 'input'}
  | {op: 'constant'; value: number}
  | {op: 'add' | 'less'; left: number; right: number}
  | {op: 'select'; condition: number; yes: number; no: number}
  | {op: 'output'; source: number};

type ValueType = 'i32' | 'bool' | 'u8';
type Instruction = ComputeBlock & {type: ValueType};
export type ComputeIR = {version: 1; instructions: Instruction[]};

export function brightnessBlocks(delta = 20): ComputeBlock[] {
  return [
    {op: 'input'}, {op: 'constant', value: delta}, {op: 'add', left: 0, right: 1},
    {op: 'constant', value: 0}, {op: 'less', left: 2, right: 3},
    {op: 'select', condition: 4, yes: 3, no: 2},
    {op: 'constant', value: 255}, {op: 'less', left: 6, right: 5},
    {op: 'select', condition: 7, yes: 6, no: 5}, {op: 'output', source: 8}
  ];
}

type Interval = [number, number];

function lower(blocks: unknown, typed: boolean): ComputeIR {
  if (!Array.isArray(blocks) || blocks.length < 2 || blocks.length > 64) {
    throw new Error('Expected 2..64 compute blocks');
  }
  const instructions: Instruction[] = [];
  const ranges: Interval[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const fail = (reason: string): never => { throw new Error(`Block ${i}: ${reason}`); };
    const block: Record<string, unknown> = blocks[i];
    if (!block || typeof block !== 'object' || Array.isArray(block)) fail('expected object');
    const ref = (key: string, type: ValueType = 'i32'): number => {
      const n = block[key];
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= i) {
        return fail(key + ' must reference an earlier block');
      }
      if (instructions[n]?.type !== type) fail(key + ' requires ' + type);
      return n;
    };
    const emit = (b: ComputeBlock, type: ValueType, range: Interval) => {
      if (typed && block.type !== type) fail('expected type ' + type);
      const keys = [...Object.keys(b), ...(typed ? ['type'] : [])];
      if (Object.keys(block).length !== keys.length ||
          !keys.every(k => Object.prototype.hasOwnProperty.call(block, k))) fail('unexpected fields');
      if (range[0] < -2147483648 || range[1] > 2147483647) fail('possible i32 overflow');
      ranges.push(range);
      instructions.push({...b, type});
    };
    const op = block.op;
    switch (op) {
    case 'input':
      if (i !== 0) fail('input must be first');
      emit({op}, 'i32', [0, 255]);
      break;
    case 'constant': {
      const value = block.value;
      if (typeof value !== 'number' || !Number.isInteger(value) || Math.abs(value) > 255) {
        return fail('constant must be an integer in -255..255');
      }
      emit({op, value}, 'i32', [value, value]);
      break;
    }
    case 'add':
    case 'less': {
      const left = ref('left'), right = ref('right');
      const a = ranges[left]!, b = ranges[right]!;
      if (op === 'add') emit({op, left, right}, 'i32', [a[0] + b[0], a[1] + b[1]]);
      else emit({op, left, right}, 'bool', [0, 1]);
      break;
    }
    case 'select': {
      const condition = ref('condition', 'bool'), yes = ref('yes'), no = ref('no');
      const a = ranges[yes]!, b = ranges[no]!;
      emit({op, condition, yes, no}, 'i32', [Math.min(a[0], b[0]), Math.max(a[1], b[1])]);
      break;
    }
    case 'output':
      if (i !== blocks.length - 1) fail('output must be last');
      emit({op, source: ref('source')}, 'u8', [0, 255]);
      break;
    default: fail('unsupported opcode');
    }
    if (!i && op !== 'input') fail('expected input');
    if (i === blocks.length - 1 && op !== 'output') fail('expected output');
  }
  return {version: 1, instructions};
}

export function compileBlocks(blocks: unknown): ComputeIR {
  return lower(blocks, false);
}

function prepare(ir: unknown, pixels: number[]) {
  if (!ir || typeof ir !== 'object' || !('version' in ir) || ir.version !== 1 ||
      !('instructions' in ir) || Object.keys(ir).length !== 2) throw new Error('Invalid IR version or shape');
  const {instructions} = lower(ir.instructions, true);
  if (!Array.isArray(pixels) || pixels.length > 1048576) throw new Error('Expected at most 1048576 samples');
  const values = new Array<number>(pixels.length);
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i]!;
    if (!Number.isInteger(v) || v < 0 || v > 255) throw new Error(`Pixel ${i}: expected u8`);
    values[i] = v;
  }
  return {instructions, values};
}

// Self-contained so that the Worker executes precisely the reference evaluator.
// Only this fixed function is serialized. Instructions and samples are structured clones.
function interpret({instructions, values}: ReturnType<typeof prepare>): number[] {
  const registers: number[] = [];
  for (let i = 0; i < values.length; i++) {
    for (let j = 0; j < instructions.length; j++) {
      const b = instructions[j]!;
      switch (b.op) {
      case 'input': registers[j] = values[i]!; break;
      case 'constant': registers[j] = b.value; break;
      case 'add': registers[j] = registers[b.left]! + registers[b.right]!; break;
      case 'less': registers[j] = Number(registers[b.left]! < registers[b.right]!); break;
      case 'select': registers[j] = registers[b.condition] ? registers[b.yes]! : registers[b.no]!; break;
      case 'output': values[i] = Math.max(0, Math.min(255, registers[b.source]!)); break;
      }
    }
  }
  return values;
}

export function evaluateIR(ir: unknown, pixels: number[]): number[] {
  return interpret(prepare(ir, pixels));
}

export async function evaluateWorker(ir: unknown, pixels: number[], signal?: AbortSignal): Promise<number[]> {
  signal?.throwIfAborted();
  const job = prepare(ir, pixels);
  const code = `self.onmessage = e => self.postMessage((${interpret.toString()})(e.data));`;
  const url = URL.createObjectURL(new Blob([code], {type: 'text/javascript'}));
  let worker: Worker | undefined;
  let abort: (() => void) | undefined;
  try {
    const w = worker = new Worker(url);
    return await new Promise<number[]>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener('abort', abort, {once: true});
      w.onerror = e => reject(new Error(e.message || 'Compute worker failed'));
      w.onmessageerror = () => reject(new Error('Invalid compute worker message'));
      w.onmessage = e => resolve(e.data);
      w.postMessage(job);
    });
  } finally {
    if (abort) signal?.removeEventListener('abort', abort);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}

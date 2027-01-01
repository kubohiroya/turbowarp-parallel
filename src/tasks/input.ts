import type {PlainArray} from '@kubohiroya/turbowarp-arrays/port';
import type {TaskInput} from './context.js';
import type {TaskArray} from './protocol.js';

export type Pixels = Uint8ClampedArray<ArrayBuffer>;
export interface Picture {
  pixels: Pixels;
  width: number;
  height: number;
  /** For the result. */
  shape: readonly [number, number, 4];
}
const MAX_SIDE = 4096;

/** Reads settings, and refuses names that the task does not know, since a misspelled one would go unnoticed. */
export class Settings {
  private readonly given: Readonly<Record<string, unknown>>;

  public constructor(data: unknown, known: readonly string[]) {
    if (data !== undefined && (typeof data !== 'object' || data === null || Array.isArray(data))) {
      throw new TypeError('The settings must be an object such as {}.');
    }
    this.given = (data ?? {}) as Record<string, unknown>;
    const unknown = Object.keys(this.given).find((name) => !known.includes(name));
    if (unknown !== undefined) throw new RangeError(`There is no setting ${unknown}. Use ${known.join(', ')}.`);
  }

  public has(name: string): boolean {
    return this.get(name) !== undefined;
  }

  public get(name: string): unknown {
    return Object.hasOwn(this.given, name) ? this.given[name] ?? undefined : undefined;
  }

  public number(name: string, otherwise: number, min: number, max: number): number {
    const value = this.get(name) ?? otherwise;
    if (typeof value !== 'number' || !(value >= min && value <= max)) throw new RangeError(`${name} must be a number from ${min} to ${max}.`);
    return value;
  }

  public whole(name: string, otherwise: number, min: number, max: number): number {
    const value = this.number(name, otherwise, min, max);
    if (!Number.isInteger(value)) throw new RangeError(`${name} must be a whole number.`);
    return value;
  }

  public flag(name: string): boolean {
    const value = this.get(name) ?? false;
    if (typeof value !== 'boolean') throw new TypeError(`${name} must be true or false.`);
    return value;
  }
}

/** A picture by the shape of its array, or else by `width` and `height` of the settings. */
export function pictureOf({arrays, shapes}: TaskInput, name = 'pixels', size: {width?: unknown; height?: unknown} = {}): Picture {
  const given = arrays[name];
  const shape = shapes[name];
  const known = shape?.length === 3 && shape[2] === 4;
  const height = Number(known ? shape[0] : size.height), width = Number(known ? shape[1] : size.width);
  if (!given || ![width, height].every((side) => Number.isInteger(side) && side >= 1 && side <= MAX_SIDE) || given.length !== width * height * 4) {
    throw new RangeError(`${name} must be a picture of 1 to ${MAX_SIDE} pixels in each direction, with four numbers for each pixel.`);
  }
  if (!(given instanceof Uint8ClampedArray || given instanceof Uint8Array)) throw new TypeError(`${name} must have the type color or u8.`);
  return {pixels: new Uint8ClampedArray(given.buffer, given.byteOffset, given.length), width, height, shape: [height, width, 4]};
}

/** All numbers of an array. Of a picture only the colors, as an opacity is not one of them. */
export function numbersOf({arrays, shapes}: TaskInput, name = 'numbers'): PlainArray {
  const numbers = plain(arrays[name], name);
  const shape = shapes[name];
  if (shape?.length !== 3 || shape[2] !== 4) return numbers;
  const colors = new Float64Array(numbers.length / 4 * 3);
  for (let from = 0, to = 0; from < numbers.length; from += 4) {
    for (let at = 0; at < 3; at++) colors[to++] = numbers[from + at]!;
  }
  return colors;
}

export function plain(array: TaskArray | undefined, name: string): PlainArray {
  if (!array || array instanceof BigInt64Array || array instanceof BigUint64Array) throw new TypeError(`${name} must be an array without 64-bit integers.`);
  for (let at = 0; at < array.length; at++) {
    if (!Number.isFinite(array[at])) throw new RangeError(`${name} has no finite number at ${at}.`);
  }
  return array;
}

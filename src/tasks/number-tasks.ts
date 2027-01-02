import type {PlainArray} from '@kubohiroya/turbowarp-arrays/port';
import {defineTasks} from '../worker-kit.js';
import {numbersOf, plain, Settings} from './input.js';
import type {TaskArray} from './protocol.js';
import {randomIntegers} from './random.js';

const MAX_SPECTRUM = 2 ** 20;

/** Arrays come as `numbers`. */
export const numberTasks = defineTasks({
  /** What needs all numbers in order, and how many there are in each of `bins` equal steps `from` … `to`. */
  statistics(input) {
    const settings = new Settings(input.data, ['bins', 'from', 'to']);
    const numbers = numbersOf(input);
    if (!numbers.length) throw new RangeError('The array is empty.');
    const sorted = Float64Array.from(numbers).sort();
    const quantile = (part: number) => {
      const at = (sorted.length - 1) * part, below = Math.floor(at);
      return sorted[below]! + (sorted[Math.min(below + 1, sorted.length - 1)]! - sorted[below]!) * (at - below);
    };
    let mean = 0, squares = 0;
    for (let at = 0; at < sorted.length; at++) {
      const away = sorted[at]! - mean;
      mean += away / (at + 1);
      squares += away * (sorted[at]! - mean);
    }
    const bins = settings.whole('bins', 10, 1, 65_536);
    const limit = Number.MAX_VALUE;
    const from = settings.number('from', sorted[0]!, -limit, limit), to = settings.number('to', sorted.at(-1)!, -limit, limit);
    if (from > to) throw new RangeError('from must not be larger than to.');
    const counts = new Uint32Array(bins);
    for (const number of sorted) {
      // The last step includes its end. If all numbers are the same, they are in the first.
      if (number >= from && number <= to) counts[to > from ? Math.min(bins - 1, Math.floor((number - from) / (to - from) * bins)) : 0]!++;
    }
    return {
      data: {median: quantile(0.5), quarter: quantile(0.25), threeQuarters: quantile(0.75), deviation: Math.sqrt(squares / sorted.length), from, to},
      arrays: {counts}
    };
  },

  /** Rows are sorted as a whole by the column `by`. `order` says where each was before. Equal ones keep their order. */
  sort(input) {
    const settings = new Settings(input.data, ['descending', 'by']);
    const numbers = plain(input.arrays.numbers, 'numbers');
    const shape = input.shapes.numbers ?? [numbers.length];
    if (shape.length > 2) throw new RangeError('A picture cannot be sorted.');
    const [rows = 0, columns = 1] = shape;
    const by = columns > 0 ? settings.whole('by', 0, 0, columns - 1) : 0;
    const direction = settings.flag('descending') ? -1 : 1;
    const keys = Float64Array.from({length: rows}, (_, row) => numbers[row * columns + by]!);
    const order = Uint32Array.from({length: rows}, (_, row) => row).sort((a, b) => direction * (keys[a]! - keys[b]!) || a - b);
    const sorted = numbers.slice();
    for (let to = 0; to < rows; to++) {
      const from = order[to]! * columns;
      for (let column = 0; column < columns; column++) sorted[to * columns + column] = numbers[from + column]!;
    }
    return {arrays: {numbers: sorted, order}, shapes: {numbers: shape}};
  },

  /** Rows are shuffled as a whole. `order` says where each was before. The same `seed` always gives the same order. */
  shuffle(input) {
    const settings = new Settings(input.data, ['seed']);
    const numbers = given(input.arrays.numbers, 'numbers');
    const shape = input.shapes.numbers ?? [numbers.length];
    if (shape.length > 2) throw new RangeError('A picture cannot be shuffled.');
    const [rows = 0, columns = 1] = shape;
    const seed = settings.whole('seed', Math.floor(Math.random() * 2 ** 32), 0, 2 ** 32 - 1);
    const below = randomIntegers(seed);
    const order = new Uint32Array(rows);
    // `Uint32Array.from` takes many times as long for millions of rows.
    for (let row = 0; row < rows; row++) order[row] = row;
    for (let last = rows - 1; last > 0; last--) {
      const other = below(last + 1), row = order[last]!;
      order[last] = order[other]!;
      order[other] = row;
    }
    const shuffled = numbers.slice();
    for (let to = 0; to < rows; to++) {
      const from = order[to]! * columns;
      for (let column = 0; column < columns; column++) shuffled[to * columns + column] = numbers[from + column]!;
    }
    return {data: {seed}, arrays: {numbers: shuffled, order}, shapes: {numbers: shape}};
  },

  /**
   * Swaps what is at the places `first` and `second` say, one pair after the other, until the shorter of them ends.
   * All places are checked before, so that a lent array is not left half done.
   */
  swap(input) {
    new Settings(input.data, []);
    const numbers = given(input.arrays.numbers, 'numbers');
    const [first, second] = (['first', 'second'] as const).map((name) => {
      const places = given(input.arrays[name], name);
      for (let at = 0; at < places.length; at++) {
        const place = Number(places[at]);
        if (!(Number.isInteger(place) && place >= 0 && place < numbers.length)) {
          throw new RangeError(`${name} has ${place} at ${at}, but the places in numbers go from 0 to ${numbers.length - 1}.`);
        }
      }
      return places;
    }) as [Given, Given];
    const count = Math.min(first.length, second.length);
    for (let at = 0; at < count; at++) {
      const one = Number(first[at]), other = Number(second[at]), number = numbers[one]!;
      numbers[one] = numbers[other]!;
      numbers[other] = number;
    }
    return {data: {count}, arrays: {numbers}, shapes: {numbers: input.shapes.numbers ?? [numbers.length]}};
  },

  /**
   * How strong each frequency is in a wave (FFT with a Hann window). `rate` is how many numbers there are for a second.
   * `levels` begins at 0 Hz and goes up by `step`. A pure wave has about its own height there.
   */
  spectrum(input) {
    const settings = new Settings(input.data, ['rate']);
    const numbers = plain(input.arrays.numbers, 'numbers');
    if (numbers.length < 4 || numbers.length > MAX_SPECTRUM) throw new RangeError(`The array must have 4 to ${MAX_SPECTRUM} numbers.`);
    const rate = settings.number('rate', numbers.length, Number.MIN_VALUE, 1e9);
    const size = 2 ** Math.ceil(Math.log2(numbers.length));
    const real = new Float64Array(size), imaginary = new Float64Array(size);
    let mean = 0, weights = 0;
    for (const number of numbers) mean += number / numbers.length;
    for (let at = 0; at < numbers.length; at++) {
      const weight = 0.5 - 0.5 * Math.cos(2 * Math.PI * at / numbers.length);
      weights += weight;
      // Without the mean, which would also leak into the lowest frequencies.
      real[at] = (numbers[at]! - mean) * weight;
    }
    transform(real, imaginary);
    const levels = Float64Array.from({length: size / 2 + 1}, (_, at) => Math.hypot(real[at]!, imaginary[at]!) / weights);
    let peak = 1;
    for (let at = 2; at < levels.length; at++) if (levels[at]! > levels[peak]!) peak = at;
    // Half of a wave is at the negative frequency, except for the fastest one, where both are the same.
    for (let at = 1; at < size / 2; at++) levels[at]! *= 2;
    levels[0] = Math.abs(mean);
    const step = rate / size;
    return {data: {peak: levels[peak]! > 1e-9 * levels[0]! ? peak * step : 0, level: levels[peak], step}, arrays: {levels}};
  }
});

/** Only moved about, so any type will do. They are treated alike, which the type system cannot tell. */
type Given = PlainArray;
function given(array: TaskArray | undefined, name: string): Given {
  if (!array) throw new TypeError(`${name} must be an array.`);
  return array as Given;
}

/** The Fourier transform in place, for a power of two. */
function transform(real: Float64Array, imaginary: Float64Array): void {
  const size = real.length;
  for (let at = 1, mirrored = 0; at < size; at++) {
    let bit = size >> 1;
    for (; mirrored & bit; bit >>= 1) mirrored ^= bit;
    mirrored ^= bit;
    if (at >= mirrored) continue;
    [real[at], real[mirrored]] = [real[mirrored]!, real[at]!];
    [imaginary[at], imaginary[mirrored]] = [imaginary[mirrored]!, imaginary[at]!];
  }
  const cosines = Float64Array.from({length: size / 2}, (_, at) => Math.cos(2 * Math.PI * at / size));
  const sines = Float64Array.from({length: size / 2}, (_, at) => -Math.sin(2 * Math.PI * at / size));
  for (let half = 1; half < size; half *= 2) {
    const stride = size / half / 2;
    for (let start = 0; start < size; start += 2 * half) {
      for (let at = 0; at < half; at++) {
        const low = start + at, high = low + half;
        const cosine = cosines[at * stride]!, sine = sines[at * stride]!;
        const r = real[high]! * cosine - imaginary[high]! * sine, i = real[high]! * sine + imaginary[high]! * cosine;
        real[high] = real[low]! - r;
        imaginary[high] = imaginary[low]! - i;
        real[low] = real[low]! + r;
        imaginary[low] = imaginary[low]! + i;
      }
    }
  }
}

import {defineTasks} from '../worker-kit.js';
import {pictureOf, Settings, type Pixels} from './input.js';

/** How bright an eye sees a color, from 0 to 255. */
const brightness = (pixels: Pixels, at: number): number => 0.299 * pixels[at]! + 0.587 * pixels[at + 1]! + 0.114 * pixels[at + 2]!;

const REGION_COLUMNS = 7;
/** The largest ones are kept. */
const MAX_REGIONS = 10_000;

/** Pictures come as `pixels`. Places count from 0 at the upper left. */
export const imageTasks = defineTasks({
  /** In this order: `brightness` added, `contrast` multiplied around the middle, `gray`, `threshold` for black and white, `invert`. */
  adjust(input) {
    const settings = new Settings(input.data, ['brightness', 'contrast', 'gray', 'threshold', 'invert']);
    const {pixels, shape} = pictureOf(input);
    const added = settings.number('brightness', 0, -255, 255), contrast = settings.number('contrast', 1, 0, 100);
    const gray = settings.flag('gray'), invert = settings.flag('invert');
    const threshold = settings.has('threshold') ? settings.number('threshold', 128, 0, 256) : undefined;
    // For each value of a color, so that the loop has nothing to calculate.
    const table = Uint8ClampedArray.from({length: 256}, (_, value) => (value + added - 127.5) * contrast + 127.5);
    const last = (value: number) => invert ? 255 - value : value;
    for (let at = 0; at < pixels.length; at += 4) {
      for (let color = at; color < at + 3; color++) pixels[color] = table[pixels[color]!]!;
      if (gray || threshold !== undefined) {
        const value = brightness(pixels, at);
        pixels.fill(last(threshold === undefined ? value : value >= threshold ? 255 : 0), at, at + 3);
      } else if (invert) for (let color = at; color < at + 3; color++) pixels[color] = 255 - pixels[color]!;
    }
    return {arrays: {pixels}, shapes: {pixels: shape}};
  },

  /** Dark lines on white where the brightness changes (Sobel). `strength` makes faint ones darker. */
  edges(input) {
    const settings = new Settings(input.data, ['strength', 'invert']);
    const {pixels, width, height, shape} = pictureOf(input);
    const strength = settings.number('strength', 1, 0, 100) / 4, invert = settings.flag('invert');
    // With one more pixel around, which repeats the edge. What is transparent counts as white.
    const row = width + 2;
    const light = new Float32Array(row * (height + 2));
    for (let y = -1; y <= height; y++) for (let x = -1; x <= width; x++) {
      const at = (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4;
      light[(y + 1) * row + x + 1] = 255 + (brightness(pixels, at) - 255) * pixels[at + 3]! / 255;
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const above = y * row + x, here = above + row, below = here + row;
      const across = light[above + 2]! + 2 * light[here + 2]! + light[below + 2]! - light[above]! - 2 * light[here]! - light[below]!;
      const down = light[below]! + 2 * light[below + 1]! + light[below + 2]! - light[above]! - 2 * light[above + 1]! - light[above + 2]!;
      const line = Math.min(255, Math.sqrt(across * across + down * down) * strength);
      const at = (y * width + x) * 4;
      pixels.fill(invert ? line : 255 - line, at, at + 3);
    }
    return {arrays: {pixels}, shapes: {pixels: shape}};
  },

  /** Marks in red where `other` has another color, on a transparent picture `marks`. Says how much that is, and where. */
  difference(input) {
    const settings = new Settings(input.data, ['threshold']);
    const {pixels, width, height, shape} = pictureOf(input);
    const other = pictureOf(input, 'other');
    if (other.width !== width || other.height !== height) throw new RangeError('Both pictures must have the same size.');
    const threshold = settings.number('threshold', 30, 0, 255);
    const marks = new Uint8ClampedArray(pixels.length);
    let count = 0, left = width, top = height, right = -1, bottom = -1;
    for (let at = 0; at < pixels.length; at += 4) {
      const seen = pixels[at + 3]! > 0 || other.pixels[at + 3]! > 0;
      let most = 0;
      for (let color = at; color < at + 4; color++) most = Math.max(most, Math.abs(pixels[color]! - other.pixels[color]!));
      if (!seen || most <= threshold) continue;
      marks[at] = marks[at + 3] = 255;
      count++;
      const x = at / 4 % width, y = Math.floor(at / 4 / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    return {
      data: {count, percent: 100 * count / (width * height), ...(count ? {left, top, width: right - left + 1, height: bottom - top + 1} : {})},
      arrays: {marks}, shapes: {marks: shape}
    };
  },

  /**
   * Finds connected regions of a color. `regions` has a row for each, the largest first:
   * center x and y, left, top, width, height, and the number of pixels.
   */
  regions(input) {
    const settings = new Settings(input.data, ['color', 'tolerance', 'smallest']);
    const {pixels, width, height} = pictureOf(input);
    const wanted = colorOf(settings.get('color') ?? '#ff0000');
    const tolerance = settings.number('tolerance', 60, 0, 255), smallest = settings.number('smallest', 20, 1, width * height);
    const open = new Uint8Array(width * height);
    for (let place = 0, at = 0; place < open.length; place++, at += 4) {
      open[place] = Number(pixels[at + 3]! >= 128 && wanted.every((value, color) => Math.abs(pixels[at + color]! - value) <= tolerance));
    }
    const found: number[][] = [];
    const stack = new Int32Array(open.length);
    for (let first = 0; first < open.length; first++) {
      if (!open[first]) continue;
      let size = 1, count = 0, sumX = 0, sumY = 0, left = width, top = height, right = 0, bottom = 0;
      stack[0] = first;
      open[first] = 0;
      while (size) {
        const place = stack[--size]!;
        const x = place % width, y = (place - x) / width;
        count++;
        sumX += x;
        sumY += y;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        // Corners connect, too.
        for (let nextY = Math.max(0, y - 1); nextY <= Math.min(height - 1, y + 1); nextY++) {
          for (let nextX = Math.max(0, x - 1); nextX <= Math.min(width - 1, x + 1); nextX++) {
            const next = nextY * width + nextX;
            if (!open[next]) continue;
            open[next] = 0;
            stack[size++] = next;
          }
        }
      }
      if (count >= smallest) found.push([sumX / count, sumY / count, left, top, right - left + 1, bottom - top + 1, count]);
    }
    const kept = found.sort((a, b) => b[6]! - a[6]!).slice(0, MAX_REGIONS);
    return {data: {count: found.length}, arrays: {regions: Float64Array.from(kept.flat())}, shapes: {regions: [kept.length, REGION_COLUMNS]}};
  }
});

function colorOf(value: unknown): readonly number[] {
  const text = typeof value === 'string' ? /^#([\da-f]{6})$/iu.exec(value)?.[1] : undefined;
  if (text) return [0, 2, 4].map((at) => parseInt(text.slice(at, at + 2), 16));
  if (Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === 'number' && part >= 0 && part <= 255)) return value as number[];
  throw new RangeError('color must be like #ff0000 or [255,0,0].');
}

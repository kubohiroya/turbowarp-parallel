import {expect, it} from 'vitest';
import {numberTasks} from '../src/tasks/number-tasks.js';
import {runTask, type TaskArray} from '../src/worker-kit.js';

const host = {progress: () => undefined, emit: () => undefined, post: () => undefined, call: () => undefined};
async function run(method: string, data: unknown, numbers: TaskArray, shape: readonly number[] = [numbers.length]) {
  const response = await runTask(numberTasks, {method, data, arrays: {numbers}, shapes: {numbers: shape}, lent: []}, host, new AbortController().signal);
  if (!response.ok) throw new Error(response.message);
  return {...response, lists: Object.fromEntries(Object.entries(response.arrays).map(([name, array]) => [name, [...array as Float64Array]]))};
}

it('describes how numbers are spread', async () => {
  const numbers = new Float64Array([2, 4, 4, 4, 5, 5, 7, 9]);
  const {data, lists} = await run('statistics', {bins: 7}, numbers);
  expect(data).toEqual({median: 4.5, quarter: 4, threeQuarters: 5.5, deviation: 2, from: 2, to: 9});
  expect(lists.counts).toEqual([1, 0, 3, 2, 0, 1, 1]);
  expect((await run('statistics', {bins: 2, from: 4, to: 6}, numbers)).lists.counts).toEqual([3, 2]);
  expect((await run('statistics', {bins: 3}, new Int8Array([6, 6]))).lists.counts).toEqual([2, 0, 0]);
  expect((await run('statistics', {bins: 1}, new Float64Array([1e9 + 1, 1e9 + 3]))).data).toMatchObject({deviation: 1, median: 1e9 + 2});
  // Of a picture only the colors count.
  expect((await run('statistics', {bins: 2, from: 0, to: 255}, new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 200, 255]), [1, 2, 4])).lists.counts).toEqual([5, 1]);
});

it('sorts numbers or whole rows, and tells where they were', async () => {
  const {lists, arrays} = await run('sort', {}, new Int16Array([3, -1, 20, 3]));
  expect(lists).toEqual({numbers: [-1, 3, 3, 20], order: [1, 0, 3, 2]});
  expect(arrays.numbers).toBeInstanceOf(Int16Array);
  const table = new Float64Array([1, 50, 2, 80, 3, 50]);
  const {lists: rows, shapes} = await run('sort', {by: 1, descending: true}, table, [3, 2]);
  expect([rows, shapes]).toEqual([{numbers: [2, 80, 1, 50, 3, 50], order: [1, 0, 2]}, {numbers: [3, 2]}]);
  expect((await run('sort', {}, new Float64Array(0))).lists).toEqual({numbers: [], order: []});
});

it.each([1024, 1000])('finds the frequency and height of a wave in %i numbers', async (length) => {
  const rate = 8000, frequency = 1000;
  const wave = Float64Array.from({length}, (_, at) => 5 + 3 * Math.sin(2 * Math.PI * frequency * at / rate) + Math.sin(2 * Math.PI * 2500 * at / rate));
  const {data, lists} = await run('spectrum', {rate}, wave);
  const {peak, level, step} = data as {peak: number; level: number; step: number};
  expect([lists.levels!.length, step]).toEqual([513, rate / 1024]);
  expect(Math.abs(peak - frequency)).toBeLessThanOrEqual(step / 2);
  expect(level).toBeCloseTo(3, 2);
  expect(lists.levels![0]).toBeCloseTo(5, 2);
  expect(lists.levels![Math.round(2500 / step)]).toBeCloseTo(1, 2);
  expect(lists.levels![Math.round(1800 / step)]).toBeLessThan(0.01);
});

it('knows a flat line from a wave, and counts waves without a rate', async () => {
  expect((await run('spectrum', {}, new Float64Array(64).fill(0.1))).data).toMatchObject({peak: 0});
  expect((await run('spectrum', {}, Float32Array.from({length: 64}, (_, at) => Math.cos(2 * Math.PI * 5 * at / 64)))).data).toMatchObject({peak: 5});
  const fast = await run('spectrum', {}, Float64Array.from({length: 64}, (_, at) => at % 2 ? -2 : 2));
  expect(fast.data).toMatchObject({peak: 32});
  expect(fast.lists.levels!.at(-1)).toBeCloseTo(2, 9);
});

it('refuses what it cannot use, and says why', async () => {
  for (const [method, data, numbers, shape, message] of [
    ['statistics', {}, new Float64Array(0), undefined, 'The array is empty'], ['statistics', {bins: 1.5}, new Float64Array(1), undefined, 'bins must be a whole number'],
    ['statistics', {from: 2, to: 1}, new Float64Array(1), undefined, 'from must not be larger'], ['sort', {by: 2}, new Float64Array(4), [2, 2], 'by must be a number from 0 to 1'],
    ['sort', {}, new Uint8ClampedArray(4), [1, 1, 4], 'A picture cannot be sorted'], ['sort', {}, new Float64Array([1, NaN]), undefined, 'no finite number at 1'],
    ['sort', {}, new BigInt64Array(1), undefined, 'without 64-bit integers'], ['spectrum', {}, new Float64Array(3), undefined, 'must have 4 to']
  ] as const) await expect(run(method, data, numbers, shape)).rejects.toThrow(message);
});

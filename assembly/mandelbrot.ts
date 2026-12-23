// Keep the first 64 KiB page for compiler data. No heap allocations or imports.
// Output is a dense RGBA band in independent memory in each Worker.
export function render(
  width: i32, height: i32, limit: i32, start: i32, end: i32,
  minX: f64, maxX: f64, minY: f64, maxY: f64
): void {
  let offset: usize = 65536;
  for (let row = start; row < end; ++row) {
    const cy: f64 = minY + (maxY - minY) * row / height;
    for (let col: i32 = 0; col < width; ++col) {
      const cx: f64 = minX + (maxX - minX) * col / width;
      let x: f64 = 0, y: f64 = 0, n: i32 = 0;
      while (n < limit && x * x + y * y <= 4.0) {
        const next = x * x - y * y + cx;
        y = 2.0 * x * y + cy;
        x = next;
        ++n;
      }
      const red = n == limit ? 0 : (n * 12) & 255;
      store<u32>(offset, red | ((red >> 1) << 8) | ((red >> 2) << 16) | 0xff000000);
      offset += 4;
    }
  }
}

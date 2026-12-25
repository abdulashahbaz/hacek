// The arithmetic of one block, compiled to WebAssembly SIMD by tools/build-kernel.mjs.
// Written in AssemblyScript. All arrays are 32-bit floats, all sizes multiples of 4
// except the number of output rows of the last layer, which is padded with zero rows.
//
// Matrices are stored in strips of 16 output rows: for every input column the 16
// weights lie next to each other, so one input value is multiplied into 16 rows at once.

// out[rows] = matrix * x[cols] (+ bias). Inputs that are exactly zero are skipped:
// the gate switches off about half of them.
function multiply(w: usize, x: usize, bias: usize, out: usize, rows: i32, cols: i32, list: usize): void {
  let n: i32 = 0;
  for (let c: i32 = 0; c < cols; c++) {
    if (load<f32>(x + (<usize>c << 2)) != 0) { store<i32>(list + (<usize>n << 2), c); n++; }
  }
  for (let r: i32 = 0; r < rows; r += 16) {
    let a0 = f32x4.splat(0), a1 = a0, a2 = a0, a3 = a0;
    if (bias) {
      const b = bias + (<usize>r << 2);
      a0 = v128.load(b); a1 = v128.load(b, 16); a2 = v128.load(b, 32); a3 = v128.load(b, 48);
    }
    for (let i: i32 = 0; i < n; i++) {
      const c = <usize>load<i32>(list + (<usize>i << 2));
      const v = v128.load32_splat(x + (c << 2));
      const p = w + (c << 6);
      a0 = f32x4.add(a0, f32x4.mul(v, v128.load(p)));
      a1 = f32x4.add(a1, f32x4.mul(v, v128.load(p, 16)));
      a2 = f32x4.add(a2, f32x4.mul(v, v128.load(p, 32)));
      a3 = f32x4.add(a3, f32x4.mul(v, v128.load(p, 48)));
    }
    const o = out + (<usize>r << 2);
    v128.store(o, a0); v128.store(o, a1, 16); v128.store(o, a2, 32); v128.store(o, a3, 48);
    w += <usize>cols << 6;
  }
}

function norm(x: usize, gain: usize, out: usize, d: i32): void {
  let s = f32x4.splat(0);
  const end = <usize>d << 2;
  for (let i: usize = 0; i < end; i += 16) { const v = v128.load(x + i); s = f32x4.add(s, f32x4.mul(v, v)); }
  const sum = f32x4.extract_lane(s, 0) + f32x4.extract_lane(s, 1) + f32x4.extract_lane(s, 2) + f32x4.extract_lane(s, 3);
  const k = f32x4.splat(1 / sqrt<f32>(sum / <f32>d + 1e-6));
  for (let i: usize = 0; i < end; i += 16) {
    v128.store(out + i, f32x4.mul(f32x4.mul(v128.load(x + i), k), v128.load(gain + i)));
  }
}

// One block for `count` neighbouring characters. `x` points at the first of them in
// the layer below; `left` characters before it and right after the last must exist.
export function block(x: usize, out: usize, count: i32, d: i32, h: i32, left: i32, size: i32,
                      mix: usize, gain: usize, up: usize, bias: usize, down: usize, tmp: usize): void {
  const row = <usize>d << 2, half = <usize>h << 2, list = tmp + row + half * 2 + row;
  for (let n: i32 = 0; n < count; n++) {
    const first = x - <usize>left * row;
    for (let i: usize = 0; i < row; i += 16) {
      let s = f32x4.splat(0);
      let p = first + i, m = mix + i;
      for (let k: i32 = 0; k < size; k++) { s = f32x4.add(s, f32x4.mul(v128.load(p), v128.load(m))); p += row; m += row; }
      v128.store(tmp + i, s);
    }
    norm(tmp, gain, tmp, d);
    const g = tmp + row;
    multiply(up, tmp, bias, g, h * 2, d, list);
    const zero = f32x4.splat(0);
    for (let i: usize = 0; i < half; i += 16) {
      v128.store(g + i, f32x4.mul(v128.load(g + i), f32x4.max(v128.load(g + half + i), zero)));
    }
    const r = g + half * 2;
    multiply(down, g, 0, r, d, h, list);
    for (let i: usize = 0; i < row; i += 16) v128.store(out + i, f32x4.add(v128.load(x + i), v128.load(r + i)));
    x += row; out += row;
  }
}

// Last layer: one score per mark for `count` characters.
export function head(x: usize, out: usize, count: i32, d: i32, rows: i32, gain: usize, w: usize, bias: usize, tmp: usize): void {
  const row = <usize>d << 2;
  for (let n: i32 = 0; n < count; n++) {
    norm(x, gain, tmp, d);
    multiply(w, tmp, bias, out, rows, d, tmp + row);
    x += row; out += <usize>rows << 2;
  }
}

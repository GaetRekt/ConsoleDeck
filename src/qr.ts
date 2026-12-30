/* A QR code without any library: the address of the web remote with its pairing code, for the phone's camera.
 * Byte mode, error correction M (15 % of the code may be lost), versions 1 to 10 (up to 213 bytes: an address is about
 * 40). The steps of ISO/IEC 18004: the data bits, Reed-Solomon over GF(256), the function patterns, the zigzag placement,
 * the eight masks scored by the four penalty rules, the format and version bits. Nothing here touches Steam or the DOM:
 * Node runs this file in the tests, and zbarimg reads back what it draws. */

// Level M, by version: [error correction codewords per block, [blocks, data codewords] groups].
const BLOCKS: Array<[number, Array<[number, number]>]> = [
  [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]],
  [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]],
];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const FORMAT_M = 0;   // the two bits of level M

const dataCapacity = (v: number) => BLOCKS[v - 1][1].reduce((n, [blocks, size]) => n + blocks * size, 0);

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function rsDivisor(degree: number): number[] {
  const out = new Array(degree).fill(0); out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) { out[j] = gfMul(out[j], root); if (j + 1 < degree) out[j] ^= out[j + 1]; }
    root = gfMul(root, 2);
  }
  return out;
}
export function rsRemainder(data: number[], degree: number): number[] {
  const divisor = rsDivisor(degree), out = new Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ (out.shift() as number); out.push(0);
    divisor.forEach((c, i) => { out[i] ^= gfMul(c, factor); });
  }
  return out;
}

/** The smallest version that holds `bytes` bytes; 0 when none of 1 to 10 does. */
export function versionFor(bytes: number): number {
  for (let v = 1; v <= 10; v++) if (4 + (v < 10 ? 8 : 16) + 8 * bytes <= dataCapacity(v) * 8) return v;
  return 0;
}

function codewords(bytes: number[], v: number): number[] {
  const bits: number[] = [];
  const put = (value: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(0b0100, 4); put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capacity = dataCapacity(v) * 8;
  put(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; data.length < capacity / 8; pad ^= 0xec ^ 0x11) data.push(pad);
  // blocks, their error correction, interleaved
  const [ec, groups] = BLOCKS[v - 1];
  const blocks: number[][] = [];
  let at = 0;
  for (const [count, size] of groups) for (let i = 0; i < count; i++) { blocks.push(data.slice(at, at + size)); at += size; }
  const ecs = blocks.map((b) => rsRemainder(b, ec));
  const out: number[] = [];
  const longest = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ec; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

const MASKS: Array<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0, (_x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

class Grid {
  size: number; dark: boolean[][]; fixed: boolean[][];
  constructor(size: number) {
    this.size = size;
    this.dark = Array.from({ length: size }, () => new Array(size).fill(false));
    this.fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  }
  set(x: number, y: number, dark: boolean) { this.dark[y][x] = dark; this.fixed[y][x] = true; }
}

function functionPatterns(g: Grid, v: number) {
  const n = g.size;
  for (let i = 0; i < n; i++) { g.set(6, i, i % 2 === 0); g.set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < n && y >= 0 && y < n) g.set(x, y, d !== 2 && d !== 4);
    }
  }
  const pos = ALIGN[v - 1], last = pos.length - 1;
  pos.forEach((cy, i) => pos.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) g.set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  formatBits(g, 0);     // reserved now, written for real once the mask is chosen
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3);
      g.set(a, b, bit); g.set(b, a, bit);
    }
  }
}

function formatBits(g: Grid, mask: number) {
  const n = g.size, data = (FORMAT_M << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) g.set(8, i, bit(i));
  g.set(8, 7, bit(6)); g.set(8, 8, bit(7)); g.set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) g.set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) g.set(n - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) g.set(8, n - 15 + i, bit(i));
  g.set(8, n - 8, true);   // the dark module
}

function place(g: Grid, data: number[]) {
  const n = g.size;
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? n - 1 - vert : vert;
      if (!g.fixed[y][x]) { g.dark[y][x] = i < data.length * 8 && ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }
}

function applyMask(g: Grid, mask: number): boolean[][] {
  return g.dark.map((row, y) => row.map((d, x) => (g.fixed[y][x] ? d : d !== MASKS[mask](x, y))));
}

/** The four penalty rules of the standard: runs, 2×2 blocks, finder-like patterns, balance of dark and light. */
export function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0, dark = 0;
  const lines: boolean[][] = [...m, ...m[0].map((_, x) => m.map((row) => row[x]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else { if (run >= 5) score += 3 + run - 5; run = 1; }
    }
    const s = line.map((d) => (d ? '1' : '0')).join('');
    for (let i = s.indexOf('1011101'); i >= 0; i = s.indexOf('1011101', i + 1)) {
      const before = s.slice(Math.max(0, i - 4), i), after = s.slice(i + 7, i + 11);
      if ((i >= 4 && before === '0000') || (after.length === 4 && after === '0000')) score += 40;
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++;
    if (x + 1 < n && y + 1 < n && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  }
  score += 10 * Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5);
  return score;
}

/** The modules of the code (true is dark), row by row; null when the text is too long for version 10. `mask` forces one
 * of the eight masks (the tests); otherwise the one with the lowest penalty is taken. */
export function qrMatrix(text: string, mask?: number): boolean[][] | null {
  const bytes = Array.from(new TextEncoder().encode(text));
  const v = versionFor(bytes.length);
  if (!v) return null;
  const g = new Grid(17 + 4 * v);
  functionPatterns(g, v);
  place(g, codewords(bytes, v));
  let best = 0, bestScore = Infinity;
  for (const k of mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [mask]) {
    formatBits(g, k);
    const s = penalty(applyMask(g, k));
    if (s < bestScore) { best = k; bestScore = s; }
  }
  formatBits(g, best);
  return applyMask(g, best);
}

/** One SVG path of the dark modules, with a quiet zone of `margin` modules: drawn on white at any size. */
export function qrPath(m: boolean[][], margin = 4): { path: string; size: number } {
  let path = '';
  m.forEach((row, y) => row.forEach((d, x) => { if (d) path += `M${x + margin} ${y + margin}h1v1h-1z`; }));
  return { path, size: m.length + 2 * margin };
}

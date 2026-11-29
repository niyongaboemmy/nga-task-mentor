/**
 * Compact QR Code encoder: byte mode, versions 1-10, error correction M,
 * automatic mask selection. Enough for verification links (up to 213 bytes).
 *
 * The algorithm follows the QR Code specification (ISO/IEC 18004) and the
 * structure of Project Nayuki's QR Code generator library (MIT License,
 * https://www.nayuki.io/page/qr-code-generator-library). Written for the
 * Report Card Studio because the client has no QR dependency.
 */

/** ECC M block layout per version: [ec codewords per block, [blocks, data codewords][]]. */
const ECC_M: Array<[number, Array<[number, number]>]> = [
  [10, [[1, 16]]],
  [16, [[1, 28]]],
  [26, [[1, 44]]],
  [18, [[2, 32]]],
  [24, [[2, 43]]],
  [16, [[4, 27]]],
  [18, [[4, 31]]],
  [22, [[2, 38], [2, 39]]],
  [22, [[3, 36], [2, 37]]],
  [26, [[4, 43], [1, 44]]],
];

const ALIGNMENT: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/** Format bits of error correction level M. */
const ECL_M_BITS = 0;
export const QR_MAX_VERSION = 10;

export interface QrMatrix {
  version: number;
  size: number;
  mask: number;
  /** modules[y][x], true = dark. */
  modules: boolean[][];
}

function utf8(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function dataCapacity(version: number): number {
  return ECC_M[version - 1][1].reduce((a, [n, d]) => a + n * d, 0);
}

// ── Reed-Solomon over GF(256), primitive polynomial 0x11D ──────────────────
function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ (result.shift() as number);
    result.push(0);
    divisor.forEach((coef, i) => (result[i] ^= gfMul(coef, factor)));
  }
  return result;
}

// ── data codewords ──────────────────────────────────────────────────────────
function encodeData(bytes: number[], version: number): number[] {
  const capacityBits = dataCapacity(version) * 8;
  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacityBits - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacityBits; pad ^= 0xec ^ 0x11) push(pad, 8);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  return out;
}

function addEccAndInterleave(data: number[], version: number): number[] {
  const [ecLen, groups] = ECC_M[version - 1];
  const divisor = rsDivisor(ecLen);
  const blocks: Array<{ data: number[]; ec: number[] }> = [];
  let k = 0;
  for (const [count, len] of groups)
    for (let i = 0; i < count; i++) {
      const d = data.slice(k, k + len);
      k += len;
      blocks.push({ data: d, ec: rsRemainder(d, divisor) });
    }
  const out: number[] = [];
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

// ── matrix ──────────────────────────────────────────────────────────────────
class Builder {
  readonly size: number;
  readonly modules: boolean[][];
  readonly isFunction: boolean[][];
  readonly version: number;

  constructor(version: number) {
    this.version = version;
    this.size = version * 4 + 17;
    this.modules = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.isFunction = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
  }

  setFunction(x: number, y: number, dark: boolean): void {
    this.modules[y][x] = dark;
    this.isFunction[y][x] = true;
  }

  drawFunctionPatterns(): void {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      this.setFunction(6, i, i % 2 === 0);
      this.setFunction(i, 6, i % 2 === 0);
    }
    this.finder(3, 3);
    this.finder(n - 4, 3);
    this.finder(3, n - 4);
    const pos = ALIGNMENT[this.version - 1];
    const last = pos.length - 1;
    for (let i = 0; i < pos.length; i++)
      for (let j = 0; j < pos.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
        this.alignment(pos[i], pos[j]);
      }
    this.drawFormat(0);
    this.drawVersion();
  }

  private finder(x: number, y: number): void {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && xx < this.size && yy >= 0 && yy < this.size) this.setFunction(xx, yy, dist !== 2 && dist !== 4);
      }
  }

  private alignment(x: number, y: number): void {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.setFunction(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }

  drawFormat(mask: number): void {
    const data = (ECL_M_BITS << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) !== 0;
    const n = this.size;
    for (let i = 0; i <= 5; i++) this.setFunction(8, i, bit(i));
    this.setFunction(8, 7, bit(6));
    this.setFunction(8, 8, bit(7));
    this.setFunction(7, 8, bit(8));
    for (let i = 9; i < 15; i++) this.setFunction(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) this.setFunction(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) this.setFunction(8, n - 15 + i, bit(i));
    this.setFunction(8, n - 8, true);
  }

  private drawVersion(): void {
    if (this.version < 7) return;
    let rem = this.version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (this.version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.setFunction(a, b, dark);
      this.setFunction(b, a, dark);
    }
  }

  drawCodewords(data: number[]): void {
    let i = 0;
    const n = this.size;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < n; vert++)
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? n - 1 - vert : vert;
          if (!this.isFunction[y][x] && i < data.length * 8) {
            this.modules[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0;
            i++;
          }
        }
    }
  }

  applyMask(mask: number): void {
    for (let y = 0; y < this.size; y++)
      for (let x = 0; x < this.size; x++) {
        if (this.isFunction[y][x]) continue;
        let invert: boolean;
        switch (mask) {
          case 0: invert = (x + y) % 2 === 0; break;
          case 1: invert = y % 2 === 0; break;
          case 2: invert = x % 3 === 0; break;
          case 3: invert = (x + y) % 3 === 0; break;
          case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
          case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          default: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        }
        if (invert) this.modules[y][x] = !this.modules[y][x];
      }
  }

  penalty(): number {
    const n = this.size;
    const m = this.modules;
    let score = 0;
    const runs = (get: (i: number, j: number) => boolean) => {
      for (let i = 0; i < n; i++) {
        let run = 1;
        for (let j = 1; j <= n; j++) {
          if (j < n && get(i, j) === get(i, j - 1)) run++;
          else {
            if (run >= 5) score += 3 + (run - 5);
            run = 1;
          }
        }
      }
    };
    runs((i, j) => m[i][j]);
    runs((i, j) => m[j][i]);
    for (let y = 0; y < n - 1; y++)
      for (let x = 0; x < n - 1; x++) {
        const c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
      }
    // Finder-like patterns (1:1:3:1:1 with four light modules on one side).
    const a = [true, false, true, true, true, false, true, false, false, false, false];
    const b = [false, false, false, false, true, false, true, true, true, false, true];
    const finderLike = (get: (k: number) => boolean) => {
      for (let k = 0; k + 11 <= n; k++) {
        let ma = true;
        let mb = true;
        for (let t = 0; t < 11 && (ma || mb); t++) {
          const v = get(k + t);
          if (v !== a[t]) ma = false;
          if (v !== b[t]) mb = false;
        }
        if (ma) score += 40;
        if (mb) score += 40;
      }
    };
    for (let i = 0; i < n; i++) {
      finderLike((k) => m[i][k]);
      finderLike((k) => m[k][i]);
    }
    let dark = 0;
    for (const row of m) for (const c of row) if (c) dark++;
    const total = n * n;
    const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    score += Math.max(0, k) * 10;
    return score;
  }
}

/** Encode `text` (UTF-8, byte mode, ECC M) into a QR matrix. Throws when it doesn't fit version 10. */
export function encodeQr(text: string): QrMatrix {
  const bytes = utf8(text);
  let version = 0;
  for (let v = 1; v <= QR_MAX_VERSION; v++) {
    const needed = 4 + (v < 10 ? 8 : 16) + bytes.length * 8;
    if (needed <= dataCapacity(v) * 8) {
      version = v;
      break;
    }
  }
  if (!version) throw new Error(`QR: ${bytes.length} bytes do not fit a version ${QR_MAX_VERSION} code`);
  const codewords = addEccAndInterleave(encodeData(bytes, version), version);
  const q = new Builder(version);
  q.drawFunctionPatterns();
  q.drawCodewords(codewords);
  let best = 0;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    q.applyMask(mask);
    q.drawFormat(mask);
    const s = q.penalty();
    if (s < bestScore) {
      best = mask;
      bestScore = s;
    }
    q.applyMask(mask); // XOR again to undo
  }
  q.applyMask(best);
  q.drawFormat(best);
  return { version, size: q.size, mask: best, modules: q.modules };
}

const pathCache = new Map<string, { n: number; d: string }>();

/**
 * One SVG path for the dark modules with a `quiet`-module border, cached by
 * text. Returns the viewBox size (modules) and the path data.
 */
export function qrPath(text: string, quiet = 2): { n: number; d: string } {
  const key = `${quiet}|${text}`;
  const hit = pathCache.get(key);
  if (hit) return hit;
  const q = encodeQr(text);
  let d = "";
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.modules[y][x]) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  const out = { n: q.size + quiet * 2, d };
  if (pathCache.size > 200) pathCache.clear();
  pathCache.set(key, out);
  return out;
}

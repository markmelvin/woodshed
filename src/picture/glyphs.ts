/** Tells single characters apart by comparing them with the same characters drawn in common fonts. */
export interface Box { x: number; y: number; w: number; h: number }
/** `ink` runs from 0 (background) to 1. */
export interface Ink { width: number; height: number; ink: Float32Array }

const W = 12, H = 16;
interface Shape { cells: Float32Array; ratio: number }
export interface Template extends Shape { char: string }

/** A character squeezed onto a small grid, brightness evened out. */
function shape({ width, ink }: Ink, b: Box): Shape {
  const cells = new Float32Array(W * H);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const x0 = b.x + b.w * c / W, x1 = b.x + b.w * (c + 1) / W, y0 = b.y + b.h * r / H, y1 = b.y + b.h * (r + 1) / H;
    let sum = 0, area = 0;
    for (let y = Math.floor(y0); y < Math.ceil(y1); y++) for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
      const part = (Math.min(x1, x + 1) - Math.max(x0, x)) * (Math.min(y1, y + 1) - Math.max(y0, y));
      sum += part * ink[y * width + x]; area += part;
    }
    cells[r * W + c] = sum / area;
  }
  let mean = 0; for (const v of cells) mean += v / cells.length;
  let size = 0; for (let i = 0; i < cells.length; i++) { cells[i] -= mean; size += cells[i] ** 2; }
  size = Math.sqrt(size) || 1;
  for (let i = 0; i < cells.length; i++) cells[i] /= size;
  return { cells, ratio: b.w / b.h };
}

const FONTS = ['bold 48px Arial', '48px Arial', 'bold 48px system-ui', '48px system-ui', 'bold 48px Verdana', '48px Verdana', '48px Georgia', 'bold 48px "Times New Roman"', '48px "Times New Roman"', 'bold 48px monospace'];
export function drawTemplates(chars: string): Template[] {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })!, out: Template[] = [];
  canvas.width = canvas.height = 80;
  for (const font of FONTS) for (const char of chars) {
    g.fillStyle = '#000'; g.fillRect(0, 0, 80, 80);
    g.font = font; g.fillStyle = '#fff'; g.fillText(char, 16, 58);
    const d = g.getImageData(0, 0, 80, 80).data, ink = Float32Array.from({ length: 6400 }, (_, i) => d[i * 4] / 255);
    let x0 = 80, x1 = 0, y0 = 80, y1 = 0;
    for (let i = 0; i < 6400; i++) if (ink[i] > 0.4) { const x = i % 80, y = i / 80 | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 >= x0) out.push({ char, ...shape({ width: 80, height: 80, ink }, { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }) });
  }
  return out;
}
/** @returns the likeliest character, how alike it is (0…1), and how far ahead of the next one */
export function recognise(ink: Ink, box: Box, templates: Template[]): { char: string; score: number; lead: number } {
  const s = shape(ink, box), best = new Map<string, number>();
  for (const t of templates) {
    let v = 0; for (let i = 0; i < s.cells.length; i++) v += s.cells[i] * t.cells[i];
    v -= 0.35 * Math.abs(Math.log(s.ratio / t.ratio));
    if (v > (best.get(t.char) ?? -9)) best.set(t.char, v);
  }
  const [a, b] = [...best].sort((x, y) => y[1] - x[1]);
  return { char: a[0], score: a[1], lead: a[1] - (b?.[1] ?? 0) };
}

export interface Blob extends Box { size: number; peak: number }
/** Connected patches of ink inside a region. */
export function blobs({ width, height, ink }: Ink, r: Box, level: number): Blob[] {
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y)), x1 = Math.min(width, Math.ceil(r.x + r.w)), y1 = Math.min(height, Math.ceil(r.y + r.h)), w = x1 - x0;
  const seen = new Uint8Array(Math.max(0, w * (y1 - y0))), out: Blob[] = [], stack: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (seen[(y - y0) * w + x - x0] || ink[y * width + x] < level) continue;
    let a = x, b = x, c = y, d = y, size = 0, peak = 0;
    seen[(y - y0) * w + x - x0] = 1; stack.push(y * width + x);
    while (stack.length) {
      const p = stack.pop()!, px = p % width, py = (p - px) / width;
      size++; peak = Math.max(peak, ink[p]); a = Math.min(a, px); b = Math.max(b, px); c = Math.min(c, py); d = Math.max(d, py);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = px + dx, ny = py + dy;
        if (nx < x0 || nx >= x1 || ny < y0 || ny >= y1) continue;
        const k = (ny - y0) * w + nx - x0;
        if (!seen[k] && ink[ny * width + nx] >= level) { seen[k] = 1; stack.push(ny * width + nx); }
      }
    }
    out.push({ x: a, y: c, w: b - a + 1, h: d - c + 1, size, peak });
  }
  return out;
}

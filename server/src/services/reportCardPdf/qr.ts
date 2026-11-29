import QRCode from "qrcode";

/**
 * A real QR code (qrcode package, error correction M) drawn as vector
 * squares with a 2-module quiet zone, like the screen renderer's SVG, so it
 * stays sharp at any print size and needs no image decoding.
 */

interface Matrix {
  n: number;
  dark: (r: number, c: number) => boolean;
}

const cache = new Map<string, Matrix>();
const MAX_CACHE = 500;

function matrixFor(text: string): Matrix {
  let m = cache.get(text);
  if (!m) {
    const q = QRCode.create(text, { errorCorrectionLevel: "M" });
    const size = q.modules.size;
    const data = q.modules.data;
    m = { n: size, dark: (r, c) => !!data[r * size + c] };
    if (cache.size >= MAX_CACHE) cache.clear();
    cache.set(text, m);
  }
  return m;
}

/** Draws the QR for `text` as a `px`-point square at (x, y). */
export function drawQr(pdf: PDFKit.PDFDocument, text: string, x: number, y: number, size: number): void {
  const m = matrixFor(text);
  const total = m.n + 4;
  const u = size / total;
  pdf.save();
  pdf.rect(x, y, size, size).fill("#FFFFFF");
  pdf.fillColor("#000000");
  for (let r = 0; r < m.n; r++) {
    // Runs of dark modules in a row become one rectangle (fewer PDF operators).
    let c = 0;
    while (c < m.n) {
      if (!m.dark(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < m.n && m.dark(r, c)) c++;
      pdf.rect(x + (start + 2) * u, y + (r + 2) * u, (c - start) * u + 0.01, u + 0.01);
    }
  }
  pdf.fill("#000000");
  pdf.restore();
}

/**
 * JPEG colour-space repair for pdfkit (no imports: also used by the
 * document letterhead, which must not load the Studio asset store).
 */

const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const JPEG_COLOR_SPACES: Record<number, string> = { 1: "DeviceGray", 3: "DeviceRGB", 4: "DeviceCMYK" };

/** Number of colour components of a JPEG, read from its SOF segment (null when there is none). */
export function jpegComponents(b: Buffer): number | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let pos = 2;
  while (pos + 4 <= b.length) {
    if (b[pos] !== 0xff) {
      pos++;
      continue;
    }
    const marker = b[pos + 1];
    // Fill bytes and stand-alone markers carry no length.
    if (marker === 0xff) {
      pos++;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      pos += 2;
      continue;
    }
    if (SOF.has(marker)) return pos + 9 < b.length ? b[pos + 9] : null;
    if (marker === 0xda || marker === 0xd9) return null; // scan data / end before any frame header
    pos += 2 + b.readUInt16BE(pos + 2);
  }
  return null;
}

/**
 * pdfkit 0.19 reads a JPEG's component count one byte too far (it takes the
 * first component's id, usually 1), so colour JPEGs were embedded as
 * DeviceGray and printed as black and white stripes. Set the colour space
 * from the real count before the image is embedded (pdfkit embeds lazily and
 * adds the CMYK Decode array itself when it sees DeviceCMYK).
 */
export function fixJpegColorSpace(img: unknown, bytes: Buffer): void {
  if (!img) return;
  const n = jpegComponents(bytes);
  const space = n != null ? JPEG_COLOR_SPACES[n] : undefined;
  const jpeg = img as { colorSpace?: string; obj?: unknown };
  if (space && typeof jpeg === "object" && "colorSpace" in jpeg && !jpeg.obj) jpeg.colorSpace = space;
}


// The tilled soil of a Field Plot (kits/farm-art.md): shallow furrows in grainy earth as three tiling pictures of one height field.
// Whole numbers only, so the pixels are the same everywhere. Every table of the look is in SOIL.

export const SOIL = {
  size: 256, seed: 42,
  /** Cells of the coarse and the fine grain across the picture, and how much of 255 the fine one gets. */
  grain: 8, fine: 64, fineShare: 80,
  /** Furrows across the picture, how much of 255 they take from the grain, and how far their edges are softened. */
  furrows: 4, furrowShare: 140, softness: 3,
  /** Colours of the lowest and the highest earth, sRGB, and their roughness. */
  low: [38, 23, 12], high: [145, 102, 58], rough: [180, 240],
  normalStrength: 2,
} as const;

/** A fraction rounded half away from zero. */
const ratio = (top: number, bottom: number) => Math.sign(top) * Math.floor((Math.abs(top) + Math.floor(bottom / 2)) / bottom);
const between = (low: number, high: number, at: number, of: number) => low + ratio((high - low) * at, of);

/** Value noise on a lattice of `grid` by `grid` cells that tiles, a byte a pixel. */
function noise(seed: number, grid: number, size: number) {
  let key = 0x811c9dc5;
  for (const letter of String(seed)) key = Math.imul(key ^ letter.charCodeAt(0), 0x01000193);
  const corner = (x: number, y: number) => {
    let mixed = key ^ Math.imul((x % grid) + 1, 0x9e3779b1) ^ Math.imul((y % grid) + 1, 0x85ebca6b) ^ 0xc2b2ae35;
    mixed = Math.imul(mixed ^ (mixed >>> 16), 0x7feb352d);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x846ca68b);
    return (mixed ^ (mixed >>> 16)) >>> 24;
  };
  return Uint8Array.from({ length: size * size }, (_, index) => {
    const x = (index % size) * grid, y = Math.floor(index / size) * grid, [column, row] = [Math.floor(x / size), Math.floor(y / size)];
    const [top, bottom] = [row, row + 1].map((line) => between(corner(column, line), corner(column + 1, line), x % size, size));
    return between(top!, bottom!, y % size, size);
  });
}

/** One period of furrows, side by side along x: bands of low and high earth with soft edges. */
function furrows() {
  const width = SOIL.furrows * 16, reach = SOIL.softness;
  let band: number[] = Array.from({ length: width }, (_, x) => (x % 16 < 8 ? 0 : 255));
  for (let pass = 0; pass < 2; pass += 1) {
    const sharp = band;
    band = sharp.map((_, x) => {
      let sum = 0;
      for (let step = -reach; step <= reach; step += 1) sum += sharp[(x + step + width) % width]!;
      return ratio(sum, 2 * reach + 1);
    });
  }
  return band;
}

export type Picture = { width: number; height: number; pixels: Buffer };

export function tilledSoil(): Record<"color" | "normal" | "roughness", Picture> {
  const { size } = SOIL, coarse = noise(SOIL.seed, SOIL.grain, size), fine = noise(SOIL.seed + 1, SOIL.fine, size), band = furrows();
  const heights = coarse.map((value, index) => {
    const grain = Math.round((value * (255 - SOIL.fineShare) + fine[index]! * SOIL.fineShare) / 255);
    return Math.round((grain * (255 - SOIL.furrowShare) + band[Math.floor(((index % size) * band.length) / size)]! * SOIL.furrowShare) / 255);
  });
  const picture = (at: (x: number, y: number, height: number) => readonly number[]): Picture => {
    const pixels = Buffer.alloc(size * size * 4, 255);
    heights.forEach((height, index) => pixels.set(at(index % size, Math.floor(index / size), height), index * 4));
    return { width: size, height: size, pixels };
  };
  const height = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)]!;
  const mix = (low: number, high: number, at: number) => Math.round((low * (255 - at) + high * at) / 255);
  return {
    color: picture((_x, _y, at) => SOIL.low.map((low, part) => mix(low, SOIL.high[part]!, at))),
    // Green points down the picture, as three.js's normalScale (1, -1) in packages/game-scene wants it.
    normal: picture((x, y) => {
      const slope = [(height(x - 1, y) - height(x + 1, y)) * SOIL.normalStrength, (height(x, y - 1) - height(x, y + 1)) * SOIL.normalStrength, 510];
      const length = Math.floor(Math.sqrt(slope.reduce((sum, part) => sum + part * part, 0)));
      return slope.map((part) => Math.max(0, Math.min(255, 128 + ratio(part * 127, length))));
    }),
    roughness: picture((_x, _y, at) => Array(3).fill(mix(SOIL.rough[0], SOIL.rough[1], at))),
  };
}

// The shapes demo's emblem as a formula: an eight-pointed star in warm
// orange on a teal disc with a pale rim. gen-assets.mjs samples it at 64x64
// for the cart's emblem.png; make-art.mjs samples it larger for the key art.

/** Radius of the disc, in the emblem's own 64-unit space (centre 0,0). */
export const EMBLEM_RADIUS = 30;

/** [r, g, b] (0..255) at dx,dy from the centre, or null outside the disc. */
export function emblemPixel(dx, dy) {
  const r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
  if (r > EMBLEM_RADIUS) return null;
  const star = 10 + 14 * Math.pow(Math.abs(Math.cos(a * 4)), 3);
  if (r < star) {
    const t = r / star;
    return [255, Math.round(200 - 90 * t), Math.round(60 - 40 * t)];
  }
  const ring = r > 27 ? 1 : 0;
  return [ring ? 230 : 20, ring ? 240 : 110, ring ? 250 : 120];
}

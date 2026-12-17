// node apps/client/scripts/pack-clay-buildings.mjs (ImageMagick 7)
// Pack the approved three-quarter views for Pixi and cards. No sheet or GLB is modified.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const source = fileURLToPath(
  new URL('../../../docs/assets/reference/tripo/buildings/', import.meta.url),
);
const output = fileURLToPath(new URL('../src/assets/images/clay-buildings/', import.meta.url));
mkdirSync(output, { recursive: true });

const size = 896;
const square = size + 'x' + size;
for (const id of readdirSync(source)) {
  const input = join(source, id, 'design.png');
  if (!existsSync(input)) continue;
  const pixels = execFileSync(
    'magick',
    [
      input,
      '-resize',
      square + '>',
      '-gravity',
      'center',
      '-background',
      'white',
      '-extent',
      square,
      '-alpha',
      'on',
      '-depth',
      '8',
      'rgba:-',
    ],
    { maxBuffer: size * size * 4 + 1024 },
  );

  // The design views use a white studio matte. Account for partial coverage at
  // antialiased edges so that no white halo is composited over the park.
  let left = size,
    right = 0,
    top = size,
    bottom = 0;
  const reachesGround = new Uint8Array(size);
  for (let i = pixels.length - 4; i >= 0; i -= 4) {
    const x = (i / 4) % size;
    const y = Math.floor(i / 4 / size);
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    const min = Math.min(r, g, b);
    const chroma = Math.max(r, g, b) - min;
    // A neutral shadow below the silhouette should darken the lawn. Keep
    // opaque materials such as stone, glass and metal inside the model intact.
    if (min < 120 || chroma > 36) reachesGround[x] = 1;
    const opacity =
      !reachesGround[x] && y > size / 3 ? (247 - min) / 225 : (244 - min + chroma * 2) / 110;
    const alpha = Math.max(0, Math.min(1, opacity));
    pixels[i + 3] = Math.round(alpha * 255);
    if (alpha === 0) continue;
    if (alpha < 1) {
      for (let j = i; j < i + 3; j++) {
        pixels[j] = Math.max(0, Math.round(255 - (255 - pixels[j]) / alpha));
      }
    }
    if (alpha > 0.5) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (left <= 4 || top <= 4 || right <= left || bottom <= top) throw new Error('Check ' + id);
  const crop = right - left + 9 + 'x' + (bottom - top + 9) + '+' + (left - 4) + '+' + (top - 4);
  execFileSync(
    'magick',
    [
      '-size',
      square,
      '-depth',
      '8',
      'rgba:-',
      '-crop',
      crop,
      '+repage',
      '-resize',
      '448x448>',
      '-quality',
      '90',
      join(output, id + '-design.webp'),
    ],
    { input: pixels },
  );
}

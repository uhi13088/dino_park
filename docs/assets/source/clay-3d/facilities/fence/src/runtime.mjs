// Run node docs/assets/source/clay-3d/facilities/fence/src/runtime.mjs after pnpm install.
// Bake install.py's six individual Wildwood stockade pieces for editable plots.
// The stock 20×20 fence still uses the original scene's merged Perimeter mesh.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { unzipSync } from '../../../../../../../apps/client/node_modules/three/examples/jsm/libs/fflate.module.js';

const client = new URL('../../../../../../../apps/client/', import.meta.url);
const require = createRequire(import.meta.url);
const { MeshoptSimplifier: simplify } = require(
  require.resolve('meshoptimizer', {
    paths: [realpathSync(new URL('node_modules/@types/three', client))],
  }),
);
await simplify.ready;
simplify.useExperimentalFeatures = true;

const read = (name) => new Uint8Array(readFileSync(new URL(name, import.meta.url)));
function npy(bytes, Type) {
  const start = 10 + new DataView(bytes.buffer, bytes.byteOffset).getUint16(8, true);
  const header = new TextDecoder().decode(bytes.subarray(10, start));
  const values = new Type(bytes.slice(start).buffer);
  // The exported XYZ/normals use column-major order. Colors and faces do not.
  if (!header.includes("'fortran_order': True")) return values;
  return values.map((_, i) => values[(i % 3) * (values.length / 3) + Math.floor(i / 3)]);
}
function smooth(t) {
  t = Math.max(0, Math.min(t, 1));
  return t * t * (3 - 2 * t);
}
function bake(part) {
  const archive = unzipSync(read(part + '.npz'));
  const v = npy(archive['v.npy'], Float32Array);
  const n = npy(archive['n.npy'], Float32Array);
  const f = npy(archive['f.npy'], Uint32Array);
  const c = npy(archive['c.npy'], Uint8Array);
  const ao = npy(read(part + '.npy'), Float32Array);
  const attributes = new Float32Array(v.length * 2);
  for (let i = 0; i < v.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    const glow = 0.04 + 0.14 * Math.max(0, (0.65 * n[i] + 0.7 * n[i + 2]) / l);
    const shadow = ao[i / 3];
    let factor = 1;
    if (part === 'span' || part === 'return') {
      const end = Math.min(v[i], (part === 'span' ? 2 : 0.89) - v[i]);
      factor *= 0.855 + 0.145 * smooth((end - 0.111) / 0.137);
    }
    if (part !== 'sprig' && part !== 'daisies') {
      factor *= 0.793 + 0.207 * smooth((v[i + 1] + 0.032) / 0.141);
    }
    for (let k = 0; k < 3; k++) {
      const tint = shadow + (1 - shadow) * [0.245, 0.184, 0.143][k];
      const bounce = 1 + glow * [0.59, 0.78, 0.93][k];
      attributes[2 * i + k] = n[i + k] / l;
      attributes[2 * i + 3 + k] = Math.min(1, (c[i + k] * tint * factor * bounce) / 255);
    }
  }
  const [indices] = simplify.simplifyWithAttributes(
    f, v, 3, attributes, 6, [0.011, 0.011, 0.011, 0.021, 0.021, 0.021],
    null, Math.floor(f.length / 10) * 3, 0.013, ['ErrorAbsolute'],
  );
  const [map, count] = simplify.compactMesh(indices);
  const out = Buffer.alloc(count * 12 + indices.length * 2);
  for (let i = 0; i < map.length * 3; i++) {
    const j = map[Math.floor(i / 3)] * 3 + (i % 3);
    if (j >= count * 3) continue;
    const a = Math.floor(i / 3) * 6 + (i % 3);
    out.writeInt16LE(Math.round(v[i] * 1000), j * 2);
    out.writeInt8(Math.round(attributes[a] * 127), count * 6 + j);
    out.writeUInt8(Math.round(attributes[a + 3] * 255), count * 9 + j);
  }
  indices.forEach((id, i) => out.writeUInt16LE(id, count * 12 + i * 2));
  console.log(part, f.length / 3, '→', indices.length / 3, 'triangles');
  return { count, data: gzipSync(out, { level: 9 }).toString('base64') };
}
const parts = ['span', 'pier', 'corner', 'return', 'sprig', 'daisies'];
writeFileSync(new URL('src/game/engine/clayFence.json', client),
  JSON.stringify(Object.fromEntries(parts.map((name) => [name, bake(name)])), null, 2) + '\n');

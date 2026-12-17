import { Group, MeshStandardMaterial, Texture, type Mesh, type Object3D } from 'three';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';
import { landscape } from '@wildwood/geometry.js';
import { finishes } from '@wildwood/brush.js';
import { ocean } from '@wildwood/water.js';
import relief from '@wildwood/relief.png';
import tooth from '@wildwood/tooth.png';
import rockedge from '@wildwood/rockedge.png';
import contact from '@wildwood/contact.bin?url';
import prism from '@wildwood/prism.bin?url';
import brine from '@wildwood/brine.bin?url';
import terrain from 'virtual:wildwood-mesh';
import type { ParkParcelBounds } from '@dino-park/shared';
import { toPlot } from './ClaySpace';
import { disposeModel } from './disposeModel';

export async function fetchBytes(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Cannot load park asset (' + response.status + ')');
  return response.arrayBuffer();
}

export type WildwoodLayout = {
  layout: { pier: [[number, number], [number, number]] };
  tracks: [number, number][];
  lookout: { center: [number, number, number]; azimuth: number; entrance: number; floor: number };
};

export async function loadBay(signal: AbortSignal) {
  const [pack, shade, lut, noise] = await Promise.all(
    [terrain, contact, prism, brine].map((url) => fetchBytes(url, signal)),
  );
  const bytes = gunzipSync(new Uint8Array(pack));
  const start = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true) + 4;
  const meta: WildwoodLayout = JSON.parse(new TextDecoder().decode(bytes.subarray(4, start)));
  const solid = new Group(),
    boat = new Group();
  const base = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const coatings = await finishes(base, shade, { relief, tooth });
  const scene = await landscape({
    meta,
    bytes: bytes.subarray(start),
    base,
    coatings,
    boat,
    scene: solid,
  });
  const sea = await ocean(meta, lut, noise, rockedge);
  const ground = scene.parts['Cove ground'];
  const pos = ground.geometry.getAttribute('position');
  const pigment = ground.geometry.getAttribute('color');
  const colors = pigment.array.slice();
  const levels = Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i));
  const textures = new Set<Texture>();
  for (const coating of Object.values(coatings)) {
    for (const value of Object.values(coating.userData))
      if (value instanceof Texture) textures.add(value);
  }
  function clearPlots(plots: ParkParcelBounds[]) {
    // Apply the same parcel rectangles used by the placement and ownership checks.
    // Retain the original data so switching parks cannot leave a clearing behind.
    const extended = plots.length > 1 || plots[0].width > 20 || plots[0].height > 20;
    const inside = (x: number, z: number, pad: number) => {
      const tile = toPlot(x, z);
      return plots.some(
        (p) =>
          tile.x >= p.x - 0.5 - pad &&
          tile.y >= p.y - 0.5 - pad &&
          tile.x < p.x + p.width - 0.5 + pad &&
          tile.y < p.y + p.height - 0.5 + pad,
      );
    };
    // The cove contains high hills outside the starter lot. Blend their slopes
    // down to a level apron around each outlying plot so fences stay visible.
    const cleared = plots.slice(1);
    function grade(x: number, z: number) {
      if (!cleared.length) return 1;
      const tile = toPlot(x, z);
      let distance = 7;
      for (const p of cleared) {
        const dx = Math.max(p.x - 0.5 - tile.x, tile.x - p.x + 0.5 - p.width, 0);
        if (dx >= distance) continue;
        const dy = Math.max(p.y - 0.5 - tile.y, tile.y - p.y + 0.5 - p.height, 0);
        if (dy >= distance) continue;
        distance = Math.min(distance, Math.hypot(dx, dy));
      }
      return Math.max(0, (distance - 1.5) / 5.5);
    }
    scene.exclude(
      (x, z, r) => inside(x, z, extended ? Math.min(1.4, r * 0.4) : -0.2) || grade(x, z) < 1,
    );
    // The source mesh has baked dark paint below the demo enclosure, path
    // and gate. Restore the surrounding lawn pigment on buildable land.
    // Shadows are then cast by the current save's geometry.
    pigment.array.set(colors);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i);
      const owned = inside(x, z, 0);
      pos.setY(i, owned || (extended && inside(x, z, 0.4)) ? 0 : levels[i] * grade(x, z));
      if (owned && pigment.getY(i) < 0.42) {
        const tone =
          1 +
          0.034 * Math.sin(0.9 * x + z) * Math.sin(1.42 * z - x) +
          0.018 * Math.cos(4 * x + 3 * z);
        pigment.setXYZ(i, 0.24 * tone, 0.483 * tone, 0.068 * tone);
      }
    }
    pigment.needsUpdate = true;
    pos.needsUpdate = true;
  }
  return {
    ...scene,
    meta,
    sea,
    boat,
    solid,
    coatings,
    clearPlots,
    useFinish(root: Object3D, key: string) {
      root.traverse((obj) => {
        const mesh = obj as Mesh;
        if (!mesh.isMesh) return;
        mesh.material = coatings[key];
      });
    },
    dispose() {
      for (const texture of textures) texture.dispose();
      for (const mat of Object.values(coatings)) mat.dispose();
      for (const data of Object.values(sea.material.uniforms))
        if (data.value instanceof Texture) data.value.dispose();
      disposeModel(sea);
      disposeModel(boat);
      disposeModel(solid);
      base.dispose();
    },
  };
}

export type ClayTerrain = Awaited<ReturnType<typeof loadBay>>;

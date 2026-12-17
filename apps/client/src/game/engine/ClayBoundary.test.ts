import { describe, expect, it } from 'vitest';
import { Group, InstancedMesh, Matrix4, Mesh, Raycaster, Vector3 } from 'three';
import {
  getParkOwnedPlots,
  getIslandParcelCatalog,
  getParkBranchRoads,
  type ParkOperationsResponse,
} from '@dino-park/shared';
import { createClayBoundary, clayBoundaryKey } from './ClayBoundary';
import { gridToScreen } from './IsometricGrid';
import { toClay } from './ClaySpace';

const starter = {
  entrance: { id: 'gate', side: 'bottom', x: 1, y: 16, width: 4, height: 4, onBoundary: true },
  pathTiles: [
    { x: 3, y: 15 },
    { x: 3, y: 14 },
  ],
} as ParkOperationsResponse;
function instances(group: Group, name: string) {
  const mesh = group.getObjectByName(name) as InstancedMesh;
  return Array.from({ length: mesh.count }, (_, i) => {
    const m = new Matrix4();
    mesh.getMatrixAt(i, m);
    return m;
  });
}
function pathAt(group: Group, x: number, y: number) {
  group.updateMatrixWorld();
  const p = gridToScreen(x, y),
    pos = toClay(p.x, p.y);
  const ray = new Raycaster(new Vector3(pos.x, 1, pos.z), new Vector3(0, -1, 0));
  return ray.intersectObject(group.getObjectByName('Visitor path')!).length > 0;
}

describe('Wildwood editable paths and perimeter', () => {
  it('reconstructs the six authored parts with the same rail and post counts as install.py', () => {
    const g = createClayBoundary(20, 20, starter);
    for (const [part, count] of Object.entries({ span: 37, pier: 34, corner: 4, return: 2 })) {
      expect(instances(g, 'Stockade ' + part)).toHaveLength(count);
    }
    for (const obj of g.children) {
      const geo = (obj as Mesh).geometry;
      expect(geo.getAttribute('position').array.every(Number.isFinite)).toBe(true);
      if (geo.index)
        expect(Math.max(...geo.index.array)).toBeLessThan(geo.getAttribute('position').count);
    }
    const throughArch = instances(g, 'Stockade span').some((m) => {
      const mid = new Vector3(1, 0, 0).applyMatrix4(m);
      return mid.z === 19.5 && Math.abs(mid.x - 2.5) < 2;
    });
    expect(throughArch).toBe(false);
    expect(pathAt(g, 3, 18)).toBe(true);
    expect(pathAt(g, 3, 14.5)).toBe(true);
  });
  it('opens the drop-off edge and fits a ticket booth to the actual branch gate tile', () => {
    const routes = getParkBranchRoads(getParkOwnedPlots(20, 20, null), getIslandParcelCatalog());
    const [parcelId, branchRoad] = [...routes][0];
    const gate = branchRoad.end;
    const approach = branchRoad.tiles[branchRoad.tiles.length - 1];
    const group = createClayBoundary(20, 20, {
      ...starter,
      islandParcelIds: [parcelId],
      branchRoad,
      pathTiles: [gate],
    });
    expect(group.getObjectByName('Branch ticket booth')?.position.toArray()).toEqual([
      gate.x,
      0,
      gate.y,
    ]);
    expect(pathAt(group, gate.x, gate.y)).toBe(true);
    const crossing = new Vector3((gate.x + approach.x) / 2, 0, (gate.y + approach.y) / 2);
    for (const matrix of instances(group, 'Stockade span')) {
      const local = crossing.clone().applyMatrix4(matrix.invert());
      expect(Math.abs(local.z) < 0.01 && local.x > 0 && local.x < 2).toBe(false);
    }
  });

  it('joins both sides of the off-centre, 1.7-wide boardwalk under Gate 001', () => {
    const g = createClayBoundary(
      20,
      20,
      {
        ...starter,
        harbor: {
          level: 1,
          shipSize: 'small',
          shipCount: 1,
          seatsPerShip: 108,
          roundTripSeconds: 180,
          visitorsPerMinute: 36,
          upgrade: null,
        },
      },
      false,
    );
    expect(pathAt(g, 2.15, 20.015)).toBe(true);
    expect(pathAt(g, 3.83, 20.015)).toBe(true);
    expect(pathAt(g, 3, 20.1)).toBe(false);
  });

  it('removes the shared fence at an expansion, clips the outside corner and follows a moved gate', () => {
    const g = createClayBoundary(20, 20, {
      ...starter,
      earlyParcel: { x: 20, y: 4, width: 8, height: 8 },
      fenceLayout: { perimeter: [{ tile: { x: 0, y: 0 }, corner: 'nw' }] },
      entrance: { ...starter.entrance!, x: 24, y: 6, side: 'right' },
      pathTiles: [{ x: 23, y: 8 }],
    });
    const spans = instances(g, 'Stockade span');
    const mids = spans.map((m) => new Vector3(1, 0, 0).applyMatrix4(m));
    expect(mids.some((p) => p.x === 19.5 && p.z > 3.5 && p.z < 11.5)).toBe(false);
    expect(mids.some((p) => p.z === 19.5 && p.x > 1 && p.x < 4)).toBe(true);
    expect(mids.some((p) => Math.abs(p.x) < 1e-6 && Math.abs(p.z) < 1e-6)).toBe(true);
    expect(mids.some((p) => p.x === 27.5 && p.z > 5.5 && p.z < 9.5)).toBe(false);
    expect(pathAt(g, 24.1, 7.8)).toBe(true);
  });

  it('paves explicit diagonals and T junctions, including when the baked fence is retained', () => {
    const a = { x: 1, y: 1 },
      b = { x: 2, y: 2 },
      c = { x: 3, y: 2 },
      d = { x: 2, y: 3 },
      e = { x: 2, y: 1 };
    const g = createClayBoundary(
      20,
      20,
      {
        ...starter,
        entrance: null,
        pathTiles: [a, b, c, d, e],
        pathEdges: [a, c, d, e].map((to) => ({ from: b, to })),
      },
      false,
    );
    expect(g.getObjectByName('Stockade span')).toBeUndefined();
    expect(pathAt(g, 1.5, 1.5)).toBe(true);
    expect(pathAt(g, 2.5, 2)).toBe(true);
    expect(pathAt(g, 2, 2.5)).toBe(true);
    expect(pathAt(g, 1.5, 0.8)).toBe(false);
    const legacy = createClayBoundary(
      20,
      20,
      { ...starter, entrance: null, pathTiles: [a, e] },
      false,
    );
    expect(pathAt(legacy, 1.5, 1)).toBe(true);
    const unlinked = createClayBoundary(
      20,
      20,
      { ...starter, entrance: null, pathTiles: [a, e], pathEdges: [] },
      false,
    );
    expect(pathAt(unlinked, 1.5, 1)).toBe(false);
  });

  it('invalidates the scene for structural changes but not income or guest updates', () => {
    const base = clayBoundaryKey(20, 20, starter);
    expect(clayBoundaryKey(20, 20, { ...starter, gold: 400, visitorsPerMinute: 12 })).toBe(base);
    expect(clayBoundaryKey(20, 20, { ...starter, pathEdges: [] })).not.toBe(base);
    expect(clayBoundaryKey(20, 20, { ...starter, entrance: null })).not.toBe(base);
    expect(clayBoundaryKey(20, 20, { ...starter, islandParcelIds: ['ridge'] })).not.toBe(base);
  });
});

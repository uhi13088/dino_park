import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  exportHybridSheet,
  installHybridModel,
  MAX_HYBRID_MODEL_BYTES,
  validateHybridModel,
} from './experimental-hybrid-model';

// Minimal articulated scene with three vertices and two keyed translations.
function fixture() {
  const bin = Buffer.alloc(68);
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0.2, 0].forEach((value, i) =>
    bin.writeFloatLE(value, i * 4),
  );
  const doc = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    animations: ['Idle', 'Walk'].map((name) => ({
      name,
      channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
      samplers: [{ input: 1, output: 2 }],
    })),
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteLength: bin.length }],
    accessors: [
      { bufferView: 0, type: 'VEC3', componentType: 5126, count: 3 },
      { bufferView: 0, type: 'SCALAR', componentType: 5126, count: 2, byteOffset: 36 },
      { bufferView: 0, type: 'VEC3', componentType: 5126, count: 2, byteOffset: 44 },
    ],
  };
  function bytes() {
    const json = Buffer.from(JSON.stringify(doc));
    const length = Math.ceil(json.length / 4) * 4;
    const result = Buffer.alloc(28 + length + bin.length, 0x20);
    result.write('glTF', 0);
    result.writeUInt32LE(2, 4);
    result.writeUInt32LE(result.length, 8);
    result.writeUInt32LE(length, 12);
    result.write('JSON', 16);
    json.copy(result, 20);
    result.writeUInt32LE(bin.length, 20 + length);
    result.writeUInt32LE(0x004e4942, 24 + length);
    bin.copy(result, 28 + length);
    return result;
  }
  return { doc, bin, bytes };
}

describe('reviewed hybrid model intake', () => {
  it('accepts an embedded animated GLB and rejects truncation and oversize', () => {
    const bytes = fixture().bytes();
    expect(validateHybridModel(bytes)).toEqual({ triangles: 1, bytes: bytes.length });
    expect(() => validateHybridModel(bytes.subarray(0, -1))).toThrow('헤더');
    expect(() => validateHybridModel(Buffer.alloc(MAX_HYBRID_MODEL_BYTES + 1))).toThrow('12 MiB');
  });

  it.each([
    ['buffer', { buffers: [{ byteLength: 68, uri: 'geometry.bin' }] }],
    ['image', { images: [{ uri: '../textures/skin.png' }] }],
    ['extension', { extensions: { custom: { link: 'https://example.invalid/model.glb' } } }],
  ] as const)('rejects a linked %s', (_, added) => {
    const { doc, bytes } = fixture();
    Object.assign(doc, added);
    expect(() => validateHybridModel(bytes())).toThrow('외부 링크');
  });

  it('rejects empty meshes, detached scenes and out-of-range data', () => {
    const { doc, bin, bytes } = fixture();
    doc.accessors[0].count = 900;
    expect(() => validateHybridModel(bytes())).toThrow('데이터 범위');
    doc.accessors[0].count = 3;
    bin.fill(0, 0, 36);
    expect(() => validateHybridModel(bytes())).toThrow('메시');
    doc.scenes[0].nodes = [];
    expect(() => validateHybridModel(bytes())).toThrow('메시');
  });

  it('requires distinct, non-static Idle and Walk tracks connected to the model', () => {
    const { doc, bin, bytes } = fixture();
    doc.animations[1].name = 'Run';
    expect(() => validateHybridModel(bytes())).toThrow('Walk');
    doc.animations[1].name = 'Walk';
    doc.animations[1].channels[0].target.node = 2;
    expect(() => validateHybridModel(bytes())).toThrow('Walk');
    doc.animations[1].channels[0].target.node = 0;
    bin.fill(0, 44);
    expect(() => validateHybridModel(bytes())).toThrow('움직이지');
  });

  it('exports only the completed sheet without overwriting an existing file', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'hybrid-sheet-'));
    const path = join(folder, 'sheet.png');
    const characterSheet = Buffer.from('original sheet');
    const findUnique = jest.fn().mockResolvedValue({ sheetReadyAt: new Date(), characterSheet });
    const db = { experimentalHybridLineage: { findUnique } } as never;
    try {
      findUnique.mockResolvedValueOnce({ characterSheet, sheetReadyAt: null });
      await expect(exportHybridSheet(db, 'lineage', path)).rejects.toThrow('시트');
      await exportHybridSheet(db, 'lineage', path);
      await expect(exportHybridSheet(db, 'lineage', path)).rejects.toMatchObject({
        code: 'EEXIST',
      });
      expect(await readFile(path)).toEqual(characterSheet);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('checks readiness and claims the single model slot before updating any dinosaur', async () => {
    const updateMany = jest
      .fn()
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValue({ count: 1 });
    const tx = {
      experimentalHybridLineage: { updateMany },
      $executeRaw: jest.fn().mockResolvedValue(2),
    };
    const db = { $transaction: jest.fn((run) => run(tx)) };
    await expect(installHybridModel(db as never, 'lineage', Buffer.from('no'))).rejects.toThrow();
    expect(db.$transaction).not.toHaveBeenCalled();
    const bytes = fixture().bytes();
    await expect(installHybridModel(db as never, 'lineage', bytes)).rejects.toThrow('기존 모델');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(updateMany.mock.calls[0][0].where).toEqual({
      id: 'lineage',
      artworkState: 'ready',
      discoveredBy: { not: null },
      generatedName: { not: null },
      sheetReadyAt: { not: null },
      characterSheet: { not: null },
      modelGlb: null,
      modelReadyAt: null,
    });
    await expect(installHybridModel(db as never, 'lineage', bytes)).resolves.toMatchObject({
      modelUrl: '/api/experimental-hybrids/art/lineage/model',
      updated: 2,
    });
  });
});

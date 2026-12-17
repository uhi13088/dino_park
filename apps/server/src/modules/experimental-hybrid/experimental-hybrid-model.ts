import { writeFile } from 'node:fs/promises';
import type { PrismaClient } from '@prisma/client';
import { artworkUrl } from './experimental-hybrid-records';

export const MAX_HYBRID_MODEL_BYTES = 12 * 1024 * 1024;

type Accessor = {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  sparse?: unknown;
};
type BlenderModel = {
  asset: { version: string };
  scene?: number;
  scenes: { nodes: number[] }[];
  nodes: { mesh?: number; skin?: number; children?: number[] }[];
  skins?: { joints: number[] }[];
  meshes: {
    primitives: { attributes: Record<string, number>; mode?: number; indices?: number }[];
  }[];
  animations: {
    name: string;
    channels: { sampler: number; target: { node: number; path: string } }[];
    samplers: { input: number; output: number; interpolation?: string }[];
  }[];
  buffers: { byteLength: number }[];
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  accessors: Accessor[];
  images?: { bufferView: number; mimeType: string }[];
};

function requireModel(valid: unknown, reason: string): asserts valid {
  if (!valid) throw new Error(reason);
}

function ref<T>(items: T[] | undefined, index: number) {
  requireModel(
    Array.isArray(items) && Number.isSafeInteger(index) && items[index] != null,
    'GLB 참조 범위를 확인하세요.',
  );
  return items[index];
}

// No URI, including an inline data URL, is necessary for a self-contained Blender GLB.
function embeddedOnly(key: string, value: unknown) {
  requireModel(
    !/(?:uri|url|href|src)$/i.test(key) &&
      !(
        typeof value === 'string' &&
        /(?:\b[a-z][\w+.-]*:\/\/|\b(?:data|file|blob|javascript):|^\/\/)/i.test(value)
      ),
    '외부 링크를 제거하고 텍스처와 버퍼를 GLB 안에 포함하세요.',
  );
  return value;
}

function readModel(bytes: Buffer) {
  requireModel(bytes.length <= MAX_HYBRID_MODEL_BYTES, 'GLB는 12 MiB 이하여야 합니다.');
  requireModel(
    bytes.length >= 32 &&
      bytes.toString('latin1', 0, 4) === 'glTF' &&
      bytes.readUInt32LE(4) === 2 &&
      bytes.readUInt32LE(8) === bytes.length,
    'GLB 2.0 헤더가 올바르지 않아요.',
  );
  const end = 20 + bytes.readUInt32LE(12);
  requireModel(
    end % 4 === 0 &&
      end + 8 < bytes.length &&
      bytes.toString('latin1', 16, 20) === 'JSON' &&
      bytes.readUInt32LE(end + 4) === 0x004e4942 &&
      bytes.length % 4 === 0 &&
      end + 8 + bytes.readUInt32LE(end) === bytes.length,
    'JSON과 BIN 두 청크가 있는 GLB를 내보내세요.',
  );
  const model: BlenderModel = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, end)),
    embeddedOnly,
  );
  const bin = bytes.subarray(end + 8);
  const length = model?.buffers?.[0]?.byteLength;
  requireModel(
    model?.asset?.version === '2.0' &&
      Array.isArray(model.buffers) &&
      model.buffers.length === 1 &&
      Number.isSafeInteger(length) &&
      length > 0 &&
      bin.length - length >= 0 &&
      bin.length - length <= 3,
    'GLB 내부 버퍼 크기를 확인하세요.',
  );
  for (const view of model.bufferViews) {
    const start = view.byteOffset ?? 0;
    requireModel(
      view.buffer === 0 &&
        Number.isSafeInteger(start) &&
        start >= 0 &&
        Number.isSafeInteger(view.byteLength) &&
        view.byteLength > 0 &&
        start + view.byteLength <= length,
      'GLB 내부 버퍼 범위가 올바르지 않아요.',
    );
  }
  for (const image of model.images ?? []) {
    ref(model.bufferViews, image.bufferView);
    requireModel(
      ['image/png', 'image/jpeg', 'image/webp'].includes(image.mimeType),
      '내장 이미지는 PNG, JPEG, WebP를 사용하세요.',
    );
  }

  const widths: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const sizes: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const accessors = model.accessors.map((a) => {
    const view = ref(model.bufferViews, a.bufferView);
    const size = sizes[a.componentType];
    const width = widths[a.type];
    const offset = a.byteOffset ?? 0;
    const stride = view.byteStride ?? width * size;
    requireModel(
      !a.sparse &&
        size &&
        width &&
        Number.isSafeInteger(a.count) &&
        a.count > 0 &&
        Number.isSafeInteger(offset) &&
        offset >= 0 &&
        Number.isSafeInteger(stride) &&
        stride >= width * size &&
        stride <= 252 &&
        offset + (a.count - 1) * stride + width * size <= view.byteLength,
      '압축하지 않은 GLB의 정점·동작 데이터 범위를 확인하세요.',
    );
    const start = (view.byteOffset ?? 0) + offset;
    return { ...a, width, stride, start, size };
  });
  return { model, bin, accessors };
}

/** Structural checks before installing a reviewed model. Facing and foot contact need visual review. */
export function validateHybridModel(bytes: Buffer) {
  const { model, bin, accessors } = readModel(bytes);
  const active = new Map<number, number | undefined>();
  const roots = ref(model.scenes, model.scene ?? 0).nodes;
  const pending: [number, number | undefined][] = roots.map((i) => [i, undefined]);
  const animatedParts = new Set<number>();
  let triangles = 0;
  let hasSurface = false;
  while (pending.length) {
    const [i, parent] = pending.pop()!;
    requireModel(!active.has(i), '장면에 순환하거나 중복된 노드가 있어요.');
    active.set(i, parent);
    const node = ref(model.nodes, i);
    for (const child of node.children ?? []) pending.push([child, i]);
    if (node.mesh === undefined) continue;
    animatedParts.add(i);
    if (node.skin !== undefined) {
      for (const joint of ref(model.skins, node.skin).joints) animatedParts.add(joint);
    }
    for (const p of ref(model.meshes, node.mesh).primitives) {
      const position = ref(accessors, p.attributes.POSITION);
      requireModel(
        (p.mode ?? 4) === 4 &&
          position.type === 'VEC3' &&
          position.componentType === 5126 &&
          position.count >= 3,
        '삼각형 메시의 POSITION 데이터가 필요해요.',
      );
      for (const a of Object.values(p.attributes))
        requireModel(ref(accessors, a).count === position.count, '메시 정점 수가 일치하지 않아요.');
      const indices = p.indices !== undefined ? ref(accessors, p.indices) : null;
      if (indices)
        requireModel(
          indices.type === 'SCALAR' && [5121, 5123, 5125].includes(indices.componentType),
          '메시 인덱스가 올바르지 않아요.',
        );
      const count = indices?.count ?? position.count;
      requireModel(count % 3 === 0, '메시 삼각형이 불완전해요.');
      const vertex = (n: number) => {
        const index = indices
          ? bin.readUIntLE(indices.start + n * indices.stride, indices.size)
          : n;
        requireModel(index < position.count, '메시 인덱스가 정점 범위를 벗어났어요.');
        const at = position.start + index * position.stride;
        const xyz = [bin.readFloatLE(at), bin.readFloatLE(at + 4), bin.readFloatLE(at + 8)];
        requireModel(xyz.every(Number.isFinite), '메시 정점 좌표를 확인하세요.');
        return xyz;
      };
      for (let n = 0; n < count; n += 3) {
        const a = vertex(n),
          b = vertex(n + 1),
          c = vertex(n + 2);
        if (!hasSurface) {
          const [x, y, z] = b.map((v, k) => v - a[k]);
          const [u, v, w] = c.map((v, k) => v - a[k]);
          hasSurface = y * w !== z * v || z * u !== x * w || x * v !== y * u;
        }
      }
      triangles += count / 3;
    }
  }
  requireModel(hasSurface, '기본 장면에 유효한 공룡 메시가 없어요.');
  for (const i of animatedParts) {
    requireModel(active.has(i), '관절이 기본 장면에 연결되어 있지 않아요.');
    const parent = active.get(i);
    if (parent !== undefined) animatedParts.add(parent);
  }
  for (const name of ['Idle', 'Walk']) {
    const clips = model.animations?.filter((a) => a.name === name);
    requireModel(clips?.length === 1, name + ' 동작을 하나만 포함하세요.');
    const clip = clips[0];
    let moves = false;
    for (const channel of clip.channels) {
      const sampler = ref(clip.samplers, channel.sampler);
      const time = ref(accessors, sampler.input);
      const values = ref(accessors, sampler.output);
      const { node, path } = channel.target;
      const interpolation = sampler.interpolation ?? 'LINEAR';
      const cubic = interpolation === 'CUBICSPLINE';
      requireModel(
        active.has(node) &&
          ['translation', 'rotation', 'scale'].includes(path) &&
          ['STEP', 'LINEAR', 'CUBICSPLINE'].includes(interpolation) &&
          time.type === 'SCALAR' &&
          time.componentType === 5126 &&
          values.componentType === 5126 &&
          values.type === (path === 'rotation' ? 'VEC4' : 'VEC3') &&
          values.count === time.count * (cubic ? 3 : 1),
        name + ' 동작의 키프레임을 확인하세요.',
      );
      let previous = -1;
      const first = values.start + (cubic ? values.stride : 0);
      for (let n = 0; n < time.count; n++) {
        const t = bin.readFloatLE(time.start + n * time.stride);
        requireModel(
          Number.isFinite(t) && t >= 0 && t > previous,
          name + ' 동작의 시간이 올바르지 않아요.',
        );
        previous = t;
        for (let k = 0; k < values.width; k++) {
          const value = bin.readFloatLE(first + n * values.stride * (cubic ? 3 : 1) + k * 4);
          requireModel(Number.isFinite(value), name + ' 동작에 잘못된 값이 있어요.');
          if (animatedParts.has(node) && value !== bin.readFloatLE(first + k * 4)) moves = true;
        }
      }
    }
    requireModel(moves, name + ' 동작이 공룡을 움직이지 않아요.');
  }
  return { triangles, bytes: bytes.length };
}

export async function exportHybridSheet(
  db: Pick<PrismaClient, 'experimentalHybridLineage'>,
  id: string,
  path: string,
) {
  const row = await db.experimentalHybridLineage.findUnique({
    where: { id },
    select: { characterSheet: true, sheetReadyAt: true },
  });
  requireModel(
    row?.sheetReadyAt && row.characterSheet?.length,
    '해당 계통에 완성된 4면 시트가 없어요.',
  );
  await writeFile(path, row.characterSheet, { flag: 'wx' });
}

export async function installHybridModel(
  db: Pick<PrismaClient, '$transaction'>,
  id: string,
  bytes: Buffer,
) {
  const report = validateHybridModel(bytes);
  const modelUrl = artworkUrl(id) + '/model';
  const updated = await db.$transaction(async (tx) => {
    // Claim takes this same row lock before reading the latest artwork for a newborn.
    const result = await tx.experimentalHybridLineage.updateMany({
      where: {
        id,
        artworkState: 'ready',
        discoveredBy: { not: null },
        generatedName: { not: null },
        sheetReadyAt: { not: null },
        characterSheet: { not: null },
        modelGlb: null,
        modelReadyAt: null,
      },
      data: { modelGlb: bytes, modelReadyAt: new Date() },
    });
    requireModel(
      result.count === 1,
      '계통의 발견·이름·4면 시트·외형 준비 상태와 기존 모델 등록 여부를 확인하세요.',
    );
    return tx.$executeRaw`
      UPDATE "dinosaurs"
      SET "hybridSpecies" = jsonb_set(
        "hybridSpecies", '{artwork}',
        COALESCE(NULLIF("hybridSpecies"->'artwork', 'null'::jsonb), '{}'::jsonb)
          || jsonb_build_object('modelUrl', ${modelUrl}::text)
      ), "updatedAt" = CURRENT_TIMESTAMP
      WHERE "speciesId" = ${id} AND "hybridSpecies"#>>'{species,id}' = ${id}
    `;
  });
  return { ...report, modelUrl, updated };
}

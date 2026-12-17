import { readFile, stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  exportHybridSheet,
  installHybridModel,
  MAX_HYBRID_MODEL_BYTES,
  validateHybridModel,
} from '../src/modules/experimental-hybrid/experimental-hybrid-model';

const review =
  '등록 전 Blender에서 +X 정면, +Y 위쪽, 원점의 발 접지, Idle과 Walk 동작을 확인하세요.';
const usage = [
  'ts-node scripts/hybrid-model.ts export-sheet <계통 ID> <새 파일.png>',
  'ts-node scripts/hybrid-model.ts validate <검수할 파일.glb>',
  'ts-node scripts/hybrid-model.ts install <계통 ID> <검수 완료 파일.glb>',
  review,
  '등록한 모델은 덮어쓸 수 없습니다.',
].join('\n');

async function run([command, ...args]: string[]) {
  if (command === '--help') return process.stdout.write(usage + '\n');
  const local = command === 'validate';
  const sheet = command === 'export-sheet';
  if (
    (!local && !sheet && command !== 'install') ||
    args.length !== (local ? 1 : 2) ||
    args.some((s) => !s.trim())
  )
    throw new Error(usage);
  const path = resolve(args[args.length - 1]);
  if (extname(path).toLowerCase() !== (sheet ? '.png' : '.glb')) throw new Error(usage);
  if (!sheet) {
    const file = await stat(path);
    if (!file.isFile() || file.size > MAX_HYBRID_MODEL_BYTES)
      throw new Error('12 MiB 이하의 GLB 파일을 지정하세요.');
    if (local) {
      const report = validateHybridModel(await readFile(path));
      return process.stdout.write(JSON.stringify(report) + '\n' + review + '\n');
    }
  }
  const db = new PrismaClient();
  try {
    if (sheet) {
      await exportHybridSheet(db, args[0], path);
      process.stdout.write(path + '\n');
    } else {
      const result = await installHybridModel(db, args[0], await readFile(path));
      process.stdout.write(JSON.stringify(result) + '\n');
    }
  } finally {
    await db.$disconnect();
  }
}

run(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(
    (error instanceof Error ? error.message : '모델 처리 중 오류가 발생했어요.') + '\n',
  );
  process.exitCode = 1;
});

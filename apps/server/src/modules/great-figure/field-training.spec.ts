import type { Prisma } from '@prisma/client';
import {
  admissionProgress,
  FieldTraining,
  readTraining,
  interruptPrevention,
  recoveryShift,
} from './field-training';
import { earnSupport } from './support-work';
import { support } from './figure-support';

const h = 3_600_000;
const exhibits = new Set(['A', 'B']);
const visits = (...times: number[]) =>
  new Map([
    ['A', [...times]],
    ['B', [...times]],
  ]);
const ana = 'gf-042';

describe('personal field experience', () => {
  it.each([1, 2, 5])(
    'keeps each of %i shifts intact over replacements and offline batches',
    (n) => {
      const members = Array.from({ length: n }, (_, i) => String(i));
      const worker = new FieldTraining();
      for (const id of members) worker.admit(id, 999);
      expect(worker.jobs.size).toBe(0);
      worker.admit('temp', 7000);
      for (const id of members) {
        worker.admit(id, 1);
        worker.admit(id, 5999);
        expect(worker.jobs.get(id)).toBe(1);
      }
      const next = new FieldTraining(JSON.parse(JSON.stringify(worker.data)));
      for (const id of members) {
        next.admit(id, 1);
        next.admit(id, 0);
        expect(next.jobs.get(id)).toBe(1);
        expect(admissionProgress(next.data, id)).toEqual({ target: 6000, count: 0 });
      }
      expect(next.jobs.has('temp')).toBe(false);
    },
  );
  it('grants the same bonus after batched admissions, including double attendance', async () => {
    for (const [tickets, expected] of [
      [106293, 460],
      [212586, 820],
    ]) {
      for (const intervals of [[tickets], [999, 1, 5999, 1, tickets - 7000]]) {
        const staff = { level: 1, exp: 0 };
        const goals = new Set<string>();
        const tx = {
          userGreatFigure: {
            findUnique: async () => staff,
            update: async ({ data }: { data: typeof staff }) => Object.assign(staff, data),
          },
          greatFigureActivity: {
            count: async ({ where }: { where: { key: string } }) => Number(goals.has(where.key)),
            createMany: async ({ data }: { data: { key: string }[] }) => goals.add(data[0].key),
          },
        } as unknown as Prisma.TransactionClient;
        let round = new FieldTraining();
        for (const interval of intervals) {
          round = new FieldTraining(round.data);
          round.admit(ana, interval);
          await earnSupport(tx, 'p', ana, (round.jobs.get(ana) ?? 0) * 20);
        }
        expect(staff.exp).toBe(expected);
        expect(goals.size).toBe(1);
      }
    }
  });
  it('migrates only the earned milestone, never lifetime attendance or gold training', async () => {
    const tx = {
      storyFlag: { findUnique: async () => null },
      greatFigureActivity: { findMany: async () => [{ key: 'support:goal:' + ana + ':1' }] },
    } as unknown as Prisma.TransactionClient;
    const data = await readTraining(
      tx,
      'p',
      [ana, 'gf-047'].map((figureId) => ({ figureId, level: 2, assignedBuildingId: null })),
    );
    expect(admissionProgress(data, ana)).toEqual({ target: 6000, count: 0 });
    expect(admissionProgress(data, 'gf-047')).toEqual({ target: 1000, count: 0 });
  });
});

describe('preventive veterinary shifts', () => {
  it('requires a working doctor and the same continuously healthy, visited exhibit', () => {
    const staff = { figureId: 'gf-038', level: 1, assignedBuildingId: 'hospital' };
    expect(support([staff], 'medical').figureId).toBe(staff.figureId);
    expect(support([{ ...staff, assignedBuildingId: null }], 'medical').figureId).toBeUndefined();
    const f = new FieldTraining();
    f.observe('doc', 0, h / 2, new Set(['A']), visits(1));
    f.observe('doc', h / 2, h, new Set(['B']), visits(h));
    f.observe('doc', h, h * 1.5, new Set(), visits(h + 1));
    f.observe('doc', h * 1.5, 2 * h, exhibits, visits(h * 1.6));
    f.observe('other', 2 * h, 3 * h, exhibits, visits());
    expect(f.preventiveAwards).toEqual([]);
    f.observe('other', 3 * h, 3.5 * h, exhibits, visits(3 * h + 1));
    const next = new FieldTraining(f.data);
    next.observe('other', 3.5 * h, 4 * h, exhibits, visits());
    expect(next.preventiveAwards).toEqual(['other']);
  });
  it('does not pay twice for overlapping exhibitions, interrupted rounds, or a staff change', async () => {
    const f = new FieldTraining();
    f.observe('one', 0, h / 2, exhibits, visits(2));
    const tx = {
      storyFlag: { findUnique: async () => ({ value: f.data }), update: jest.fn() },
    } as unknown as Prisma.TransactionClient;
    await interruptPrevention(tx, 'p');
    expect(f.data.shift).toBeUndefined();
    f.observe('one', h / 2, h, exhibits, visits(h));
    expect(f.preventiveAwards).toEqual([]);
    f.observe('one', 2 * h, 6 * h, exhibits, visits(3 * h, 4 * h, 5 * h, 6 * h));
    f.observe('two', 6 * h, 26 * h, exhibits, visits(26 * h));
    expect(f.preventiveAwards).toEqual(['one', 'one']);
    f.observe('two', 26 * h, 27 * h, exhibits, visits(27 * h));
    expect(f.preventiveAwards).toEqual(['one', 'one', 'two']);
  });
});

it('shares the hospital quota across prevention, treatments and doctor changes', async () => {
  const work = new FieldTraining();
  work.observe('doctor', 0, h, exhibits, visits(1));
  let saved = work.data;
  const tx = {
    storyFlag: {
      findUnique: async () => ({ value: structuredClone(saved) }),
      upsert: async ({ update }: { update: { value: typeof saved } }) => {
        saved = update.value;
      },
    },
  } as unknown as Prisma.TransactionClient;
  expect(await recoveryShift(tx, 'p', h + 100)).toBe(false);
  expect(await recoveryShift(tx, 'p', 2 * h)).toBe(true);
  const next = new FieldTraining(saved);
  next.observe('replacement', 2 * h, 3 * h, exhibits, visits(3 * h));
  expect(next.preventiveAwards).toEqual([]);
  next.observe('replacement', 24 * h, 25 * h, exhibits, visits(25 * h));
  expect(next.preventiveAwards).toEqual(['replacement']);
});

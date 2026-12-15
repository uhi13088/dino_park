import type { Prisma } from '@prisma/client';
import { profileAt, type Team } from './figure-support';
import { earnSupport } from './support-work';

type Tx = Prisma.TransactionClient;
const flagId = 'great-figure:field-training:v1';
const hour = 3600000;
type Shift = { until: number; exhibitions: Record<string, { start: number; visited: boolean }> };
type Training = {
  arrivals: Record<string, { count: number; introduced: boolean }>;
  prevention: number[]; // Award times shared by both hospital activities.
  walk?: { id: string; ticket: number; at: number }[];
  shift?: Shift & { doctor: string };
};

const operational = new Set(['upkeep', 'safety', 'demand', 'stress']);
const firstGuests = 1000;
const repeatGuests = 6000;

// Existing parks may already have a first-work bonus. Paid training alone does
// not count as a shift. Never copy the park-wide lifetime guest counter.
export async function readTraining(tx: Tx, userId: string, team: Team) {
  const where = { userId_flagId: { userId, flagId } };
  const row = await tx.storyFlag.findUnique({ where });
  const data = (row?.value as Training | undefined) ?? { arrivals: {}, prevention: [] };
  const missing = team.filter(
    (m) => m.level < 10 && operational.has(profileAt(m).key) && !data.arrivals[m.figureId],
  );
  if (missing.length) {
    const keys = missing.map((m) => 'support:goal:' + m.figureId + ':1');
    const achievements = await tx.greatFigureActivity.findMany({
      where: { userId, key: { in: keys } },
      select: { key: true },
    });
    for (const m of missing)
      data.arrivals[m.figureId] = {
        count: 0,
        introduced: achievements.some((a) => a.key === 'support:goal:' + m.figureId + ':1'),
      };
  }
  return data;
}

export function admissionProgress(data: Training, figureId: string) {
  const record = data.arrivals[figureId];
  if (record)
    return { count: record.count, target: record.introduced ? repeatGuests : firstGuests };
}

// One hospital serves the whole park. Preventive care and recovery share
// the same rolling limit so neglecting multiple animals never pays more.
function countMedicalShift(data: Training, at: number) {
  data.prevention = data.prevention.filter((t) => t > at - 24 * hour);
  if (data.prevention.length >= 2 || data.prevention.some((t) => at - t < hour)) return false;
  data.prevention.push(at);
  return true;
}

export async function recoveryShift(tx: Tx, userId: string, at: number) {
  const where = { userId_flagId: { userId, flagId } };
  const data = await readTraining(tx, userId, []);
  const interrupted = !!data.shift;
  delete data.shift;
  const earned = countMedicalShift(data, at);
  if (earned || interrupted) {
    const value = data as Prisma.InputJsonValue;
    await tx.storyFlag.upsert({ where, update: { value }, create: { userId, flagId, value } });
  }
  return earned;
}

// Stored with the park's other activity flags under its transaction lock.
// Keep only remainders, the current shift and at most two medical awards.
export async function fieldTraining(tx: Tx, userId: string, team: Team) {
  const eligible = team.filter(
    (m) => m.level < 10 && (m.assignedBuildingId || m.figureId === 'gf-047'),
  );
  if (!eligible.some((m) => operational.has(profileAt(m).key) || profileAt(m).key === 'medical'))
    return;
  const where = { userId_flagId: { userId, flagId } };
  const data = await readTraining(tx, userId, eligible);
  const before = JSON.stringify(data);
  const worker = new FieldTraining(data);
  return {
    worker,
    async save() {
      if (JSON.stringify(data) !== before) {
        const value = data as Prisma.InputJsonValue;
        await tx.storyFlag.upsert({ where, update: { value }, create: { userId, flagId, value } });
      }
      for (const [id, count] of worker.jobs) {
        if (count) await earnSupport(tx, userId, id, 20 * count);
      }
      for (const id of worker.preventiveAwards) await earnSupport(tx, userId, id, 10);
    },
  };
}

export class FieldTraining {
  readonly jobs = new Map<string, number>();
  readonly preventiveAwards: string[] = [];
  constructor(readonly data: Training = { arrivals: {}, prevention: [] }) {}

  admit(id: string, paid: number) {
    if (paid <= 0) return;
    const state = (this.data.arrivals[id] ??= { count: 0, introduced: false });
    state.count += paid;
    let jobs = 0;
    if (!state.introduced && state.count >= firstGuests) {
      state.introduced = true;
      state.count -= firstGuests;
      jobs++;
    }
    if (state.introduced) {
      jobs += Math.floor(state.count / repeatGuests);
      state.count %= repeatGuests;
    }
    if (jobs) this.jobs.set(id, (this.jobs.get(id) ?? 0) + jobs);
  }

  // The same exhibit must remain healthy for an hour and receive an actual visitor.
  // A single hospital covers all exhibits. Its rolling limit survives staff changes.
  observe(
    doctor: string,
    start: number,
    until: number,
    healthy: Set<string>,
    visits: Map<string, number[]>,
  ) {
    const prev = this.data.shift;
    const shift = (this.data.shift = {
      doctor,
      until,
      exhibitions:
        prev?.until === start && prev.doctor === doctor
          ? prev.exhibitions
          : ({} as Shift['exhibitions']),
    });
    const completed = new Set<number>();
    for (const id of Object.keys(shift.exhibitions))
      if (!healthy.has(id)) delete shift.exhibitions[id];
    for (const id of healthy) {
      const area = (shift.exhibitions[id] ??= { start, visited: false });
      const visitors = visits.get(id)?.sort((a, b) => a - b) ?? [];
      let i = 0;
      while (area.start + hour <= until) {
        const end = area.start + hour;
        while (i < visitors.length && visitors[i] <= end) {
          area.visited = true;
          i++;
        }
        if (area.visited) completed.add(end);
        area.start = end;
        area.visited = false;
        if (i === visitors.length) {
          area.start += Math.floor((until - area.start) / hour) * hour;
          break;
        }
      }
      if (i < visitors.length) area.visited = true;
    }
    for (const at of [...completed].sort((a, b) => a - b)) {
      if (countMedicalShift(this.data, at)) this.preventiveAwards.push(doctor);
    }
  }
}

// Reassignment ends the preventive round without resetting the hospital limit.
export async function interruptPrevention(tx: Tx, userId: string) {
  const where = { userId_flagId: { userId, flagId } };
  const row = await tx.storyFlag.findUnique({ where });
  const data = row?.value as Training | undefined;
  if (!data?.shift) return;
  delete data.shift;
  await tx.storyFlag.update({ where, data: { value: data as Prisma.InputJsonValue } });
}

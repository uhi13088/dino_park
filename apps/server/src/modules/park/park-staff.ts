import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  HABITAT_ENRICHMENT_UNLOCK_LEVEL,
  type ParkStaffTeam,
  type StaffJob,
} from '@dino-park/shared';
import { observeProblem, readyToAdvise, STAFF_QUIET } from './staff-advice';
import {
  activeAt,
  contains,
  currentDinosaurState,
  admissionSnapshot,
  type AdmissionWorld,
} from './park-admission.logic';
import { globalKeeperPlan, resizeKeepers } from './park-keeper-roster';
import { staffHourlyGold } from './park-leader-effects';
import { keeperCoverage } from './park-keeper-staff';
import { keeperFactories } from './keeper-feed';
import { cancelLegacyBooking } from './park-duty';
import { ParkIceCreamSettlement } from './park-ice-cream.logic';
import { asJournalJson, journal } from './park-outcomes';
import { employees, specialistJobs, specialistTeam, type Workforce } from './staff-benefits';

type Park = AdmissionWorld & { userId: string; id: string };
type Tx = Prisma.TransactionClient;

export function parkStaffTeams(
  park: AdmissionWorld,
  at: number,
  snapshot: ReturnType<typeof admissionSnapshot>,
): ParkStaffTeam[] {
  if ((park.level ?? 1) < HABITAT_ENRICHMENT_UNLOCK_LEVEL || snapshot.isRecovery) return [];
  const cleaner = snapshot.iceCream?.cleaner;
  const saved = journal(park.growthJournal).staff;
  const counts = employees(park.growthJournal);
  const keeper = globalKeeperPlan(park, at);
  return [
    { job: 'keeper', label: '사육사', hourlyGold: staffHourlyGold(park, 'keeper'), ...keeper },
    {
      job: 'cleaner',
      label: '미화원',
      hourlyGold: staffHourlyGold(park, 'cleaner'),
      revision: cleaner?.revision ?? 0,
      addDeferred: !!cleaner?.activeUntil && !cleaner.employed,
      prepaidCount: cleaner?.employed && cleaner.activeUntil ? 1 : 0,
      staffing: cleaner?.staffing ?? {
        count: 0,
        recommended: 0,
        priority: 0,
        reason: '아이스크림 가게를 관람길에 연결하면 청소를 맡길 수 있어요.',
        currentEffect: '청소할 매점이 없어요.',
        addEffect: null,
        removeEffect: null,
      },
    },
    ...specialistJobs.map((job) =>
      specialistTeam(job, counts[job], saved?.revisions?.[job] ?? 0, snapshot.staffWork),
    ),
  ];
}

async function save(tx: Tx, park: Park, staff: Workforce) {
  const j = journal(park.growthJournal);
  const growthJournal = asJournalJson({ ...j, staff });
  await tx.park.update({ where: { id: park.id }, data: { growthJournal } });
  park.growthJournal = growthJournal;
}

export async function changeStaff(
  tx: Tx,
  park: Park,
  at: number,
  job: StaffJob,
  targetCount: number,
  revision: number,
) {
  const snapshot = admissionSnapshot(park, at);
  const team = parkStaffTeams(park, at, snapshot).find((item) => item.job === job);
  if (!team)
    throw new BadRequestException('파크 Lv.10부터 일반 운영 중에 직원을 관리할 수 있어요.');
  if (revision !== team.revision)
    throw new ConflictException('직원 수가 바뀌었어요. 다시 확인해주세요.');
  const delta = targetCount - team.staffing.count;
  if (!Number.isSafeInteger(targetCount) || targetCount < 0 || Math.abs(delta) !== 1)
    throw new BadRequestException('직원은 한 명씩 조절할 수 있어요.');
  if (!(delta > 0 ? team.staffing.addEffect : team.staffing.removeEffect))
    throw new BadRequestException('필요한 인원이 달라졌어요. 직원 관리를 다시 확인해주세요.');
  const staff: Workforce = { ...journal(park.growthJournal).staff, quietUntil: at + STAFF_QUIET };
  delete staff.pending;
  if (job === 'keeper') await resizeKeepers(tx, park, at, targetCount);
  else if (job === 'cleaner') {
    const id = snapshot.iceCream!.buildingId;
    await cancelLegacyBooking(tx, park.userId, id);
    const service = new ParkIceCreamSettlement(park.iceCreamService);
    service.setCount(id, at, targetCount);
    const iceCreamService = service.update() as unknown as Prisma.InputJsonValue;
    await tx.park.update({ where: { id: park.id }, data: { iceCreamService } });
    park.iceCreamService = iceCreamService;
  } else {
    staff.counts = { ...staff.counts, [job]: targetCount };
    staff.revisions = { ...staff.revisions, [job]: revision + 1 };
  }
  await save(tx, park, staff);
}

export async function readStaffAdvice(tx: Tx, park: Park, at: number, teams: ParkStaffTeam[]) {
  const prior = journal(park.growthJournal).staff;
  const quiet = at < (prior?.quietUntil ?? 0);
  const dismissed: string[] = [];
  let key: string | undefined;
  let best: ParkStaffTeam | undefined;
  for (const team of teams) {
    const { count, recommended, priority } = team.staffing;
    if (!priority || count === recommended) continue;
    if (count < recommended && team.job === 'keeper') {
      // Manual care is a perfectly good way to run a park. Only suggest a
      // hire after a real care need has been observed, not on every new exhibit.
      const hungry = park.dinosaurs.flatMap((d) => {
        if (
          !d.isInPark ||
          d.isRelief ||
          d.createdAt.getTime() > at ||
          !park.buildings.some(
            (b) =>
              b.typeId === 'habitat-grassland' &&
              activeAt(b, at) &&
              contains(b, { x: d.positionX, y: d.positionY }),
          )
        )
          return [];
        const { hunger } = currentDinosaurState(d, at, park);
        return hunger > 0 ? [{ ...d, hunger }] : [];
      });
      if (!hungry.some((d) => d.hunger >= 60)) continue;
      const covered = keeperCoverage(hungry, count).length;
      if (covered >= keeperCoverage(hungry, count + 1).length) continue;
      // A new keeper cannot serve an extra meal with an empty store. Check
      // actual inventory and completed factory lots, without harvesting them.
      const stock = await tx.resourceInventory.findMany({
        where: { parkId: park.id, material: 'feed', quality: 0 },
        select: { material: true, amount: true },
      });
      const food = stock.find((s) => s.material === 'feed')?.amount ?? 0;
      if (food <= covered) {
        const factories = await keeperFactories(tx, {
          ...park,
          level: park.level ?? 1,
          technologyResearch:
            park.technologyResearch?.map((t) => ({ ...t, level: t.level ?? 1 })) ?? [],
        });
        if (food + factories.ready(at) <= covered) {
          team.staffing.reason += ' 지금은 사료가 모자라요. 사료 공장의 생산량부터 확인해 주세요.';
          continue;
        }
      }
    }
    if (
      count < recommended &&
      team.job === 'cleaner' &&
      recommended === 1 &&
      ((park.iceCreamService as { litter?: number } | null)?.litter ?? 0) < 10
    )
      continue;
    const issue = [team.job, count, recommended > count ? 'short' : 'extra'].join('/');
    if (prior?.dismissed?.includes(issue)) {
      dismissed.push(issue);
      continue;
    }
    if (!quiet && priority > (best?.staffing.priority ?? 0)) {
      best = team;
      key = issue;
    }
  }
  const pending = observeProblem(prior?.pending, key, at);
  if (pending !== prior?.pending || dismissed.length !== (prior?.dismissed?.length ?? 0)) {
    const staff = { ...prior };
    if (dismissed.length) staff.dismissed = dismissed;
    else delete staff.dismissed;
    if (pending) staff.pending = pending;
    else delete staff.pending;
    await save(tx, park, staff);
  }
  return readyToAdvise(pending) ? best!.job : null;
}

export async function dismissStaffAdvice(tx: Tx, park: Park, at: number, job: StaffJob) {
  const staff = journal(park.growthJournal).staff;
  const pending = staff?.pending;
  if (!pending || !pending.key.startsWith(job + '/') || !readyToAdvise(pending)) return;
  const next = {
    ...staff,
    dismissed: [...(staff?.dismissed ?? []), pending.key],
    quietUntil: at + STAFF_QUIET,
  };
  delete next.pending;
  await save(tx, park, next);
}

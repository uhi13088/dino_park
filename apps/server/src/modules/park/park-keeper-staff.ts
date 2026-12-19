import {
  dinosaurWelfareProfile,
  readExperimentalHybridIdentity,
  resolveDinosaurSpecies,
} from '@dino-park/game-data';
import { DinosaurSize, type StaffPlan } from '@dino-park/shared';
import { keeperEndsAt, type HabitatEnrichmentState } from './park-habitat-enrichment.logic';

type Resident = Parameters<typeof resolveDinosaurSpecies>[0] & {
  isRelief?: boolean;
  createdAt?: Date;
};
type Keeper = HabitatEnrichmentState['keeper'];
type HungryResident = Resident & { id: string; hunger: number; lastFedAt: Date };

// One point of work is one meal for a medium (or smaller) resident.
export const KEEPER_CAPACITY = 5;

export function keeperCount(keeper: Keeper) {
  if (!keeper?.employed) return 0;
  const count = keeper.count ?? 1;
  return Number.isSafeInteger(count) && count > 0 ? count : 1;
}

export function keeperWorkload(resident: Resident) {
  const species = resolveDinosaurSpecies(resident);
  if (!species) return 1;
  const hybrid = resident.hybrid ?? readExperimentalHybridIdentity(resident.hybridSpecies);
  const { size } = dinosaurWelfareProfile(species, hybrid);
  return size === DinosaurSize.GIANT ? 3 : size === DinosaurSize.LARGE ? 2 : 1;
}

// Forecast and settlement must choose the same animals even if SQL returns a different order.
// A smaller animal can use the remaining time if a larger meal no longer fits.
export function keeperCoverage<T extends HungryResident>(
  hungry: readonly T[],
  count: number,
  tieBreak?: (a: T, b: T) => number,
): T[] {
  let remaining = count * KEEPER_CAPACITY;
  const candidates = hungry
    .filter((d) => !d.isRelief && d.hunger > 0)
    .sort(
      (a, b) =>
        b.hunger - a.hunger ||
        a.lastFedAt.getTime() - b.lastFedAt.getTime() ||
        tieBreak?.(a, b) ||
        a.id.localeCompare(b.id),
    );
  return candidates.filter((dino) => {
    if (remaining <= 0) return false;
    const work = keeperWorkload(dino);
    if (work > remaining) return false;
    remaining -= work;
    return true;
  });
}

export function keeperPlan(residents: readonly Resident[], keeper: Keeper, at: number): StaffPlan {
  const count = keeperCount(keeper);
  const active = residents.filter(
    (d) => !d.isRelief && (!d.createdAt || d.createdAt.getTime() <= at),
  );
  const work = active.reduce((sum, dino) => sum + keeperWorkload(dino), 0);
  const until = keeper?.employed ? keeper.prepaidUntil : keeperEndsAt({ keeper });
  const prepaid = (until ?? 0) > at;
  const needed = Math.ceil(work / KEEPER_CAPACITY);
  const recommended = prepaid ? Math.min(1, needed) : needed;
  const capacity = count * KEEPER_CAPACITY;
  const short = recommended > count;
  const extra = count > recommended;
  const currentEffect = prepaid
    ? '선결제한 근무가 끝날 때까지 기존 급식을 유지해요.'
    : count
      ? `순회당 중형 공룡 ${capacity}마리 분량을 돌봐요.`
      : `사육사 한 명이 순회할 때마다 중형 공룡 ${KEEPER_CAPACITY}마리 분량을 돌봐요.`;
  const demand =
    work > active.length
      ? `큰 공룡을 포함한 ${active.length}마리의 돌봄에 중형 ${work}마리만큼 시간이 걸려요.`
      : `이 초원에 공룡 ${active.length}마리가 살아요.`;
  let reason = demand;
  if (!work) {
    reason = count
      ? '이 초원에는 지금 돌볼 공룡이 없어요.'
      : '이 초원에 공룡을 배치하면 사육사를 고용할 수 있어요.';
  } else if (prepaid) {
    reason = '선결제 근무 중에는 사육사 한 명만 미리 고용할 수 있어요.';
  } else if (extra) {
    reason += ` 사육사 ${needed}명이면 충분해요.`;
  } else if (short) {
    reason += count ? ' 지금은 한 번에 모두 먹이기 어려워요.' : ' 지금은 직접 먹이를 줘야 해요.';
  }
  const preview = (next: number) => {
    if (!work) return '공룡 돌봄에 영향이 없어요.';
    if (!next) return '직접 먹이를 줘야 해요.';
    const remaining = work - next * KEEPER_CAPACITY;
    if (remaining <= 0) return `사료가 충분하면 한 번에 ${active.length}마리 모두 먹일 수 있어요.`;
    return `중형 ${next * KEEPER_CAPACITY}마리 분량을 돌볼 수 있고 ${remaining}마리 분량이 모자라요.`;
  };
  const when = prepaid ? '선결제 근무가 끝나면 ' : '';
  return {
    count,
    recommended,
    reason,
    currentEffect,
    addEffect: short ? when + preview(count + 1) : null,
    removeEffect: count > 0 ? when + preview(count - 1) : null,
    priority: short ? (prepaid ? 20 : 55 + Math.min(40, 5 * (work - capacity))) : extra ? 35 : 0,
  };
}

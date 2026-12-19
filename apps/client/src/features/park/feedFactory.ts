import { formatTime } from '../exploration/scoutTime';
import type { ParkLeaderId, ResourceProductionJob, ResourcesResponse } from '@dino-park/shared';
import {
  applyConstructionResearch,
  calculateMiraBuildingGold,
  EARLY_RESOURCES,
  FEED_FACTORY_TYPE_ID,
  getFeedFactoryUpgrade,
} from '@dino-park/game-data';

type Facility = ResourcesResponse['facilities'][number];

export function facilityName(facility: Facility, facilities: Facility[]) {
  if (facility.recipe.material !== 'feed') return facility.name;
  const mills = facilities.filter((other) => other.recipe.material === 'feed' && other.building);
  if (!facility.building && mills.length) return facility.name + ' 추가';
  const index = mills.findIndex(({ building }) => building?.id === facility.building?.id);
  return mills.length > 1 && index >= 0 ? facility.name + ' ' + (index + 1) + '호' : facility.name;
}

/** A full warehouse keeps the whole batch on site, even when the job is ready. */
export function feedHarvestAmount(job: ResourceProductionJob, feed: ResourcesResponse['feed']) {
  return feed && !job.claimBlocked
    ? Math.min(job.quantity, Math.max(0, feed.capacity - feed.amount))
    : job.quantity;
}

export function productionInterval(seconds: number) {
  return seconds >= 86400 && seconds % 86400 === 0 ? seconds / 86400 + '일' : formatTime(seconds);
}

export function previewFeedUpgrade(
  targetLevel: number,
  leaderId: ParkLeaderId | null | undefined,
  research: ReadonlyMap<string, number>,
  resources?: ResourcesResponse,
) {
  const plan = getFeedFactoryUpgrade(targetLevel);
  if (!plan) return;
  const quote = applyConstructionResearch(
    research,
    calculateMiraBuildingGold(FEED_FACTORY_TYPE_ID, leaderId, plan.gold),
    plan.seconds,
    plan.materials,
    plan.minimumDurationSeconds,
  );
  const materials = EARLY_RESOURCES.flatMap(({ id, name }) => {
    const required = quote.materials?.[id] ?? 0;
    const amount = resources?.inventory.find((item) => item.material === id)?.amount;
    return required ? [{ id, name, required, amount }] : [];
  });
  const missing = materials
    .filter(({ required, amount }) => required > (amount ?? 0))
    .map(({ name, required, amount }) => name + ' ' + (required - (amount ?? 0)) + '개');

  let issue: string | undefined;
  if (!resources) issue = '보유 자재를 확인하고 있어요.';
  // The server omits metal from the inventory until the first Stegoceratops is claimed.
  else if (materials.some(({ id, amount }) => id === 'metal' && amount === undefined))
    issue = '첫 스테고케라톱스를 수령하면 금속을 사용할 수 있어요.';
  else if (missing.length) issue = missing.join(' · ') + ' 부족';

  return { ...plan, gold: quote.gold, seconds: quote.seconds, materials, issue };
}

import {
  PARK_HARBOR,
  type ParkHarborLevel,
  type ParkHarborResponse,
  type ParkHarborUpgradeLevel,
} from '@dino-park/shared';
import type { Prisma } from '@prisma/client';

type HarborUpgrade = { targetLevel: ParkHarborUpgradeLevel; completesAt: number };

// The opening voyage and the upgrade can be in progress at the same time.
export function harborRecord(state: Prisma.JsonValue): Prisma.JsonObject {
  return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
}

export function setFirstSailing(state: Prisma.JsonValue, at: number | null) {
  const next = { ...harborRecord(state) };
  delete next.gate;
  if (at === null) delete next.firstSailingAt;
  else next.firstSailingAt = at;
  return next;
}

export function readFirstSailing(state: Prisma.JsonValue, at: number): number | null {
  const { firstSailingAt } = harborRecord(state);
  return typeof firstSailingAt === 'number' &&
    Number.isSafeInteger(firstSailingAt) &&
    firstSailingAt > 0 &&
    firstSailingAt <= at
    ? firstSailingAt
    : null;
}

function transportCapacity({
  shipCount,
  seatsPerShip,
}: (typeof PARK_HARBOR.levels)[ParkHarborLevel]) {
  return (shipCount * seatsPerShip * 60) / PARK_HARBOR.roundTripSeconds;
}

export function readHarborUpgrade(state: unknown): HarborUpgrade | null {
  if (!state || typeof state !== 'object') return null;
  const { targetLevel, completesAt } = state as Partial<HarborUpgrade>;
  if (
    (targetLevel !== 2 && targetLevel !== 3) ||
    typeof completesAt !== 'number' ||
    !Number.isSafeInteger(completesAt) ||
    completesAt <= 0 ||
    completesAt > 8.64e15
  )
    return null;
  return { targetLevel, completesAt };
}

export function pendingHarborCompletion(state: unknown, at: number): number | null {
  const upgrade = readHarborUpgrade(state);
  return upgrade && upgrade.completesAt > at ? upgrade.completesAt : null;
}

export function harborSnapshot(state: unknown, parkLevel: number, at: number): ParkHarborResponse {
  const saved = readHarborUpgrade(state);
  const pending = !!saved && saved.completesAt > at;
  let level: ParkHarborLevel = 1;
  if (saved) level = pending ? (saved.targetLevel === 2 ? 1 : 2) : saved.targetLevel;
  const fleet = PARK_HARBOR.levels[level];
  const { roundTripSeconds } = PARK_HARBOR;
  const targetLevel = level === 1 ? 2 : 3;
  const definition = PARK_HARBOR.upgrades[targetLevel];
  return {
    level,
    ...fleet,
    roundTripSeconds,
    visitorsPerMinute: transportCapacity(fleet),
    upgrade:
      level === 3
        ? null
        : {
            targetLevel,
            nextVisitorsPerMinute: transportCapacity(PARK_HARBOR.levels[targetLevel]),
            ...definition,
            completesAt: pending ? new Date(saved.completesAt).toISOString() : null,
            unavailableReason:
              !pending && parkLevel < definition.requiredParkLevel
                ? `파크 Lv.${definition.requiredParkLevel}부터 강화할 수 있어요.`
                : null,
          },
  };
}

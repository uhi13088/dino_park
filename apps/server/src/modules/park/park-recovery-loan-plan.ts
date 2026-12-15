import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  calculateMiraBuildingGold,
  FIRST_EXPEDITION,
  getBuildingById,
  getScoutFuelCost,
  getScoutMission,
  SCOUT_REGIONS,
  STARTER_PARK,
} from '@dino-park/game-data';
import {
  FEEDING_GOLD_COST,
  FEEDING_HAPPINESS_GAIN,
  FEEDING_HUNGER_REDUCE,
  MAX_HAPPINESS,
  PARK_ADMISSION,
  type ParkRecoveryLoanPurchase,
  type ScoutReward,
} from '@dino-park/shared';
import { getExpeditionEnergy } from '../exploration/expedition-state';
import { scoutAbilities, scoutMissionBlock } from '../exploration/scout-mission.rules';
import { loadScoutWorld } from '../exploration/scout-world';
import { activeAt, admissionSnapshot, currentDinosaurState } from './park-admission.logic';
import {
  candidate,
  canSustain,
  ordinaryWorld,
  recoveryWorld,
  safeExhibit,
  usableHabitat,
} from './park-recovery-readiness.logic';
import { ParkRecoveryRepayment } from './park-recovery-repayment';
import {
  closeRecoveryRepayment,
  readRecoveryLoan,
  readRecoveryOpening,
} from './park-recovery.state';

type Tx = Prisma.TransactionClient;
type Park = Prisma.ParkGetPayload<{ include: typeof recoveryWorld }>;
type Purchase = Pick<ParkRecoveryLoanPurchase, 'kind' | 'id' | 'spotId'>;
const grassland = STARTER_PARK.buildings[0].typeId;

// Requote inside the existing park lock before paying a vendor. The credit never enters the wallet.
export async function quoteRecoveryPurchases(
  tx: Tx,
  park: Park,
  at: Date,
  wallet: number,
): Promise<ParkRecoveryLoanPurchase[]> {
  if (!readRecoveryOpening(park.recoveryOpening)) return [];
  const when = at.getTime();
  const world = ordinaryWorld(park);
  const snapshot = admissionSnapshot(world, when);
  const existing = safeExhibit(world, snapshot, when);
  if (existing && snapshot.canOpen && canSustain(snapshot, park.level)) return [];

  const quote = (purchase: Purchase, gold: number): ParkRecoveryLoanPurchase[] => [
    { ...purchase, gold, coveredGold: Math.max(0, gold - wallet) },
  ];
  const buildingQuote = (typeId: string) => {
    const type = getBuildingById(typeId);
    if (!type) return [];
    const gold = calculateMiraBuildingGold(
      typeId,
      park.leaderId,
      type.baseCost ?? type.unlockCondition.cost.gold,
    );
    return quote({ kind: 'building', id: typeId }, gold);
  };

  // Use the actual ticket/maintenance projection so feeding isn't offered as a repeatable subsidy.
  const hungry = existing && world.dinosaurs.find(({ id }) => id === existing.dinosaurId);
  if (hungry) {
    const care = currentDinosaurState(hungry, when, world);
    if (care.hunger > 0) {
      const fed = {
        ...world,
        dinosaurs: world.dinosaurs.map((animal) =>
          animal.id === hungry.id
            ? {
                ...animal,
                happiness: Math.min(MAX_HAPPINESS, care.happiness + FEEDING_HAPPINESS_GAIN),
                hunger: Math.max(0, care.hunger - FEEDING_HUNGER_REDUCE),
                lastFedAt: at,
                careProgress: null,
              }
            : animal,
        ),
      };
      if (canSustain(admissionSnapshot(fed, when), park.level))
        return quote({ kind: 'feed', id: hungry.id }, FEEDING_GOLD_COST);
    }
  }

  // A free road connection or an already-owned healthy exhibit is the first recovery path.
  const accessible = { ...world, roadLayout: null };
  const connected = admissionSnapshot(accessible, when);
  const exhibitTargets = existing
    ? {
        ...connected,
        connectedHabitatIds: connected.connectedHabitatIds.filter(
          (id) => !connected.exhibits.has(id),
        ),
      }
    : connected;
  const placement = (dinosaur: (typeof world.dinosaurs)[number]) =>
    usableHabitat(accessible, exhibitTargets, dinosaur, when);
  if (
    world.dinosaurs.some(
      (dinosaur) => !snapshot.exhibitedDinosaurIds.includes(dinosaur.id) && placement(dinosaur),
    )
  )
    return [];

  const scouting = await loadScoutWorld(tx, park.userId, at);
  const placeSpecies = (id: string) => placement(candidate(park.id, id, when));
  const alreadyOnWay =
    scouting.eggs.some(({ speciesId }) => speciesId && placeSpecies(speciesId)) ||
    scouting.assignments.some(({ reward }) => {
      const entry = reward as ScoutReward;
      return entry.type === 'egg' && placeSpecies(entry.speciesId);
    });
  if (alreadyOnWay || scouting.legacyBlocked) return [];

  const fuel = getExpeditionEnergy(scouting.currency, at).value;
  const scout = scouting.park.scouts.find(
    ({ id }) => !scouting.assignments.some(({ scoutId }) => id === scoutId),
  );
  const responseLevel = scout ? scoutAbilities(scout.experience).responseLevel : 1;
  const missions = SCOUT_REGIONS.flatMap(({ spots }) =>
    spots.flatMap(({ id: spotId, missionIds }) =>
      missionIds.flatMap((missionId) => {
        const mission = getScoutMission(missionId);
        return mission?.reward.type === 'egg' &&
          getScoutFuelCost(spotId, missionId) <= fuel &&
          !scoutMissionBlock({ ...scouting, platformReady: true }, mission, responseLevel)
          ? [{ missionId, spotId, speciesId: mission.reward.speciesId, gold: mission.gold }]
          : [];
      }),
    ),
  ).sort((a, b) => a.gold - b.gold || a.missionId.localeCompare(b.missionId));
  const mission = missions.find(({ speciesId }) => placeSpecies(speciesId));

  // An unbuilt grassland is financeable when no existing space can safely house a replacement.
  if (!mission) {
    if (park.buildings.some((b) => b.typeId === grassland && !activeAt(b, when))) return [];
    const restoresGrassland =
      missions.some(
        ({ speciesId }) =>
          speciesId === STARTER_PARK.dinosaur.speciesId || speciesId === FIRST_EXPEDITION.speciesId,
      ) ||
      world.dinosaurs.some(
        ({ speciesId }) =>
          speciesId === STARTER_PARK.dinosaur.speciesId || speciesId === FIRST_EXPEDITION.speciesId,
      ) ||
      scouting.eggs.some(
        ({ speciesId }) =>
          speciesId === STARTER_PARK.dinosaur.speciesId || speciesId === FIRST_EXPEDITION.speciesId,
      );
    return restoresGrassland ? buildingQuote(grassland) : [];
  }
  if (!scouting.park.scouts.length && !scouting.platformReady) {
    if (park.buildings.some(({ typeId }) => typeId === PARK_ADMISSION.platformTypeId)) return [];
    return buildingQuote(PARK_ADMISSION.platformTypeId);
  }
  if (scouting.park.scouts.length && !scout) return [];
  return quote({ kind: 'dispatch', id: mission.missionId, spotId: mission.spotId }, mission.gold);
}

export async function payRecoveryPurchase(
  tx: Tx,
  userId: string,
  at: Date,
  purchase: Purchase,
  goldCost: number,
) {
  const park = await tx.park.findUniqueOrThrow({ where: { userId }, include: recoveryWorld });
  const { gold } = await tx.currency.findUniqueOrThrow({
    where: { userId },
    select: { gold: true },
  });
  const match = (await quoteRecoveryPurchases(tx, park, at, gold)).find(
    (option) =>
      option.kind === purchase.kind &&
      option.id === purchase.id &&
      option.spotId === purchase.spotId &&
      option.gold === goldCost &&
      option.coveredGold > 0,
  );
  if (!match) throw new BadRequestException('복구 자금으로 결제할 수 있는 작업을 확인해주세요.');
  const walletSpent = goldCost - match.coveredGold;
  if (walletSpent > 0) {
    const debit = await tx.currency.updateMany({
      where: { userId, gold: { gte: walletSpent } },
      data: { gold: { decrement: walletSpent } },
    });
    if (!debit.count) throw new BadRequestException('보유 골드가 바뀌었어요. 다시 확인해주세요.');
  }
  const loan = closeRecoveryRepayment(park.recoveryLoan);
  await tx.park.update({
    where: { id: park.id },
    data: {
      recoveryLoan: { ...loan, principal: loan.principal + match.coveredGold },
    },
  });
  return { walletSpent, loanSpent: match.coveredGold };
}

export async function applyRecoveryLoanCredit(tx: Tx, parkId: string, amount: number) {
  if (amount <= 0) return;
  const park = await tx.park.findUniqueOrThrow({
    where: { id: parkId },
    select: { recoveryLoan: true },
  });
  const loan = readRecoveryLoan(park.recoveryLoan);
  const { reserved } = new ParkRecoveryRepayment(loan);
  const principal = Math.max(reserved, loan.principal - amount);
  if (principal !== loan.principal)
    await tx.park.update({ where: { id: parkId }, data: { recoveryLoan: { ...loan, principal } } });
}

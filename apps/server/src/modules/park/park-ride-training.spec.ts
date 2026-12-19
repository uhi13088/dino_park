import {
  DINOSAUR_DATA,
  getDinosaurById,
  getExperimentalHybridDesign,
  rideCandidate,
} from '@dino-park/game-data';
import { parkRideProceeds, Rarity } from '@dino-park/shared';
import { AT } from './park-admission.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { setup } from './park-operations.fixtures';
import { candidateForRide, rideDinosaurIssue } from './park-rides.logic';
import type { RideTraining } from './park-ride-training';

it('preserves all 13 starting species and rejects unsafe and unchecked candidates', () => {
  const species = DINOSAUR_DATA.map((d) => rideCandidate(d, null, null)).filter(
    (d) => d !== undefined,
  );
  expect(species.filter((d) => !d.training)).toHaveLength(13);
  expect(species.filter((d) => d.training?.reason)).toHaveLength(18);
  for (const [level, n] of [
    [10, 13],
    [35, 8],
  ])
    expect(
      species.filter((d) => d.training?.unlockLevel === level && !d.training.reason),
    ).toHaveLength(n);
  expect([10, 15, 20, 25, 30].map(parkRideProceeds)).toEqual([6, 9, 11, 12, 13]);
});

it('requires the specific experimental individual to meet temperament and stamina without tier bonuses', () => {
  const identity = getExperimentalHybridDesign(
    getDinosaurById('parasaurolophus')!,
    getDinosaurById('iguanodon')!,
    'balanced',
    Rarity.EPIC,
    false,
  )!;
  identity.species.id = 'experimental:test';
  const dino = setup().park.dinosaurs[0];
  dino.speciesId = identity.species.id;
  dino.hybridSpecies = JSON.parse(JSON.stringify(identity));
  const stats = { appeal: 20, speed: 65, stamina: 55, aggression: 45 };
  dino.competitiveStats = stats;
  expect(candidateForRide(dino)?.training).toMatchObject({ unlockLevel: 20, reason: null });
  for (const issue of [{ stamina: 54 }, { aggression: 46 }]) {
    dino.competitiveStats = { ...stats, ...issue };
    expect(candidateForRide(dino)?.training?.reason).toContain('공격성');
  }
  identity.species.rarity = Rarity.LEGENDARY;
  dino.hybridSpecies = JSON.parse(JSON.stringify(identity));
  dino.competitiveStats = { ...stats, stamina: 59, aggression: 45 };
  expect(candidateForRide(dino)?.training?.reason).toContain('체력');
  dino.competitiveStats = { ...stats, stamina: 60, aggression: 50 };
  expect(candidateForRide(dino)?.training?.reason).toBeNull();
});

it('advances offline with a full vault, preserves progress through hunger and only certifies the trained dinosaur', async () => {
  const s = setup();
  const dino = s.park.dinosaurs[0];
  dino.speciesId = 'muttaburrasaurus';
  s.park.leaderId = 'mateo';
  s.park.level = 10;
  s.park.onlineUntil = new Date(AT);
  s.currency.gold = 25000;
  let saved: RideTraining = {
    active: { dinosaurId: dino.id, remainingMs: 1800000 },
    completed: [],
  };
  const key = 'ride-training-v1:' + s.park.id;
  Object.assign(s.tx.storyFlag, {
    findMany: async ({ where }: { where: { flagId?: { in?: string[] } } }) =>
      where.flagId?.in?.includes(key) ? [{ flagId: key, value: structuredClone(saved) }] : [],
    upsert: async ({ update }: { update: { value: RideTraining } }) => {
      saved = structuredClone(update.value);
    },
  });
  await s.settle(600);
  expect(saved.active?.remainingMs).toBe(1200000);
  dino.hunger = 70;
  await s.settle(1200);
  expect(saved.active?.remainingMs).toBe(1200000);
  dino.hunger = 0;
  dino.lastFedAt = new Date(AT + 1200000);
  await s.settle(2399);
  expect(saved.active?.remainingMs).toBe(1000);
  await s.settle(2400);
  expect(saved).toEqual({ active: null, completed: [dino.id] });
  const now = AT + 2400000;
  const snapshot = admissionSnapshot(s.park, now);
  expect(rideDinosaurIssue(s.park, snapshot, dino, now, saved.completed)).toBeNull();
  expect(
    rideDinosaurIssue(s.park, snapshot, { ...dino, id: 'different' }, now, saved.completed),
  ).toContain('훈련');
});

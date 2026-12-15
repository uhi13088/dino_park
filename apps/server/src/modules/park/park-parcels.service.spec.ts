import { getIslandParcel, ownsParkTile, PARK_ADMISSION } from '@dino-park/shared';
import { building } from './park-admission.fixtures';
import { getIslandParcelOffers } from './park-parcels.service';

const starter = {
  gridSizeX: 20,
  gridSizeY: 20,
  level: 15,
  leaderId: null,
  earlyParcel: null,
  islandParcelIds: [],
  buildings: [building('gate', PARK_ADMISSION.entranceTypeId, 1, 16)],
};

it('opens only side-adjacent plots and gains legal building coordinates when bought', () => {
  const locked = getIslandParcelOffers({ ...starter, level: 14 });
  expect(locked.some(({ status }) => status === 'adjacent-locked')).toBe(true);
  expect(locked.some(({ status }) => status === 'available')).toBe(false);

  const offers = getIslandParcelOffers(starter);
  expect(offers.some(({ status }) => status === 'unconnected')).toBe(true);
  const selected = offers.find(({ status, center }) => status === 'available' && center.y < 0)!;
  const { x, y } = getIslandParcel(selected.id)!.bounds;
  expect(ownsParkTile(20, 20, null, x, y)).toBe(false);
  expect(ownsParkTile(20, 20, null, x, y, [selected.id])).toBe(true);
  expect(
    getIslandParcelOffers({ ...starter, islandParcelIds: [selected.id] }).find(
      ({ id }) => id === selected.id,
    ),
  ).toMatchObject({ status: 'owned', gold: 0 });
});

it('credits overlapping first land before applying the leader discount', () => {
  const original = getIslandParcelOffers(starter).find(({ id }) => id === 'crescent-v2:20:7')!;
  const yujin = getIslandParcelOffers({
    ...starter,
    leaderId: 'yujin',
    earlyParcel: { x: 20, y: 7, width: 4, height: 4 },
  }).find(({ id }) => id === original.id);
  expect(yujin).toMatchObject({
    status: 'available',
    baseGold: (original.tileCount - 16) * 250,
    gold: (original.tileCount - 16) * 225,
  });
});

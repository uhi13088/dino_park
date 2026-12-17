import {
  AVIARY_ID,
  DINOSAUR_DATA,
  SECURITY_CENTER_TYPE_ID,
  nextAviaryShapes,
} from '@dino-park/game-data';
import { DinosaurCategory, DinosaurSize } from '@dino-park/shared';
import { assessPlacement } from '../dinosaur/dinosaur.service';
import { AT, building, dinosaur, world } from './park-admission.fixtures';

const species = DINOSAUR_DATA.filter((s) => s.category === DinosaurCategory.PTEROSAUR);
const giants = species.filter((s) => s.size === DinosaurSize.GIANT);

function place(stage: number, candidate: string, residents: string[] = []) {
  let extra: { x: number; y: number }[] = [];
  for (let n = 1; n < stage; n++) extra = nextAviaryShapes(extra)[0];
  return assessPlacement(
    {
      ...world(),
      buildings: [
        { ...building('dome', AVIARY_ID, 1, 1), level: 25, habitatTiles: extra },
        { ...building('security', SECURITY_CENTER_TYPE_ID, 16, 1), level: 25 },
      ],
      technologyResearch: [
        { technologyId: 'care-aerial', level: 1, completesAt: new Date(AT) },
        { technologyId: 'care-giant', level: 3, completesAt: new Date(AT) },
      ],
      dinosaurs: residents.map((speciesId, i) => ({
        ...dinosaur('resident-' + i, speciesId),
        positionX: 1 + (i % 4),
        positionY: 2 + Math.floor(i / 4),
      })),
    },
    { ...dinosaur('candidate', candidate), isInPark: false },
    { x: 1, y: 1 },
    AT,
  );
}

describe('익룡 돔 배치', () => {
  it('covers every published pterosaur and all five giants', () => {
    expect(species).toHaveLength(37);
    expect(giants).toHaveLength(5);
  });

  it.each(species)('allows $id on its own in a fully developed stage 5 dome', ({ id }) => {
    const result = place(5, id);
    expect(['allowed', 'warning']).toContain(result?.status);
    expect(result?.occupants.map((o) => o.speciesId)).toEqual([id]);
    expect(result?.issues.every((issue) => issue.code === 'missing-companions')).toBe(true);
  });

  it.each(giants)('blocks $id in stage 4 even at building level 25', ({ id }) => {
    expect(place(4, id)).toMatchObject({
      status: 'blocked',
      issues: [{ code: 'giant-limit', amount: 0, environment: 'flight' }],
    });
  });

  it('distinguishes minimum 8 from adequate 10 for two small, one medium and one large', () => {
    const group = ['pterodactylus', 'pterodactylus', 'dsungaripterus'];
    expect(place(1, 'tropeognathus', group)).toMatchObject({
      status: 'blocked',
      issues: [{ code: 'minimum-space', amount: 3, environment: 'flight' }],
    });
    const tight = place(2, 'tropeognathus', group);
    expect(tight).toMatchObject({
      status: 'warning',
      issues: [{ code: 'adequate-space', amount: 2, environment: 'flight' }],
    });
    expect(tight?.occupants.map((o) => o.targetStress)).toEqual([12, 12, 12]);
    const comfortable = place(3, 'tropeognathus', group);
    expect(comfortable).toMatchObject({ status: 'allowed', issues: [] });
    expect(comfortable?.occupants.map((o) => o.targetStress)).toEqual([0, 0, 0]);
  });

  it('shares stage 5 flight space with one giant and keeps the separate individual limit', () => {
    const large = 'tropeognathus';
    const giant = 'quetzalcoatlus';
    expect(place(5, giant, [large, large])?.status).toBe('allowed');
    expect(place(5, giant, [large, large, large])).toMatchObject({
      status: 'warning',
      issues: [{ code: 'adequate-space', amount: 5, environment: 'flight' }],
    });
    expect(place(5, 'dsungaripterus', [giant, large, large, large])).toMatchObject({
      status: 'blocked',
      issues: [{ code: 'minimum-space', amount: 2, environment: 'flight' }],
    });
    const small = 'pterodactylus';
    expect(place(5, small, Array(8).fill(small))?.status).toBe('allowed');
    expect(place(5, small, Array(9).fill(small))).toMatchObject({
      status: 'blocked',
      issues: [{ code: 'occupant-limit', amount: 9 }],
    });
  });
});

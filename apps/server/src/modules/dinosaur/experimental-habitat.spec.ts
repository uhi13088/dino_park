import { BuildingStatus } from '@prisma/client';
import {
  AVIARY_ID,
  MARINE_AQUARIUM_TYPE_ID,
  SECURITY_CENTER_TYPE_ID,
  getDinosaurById,
  getExperimentalHybridDesign,
  nextAviaryShapes,
} from '@dino-park/game-data';
import { DinosaurOrigin, Rarity } from '@dino-park/shared';
import { AT, building, dinosaur, world } from '../park/park-admission.fixtures';
import { admissionSnapshot, parkExhibitRiskPoints } from '../park/park-admission.logic';
import { assessPlacement } from './dinosaur.service';

const water = { x: 2, y: 9 };
const flight = { x: 8, y: 8 };
const complete = (technologyId: string, level = 1) => ({
  technologyId,
  level,
  completesAt: new Date(AT),
});

function hybrid(left: string, right: string, id = 'individual') {
  const design = getExperimentalHybridDesign(
    getDinosaurById(left)!,
    getDinosaurById(right)!,
    'balanced',
    Rarity.EPIC,
    false,
  )!;
  expect(design.species.origin).toBe(DinosaurOrigin.HYBRID);
  const species = { ...design.species, id: `hybrid-${left}-${right}` };
  return {
    ...dinosaur(id, species.id),
    isInPark: false,
    hybridSpecies: JSON.parse(
      JSON.stringify({
        species,
        parentSpeciesIds: design.parentSpeciesIds,
        focus: design.focus,
        artwork: null,
      }),
    ),
  };
}

function parkWithFacilities() {
  const park = world();
  const dome = building('dome', AVIARY_ID, flight.x, flight.y);
  const aquarium = building('tank', MARINE_AQUARIUM_TYPE_ID, water.x, water.y);
  park.buildings = [
    park.buildings[1],
    dome,
    aquarium,
    building('security', SECURITY_CENTER_TYPE_ID, 16, 3),
    building('land', 'habitat-carnivore', 2, 2),
    building('herbivore', 'habitat-hybrid-zone', 8, 2),
  ];
  park.dinosaurs = [];
  park.technologyResearch = [complete('care-aerial'), complete('care-marine')];
  return { park, dome, aquarium };
}

describe('experimental hybrid habitats', () => {
  it.each([
    ['pterodactylus', 'pteranodon', flight, water, '익룡 사육'],
    ['helicoprion', 'ichthyosaurus', water, flight, '해양 생물 사육'],
  ] as const)('checks facilities and completed care for %s × %s', (a, b, valid, wrong, care) => {
    const candidate = hybrid(a, b);
    const { park } = parkWithFacilities();
    expect(assessPlacement(park, candidate, wrong, AT)?.status).toBe('blocked');
    expect(assessPlacement(park, candidate, valid, AT)?.occupants).toHaveLength(1);
    for (const study of park.technologyResearch!) study.completesAt = new Date(AT + 1);
    expect(assessPlacement(park, candidate, valid, AT)).toMatchObject({
      status: 'blocked',
      issues: [{ message: expect.stringContaining(care) }],
    });
  });

  it('uses the current habitat, preserves admission and reserves one security slot on transfer', () => {
    const candidate = hybrid('pteranodon', 'ichthyosaurus');
    candidate.hybridSpecies.affinity = { flight: 80, water: 20 };
    const { park } = parkWithFacilities();
    for (const tile of [
      { x: 8, y: 2 },
      { x: 2, y: 2 },
      { x: 14, y: 9 },
    ])
      expect(assessPlacement(park, candidate, tile, AT)?.status).toBe('blocked');
    park.technologyResearch = [complete('care-aerial')];
    const initial = assessPlacement(park, candidate, flight, AT);
    expect(initial?.occupants).toMatchObject([{ dinosaurId: candidate.id }]);
    expect(assessPlacement(park, candidate, water, AT)?.status).toBe('blocked');
    park.technologyResearch.push(complete('care-marine'));
    const placed = { ...candidate, isInPark: true, positionX: flight.x, positionY: flight.y };
    park.dinosaurs = [placed];
    expect(parkExhibitRiskPoints(park, AT)).toBe(3);
    expect(admissionSnapshot(park, AT).exhibits.get('dome')?.dinosaurIds).toEqual([placed.id]);
    const move = assessPlacement(park, placed, water, AT);
    expect(move?.occupants).toMatchObject([{ dinosaurId: placed.id }]);
    expect(move?.occupants[0].targetStress).toBeGreaterThan(initial!.occupants[0].targetStress);
    placed.positionX = water.x;
    placed.positionY = water.y;
    const state = admissionSnapshot(park, AT);
    expect(state.exhibits.has('dome')).toBe(false);
    expect(state.exhibits.get('tank')?.dinosaurIds).toEqual([placed.id]);
    expect(parkExhibitRiskPoints(park, AT)).toBe(3);
    expect(assessPlacement(park, { ...candidate, id: 'second' }, flight, AT)).toMatchObject({
      status: 'blocked',
      issues: [{ message: expect.stringContaining('보안 여유') }],
    });
  });

  it('checks giant permits, actual flight space, and the completed level of each facility', () => {
    const candidate = hybrid('quetzalcoatlus', 'mosasaurus');
    const { park, dome, aquarium } = parkWithFacilities();
    dome.level = aquarium.level = 15;
    for (const tile of [flight, water]) {
      expect(assessPlacement(park, candidate, tile, AT)).toMatchObject({
        status: 'blocked',
        issues: [{ message: expect.stringContaining('거대종 사육 Lv.3') }],
      });
    }
    park.technologyResearch!.push(complete('care-giant', 3));
    let extra: { x: number; y: number }[] = [];
    for (let i = 1; i < 4; i++) extra = nextAviaryShapes(extra)[0];
    dome.habitatTiles = extra;
    expect(assessPlacement(park, candidate, flight, AT)).toMatchObject({
      status: 'blocked',
      issues: [{ code: 'giant-limit', environment: 'flight' }],
    });
    dome.habitatTiles = nextAviaryShapes(extra)[0];
    const marine = { ...dinosaur('natural', 'mosasaurus'), isInPark: false };
    for (const [habitat, tile] of [
      [dome, flight],
      [aquarium, water],
    ] as const) {
      habitat.status = BuildingStatus.UPGRADING;
      habitat.completesAt = new Date(AT + 1);
      expect(assessPlacement(park, candidate, tile, AT)).toMatchObject({
        status: 'blocked',
        issues: [{ message: expect.stringContaining('Lv.15') }],
      });
      expect(assessPlacement(park, candidate, tile, AT + 1)?.occupants).toHaveLength(1);
    }
    expect(assessPlacement(park, marine, water, AT)?.status).toBe('blocked');
    expect(assessPlacement(park, marine, water, AT + 1)?.occupants).toHaveLength(1);
  });

  it('keeps two affinities in one mixed lineage and opens the fifth aquarium place only on completion', () => {
    const { park, aquarium } = parkWithFacilities();
    const first = hybrid('pterodactylus', 'nothosaurus', 'water-loving');
    const second = hybrid('pterodactylus', 'nothosaurus', 'flight-loving');
    first.hybridSpecies.affinity = { flight: 20, water: 80 };
    second.hybridSpecies.affinity = { flight: 80, water: 20 };
    park.dinosaurs = [
      { ...first, isInPark: true, positionX: water.x + 1, positionY: water.y },
      ...[0, 1, 2].map((i) => ({
        ...dinosaur('natural-' + i, 'nothosaurus'),
        positionX: water.x + i,
        positionY: water.y + 1,
      })),
    ];
    park.buildings.find((b) => b.typeId === SECURITY_CENTER_TYPE_ID)!.level = 15;
    aquarium.level = 5;
    aquarium.status = BuildingStatus.UPGRADING;
    aquarium.completesAt = new Date(AT + 1);
    expect(assessPlacement(park, second, water, AT)).toMatchObject({
      status: 'blocked',
      issues: [{ code: 'occupant-limit', amount: 4 }],
    });
    expect(admissionSnapshot(park, AT).exhibits.get('tank')?.dinosaurIds).toHaveLength(4);
    expect(assessPlacement(park, second, water, AT + 1)).toMatchObject({
      status: 'warning',
      issues: [{ code: 'affinity', amount: 30, dinosaurId: second.id }],
      occupants: expect.arrayContaining([
        expect.objectContaining({ dinosaurId: first.id, targetStress: 0 }),
        expect.objectContaining({ dinosaurId: second.id, targetStress: 30 }),
      ]),
    });
  });
});

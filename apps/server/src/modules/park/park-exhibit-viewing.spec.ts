import { admissionDiagnosis, admissionSnapshot } from './park-admission.logic';
import { AT, building, world } from './park-admission.fixtures';
import { connectedViewingSpots } from './park-exhibit-viewing.state';
import { activeViewingCrowdingImprovements } from './park-growth-operations.logic';

const oneFace = [
  ...Array.from({ length: 5 }, (_, index) => ({ x: 13, y: 15 - index })),
  { x: 12, y: 11 },
  { x: 11, y: 11 },
  { x: 10, y: 11 },
  { x: 9, y: 11 },
  { x: 8, y: 11 },
];
const twoFaces = [...oneFace, { x: 7, y: 11 }, { x: 7, y: 10 }];

describe('local exhibit viewing', () => {
  it('improves its own crowding while retaining the same park capacity and admissions', () => {
    const park = world();
    park.roadLayout = oneFace;
    park.level = 12;
    const before = admissionSnapshot(park, AT);
    park.exhibitViewing = { grass: 1, foreign: 3 };
    const after = admissionSnapshot(park, AT);
    expect(admissionDiagnosis(before, undefined, AT, 24).exhibits[0]).toMatchObject({
      id: 'grass',
      viewingCapacity: 12,
      crowdingPercent: 50,
    });
    expect(admissionDiagnosis(after, undefined, AT, 24).exhibits[0]).toMatchObject({
      viewingCapacity: 22,
      crowdingPercent: 8,
      localViewing: { level: 1, spots: expect.any(Array) },
    });
    expect(after.localViewing.size).toBe(1);
    expect(after.occupancyCapacity).toBe(before.occupancyCapacity);
    expect(after.visitorsPerMinute).toBe(before.visitorsPerMinute);
  });

  it('qualifies a viewing improvement only when actual attendance was affected', () => {
    const park = world();
    park.roadLayout = oneFace;
    park.exhibitViewing = { grass: 1 };
    const snapshot = admissionSnapshot(park, AT);
    expect(activeViewingCrowdingImprovements(snapshot, AT, 0)).toEqual([]);
    expect(activeViewingCrowdingImprovements(snapshot, AT, 8)).toEqual([]);
    expect(activeViewingCrowdingImprovements(snapshot, AT, 24)).toEqual(['grass']);
    expect(activeViewingCrowdingImprovements({ ...snapshot, isRecovery: true }, AT, 24)).toEqual(
      [],
    );
  });

  it('applies two connected faces only and restores purchased space when the road returns', () => {
    const park = world();
    park.roadLayout = oneFace;
    park.exhibitViewing = { grass: 3 };
    const first = admissionSnapshot(park, AT);
    expect(connectedViewingSpots(first.viewingFrontages.get('grass'), 3)).toEqual([]);
    expect(first.localViewing.get('grass')).toMatchObject({ level: 2 });
    park.roadLayout = twoFaces;
    const improved = admissionSnapshot(park, AT);
    expect(improved.localViewing.get('grass')).toEqual({
      level: 3,
      spots: expect.arrayContaining([{ x: 7, y: 10 }]),
    });
    park.roadLayout = twoFaces.filter(({ x, y }) => x !== 13 || y !== 14);
    expect(admissionSnapshot(park, AT).localViewing.size).toBe(0);
    expect(park.exhibitViewing).toEqual({ grass: 3 });
  });

  it('uses the main platform capacity when it provides more seats', () => {
    const park = world();
    const deck = building('deck', 'visitor-viewing-platform', 12, 12);
    deck.level = 2;
    park.buildings.push(deck);
    park.exhibitViewing = { grass: 2 };
    const snapshot = admissionSnapshot(park, AT);
    expect(admissionDiagnosis(snapshot, deck, AT, 24).exhibits[0]).toMatchObject({
      viewingCapacity: 40,
      localViewing: { level: 2 },
    });
  });
});

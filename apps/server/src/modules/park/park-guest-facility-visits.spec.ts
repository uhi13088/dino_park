import { GuestFacilityVisits, type GuestFacilityStop } from './park-guest-facility-visits';
import { admissionSnapshot } from './park-admission.logic';
import { AT, building, world } from './park-admission.fixtures';

const bench: GuestFacilityStop = {
  building: 'bench',
  rank: 1,
  type: 'amenity-bench',
  tile: '5,7',
  distance: 4,
  seats: 1,
};
const open = new Map([[bench.building, bench]]);

describe('paid guests using facilities', () => {
  it('counts the arrived guest once across reconnects, honoring capacity and visit duration', () => {
    const outgoing = new GuestFacilityVisits(null);
    for (let ticket = 1; ticket <= 3; ticket++) outgoing.offer([bench], ticket, AT, 120);
    outgoing.offer([bench], 4, AT, 120);
    for (let ticket = 5; ticket <= 8; ticket++) outgoing.offer([bench], ticket, AT, 120);
    outgoing.offer([{ ...bench, distance: 100 }], 12, AT, 120);
    expect(outgoing.save()).toHaveLength(1);
    outgoing.advance(open, AT + 9999);
    expect(outgoing.uses.size).toBe(0);
    const resumed = new GuestFacilityVisits(outgoing.save());
    resumed.advance(open, AT + 10000);
    expect([...resumed.uses.values()]).toEqual([
      {
        kind: 'facility-use',
        building: 'bench',
        type: 'amenity-bench',
        rank: 1,
        ticket: 4,
        at: AT + 10000,
      },
    ]);
    const next = new GuestFacilityVisits(resumed.save());
    next.advance(open, AT + 86400000);
    expect(next.uses.size).toBe(0);
    expect(next.save()).toEqual([]);
    outgoing.advance(open, AT + 86400000);
    expect([...outgoing.uses.values()]).toEqual([...resumed.uses.values()]);
  });
  it('cancels a walk when its destination closes, moves or changes rank', () => {
    for (const destinations of [
      new Map(),
      new Map([['bench', { ...bench, tile: '5,8' }]]),
      new Map([['bench', { ...bench, rank: 2 }]]),
    ]) {
      const visits = new GuestFacilityVisits(null);
      for (let ticket = 1; ticket <= 4; ticket++) visits.offer([bench], ticket, AT, 120);
      visits.advance(destinations, AT + 11000);
      expect(visits.uses.size).toBe(0);
      expect(visits.save()).toEqual([]);
    }
  });
  it('requires an open road to an operating exhibit, within a paid visit', () => {
    const park = world();
    park.level = 20;
    const road = admissionSnapshot(park, AT);
    park.roadLayout = road.pathTiles;
    const tile = road.visitorPaths.get('grass')![1];
    // Try the four free shoulders of the route to avoid occupying the road itself.
    const sites = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ].map(([x, y]) => building('bench', 'amenity-bench', tile.x + x, tile.y + y));
    const locate = (c: (typeof sites)[number]) =>
      admissionSnapshot({ ...park, buildings: [...park.buildings, c] }, AT).guestStops.get('bench');
    const site = sites.find(
      (c) => !road.pathTiles.some((t) => t.x === c.positionX && t.y === c.positionY) && locate(c),
    );
    expect(site).toBeDefined();
    park.buildings.push(site!);
    const stops = admissionSnapshot(park, AT).guestStops;
    const visit = new GuestFacilityVisits(null);
    for (let ticket = 1; ticket <= 4; ticket++) visit.offer([...stops.values()], ticket, AT, 120);
    expect(visit.save()).toHaveLength(1);
    expect(admissionSnapshot({ ...park, isOpen: false }, AT).guestStops.size).toBe(0);
    expect(admissionSnapshot({ ...park, roadLayout: [] }, AT).guestStops.size).toBe(0);
    expect(admissionSnapshot({ ...park, dinosaurs: [] }, AT).guestStops.size).toBe(0);
  });
});

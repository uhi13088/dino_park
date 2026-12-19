import { AT, building, dinosaur, world } from './park-admission.fixtures';
import { admissionSnapshot, admissionDiagnosis } from './park-admission.logic';
import { countTours } from './park-design-evidence';
import { readTraffic, TrafficLedger, tourZoneKey, type Traffic } from './policy-traffic-ledger';

const quiet = ['grass', 'office'];
const groups = { design: { zones: [{ buildings: quiet }, { buildings: ['hill'] }] } };
const branch = (traffic: Traffic) => ({
  parcelIds: ['p'],
  gate: { x: 3, y: 4 },
  road: { tiles: [] },
  guests: [],
  traffic,
});
function simulation() {
  const park = world();
  park.buildings.push(building('hill', 'habitat-grassland', 14, 7));
  park.dinosaurs.push({ ...dinosaur('hill-para'), positionX: 15, positionY: 8 });
  const snap = admissionSnapshot(park, AT);
  const ledger = new TrafficLedger(null, groups, Infinity);
  ledger.configure(
    park,
    snap,
    admissionDiagnosis(snap, undefined, AT).exhibits,
    new Set(['grass', 'hill']),
    AT,
  );
  let n = 0;
  const now = () => AT + n * 120000;
  function visit(id: string, online = true) {
    const at = now();
    ledger.offer(++n, at, 120, id, id, true, { price: 3, online });
    ledger.advance(now());
  }
  return { ledger, now, visit };
}

it('counts a quiet zone before the 100-ticket cap even with 90% of park traffic elsewhere', () => {
  const { ledger, now, visit } = simulation();
  const busyDay = () => {
    for (let i = 0; i < 1000; i++) visit(i % 10 === 0 ? 'grass' : 'hill');
  };
  busyDay();
  expect(ledger.data.tourOnline.filter(([, id]) => id === 'grass')).toHaveLength(10);
  const before = countTours({ traffic: ledger.data }, 0, quiet);
  expect(before['본점 · 접속'].n).toBe(100);
  expect(before['본점 · 접속'].served).toBe(100);
  const baseline = now();
  visit('grass', false);
  expect(countTours({ traffic: ledger.data }, baseline, quiet)['본점 · 접속'].n).toBe(0);
  busyDay();
  const offline = simulation();
  offline.visit('grass', false);
  const after = countTours(
    { traffic: ledger.data, branch: branch(offline.ledger.data) },
    baseline,
    [...quiet].reverse(),
  );
  expect(after['본점 · 접속'].n).toBe(100);
  expect(after['본점 · 비접속'].n).toBe(1);
  expect(after['지점 · 비접속'].n).toBe(0);
  expect(countTours({ branch: branch(offline.ledger.data) }, 0, quiet)['지점 · 비접속'].n).toBe(1);
  expect(before['본점 · 비접속'].n).toBe(0);
  expect(JSON.stringify(ledger.data.tourZones).length).toBeLessThan(6000);
});

it('migrates an old save once, ignores pre-change admissions crossing the cutoff, discards deleted groups', () => {
  const old = readTraffic(null);
  old.tourOnline.push([AT - 2, 'grass', 12, 1], [AT - 1, 'hill', -1, 0]);
  const first = new TrafficLedger({ traffic: old }, groups, Infinity);
  first.offer(1, AT - 1, 120, 'grass', 'grass', false, { price: 3, online: true });
  expect(countTours({ traffic: first.data }, 0, quiet)['본점 · 접속'].n).toBe(1);
  const later = new TrafficLedger({ traffic: first.data }, groups, Infinity);
  later.advance(Infinity);
  expect(countTours({ traffic: later.data }, AT, quiet)['본점 · 접속'].n).toBe(0);
  expect(countTours({ traffic: later.data }, 0, quiet)['본점 · 접속']).toMatchObject({
    n: 2,
    miss: 1,
    seen: 1,
  });
  const updated = new TrafficLedger(
    { traffic: later.data },
    { design: { zones: [{ buildings: ['hill'] }] } },
    Infinity,
  );
  expect(Object.keys(updated.data.tourZones)).toEqual([tourZoneKey(['hill'])]);
});

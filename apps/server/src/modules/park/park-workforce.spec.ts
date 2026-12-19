import { AT, building } from './park-admission.fixtures';
import { admissionSnapshot } from './park-admission.logic';
import { setup } from './park-operations.fixtures';
import { ParkStaffController } from './park-staff.controller';
import { changeStaff, dismissStaffAdvice, parkStaffTeams, readStaffAdvice } from './park-staff';
import { observeProblem, readyToAdvise } from './staff-advice';
import { jobSaving, specialistTeam } from './staff-benefits';

const minute = 60_000;
const sample = () => {
  const s = setup();
  s.park.level = 20;
  const snapshot = (at = AT) => admissionSnapshot(s.park, at);
  const teams = (at = AT) => parkStaffTeams(s.park, at, snapshot(at));
  const advice = (minutes: number) =>
    readStaffAdvice(s.tx as never, s.park, AT + minutes * minute, teams(AT + minutes * minute));
  return { ...s, snapshot, teams, advice };
};

describe('park-wide employment and patient advice', () => {
  it('requires recurring observations and forgets an issue after it clears', () => {
    let watch = observeProblem(undefined, 'one', AT);
    watch = observeProblem(watch, 'one', AT + 24 * 60 * minute);
    expect(watch?.active).toBe(0);
    for (let i = 1; i <= 5; i++) watch = observeProblem(watch, 'one', AT + (24 * 60 + i) * minute);
    expect(readyToAdvise(watch)).toBe(true);
    expect(readyToAdvise(observeProblem(watch, 'two', AT + 26 * 60 * minute))).toBe(false);
    expect(observeProblem(watch, undefined, AT + 26 * 60 * minute)).toBeUndefined();
  });
  it('stays quiet with direct care and allows dismissal without a hire', async () => {
    const s = sample();
    for (let i = 0; i <= 6; i++) expect(await s.advice(i)).toBeNull();
    s.constructionStock.set('feed', 5);
    s.park.dinosaurs[0].hunger = 80;
    for (let i = 7; i < 12; i++) expect(await s.advice(i)).toBeNull();
    expect(await s.advice(12)).toBe('keeper');
    await dismissStaffAdvice(s.tx as never, s.park, AT + 12 * minute, 'keeper');
    expect(await s.advice(13)).toBeNull();
    expect(await s.advice(43)).toBeNull();
    expect(s.snapshot().staffHourlyGold).toBe(0);
    s.park.dinosaurs[0].hunger = 0;
    expect(await s.advice(44)).toBeNull();
    s.park.dinosaurs[0].hunger = 85;
    for (let i = 45; i < 50; i++) expect(await s.advice(i)).toBeNull();
    expect(await s.advice(50)).toBe('keeper');
  });
  it('can still suggest another role after the quiet period without repeating a dismissed issue', async () => {
    const s = sample();
    s.park.dinosaurs[0].hunger = 80;
    s.park.dinosaurs[0].happiness = 30;
    s.constructionStock.set('feed', 3);
    for (let i = 0; i < 5; i++) expect(await s.advice(i)).toBeNull();
    expect(await s.advice(5)).toBe('keeper');
    await dismissStaffAdvice(s.tx as never, s.park, AT + 5 * minute, 'keeper');
    expect(await s.advice(34)).toBeNull();
    for (let i = 35; i < 40; i++) expect(await s.advice(i)).toBeNull();
    expect(await s.advice(40)).toBe('vet');
    s.park.dinosaurs[0].happiness = 90;
    for (let i = 41; i <= 47; i++) expect(await s.advice(i)).toBeNull();
  });
  it('does not offer another keeper when the limiting resource is food', async () => {
    const s = sample();
    s.park.dinosaurs[0].hunger = 80;
    for (let i = 0; i <= 6; i++) expect(await s.advice(i)).toBeNull();
    const teams = s.teams();
    await readStaffAdvice(s.tx as never, s.park, AT + 7 * minute, teams);
    expect(teams[0].staffing.reason).toContain('사료가 모자라요');
    expect(s.constructionStock.size).toBe(0);
  });
  it('changes one person per request, settles payroll and rejects a stale second request', async () => {
    jest.useFakeTimers().setSystemTime(AT);
    try {
      const s = sample();
      const prisma = { $transaction: (fn: (tx: unknown) => unknown) => fn(s.tx) } as never;
      const api = new ParkStaffController(prisma, s.service);
      expect(s.teams().map((x) => x.job)).toEqual([
        'keeper',
        'cleaner',
        'maintenance',
        'vet',
        'security',
      ]);
      const job = 'keeper' as const;
      const request = { job, targetCount: 1, revision: 0 };
      await expect(api.adjust('user', { ...request, targetCount: 2 })).rejects.toThrow('한 명씩');
      await api.adjust('user', request);
      await expect(api.adjust('user', request)).rejects.toThrow('바뀌었어요');
      expect(s.snapshot().staffHourlyGold).toBe(5);
      s.park.dinosaurs[0].hunger = 85;
      expect(await s.advice(8)).toBeNull();
      expect(s.teams()[0].staffing.count).toBe(1);
      jest.setSystemTime(AT + 10 * minute);
      await api.adjust('user', { job, targetCount: 0, revision: s.teams()[0].revision });
      expect(s.snapshot(AT + 10 * minute).staffHourlyGold).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
  it('pays vets for a limited happiness buffer without curing hunger or changing happiness', async () => {
    const s = sample();
    const d = s.park.dinosaurs[0];
    d.happiness = 0;
    expect(s.snapshot().carePenalty.get('grass')).toBe(8);
    await changeStaff(s.tx as never, s.park, AT, 'vet', 1, 0);
    expect(s.snapshot().carePenalty.get('grass')).toBe(4);
    expect(d.happiness).toBe(0);
    d.hunger = 100;
    const withVet = s.snapshot().carePenalty.get('grass')!;
    await changeStaff(s.tx as never, s.park, AT, 'vet', 0, 1);
    expect(s.snapshot().carePenalty.get('grass')).toBe(withVet + 4);
    expect(d.hunger).toBe(100);
  });
  it('preserves the park payroll across a long settlement and does not invent jobs', async () => {
    const s = sample();
    s.park.level = 9;
    expect(s.teams()).toHaveLength(0);
    s.park.level = 20;
    await expect(changeStaff(s.tx as never, s.park, AT, 'security', 1, 0)).rejects.toThrow('인원');
    s.park.buildings.push(building('shop', 'amenity-ice-cream-shop', 12, 12));
    await changeStaff(s.tx as never, s.park, AT, 'maintenance', 1, 0);
    await changeStaff(s.tx as never, s.park, AT, 'vet', 1, 0);
    await s.settle(24 * 3600);
    expect(s.snapshot(AT + 24 * 3600_000).staffHourlyGold).toBe(14);
    expect(
      s
        .teams(AT + 24 * 3600_000)
        .slice(2)
        .map((t) => t.staffing.count),
    ).toEqual([1, 1, 0]);
  });
  it('recommends the economical number of workers, not every partial group', () => {
    const work = {
      facilities: 11,
      facilityGold: 500,
      risk: 4,
      hazardousGold: 300,
      animals: 0,
      unhappy: 0,
    };
    expect(specialistTeam('security', 0, 0, work).staffing.recommended).toBe(1);
    expect(specialistTeam('maintenance', 0, 0, work).staffing.recommended).toBe(1);
    expect(jobSaving('security', work, 1)).toBe(8);
    expect(jobSaving('maintenance', work, 1)).toBe(9);
    const cheap = { ...work, hazardousGold: 25, facilityGold: 80 };
    expect(specialistTeam('security', 0, 0, cheap).staffing.recommended).toBe(0);
    expect(specialistTeam('maintenance', 0, 0, cheap).staffing.recommended).toBe(0);
    expect(jobSaving('security', cheap, 2)).toBe(3);
    expect(jobSaving('maintenance', cheap, 2)).toBe(4);
  });
});

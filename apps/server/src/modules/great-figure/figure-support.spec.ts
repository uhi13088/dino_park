import { BUILDING_DATA, GREAT_FIGURE_DATA, SCOUT_REGIONS } from '@dino-park/game-data';
import {
  support,
  profileAt,
  accepts,
  relationships,
  shortened,
  trainingPreview,
  type Benefit,
} from './figure-support';
const member = (figureId: string, level = 10, assignedBuildingId: string | null = 'building') => ({
  figureId,
  level,
  assignedBuildingId,
});
it('covers every catalogue entry and verifies an executable target for each active assignment', () => {
  expect(GREAT_FIGURE_DATA).toHaveLength(50);
  for (const { id } of GREAT_FIGURE_DATA) {
    const f = member(id);
    const p = profileAt(f);
    const facilities = BUILDING_DATA.filter((b) => accepts(id, b.id));
    expect(Boolean(facilities.length)).toBe(id !== 'gf-047');
    if (p.assigned)
      expect(
        facilities.some((b) =>
          SCOUT_REGIONS.some(
            (r) =>
              support([f], p.key as Benefit, {
                typeId: id === 'gf-044' ? 'habitat-grassland' : b.id,
                habitatId: 'building',
                region: r.id,
                theme: true,
                landscaped: true,
              }).figureId === id,
          ),
        ),
      ).toBe(true);
    const example = facilities[0];
    if (example) {
      const granted = trainingPreview([member(id, 1)], member(id, 1), example.id);
      expect(granted).toBeTruthy();
      const subject = {
        typeId: id === 'gf-044' ? 'habitat-grassland' : example.id,
        habitatId: 'building',
        theme: true,
        landscaped: true,
      };
      const standby = member(id, 1, null);
      const contributions = SCOUT_REGIONS.map((r) => ({ ...subject, region: r.id }));
      const target = contributions.find((t) => support([f], p.key as Benefit, t).assigned > 0)!;
      expect(support([standby], p.key as Benefit, target).assigned).toBe(0);
      expect(support([member(id, 1)], p.key as Benefit, target).assigned).toBeGreaterThan(0);
      expect(support([standby], p.key as Benefit, target).assigned).toBe(0);
    }
    for (let i = 1; i <= 10; i++) {
      const v = profileAt(member(id, i));
      expect(v.heldPercent).toBeGreaterThan(0);
      if (i > 1)
        expect(v.assignedPercent).toBeGreaterThanOrEqual(
          profileAt(member(id, i - 1)).assignedPercent,
        );
    }
  }
});
it('applies the best of each source and honors caps and duration floors', () => {
  const m = member('gf-048');
  expect(support([m], 'study').percent).toBe(16);
  const team = [m, member('gf-001', 10, null), member('gf-004', 10, null)];
  const actual = support(team, 'study');
  expect(actual).toMatchObject({ percent: 20, relation: 4, assigned: 13 });
  expect(shortened(3600, actual)).toBe(2880);
  expect(shortened(3600, actual, 3300)).toBe(3300);
  expect(relationships(GREAT_FIGURE_DATA.map((f) => member(f.id)))).toHaveLength(30);
  expect(relationships(GREAT_FIGURE_DATA.map((f) => member(f.id, 4)))).toHaveLength(0);
  expect(
    trainingPreview([...team, member('gf-008', 1, null)], member('gf-008', 1, null)),
  ).toContain('변화 없음');
});
it('limits care to the assigned habitat and dispatch support to its region', () => {
  const m = member('gf-032');
  expect(support([m], 'feed', { typeId: 'habitat-grassland', habitatId: 'other' }).assigned).toBe(
    0,
  );
  expect(support([m], 'feed', { typeId: 'habitat-carnivore', habitatId: 'building' }).percent).toBe(
    0,
  );
  expect(support([member('gf-026')], 'scout', { region: 'grassland' }).percent).toBe(0);
  expect(support([member('gf-026')], 'scout', { region: 'coast' }).percent).toBeGreaterThan(0);
});

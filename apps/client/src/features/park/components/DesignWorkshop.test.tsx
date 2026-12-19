import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { type DesignState, type DesignZone } from '@dino-park/shared';
import { DesignWorkshop } from './DesignWorkshop';
import { overlapOutline } from './DesignOutlineWarning';

afterEach(cleanup);
const zone: DesignZone = { id: 'z', name: '첫 전시', buildings: ['first', 'second'] };
const ids = ['first', 'second'];
function start(feature: number) {
  const save = vi.fn(),
    go = vi.fn();
  const state: DesignState = {
    design: { zones: [zone], revision: 0 },
    level: 50,
    leader: 'alex',
    records: [],
    picture: { at: 1, buildings: [], stars: [], births: [] },
    counts: {},
    policy: [],
    buildings: ids.map((id, i) => ({
      id,
      typeId: 'habitat-grassland',
      name: '초원 ' + (i + 1),
      x: i,
      y: 3,
    })),
    workshop: {
      land: [{ x: 0, y: 0 }],
      blocked: [],
      roads: [],
      animals: [],
      figures: [],
      previews: [],
      plots: ids.map((id, i) => ({
        id,
        tiles: [{ x: i, y: 3 }],
        plants: [{ kind: 'pond', x: i, y: 3 }],
        habitat: true,
        branch: false,
      })),
      jobs: [{ id: 'road', name: '관람길' }],
    },
  };
  render(<DesignWorkshop {...{ state, feature, zone, save, busy: false, go, reload: vi.fn() }} />);
  return { save, go };
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
it('keeps both walking courses independent and never edits the park on selection', () => {
  const { save, go } = start(43);
  click('긴 길');
  expect(save).not.toHaveBeenCalled();
  click('저장하고 비교');
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: 'workshop',
      zone: 'z',
      value: expect.objectContaining({ first: 'first', last: 'second', feature: 43, slot: 1 }),
    }),
  );
  expect(go).not.toHaveBeenCalled();
  click('관람길 편집 열기');
  expect(go).toHaveBeenCalledWith('roads');
});
it('flips a landscape by source and target without sending a price or ownership grant', () => {
  const { save, go } = start(37);
  fireEvent.click(screen.getByLabelText('좌우 뒤집기'));
  click('저장하고 비교');
  expect(save.mock.calls[0][0].value).toMatchObject({
    source: 'first',
    home: 'second',
    flip: true,
  });
  expect(save.mock.calls[0][0].value).not.toHaveProperty('gold');
  click('초원 꾸미기 열기');
  expect(go).toHaveBeenCalledWith('landscape', 'second');
});
it('blocks empty scheduling and requests quotes only for selected items', () => {
  const { save } = start(36);
  click('저장하고 비교');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'road' } });
  click('저장하고 비교');
  expect(save.mock.calls[0][0].value.jobs).toEqual(['road']);
});
it('counts footprint overlaps at the proposed destination without reserving road tiles', () => {
  const reserved = [
    { x: 7, y: 7 },
    { x: 8, y: 7 },
  ];
  expect(overlapOutline(reserved, 'habitat-grassland', { x: 5, y: 5 })).toBe(1);
  expect(overlapOutline(reserved, 'habitat-grassland', { x: 1, y: 1 })).toBe(0);
});

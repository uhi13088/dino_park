import type { DesignState, DesignZone, GuestProgram } from '@dino-park/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DesignGuest } from './DesignGuest';
afterEach(cleanup);
function show(leader: GuestProgram['kind'], level = 50, program?: GuestProgram) {
  const zone: DesignZone = {
    id: 'isle',
    name: '바닷가',
    buildings: ['grass', 'coast', 'stable'],
    program,
  };
  const state: DesignState = {
    leader,
    level,
    design: { zones: [zone], revision: 0 },
    buildings: zone.buildings.map((id, x) => ({
      x,
      y: 0,
      id,
      typeId: id === 'stable' ? 'test' : 'habitat-grassland',
      name: id,
    })),
    counts: {},
    records: [],
    policy: [38],
    picture: { at: 0, buildings: [], births: [], stars: [] },
    workshop: {
      land: [],
      roads: [],
      blocked: [],
      plots: [],
      animals: [],
      jobs: [],
      figures: [],
      previews: [],
    },
    guest: {
      manual: [],
      cards: [38],
      paused: false,
      races: [],
      wave: 0,
      message: '38번 · 최단 125초',
      rides: [{ id: 'stable', name: '파라', riders: 4, seconds: 32 }],
      homes: ['grass', 'coast'].map((id, n) => ({
        id,
        species: [{ name: '파라', id: 'para' }],
        seats: 10,
        adjacent: [n ? 'grass' : 'coast'],
        fronts: [],
        bowls: [],
        warning: false,
        closed: 12,
        featured: 6,
      })),
    },
  };
  const save = vi.fn(),
    go = vi.fn();
  render(
    <DesignGuest
      state={state}
      zone={zone}
      feature={level}
      save={save}
      reload={vi.fn()}
      go={go}
      busy={false}
    />,
  );
  return { save, go };
}
const pick = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
it('offers only a single quiet round at 25 and sends the chosen exhibit once', () => {
  const { save, go } = show('alex', 25);
  expect(screen.queryByLabelText('운영 방식')).toBeNull();
  expect(screen.queryByLabelText('다음 경유지')).toBeNull();
  pick('첫 전시', 'coast');
  fireEvent.click(screen.getByText('사육사 관리'));
  expect(go).toHaveBeenCalledWith('keeper');
  fireEvent.click(screen.getByText('이 구역에 적용'));
  expect(save).toHaveBeenCalledWith({
    kind: 'program',
    zone: 'isle',
    value: { kind: 'alex', slot: 0, plans: [{ mode: 'quiet', primary: 'coast' }] },
  });
});
it('keeps the current gallery in service when storing a second seating allocation', () => {
  const a = { primary: 'grass', mode: 'wide', share: 50 } as const;
  const { save } = show('mira', 45, { kind: 'mira', slot: 0, plans: [a] });
  fireEvent.click(screen.getByText(/B안 · 편집/));
  pick('운영 방식', 'forest');
  pick('함께 쓸 전시', 'coast');
  pick('첫 전시 · 반대편', '70');
  fireEvent.click(screen.getByText('B안만 저장'));
  expect(save.mock.calls[0][0].value).toMatchObject({
    slot: 0,
    plans: [a, { mode: 'forest', primary: 'grass', secondary: 'coast', share: 70 }],
  });
});
it('shows the actual #38 itinerary warning and stops presenting paid rides in observation', () => {
  const { save, go } = show('mateo');
  expect(screen.getByText(/최단 125초/)).toBeTruthy();
  fireEvent.click(screen.getByText('관람길 보기'));
  expect(go).toHaveBeenCalledWith('roads');
  pick('운영 방식', 'observe');
  expect(screen.queryByText(/최단 125초/)).toBeNull();
  fireEvent.click(screen.getByText('이 구역에 적용'));
  expect(save.mock.calls[0][0].value.plans[0].mode).toBe('observe');
});
it('does not retain an invalid species selection when the featured exhibit changes', () => {
  const { save } = show('sora');
  pick('간판 종', 'para');
  pick('첫 전시', 'coast');
  fireEvent.click(screen.getByText('이 구역에 적용'));
  expect(save.mock.calls[0][0].value.plans[0]).toEqual({ primary: 'coast', mode: 'alternate' });
});

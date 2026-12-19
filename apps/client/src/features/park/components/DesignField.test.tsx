import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { type DesignState, type DesignZone, type FieldProgram } from '@dino-park/shared';
import { DesignField } from './DesignField';
afterEach(cleanup);
function view(leader: 'leo' | 'yujin', protectedGold = 12000, fuel = 8) {
  const program: FieldProgram =
    leader === 'leo'
      ? {
          kind: leader,
          target: 'iguanodon',
          found: 'a',
          missed: 'b',
          reports: [],
          regions: [],
          goal: 'species',
        }
      : { kind: leader, travel: 'shuttle', stops: ['h'] };
  const zone: DesignZone = { id: 'z', name: '초원', buildings: ['h'], program };
  const state: DesignState = {
    design: { zones: [zone], revision: 3 },
    level: 50,
    leader,
    records: [],
    picture: { at: 1, buildings: [], stars: [], births: [] },
    counts: {},
    policy: [1],
    workshop: {
      land: [],
      blocked: [],
      roads: [],
      animals: [],
      figures: [],
      previews: [],
      plots: [],
      jobs: [],
    },
    buildings: [],
    field: {
      funds: {
        balance: 10000,
        available: Math.max(0, 10000 - protectedGold),
        protectedGold,
        committed: 0,
        target: 'DNA 연구소 Lv.8',
        fuel,
      },
      zones: [
        { id: 'z', notes: [], title: '테스트', next: protectedGold <= 9998 ? ['h'] : undefined },
      ],
      stops: [{ id: 'h', name: '초원' }],
      species: [{ id: 'iguanodon', name: '이구아노돈' }],
      scouts: [
        {
          id: 'scout',
          name: '탐험가',
          after: 'active',
          targets: ['iguanodon'],
          routes: [
            { id: 'a', name: 'A', region: 'r', gold: 92, fuel: 5, detail: '12분' },
            { id: 'b', name: 'B', region: 'r', gold: 138, fuel: 0, detail: '13분' },
          ],
        },
      ],
    },
  };
  const go = vi.fn(),
    save = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DesignField
        state={state}
        zone={zone}
        feature={25}
        save={save}
        busy={false}
        go={go}
        reload={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return { go, save };
}
it.each([
  ['leo', '2,138', /준비비 또는 연료 부족/],
  ['yujin', '2,002', /왕복 1회/],
] as const)(
  '%s shows the full reserve gap and routes to policy review without spending',
  (leader, shortage, button) => {
    const { go, save } = view(leader);
    expect(screen.getByText('지금 쓸 수 있는 골드 0')).toBeTruthy();
    expect(screen.getByText(/보호된 금액 12,000골드/)).toBeTruthy();
    expect(screen.getByText(/DNA 연구소 Lv.8/)).toBeTruthy();
    expect(screen.getByText('부족한 금액 ' + shortage + '골드')).toBeTruthy();
    expect((screen.getByRole('button', { name: button }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '보호 목표 확인' }));
    expect(go).toHaveBeenCalledWith('policies');
    expect(save).not.toHaveBeenCalled();
  },
);
it('Yujin can dispatch when exactly two gold are free', () => {
  view('yujin', 9998);
  expect((screen.getByRole('button', { name: /왕복 1회/ }) as HTMLButtonElement).disabled).toBe(
    false,
  );
  expect(screen.getByText('부족한 금액 0골드')).toBeTruthy();
});
it('Leo separates a fuel shortage from the gold reserve', () => {
  view('leo', 8000, 3);
  expect(screen.getByText('부족한 금액 0골드')).toBeTruthy();
  expect(screen.getByText(/연료.*2개 더 필요/)).toBeTruthy();
  expect(
    (screen.getByRole('button', { name: /준비비 또는 연료 부족/ }) as HTMLButtonElement).disabled,
  ).toBe(true);
});

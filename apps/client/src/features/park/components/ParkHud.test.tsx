import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { FirstPlatformAction } from './ParkHud';

it('shows the live first-visitor goal and routes to operations until construction unlocks', () => {
  const actions = { onShowOperations: vi.fn(), onBuild: vi.fn() };
  const { rerender } = render(<FirstPlatformAction {...actions} />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();

  const goal = { current: 3, target: 8, rewarded: false };
  const operations = { firstVisitorsGoal: goal, viewingPlatform: null };
  rerender(<FirstPlatformAction {...actions} operations={operations} />);
  fireEvent.click(screen.getByRole('button', { name: '관람대 잠김 손님 3/8명 · 운영 보기' }));
  expect(actions.onShowOperations).toHaveBeenCalledOnce();
  expect(actions.onBuild).not.toHaveBeenCalled();

  const firstVisitorsGoal = { ...goal, current: goal.target, rewarded: true };
  rerender(<FirstPlatformAction {...actions} operations={{ ...operations, firstVisitorsGoal }} />);
  fireEvent.click(screen.getByRole('button', { name: '관람대 짓기' }));
  expect(actions.onBuild).toHaveBeenCalledOnce();
  expect(actions.onShowOperations).toHaveBeenCalledOnce();

  const viewingPlatform = { id: 'deck', level: 1, status: 'ACTIVE' as const, completesAt: null };
  rerender(
    <FirstPlatformAction {...actions} operations={{ firstVisitorsGoal, viewingPlatform }} />,
  );
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

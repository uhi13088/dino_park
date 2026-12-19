import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { STAFF_JOBS, type ParkStaffTeam } from '@dino-park/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { queryKeys } from '@/api/queries';
import StaffEmployment from './StaffEmployment';

const teams = STAFF_JOBS.map(
  (job, i): ParkStaffTeam => ({
    job,
    label: ['사육사', '미화원', '시설관리원', '수의사', '보안요원'][i],
    revision: i + 10,
    hourlyGold: 4.5,
    prepaidCount: 0,
    staffing: {
      count: 1,
      recommended: 2,
      priority: 30,
      reason: '일손이 부족해요.',
      currentEffect: '현재 효과',
      addEffect: '추가 효과',
      removeEffect: '감축 효과',
    },
  }),
);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function setup(initial?: ParkStaffTeam) {
  const client = new QueryClient();
  const onBack = vi.fn();
  const onClose = vi.fn();
  const view = (entries: ParkStaffTeam[]) => (
    <QueryClientProvider client={client}>
      <StaffEmployment
        teams={entries}
        initialJob={initial?.job}
        parkLevel={20}
        payroll={22.5}
        busy={false}
        onBack={onBack}
        onClose={onClose}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view(initial ? [initial] : teams));
  return { client, onBack, onClose, refresh: (entry: ParkStaffTeam) => rerender(view([entry])) };
}

it.each(teams)(
  'previews the park-wide $label effect and changes only one person per request',
  async (team) => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ ok: true });
    const { client, refresh, onClose, onBack } = setup();
    expect(screen.getByText('총 5명 · 시간당 22.5골드')).toBeVisible();
    expect(screen.getAllByRole('button', { name: /권장/ })).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(team.label) }));
    expect(screen.getByText('현재 1명 · 권장 2명')).toBeVisible();
    expect(screen.getByText('추가 효과')).toBeVisible();
    expect(screen.getByText('감축 효과')).toBeVisible();
    expect(screen.getByText(/시간당 \+4.5골드/)).toBeVisible();
    expect(screen.getByText(/시간당 −4.5골드/)).toBeVisible();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: team.label + ' 1명 고용' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/parks/me/staff', {
        job: team.job,
        targetCount: 2,
        revision: team.revision,
      }),
    );
    refresh({
      ...team,
      staffing: { ...team.staffing, count: 2, addEffect: null },
      revision: team.revision + 1,
    });
    expect(screen.queryByRole('button', { name: /고용/ })).toBeNull();
    const reduce = screen.getByRole('button', { name: team.label + ' 1명 줄이기' });
    await waitFor(() => expect(reduce).toBeEnabled());
    fireEvent.click(reduce);
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/parks/me/staff', {
        job: team.job,
        targetCount: 1,
        revision: team.revision + 1,
      }),
    );
    expect(post).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: '직원 목록으로 돌아가기' }));
    fireEvent.click(screen.getByRole('button', { name: '운영으로 돌아가기' }));
    expect(onBack).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '직원 관리 닫기' }));
    expect(onClose).toHaveBeenCalledOnce();
    client.clear();
  },
);
it('opens the advised job directly and revalidates a stale server preview without retrying', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValue(new Error('직원 수가 달라졌어요.'));
  const { client } = setup({ ...teams[0], prepaidCount: 1 });
  const invalidated = vi.spyOn(client, 'invalidateQueries');
  expect(screen.getByText('사육사 관리')).toBeVisible();
  expect(screen.getByText(/선결제 종료 후 시간당 −4.5골드/)).toBeVisible();
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '사육사 1명 줄이기' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('직원 수가 달라졌어요.');
  expect(post).toHaveBeenCalledOnce();
  expect(invalidated).toHaveBeenCalledWith({ queryKey: queryKeys.parkOperations() });
  client.clear();
});

it('uses the server preview when a prepaid shift will cover the next hire', () => {
  const { client } = setup({
    ...teams[0],
    addDeferred: true,
    staffing: { ...teams[0].staffing, count: 0, removeEffect: null },
  });
  expect(screen.getByText(/선결제 종료 후 시간당 \+4.5골드/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /줄이기/ })).toBeNull();
  client.clear();
});

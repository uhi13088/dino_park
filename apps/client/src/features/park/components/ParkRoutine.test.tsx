import { vi, describe, it, expect } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DinosaurResponse, ResourcesResponse, ScoutExpeditionState } from '@dino-park/shared';
import ParkRoutine, { feedingList, stamp } from './ParkRoutine';
import { api } from '@/api/client';
import { reports } from '../../exploration/components/CollectResults';

const creature = (id: string, hunger: number, t = 100) =>
  ({ id, hunger, isInPark: true, lastFedAt: new Date(t).toISOString() }) as DinosaurResponse;
describe('routine suggestions', () => {
  it('keeps scheduled dinosaurs selected until the player elects to leave them to the keeper', () => {
    const herd = [
      { ...creature('a', 40), nickname: '파라', keeperRound: Date.now() + 3600000 },
      { ...creature('b', 50), nickname: '이구아노돈' },
    ];
    const resources = { facilities: [], feed: { amount: 4 } } as unknown as ResourcesResponse;
    const client = new QueryClient();
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <ParkRoutine herd={herd} resources={resources} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText(/급식 2마리 · 창고 사료 4개 · 사육사 순회 예정 1마리/));
    const para = screen.getByRole('checkbox', { name: /파라 · 허기 40 · 사육사 순회/ });
    expect(para).toBeChecked();
    fireEvent.click(para);
    expect(screen.getByText('급식 1마리 · 창고 사료 4개')).toBeVisible();
    expect(screen.getByRole('button', { name: '사료로 급식 · 1마리' })).toBeEnabled();
    unmount();
    client.clear();
  });
  it('uses several mills only as needed and caps combined harvest at the shared warehouse', async () => {
    const client = new QueryClient();
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValue({ fed: [], gains: [], gold: 0, waiting: 0 });
    const herd = ['a', 'b', 'c'].map((id) => ({
      ...creature(id, 40),
      speciesId: 'parasaurolophus',
    }));
    const resources = {
      feed: { amount: 1, capacity: 3 },
      facilities: ['x', 'y', 'z'].map((id) => ({
        name: '사료 공장',
        building: { id },
        recipe: { material: 'feed' },
        job: { id: 'job-' + id, ready: true, quantity: id === 'x' ? 1 : 4 },
      })),
    } as unknown as ResourcesResponse;
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <ParkRoutine herd={herd} resources={resources} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('button', { name: '2곳 모아 수확' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '사료 2개 수확 후 급식 · 3마리' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/dinosaurs/routine',
        expect.objectContaining({
          kind: 'stock',
          jobs: ['job-x', 'job-y'],
          maxGold: 0,
          targets: ['a:100', 'b:100', 'c:100'],
        }),
      ),
    );
    unmount();
    post.mockRestore();
    client.clear();
  });
  it('respects exclusions, hunger and oldest feed without changing the herd', () => {
    const herd = [
      creature('a', 20),
      creature('b', 60),
      creature('c', 60, 50),
      creature('d', 19),
      { ...creature('e', 80), isRelief: true },
      { ...creature('f', 90), isInPark: false },
    ];
    expect(feedingList(herd).map(stamp)).toEqual(['c:50', 'b:100', 'a:100']);
    expect(feedingList(herd, 'a').map(stamp)).toEqual(['a:100', 'c:50', 'b:100']);
    expect(herd[0].id).toBe('a');
  });
  it('only suggests completed material reports for selected repeat missions', () => {
    const report = (id: string, missionId: string, ms: number, type = 'materials') => ({
      id,
      missionId,
      reward: { type },
      readyAt: new Date(ms).toISOString(),
    });
    const state = {
      serverNow: new Date(100).toISOString(),
      repeatedMaterials: ['clay', 'stone'],
      scouts: [
        {
          assignment: report('future', 'clay', 101),
          readyReports: [
            report('ready', 'clay', 100),
            report('other', 'stone', 10),
            report('first', 'new', 99),
            report('egg', 'clay', 20, 'egg'),
          ],
        },
      ],
    } as unknown as ScoutExpeditionState;
    expect(reports(state)).toEqual(['ready', 'other']);
    expect(reports(state, ['clay'])).toEqual(['ready']);
    expect(reports(state, [])).toEqual([]);
  });
});

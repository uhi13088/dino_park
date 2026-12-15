import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ParkGrowthStage, ParkGuideMissionView } from '@dino-park/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { api, tokenManager } from '@/api/client';
import { queryKeys } from '@/api/queries';
import ParkGuideMissions from './ParkGuideMissions';

const mission: ParkGuideMissionView = {
  id: 'first-guests',
  level: 1,
  title: '파라의 첫 관람객',
  action: '유료 손님 10명을 맞으세요.',
  nextUse: '관람대 공사에 보태세요.',
  reward: { kind: 'gold', amount: 150 },
  status: 'claimable',
  storageBlocked: false,
};
function renderGuide(missions: ParkGuideMissionView[], stage?: ParkGrowthStage) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.spyOn(tokenManager, 'isAuthenticated').mockReturnValue(true);
  vi.spyOn(api, 'get').mockResolvedValue({ missions });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ParkGuideMissions stage={stage} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

afterEach(() => vi.restoreAllMocks());

it('guides a returning park to its current goal while keeping an old supply in the list', async () => {
  const current: ParkGuideMissionView = {
    ...mission,
    id: 'growth-15',
    level: 15,
    title: '변이 조사와 전시 정비',
    status: 'incomplete',
    action: '외곽 온천을 조사하거나 연결된 전시를 운영하세요.',
  };
  const client = renderGuide([mission, current], 15);
  expect(await screen.findByText(current.action)).toBeVisible();
  fireEvent.click(screen.getByText(/미션 목록/));
  expect(screen.getByText('이전에 완료한 미션의 보급이에요.')).toBeVisible();
  expect(screen.getByRole('button', { name: '파라의 첫 관람객 보급 받기' })).toBeEnabled();
  client.clear();
});

it('claims a supply from the guide, refreshes balances and shows how to use it', async () => {
  const next: ParkGuideMissionView = {
    ...mission,
    id: 'first-iguanodon',
    level: 2,
    title: '이구아노돈',
    status: 'incomplete',
  };
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    missions: [{ ...mission, status: 'claimed' }, next],
  });
  const client = renderGuide([mission, next]);
  client.setQueryData(queryKeys.currency(), { gold: 100 });
  fireEvent.click(await screen.findByRole('button', { name: '파라의 첫 관람객 보급 받기' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    '150골드 수령 완료. 관람대 공사에 보태세요.',
  );
  expect(post).toHaveBeenCalledWith('/parks/me/growth/guide/first-guests/claim', {});
  expect(client.getQueryState(queryKeys.currency())?.isInvalidated).toBe(true);
  expect(screen.getByRole('link', { name: '초원 정찰' })).toHaveAttribute(
    'href',
    '/exploration?mission=first-iguanodon-v1',
  );
  expect(screen.queryByRole('button', { name: /보급 받기$/ })).not.toBeInTheDocument();
  client.clear();
});

it('keeps full-vault supplies available while the player claims a different reward', async () => {
  const second: ParkGuideMissionView = {
    ...mission,
    id: 'growth-5',
    title: '전시 준비',
    level: 5,
    reward: { kind: 'stone', amount: 2 },
  };
  const client = renderGuide([{ ...mission, storageBlocked: true }, second]);
  await waitFor(() => expect(screen.getByText('석재 2개')).toBeVisible());
  const summary = screen.getByText(/미수령 보급 2건/);
  fireEvent.click(summary);
  expect(screen.getByText(/금고에 150골드를 받을 자리를/)).toBeVisible();
  expect(screen.getByRole('button', { name: '전시 준비 보급 받기' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '파라의 첫 관람객 보급 받기' })).toBeDisabled();
  client.clear();
});

it('opens marine research and the aquarium directly from the final mission', async () => {
  const client = renderGuide([
    { ...mission, id: 'marine-observation', level: 20, status: 'incomplete' },
  ]);
  expect(await screen.findByRole('link', { name: '해양 생물 사육 연구' })).toHaveAttribute(
    'href',
    '/research?technology=care-marine&level=1',
  );
  expect(screen.getByRole('link', { name: '해양관 보기' })).toHaveAttribute(
    'href',
    '/park?facility=habitat-marine-aquarium',
  );
  client.clear();
});

it('shows the separate report and facility counts for a late mission', async () => {
  const late: ParkGuideMissionView = {
    ...mission,
    id: 'milestone-40',
    level: 40,
    title: '두 지역 또는 두 시설',
    status: 'incomplete',
    progressLabel: '조사 지역 1/2곳 · 강화한 시설 1/2곳',
  };
  const client = renderGuide([late], 40);
  expect(await screen.findByText(late.progressLabel!)).toBeVisible();
  expect(screen.queryByRole('button', { name: /보급 받기$/ })).not.toBeInTheDocument();
  client.clear();
});

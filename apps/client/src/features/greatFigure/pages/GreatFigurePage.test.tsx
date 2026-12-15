import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GreatFigureAllocationRequest, GreatFigurePointBalances } from '@dino-park/shared';
import GreatFigurePage from './GreatFigurePage';

const requests = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: requests,
  tokenManager: { isAuthenticated: () => true },
}));

const locked = {
  id: 'gf-048',
  nameKo: '엘리자베스 우',
  job: 'special',
  rarity: 'legendary',
  recruitCost: 3000,
  pointTrack: 'legacy',
  description: '닥터 진의 스승',
  quote: '',
  isOwned: false,
  isUnlocked: false,
  canRecruit: false,
  unlockRequirement: '시즌 2 화해 완료',
};

const unlocked = {
  id: 'gf-001',
  nameKo: '닥터 진',
  job: 'scientist',
  rarity: 'rare',
  recruitCost: 300,
  pointTrack: 'research',
  description: '파크 연구원',
  quote: '',
  isOwned: false,
  isUnlocked: true,
  canRecruit: true,
  unlockRequirement: '프롤로그 유산 마지막 장면 완료',
};

const builder = {
  ...unlocked,
  id: 'gf-011',
  nameKo: '마르코',
  job: 'architect',
  pointTrack: 'construction',
  description: '공원 설계자',
  unlockRequirement: '설계자의 귀환 장면 완료',
};

let balances: GreatFigurePointBalances;

function walletState() {
  return {
    points: balances.general,
    balances,
    paidVisitors: 1050,
    nextVisitorRewardIn: 50,
    legacyAllocationAvailable: balances.general > 0,
  };
}

beforeEach(() => {
  requests.get.mockReset();
  requests.post.mockReset();
  balances = {
    general: 500,
    research: 350,
    construction: 120,
    management: 0,
    exploration: 0,
    husbandry: 0,
    medical: 0,
    security: 0,
    legacy: 0,
  };
  requests.get.mockImplementation(async (path: string) => {
    if (path === '/great-figures/points') {
      return walletState();
    }
    if (path === '/great-figures/available') {
      return {
        greatFigures: [
          locked,
          { ...unlocked, canRecruit: balances.research >= unlocked.recruitCost },
          { ...builder, canRecruit: balances.construction >= builder.recruitCost },
        ],
      };
    }
    if (path === '/great-figures') return { greatFigures: [], total: 0 };
    throw new Error(`Unexpected GET: ${path}`);
  });
  requests.post.mockImplementation(async (path: string, request?: GreatFigureAllocationRequest) => {
    if (path === '/great-figures/points/allocate' && request) {
      balances = { ...balances, ...request.allocations, general: 0 };
      return walletState();
    }
    balances = { ...balances, research: balances.research - 300 };
    return { greatFigure: {}, points: balances.general, balances, pointTrack: 'research' };
  });
});

function renderCatalogue() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <GreatFigurePage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('위인 도감', () => {
  it('shows locked profiles, their path and GP sources', async () => {
    renderCatalogue();
    expect(await screen.findByRole('button', { name: '기존 공용 GP 500 배분' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'GP 모으는 법' }));
    const guide = screen.getByRole('combobox', { name: '계열별 지급 기준' });
    fireEvent.change(guide, { target: { value: 'legacy' } });
    await waitFor(() => expect(screen.getByText('프롤로그 최초 완료')).toBeVisible());
    expect(screen.getByText('후일담 각각 최초 완료')).toBeVisible();
    fireEvent.change(guide, { target: { value: 'management' } });
    expect(screen.getByText('다음 입장 보상까지 50명')).toBeVisible();
    fireEvent.change(guide, { target: { value: 'research' } });
    expect(screen.getByRole('link', { name: '기술 연구 보기' })).toHaveAttribute(
      'href',
      '/research',
    );
    fireEvent.change(guide, { target: { value: 'construction' } });
    expect(screen.getByRole('link', { name: '건설 메뉴 보기' })).toHaveAttribute(
      'href',
      '/park?panel=build',
    );
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(await screen.findByRole('button', { name: /엘리자베스 우.*조건 미달/ }));
    await waitFor(() => expect(screen.getByText('시즌 2 화해 완료')).toBeVisible());
    expect(screen.getByRole('link', { name: '시즌 기록 보기' })).toHaveAttribute(
      'href',
      '/story?chapter=s2-5',
    );
    expect(screen.getByRole('button', { name: '영입하기' })).toBeDisabled();
    expect(requests.post).not.toHaveBeenCalled();
  });

  it('uses the canonical recruit endpoint and reads the balance again', async () => {
    renderCatalogue();
    const filter = screen.getByRole('combobox', { name: '위인 계열' });
    fireEvent.change(filter, { target: { value: 'research' } });
    await screen.findByText('연구 GP 350');
    fireEvent.click(await screen.findByRole('button', { name: /닥터 진.*영입 가능/ }));
    fireEvent.click(screen.getByRole('button', { name: '영입하기' }));
    await waitFor(() =>
      expect(requests.post).toHaveBeenCalledWith('/great-figures/gf-001/recruit'),
    );
    expect(await screen.findByText('닥터 진 영입을 완료했어요.')).toBeVisible();
    expect(await screen.findByText('연구 GP 50')).toBeVisible();
    expect(screen.getByRole('button', { name: '기존 공용 GP 500 배분' })).toBeVisible();
    fireEvent.change(filter, { target: { value: 'construction' } });
    expect(screen.getByText('건설 GP 120')).toBeVisible();
    const walletReads = requests.get.mock.calls.filter(
      ([path]) => path === '/great-figures/points',
    );
    expect(walletReads).toHaveLength(2);
  });

  it('checks each figure against its own track and shows the remaining points', async () => {
    balances = { ...balances, research: 200, construction: 310 };
    renderCatalogue();
    await screen.findByRole('button', { name: '기존 공용 GP 500 배분' });
    fireEvent.click(await screen.findByRole('button', { name: /닥터 진.*GP 부족/ }));
    expect(screen.getByRole('progressbar', { name: '연구 GP 영입 진행' })).toHaveAttribute(
      'value',
      '200',
    );
    await waitFor(() => expect(screen.getByText(/100 연구 GP 부족/)).toBeVisible());
    expect(screen.getByRole('button', { name: '영입하기' })).toBeDisabled();
    expect(requests.post).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: /마르코.*영입 가능/ }));
    expect(screen.getByRole('progressbar', { name: '건설 GP 영입 진행' })).toHaveAttribute(
      'value',
      '300',
    );
    await waitFor(() => expect(screen.getByText('보유 310 건설 GP')).toBeVisible());
    expect(screen.getByRole('button', { name: '영입하기' })).toBeEnabled();
  });

  it('only submits the full legacy balance to the six new careers and hides the action after success', async () => {
    renderCatalogue();
    fireEvent.click(await screen.findByRole('button', { name: '기존 공용 GP 500 배분' }));
    expect(screen.getAllByRole('spinbutton')).toHaveLength(6);
    expect(screen.queryByRole('spinbutton', { name: '연구 GP' })).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: '건설 GP' })).not.toBeInTheDocument();
    const submit = screen.getByRole('button', { name: '배분 확정' });
    fireEvent.change(screen.getByRole('spinbutton', { name: '경영 GP' }), {
      target: { value: '200' },
    });
    expect(screen.getByText('남은 배분 점수 300 GP')).toBeInTheDocument();
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(requests.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('spinbutton', { name: '탐험 GP' }), {
      target: { value: '300' },
    });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(requests.post).toHaveBeenCalledWith('/great-figures/points/allocate', {
        allocations: { management: 200, exploration: 300 },
      }),
    );
    expect(await screen.findByText('공용 GP를 배분했어요.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /기존 공용 GP/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: '위인 계열' }), {
      target: { value: 'management' },
    });
    expect(screen.getByText('경영 GP 200')).toBeVisible();
  });
});

it('shows experience, actual price and facility selection before charging gold', async () => {
  const get = requests.get.getMockImplementation()!;
  requests.get.mockImplementation(async (path: string) =>
    path === '/great-figures'
      ? {
          greatFigures: [
            {
              ...unlocked,
              figureId: 'gf-001',
              id: 'owned',
              level: 2,
              exp: 120,
              trainingGold: 1800,
              nextLevelExp: 300,
              trainingPreview: '기술 연구 시간 단축 합계 0.5% → 0.6%',
              support: {
                target: 'DNA 연구소',
                held: '연구',
                heldPercent: 0.5,
                assigned: '합성',
                assignedPercent: 3.5,
                cap: 20,
              },
              facilities: [{ id: 'lab1', name: 'DNA 연구소 Lv.2' }],
            },
          ],
          total: 1,
        }
      : get(path),
  );
  renderCatalogue();
  fireEvent.click(await screen.findByText('보유 위인 1명'));
  fireEvent.click(await screen.findByText('닥터 진'));
  await waitFor(() => expect(screen.getByText(/120 \/ 300 XP/)).toBeVisible());
  expect(screen.getByText(/기술 연구 시간 단축 합계/)).toBeVisible();
  expect(screen.getByRole('combobox', { name: '지원할 시설' })).toHaveValue('lab1');
  fireEvent.click(screen.getByRole('button', { name: '배정' }));
  await waitFor(() =>
    expect(requests.post).toHaveBeenCalledWith('/buildings/lab1/assign-figure', {
      greatFigureId: 'owned',
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: '훈련 · 1,800골드' }));
  await waitFor(() =>
    expect(requests.post).toHaveBeenCalledWith('/great-figures/gf-001/levelup', {
      expectedLevel: 2,
    }),
  );
});

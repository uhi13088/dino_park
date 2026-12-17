import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AVIARY_ID, exhibitFacilityPlan, nextAviaryShapes } from '@dino-park/game-data';
import { BuildingStatus } from '@dino-park/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import SecurityCenterPanel from './SecurityCenterPanel';

const mutations = vi.hoisted(() => ({ upgrade: vi.fn(), complete: vi.fn(), gold: 6000 }));

vi.mock('@/api', () => ({
  useUpgradeBuilding: () => ({ mutate: mutations.upgrade, isPending: false }),
  useCompleteBuilding: () => ({ mutate: mutations.complete, isPending: false }),
}));

vi.mock('@/api/queries/resources', () => ({
  useResources: () => ({
    data: {
      gold: mutations.gold,
      inventory: [
        { material: 'wood', amount: 46 },
        { material: 'stone', amount: 91 },
        { material: 'metal', amount: 23 },
      ],
    },
  }),
}));

const center = {
  id: 'center-1',
  typeId: 'operation-security-center',
  level: 1,
  positionX: 2,
  positionY: 3,
  status: BuildingStatus.ACTIVE,
  assignedGreatFigureId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mutations.gold = 6000;
});

it('shows the authoritative upgrade costs and requests the specific level', () => {
  render(<SecurityCenterPanel building={center} onShowResources={vi.fn()} />);
  expect(screen.getByText('6,000골드 · 목재 20개 · 석재 40개 · 2분 30초')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '보안센터 Lv.2 강화' }));
  expect(mutations.upgrade).toHaveBeenCalledWith({ id: center.id, targetLevel: 2 });
});

it('can request security center Lv.5 with the level-specific materials', () => {
  const quote = exhibitFacilityPlan(center.typeId, 5)!;
  mutations.gold = quote.gold;
  render(<SecurityCenterPanel building={{ ...center, level: 4 }} onShowResources={vi.fn()} />);
  expect(screen.getByText(new RegExp(quote.gold.toLocaleString('ko-KR') + '골드'))).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '보안센터 Lv.5 강화' }));
  expect(mutations.upgrade).toHaveBeenCalledWith({ id: center.id, targetLevel: 5 });
});

it('keeps the completed level effective during construction and permits confirmation after the deadline', () => {
  const inProgress = { ...center, level: 2, status: BuildingStatus.UPGRADING };
  const onReturnToGrowth = vi.fn();
  const { rerender } = render(
    <SecurityCenterPanel
      building={{ ...inProgress, completesAt: new Date(Date.now() + 150000).toISOString() }}
      onShowResources={vi.fn()}
      onReturnToGrowth={onReturnToGrowth}
    />,
  );
  expect(screen.getByText('위험 수용량 3점 · 유지비 80골드/시간')).toBeVisible();
  expect(screen.getByRole('button', { name: '완공 확인' })).toBeDisabled();
  rerender(
    <SecurityCenterPanel
      building={{ ...inProgress, completesAt: new Date(Date.now() - 1000).toISOString() }}
      onShowResources={vi.fn()}
      onReturnToGrowth={onReturnToGrowth}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '완공 확인' }));
  expect(mutations.complete).toHaveBeenCalledWith(center.id);
  fireEvent.click(screen.getByRole('button', { name: '성장 목표로 돌아가기' }));
  expect(onReturnToGrowth).toHaveBeenCalledOnce();
});

it('shows the physical stage separately from management and sends the owner to the relevant study', () => {
  const expand = vi.fn();
  const dome = { ...center, typeId: AVIARY_ID, level: 15, habitatTiles: nextAviaryShapes([])[0] };
  render(
    <MemoryRouter>
      <SecurityCenterPanel building={dome} onShowResources={vi.fn()} onExpand={expand} />
    </MemoryRouter>,
  );
  expect(screen.getByText('2단계 · 비행 공간 8점 남음')).toBeVisible();
  expect(screen.getByText(/0\/6마리/)).toBeVisible();
  expect(screen.getByRole('link', { name: '시설 고도화 Lv.2 연구하기' })).toHaveAttribute(
    'href',
    '/research?technology=ops-engineering&level=2',
  );
  fireEvent.click(screen.getByRole('button', { name: /3단계 증축/ }));
  expect(expand).toHaveBeenCalledOnce();
  expect(mutations.upgrade).not.toHaveBeenCalled();
});

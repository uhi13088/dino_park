import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/api/client';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  DinosaurResponse,
  ParkOperationsResponse,
  FirstExpeditionStateResponse,
} from '@dino-park/shared';
import { BuildingStatus, PARK_ADMISSION, PARK_HARBOR } from '@dino-park/shared';
import ParkOperationsPanel from './ParkOperationsPanel';
import ParkExhibitManagement from './ParkExhibitManagement';

const dinosaur: DinosaurResponse = {
  id: 'para',
  speciesId: 'parasaurolophus',
  nickname: '파라',
  level: 1,
  exp: 0,
  happiness: 95,
  hunger: 0,
  intimacy: 10,
  positionX: 9,
  positionY: 9,
  isInPark: true,
};
const operations: ParkOperationsResponse = {
  isOpen: false,
  canOpen: true,
  openingRequirements: [],
  ticketPrice: 3,
  visitorsPerMinute: 12,
  demandPerMinute: 19.5,
  capacity: 12,
  totalVisitors: 0,
  totalAdmissionGold: 0,
  hourlyMaintenance: 95,
  gold: 10000,
  parkLevel: 1,
  firstVisitorsGoal: { current: 0, target: 10, rewarded: false },
  pathTiles: [],
  entrance: { id: 'gate', x: 11, y: 16, width: 4, height: 4, onBoundary: true },
  suggestedEntrance: { x: 11, y: 16 },
  viewingPlatform: null,
};
const harbor: NonNullable<ParkOperationsResponse['harbor']> = {
  openingElapsedSeconds: 0,
  level: 1,
  shipSize: 'small',
  shipCount: 1,
  seatsPerShip: 108,
  roundTripSeconds: 180,
  visitorsPerMinute: 36,
  upgrade: null,
};
const traffic = {
  at: 0,
  voyages: [{ departAt: 0, ship: 0, count: 36, processed: 0, intervalMs: 2000 }],
  visits: [],
  approaching: 36,
  waiting: 0,
  nextTicketAt: 20000,
};
function props(overrides: Partial<ParkOperationsResponse> = {}) {
  return {
    operations: { ...operations, ...overrides },
    dinosaurs: [dinosaur],
    busy: false,
    onOpenChange: vi.fn(),
    onPlaceDinosaur: vi.fn(),
    onCareDinosaur: vi.fn(),
    onMoveEntrance: vi.fn(),
    onBuildPlatform: vi.fn(),
    onCompletePlatform: vi.fn(),
    onShowBuildings: vi.fn(),
  };
}
const activePlatform: NonNullable<ParkOperationsResponse['viewingPlatform']> = {
  id: 'platform',
  level: 2,
  status: 'ACTIVE',
  completesAt: null,
};
const admission: NonNullable<ParkOperationsResponse['admission']> = {
  gatePerMinute: 20,
  exhibitPerMinute: 22,
  exhibitCount: 2,
  bottlenecks: ['demand', 'entrance'],
  entranceResearchCompleted: false,
  exhibitedDinosaurIds: [dinosaur.id],
  exhibits: [],
  platformImpact: {
    buildingId: activePlatform.id,
    fromLevel: 2,
    toLevel: 3,
    exhibitId: 'grassland',
    before: { crowdingPercent: 20, satisfactionPercent: 79 },
    after: { crowdingPercent: 0, satisfactionPercent: 90 },
  },
};
afterEach(() => vi.useRealTimers());

it('shows wages as a share of total upkeep while staff are on payroll', () => {
  const { rerender } = render(
    <ParkOperationsPanel
      {...props({ parkLevel: 10, hourlyMaintenance: 230.5, staffHourlyGold: 9 })}
    />,
  );
  expect(screen.getByText(/유지비 230.5골드\/시간 · 급여 9골드 포함/)).toBeVisible();
  rerender(<ParkOperationsPanel {...props({ parkLevel: 10, staffHourlyGold: 0 })} />);
  expect(screen.queryByText(/급여/)).toBeNull();
});

describe('park recovery opening', () => {
  it('offers free recovery from a blocked park and prevents duplicate clicks while saving', () => {
    const onStartRecovery = vi.fn();
    const recoveryProps = {
      ...props({ canOpen: false, gold: 0, openingRequirements: ['전시할 공룡이 없어요.'] }),
      dinosaurs: [],
      recovery: { status: 'available' as const, canResume: false },
      onStartRecovery,
    };
    const { rerender } = render(<ParkOperationsPanel {...recoveryProps} />);
    const recovery = within(screen.getByRole('region', { name: '복구 개장' }));
    expect(recovery.getByText(/구호 파라로 무료 관람.*은행에서 결제/)).toBeVisible();
    fireEvent.click(recovery.getByRole('button', { name: '구호 파라 받기' }));
    expect(onStartRecovery).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: '파크 개장' })).not.toBeInTheDocument();

    rerender(<ParkOperationsPanel {...recoveryProps} recoveryBusy />);
    expect(recovery.getByRole('button', { name: '구호 파라 받기' })).toBeDisabled();
  });

  it('keeps admission counts visible and only resumes from an eligible normal exhibit', () => {
    const onResumeNormal = vi.fn();
    const onRecoveryAction = vi.fn();
    const recoveryProps = {
      ...props({ isOpen: true, totalVisitors: 21, totalAdmissionGold: 63 }),
      recovery: {
        status: 'active' as const,
        canResume: false,
        resumeReason: '일반 전시를 준비해주세요.',
        action: 'exploration' as const,
      },
      onResumeNormal,
      onRecoveryAction,
    };
    const { rerender } = render(<ParkOperationsPanel {...recoveryProps} />);
    const recovery = within(screen.getByRole('region', { name: '복구 개장' }));
    expect(screen.getByText('복구 개장 중')).toBeVisible();
    expect(screen.getByText('무료 관람')).toBeVisible();
    expect(screen.getByText('21명')).toBeVisible();
    expect(screen.getByText('63골드')).toBeVisible();
    expect(recovery.getByRole('button', { name: '일반 운영 재개' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '파크 휴장' })).not.toBeInTheDocument();
    fireEvent.click(recovery.getByRole('button', { name: '탐험 기지' }));
    expect(onRecoveryAction).toHaveBeenCalledWith('exploration');

    rerender(
      <ParkOperationsPanel
        {...recoveryProps}
        recovery={{ ...recoveryProps.recovery, canResume: true }}
      />,
    );
    fireEvent.click(recovery.getByRole('button', { name: '일반 운영 재개' }));
    expect(onResumeNormal).toHaveBeenCalledOnce();
  });

  it('lets a funded starter with zero gold place the first viewing platform', () => {
    const recoveryProps = props({
      isOpen: true,
      gold: 0,
      firstVisitorsGoal: { current: 10, target: 10, rewarded: true },
    });
    render(
      <ParkOperationsPanel
        {...recoveryProps}
        recovery={{
          status: 'active',
          canResume: false,
          loan: {
            principal: 0,
            repaymentPercent: 20,
            actions: [
              {
                kind: 'building',
                id: PARK_ADMISSION.platformTypeId,
                gold: 1500,
                coveredGold: 1500,
              },
            ],
          },
        }}
      />,
    );
    expect(screen.getByText(/은행 결제 1,500골드/)).toBeVisible();
    const build = screen.getByRole('button', { name: '관람대 짓기' });
    expect(build).toBeEnabled();
    fireEvent.click(build);
    expect(recoveryProps.onBuildPlatform).toHaveBeenCalledOnce();
  });

  it('still shows outstanding principal and the repayment rule during normal operation', () => {
    render(
      <ParkOperationsPanel
        {...props({ isOpen: true })}
        recovery={{
          status: 'unavailable',
          canResume: false,
          loan: { principal: 1600, repaymentPercent: 20, actions: [] },
        }}
      />,
    );
    const loan = within(screen.getByRole('region', { name: '복구 대출' }));
    expect(loan.getByText('복구 대출 잔액 1,600골드')).toBeVisible();
    expect(loan.getByText(/순수익의 20%로 자동 상환/)).toBeVisible();
    expect(screen.queryByText('무료 관람')).not.toBeInTheDocument();
  });
});

describe('first park operation goals', () => {
  it('keeps opening and closing available when only a separate request failed', () => {
    const callbacks = props({ firstVisitorsGoal: { current: 0, target: 8, rewarded: false } });
    const panel = {
      ...callbacks,
      busy: true,
      openBusy: false,
      refreshNotice: <p role="alert">탐험 정보를 갱신하지 못했어요.</p>,
    };
    const { rerender } = render(<ParkOperationsPanel {...panel} />);
    expect(screen.getByText(/첫 손님 0\/8명.*관람대/)).toBeVisible();
    expect(screen.getByRole('alert')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '파크 개장' }));
    expect(callbacks.onOpenChange).toHaveBeenCalledWith(true);
    const opened = { ...callbacks.operations, isOpen: true };
    rerender(<ParkOperationsPanel {...panel} operations={opened} />);
    fireEvent.click(screen.getByRole('button', { name: '파크 휴장' }));
    expect(callbacks.onOpenChange).toHaveBeenCalledWith(false);
    rerender(<ParkOperationsPanel {...panel} operations={opened} openBusy />);
    expect(screen.getByRole('button', { name: '파크 휴장' })).toBeDisabled();
  });

  it('routes an unplaced starter to placement and prevents opening before readiness', () => {
    const callbacks = props({ canOpen: false, openingRequirements: ['공룡을 배치해주세요.'] });
    callbacks.dinosaurs = [{ ...dinosaur, isInPark: false }];
    render(<ParkOperationsPanel {...callbacks} />);
    fireEvent.click(screen.getByRole('button', { name: '공룡 배치하기' }));
    expect(callbacks.onPlaceDinosaur).toHaveBeenCalledWith(callbacks.dinosaurs[0]);
    expect(screen.getByRole('button', { name: '파크 개장' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '관람대 짓기' })).not.toBeInTheDocument();
  });

  it('offers a free entrance move for an existing interior gate', () => {
    const callbacks = props({
      canOpen: false,
      entrance: { ...operations.entrance!, onBoundary: false },
    });
    render(<ParkOperationsPanel {...callbacks} />);
    fireEvent.click(screen.getByRole('button', { name: '입구 옮기기 · 무료' }));
    expect(callbacks.onMoveEntrance).toHaveBeenCalledOnce();
    expect(callbacks.onOpenChange).not.toHaveBeenCalled();
  });

  it('explains how to retry when an older park has no space for its entrance', () => {
    const callbacks = props({ canOpen: false, entrance: null });
    const onRecoverEntrance = vi.fn();
    render(<ParkOperationsPanel {...callbacks} onRecoverEntrance={onRecoverEntrance} />);
    expect(
      screen.getByText('입구를 복구하려면 파크 테두리에 빈 공간이 필요해요.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '입구 다시 찾기 · 무료' }));
    expect(onRecoverEntrance).toHaveBeenCalledOnce();
    expect(callbacks.onMoveEntrance).not.toHaveBeenCalled();
  });

  it('prioritizes the interior entrance when a previously cared-for dinosaur is already full', () => {
    const callbacks = props({
      canOpen: false,
      entrance: { ...operations.entrance!, onBoundary: false },
    });
    callbacks.dinosaurs = [{ ...dinosaur, happiness: 40, hunger: 0, intimacy: 5 }];
    render(<ParkOperationsPanel {...callbacks} />);
    expect(screen.getByRole('button', { name: '입구 옮기기 · 무료' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '공룡 돌보기' })).not.toBeInTheDocument();
  });

  it('follows the first boat, walk and queue before showing a confirmed paid entry', () => {
    const initial = {
      isOpen: true,
      harbor: { ...harbor, traffic },
      occupancy: { current: 0, capacity: 24, visitSeconds: 120 },
    };
    const { rerender } = render(<ParkOperationsPanel {...props(initial)} />);
    const gate = screen.getByRole('group', { name: '정문 현황' });
    expect(gate).toHaveTextContent('이동 중 36명');
    expect(gate).toHaveTextContent('정문 대기 0명');
    expect(screen.getByText(/첫 손님이 배를 타고/)).toBeVisible();
    rerender(
      <ParkOperationsPanel
        {...props({
          ...initial,
          harbor: { ...harbor, traffic: { ...traffic, at: PARK_HARBOR.landingMs } },
        })}
      />,
    );
    expect(screen.getByText(/선착장에서 내려 정문으로 걸어와요/)).toBeVisible();
    const queue = { ...traffic, at: 15000, approaching: 35, waiting: 1 };
    rerender(
      <ParkOperationsPanel {...props({ ...initial, harbor: { ...harbor, traffic: queue } })} />,
    );
    expect(gate).toHaveTextContent('정문 대기 1명');
    expect(gate).toHaveTextContent('파크 안 0 / 24명');
    expect(screen.getByText(/정문에서 입장 차례를 기다려요/)).toBeVisible();
    expect(screen.getByText('첫 손님 맞이 · 0/10명')).toBeVisible();
    rerender(
      <ParkOperationsPanel
        {...props({
          ...initial,
          harbor: { ...harbor, traffic: { ...queue, at: 20000, waiting: 2, approaching: 33 } },
          occupancy: { ...initial.occupancy, current: 1 },
          totalVisitors: 1,
          totalAdmissionGold: 3,
          firstVisitorsGoal: { current: 1, target: 10, rewarded: false },
        })}
      />,
    );
    expect(gate).toHaveTextContent('파크 안 1 / 24명');
    expect(screen.queryByText(/정문에서 입장 차례를 기다려요/)).not.toBeInTheDocument();
    expect(screen.getByText('첫 손님 맞이 · 1/10명')).toBeVisible();
  });

  it('distinguishes a full park from paid admission paused by a full vault', () => {
    const full = {
      isOpen: true,
      viewingPlatform: activePlatform,
      admission,
      harbor: { ...harbor, traffic: { ...traffic, at: 139999, approaching: 0, waiting: 12 } },
      occupancy: { current: 24, capacity: 24, visitSeconds: 120 },
    };
    const { rerender } = render(<ParkOperationsPanel {...props(full)} firstHybridExhibited />);
    const diagnosis = screen.getByRole('region', { name: '입장 진단' });
    expect(diagnosis).toHaveTextContent('정문 대기 12명');
    expect(diagnosis).toHaveTextContent('정원이 찼어요. 자리가 나면 차례로 입장해요.');
    rerender(
      <ParkOperationsPanel
        {...props({ ...full, gold: 25000, goldVault: { capacity: 25000, admissionPaused: true } })}
        firstHybridExhibited
      />,
    );
    expect(diagnosis).toHaveTextContent('금고가 가득 차 유료 입장을 멈췄어요.');
    expect(diagnosis).not.toHaveTextContent('자리가 나면');
  });

  it('waits for actual paid visitors and enough gold before offering construction', () => {
    const callbacks = props({
      isOpen: true,
      totalVisitors: 9,
      totalAdmissionGold: 180,
      firstVisitorsGoal: { current: 9, target: 10, rewarded: false },
    });
    const { rerender } = render(<ParkOperationsPanel {...callbacks} />);
    expect(screen.getByText('첫 손님 맞이 · 9/10명')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '관람대 짓기' })).not.toBeInTheDocument();
    const unlocked = {
      ...callbacks.operations,
      gold: 1499,
      parkLevel: 2,
      firstVisitorsGoal: { current: 10, target: 10, rewarded: true },
    };
    rerender(<ParkOperationsPanel {...callbacks} operations={unlocked} />);
    expect(screen.getByRole('button', { name: '관람대 짓기' })).toBeDisabled();
    rerender(<ParkOperationsPanel {...callbacks} operations={{ ...unlocked, gold: 1500 }} />);
    fireEvent.click(screen.getByRole('button', { name: '관람대 짓기' }));
    expect(callbacks.onBuildPlatform).toHaveBeenCalledOnce();
  });

  it('does not force a waiting reserve dinosaur into the park before building', () => {
    const callbacks = props({ firstVisitorsGoal: { current: 10, target: 10, rewarded: true } });
    callbacks.dinosaurs.push({ ...dinosaur, id: 'reserve', isInPark: false });
    render(<ParkOperationsPanel {...callbacks} />);
    expect(screen.getByRole('button', { name: '관람대 짓기' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '공룡 배치하기' })).not.toBeInTheDocument();
  });

  it('keeps completion disabled until the construction deadline', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));
    const callbacks = props({
      viewingPlatform: {
        id: 'platform',
        level: 1,
        status: 'CONSTRUCTING',
        completesAt: '2026-11-16T12:00:30Z',
      },
    });
    render(<ParkOperationsPanel {...callbacks} />);
    expect(screen.getByRole('button', { name: '완공 확인' })).toBeDisabled();
    act(() => vi.advanceTimersByTime(30000));
    // Timers update the countdown, never award or charge anything locally.
    expect(callbacks.onCompletePlatform).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '완공 확인' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '완공 확인' }));
    expect(callbacks.onCompletePlatform).toHaveBeenCalledWith('platform');
  });

  it('shows a local viewing improvement after the first platform completes', () => {
    const callbacks = props({
      capacity: 32,
      viewingPlatform: { id: 'platform', level: 1, status: 'ACTIVE', completesAt: null },
    });
    render(<ParkOperationsPanel {...callbacks} />);
    expect(screen.getByText('첫 관람대가 완공됐어요')).toBeInTheDocument();
    expect(screen.getByText(/가까운 전시에서 손님들이 편하게/)).toBeInTheDocument();
    expect(screen.getByText(/파크 입장 한도 32명\/분/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '관람대 짓기' })).not.toBeInTheDocument();
  });
  it('continues from the first platform to the first scout dispatch', () => {
    const onExplore = vi.fn();
    const first: FirstExpeditionStateResponse = {
      stage: 'available',
      tutorialStep: 5,
      unlocked: true,
      requirements: [],
      gold: 8400,
      mission: null,
      egg: null,
      dinosaur: null,
      hatchingSlots: { used: 0, total: 1 },
      reusedExisting: false,
    };
    render(
      <ParkOperationsPanel
        {...props({
          viewingPlatform: { id: 'platform', level: 1, status: 'ACTIVE', completesAt: null },
        })}
        firstExpedition={first}
        onExplore={onExplore}
      />,
    );
    expect(screen.getByText(/탐험가를 고용해 파크 뒤 초원에 보내요/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '첫 탐험가 파견' }));
    expect(onExplore).toHaveBeenCalledOnce();
  });

  it('suggests basic production during hatching without automatically claiming the baby', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));
    const onClaimHatch = vi.fn(),
      onShowResources = vi.fn();
    const first: FirstExpeditionStateResponse = {
      stage: 'hatching',
      tutorialStep: 8,
      unlocked: true,
      requirements: [],
      gold: 8000,
      mission: null,
      egg: {
        id: 'egg',
        speciesId: 'iguanodon',
        status: 'hatching',
        completesAt: '2026-11-16T12:01:00Z',
        remainingSeconds: 60,
        dinosaurId: null,
      },
      dinosaur: null,
      hatchingSlots: { used: 1, total: 1 },
      reusedExisting: false,
    };
    render(
      <ParkOperationsPanel
        {...props({
          viewingPlatform: { id: 'platform', level: 1, status: 'ACTIVE', completesAt: null },
        })}
        firstExpedition={first}
        onClaimHatch={onClaimHatch}
        onShowResources={onShowResources}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '자원 시설 보기' }));
    expect(onShowResources).toHaveBeenCalledOnce();
    act(() => vi.advanceTimersByTime(60000));
    expect(onClaimHatch).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '이구아노돈 만나기' })).not.toBeInTheDocument();
  });

  it('places the healthy new dinosaur without a forced extra feeding', () => {
    const callbacks = props({
      viewingPlatform: { id: 'platform', level: 1, status: 'ACTIVE', completesAt: null },
    });
    const baby = {
      ...dinosaur,
      id: 'igua',
      speciesId: 'iguanodon',
      happiness: 100,
      hunger: 0,
      isInPark: false,
    };
    const first: FirstExpeditionStateResponse = {
      stage: 'placement',
      tutorialStep: 9,
      unlocked: true,
      requirements: [],
      gold: 8000,
      mission: null,
      egg: null,
      dinosaur: baby,
      hatchingSlots: { used: 0, total: 1 },
      reusedExisting: false,
    };
    render(<ParkOperationsPanel {...callbacks} firstExpedition={first} />);
    fireEvent.click(screen.getByRole('button', { name: '이구아노돈 배치하기' }));
    expect(callbacks.onPlaceDinosaur).toHaveBeenCalledWith(baby);
    expect(callbacks.onCareDinosaur).not.toHaveBeenCalled();
  });

  it('uses the operations snapshot for both upgrade guidance and effective capacity', () => {
    const first: FirstExpeditionStateResponse = {
      stage: 'complete',
      tutorialStep: 10,
      unlocked: true,
      requirements: [],
      gold: 5000,
      mission: null,
      egg: null,
      dinosaur: { ...dinosaur, id: 'igua', speciesId: 'iguanodon' },
      hatchingSlots: { used: 0, total: 1 },
      reusedExisting: true,
    };
    const { rerender } = render(
      <ParkOperationsPanel
        {...props({
          capacity: 32,
          viewingPlatform: {
            id: 'platform',
            level: 2,
            status: 'UPGRADING',
            completesAt: new Date(Date.now() + 120000).toISOString(),
          },
        })}
        firstExpedition={first}
      />,
    );
    expect(screen.getByRole('heading', { name: /관람대 확장 중/ })).toBeInTheDocument();
    expect(screen.getByText(/파크 입장 한도 32명\/분/)).toBeInTheDocument();
    expect(screen.queryByText(/관람대 확장도 마쳤어요/)).not.toBeInTheDocument();
    rerender(
      <ParkOperationsPanel
        {...props({
          capacity: 32,
          viewingPlatform: { id: 'platform', level: 2, status: 'ACTIVE', completesAt: null },
        })}
        firstExpedition={first}
      />,
    );
    expect(screen.getByText(/관람대 확장도 마쳤어요/)).toBeInTheDocument();
    expect(screen.getByText(/파크 입장 한도 32명\/분/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '이구아노돈이 파크에 왔어요' })).toBeInTheDocument();
  });
});

describe('operating the park after the first hybrid exhibit', () => {
  it('limits admission diagnosis to parks that have opened their first exhibit', () => {
    render(
      <ParkOperationsPanel
        {...props({ isOpen: true, viewingPlatform: activePlatform, admission })}
      />,
    );
    expect(screen.queryByRole('region', { name: '입장 진단' })).not.toBeInTheDocument();
  });

  it('explains tied limits and opens care, entrance research, and the upgrade forecast', () => {
    const onManageDemand = vi.fn();
    const onManageEntrance = vi.fn();
    const onViewPlatformUpgrade = vi.fn();
    const onShowGrowth = vi.fn();
    render(
      <ParkOperationsPanel
        {...props({
          isOpen: true,
          visitorsPerMinute: 20,
          demandPerMinute: 20,
          viewingPlatform: activePlatform,
          admission,
        })}
        firstHybridExhibited
        onManageDemand={onManageDemand}
        onManageEntrance={onManageEntrance}
        onViewPlatformUpgrade={onViewPlatformUpgrade}
        onShowGrowth={onShowGrowth}
      />,
    );
    const diagnosis = screen.getByRole('region', { name: '입장 진단' });
    expect(diagnosis).toHaveTextContent('현재 입장 제한 · 관람 수요 · 입구 처리량');
    expect(diagnosis).toHaveTextContent('전시 구역 수용량22명/분운영 중 2곳');
    expect(diagnosis).toHaveTextContent('관람대 Lv.2 → Lv.3');
    expect(diagnosis).toHaveTextContent('혼잡도 20% → 0%');
    expect(diagnosis).toHaveTextContent('만족도 79% → 90%');
    fireEvent.click(screen.getByRole('button', { name: '전시·돌봄 보기' }));
    fireEvent.click(screen.getByRole('button', { name: '입장 수속 연구 보기' }));
    fireEvent.click(screen.getByRole('button', { name: '관람대 강화 보기' }));
    fireEvent.click(screen.getByRole('button', { name: '성장 목표' }));
    expect(onManageDemand).toHaveBeenCalledOnce();
    expect(onManageEntrance).toHaveBeenCalledOnce();
    expect(onViewPlatformUpgrade).toHaveBeenCalledOnce();
    expect(onShowGrowth).toHaveBeenCalledOnce();
  });

  it('opens exhibit management for the capacity limit and keeps the deck upgrade forecast local', () => {
    const onViewPlatformUpgrade = vi.fn();
    const onManageExhibits = vi.fn();
    render(
      <ParkOperationsPanel
        {...props({
          isOpen: true,
          visitorsPerMinute: 22,
          demandPerMinute: 80.5,
          viewingPlatform: {
            ...activePlatform,
            level: 3,
            status: 'UPGRADING',
            completesAt: new Date(Date.now() + 120000).toISOString(),
          },
          admission: {
            ...admission,
            gatePerMinute: 100,
            bottlenecks: ['exhibit'],
          },
        })}
        firstHybridExhibited
        onViewPlatformUpgrade={onViewPlatformUpgrade}
        onManageExhibits={onManageExhibits}
        platformExhibitName="초원 서식지"
      />,
    );
    const diagnosis = screen.getByRole('region', { name: '입장 진단' });
    expect(diagnosis).toHaveTextContent('현재 입장 제한 · 전시 구역 수용량');
    expect(diagnosis).toHaveTextContent('관람 수요80.5명/분');
    expect(diagnosis).toHaveTextContent('초원 서식지 관람 효과');
    expect(diagnosis).toHaveTextContent('혼잡도 20% → 0%');
    expect(diagnosis).not.toHaveTextContent(/\d+ → \d+명\/분/);
    expect(screen.getByRole('button', { name: '완공 확인' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '관람대 완공 보기' }));
    fireEvent.click(screen.getByRole('button', { name: '전시 구역 관리' }));
    expect(onViewPlatformUpgrade).toHaveBeenCalledOnce();
    expect(onManageExhibits).toHaveBeenCalledOnce();
  });

  it('shows a full vault as paused billing and labels the upgrade estimate for resumed admission', () => {
    const callbacks = props({
      isOpen: true,
      gold: 25_000,
      visitorsPerMinute: 22,
      viewingPlatform: activePlatform,
      admission: {
        ...admission,
        bottlenecks: ['exhibit'],
      },
      goldVault: { capacity: 25_000, admissionPaused: true },
    });
    const onPurchaseResources = vi.fn();
    const { rerender } = render(
      <ParkOperationsPanel
        {...callbacks}
        firstHybridExhibited
        onPurchaseResources={onPurchaseResources}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('금고가 찼어요 · 한도 25,000골드');
    expect(screen.getByRole('status')).toHaveTextContent('유료 입장이 멈췄어요.');
    expect(screen.getByRole('status')).toHaveTextContent(
      '골드를 쓰거나 금고를 강화하면 다시 손님을 받아요.',
    );
    fireEvent.click(
      within(screen.getByRole('status')).getByRole('button', { name: '기본 자원 구매' }),
    );
    expect(onPurchaseResources).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '파크 휴장' })).toBeEnabled();
    const diagnosis = screen.getByRole('region', { name: '입장 진단' });
    expect(diagnosis).toHaveTextContent('재개 시 입장 제한 · 전시 구역 수용량');
    expect(diagnosis).toHaveTextContent('재개 시 예상 입장 22명/분');
    expect(diagnosis).toHaveTextContent('관람 효과 · 입장 재개 시');
    expect(diagnosis).toHaveTextContent('만족도 79% → 90%');

    rerender(
      <ParkOperationsPanel
        {...callbacks}
        operations={{
          ...callbacks.operations,
          gold: 24_980,
          goldVault: { capacity: 25_000, admissionPaused: false },
        }}
        firstHybridExhibited
      />,
    );
    expect(screen.queryByText('금고가 찼어요')).not.toBeInTheDocument();
    expect(diagnosis).toHaveTextContent('현재 입장 제한 · 전시 구역 수용량');
  });

  it('explains an unopened park and leaves the opening requirements accessible', () => {
    const onMoveEntrance = vi.fn();
    const onEditRoads = vi.fn();
    render(
      <ParkOperationsPanel
        {...props({
          canOpen: false,
          openingRequirements: ['입구와 서식지 사이에 방문객 길이 필요해요.'],
          visitorsPerMinute: 0,
          goldVault: { capacity: 25_000, admissionPaused: true },
          viewingPlatform: activePlatform,
          admission: {
            ...admission,
            bottlenecks: [],
            exhibitedDinosaurIds: [],
            platformImpact: {
              ...admission.platformImpact!,
              exhibitId: null,
              before: null,
              after: null,
            },
          },
        })}
        firstHybridExhibited
        onMoveEntrance={onMoveEntrance}
        onEditRoads={onEditRoads}
        onManageDemand={vi.fn()}
        onManageEntrance={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: '파크 개장' })).toHaveAccessibleDescription(
      '입구와 서식지 사이에 방문객 길이 필요해요.',
    );
    expect(screen.getByRole('region', { name: '입장 진단' })).toHaveTextContent('개장 조건');
    expect(screen.getByRole('region', { name: '입장 진단' })).toHaveTextContent('관람길로 연결');
    expect(screen.queryByText(/현재 입장 제한/)).not.toBeInTheDocument();
    expect(screen.queryByText('금고가 찼어요')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '전시·돌봄 보기' })).not.toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole('region', { name: '입장 진단' })).getByRole('button', {
        name: '도로 편집',
      }),
    );
    expect(onEditRoads).toHaveBeenCalledOnce();
    expect(onMoveEntrance).not.toHaveBeenCalled();
  });

  it('explains weak demand and sends care to a hungry dinosaur in the exhibit', () => {
    const iguanodon = {
      ...dinosaur,
      id: 'igua',
      nickname: '이구아노돈',
      speciesId: 'iguanodon',
      hunger: 95,
      happiness: 45,
    };
    const callbacks = props({
      isOpen: true,
      parkLevel: 6,
      demandPerMinute: 10,
      admission: {
        ...admission,
        bottlenecks: ['demand'],
        exhibitedDinosaurIds: [dinosaur.id, iguanodon.id],
      },
    });
    render(
      <ParkOperationsPanel
        {...callbacks}
        firstHybridExhibited
        dinosaurs={[
          dinosaur,
          iguanodon,
          { ...iguanodon, id: 'reserve', hunger: 100, happiness: 0, isInPark: false },
        ]}
      />,
    );
    const diagnosis = within(screen.getByRole('region', { name: '입장 진단' }));
    expect(diagnosis.getByText('이구아노돈의 행복도 45 · 허기 95')).toBeInTheDocument();
    fireEvent.click(diagnosis.getByRole('button', { name: '이구아노돈 돌보기' }));
    expect(callbacks.onCareDinosaur).toHaveBeenCalledWith(iguanodon);
  });

  it('puts the first post-exhibition growth goal and its benefit on the park entry', () => {
    const onShowGrowth = vi.fn();
    render(
      <ParkOperationsPanel
        {...props({ isOpen: true, parkLevel: 5, admission })}
        firstHybridExhibited
        onShowGrowth={onShowGrowth}
      />,
    );
    const action = screen.getByRole('button', { name: 'Lv.6 성장 목표 보기' });
    expect(action).toHaveAccessibleDescription(/전시 확장과 재료 원정/);
    fireEvent.click(action);
    expect(onShowGrowth).toHaveBeenCalledOnce();
  });

  it('shows simultaneous occupancy separately from online and offline admission rates', () => {
    const callbacks = props({
      isOpen: true,
      parkLevel: 10,
      ticketPrice: 3,
      visitorsPerMinute: 22,
      offlineVisitorsPerMinute: 8,
      viewingPlatform: activePlatform,
      admission: { ...admission, bottlenecks: ['exhibit'] },
      occupancy: { current: 44, capacity: 44, visitSeconds: 120 },
    });
    const { rerender } = render(<ParkOperationsPanel {...callbacks} firstHybridExhibited />);
    const diagnosis = screen.getByRole('region', { name: '입장 진단' });
    expect(diagnosis).toHaveTextContent('파크 안 44 / 44명');
    expect(diagnosis).toHaveTextContent('예상 입장 22명/분');
    expect(diagnosis).toHaveTextContent('비접속 예상 8명/분');
    expect(screen.getByText('3골드')).toBeInTheDocument();
    expect(diagnosis).toHaveTextContent('관람 2분');
    expect(diagnosis).toHaveTextContent('관람을 마친 손님이 나가면 다음 손님을 받아요.');

    rerender(
      <ParkOperationsPanel
        {...callbacks}
        operations={{
          ...callbacks.operations,
          occupancy: { current: 40, capacity: 44, visitSeconds: 120 },
        }}
        firstHybridExhibited
      />,
    );
    expect(diagnosis).toHaveTextContent('파크 안 40 / 44명');
    expect(diagnosis).not.toHaveTextContent('관람을 마친 손님이 나가면 다음 손님을 받아요.');
  });

  it('opens the entrance once research is complete and shows the platform ceiling', () => {
    const onManageEntrance = vi.fn();
    render(
      <ParkOperationsPanel
        {...props({
          isOpen: true,
          viewingPlatform: { ...activePlatform, level: 5 },
          admission: {
            ...admission,
            bottlenecks: ['entrance'],
            entranceResearchCompleted: true,
            platformImpact: null,
          },
        })}
        firstHybridExhibited
        onManageEntrance={onManageEntrance}
        onViewPlatformUpgrade={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '입구 관리 보기' }));
    expect(onManageEntrance).toHaveBeenCalledOnce();
    expect(screen.getByText(/관람대는 현재 최고 단계인 Lv.5/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '관람대 강화 보기' })).not.toBeInTheDocument();
  });

  it('shows the main gate before the first hybrid exhibition and opens its detail', () => {
    const onManageEntrance = vi.fn();
    render(
      <ParkOperationsPanel
        {...props({
          isOpen: true,
          parkLevel: 3,
          visitorsPerMinute: 16,
          entrance: {
            ...operations.entrance!,
            level: 1,
            visitorsPerMinute: 16,
            connected: true,
          },
          admission: { ...admission, gatePerMinute: 16, bottlenecks: ['entrance'] },
        })}
        onManageEntrance={onManageEntrance}
      />,
    );
    const diagnosis = within(screen.getByRole('region', { name: '입장 진단' }));
    expect(diagnosis.getByText('정문 Lv.1')).toBeInTheDocument();
    expect(diagnosis.getByText('정문을 강화하면 입구 처리량이 늘어요.')).toBeInTheDocument();
    fireEvent.click(diagnosis.getByRole('button', { name: '입구 관리 보기' }));
    expect(onManageEntrance).toHaveBeenCalledOnce();
  });
});

describe('exhibit management', () => {
  it('shows the live metrics for occupied zones and routes to regular placement', () => {
    const onShowDinosaurs = vi.fn();
    const onBuild = vi.fn();
    render(
      <ParkExhibitManagement
        operations={{
          ...operations,
          parkLevel: 5,
          gold: 6000,
          admission: {
            ...admission,
            exhibits: [
              {
                id: 'grassland',
                dinosaurIds: ['para'],
                crowdingPercent: 25,
                satisfactionPercent: 69,
                carePenaltyPercent: 6,
                careSavingsPerHour: 8.5,
              },
            ],
          },
        }}
        dinosaurs={[dinosaur]}
        buildings={[
          {
            id: 'grassland',
            typeId: 'habitat-grassland',
            level: 1,
            positionX: 8,
            positionY: 8,
            status: BuildingStatus.ACTIVE,
            assignedGreatFigureId: null,
          },
          {
            id: 'forest',
            typeId: 'habitat-forest',
            level: 1,
            positionX: 4,
            positionY: 4,
            status: BuildingStatus.CONSTRUCTING,
            assignedGreatFigureId: null,
          },
        ]}
        onShowDinosaurs={onShowDinosaurs}
        onBuild={onBuild}
      />,
    );
    const habitats = screen.getByRole('list', { name: '보유 서식지' });
    expect(habitats).toHaveTextContent('초원 서식지 (8, 8)파라혼잡도 25% · 만족도 69%');
    expect(habitats).toHaveTextContent('허기·행복도 영향 −6%p · 먹이를 주거나 교감해 보세요.');
    expect(habitats).toHaveTextContent('돌봄으로 유지비 시간당 8.5골드 절약');
    expect(habitats).toHaveTextContent('숲 서식지 (4, 4)건설 중');
    fireEvent.click(screen.getByRole('button', { name: '공룡 배치 관리' }));
    fireEvent.click(screen.getByRole('button', { name: '초원 서식지 건설 위치 선택' }));
    expect(screen.getByRole('button', { name: '숲 서식지 건설 위치 선택' })).toBeDisabled();
    expect(onShowDinosaurs).toHaveBeenCalledOnce();
    expect(onBuild).toHaveBeenCalledWith('habitat-grassland');
  });
});

describe('금고 한도에 도달한 파크의 선택 투자', () => {
  const investment = {
    kind: 'facility' as const,
    id: 'research-dna-lab',
    title: '연구소 Lv.6 강화',
    reason: '관람 동선 연구에 먼저 필요해요.',
    cost: 18000,
    remaining: 25750,
    protected: false,
  };
  const full = () => ({
    ...props({
      parkLevel: 42,
      isOpen: true,
      gold: 43750,
      goldVault: { capacity: 43750, admissionPaused: true },
      admission,
    }),
    firstHybridExhibited: true,
    onInvestment: vi.fn(),
    platformBudget: 43750,
    onViewPlatformUpgrade: vi.fn(),
    investment,
  });
  it('shows one optional estimate and navigates only when clicked', () => {
    const p = full();
    render(<ParkOperationsPanel {...p} />);
    expect(screen.getByText('25,750골드')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '투자 안내 접기' }));
    expect(screen.queryByText('25,750골드')).toBeNull();
    expect(p.onInvestment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '투자 안내' }));
    fireEvent.click(screen.getByRole('button', { name: investment.title + ' 보기' }));
    expect(p.onInvestment).toHaveBeenCalledWith(investment);
  });
  it('prefers measurable congestion relief, preserves selected goals and skips zero benefit', () => {
    const p = full();
    const platformQuote = {
      buildingId: 'platform',
      targetLevel: 3,
      available: true,
      cost: { gold: 5400 },
    };
    const { rerender } = render(<ParkOperationsPanel {...p} platformQuote={platformQuote} />);
    fireEvent.click(screen.getByRole('button', { name: '관람대 Lv.3 강화 보기' }));
    expect(p.onViewPlatformUpgrade).toHaveBeenCalledOnce();
    rerender(<ParkOperationsPanel {...p} investment={undefined} platformQuote={platformQuote} />);
    expect(screen.getByText('관람대 Lv.3 강화 보기')).toBeInTheDocument();
    rerender(
      <ParkOperationsPanel
        {...p}
        investment={undefined}
        platformQuote={platformQuote}
        platformBudget={5300}
      />,
    );
    expect(screen.queryByText('관람대 Lv.3 강화 보기')).toBeNull();
    rerender(
      <ParkOperationsPanel
        {...p}
        investment={{ ...investment, protected: true }}
        platformQuote={platformQuote}
      />,
    );
    expect(screen.getByText(investment.title + ' 보기')).toBeInTheDocument();
    const impact = admission.platformImpact!;
    rerender(
      <ParkOperationsPanel
        {...p}
        operations={{
          ...p.operations,
          admission: { ...admission, platformImpact: { ...impact, before: impact.after } },
        }}
        platformQuote={platformQuote}
      />,
    );
    expect(screen.getByText(investment.title + ' 보기')).toBeInTheDocument();
    expect(p.onInvestment).not.toHaveBeenCalled();
  });
});

it('waits for server advice and lets the player review or dismiss it without hiring', async () => {
  const onShowStaff = vi.fn();
  const staffing = {
    count: 1,
    recommended: 0,
    priority: 35,
    reason: '담당할 공룡이 없어요.',
    currentEffect: '중형 5마리 분량',
    addEffect: null,
    removeEffect: '공룡 돌봄에 영향이 없어요.',
  };
  const staffTeams: NonNullable<ParkOperationsResponse['staffTeams']> = [
    {
      job: 'keeper',
      label: '사육사',
      hourlyGold: 5,
      prepaidCount: 0,
      revision: 4,
      staffing,
    },
    {
      job: 'cleaner',
      label: '미화원',
      hourlyGold: 4,
      prepaidCount: 0,
      revision: 9,
      staffing: {
        ...staffing,
        priority: 90,
        reason: '최근 2시간에 쓰레기가 12개 생겼어요.',
        recommended: 2,
        currentEffect: '120분마다 청소',
        addEffect: '60분마다 청소',
        removeEffect: '청소 중단',
      },
    },
  ];

  const post = vi.spyOn(api, 'post').mockResolvedValue({ ok: true });
  const client = new QueryClient();
  const view = (staffAdvice?: ParkOperationsResponse['staffAdvice'], teams = staffTeams) => (
    <QueryClientProvider client={client}>
      <ParkOperationsPanel
        {...props({ parkLevel: 20, staffTeams: teams, staffAdvice })}
        onShowStaff={onShowStaff}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view());
  const panel = within(screen.getByRole('region', { name: '직원 관리' }));
  expect(panel.queryByText(/전문가/)).toBeNull();
  fireEvent.click(panel.getByRole('button', { name: /직원 관리/ }));
  expect(onShowStaff).toHaveBeenCalledWith();
  rerender(view('keeper'));
  expect(panel.getByText(/사육사 한 명을 줄이는/)).toBeVisible();
  expect(panel.queryByText(/관광 전문가/)).toBeNull();
  rerender(view('cleaner'));
  expect(panel.getByText('관광 전문가')).toBeVisible();
  expect(panel.getByText(/최근 2시간에 쓰레기/)).toBeVisible();
  expect(panel.queryByText(/사육 전문가/)).toBeNull();
  expect(panel.queryByRole('button', { name: /고용/ })).toBeNull();
  fireEvent.click(panel.getByRole('button', { name: '미화원 관리' }));
  expect(onShowStaff).toHaveBeenLastCalledWith('cleaner');
  expect(post).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(panel.getByRole('button', { name: '나중에' })));
  expect(post).toHaveBeenCalledWith('/parks/me/staff/advice/dismiss', { job: 'cleaner' });
  rerender(view(null));
  expect(panel.queryByText(/전문가/)).toBeNull();
  rerender(view(null, []));
  expect(screen.queryByRole('region', { name: '직원 관리' })).toBeNull();
  client.clear();
});

import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParkMidgameGrowthResponse, ParkMidgameGrowthStage } from '@dino-park/shared';
import ParkMidgameGrowthPanel from './ParkMidgameGrowthPanel';

const mocks = vi.hoisted(() => ({
  state: undefined as ParkMidgameGrowthResponse | undefined,
  mutate: vi.fn(),
  eggs: [] as Array<{ speciesId: string }>,
}));

vi.mock('@/api', () => ({
  useHatchingQueue: () => ({ data: { queue: mocks.eggs } }),
}));
vi.mock('@/api/queries/scoutExpedition', () => ({ useScoutExpedition: () => ({}) }));
vi.mock('@/api/queries/parkGrowth', () => ({
  useManageExhibit: () => ({ mutate: vi.fn(), isPending: false }),
  useParkGrowth: () => ({ data: mocks.state, isPending: false, error: null }),
  useParkGrowthAction: () => ({ mutate: mocks.mutate, isPending: false, error: null }),
}));

function setup(stage: ParkMidgameGrowthStage) {
  const onShowOperations = vi.fn();
  const onManageBuilding = vi.fn(),
    onShowConstruction = vi.fn(),
    onManageHabitat = vi.fn(),
    onCareDinosaur = vi.fn();
  const onStageChange = vi.fn();
  render(
    <MemoryRouter>
      <ParkMidgameGrowthPanel
        stage={stage}
        onStageChange={onStageChange}
        onClose={vi.fn()}
        onManageBuilding={onManageBuilding}
        onShowConstruction={onShowConstruction}
        onManageHabitat={onManageHabitat}
        onCareDinosaur={onCareDinosaur}
        onShowOperations={onShowOperations}
      />
    </MemoryRouter>,
  );
  return {
    onShowOperations,
    onStageChange,
    onManageBuilding,
    onShowConstruction,
    onManageHabitat,
    onCareDinosaur,
  };
}

beforeEach(() => {
  mocks.mutate.mockReset();
  mocks.eggs = [];
  mocks.state = {
    stage: 8,
    unlocked: true,
    level: 8,
    exp: 0,
    expForNextLevel: 8000,
    targetLevel: 9,
    choices: { required: 2, claimed: 0, carryoverXp: 0 },
    goals: [
      {
        id: 'facility',
        status: 'incomplete',
        xp: 1600,
        progress: 0,
        target: 1,
        alternatives: [
          {
            kind: 'building',
            typeId: 'research-dna-lab',
            name: 'DNA 연구소',
            level: 4,
            label: 'DNA 연구소 Lv.4',
            status: 'incomplete',
          },
          {
            kind: 'building',
            typeId: 'production-feed-factory',
            name: '사료 공장',
            level: 2,
            label: '사료 공장 Lv.2',
            status: 'unavailable',
          },
        ],
      },
      {
        id: 'research',
        status: 'incomplete',
        xp: 1600,
        progress: 0,
        target: 1,
        alternatives: [
          {
            kind: 'research',
            technologyId: 'exp-field-mapping',
            level: 1,
            label: '현장 지도화 Lv.1',
            status: 'incomplete',
          },
        ],
      },
      {
        id: 'field',
        status: 'claimable',
        xp: 2400,
        progress: 1,
        target: 1,
        alternatives: [
          {
            kind: 'dispatch',
            missionId: 'repeat-rim-survey',
            reward: 'material',
            label: '화석 계곡 조사',
            status: 'complete',
          },
        ],
      },
      {
        id: 'operation',
        status: 'incomplete',
        xp: 2400,
        progress: 0,
        target: 1,
        alternatives: [
          {
            kind: 'connected-exhibits',
            amount: 3,
            progress: 2,
            label: '공룡 전시 3곳을 정문에 연결해 운영',
            status: 'incomplete',
          },
        ],
      },
    ],
  };
});

describe('midgame growth', () => {
  it('links the exact lab and technology, shows receipt progress and claims the intended level', () => {
    const { onShowOperations } = setup(8);
    expect(screen.queryByRole('link', { name: '실험 합성' })).not.toBeInTheDocument();
    const facility = screen.getByRole('article', { name: '시설 준비' });
    expect(within(facility).getByRole('link', { name: '시설 관리' })).toHaveAttribute(
      'href',
      '/research?stage=8&from=growth&facility=research-dna-lab&level=4',
    );
    expect(within(facility).getByText('준비 중')).toBeVisible();
    expect(within(facility).getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: '연구 보기' })).toHaveAttribute(
      'href',
      '/research?stage=8&from=growth&technology=exp-field-mapping&level=1',
    );
    expect(screen.getByText('2 / 3곳')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '전시 운영 보기' }));
    expect(onShowOperations).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '2,400 XP 받기' }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      { kind: 'claim', goalId: 'field', stage: 8 },
      expect.anything(),
    );
  });

  it.each([
    ['needed', '0/1'],
    ['operations', '1/1 · 파크 운영'],
    ['exploration', '1/1 · 탐험 보고서'],
    ['development', '1/1 · 하이브리드 개발'],
  ] as const)('shows the current level achievement %s', (freshAction, text) => {
    if (!mocks.state) throw new Error('missing growth fixture');
    mocks.state = {
      ...mocks.state,
      stage: 20,
      targetLevel: 21,
      level: 20,
      choices: { required: 2, claimed: 1, carryoverXp: 0, freshAction },
    };
    setup(20);
    expect(
      screen.getByText((value) => value.startsWith('이번 레벨의 새 성과 ' + text)),
    ).toBeVisible();
  });

  it('opens both hybrid routes from the current stage without adding a third XP claim', () => {
    const state = mocks.state!;
    state.stage = state.level = 49;
    state.targetLevel = 50;
    state.choices = { required: 2, claimed: 1, carryoverXp: 0, freshAction: 'needed' };
    setup(49);
    const outcome = within(screen.getByRole('region', { name: '이번 레벨의 새 성과' }));
    expect(outcome.getByText('하이브리드 개발')).toBeVisible();
    expect(outcome.getByRole('link', { name: '실험 합성' })).toHaveAttribute(
      'href',
      '/research/hybrids?stage=49&from=growth',
    );
    expect(outcome.getByRole('link', { name: '지정 레시피' })).toHaveAttribute(
      'href',
      '/exploration?stage=49&from=growth&tab=repeat&recipe=ankylodocus',
    );
    expect(screen.getByText('보상 수령 1/2')).toBeVisible();
    expect(outcome.queryByText(/XP 받기/)).not.toBeInTheDocument();
  });

  it.each(['새 하이브리드 개발', '연구자료 첫 재현'])('names the lineage for %s', (action) => {
    const state = mocks.state!;
    state.stage = state.level = 20;
    state.targetLevel = 21;
    const result = `${action} · 이구아노돈 × 트리케라톱스 질주형`;
    state.choices = {
      required: 2,
      claimed: 1,
      carryoverXp: 0,
      freshAction: 'development',
      outcome: { areas: [], target: { hours: 6, guests: 100 }, field: '일반 조사 1건', result },
    };
    setup(20);
    expect(screen.getByText('이번 레벨의 새 성과 1/1 · ' + result)).toBeVisible();
    expect(screen.queryByRole('link', { name: '실험 합성' })).not.toBeInTheDocument();
  });

  it('shows both progress counters while paused and routes to the selected exhibit and animal', () => {
    const state = mocks.state!;
    state.stage = state.level = 20;
    state.targetLevel = 21;
    state.choices = {
      required: 2,
      claimed: 1,
      carryoverXp: 0,
      freshAction: 'needed',
      outcome: {
        areas: [
          {
            id: 'grass',
            name: '파라',
            reason: '',
            visits: 0,
            comfortable: true,
            cared: false,
            feedId: 'para',
          },
        ],
        stable: {
          id: 'grass',
          minutes: 16,
          guests: 57,
          comfortable: 23,
          comfortableMinutes: 6,
          reason: '',
        },
        target: { hours: 6, guests: 100, comfortable: 30, comfortableMinutes: 10 },
        vault: { paused: true, capacity: 43750, gold: 43749 },
        field: '일반 조사 1건',
      },
    };
    const actions = setup(20);
    expect(screen.getByRole('status')).toHaveTextContent('남은 한도 1골드');
    expect(screen.getByText(/쾌적 관람 · 6\/10분 · 23\/30명/)).toBeVisible();
    expect(screen.getByText(/57\/100명/)).toBeVisible();
    for (const name of ['금고 확인', '시설 건설', '급식하러 가기', '서식지 관리'])
      fireEvent.click(screen.getByRole('button', { name }));
    expect(actions.onManageBuilding).toHaveBeenCalledOnce();
    expect(actions.onShowConstruction).toHaveBeenCalledOnce();
    expect(actions.onCareDinosaur).toHaveBeenCalledWith('para');
    expect(actions.onManageHabitat).toHaveBeenCalledWith('grass');
  });

  it('shows the actual service outcome rather than counting an upgrade', () => {
    const state = mocks.state!;
    state.stage = state.level = 20;
    state.targetLevel = 21;
    state.choices = {
      required: 2,
      claimed: 1,
      carryoverXp: 0,
      freshAction: 'operations',
      usedFacility: { typeId: 'amenity-bench', level: 2 },
      outcome: {
        areas: [],
        target: { hours: 6, guests: 100 },
        field: '일반 조사 1건',
        result: '벤치 30명 이용',
      },
    };
    setup(20);
    expect(screen.getByText(/벤치 30명 이용/)).toBeVisible();
  });

  it('sends a known stock egg directly to its hatching row', () => {
    if (!mocks.state) throw new Error('missing growth fixture');
    mocks.state = {
      ...mocks.state,
      stage: 10,
      targetLevel: 11,
      level: 10,
      goals: [
        {
          id: 'field',
          status: 'incomplete',
          xp: 1000,
          progress: 0,
          target: 1,
          alternatives: [
            {
              kind: 'owned',
              speciesId: 'gallimimus',
              label: '갈리미무스 보유',
              status: 'incomplete',
            },
          ],
        },
      ],
    };
    mocks.eggs = [{ speciesId: 'gallimimus' }];
    setup(10);
    expect(screen.getByRole('link', { name: '알 부화 보기' })).toHaveAttribute(
      'href',
      '/exploration?stage=10&from=growth&hatch=gallimimus',
    );
  });

  it('links the Lv.19 vault alternative to its required upgrade rank', () => {
    const state = mocks.state!;
    state.stage = 19;
    state.level = 19;
    state.targetLevel = 20;
    state.goals[0].alternatives = [
      {
        kind: 'building',
        typeId: 'operation-vault',
        level: 3,
        name: '파크 금고',
        label: '파크 금고 Lv.3 완공',
        status: 'incomplete',
      },
    ];
    setup(19);
    expect(screen.getByRole('link', { name: '시설 관리' })).toHaveAttribute(
      'href',
      '/research?stage=19&from=growth&facility=operation-vault&level=3',
    );
  });

  it('offers four equal choices and closes the remaining options after two claims', () => {
    const state = mocks.state!;
    state.choices = { required: 2, claimed: 2, carryoverXp: 0 };
    state.goals[0].status = 'skipped';
    state.goals[1].status = 'claimed';
    state.goals[2].status = 'claimed';
    state.goals[3].status = 'skipped';
    setup(8);

    const goals = screen.getAllByRole('article');
    expect(goals.map((goal) => goal.querySelector('h3')?.textContent)).toEqual([
      '시설 준비',
      '연구 적용',
      '현장 발견',
      '운영 실적',
    ]);
    expect(screen.getByText('보상 수령 2/2')).toBeVisible();
    expect(screen.getByText('시설·연구·현장·운영 중 2개 분야의', { exact: false })).toBeVisible();
    const skipped = screen.getByRole('article', { name: '시설 준비' });
    expect(within(skipped).getByText('이번 단계 보상 제외')).toBeVisible();
    expect(within(skipped).queryByRole('link')).not.toBeInTheDocument();
  });

  it('lets an existing save collect the remaining XP for previously fulfilled goals', () => {
    const state = mocks.state!;
    state.choices = { required: 2, claimed: 2, carryoverXp: 2111 };
    state.goals[3].status = 'claimed';
    setup(8);

    fireEvent.click(screen.getByRole('button', { name: '이전 달성 보상 2,111 XP 받기' }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      { kind: 'claim', goalId: 'carryover', stage: 8 },
      expect.anything(),
    );
  });

  it('takes the Lv.15 player to chapter 4 and keeps earlier stages available', () => {
    if (!mocks.state) throw new Error('missing growth fixture');
    mocks.state = { ...mocks.state, stage: 14, level: 15, targetLevel: 15, goals: [] };
    const { onStageChange } = setup(14);
    expect(screen.getByRole('heading', { name: '파크 Lv.15 달성!' })).toBeVisible();
    expect(screen.getByRole('link', { name: '4장 심연의 비밀' })).toHaveAttribute(
      'href',
      '/story?chapter=chapter-4&stage=14&from=growth',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lv.16 성장 목표' }));
    expect(onStageChange).toHaveBeenCalledWith(15);
    fireEvent.change(screen.getByRole('combobox', { name: '성장 목표 단계' }), {
      target: { value: '8' },
    });
    expect(onStageChange).toHaveBeenCalledWith(8);
  });

  it('links the completed Lv.20 goals directly to the marine project', () => {
    if (!mocks.state) throw new Error('missing growth fixture');
    mocks.state = { ...mocks.state, stage: 19, level: 20, targetLevel: 20, goals: [] };
    setup(19);
    expect(screen.getByRole('heading', { name: '파크 Lv.20 달성!' })).toBeVisible();
    expect(screen.getByRole('link', { name: '4장 해양관 프로젝트' })).toHaveAttribute(
      'href',
      '/story?chapter=chapter-4&stage=19&from=growth',
    );
    expect(screen.getByRole('button', { name: 'Lv.21 성장 목표' })).toBeVisible();
  });

  it('shows report and region progress and routes Lv.49 back from the exploration map', () => {
    mocks.state = {
      ...mocks.state!,
      stage: 49,
      level: 49,
      targetLevel: 50,
      goals: [
        {
          id: 'field',
          status: 'incomplete',
          progress: 0,
          target: 1,
          xp: 110243,
          alternatives: [
            {
              kind: 'survey-reports',
              amount: 41,
              regions: 5,
              progress: 39,
              regionsVisited: 4,
              status: 'incomplete',
              label: '5개 지역 조사 보고서',
            },
          ],
        },
      ],
    };
    setup(49);
    fireEvent.click(screen.getByText(/분야별 조건과 개별 보상/));
    expect(screen.getByText('39 / 41건 · 4 / 5지역')).toBeVisible();
    expect(screen.getByRole('link', { name: '탐험 지도 보기' })).toHaveAttribute(
      'href',
      '/exploration?stage=49&from=growth',
    );
  });
});

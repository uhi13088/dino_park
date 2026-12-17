import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SCOUT_MISSIONS,
  SCOUT_REGIONS,
  freeSurveyOdds,
  getFreeSurveySpot,
} from '@dino-park/game-data';
import type {
  ScoutExpeditionState,
  ScoutDiscoveryRequest,
  ScoutDiscoveryEstimate,
} from '@dino-park/shared';
import ScoutDispatchPanel from './ScoutDispatchPanel';

vi.mock('@/api/queries/parkRecovery', () => ({ useParkRecovery: () => ({}) }));

const mocks = vi.hoisted(() => ({ query: vi.fn(), mutate: vi.fn(), estimate: vi.fn() }));
vi.mock('@/api/queries/scoutExpedition', () => ({
  useScoutExpedition: mocks.query,
  useDiscoveryEstimate: mocks.estimate,
  useScoutAction: () => ({ isPending: false, mutate: mocks.mutate }),
}));

const initial: ScoutExpeditionState = {
  serverNow: '2026-11-22T12:00:00Z',
  gold: 12_000,
  fuel: 30,
  fuelMax: 30,
  diamond: 0,
  scouts: [
    {
      id: 'scout-a',
      name: '정찰대원',
      experience: 0,
      searchLevel: 1,
      mobilityLevel: 1,
      responseLevel: 1,
      assignment: null,
    },
  ],
  hireDiamondCost: null,
  missions: Object.fromEntries(
    SCOUT_MISSIONS.map(({ id }) => [id, { blockedReason: '조사 조건이 필요해요.' }]),
  ),
};

function openMap(
  state: Partial<ScoutExpeditionState> = {},
  requestedMission?: string,
  stage?: string,
  requestedSpot?: string,
  requestedCandidate?: string,
) {
  mocks.query.mockReturnValue({ data: { ...initial, ...state }, dataUpdatedAt: Date.now() });
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ScoutDispatchPanel
        requestedMission={requestedMission}
        requestedSpot={requestedSpot}
        requestedCandidate={requestedCandidate}
        stage={stage}
        growthReturnPath={stage ? `/park?panel=growth&stage=${stage}` : undefined}
      />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('scout dispatch map', () => {
  it('offers to pay once for the next trip while the scout is away', () => {
    const missionId = 'natural-target-plesiosaurus';
    const spotId = 'quiet-bay';
    openMap(
      {
        missions: { [missionId]: {} },
        scouts: [
          {
            ...initial.scouts[0],
            assignment: {
              id: 'active-report',
              spotId: 'park-meadow',
              missionId: 'first-iguanodon-v1',
              readyAt: '2026-11-22T12:05:00Z',
              reward: { type: 'report', title: '초원 보고서' },
            },
          },
        ],
      },
      missionId,
      undefined,
      spotId,
    );
    expect(screen.getByText('준비비를 지금 내면 귀환 직후 출발해요.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '다음 파견 예약' }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      {
        kind: 'reserve',
        request: { scoutId: 'scout-a', spotId, missionId, afterAssignmentId: 'active-report' },
      },
      expect.anything(),
    );
  });

  it('lets the player receive the earlier report during the reserved trip', () => {
    const missionId = 'natural-target-plesiosaurus';
    const spotId = 'quiet-bay';
    const title = SCOUT_MISSIONS.find(({ id }) => id === 'first-iguanodon-v1')!.title;
    openMap(
      {
        missions: { [missionId]: {} },
        scouts: [
          {
            ...initial.scouts[0],
            assignment: {
              id: 'next-report',
              spotId,
              missionId,
              readyAt: '2026-11-22T12:05:00Z',
              reward: { type: 'report', title: '해양 보고서' },
            },
            readyReports: [
              {
                id: 'finished-report',
                spotId: 'park-meadow',
                missionId: 'first-iguanodon-v1',
                readyAt: '2026-11-22T11:50:00Z',
                reward: { type: 'report', title: '초원 보고서' },
              },
            ],
          },
        ],
      },
      missionId,
      undefined,
      spotId,
    );
    fireEvent.click(screen.getByRole('button', { name: `${title} 보고서 수령` }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      { kind: 'claim', id: 'finished-report' },
      expect.anything(),
    );
  });

  it.each([
    ['first-iguanodon-v1', 'park-meadow'],
    ['repeat-rim-survey', 'foothill-fossil-bed'],
    ['natural-target-plesiosaurus', 'quiet-bay'],
  ])('dispatches %s at %s with zero fuel', (missionId, spotId) => {
    const mission = SCOUT_MISSIONS.find(({ id }) => id === missionId)!;
    openMap(
      {
        gold: mission.gold,
        fuel: 0,
        missions: { [missionId]: {} },
        scouts: [{ ...initial.scouts[0], responseLevel: mission.gate?.responseLevel ?? 1 }],
      },
      missionId,
      undefined,
      spotId,
    );
    expect(screen.queryByRole('link', { name: /보급소/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/연료/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '탐험가 파견' }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      { kind: 'dispatch', request: { scoutId: 'scout-a', spotId, missionId } },
      expect.anything(),
    );
  });

  it.each([4, 5])(
    'requires 5 fuel for the same plesiosaur goal in the deep sea at fuel %s',
    (fuel) => {
      const missionId = 'natural-target-plesiosaurus';
      const spotId = 'continental-shelf';
      const mission = SCOUT_MISSIONS.find(({ id }) => id === missionId)!;
      openMap(
        {
          gold: mission.gold,
          fuel,
          missions: { [missionId]: {} },
          scouts: [{ ...initial.scouts[0], responseLevel: mission.gate?.responseLevel ?? 1 }],
        },
        missionId,
        undefined,
        spotId,
      );
      expect(screen.getByText(/골드 · 연료 5/)).toBeVisible();
      expect(screen.getByRole('link', { name: `연료 ${fuel}/30 · 보급소 열기` })).toHaveAttribute(
        'href',
        '/park?panel=resources&tab=fuel&mission=natural-target-plesiosaurus&spot=continental-shelf',
      );
      const dispatch = screen.getByRole('button', { name: '탐험가 파견' });
      if (fuel < 5) {
        expect(dispatch).toBeDisabled();
        expect(screen.getByText('연료가 부족해요.')).toBeVisible();
        return;
      }
      fireEvent.click(dispatch);
      expect(mocks.mutate).toHaveBeenCalledWith(
        { kind: 'dispatch', request: { scoutId: 'scout-a', spotId, missionId } },
        expect.anything(),
      );
    },
  );

  it('shows a ten-fuel cost on a named long-range land mission', () => {
    const missionId = 'mission.mineral-cave.crystal-core.v1';
    openMap(
      {
        fuel: 9,
        missions: { [missionId]: {} },
        scouts: [{ ...initial.scouts[0], responseLevel: 2 }],
      },
      missionId,
      undefined,
      'collapse-crystal',
    );
    expect(screen.getByText(/골드 · 연료 10/)).toBeVisible();
    expect(screen.getByText('연료가 부족해요.')).toBeVisible();
    expect(screen.getByRole('button', { name: '탐험가 파견' })).toBeDisabled();
  });

  it('opens the whole map and returns to the selected region with its eight spots', () => {
    openMap();
    fireEvent.click(screen.getByRole('button', { name: '전체 지도' }));
    expect(document.querySelector('img.scout-terrain')).toHaveAttribute(
      'src',
      '/assets/exploration/maps/overworld.webp',
    );
    const world = screen.getByRole('group', { name: '탐험 지역 지도' });
    expect(within(world).getAllByRole('button')).toHaveLength(10);
    expect(within(world).getByRole('button', { name: '초원' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    fireEvent.click(within(world).getByRole('button', { name: '깊은 바다' }));
    expect(
      within(screen.getByRole('group', { name: '깊은 바다 스팟' })).getAllByRole('button'),
    ).toHaveLength(8);
    expect(screen.getByRole('combobox', { name: '탐험 지역' })).toHaveValue('deep-sea');
    expect(document.querySelector('img.scout-terrain')).toHaveAttribute(
      'src',
      '/assets/exploration/maps/deep-sea.webp',
    );
    expect(screen.getByRole('button', { name: '전체 지도' })).toHaveFocus();
  });

  it('opens the specific locked rank and retains the chosen spot for the return trip', () => {
    const id = 'repeat-rim-survey';
    openMap(
      {
        missions: {
          ...initial.missions,
          [id]: {
            blockedReason: '현장 지도화 Lv.1 연구를 완료하세요.',
            blocker: { kind: 'research', technologyId: 'exp-field-mapping', level: 1 },
          },
        },
      },
      id,
    );
    expect(screen.getByRole('link', { name: '현장 지도화 보기' })).toHaveAttribute(
      'href',
      '/research?mission=repeat-rim-survey&spot=foothill-fossil-bed&technology=exp-field-mapping&level=1',
    );
  });

  it('allows inspecting all eight pins in every region, even when dispatch is locked', () => {
    openMap();
    const regions = screen.getByRole('combobox', { name: '탐험 지역' });
    expect(within(regions).getAllByRole('option')).toHaveLength(10);
    for (const { id, name, spots } of SCOUT_REGIONS) {
      fireEvent.change(regions, { target: { value: id } });
      const pins = within(screen.getByRole('group', { name: `${name} 스팟` })).getAllByRole(
        'button',
      );
      expect(pins).toHaveLength(8);
      fireEvent.click(pins[7]);
      expect(screen.getByRole('heading', { name: spots[7].name })).toBeVisible();
      expect(screen.getByRole('button', { name: '탐험가 파견' })).toBeDisabled();
    }
  });

  it('selects the specific growth destination and starts it without earlier pins', () => {
    const id = 'repeat-rim-survey';
    openMap({ missions: { ...initial.missions, [id]: {} } }, id);
    expect(screen.getByRole('combobox', { name: '탐험 지역' })).toHaveValue('fossil-valley');
    expect(screen.getByRole('heading', { name: '기슭 화석층' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '탐험가 파견' }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      {
        kind: 'dispatch',
        request: { scoutId: 'scout-a', spotId: 'foothill-fossil-bed', missionId: id },
      },
      expect.anything(),
    );
  });

  it('opens the actual assigned spot and allows claiming a due report', () => {
    const mission = SCOUT_MISSIONS.find(({ id }) => id === 'natural-target-ichthyosaurus')!;
    openMap({
      scouts: [
        {
          ...initial.scouts[0],
          assignment: {
            id: 'finished',
            spotId: 'seagrass-forest',
            missionId: mission.id,
            readyAt: '2026-11-22T11:59:00Z',
            reward: mission.reward,
          },
        },
      ],
    });
    expect(screen.getByRole('heading', { name: '해초 숲' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '보고서 수령' }));
    expect(mocks.mutate).toHaveBeenCalledWith({ kind: 'claim', id: 'finished' }, expect.anything());
  });

  it.each([
    ['mission.mineral-cave.basic-stabilizer.v1', '8', true],
    ['mission.mutation-crater.basic-mutation-cell.v1', '14', false],
  ])('marks report %s as growth evidence only for its actual goal', (id, stage, tracked) => {
    const mission = SCOUT_MISSIONS.find((item) => item.id === id)!;
    const spot = SCOUT_REGIONS.flatMap((region) => region.spots).find((item) =>
      item.missionIds.includes(id),
    )!;
    openMap(
      {
        lastReport: {
          id: 'reported',
          spotId: spot.id,
          missionId: id,
          readyAt: initial.serverNow,
          reward: mission.reward,
        },
      },
      id,
      stage,
    );

    expect(screen.getByRole('status').textContent?.includes('성장 목표 반영')).toBe(tracked);
  });
});

const canyon = 'submarine-canyon';
const freeMission = 'discovery:' + canyon;
function showCanyonQuote({ scoutId, spotId, focusSpeciesId }: ScoutDiscoveryRequest) {
  const spot = getFreeSurveySpot(spotId)!;
  const odds = freeSurveyOdds(spotId, 3, 3, [], focusSpeciesId);
  const data: ScoutDiscoveryEstimate = {
    scoutId,
    spotId,
    focusSpeciesId,
    researchLevel: 3,
    canFocus: true,
    gold: spot.gold,
    fuel: spot.fuel,
    seconds: focusSpeciesId ? 5280 : 4200,
    candidates: spot.candidates.map(({ speciesId, weight }, index) => ({
      speciesId,
      baseBasisPoints: weight,
      basisPoints: odds[index],
    })),
  };
  return { data };
}

describe('free discovery surveys', () => {
  const scout = { ...initial.scouts[0], searchLevel: 3 };
  it('shows the common and species unlock conditions separately for a designated target', () => {
    openMap({}, 'gene-target-coelophysis');
    expect(screen.getByText('해금 조건')).toBeVisible();
    expect(screen.getByText('공통 진행 · 첫 스테고케라톱스 수령')).toBeVisible();
    expect(screen.getByText('이 종의 연구 · 일반 육식 원종 조사 Lv.2')).toBeVisible();
    expect(mocks.estimate).not.toHaveBeenCalled();
  });
  it('opens a candidate from the codex, shows the actual estimated rates, and pays for one focused trip', () => {
    mocks.estimate.mockImplementation(showCanyonQuote);
    openMap({ scouts: [scout] }, freeMission, undefined, canyon, 'helicoprion');
    expect(screen.getByRole('heading', { name: '해저 협곡' })).toBeVisible();
    expect(screen.getByRole('button', { name: '자유 조사' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const list = screen.getByRole('list', { name: '자유 조사 발견 후보' });
    const first = within(list).getAllByRole('listitem')[0];
    expect(first).toHaveTextContent('헬리코프리온');
    expect(first).toHaveTextContent('1.5%');
    expect(within(first).getByRole('link', { name: '헬리코프리온 도감' })).toHaveAttribute(
      'href',
      '/dinosaur?species=helicoprion',
    );
    expect(screen.getByText('1시간 10분')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: /집중 추적/ }), {
      target: { value: 'helicoprion' },
    });
    expect(first).toHaveTextContent('10%');
    expect(screen.getByText('1시간 28분')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '자유 조사 파견' }));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.mutate).toHaveBeenCalledWith(
      {
        kind: 'dispatch',
        request: {
          scoutId: scout.id,
          spotId: canyon,
          missionId: freeMission,
          focusSpeciesId: 'helicoprion',
        },
      },
      expect.anything(),
    );
  });
  it('excludes locked candidates from tracking and refuses payment for an empty result', () => {
    const { data } = showCanyonQuote({ scoutId: scout.id, spotId: canyon });
    mocks.estimate.mockReturnValue({
      data: {
        ...data,
        candidates: data.candidates.map((c) => ({
          ...c,
          basisPoints: 0,
          baseBasisPoints: 0,
          blockedReason: '탐색력 Lv.3이 필요해요.',
        })),
      },
    });
    openMap({}, freeMission, undefined, canyon);
    expect(screen.getByText('현재 발견 가능한 종이 없어요.')).toBeVisible();
    expect(screen.queryByRole('combobox', { name: /집중 추적/ })).toBeNull();
    expect(screen.getByRole('button', { name: '자유 조사 파견' })).toBeDisabled();
    expect(screen.getAllByText('0%')).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: '지정 조사' }));
    expect(screen.getByText('틸로사우루스 알 1개')).toBeVisible();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it('books the next survey against the correct active assignment', () => {
    mocks.estimate.mockImplementation(showCanyonQuote);
    openMap({
      scouts: [
        {
          ...scout,
          assignment: {
            id: 'paid',
            spotId: canyon,
            missionId: freeMission,
            readyAt: '2026-11-22T12:05:00Z',
            reward: { type: 'report', title: '자유 조사' },
            discovery: { candidates: [{ speciesId: 'tylosaurus', basisPoints: 10000 }] },
          },
        },
      ],
    });
    expect(screen.getByText('해저 협곡 · 자유 조사')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '다음 파견 예약' }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      {
        kind: 'reserve',
        request: {
          scoutId: scout.id,
          spotId: canyon,
          missionId: freeMission,
          afterAssignmentId: 'paid',
        },
      },
      expect.anything(),
    );
  });
  it('shows the actual awarded egg and links to the hatching queue and species entry', () => {
    openMap({
      lastReport: {
        id: 'paid',
        spotId: canyon,
        missionId: freeMission,
        readyAt: initial.serverNow,
        reward: { type: 'egg', speciesId: 'helicoprion', hatchSeconds: 14400 },
        discovery: {
          focusSpeciesId: 'helicoprion',
          candidates: [{ speciesId: 'helicoprion', basisPoints: 1000 }],
        },
      },
    });
    const report = screen.getByRole('status');
    expect(report).toHaveTextContent('헬리코프리온 알 1개');
    expect(within(report).getByRole('link', { name: '도감' })).toHaveAttribute(
      'href',
      '/dinosaur?species=helicoprion',
    );
    expect(within(report).getByRole('link', { name: '부화 확인' })).toHaveAttribute(
      'href',
      '#expedition-hatching',
    );
  });
  it('locates a new species by its English name and sends training for the selected scout', () => {
    openMap({
      scouts: [
        {
          ...initial.scouts[0],
          training: { targetLevel: 2, labLevel: 5, gold: 2000, seconds: 1800 },
        },
      ],
    });
    fireEvent.click(screen.getByText('공룡 이름으로 스팟 찾기'));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Helicoprion' } });
    expect(screen.getByRole('link', { name: /헬리코프리온 · 깊은 바다/ })).toHaveAttribute(
      'href',
      '/exploration?mission=discovery%3Asubmarine-canyon&spot=submarine-canyon&candidate=helicoprion',
    );
    fireEvent.click(screen.getByText('탐색력 훈련 · Lv.1 → Lv.2'));
    expect(screen.getByText('DNA 연구소 Lv.5 · 2,000골드 · 30분')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '정찰대원 훈련 시작' }));
    expect(mocks.mutate).toHaveBeenCalledWith(
      { kind: 'train', request: { scoutId: scout.id, targetLevel: 2 } },
      expect.anything(),
    );
  });
  it('removes scouts in training from designated dispatch', () => {
    openMap({
      scouts: [
        {
          ...initial.scouts[0],
          training: {
            targetLevel: 2,
            labLevel: 5,
            gold: 2000,
            seconds: 1800,
            endsAt: '2026-11-22T12:30:00Z',
          },
        },
      ],
      missions: { 'first-iguanodon-v1': {} },
    });
    expect(screen.getByRole('button', { name: '탐험가 파견' })).toBeDisabled();
    expect(screen.getByText(/Lv.2 훈련/)).toBeVisible();
  });
});

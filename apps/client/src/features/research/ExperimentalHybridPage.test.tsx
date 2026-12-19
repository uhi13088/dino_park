import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getDinosaurById,
  getExperimentalHybridDesign,
  hybridGuidanceOdds,
} from '@dino-park/game-data';
import {
  DinosaurCategory,
  DinosaurOrigin,
  DinosaurSize,
  MaterialQuality,
  Rarity,
  ResearchMaterial,
  type ExperimentalHybridIdentity,
  type ExperimentalHybridQuote,
  type ExperimentalHybridSelection,
  type ExperimentalHybridState,
} from '@dino-park/shared';
import ExperimentalHybridPage from './ExperimentalHybridPage';

const mock = vi.hoisted(() => ({
  state: vi.fn(),
  quote: vi.fn(),
  action: vi.fn(),
  placement: vi.fn(),
}));
vi.mock('@/api/queries/experimentalHybrid', () => ({
  useExperimentalHybridState: mock.state,
  useExperimentalHybridQuote: mock.quote,
  useExperimentalHybridAction: () => ({ mutate: mock.action, isPending: false }),
}));
vi.mock('@/stores', () => ({
  useAuthStore: (read: (state: { isAuthenticated: boolean; user: { id: string } }) => unknown) =>
    read({ isAuthenticated: true, user: { id: 'hybrid-player' } }),
  useGameStore: (read: (state: { startPlacement: typeof mock.placement }) => unknown) =>
    read({ startPlacement: mock.placement }),
  useUIStore: (read: (state: { closeModal: () => void; closeSidePanel: () => void }) => unknown) =>
    read({ closeModal: () => {}, closeSidePanel: () => {} }),
}));

const lineage: ExperimentalHybridIdentity = {
  species: {
    id: 'hybrid-demo',
    name: 'Experimental hybrid',
    nameKo: '이구아케라스',
    category: DinosaurCategory.HYBRID,
    origin: DinosaurOrigin.HYBRID,
    rarity: Rarity.EPIC,
    size: DinosaurSize.LARGE,
    stats: { baseRevenue: 0, popularity: 45, maintenanceCost: 9, space: 2 },
    habitat: ['grassland'],
    hatchTime: 0,
    unlockCondition: { type: 'dna', value: 'hybrid-demo', description: '실험 합성' },
    description: '이구아노돈과 트리케라톱스의 조합',
  },
  parentSpeciesIds: ['iguanodon', 'triceratops'],
  focus: 'sprint',
  artwork: { idleUrl: '/api/experimental-hybrids/art/hybrid-demo', width: 88 },
};
const mission = 'mission.abandoned-lab.repeat-wall-store-survey.v1';
const initial: ExperimentalHybridState = {
  serverTime: '2026-11-23T12:00:00Z',
  unlocked: true,
  lockReasons: [],
  gold: 8000,
  artEnabled: true,
  parents: [
    {
      id: 'a',
      speciesId: 'iguanodon',
      name: '이구아노돈',
      nameKo: '이구아노돈',
      rarity: Rarity.COMMON,
      happiness: 70,
      hunger: 40,
    },
    {
      id: 'b',
      speciesId: 'triceratops',
      name: '트리케라톱스',
      nameKo: '트리케라톱스',
      rarity: Rarity.UNCOMMON,
      happiness: 65,
      hunger: 32,
    },
  ],
  job: null,
  documents: [],
  archive: { missionId: mission, reportReceived: false, recovered: false },
  market: [],
  pendingProceeds: 0,
};

function owned(speciesId: string) {
  const { name, nameKo, rarity } = getDinosaurById(speciesId)!;
  return { ...initial.parents[0], id: speciesId, speciesId, name, nameKo, rarity };
}

function makeLineage(a: string, b: string): ExperimentalHybridIdentity {
  const { species, parentSpeciesIds, focus } = getExperimentalHybridDesign(
    getDinosaurById(a)!,
    getDinosaurById(b)!,
    'balanced',
    Rarity.EPIC,
    false,
  )!;
  return { species: { ...species, id: 'hybrid-pair' }, parentSpeciesIds, focus, artwork: null };
}

function open(
  overrides: Partial<ExperimentalHybridState> = {},
  tab = '',
  quote: Partial<ExperimentalHybridQuote> = { registered: false },
  investmentKey?: string,
) {
  mock.state.mockReturnValue({ data: { ...initial, ...overrides }, dataUpdatedAt: Date.now() });
  mock.quote.mockImplementation((selection: ExperimentalHybridSelection | null) => ({
    data: selection && {
      selection,
      design: lineage,
      guidance: hybridGuidanceOdds(
        quote.design?.species ?? lineage.species,
        selection.guidance,
        15,
        new Map([['gene-analysis', 3]]),
      ),
      ...quote,
      artReady: false,
      gold: 6000,
      durationSeconds: 7200,
      successChance: 0.5,
      attempt: 1,
      guaranteedAttempt: 5,
      blockers: [],
      reasons: ['부모의 등급에 따라 DNA 샘플 수량이 달라요.'],
      estimatedStats: null,
      ingredients: [
        {
          material: ResearchMaterial.DNA,
          quality: MaterialQuality.MIDDLE,
          amount: 20,
          available: 26,
          failureRefund: selection.stabilizer ? 20 : 16,
          allocations: [
            { quality: MaterialQuality.MIDDLE, amount: 18, failureRefund: 14 },
            { quality: MaterialQuality.HIGH, amount: 2, failureRefund: 1 },
          ],
        },
        ...(selection.guidance
          ? [
              {
                material: ResearchMaterial.MUTATION_CELL,
                quality: selection.guidance.quality,
                amount: 1,
                available: 1,
                failureRefund: selection.stabilizer ? 1 : 0,
                allocations: [],
              },
            ]
          : []),
      ],
    },
    error: null,
    isFetching: false,
  }));
  render(
    <MemoryRouter
      initialEntries={[{ pathname: '/research/hybrids', search: tab, state: { investmentKey } }]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path="/research/hybrids" element={<ExperimentalHybridPage />} />
        <Route path="/park" element={<p>파크</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
});

describe('실험 합성 연구소', () => {
  it('opens the server-named newborn sheet before the model is registered', () => {
    const sheetUrl = lineage.artwork!.idleUrl + '/sheet';
    open({
      job: {
        id: 'born',
        status: 'succeeded',
        readyAt: initial.serverTime,
        dinosaurId: 'baby',
        design: { ...lineage, artwork: { ...lineage.artwork!, sheetUrl } },
        refunds: [],
      },
    });
    expect(screen.getByText('3D 모델 미등록')).toBeVisible();
    const alt = /이구아케라스 정면, 왼쪽, 뒤, 오른쪽 모습/;
    expect(screen.queryByAltText(alt)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '네 방향 시트 보기' }));
    expect(screen.getByAltText(alt)).toHaveAttribute('src', sheetUrl);
    expect(screen.getByRole('link', { name: '원본 시트 새 창에서 보기' })).toHaveAttribute(
      'href',
      sheetUrl,
    );
  });

  it('shows the effective parent and geneticist gains with the guidance cap', () => {
    const design = makeLineage('iguanodon', 'pteranodon');
    open(
      {
        parents: [
          { ...owned('iguanodon'), level: 5 },
          { ...owned('pteranodon'), level: 6 },
        ],
      },
      '',
      {
        design,
        guidance: {
          environment: 'flight',
          quality: MaterialQuality.MIDDLE,
          materialBonus: 10,
          researchBonus: 5,
          labBonus: 5,
          parentBonus: 4,
          figureBonus: 2,
          chance: 76,
        },
      },
      'hybrid:iguanodon:pteranodon:balanced:epic:flight:2',
    );
    expect(screen.getAllByRole('option', { name: /이구아노돈 · Lv\.5/ }).length).toBeGreaterThan(0);
    expect(screen.getByText(/부모 4%p \+ 위인 2%p · 최대 80%/)).toBeVisible();
    expect(screen.getByText(/비행 우세 76% · 육상 우세 24%/)).toBeVisible();
    expect(screen.getByText(/실패해도 두 부모는 남아요/)).toBeVisible();
  });

  it.each([
    ['pteranodon', 'dimorphodon', '익룡', /익룡 돔 Lv.1/],
    ['mosasaurus', 'tylosaurus', '해양 공룡', /해양관 Lv.15/],
  ] as const)(
    'uses two %s relatives without needing any terrestrial parent',
    (left, right, group, facility) => {
      open({ parents: [owned(left), owned(right)] }, '', { design: makeLineage(left, right) });
      const first = screen.getByLabelText('첫 번째 원종');
      expect(within(first).getByRole('group', { name: group })).toBeInTheDocument();
      fireEvent.change(first, { target: { value: left } });
      fireEvent.change(screen.getByLabelText('두 번째 원종'), { target: { value: right } });
      expect(screen.getByText(facility)).toBeVisible();
      expect(screen.queryByLabelText(/환경 적응 유도/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '합성 시작' }));
      expect(mock.action.mock.calls[0][0].request).toMatchObject({ parentIds: [left, right] });
      expect(mock.action.mock.calls[0][0].request).not.toHaveProperty('guidance');
    },
  );

  it('offers both inherited habitats and optional guidance even for a restored mixed recipe', () => {
    const design = makeLineage('quetzalcoatlus', 'ichthyosaurus');
    open(
      {
        parents: [owned('quetzalcoatlus'), owned('ichthyosaurus'), owned('pteranodon')],
        documents: [
          {
            id: design.species.id,
            lineage: design,
            tier: Rarity.EPIC,
            author: '알렉스',
            source: 'market',
            canPublish: false,
            activeListingId: null,
          },
        ],
      },
      '?tab=notes',
      { design, habitats: [] },
    );
    fireEvent.click(screen.getByRole('button', { name: '조합 고르기' }));
    const dome = screen.getByText(/익룡 돔 Lv.15 · 5단계/);
    expect(screen.getByText(/해양관 Lv.1/)).toBeVisible();
    fireEvent.click(dome);
    expect(screen.getByText(/익룡 사육 Lv.1 · 거대종 사육 Lv.3 · 보안 3점/)).toBeVisible();
    expect(screen.getByText(/비행 공간 최소 6점 · 적정 8점/)).toBeVisible();
    const guidance = screen.getByLabelText(/환경 적응 유도/);
    expect(guidance).toHaveValue('');
    expect(screen.queryByText(/스트레스 \+/)).not.toBeInTheDocument();
    fireEvent.change(guidance, { target: { value: 'water-3' } });
    expect(screen.getByText(/안정제를 쓰면 변이세포를 돌려받아요/)).toBeVisible();
    expect(screen.getByText('실패 시 1개 소모')).toBeVisible();
    fireEvent.click(screen.getByLabelText('안정제 1개 사용'));
    expect(screen.getByText('실패 시 0개 소모')).toBeVisible();
    expect(screen.getByText(/합성 성공 시 해양 우세 80% · 비행 우세 20%/)).toBeVisible();
    expect(screen.queryByText(/부모 0%p|위인 0%p/)).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('hybrid:budget:hybrid-player')!).key).toMatch(
      /:water:3$/,
    );
    fireEvent.click(screen.getByRole('button', { name: '합성 시작' }));
    expect(mock.action.mock.calls[0][0].request.guidance).toEqual({
      environment: 'water',
      quality: MaterialQuality.HIGH,
    });
    const marine =
      design.parentSpeciesIds.indexOf('ichthyosaurus') === 0 ? '첫 번째 원종' : '두 번째 원종';
    fireEvent.change(screen.getByLabelText(marine), { target: { value: 'pteranodon' } });
    expect(screen.queryByLabelText(/환경 적응 유도/)).not.toBeInTheDocument();
    expect(mock.quote.mock.lastCall?.[0]).not.toHaveProperty('guidance');
  });

  it('reopens an exact guided investment and permits opting back into a random birth', () => {
    const design = makeLineage('iguanodon', 'pteranodon');
    open(
      { parents: [owned('iguanodon'), owned('pteranodon')] },
      '',
      { design },
      'hybrid:iguanodon:pteranodon:balanced:epic:flight:2',
    );
    const guidance = screen.getByLabelText(/환경 적응 유도/);
    expect(guidance).toHaveValue('flight-2');
    expect(screen.getByText(/합성 성공 시 비행 우세 70% · 육상 우세 30%/)).toBeVisible();
    fireEvent.change(guidance, { target: { value: '' } });
    expect(screen.queryByText(/우세 70%/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '합성 시작' }));
    expect(mock.action.mock.calls[0][0].request).not.toHaveProperty('guidance');
  });

  it('shows individual affinity and extra stress for both choices after birth', () => {
    const design = {
      ...makeLineage('iguanodon', 'ichthyosaurus'),
      affinity: { land: 30, water: 70 },
    };
    open({
      job: {
        id: 'born',
        design,
        status: 'succeeded',
        readyAt: initial.serverTime,
        dinosaurId: 'baby',
        refunds: [],
      },
    });
    expect(screen.getByText(/육식 서식지 .*적응도 30% · 스트레스 \+20/)).toBeVisible();
    expect(screen.getByText(/해양관 .*적응도 70% · 스트레스 \+0/)).toBeVisible();
  });

  it.each([
    [false, /배양이 끝난 레벨에서 이 계통을 처음 받아야 개발 성과.*외형 생성 중에도.*이월되지/],
    [true, /이미 얻은 계통/],
  ] as const)(
    'distinguishes a known recipe from a received lineage (%s)',
    (alreadyDeveloped, hint) => {
      open({}, '?stage=31&from=growth', { registered: true, alreadyDeveloped });
      fireEvent.click(screen.getByRole('link', { name: '부두 야시장' }));
      fireEvent.click(screen.getByRole('link', { name: '실험 합성' }));
      expect(screen.getByRole('link', { name: /성장 목표/ })).toHaveAttribute(
        'href',
        '/park?panel=growth&stage=31',
      );
      fireEvent.change(screen.getByLabelText('첫 번째 원종'), { target: { value: 'a' } });
      fireEvent.change(screen.getByLabelText('두 번째 원종'), { target: { value: 'b' } });
      expect(screen.getByText(hint)).toBeVisible();
      expect(screen.getByRole('button', { name: '합성 시작' })).toBeEnabled();
    },
  );

  it('quotes the two owned individuals including higher-quality allocations and stable start id', () => {
    open();
    fireEvent.change(screen.getByLabelText('첫 번째 원종'), { target: { value: 'a' } });
    expect(
      within(screen.getByLabelText('두 번째 원종')).getByRole('option', { name: /이구아노돈/ }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText('두 번째 원종'), { target: { value: 'b' } });
    fireEvent.change(screen.getByLabelText('성향'), { target: { value: 'sprint' } });
    expect(screen.getByText('실패 시 4개 소모 · 중급 18개 + 상급 2개 사용')).toBeVisible();
    fireEvent.click(screen.getByLabelText('안정제 1개 사용'));
    expect(screen.getByText('실패 시 0개 소모 · 중급 18개 + 상급 2개 사용')).toBeVisible();
    const start = screen.getByRole('button', { name: '합성 시작' });
    fireEvent.click(start);
    fireEvent.click(start);
    expect(mock.action).toHaveBeenCalledTimes(2);
    const request = mock.action.mock.calls[0][0].request;
    expect(request).toEqual({
      parentIds: ['a', 'b'],
      focus: 'sprint',
      tier: Rarity.EPIC,
      stabilizer: true,
      requestId: expect.any(String),
    });
    expect(mock.action.mock.calls[1][0].request.requestId).toBe(request.requestId);
  });

  it('offers claim only once the server marks the experiment ready', () => {
    open({
      job: {
        id: 'job',
        design: lineage,
        status: 'ready',
        readyAt: initial.serverTime,
        dinosaurId: null,
        refunds: [],
      },
    });
    expect(screen.queryByRole('button', { name: '합성 시작' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '합성 결과 수령' }));
    expect(mock.action).toHaveBeenCalledWith({ kind: 'claim', id: 'job' }, expect.any(Object));
  });

  it('opens normal placement and the exact collected codex entry', () => {
    open({
      job: {
        id: 'job',
        design: lineage,
        status: 'succeeded',
        readyAt: initial.serverTime,
        dinosaurId: 'baby',
        stats: { appeal: 38, speed: 75, stamina: 48, aggression: 26 },
        refunds: [],
      },
    });
    expect(screen.getByRole('link', { name: '도감 보기' })).toHaveAttribute(
      'href',
      '/dinosaur?species=hybrid-demo',
    );
    expect(screen.getByText(/매력도 38 · 속도 75/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '파크에 배치' }));
    expect(mock.placement).toHaveBeenCalledWith({
      type: 'dinosaur',
      id: 'baby',
      speciesId: 'hybrid-demo',
    });
    expect(screen.getByText('파크')).toBeVisible();
  });

  it('reopens a failed recipe without spending again or starting a survey', () => {
    open({
      job: {
        id: 'failed',
        design: lineage,
        status: 'failed',
        readyAt: initial.serverTime,
        dinosaurId: null,
        refunds: [{ material: ResearchMaterial.DNA, quality: MaterialQuality.MIDDLE, amount: 16 }],
      },
    });
    fireEvent.click(screen.getByRole('button', { name: '이 조합의 부족분 확인' }));
    expect(screen.getByLabelText('첫 번째 원종')).toHaveValue('a');
    expect(screen.getByLabelText('두 번째 원종')).toHaveValue('b');
    expect(mock.action).not.toHaveBeenCalled();
  });

  it('routes to the exact ruin and returns the claimed record to the research notebook', () => {
    open({}, '?tab=notes');
    expect(screen.getByRole('link', { name: '외벽 보관동으로' })).toHaveAttribute(
      'href',
      `/exploration?mission=${mission}&spot=wall-store&returnTo=hybrid-notebook`,
    );
    cleanup();
    open({ archive: { ...initial.archive, reportReceived: true } }, '?tab=notes');
    fireEvent.click(screen.getByRole('button', { name: '조합법 복원' }));
    expect(mock.action).toHaveBeenCalledWith({ kind: 'recover' }, expect.any(Object));
  });

  it('allows the actual owner to list the document and another park to buy a listing', () => {
    open(
      {
        documents: [
          {
            id: lineage.species.id,
            lineage,
            tier: Rarity.EPIC,
            author: '기록자',
            source: 'discovered',
            canPublish: true,
            activeListingId: null,
          },
        ],
        market: [
          {
            id: 'listed',
            lineage,
            tier: Rarity.EPIC,
            seller: '다른 파크',
            price: 2700,
            mine: false,
            registered: false,
          },
        ],
      },
      '?tab=market',
    );
    fireEvent.change(screen.getByLabelText('판매가 (골드)'), { target: { value: '3500' } });
    fireEvent.click(screen.getByRole('button', { name: '문서 판매 등록' }));
    expect(mock.action).toHaveBeenCalledWith(
      {
        kind: 'list',
        request: { lineageId: 'hybrid-demo', price: 3500, requestId: expect.any(String) },
      },
      expect.any(Object),
    );
    const materialCost = screen.getByText(/중급 DNA 샘플 20개 · 중급 합성 촉매 1개/);
    expect(materialCost).not.toBeVisible();
    fireEvent.click(screen.getByText('조합법 보기'));
    expect(materialCost).toBeVisible();
    expect(screen.getByText('기본 재현 비용 · 4,000골드 · 1시간')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '2,700골드에 구매' }));
    expect(mock.action).toHaveBeenCalledWith({ kind: 'buy', id: 'listed' }, expect.any(Object));
  });

  it('shows uncollected market proceeds and starts an explicit vault transfer', () => {
    open({ pendingProceeds: 2400 }, '?tab=market');
    expect(screen.getByRole('heading', { name: '받을 판매 대금 · 2,400골드' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '판매 대금 수령' }));
    expect(mock.action).toHaveBeenCalledWith({ kind: 'collect' }, expect.any(Object));
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { getChapterById } from '@dino-park/game-data';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StoryPage from './StoryPage';

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  advance: vi.fn(),
  personal: vi.fn(),
  personalAction: vi.fn(),
  readArchive: vi.fn(),
  firstSynthesis: vi.fn(),
}));

vi.mock('@/stores', () => ({
  useAuthStore: (select: (state: { isAuthenticated: boolean }) => boolean) =>
    select({ isAuthenticated: true }),
}));
vi.mock('@/api/queries', () => ({
  useStoryChapters: () => ({
    isPending: false,
    data: [
      {
        chapter: { id: 'chapter-1', order: 1, titleKo: '새로운 시작', totalScenes: 3 },
        isUnlocked: true,
        isStarted: true,
        isCompleted: false,
      },
      {
        chapter: { id: 'chapter-3', order: 3, titleKo: '첫 실험', totalScenes: 6 },
        isUnlocked: true,
        isStarted: true,
        isCompleted: false,
        completedScenes: 5,
      },
      {
        chapter: { id: 'chapter-4', order: 4, titleKo: '심연의 비밀', totalScenes: 5 },
        isUnlocked: true,
        isStarted: true,
        isCompleted: false,
        completedScenes: 1,
      },
      {
        chapter: { id: 'chapter-5', order: 5, titleKo: '파크의 위기', totalScenes: 5 },
        isUnlocked: false,
        isStarted: false,
        isCompleted: false,
        unlockRequirement: '심연의 비밀을 먼저 마쳐주세요.',
      },
    ],
  }),
  useStartChapter: () => ({ mutateAsync: mocks.start, isPending: false }),
  useAdvanceScene: () => ({ mutateAsync: mocks.advance, isPending: false }),
  usePersonalStories: mocks.personal,
  usePersonalStoryAction: () => ({ mutate: mocks.personalAction, isPending: false }),
}));
vi.mock('@/api/client', () => ({ api: { get: mocks.readArchive } }));
vi.mock('@/api/queries/hybridMilestone', () => ({ useFirstSynthesis: mocks.firstSynthesis }));

const glacierEntry = {
  id: 's3-1',
  titleKo: '이상 기온',
  group: 'season',
  season: 3,
  isUnlocked: true,
  isStarted: true,
  isCompleted: false,
};

beforeEach(() => {
  mocks.start.mockReset();
  mocks.advance.mockReset();
  mocks.personal.mockReset();
  mocks.personalAction.mockReset();
  mocks.readArchive.mockReset();
  mocks.firstSynthesis.mockReset().mockReturnValue({});
  mocks.personal.mockReturnValue({
    data: {
      stories: [glacierEntry],
      glacier: {
        assignment: { id: 'glacier-1', ready: true },
        scouts: [],
        reportClaimed: false,
      },
      legacyExhibit: { selectedId: null, options: [] },
    },
  });
});

describe('story handoff', () => {
  it.each([
    ['admission', 0, '파크 운영 보기', '/park?returnChapter=chapter-1&panel=operations'],
    ['platform', 0, '관람대 확인하기', '/park?returnChapter=chapter-1&panel=operations'],
    [
      'scout',
      1,
      '초원 조사하기',
      '/exploration?returnChapter=chapter-1&mission=first-iguanodon-v1',
    ],
    ['hatch', 1, '첫 알 확인하기', '/exploration?returnChapter=chapter-1&hatch=iguanodon'],
    ['place', 1, '파크 운영 보기', '/park?returnChapter=chapter-1&panel=operations'],
  ] as const)(
    'opens the real task for %s without advancing a blocked scene',
    async (firstStep, sceneIndex, label, href) => {
      mocks.start.mockResolvedValue({
        currentScene: getChapterById('chapter-1')!.scenes[sceneIndex],
        requirement: { message: '다음 목표', firstStep, missionId: 'first-iguanodon-v1' },
      });
      const { container } = render(
        <MemoryRouter initialEntries={['/story?chapter=chapter-1']}>
          <StoryPage />
        </MemoryRouter>,
      );
      await screen.findByRole('region', { name: '1장 새로운 시작' });
      const jump = screen.queryByRole('button', { name: '대사 넘기기' });
      if (jump) fireEvent.click(jump);
      expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', href);
      if (sceneIndex === 1) {
        expect(container.querySelector('img')?.src).toContain(
          firstStep === 'scout'
            ? 'jin-and-para.webp'
            : firstStep === 'place'
              ? 'hatchling.webp'
              : 'nest.webp',
        );
      }
      expect(mocks.advance).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: '목록' }));
      expect(screen.getByRole('button', { name: /1장 새로운 시작/ })).toBeEnabled();
      expect(mocks.start).toHaveBeenCalledTimes(1);
    },
  );

  it('sends chapter 3 players with a missing first result to restoration', async () => {
    mocks.firstSynthesis.mockReturnValue({
      data: { firstExhibition: 'needs-restore', job: { exhibitedAt: null } },
    });
    mocks.start.mockResolvedValue({
      currentScene: {
        id: 'ch3-scene-6',
        title: '첫 전시',
        dialogues: [{ speaker: 'jin', text: '첫 전시를 준비해요.' }],
      },
    });
    render(
      <MemoryRouter initialEntries={['/story?chapter=chapter-3']}>
        <StoryPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /3장 첫 실험/ }));
    await screen.findByRole('heading', { name: '첫 전시' });
    const reveal = screen.queryByRole('button', { name: '대사 전체 보기' });
    if (reveal) fireEvent.click(reveal);
    expect(await screen.findByRole('link', { name: '첫 영웅 복원' })).toHaveAttribute(
      'href',
      '/exploration?tab=synthesis&returnChapter=chapter-3',
    );
    expect(screen.queryByRole('button', { name: '다음 장면' })).not.toBeInTheDocument();
  });

  it('reads locked scene dialogue, links the gate, checks it again and advances the exact scene', async () => {
    const currentScene = {
      id: 'ch4-scene-2',
      title: '해양관 프로젝트',
      dialogues: [{ speaker: 'olivia', text: '해양관을 준비해요.' }],
    };
    mocks.start
      .mockResolvedValueOnce({
        currentScene,
        requirement: {
          kind: 'research',
          technologyId: 'care-marine',
          level: 1,
          message: '해양 생물 관리 Lv.1 연구를 완료하세요.',
        },
      })
      .mockResolvedValueOnce({ currentScene });
    mocks.advance.mockResolvedValue({ currentScene: null, isChapterComplete: true, rewards: [] });
    render(
      <MemoryRouter initialEntries={['/story?chapter=chapter-4&stage=14&from=growth']}>
        <StoryPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: '← 성장 목표' })).toHaveAttribute(
      'href',
      '/park?panel=growth&stage=14',
    );
    expect(screen.getByRole('button', { name: /5장 파크의 위기/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /4장 심연의 비밀/ }));
    expect(await screen.findByRole('heading', { name: '해양관 프로젝트' })).toBeVisible();
    const reveal = screen.queryByRole('button', { name: '대사 전체 보기' });
    if (reveal) fireEvent.click(reveal);
    expect(await screen.findByRole('link', { name: '연구 보기' })).toHaveAttribute(
      'href',
      '/research?returnChapter=chapter-4&stage=14&technology=care-marine&level=1',
    );
    expect(screen.queryByRole('button', { name: '다음 장면' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '조건 다시 확인' }));
    fireEvent.click(await screen.findByRole('button', { name: '다음 장면' }));
    expect(mocks.advance).toHaveBeenCalledWith({
      chapterId: 'chapter-4',
      sceneId: 'ch4-scene-2',
      choiceId: undefined,
    });
    await waitFor(() => {
      expect(screen.getByText('심연의 비밀 이야기를 마쳤어요.')).toBeVisible();
    });
  });

  it('shows the aquarium price and waits for the first paid observation after construction', async () => {
    const currentScene = {
      id: 'ch4-scene-2',
      title: '해양관 프로젝트',
      dialogues: [{ speaker: 'natalie', text: '첫 해양 관람을 준비해요.' }],
    };
    mocks.start
      .mockResolvedValueOnce({
        currentScene,
        requirement: {
          kind: 'facility',
          facilityId: 'habitat-marine-aquarium',
          level: 1,
          message: '파크 Lv.20에서 해양관을 완공하세요. 건설비 50,000골드.',
        },
      })
      .mockResolvedValueOnce({
        currentScene,
        requirement: {
          kind: 'operations',
          message: '해양관의 첫 유료 관람을 받으세요.',
        },
      });
    render(
      <MemoryRouter initialEntries={['/story?chapter=chapter-4']}>
        <StoryPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /4장 심연의 비밀/ }));
    await screen.findByRole('heading', { name: '해양관 프로젝트' });
    const reveal = screen.queryByRole('button', { name: '대사 전체 보기' });
    if (reveal) fireEvent.click(reveal);
    expect(screen.getByText(/건설비 50,000골드/)).toBeVisible();
    expect(screen.getByRole('link', { name: '시설 관리' })).toHaveAttribute(
      'href',
      '/park?returnChapter=chapter-4&facility=habitat-marine-aquarium',
    );
    fireEvent.click(screen.getByRole('button', { name: '조건 다시 확인' }));
    expect(await screen.findByRole('link', { name: '파크 운영 보기' })).toHaveAttribute(
      'href',
      '/park?returnChapter=chapter-4&panel=operations',
    );
    expect(screen.getByText('해양관의 첫 유료 관람을 받으세요.')).toBeVisible();
    expect(screen.queryByRole('button', { name: '다음 장면' })).not.toBeInTheDocument();
    expect(mocks.advance).not.toHaveBeenCalled();
  });

  it('returns from the cliff story gate to a claimable glacier report', async () => {
    mocks.start.mockResolvedValue({
      currentScene: {
        id: 's3-glacier',
        title: '이상 기온',
        dialogues: [{ speaker: 'daniel', text: '보고서를 확인해요.' }],
      },
      requirement: {
        kind: 'exploration',
        missionId: 'story.glacier-cave.v1',
        message: '빙하 동굴 조사 보고서를 받으세요.',
      },
    });
    render(
      <MemoryRouter initialEntries={['/story?chapter=s3-1']}>
        <StoryPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: '시즌 기록' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: /이상 기온.*이어 보기/ }));
    expect(await screen.findByRole('heading', { name: '이상 기온' })).toBeVisible();
    const reveal = screen.queryByRole('button', { name: '대사 전체 보기' });
    if (reveal) fireEvent.click(reveal);
    fireEvent.click(await screen.findByRole('link', { name: '빙하 동굴 파견 보기' }));
    fireEvent.click(await screen.findByRole('button', { name: '보고서 받기' }));
    expect(mocks.personalAction).toHaveBeenCalledWith({
      route: 'glacier/claim',
      assignmentId: 'glacier-1',
    });
  });

  it('reopens a completed personal story without advancing server progress', async () => {
    mocks.personal.mockReturnValue({
      data: {
        ...mocks.personal().data,
        stories: [{ ...glacierEntry, isCompleted: true }],
      },
    });
    mocks.readArchive.mockResolvedValue({
      chapter: {
        scenes: [
          {
            id: 'archived',
            title: '조사 기록',
            dialogues: [{ speaker: 'jin', text: '빙하를 조사했어요.' }],
          },
        ],
      },
    });
    render(
      <MemoryRouter initialEntries={['/story?chapter=s3-1']}>
        <StoryPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /이상 기온.*다시 읽기/ }));
    expect(await screen.findByRole('heading', { name: '조사 기록' })).toBeVisible();
    const reveal = screen.queryByRole('button', { name: '대사 전체 보기' });
    if (reveal) fireEvent.click(reveal);
    fireEvent.click(await screen.findByRole('button', { name: '읽기 마치기' }));
    expect(mocks.readArchive).toHaveBeenCalledWith('/stories/chapters/s3-1');
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.advance).not.toHaveBeenCalled();
  });
});

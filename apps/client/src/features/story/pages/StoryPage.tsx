import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { getChapterById } from '@dino-park/game-data';
import type { PersonalStoryEntry, StoryScene } from '@dino-park/shared';
import { api } from '@/api/client';
import {
  type StoryPlaybackState,
  type StoryRequirement,
  useAdvanceScene,
  useStartChapter,
  useStoryChapters,
} from '@/api/queries';
import { useFirstSynthesis } from '@/api/queries/hybridMilestone';
import { Modal, Button } from '@/components/ui';
import { useAuthStore } from '@/stores';
import { parkGrowthHref, parseParkGrowthStage } from '@/utils/parkGrowthNavigation';
import { PersonalStoryArchive } from '../components/PersonalStoryArchive';
import { StoryPlayer } from '../components/StoryPlayer';
import { IllustratedScene } from '../components/IllustratedScene';
import './StoryPage.css';

function requirementAction(requirement: StoryRequirement, chapter: string, stage?: number) {
  const params = new URLSearchParams({ returnChapter: chapter });
  if (stage !== undefined) params.set('stage', String(stage));
  const withPath = (path: string, label: string) => ({
    message: requirement.message,
    href: `${path}?${params}`,
    label,
  });
  const { kind, technologyId, facilityId, missionId, level } = requirement;
  if (chapter === 'chapter-1') {
    if (requirement.firstStep === 'scout' && missionId) {
      params.set('mission', missionId);
      return withPath('/exploration', '초원 조사하기');
    }
    if (requirement.firstStep === 'hatch') {
      params.set('hatch', 'iguanodon');
      return withPath('/exploration', '첫 알 확인하기');
    }
    params.set('panel', 'operations');
    return withPath(
      '/park',
      requirement.firstStep === 'platform' ? '관람대 확인하기' : '파크 운영 보기',
    );
  }
  if (missionId === 'story.glacier-cave.v1') {
    return {
      message: requirement.message,
      href: '/story?section=season&spot=glacier',
      label: '빙하 동굴 파견 보기',
    };
  }
  if (kind === 'operations' && chapter === 'side-true-successor') {
    return {
      message: requirement.message,
      href: '/story?section=side&spot=legacy-exhibit',
      label: '계승 전시 보기',
    };
  }
  if (kind === 'research' && technologyId) {
    params.set('technology', technologyId);
    if (level) params.set('level', String(level));
    return withPath('/research', '연구 보기');
  }
  if (kind === 'exploration' && missionId) {
    params.set('mission', missionId);
    return withPath('/exploration', '조사로 가기');
  }
  if (kind === 'facility' && facilityId) {
    params.set('facility', facilityId);
    return withPath('/park', '시설 관리');
  }
  params.set('panel', 'operations');
  return withPath('/park', '파크 운영 보기');
}

function storySection(section: string | null, chapter: string | null) {
  if (section === 'side' || section === 'season') return section;
  if (chapter?.startsWith('side-')) return 'side';
  if (chapter && /^s\d+-/.test(chapter)) return 'season';
  return 'main';
}

export default function StoryPage() {
  const authenticated = useAuthStore((state) => state.isAuthenticated);
  const [params] = useSearchParams();
  const requestedChapter = params.get('chapter');
  const growthStage = parseParkGrowthStage(params.get('stage'));
  const section = storySection(params.get('section'), requestedChapter);
  const target = useRef<HTMLButtonElement>(null);
  const [chapterId, setChapterId] = useState<string>();
  const [archiveTitle, setArchiveTitle] = useState<string>();
  const [archiveScenes, setArchiveScenes] = useState<StoryScene[]>([]);
  const [isReadingArchive, setIsReadingArchive] = useState(false);
  const [playback, setPlayback] = useState<StoryPlaybackState>();
  const [completedChapter, setCompletedChapter] = useState<string>();

  const [error, setError] = useState<string>();
  const chapters = useStoryChapters();
  const start = useStartChapter();
  const advance = useAdvanceScene();
  const current = chapters.data?.find(({ chapter }) => chapter.id === chapterId);
  const scene = archiveScenes[0] ?? playback?.currentScene;
  const firstExhibitionScene = scene?.id === 'ch3-scene-6' && archiveScenes.length === 0;
  const firstSynthesis = useFirstSynthesis(authenticated && firstExhibitionScene).data;
  const exhibitionRequirement =
    firstExhibitionScene && firstSynthesis && !firstSynthesis.job?.exhibitedAt
      ? {
          message:
            firstSynthesis.firstExhibition === 'needs-restore'
              ? '첫 영웅을 복원한 뒤 스테고케라톱스를 전시하세요.'
              : firstSynthesis.firstExhibition === 'protected'
                ? '첫 전시 보호 중인 스테고케라톱스를 파크에 전시하세요.'
                : '첫 스테고케라톱스 전시를 마치면 다음 이야기가 열려요.',
          href: `/exploration?${new URLSearchParams({
            tab: 'synthesis',
            returnChapter: 'chapter-3',
            ...(growthStage !== undefined && { stage: String(growthStage) }),
          })}`,
          label:
            firstSynthesis.firstExhibition === 'needs-restore' ? '첫 영웅 복원' : '첫 전시 준비',
        }
      : undefined;
  const chapterTitle =
    archiveTitle ?? current?.chapter.titleKo ?? getChapterById(chapterId ?? '')?.titleKo;
  const busy = start.isPending || advance.isPending || isReadingArchive;

  useEffect(() => {
    if (!requestedChapter || !chapters.data || scene) return;
    target.current?.scrollIntoView?.({ block: 'nearest' });
    target.current?.focus({ preventScroll: true });
  }, [requestedChapter, chapters.data, scene]);

  const startChapter = start.mutateAsync;
  const play = useCallback(
    async (id: string, title?: string) => {
      setError(undefined);
      try {
        setPlayback(await startChapter(id));
        setChapterId(id);
        setArchiveTitle(title);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '장면을 불러오지 못했어요.');
      }
    },
    [startChapter],
  );

  // The operations panel and expedition return link resume the saved chapter directly.
  const autoOpened = useRef(false);
  const firstChapter = chapters.data?.find(({ chapter }) => chapter.id === 'chapter-1');
  useEffect(() => {
    if (requestedChapter !== 'chapter-1') {
      autoOpened.current = false;
      return;
    }
    if (autoOpened.current || !firstChapter?.isUnlocked || firstChapter.isCompleted || scene)
      return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      autoOpened.current = true;
      void play('chapter-1');
    });
    return () => {
      active = false;
    };
  }, [requestedChapter, firstChapter?.isUnlocked, firstChapter?.isCompleted, scene, play]);

  const openPersonalStory = async (story: PersonalStoryEntry) => {
    if (!story.isCompleted) {
      await play(story.id, story.titleKo);
      return;
    }

    setError(undefined);
    setIsReadingArchive(true);
    try {
      const { chapter } = await api.get<{ chapter: { scenes: StoryScene[] } }>(
        `/stories/chapters/${story.id}`,
      );
      setArchiveScenes(chapter.scenes);
      setArchiveTitle(story.titleKo);
      setChapterId(story.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '이야기 기록을 불러오지 못했어요.');
    } finally {
      setIsReadingArchive(false);
    }
  };

  const closeStory = () => {
    setPlayback(undefined);
    setArchiveScenes([]);
    setError(undefined);
  };

  const move = async (choiceId?: string) => {
    if (!chapterId || !scene) return;
    setError(undefined);
    try {
      const result = await advance.mutateAsync({ chapterId, sceneId: scene.id, choiceId });
      setPlayback(result);
      if (result.isChapterComplete) {
        setCompletedChapter(chapterTitle ?? '이 장');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '진행을 저장하지 못했어요.');
    }
  };

  if (!authenticated) return <Navigate to="/" replace />;
  if (scene && (chapterId === 'prologue' || chapterId === 'chapter-1')) {
    const replay = archiveScenes.length > 0;
    const requirement = replay ? undefined : playback?.requirement;
    const final = scene.id === 'prologue-scene-4' || scene.id === 'ch1-scene-3';
    return (
      <IllustratedScene
        key={scene.id + (requirement?.firstStep ?? '')}
        replay={replay}
        scene={replay ? { ...scene, choices: undefined } : scene}
        busy={busy}
        error={error}
        onExit={closeStory}
        firstStep={requirement?.firstStep}
        onTask={
          requirement?.firstStep
            ? (readThrough) => advance.mutate({ chapterId, sceneId: scene.id, readThrough })
            : undefined
        }
        task={requirement ? requirementAction(requirement, chapterId, growthStage) : undefined}
        releasedIguanodon={!replay && playback?.releasedIguanodon}
        lastActionLabel={final ? (replay ? '목록으로' : '1장 마치기') : undefined}
        onAdvance={(choiceId) => {
          if (archiveScenes.length > 1) setArchiveScenes(archiveScenes.slice(1));
          else if (replay) closeStory();
          else void move(choiceId);
        }}
      />
    );
  }
  if (scene && chapterId) {
    return (
      <StoryPlayer
        key={scene.id}
        scene={archiveScenes.length ? { ...scene, choices: undefined } : scene}
        chapterTitle={chapterTitle ?? '스토리'}
        onExit={closeStory}
        onAdvance={(choiceId) => {
          if (archiveScenes.length > 1) setArchiveScenes(archiveScenes.slice(1));
          else if (archiveScenes.length) closeStory();
          else void move(choiceId);
        }}
        lastActionLabel={archiveScenes.length === 1 ? '읽기 마치기' : undefined}
        onRefresh={() => void play(chapterId, archiveTitle)}
        busy={busy}
        error={error}
        requirement={
          playback?.requirement
            ? requirementAction(playback.requirement, chapterId, growthStage)
            : exhibitionRequirement
        }
      />
    );
  }

  return (
    <section className="game-story" aria-labelledby="story-list-title">
      <header className="game-story__header">
        <Link to={growthStage === undefined ? '/park' : parkGrowthHref(growthStage)}>
          {growthStage === undefined ? '← 파크' : '← 성장 목표'}
        </Link>
        <h1 id="story-list-title">스토리</h1>
      </header>
      <nav className="game-story__sections" aria-label="스토리 구분">
        {(
          [
            ['main', '본편'],
            ['side', '동료 후일담'],
            ['season', '시즌 기록'],
          ] as const
        ).map(([id, label]) => {
          const search = new URLSearchParams(params);
          search.delete('chapter');
          search.delete('spot');
          if (id === 'main') search.delete('section');
          else search.set('section', id);
          return (
            <Link
              key={id}
              to={{ pathname: '/story', search: search.toString() }}
              aria-current={section === id ? 'page' : undefined}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="game-story__chapter-list">
        {section === 'main' && chapters.isPending && <p role="status">스토리를 불러오고 있어요…</p>}
        {section === 'main' && chapters.error && (
          <p role="alert" className="game-story__error">
            {chapters.error.message}{' '}
            <button type="button" onClick={() => void chapters.refetch()}>
              다시 시도
            </button>
          </p>
        )}
        {error && (
          <p role="alert" className="game-story__error">
            {error}
          </p>
        )}
        {section === 'main' &&
          chapters.data?.map((entry) => {
            const { chapter, isUnlocked, isCompleted, isStarted } = entry;
            const total = chapter.totalScenes ?? getChapterById(chapter.id)?.scenes.length ?? 0;
            const progress = entry.completedScenes;
            const replayable = chapter.id === 'prologue' || chapter.id === 'chapter-1';
            const number =
              chapter.order > 0 && /^chapter-/.test(chapter.id) ? `${chapter.order}장 ` : '';
            return (
              <button
                key={chapter.id}
                type="button"
                ref={requestedChapter === chapter.id ? target : undefined}
                className="game-story__chapter"
                data-targeted={requestedChapter === chapter.id}
                disabled={!isUnlocked || (isCompleted && !replayable) || busy}
                onClick={() => {
                  if (isCompleted && replayable) {
                    const archive = getChapterById(chapter.id);
                    if (archive) {
                      setError(undefined);
                      setPlayback(undefined);
                      setChapterId(chapter.id);
                      setArchiveScenes(archive.scenes);
                    }
                  } else void play(chapter.id);
                }}
              >
                <div>
                  <strong>
                    {number}
                    {chapter.titleKo}
                  </strong>
                  {!isUnlocked && entry.unlockRequirement && <span>{entry.unlockRequirement}</span>}
                  {isUnlocked &&
                    !isCompleted &&
                    isStarted &&
                    total > 0 &&
                    progress !== undefined && (
                      <span>
                        {progress}/{total} 장면 완료
                      </span>
                    )}
                </div>
                <span>
                  {isCompleted && replayable
                    ? '다시 보기'
                    : isCompleted
                      ? '완료'
                      : !isUnlocked
                        ? '잠김'
                        : isStarted
                          ? '이어 보기'
                          : '시작'}
                </span>
              </button>
            );
          })}
        {section !== 'main' && (
          <PersonalStoryArchive
            key={section}
            group={section}
            requestedChapter={requestedChapter}
            requestedAction={params.get('spot')}
            busy={busy}
            onRead={(entry) => void openPersonalStory(entry)}
          />
        )}
      </div>
      <Modal
        isOpen={!!completedChapter}
        onClose={() => setCompletedChapter(undefined)}
        title="장 완료"
      >
        {completedChapter && <p>{completedChapter} 이야기를 마쳤어요.</p>}
        {chapterId === 'chapter-1' && (
          <p>다음에는 탐험 지도에서 트리케라톱스와 스테고사우루스의 흔적을 조사해 보세요.</p>
        )}
        <Button onClick={() => setCompletedChapter(undefined)}>확인</Button>
      </Modal>
    </section>
  );
}

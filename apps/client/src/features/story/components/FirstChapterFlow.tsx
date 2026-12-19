import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import {
  FIRST_CHAPTER_SEGMENTS,
  getChapterById,
  growthFacilityHasCompletedLevel,
} from '@dino-park/game-data';
import type { FirstExpeditionStateResponse, ParkOperationsResponse } from '@dino-park/shared';
import {
  queryKeys,
  useAdvanceScene,
  useStartChapter,
  useStoryChapters,
  type StoryChapterEntry,
} from '@/api/queries';
import { IllustratedScene } from './IllustratedScene';

const chapter = getChapterById('chapter-1')!;
export type FirstMoment = keyof typeof FIRST_CHAPTER_SEGMENTS;
type Action = { label: string; run: () => void; hint?: string };

interface World {
  operations?: Pick<ParkOperationsResponse, 'totalVisitors' | 'viewingPlatform' | 'isOpen'>;
  paraPlaced?: boolean;
  expedition: Pick<FirstExpeditionStateResponse, 'stage' | 'dinosaur'>;
}

interface Props extends World {
  actions: Partial<Record<FirstMoment, Action>>;
}

// Only confirmed changes in the park move the story forward. No timers or optimistic placements.
export function firstChapterMoment(
  entry: StoryChapterEntry | undefined,
  { operations, paraPlaced, expedition }: World,
): FirstMoment | 'start' | 'advance' | undefined {
  if (!entry?.isUnlocked || entry.isCompleted) return;
  const { stage, dinosaur } = expedition;
  const onExpedition = !operations;
  if (onExpedition && stage !== 'egg' && stage !== 'placement') return;
  if (!entry.isStarted) return 'start';
  const read = entry.readThrough ?? -1;
  const unread = (name: FirstMoment) =>
    read < FIRST_CHAPTER_SEGMENTS[name].end ? name : undefined;
  switch (entry.currentSceneId) {
    case 'ch1-scene-1': {
      if (onExpedition) return 'advance';
      if (operations.totalVisitors > 0) {
        const platform = operations.viewingPlatform;
        if (platform) {
          return growthFacilityHasCompletedLevel(platform, 1) ? 'advance' : undefined;
        }
        return unread('platform');
      }
      if (operations.isOpen || paraPlaced === undefined) return;
      return unread(paraPlaced ? 'admission' : 'welcome');
    }
    case 'ch1-scene-2':
      if (stage === 'available') return unread('scout');
      if (stage === 'egg') return unread('hatch');
      if (stage === 'placement' && dinosaur) return unread('place');
      if (stage === 'complete' && dinosaur?.isInPark) return unread('neighbor');
      return;
    case 'ch1-scene-3':
      if (stage === 'complete' && dinosaur?.isInPark) return unread('family');
  }
}

/** Keep the live map mounted and let its existing controls perform every real action. */
export default function FirstChapterFlow(props: Props) {
  const chapters = useStoryChapters();
  const entry = chapters.data?.find((item) => item.chapter.id === chapter.id);
  const next = firstChapterMoment(entry, props);
  const start = useStartChapter();
  const advance = useAdvanceScene();
  const writing = useIsMutating({ mutationKey: queryKeys.stories }) > 0;
  const dialog = useRef<HTMLDialogElement>(null);
  const pendingAction = useRef<Action>();
  const [dismissed, setDismissed] = useState<FirstMoment>();
  const [error, setError] = useState(false);
  const pending = start.isPending || advance.isPending;
  const opening = next === 'start' || next === 'advance';
  const moment = opening || next === dismissed ? undefined : next;
  const open = start.mutate;
  const move = advance.mutate;
  const sceneId = entry?.currentSceneId;
  const attempted = useRef<string>();

  useEffect(() => {
    if (!opening || writing || pending || chapters.isFetching) return;
    // A failed request should not loop during operations polling. A failed story
    // request leaves gameplay available and the chapter can still be opened manually.
    if (attempted.current === next) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      attempted.current = next;
      if (next === 'start') open(chapter.id);
      else if (sceneId) move({ chapterId: chapter.id, sceneId });
    });
    return () => {
      active = false;
    };
  }, [opening, next, writing, pending, chapters.isFetching, open, move, sceneId]);

  const visible = !!moment && (!writing || advance.isPending);
  useLayoutEffect(() => {
    if (!visible || !dialog.current) return;
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, [visible, moment]);

  if (!visible || !moment) return null;
  const range = FIRST_CHAPTER_SEGMENTS[moment];
  const scene = chapter.scenes.find((item) => item.id === range.sceneId)!;
  const finishScene = moment === 'neighbor' || moment === 'family';
  const action = props.actions[moment];
  const finish = (follow: boolean) => {
    if (!follow && (error || advance.isPaused)) {
      pendingAction.current = undefined;
      setDismissed(moment);
      return;
    }
    if (pending) return;
    setError(false);
    pendingAction.current = follow ? action : undefined;
    advance.mutate(
      {
        chapterId: chapter.id,
        sceneId: scene.id,
        readThrough: follow && finishScene ? undefined : range.end,
      },
      {
        onSuccess: (state) => {
          if (state.currentScene?.id === scene.id) pendingAction.current?.run();
        },
        onError: () => setError(true),
      },
    );
  };

  return (
    <dialog
      ref={dialog}
      className="first-chapter-dialog"
      aria-label="1장 새로운 시작"
      data-moment={moment}
      onCancel={(event) => {
        event.preventDefault();
        finish(false);
      }}
    >
      <IllustratedScene
        key={moment}
        scene={scene}
        segment={moment}
        hint={
          moment === 'family'
            ? '다음에는 탐험 지도에서 트리케라톱스와 스테고사우루스의 흔적을 찾아보세요.'
            : action?.hint
        }
        allowCloseWhileBusy={advance.isPaused}
        busy={pending}
        onExit={() => finish(false)}
        onAdvance={() => finish(true)}
        error={
          error
            ? '읽은 위치를 저장하지 못했어요. 다시 시도해 주세요.'
            : advance.isPaused
              ? '인터넷에 연결되면 저장해요.'
              : undefined
        }
        lastActionLabel={moment === 'family' ? '1장 마치기' : action?.label}
      />
    </dialog>
  );
}

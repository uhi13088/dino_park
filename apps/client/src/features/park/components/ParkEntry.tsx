import { useEffect, useState, type ReactNode } from 'react';
import { type StoryPlaybackState, useAdvanceScene, useStartChapter } from '@/api/queries';
import { useParkRides } from '@/api/queries/parkRides';
import TitleScreen from '@/components/ui/TitleScreen';
import { IllustratedScene } from '@/features/story/components/IllustratedScene';
import ParkLeaderChoices from './ParkLeaderChoices';

/** 실제 파크와 첫 지급 요청은 필수 선택과 프롤로그가 끝난 뒤에만 마운트한다. */
export default function ParkEntry({ children }: { children: ReactNode }) {
  const park = useParkRides(false);
  const start = useStartChapter();
  const advance = useAdvanceScene();
  const [playback, setPlayback] = useState<StoryPlaybackState>();
  const shouldRead = !!park.data?.leaderId && park.data.parkLevel === 1;
  const open = start.mutate;
  useEffect(() => {
    if (!shouldRead) return;
    let active = true;
    queueMicrotask(() => {
      // 서버가 중단한 장면 또는 완료 기록을 돌려준다.
      if (active) open('prologue');
    });
    return () => {
      active = false;
    };
  }, [open, shouldRead]);

  if (!park.data) {
    return park.isError ? (
      <TitleScreen error onStart={() => void park.refetch()} />
    ) : (
      <TitleScreen />
    );
  }
  if (!park.data.leaderId) {
    return <ParkLeaderChoices onRefresh={() => void park.refetch()} />;
  }

  const story = playback ?? start.data;
  if (!shouldRead || story?.isChapterComplete) return children;
  if (!story?.currentScene) {
    return start.isError || story ? (
      <TitleScreen error onStart={() => open('prologue')} />
    ) : (
      <TitleScreen offline={start.isPaused} />
    );
  }
  const scene = story.currentScene;
  return (
    <IllustratedScene
      key={scene.id}
      scene={scene}
      busy={advance.isPending}
      error={
        advance.isError
          ? '진행을 저장하지 못했어요. 다시 눌러 주세요.'
          : advance.isPaused
            ? '인터넷에 연결되면 저장해요.'
            : undefined
      }
      onAdvance={(choiceId) =>
        advance.mutate(
          { chapterId: 'prologue', sceneId: scene.id, choiceId },
          { onSuccess: setPlayback },
        )
      }
    />
  );
}

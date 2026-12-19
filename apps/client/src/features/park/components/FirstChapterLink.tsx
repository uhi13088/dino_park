import { getChapterById } from '@dino-park/game-data';
import { Link } from 'react-router-dom';
import { useStoryChapters } from '@/api/queries';
import { storyReturnHref } from '@/utils/parkGrowthNavigation';
import architect from '@/assets/images/chapter-1/architect.webp';
import jin from '@/assets/images/chapter-1/jin-and-para.webp';
import nest from '@/assets/images/chapter-1/nest.webp';
import hatchling from '@/assets/images/chapter-1/hatchling.webp';
import family from '@/assets/images/chapter-1/family.webp';
import type { FirstExpeditionStage } from '@dino-park/shared';

/** Keep the next story within reach without requiring a cutscene to run the park. */
export default function FirstChapterLink({ stage }: { stage?: FirstExpeditionStage }) {
  const { data } = useStoryChapters();
  const progress = data?.find(({ chapter }) => chapter.id === 'chapter-1');
  if (!progress?.isUnlocked || progress.isCompleted) return null;
  const chapter = getChapterById(progress.chapter.id);
  const scene =
    chapter?.scenes.find(({ id }) => id === progress.currentSceneId) ?? chapter?.scenes[0];
  if (!scene) return null;
  const discovery =
    stage === 'placement' || stage === 'complete'
      ? hatchling
      : stage === 'egg' || stage === 'hatching' || stage === 'hatch_ready'
        ? nest
        : jin;
  const picture =
    scene.id === 'ch1-scene-1' ? architect : scene.id === 'ch1-scene-2' ? discovery : family;
  return (
    <Link to={storyReturnHref(progress.chapter.id)} className="park-operations__chapter">
      <img src={picture} alt="" />
      <span>1장 · {scene.title}</span>
      <strong>{progress.isStarted ? '이어 보기' : '이야기 보기'} ›</strong>
    </Link>
  );
}

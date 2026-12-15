import { getChapterById } from '@dino-park/game-data';
import type { StoryProgress } from '@prisma/client';

type Progress = Pick<StoryProgress, 'chapterId' | 'sceneId' | 'completed' | 'choices'>;

/** A scene counts once the pointer has left it along the player's own route. */
export function completedMainStoryScene(
  progress: Progress | null | undefined,
  sceneId: string,
): boolean {
  if (!progress) return false;
  const chapter = getChapterById(progress.chapterId);
  if (!chapter || chapter.id === 'epilogue') return false;
  if (!progress.completed && !chapter.scenes.some(({ id }) => id === progress.sceneId))
    return false;

  const choices = Array.isArray(progress.choices) ? progress.choices : [];
  const visited = new Set<string>();
  for (let index = 0; index >= 0 && index < chapter.scenes.length; ) {
    const scene = chapter.scenes[index];
    if (visited.has(scene.id) || (!progress.completed && scene.id === progress.sceneId))
      return false;
    if (scene.id === sceneId) return true;
    visited.add(scene.id);
    if (scene.id.startsWith('ch6-scene-3-')) return false;
    const selected = scene.choices?.find(({ id }) => choices.includes(id));
    index = selected?.nextSceneId
      ? chapter.scenes.findIndex(({ id }) => id === selected.nextSceneId)
      : index + 1;
  }
  return false;
}

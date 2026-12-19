import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FIRST_CHAPTER_SEGMENTS } from '@dino-park/game-data';
import type { StoryScene } from '@dino-park/shared';
import type { StoryRequirement } from '@/api/queries';
import letter from '@/assets/images/prologue/letter.webp';
import arrival from '@/assets/images/prologue/arrival.webp';
import ruins from '@/assets/images/prologue/ruins.webp';
import encounter from '@/assets/images/prologue/encounter.webp';
import architect from '@/assets/images/chapter-1/architect.webp';
import jinAndPara from '@/assets/images/chapter-1/jin-and-para.webp';
import nest from '@/assets/images/chapter-1/nest.webp';
import hatchling from '@/assets/images/chapter-1/hatchling.webp';
import family from '@/assets/images/chapter-1/family.webp';
import './IllustratedScene.css';

const art: Record<string, string> = {
  'prologue-scene-1': letter,
  'prologue-scene-2': arrival,
  'prologue-scene-3': ruins,
  'prologue-scene-4': encounter,
  'ch1-scene-1': architect,
  'ch1-scene-2': nest,
  'ch1-scene-3': family,
};
const names: Record<string, string> = {
  narrator: '이야기',
  arthur: '창립자 아서의 편지',
  jin: '닥터 진',
  marco: '건축가 마르코',
  child: '아이',
  player: '나',
};

interface Props {
  scene: StoryScene;
  busy: boolean;
  allowCloseWhileBusy?: boolean;
  error?: string;
  onAdvance: (choiceId?: string) => void;
  onExit?: () => void;
  segment?: keyof typeof FIRST_CHAPTER_SEGMENTS;
  onTask?: (end: number) => void;
  hint?: string;
  lastActionLabel?: string;
  firstStep?: StoryRequirement['firstStep'];
  task?: { message: string; label: string; href: string };
  releasedIguanodon?: boolean;
  replay?: boolean;
}

// The server controls which milestone is outstanding. Never show a birth before collection.
export function IllustratedScene({
  scene,
  busy,
  allowCloseWhileBusy,
  error,
  onAdvance,
  onExit,
  segment,
  onTask,
  hint,
  lastActionLabel,
  firstStep,
  task,
  releasedIguanodon,
  replay = false,
}: Props) {
  const chapterOne = scene.id.startsWith('ch1-');
  // Resume at the earned moment after a trip back to the park. Previous lines remain available.
  const range = segment ?? firstStep;
  const resume = !replay && scene.id === 'ch1-scene-2' ? FIRST_CHAPTER_SEGMENTS.place.start : 0;
  const start = range
    ? firstStep === 'admission' && !segment
      ? 0
      : FIRST_CHAPTER_SEGMENTS[range].start
    : resume;
  const end = range ? FIRST_CHAPTER_SEGMENTS[range].end : scene.dialogues.length - 1;
  const first = segment ? start : 0;
  const [index, setIndex] = useState<number>(start);
  const line = scene.dialogues[index];
  const last = index === end;
  const choices = last && scene.choices?.length ? scene.choices : [];
  const isFinal = scene.id === 'prologue-scene-4';
  const image =
    (scene.id === 'ch1-scene-1' && line.speaker === 'jin') ||
    (scene.id === 'ch1-scene-2' && index === FIRST_CHAPTER_SEGMENTS.scout.start)
      ? jinAndPara
      : scene.id === 'ch1-scene-2' && index >= FIRST_CHAPTER_SEGMENTS.place.start
        ? hatchling
        : art[scene.id];

  return (
    <section
      className="illustrated-scene"
      aria-label={chapterOne ? '1장 새로운 시작' : '프롤로그 유산'}
      data-scene={scene.id}
    >
      <img className="illustrated-scene__art" src={image} alt="" draggable={false} />
      <header>
        <h1>
          {chapterOne ? '1장' : '유산'} <span>· {scene.title}</span>
        </h1>
        {onExit && (
          <button onClick={onExit} disabled={busy && !allowCloseWhileBusy}>
            {segment ? '닫기' : '목록'}
          </button>
        )}
        {!last && (
          <button type="button" onClick={() => setIndex(end)}>
            대사 넘기기
          </button>
        )}
      </header>
      <div className="illustrated-scene__box">
        <div aria-live="polite" aria-atomic="true">
          <div className="illustrated-scene__speaker">
            <strong>{names[line.speaker] ?? line.speaker}</strong>
            <span>
              {index - first + 1} / {end - first + 1}
            </span>
          </div>
          <p className="illustrated-scene__line">{line.text}</p>
          {last && hint && <p className="illustrated-scene__handoff">{hint}</p>}
          {last && task && <p className="illustrated-scene__handoff">{task.message}</p>}
          {last && releasedIguanodon && (
            <p className="illustrated-scene__handoff">
              방생한 이구아노돈의 기록이 남아 있어요. 다시 만나려면 탐험 지도에서 이구아노돈 알을
              조사하세요.
            </p>
          )}
          {last && isFinal && !onExit && (
            <p className="illustrated-scene__handoff">
              첫 공룡 파라사우롤로푸스가 기다려요. 초원에 집을 마련해 주세요.
            </p>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {choices.length ? (
          <div
            className="illustrated-scene__answers"
            role="group"
            aria-label="닥터 진에게 대답하기"
          >
            {choices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                disabled={busy}
                onClick={() => onAdvance(choice.id)}
              >
                {choice.text}
              </button>
            ))}
          </div>
        ) : (
          <div className="illustrated-scene__steps">
            {index > first && (
              <button type="button" disabled={busy} onClick={() => setIndex(index - 1)}>
                이전 대사
              </button>
            )}
            {last && task ? (
              <Link to={task.href} className="intro-action" onClick={() => onTask?.(end)}>
                {task.label}
              </Link>
            ) : (
              <button
                type="button"
                className="intro-action"
                disabled={busy}
                onClick={() => (last ? onAdvance() : setIndex(index + 1))}
              >
                {busy
                  ? '저장 중…'
                  : !last
                    ? '다음'
                    : (lastActionLabel ?? (isFinal ? '파라 만나기' : '다음 장면'))}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

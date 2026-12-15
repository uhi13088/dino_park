import { useEffect, useRef, useState } from 'react';
import { formatDuration, type PersonalStoryEntry } from '@dino-park/shared';
import { usePersonalStories, usePersonalStoryAction } from '@/api/queries';
import { Button } from '@/components/ui';

const seasonNames: Record<number, string> = {
  1: '창립자의 귀환',
  2: '우 박사의 유산',
  3: '빙하기의 부활',
};

interface PersonalStoryArchiveProps {
  group: PersonalStoryEntry['group'];
  requestedChapter: string | null;
  requestedAction: string | null;
  busy: boolean;
  onRead: (story: PersonalStoryEntry) => void;
}

export function PersonalStoryArchive({
  group,
  requestedChapter,
  requestedAction,
  busy,
  onRead,
}: PersonalStoryArchiveProps) {
  const personal = usePersonalStories();
  const action = usePersonalStoryAction();
  const [selectedScout, setSelectedScout] = useState<string>();
  const [selectedExhibit, setSelectedExhibit] = useState<string>();
  const chapterTarget = useRef<HTMLButtonElement>(null);
  const actionTarget = useRef<HTMLElement>(null);
  const data = personal.data;

  useEffect(() => {
    const target = actionTarget.current ?? chapterTarget.current;
    target?.scrollIntoView?.({ block: 'nearest' });
    target?.focus({ preventScroll: true });
  }, [data, requestedAction, requestedChapter]);

  if (!data) {
    return personal.error ? (
      <p role="alert" className="game-story__error">
        {personal.error.message}{' '}
        <button type="button" onClick={() => void personal.refetch()}>
          다시 시도
        </button>
      </p>
    ) : (
      <p role="status">개인 이야기를 불러오고 있어요…</p>
    );
  }

  const entries = data.stories.filter((story) => story.group === group);
  const seasons = [...new Set(entries.flatMap(({ season }) => (season ? [season] : [])))];
  const { glacier, legacyExhibit } = data;
  const glacierStory = entries.find(({ id }) => id === 's3-1');
  const legacyStory = entries.find(({ id }) => id === 'side-true-successor');
  const showGlacier =
    glacierStory && (glacierStory.isStarted || glacier.assignment || glacier.reportClaimed);
  const scout =
    glacier.scouts.find(({ id, busy }) => id === selectedScout && !busy) ??
    glacier.scouts.find(({ busy }) => !busy);
  const exhibit =
    legacyExhibit.options.find(({ id }) => id === selectedExhibit) ??
    legacyExhibit.options.find(({ id }) => id === legacyExhibit.selectedId) ??
    legacyExhibit.options[0];

  const cards = (stories: PersonalStoryEntry[]) =>
    stories.map((story) => (
      <button
        key={story.id}
        type="button"
        className="game-story__chapter"
        ref={requestedChapter === story.id ? chapterTarget : undefined}
        data-targeted={requestedChapter === story.id}
        disabled={!story.isUnlocked || busy || action.isPending}
        onClick={() => onRead(story)}
      >
        <div>
          <strong>{story.titleKo}</strong>
          {!story.isUnlocked && story.unlockRequirement && <span>{story.unlockRequirement}</span>}
        </div>
        <span>
          {story.isCompleted
            ? '다시 읽기'
            : !story.isUnlocked
              ? '잠김'
              : story.isStarted
                ? '이어 보기'
                : '시작'}
        </span>
      </button>
    ));

  return (
    <div className="game-story__personal">
      {group === 'side' && cards(entries)}
      {group === 'season' &&
        seasons.map((season) => (
          <section key={season} aria-label={`시즌 ${season}`}>
            <h2 className="game-story__group-title">
              시즌 {season} · {seasonNames[season]}
            </h2>
            {cards(entries.filter((story) => story.season === season))}
          </section>
        ))}
      {action.error && (
        <p role="alert" className="game-story__error">
          {action.error.message}
        </p>
      )}

      {showGlacier && (
        <section
          className="game-story__activity"
          ref={requestedAction === 'glacier' ? actionTarget : undefined}
          tabIndex={-1}
          aria-label="빙하 동굴 입구"
        >
          <h2>빙하 동굴 입구</h2>
          {glacier.assignment ? (
            <>
              <p role="status">
                {glacier.assignment.ready
                  ? '탐험가가 돌아왔어요.'
                  : `귀환 예정 ${new Date(glacier.assignment.readyAt).toLocaleString('ko-KR')}`}
              </p>
              {glacier.assignment.ready && (
                <Button
                  size="sm"
                  isLoading={action.isPending}
                  onClick={() => {
                    if (glacier.assignment) {
                      action.mutate({
                        route: 'glacier/claim',
                        assignmentId: glacier.assignment.id,
                      });
                    }
                  }}
                >
                  보고서 받기
                </Button>
              )}
            </>
          ) : (
            <>
              {glacier.reportClaimed && <p role="status">첫 빙하 조사 보고서 수령 완료</p>}
              <p>
                {glacier.cost.toLocaleString('ko-KR')}골드 ·{' '}
                {formatDuration(glacier.seconds * 1_000)}
              </p>
              {glacier.gold < glacier.cost && <p>준비비가 부족해요.</p>}
              {scout ? (
                <div className="game-story__activity-actions">
                  <select
                    aria-label="파견할 탐험가"
                    value={scout.id}
                    onChange={(event) => setSelectedScout(event.target.value)}
                  >
                    {glacier.scouts.map(({ id, name, busy }) => (
                      <option key={id} value={id} disabled={busy}>
                        {name}
                        {busy ? ' · 파견 중' : ''}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    disabled={!glacier.canDispatch || glacier.gold < glacier.cost}
                    isLoading={action.isPending}
                    onClick={() => action.mutate({ route: 'glacier/dispatch', scoutId: scout.id })}
                  >
                    탐험가 보내기
                  </Button>
                </div>
              ) : (
                <p>지금 보낼 수 있는 탐험가가 없어요.</p>
              )}
            </>
          )}
        </section>
      )}

      {legacyStory?.currentSceneId === 'side-true-successor-exhibit' && (
        <section
          className="game-story__activity"
          ref={requestedAction === 'legacy-exhibit' ? actionTarget : undefined}
          tabIndex={-1}
          aria-label="유산 계승 전시"
        >
          <h2>유산 계승 전시</h2>
          {exhibit ? (
            <>
              <div className="game-story__activity-actions">
                <select
                  aria-label="계승 전시로 지정할 전시"
                  value={exhibit.id}
                  onChange={(event) => setSelectedExhibit(event.target.value)}
                >
                  {legacyExhibit.options.map(({ id, title, visited }) => (
                    <option key={id} value={id}>
                      {title}
                      {visited ? ' · 유료 입장 확인' : ''}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  disabled={legacyExhibit.selectedId === exhibit.id}
                  isLoading={action.isPending}
                  onClick={() => action.mutate({ route: 'legacy-exhibit', exhibitId: exhibit.id })}
                >
                  {legacyExhibit.selectedId === exhibit.id ? '지정 완료' : '계승 전시 지정'}
                </Button>
              </div>
              <p>
                {exhibit.visited
                  ? '유료 입장 기록이 있어요.'
                  : '이 전시를 운영하는 동안 유료 입장이 1명 필요해요.'}
              </p>
            </>
          ) : (
            <p>관람길로 연결된 안전한 전시를 열어주세요.</p>
          )}
        </section>
      )}
    </div>
  );
}

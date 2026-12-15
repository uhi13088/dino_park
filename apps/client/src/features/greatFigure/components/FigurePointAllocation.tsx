import { useState } from 'react';
import {
  type GreatFigureAllocationRequest,
  type GreatFigureNewPointTrack,
  GREAT_FIGURE_GP_TRACK_LABELS,
  GREAT_FIGURE_NEW_POINT_TRACKS,
} from '@dino-park/shared';
import { useAllocateGreatFigurePoints } from '@/api/queries';
import { Button } from '@/components/ui';
import { pointNumber } from './figurePointCareers';

export default function FigurePointAllocation({
  total,
  available,
  onComplete,
}: {
  total: number;
  available: boolean;
  onComplete: () => void;
}) {
  const [draft, setDraft] = useState<Partial<Record<GreatFigureNewPointTrack, string>>>({});
  const allocation = useAllocateGreatFigurePoints();
  const allocations: GreatFigureAllocationRequest['allocations'] = {};
  let assigned = 0;
  let inputsValid = true;
  for (const track of GREAT_FIGURE_NEW_POINT_TRACKS) {
    const points = Number(draft[track] ?? '');
    if (!Number.isSafeInteger(points) || points < 0 || points > total) {
      inputsValid = false;
      continue;
    }
    if (points > 0) {
      allocations[track] = points;
      assigned += points;
    }
  }
  const remaining = total - assigned;
  const canSubmit = available && total > 0 && inputsValid && remaining === 0;

  return (
    <form
      className="space-y-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit && !allocation.isPending)
          allocation.mutate({ allocations }, { onSuccess: onComplete });
      }}
    >
      <p className="text-gray-700">
        기존 공용 GP를 아래 계열에 나누어 넣으세요. 배분은 한 번 할 수 있어요.
      </p>
      <p className="rounded-lg bg-purple-50 p-2 font-medium text-purple-900">
        배분할 점수 {pointNumber.format(total)} GP
      </p>
      <div className="grid grid-cols-2 gap-2">
        {GREAT_FIGURE_NEW_POINT_TRACKS.map((track) => (
          <label key={track} className="min-w-0 space-y-1 text-gray-800">
            <span>{GREAT_FIGURE_GP_TRACK_LABELS[track]}</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={total}
              step={1}
              value={draft[track] ?? ''}
              placeholder="0"
              onChange={(event) => setDraft({ ...draft, [track]: event.target.value })}
              className="block min-h-10 w-full rounded-lg border border-gray-300 px-2 tabular-nums"
              disabled={allocation.isPending || !available}
            />
          </label>
        ))}
      </div>
      <p aria-live="polite" className="text-gray-700">
        {!available
          ? '배분할 수 있는 공용 GP를 다시 확인해 주세요.'
          : !inputsValid
            ? '각 항목에 배분할 수 있는 범위의 정수를 입력하세요.'
            : remaining < 0
              ? `${pointNumber.format(-remaining)} GP를 초과했어요.`
              : `남은 배분 점수 ${pointNumber.format(remaining)} GP`}
      </p>
      {allocation.error && (
        <p role="alert" className="text-red-700">
          {allocation.error.message}
        </p>
      )}
      <Button
        type="submit"
        className="w-full"
        isLoading={allocation.isPending}
        disabled={!canSubmit}
      >
        배분 확정
      </Button>
    </form>
  );
}

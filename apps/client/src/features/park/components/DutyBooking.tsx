import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useResearch } from '@/api/queries/research';
import { FEEDING_GOLD_COST } from '@dino-park/shared';
import { createRequestId } from '@/utils/requestId';
import { useAuthStore } from '@/stores';
import { Button } from '@/components/ui';
type Goal = { key: string; title: string; gold: number };
type Duty = {
  id: string;
  due: number;
  cost: number;
  office: string;
  goal: Goal;
  status: string;
  revision: string;
  message: string;
  allowance: number;
};
const path = '/parks/me/duties';
export default function DutyBooking({
  id,
  end,
  price,
  keeper = false,
}: {
  id: string;
  end?: string | null;
  price: number;
  keeper?: boolean;
}) {
  const user = useAuthStore((s) => s.user?.id);
  const key = ['staff-shifts', user];
  const cache = useQueryClient();
  const booking = useQuery({
    queryKey: key,
    queryFn: () => api.get<Duty[]>(path),
    refetchOnWindowFocus: true,
  });
  const orders = booking.data ?? [];
  const current = orders.find((r) => r.id === id);
  const pending = current?.status === 'pending';
  const research = useResearch(!!end && !pending).data;
  const [selected, choose] = useState('none');
  const [meals, setMeals] = useState(0);
  const goals: Goal[] = [{ key: 'none', title: '보호할 목표 없음', gold: 0 }];
  const last = sessionStorage.getItem('hybrid:budget:' + user);
  if (last)
    try {
      goals.push(JSON.parse(last));
    } catch {
      /* ignore obsolete drafts */
    }
  for (const f of research?.facilities ?? [])
    if (f.next)
      goals.push({
        key: 'facility:' + f.typeId + ':' + f.next.level,
        title: f.name + ' Lv.' + f.next.level,
        gold: f.next.costs.gold,
      });
  for (const t of research?.technologies ?? [])
    if (t.connected && t.next && !research?.queue.jobs.some((j) => j.technologyId === t.id))
      goals.push({
        key: 'tech:' + t.id + ':' + t.next.level,
        title: t.name + ' Lv.' + t.next.level,
        gold: t.next.costs.gold,
      });
  const goal = goals.find((g) => g.key === selected);
  const send = useMutation({
    mutationFn: (cancel: boolean) =>
      api.post<Duty[]>(path, {
        buildingId: id,
        requestId: createRequestId(),
        revision: current?.revision ?? '',
        due: end ? Date.parse(end) : (current?.due ?? 0),
        allowance: meals * FEEDING_GOLD_COST,
        goal: selected,
        floor: goal?.gold ?? 0,
        cancel,
      }),
    onSuccess: (rows) => cache.setQueryData(key, rows),
    onSettled: () => cache.invalidateQueries(),
  });
  const error = send.error ?? booking.error;
  const time = (ms: number) =>
    new Date(ms).toLocaleString('ko-KR', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  if (!end && !current && !error) return null;
  const priority = orders.filter(
    (r) => r.office === '사육사' && r.due === current?.due && r.status !== 'stopped',
  );
  return (
    <div className="park-duty">
      {keeper && end && Date.parse(end) - 6 * 3600000 > Date.now() && (
        <p>다음 급식 {time(Date.parse(end) - 6 * 3600000)}</p>
      )}
      {current && (
        <p role="status">
          {current.message}
          {pending && (
            <>
              {' '}
              · {time(current.due)} · 근무비 {current.cost}골드 · {current.goal.title}{' '}
              {current.goal.gold}골드 보호
              {keeper && ' · 급식 추가비 한도 ' + current.allowance + '골드'}
            </>
          )}
          {priority.length > 1 &&
            keeper &&
            ' · 같은 시각 순회 ' + (priority.indexOf(current) + 1) + '/' + priority.length + '순위'}
        </p>
      )}
      {pending ? (
        <Button disabled={send.isPending} onClick={() => send.mutate(true)}>
          다음 근무 취소
        </Button>
      ) : (
        end && (
          <details>
            <summary>다음 근무 한 번 예약</summary>
            <p>
              {time(Date.parse(end))}에 {price}골드 결제 · 12시간 후 종료
            </p>
            <label>
              남겨 둘 투자금
              <select
                style={{ maxWidth: '100%' }}
                value={selected}
                onChange={(e) => choose(e.target.value)}
              >
                {goals.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.title} · {g.gold}골드
                  </option>
                ))}
              </select>
            </label>
            {keeper && (
              <label>
                사료 부족 시 추가 급식 상한
                <select value={meals} onChange={(e) => setMeals(Number(e.target.value))}>
                  {[0, 1, 2, 3, 5, 10, 20].map((n) => (
                    <option key={n} value={n}>
                      {n * FEEDING_GOLD_COST}골드 · {n}마리
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>근무비를 내고 투자금이 남을 때만 시작해요. 목표·견적 변경이나 구호 시 중단해요.</p>
            <Button
              disabled={!goal || !booking.data || send.isPending}
              onClick={() => send.mutate(false)}
            >
              한 교대 예약 · 최대 {price + meals * FEEDING_GOLD_COST}골드
            </Button>
          </details>
        )
      )}
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}

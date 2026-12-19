import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FEEDING_GOLD_COST,
  type DinosaurResponse,
  type ResourcesResponse,
  type SupplyMaterial,
} from '@dino-park/shared';
import {
  resolveDinosaurSpecies,
  effectOf,
  getBuildingById,
  groupCareLimits,
} from '@dino-park/game-data';
import { createRequestId } from '@/utils/requestId';
import { api } from '@/api/client';
import { facilityName } from '../feedFactory';
import { ParkHudArt, ParkIcon } from './ParkHud';
import './ParkRoutine.css';

type Order = {
  kind: 'harvest' | 'extra' | 'stock';
  requestId: string;
  targets: string[];
  jobs: string[];
  maxGold: number;
};
type Result = {
  gains: { material: SupplyMaterial; quantity: number }[];
  fed: string[];
  gold: number;
  waiting: number;
};
export const stamp = (d: DinosaurResponse) => d.id + ':' + Date.parse(d.lastFedAt!);
export function feedingList(herd: DinosaurResponse[], first?: string) {
  return herd
    .filter((d) => d.isInPark && !d.isRelief && d.lastFedAt && d.hunger >= 20)
    .sort(
      (a, b) =>
        Number(b.id === first) - Number(a.id === first) ||
        b.hunger - a.hunger ||
        Date.parse(a.lastFedAt!) - Date.parse(b.lastFedAt!) ||
        a.id.localeCompare(b.id),
    );
}
export default function ParkRoutine({
  herd,
  buildings = [],
  resources,
}: {
  herd: DinosaurResponse[];
  buildings?: Destination[];
  resources?: ResourcesResponse;
}) {
  const [excluded, exclude] = useState<string[]>([]);
  const [first, prioritize] = useState('');
  const [limit, quote] = useState('');
  const client = useQueryClient();
  const send = useMutation({
    mutationFn: (order: Order) => api.post<Result>('/dinosaurs/routine', order),
    onSettled: async () => {
      quote('');
      await client.invalidateQueries({ refetchType: 'active' });
    },
  });
  if (!resources) return null;
  const rows =
    herd.filter((d) => d.isInPark && !d.isRelief).length >= 2 ? feedingList(herd, first) : [];
  const selected = rows.filter((d) => !excluded.includes(d.id)).slice(0, 200);
  const targets = selected.map(stamp);
  const now = Date.now();
  const scheduled = selected.filter((d) => (d.keeperRound ?? 0) > now).length;
  const stock = resources.feed?.amount ?? 0;
  const room = Math.max(0, (resources.feed?.capacity ?? 0) - stock);
  const mealJobs: string[] = [];
  let collect = 0;
  let feedForHarvest = 0;
  const ready: ResourcesResponse['facilities'] = [];
  for (const facility of resources.facilities) {
    const { recipe, job } = facility;
    if (!job?.ready || job.claimBlocked) continue;
    if (recipe.material === 'feed') {
      // Each job draws from one mill into the same warehouse in submission order.
      if (feedForHarvest >= room) continue;
      feedForHarvest = Math.min(room, feedForHarvest + job.quantity);
      if (stock + collect < targets.length) {
        mealJobs.push(job.id);
        collect = feedForHarvest;
      }
    }
    ready.push(facility);
  }
  const count = Math.min(stock + collect, targets.length);
  const cost = targets.length * FEEDING_GOLD_COST;
  const signature = JSON.stringify([targets, cost]);
  const result = send.data;
  const submit = (kind: Order['kind']) =>
    send.mutate({
      kind,
      requestId: createRequestId(),
      targets: kind === 'harvest' ? [] : targets,
      jobs: kind === 'harvest' ? ready.map((f) => f.job!.id) : kind === 'stock' ? mealJobs : [],
      maxGold: kind === 'extra' ? cost : 0,
    });
  const levels = new Map(Object.entries(resources.completedResearch ?? {}));
  const group =
    effectOf(levels, 'care-group-feeding') ||
    effectOf(levels, 'care-group-interaction') ||
    effectOf(levels, 'care-transfer') ||
    effectOf(levels, 'care-feeding-plans');
  if (!group && !rows.length && ready.length < 2 && !result && !send.error) return null;
  return (
    <fieldset className="park-routine" disabled={send.isPending}>
      {!!group && (
        <GroupCare
          key={resources.parkId}
          storageKey={'care:' + resources.parkId}
          levels={levels}
          buildings={buildings}
          herd={herd.filter((d) => d.isInPark && !d.isRelief)}
        />
      )}
      {rows.length > 0 && (
        <>
          <div>
            <details>
              <summary>
                급식 {targets.length}마리 · 창고 사료 {stock}개
                {!!scheduled && ` · 사육사 순회 예정 ${scheduled}마리`}
              </summary>
              <small>
                허기 20 이상 · 먼저 먹일 순서와 제외할 공룡을 정하세요. 최대 200마리씩 처리해요.
              </small>
              {!!scheduled && (
                <small>
                  직접 먹이면 사육사 순회 전에 사료를 써요. 맡길 공룡은 선택을 해제하세요.
                </small>
              )}
              {rows.map((d, i) => (
                <div key={d.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!excluded.includes(d.id)}
                      onChange={() =>
                        exclude((xs) =>
                          xs.includes(d.id) ? xs.filter((x) => x !== d.id) : [...xs, d.id],
                        )
                      }
                    />
                    {d.nickname || resolveDinosaurSpecies(d)?.nameKo || '공룡'} · 허기{' '}
                    {Math.round(d.hunger)}{' '}
                    {d.keeperRound && d.keeperRound > now
                      ? ' · 사육사 순회 ' +
                        new Date(d.keeperRound).toLocaleTimeString('ko-KR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : ''}
                  </label>
                  <button disabled={!i || excluded.includes(d.id)} onClick={() => prioritize(d.id)}>
                    먼저
                  </button>
                </div>
              ))}
            </details>
            {count > 0 ? (
              <button onClick={() => submit('stock')}>
                {collect ? '사료 ' + collect + '개 수확 후 급식' : '사료로 급식'} · {count}마리
              </button>
            ) : (
              targets.length > 0 && (
                <button onClick={() => quote(signature)}>추가 급식 비용 보기</button>
              )
            )}
          </div>
          {targets.length > count && (
            <small>{targets.length - count}마리 대기 · 자동 지출 없음</small>
          )}
          {limit === signature && !count && cost > 0 && (
            <div>
              잔액 {resources.gold.toLocaleString()} →{' '}
              {resources.gold < cost
                ? '골드 부족'
                : (resources.gold - cost).toLocaleString() + '골드'}
              <button disabled={resources.gold < cost} onClick={() => submit('extra')}>
                {targets.length}마리 추가 급식 · {cost}골드
              </button>
              <button onClick={() => quote('')}>취소</button>
            </div>
          )}
        </>
      )}
      {ready.length > 1 && (
        <div>
          <small>{ready.map((f) => facilityName(f, resources.facilities)).join(' · ')}</small>
          <button onClick={() => submit('harvest')}>{ready.length}곳 모아 수확</button>
        </div>
      )}
      {result && (
        <div role="status">
          {result.fed.length > 0 && (
            <strong>
              {result.fed.length}마리 급식 완료 · {result.waiting}마리 대기 · {result.gold}골드 사용
            </strong>
          )}
          {result.gains.map(({ material, quantity }, i) => (
            <span key={i}>
              {material === 'fuel' || material === 'feed' ? (
                <ParkIcon name={material} />
              ) : (
                <ParkHudArt name={material} />
              )}{' '}
              +{quantity}
            </span>
          ))}
          {!result.fed.length && !result.gains.length && '이미 처리했거나 보관 공간이 부족해요.'}
        </div>
      )}
      {send.error && <p role="alert">{send.error.message}</p>}
    </fieldset>
  );
}

type Destination = { id: string; typeId: string; status: string };
function GroupCare({
  levels,
  herd,
  buildings,
  storageKey,
}: {
  levels: ReadonlyMap<string, number>;
  herd: DinosaurResponse[];
  buildings: Destination[];
  storageKey: string;
}) {
  const client = useQueryClient();
  const [selection, select] = useState<string[]>([]);
  const [habitatId, choose] = useState('');
  const [plans, remember] = useState<string[][]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(saved) && saved.every(Array.isArray) ? saved : [];
    } catch {
      return [];
    }
  });
  const [warning, warn] = useState('');
  const ids = herd.filter((d) => selection.includes(d.id)).map((d) => d.id);
  const actions = [
    ['feed', '재고 급식', 'care-group-feeding'],
    ['interact', '교감', 'care-group-interaction'],
    ['transfer', '함께 이동', 'care-transfer'],
  ] as const;
  const limit = groupCareLimits(levels).plans;
  const send = useMutation({
    mutationFn: (kind: (typeof actions)[number][0]) =>
      api.post<{ count: number }>('/dinosaurs/group-care', {
        kind,
        ids,
        habitatId: kind === 'transfer' ? habitatId : undefined,
      }),
    onSuccess: async () => {
      select([]);
      await client.invalidateQueries({ refetchType: 'active' });
    },
  });
  return (
    <details>
      <summary>무리 돌봄 · {ids.length}마리 선택</summary>
      <fieldset disabled={send.isPending}>
        {herd.map((d, i) => (
          <label key={d.id} className="block">
            <input
              type="checkbox"
              checked={ids.includes(d.id)}
              onChange={(e) =>
                select(e.target.checked ? [...ids, d.id] : ids.filter((id) => id !== d.id))
              }
            />{' '}
            {d.nickname || resolveDinosaurSpecies(d)?.nameKo} #{i + 1} · 허기 {d.hunger}
          </label>
        ))}
        {limit > 0 && (
          <details>
            <summary>급식 조 편집 · 이 기기에 저장</summary>
            {Array.from({ length: limit }, (_, i) => (
              <div key={i}>
                <button type="button" disabled={!plans[i]?.length} onClick={() => select(plans[i])}>
                  {i + 1}조 불러오기
                </button>
                <button
                  type="button"
                  disabled={!ids.length}
                  onClick={() => {
                    const next = Array.from({ length: limit }, (_, j) =>
                      j === i ? ids : (plans[j] ?? []),
                    );
                    try {
                      localStorage.setItem(storageKey, JSON.stringify(next));
                      remember(next);
                      warn('저장했어요.');
                    } catch {
                      warn('저장 공간을 확인하세요.');
                    }
                  }}
                >
                  현재 선택 저장
                </button>
              </div>
            ))}
            {warning}
          </details>
        )}
        {effectOf(levels, 'care-transfer') > 0 && (
          <select
            aria-label="이동할 서식지"
            value={habitatId}
            onChange={(event) => choose(event.target.value)}
          >
            <option value="">목적지 선택</option>
            {buildings
              .filter((b) => b.typeId.startsWith('habitat-') && b.status === 'ACTIVE')
              .map((b, i) => (
                <option value={b.id} key={b.id}>
                  {getBuildingById(b.typeId)?.nameKo} #{i + 1}
                </option>
              ))}
          </select>
        )}
        {actions.map(([kind, label, id]) => {
          const max = effectOf(levels, id);
          return (
            max > 0 && (
              <button
                key={kind}
                type="button"
                disabled={!ids.length || ids.length > max || (kind === 'transfer' && !habitatId)}
                onClick={() => send.mutate(kind)}
              >
                {label} · 최대 {max}마리
              </button>
            )
          );
        })}
        {send.isError && <p role="alert">{send.error.message}</p>}
        {send.data && <p role="status">{send.data.count}마리 완료</p>}
      </fieldset>
    </details>
  );
}

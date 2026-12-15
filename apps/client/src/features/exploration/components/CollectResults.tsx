import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores';
import { createRequestId } from '@/utils/requestId';
import type { ScoutExpeditionState } from '@dino-park/shared';
import { Button } from '@/components/ui';

type Receipt = { received: string[]; held: string[]; items?: string[] };
const scoutPath = '/explorations/scouts';
const settings = (id: string) => 'park:report:' + id;
function read(id: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(settings(id)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}
function collect(path: string, ids: string[]) {
  return api.post<Receipt>(path, { requestId: createRequestId(), ids: ids.slice(0, 100) });
}
export function reports(state: ScoutExpeditionState, enabled = state.repeatedMaterials ?? []) {
  return state.scouts
    .flatMap((s) => [s.assignment, ...(s.readyReports ?? [])])
    .flatMap((a) =>
      a &&
      a.reward.type === 'materials' &&
      enabled.includes(a.missionId) &&
      Date.parse(a.readyAt) <= Date.parse(state.serverNow)
        ? [a.id]
        : [],
    );
}
const checked = new Set<string>();
export function ReturningReports() {
  const user = useAuthStore((s) => s.user?.id);
  const cache = useQueryClient();
  useEffect(() => {
    if (!user || checked.has(user)) return;
    checked.add(user);
    const enabled = read(user);
    if (!enabled.length) return;
    void api
      .get<ScoutExpeditionState>(scoutPath)
      .then(async (state) => {
        const ids = reports(
          state,
          enabled.filter((id) => read(user).includes(id)),
        );
        if (!ids.length || user !== useAuthStore.getState().user?.id) return;
        const result = await collect(scoutPath + '/collect', ids);
        sessionStorage.setItem(settings(user), summary(result));
        await cache.invalidateQueries();
      })
      .catch(() => {
        sessionStorage.setItem(
          settings(user),
          '자동 수령을 확인하지 못했어요. 보고서를 직접 확인하세요.',
        );
      });
  }, [user, cache]);
  return null;
}
export function ReportPreference({ mission }: { mission: string }) {
  const user = useAuthStore((s) => s.user?.id) ?? '';
  const [error, setError] = useState(false);
  const [list, setList] = useState(() => read(user));
  if (!user) return null;
  return (
    <label>
      <input
        type="checkbox"
        checked={list.includes(mission)}
        onChange={({ target }) => {
          const next = read(user).filter((id) => id !== mission);
          if (target.checked) next.push(mission);
          try {
            localStorage.setItem(settings(user), JSON.stringify(next));
          } catch {
            setError(true);
            return;
          }
          setError(false);
          setList(next);
        }}
      />
      이 조사 재료는 다음 접속 때 자동 수령 · 이 기기만
      {error && <span role="alert">이 기기에 설정을 저장할 수 없어요.</span>}
    </label>
  );
}
function summary(result: Receipt) {
  return [
    result.received.length + '건 수령',
    ...(result.items ?? []),
    ...new Set(result.held),
  ].join(' · ');
}
export function CollectResults({
  path,
  ids,
  label,
}: {
  path: string;
  ids: string[];
  label: string;
}) {
  const [notice, setNotice] = useState('');
  if (ids.length < 2 && !notice && !path.startsWith(scoutPath)) return null;
  if (ids.length < 2 && path.startsWith(scoutPath)) {
    const id = useAuthStore.getState?.()?.user?.id;
    const saved = id && sessionStorage.getItem(settings(id));
    return notice || saved ? <p role="status">{notice || saved}</p> : null;
  }
  return (
    <div style={{ padding: '6px 0' }}>
      {ids.length >= 2 && <CollectButton path={path} ids={ids} label={label} show={setNotice} />}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
function CollectButton({
  path,
  ids,
  label,
  show,
}: {
  path: string;
  ids: string[];
  label: string;
  show: (m: string) => void;
}) {
  const cache = useQueryClient();
  const action = useMutation({
    mutationFn: () => collect(path, ids),
    onSuccess: (result) => show(summary(result)),
    onSettled: () => cache.invalidateQueries(),
  });
  return (
    <>
      <Button disabled={action.isPending} onClick={() => action.mutate()}>
        {label} {Math.min(100, ids.length)}건 모아 받기
      </Button>
      {action.error && <p role="alert">{action.error.message}</p>}
    </>
  );
}

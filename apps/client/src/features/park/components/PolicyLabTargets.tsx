import { useState } from 'react';
import {
  DINOSAUR_DATA,
  experimentalHybridEnvironment,
  getDinosaurById,
} from '@dino-park/game-data';
import {
  Rarity,
  MaterialQuality,
  type PolicyLabPlan,
  type PolicyPlan,
  type HybridGuidance,
} from '@dino-park/shared';
import { defaultExperiment, retainGuidance } from './policy-lab-draft';

const names = { land: '육상', water: '해양', flight: '비행' };
const originals = DINOSAUR_DATA.filter((s) => experimentalHybridEnvironment(s));

function LabOptions({
  value,
  ids,
  label,
  change,
}: {
  value: PolicyLabPlan;
  ids: (string | undefined)[];
  label: string;
  change: (p: PolicyLabPlan) => void;
}) {
  const [left, right] = ids.map((i) => (i ? getDinosaurById(i) : undefined));
  const a = left && experimentalHybridEnvironment(left),
    b = right && experimentalHybridEnvironment(right);
  const environments = a && b && a !== b ? [a, b] : [];
  return (
    <>
      <label>
        {label} 등급
        <select
          value={value.tier}
          onChange={(e) => change({ ...value, tier: e.target.value as PolicyLabPlan['tier'] })}
        >
          <option value={Rarity.EPIC}>영웅</option>
          <option value={Rarity.LEGENDARY}>전설</option>
        </select>
      </label>
      <label>
        {label} 방향
        <select
          value={value.focus}
          onChange={(e) => change({ ...value, focus: e.target.value as PolicyLabPlan['focus'] })}
        >
          <option value="balanced">균형형</option>
          <option value="audience">전시형</option>
          <option value="sprint">질주형</option>
        </select>
      </label>
      {!!environments.length && (
        <label>
          {label} 환경 유도
          <select
            value={value.guidance ? value.guidance.environment + ':' + value.guidance.quality : ''}
            onChange={(e) => {
              const [environment, quality] = e.target.value.split(':');
              change({
                ...value,
                guidance: environment
                  ? {
                      environment: environment as HybridGuidance['environment'],
                      quality: Number(quality),
                    }
                  : undefined,
              });
            }}
          >
            <option value="">유도 안 함</option>
            {environments.flatMap((k) =>
              [MaterialQuality.MIDDLE, MaterialQuality.HIGH].map((q) => (
                <option key={k + q} value={k + ':' + q}>
                  {names[k]} · {q === MaterialQuality.HIGH ? '상급' : '중급'} 변이세포 1개
                </option>
              )),
            )}
          </select>
        </label>
      )}
      <label>
        {label} 실패 보호
        <select
          value={value.stabilizer ? 'on' : 'off'}
          onChange={(e) => change({ ...value, stabilizer: e.target.value === 'on' })}
        >
          <option value="off">기본 환급</option>
          <option value="on">안정제 1개 포함</option>
        </select>
      </label>
    </>
  );
}
export function PolicyLabTargets({
  plan,
  update,
}: {
  plan: PolicyPlan;
  update: (change: Partial<PolicyPlan>) => void;
}) {
  const { target, second, labPlan = defaultExperiment, secondLabPlan: next } = plan;
  const [removedGuidance, setRemovedGuidance] = useState(false);
  return (
    <details>
      <summary>합성 조건과 다음 실험 재료</summary>
      <p>
        {target && second
          ? '이번 실험 부모는 ' +
            getDinosaurById(target)?.nameKo +
            ' · ' +
            getDinosaurById(second)?.nameKo +
            '입니다.'
          : '두 원종을 정하기 전에는 여러 계통을 비교해요.'}{' '}
        합성 시작은 직접 결정해요.
      </p>
      <LabOptions
        value={labPlan}
        ids={[target, second]}
        label="이번 실험"
        change={(labPlan) => update({ labPlan })}
      />
      {target && second && (
        <>
          <label>
            다음 실험 재료
            <select
              value={next ? 'on' : 'off'}
              onChange={(e) => {
                setRemovedGuidance(false);
                update({
                  secondLabPlan:
                    e.target.value === 'on'
                      ? { ...defaultExperiment, speciesIds: ['', ''] }
                      : undefined,
                });
              }}
            >
              <option value="off">따로 남기지 않음</option>
              <option value="on">두 번째 실험과 비교</option>
            </select>
          </label>
          {next && (
            <>
              <p>
                ‘오늘 마칠 실험’을 장착하면 이번 조건과 일치하는 합성에서 다음 실험에 필요한 상위
                대체재를 남겨요. 다른 용도로 쓰는 재료는 잠기지 않아요.
              </p>
              {([0, 1] as const).map((i) => (
                <label key={i}>
                  다음 실험 부모 {i + 1}
                  <select
                    required
                    value={next.speciesIds[i]}
                    onChange={(e) => {
                      const speciesIds: [string, string] = [...next.speciesIds];
                      speciesIds[i] = e.target.value;
                      const reserve = retainGuidance(speciesIds, { ...next, speciesIds });
                      if (next.guidance && !reserve.guidance) setRemovedGuidance(true);
                      update({ secondLabPlan: reserve });
                    }}
                  >
                    <option value="">원종 선택</option>
                    {originals.map((s) => (
                      <option key={s.id} disabled={s.id === next.speciesIds[1 - i]} value={s.id}>
                        {s.nameKo}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {removedGuidance && !next.guidance && (
                <p role="status">
                  다음 실험의 부모가 바뀌어 적용할 수 없는 환경 유도를 해제했어요.
                </p>
              )}
              <LabOptions
                value={next}
                ids={next.speciesIds}
                label="다음 실험"
                change={(p) => {
                  if (p.guidance) setRemovedGuidance(false);
                  update({ secondLabPlan: { ...p, speciesIds: next.speciesIds } });
                }}
              />
            </>
          )}
        </>
      )}
    </details>
  );
}

import { useUpgradeResearchMaterial } from '@/api/queries/resources';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  EXPERIMENTAL_HYBRID_ACCESS,
  canPairExperimentalHybridParents,
  experimentalHybridEnvironment,
  experimentalHybridStatOutcomes,
  getDinosaurById,
  getExperimentalHybridDesign,
} from '@dino-park/game-data';
import {
  REPEAT_SYNTHESIS_FOCI,
  CODEX_RARITY_LABELS,
  DINOSAUR_COMPETITIVE_STAT_LABELS,
  EXPERIMENTAL_HYBRID_LISTING_MAX_GOLD,
  EXPERIMENTAL_HYBRID_LISTING_MIN_GOLD,
  formatDuration,
  MATERIAL_QUALITY_LABELS,
  MaterialQuality,
  RESEARCH_MATERIAL_UPGRADE,
  Rarity,
  RESEARCH_MATERIAL_LABELS,
  type DinosaurCompetitiveStats,
  type DinosaurWelfareEnvironment,
  type HybridGuidance,
  type ExperimentalHybridDocument,
  type ExperimentalHybridIdentity,
  type ExperimentalHybridJobState,
  type ExperimentalHybridListing,
  type ExperimentalHybridParent,
  type ExperimentalHybridQuote,
  type ExperimentalHybridSelection,
  type ExperimentalHybridState,
  type ExperimentalHybridTier,
  type RepeatSynthesisFocus,
} from '@dino-park/shared';
import {
  useExperimentalHybridAction,
  useExperimentalHybridQuote,
  useExperimentalHybridState,
  type ExperimentalHybridAction,
} from '@/api/queries/experimentalHybrid';
import { hybridArtworkUrl } from '@/game/parkArtwork';
import { HybridHabitats } from '@/features/dinosaur/components/HybridHabitats';
import { HybridAppearance } from '@/features/dinosaur/components/HybridAppearance';
import { useAuthStore, useGameStore, useUIStore } from '@/stores';
import { createRequestId } from '@/utils/requestId';
import { formatFacilityCountdown } from '@/utils/facilityCountdown';
import {
  growthOriginParams,
  parkGrowthHref,
  parseParkGrowthStage,
} from '@/utils/parkGrowthNavigation';
import { HybridSurvey, HabitatAdvice, ParentCare, ViewingGoal } from './HybridSurvey';
import './ExperimentalHybridPage.css';

const labPath = '/research/hybrids';
const tabs = { experiment: '실험 합성', notes: '연구 노트', market: '부두 야시장' };
type Tab = keyof typeof tabs;
const focuses = { balanced: '균형형', audience: '전시형', sprint: '질주형' };
const number = new Intl.NumberFormat('ko-KR');
const statLabels = Object.entries(DINOSAUR_COMPETITIVE_STAT_LABELS) as [
  keyof DinosaurCompetitiveStats,
  string,
][];
type Action = (action: ExperimentalHybridAction, onSuccess?: () => void) => void;

const parentGroups = { land: '육상 공룡', flight: '익룡', water: '해양 공룡' } as const;
const environmentNames = { land: '육상', flight: '비행', water: '해양' };

function parentSpecies(parents: ExperimentalHybridParent[], id: string) {
  const parent = parents.find((item) => item.id === id);
  return parent && getDinosaurById(parent.speciesId);
}

function parentLabel(parent: ExperimentalHybridParent, instance: number) {
  const needsCare = parent.happiness < 30 || parent.hunger > 80;
  const name = parent.nickname ? `${parent.nickname} (${parent.nameKo})` : parent.nameKo;
  return [
    name,
    parent.level ? `Lv.${parent.level}` : '',
    CODEX_RARITY_LABELS[parent.rarity],
    instance > 0 ? `개체 ${instance}` : '',
    needsCare ? '돌봄 필요' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function ParentSelect({
  label,
  parents,
  selected,
  other,
  onChange,
}: {
  label: string;
  parents: ExperimentalHybridParent[];
  selected: string;
  other: string;
  onChange: (id: string) => void;
}) {
  const otherSpecies = parentSpecies(parents, other);
  const counts = new Map<string, number>();
  const shown = new Map<string, number>();
  const groups: Record<keyof typeof parentGroups, ExperimentalHybridParent[]> = {
    land: [],
    flight: [],
    water: [],
  };
  for (const parent of parents) {
    const { speciesId } = parent;
    const species = getDinosaurById(speciesId);
    const environment = species && experimentalHybridEnvironment(species);
    if (!environment) continue;
    groups[environment].push(parent);
    counts.set(speciesId, (counts.get(speciesId) ?? 0) + 1);
  }
  return (
    <label className="hybrid-lab__field">
      {label}
      <select value={selected} onChange={({ target }) => onChange(target.value)}>
        <option value="">원종 선택</option>
        {(Object.keys(groups) as (keyof typeof parentGroups)[]).map(
          (environment) =>
            groups[environment].length > 0 && (
              <optgroup key={environment} label={parentGroups[environment]}>
                {groups[environment].map((parent) => {
                  const species = getDinosaurById(parent.speciesId)!;
                  const count = (shown.get(parent.speciesId) ?? 0) + 1;
                  shown.set(parent.speciesId, count);
                  return (
                    <option
                      key={parent.id}
                      value={parent.id}
                      disabled={
                        otherSpecies && !canPairExperimentalHybridParents(species, otherSpecies)
                      }
                    >
                      {parentLabel(parent, (counts.get(parent.speciesId) ?? 0) > 1 ? count : 0)}
                    </option>
                  );
                })}
              </optgroup>
            ),
        )}
      </select>
    </label>
  );
}

function LineageInfo({ lineage }: { lineage: ExperimentalHybridIdentity }) {
  const parents = lineage.parentSpeciesIds
    .map((id) => getDinosaurById(id)?.nameKo ?? id)
    .join(' × ');
  return (
    <div>
      <h3>{lineage.species.nameKo}</h3>
      <p className="hybrid-lab__muted">
        {!lineage.species.nameKo.includes(parents) && `${parents} · `}
        {CODEX_RARITY_LABELS[lineage.species.rarity]} · {focuses[lineage.focus]}
      </p>
      <HybridHabitats lineage={lineage} />
    </div>
  );
}

function GuidanceField({
  environments,
  value,
  onChange,
  quote,
}: {
  environments: DinosaurWelfareEnvironment[];
  value?: HybridGuidance;
  onChange: (next?: HybridGuidance) => void;
  quote?: ExperimentalHybridQuote;
}) {
  const options = environments.flatMap((environment) =>
    [MaterialQuality.MIDDLE, MaterialQuality.HIGH].map((quality) => ({ environment, quality })),
  );
  const odds = quote?.guidance;
  const alternative = environments.find((environment) => environment !== odds?.environment);
  return (
    <>
      <label className="hybrid-lab__field">
        환경 적응 유도 (선택)
        <select
          value={value ? `${value.environment}-${value.quality}` : ''}
          onChange={({ target }) =>
            onChange(options.find((item) => `${item.environment}-${item.quality}` === target.value))
          }
        >
          <option value="">자유 · 유도 없음 (50:50)</option>
          {options.map(({ environment, quality }) => (
            <option key={`${environment}-${quality}`} value={`${environment}-${quality}`}>
              {environmentNames[environment]} 유도 · {MATERIAL_QUALITY_LABELS[quality]} 변이세포 1개
            </option>
          ))}
        </select>
      </label>
      {value && (
        <div aria-live="polite" className="hybrid-lab__muted">
          {odds && alternative && (
            <>
              <p>
                <strong>
                  합성 성공 시 {environmentNames[odds.environment]} 우세 {odds.chance}% ·{' '}
                  {environmentNames[alternative]} 우세 {100 - odds.chance}%
                </strong>
              </p>
              <p>
                기본 50% + 변이세포 {odds.materialBonus}%p + 연구소 {odds.labBonus}%p + 유전자 분석{' '}
                {odds.researchBonus}%p
                {!!odds.parentBonus && ` + 부모 ${odds.parentBonus}%p`}
                {!!odds.figureBonus && ` + 위인 ${odds.figureBonus}%p`} · 최대 80%
              </p>
            </>
          )}
          <p>
            합성 성공률은 그대로예요. 실패하면 유도용 변이세포도 소모돼요. 안정제를 쓰면 변이세포를
            돌려받아요.
          </p>
        </div>
      )}
    </>
  );
}

function RecipeDisclosure({
  lineage,
  tier,
}: {
  lineage: ExperimentalHybridIdentity;
  tier: ExperimentalHybridTier;
}) {
  const [left, right] = lineage.parentSpeciesIds.map(getDinosaurById);
  if (!left || !right) return null;
  const design = getExperimentalHybridDesign(left, right, lineage.focus, tier, true);
  if (!design) return null;
  const { labLevel, geneAnalysis } =
    tier === Rarity.LEGENDARY
      ? EXPERIMENTAL_HYBRID_ACCESS.legendary
      : EXPERIMENTAL_HYBRID_ACCESS.basic;
  const { ingredients, gold, durationSeconds } = design.cost;
  const outcomes = experimentalHybridStatOutcomes(design);

  return (
    <details className="hybrid-lab__recipe">
      <summary>조합법 보기</summary>
      <p>
        기본 재현 비용 · {number.format(gold)}골드 · {formatDuration(durationSeconds * 1000)}
      </p>
      <p>
        {ingredients
          .map(
            ({ material, quality, amount }) =>
              `${MATERIAL_QUALITY_LABELS[quality]} ${RESEARCH_MATERIAL_LABELS[material]} ${amount}개`,
          )
          .join(' · ')}
      </p>
      <p>
        파크 Lv.{EXPERIMENTAL_HYBRID_ACCESS.parkLevel} · DNA 연구소 Lv.{labLevel} · 고급 유전자 분석
        Lv.{geneAnalysis}
      </p>
      <p>
        예상 범위 ·{' '}
        {statLabels
          .map(([key, label]) => {
            const values = outcomes[key].map(({ value }) => value);
            return `${label} ${Math.min(...values)}–${Math.max(...values)}`;
          })
          .join(' · ')}
      </p>
    </details>
  );
}

import { useResources } from '@/api/queries/resources';
function Shortfall({ quote, refresh }: { quote: ExperimentalHybridQuote; refresh: () => void }) {
  const upgrade = useUpgradeResearchMaterial();
  const stock = useResources().data;
  const last = useRef<{ key: string; id: string }>();
  return (
    <>
      {quote.ingredients.map((i) => {
        const quantity = i.amount - i.available;
        if (quantity <= 0 || i.quality <= MaterialQuality.LOW) return null;
        const fromQuality =
          i.quality === MaterialQuality.HIGH ? MaterialQuality.MIDDLE : MaterialQuality.LOW;
        const price = RESEARCH_MATERIAL_UPGRADE.gold[fromQuality] * quantity;
        const key = [i.material, fromQuality, quantity].join('-');
        return (
          <button
            key={key}
            type="button"
            className="hybrid-lab__secondary"
            disabled={
              upgrade.isPending ||
              !stock ||
              stock.gold < price ||
              (stock.researchMaterials?.find(
                (m) => m.quality === fromQuality && m.material === i.material,
              )?.amount ?? 0) <
                quantity * RESEARCH_MATERIAL_UPGRADE.ratio
            }
            onClick={() => {
              if (last.current?.key !== key) last.current = { key, id: createRequestId() };
              upgrade.mutate(
                { material: i.material, fromQuality, quantity, requestId: last.current.id },
                {
                  onSuccess: () => {
                    last.current = undefined;
                    refresh();
                  },
                },
              );
            }}
          >
            {RESEARCH_MATERIAL_LABELS[i.material]} {MATERIAL_QUALITY_LABELS[fromQuality]}{' '}
            {quantity * RESEARCH_MATERIAL_UPGRADE.ratio}개 → {MATERIAL_QUALITY_LABELS[i.quality]}{' '}
            {quantity}개 승급 · {price.toLocaleString('ko-KR')}골드
            {stock && (
              <>
                {' '}
                · 하위 재료{' '}
                {stock.researchMaterials?.find(
                  (m) => m.quality === fromQuality && m.material === i.material,
                )?.amount ?? 0}
                개 보유 · 합성 포함 {price + quote.gold}골드
                {stock.gold < price + quote.gold ? ' (합성비 부족)' : ''}
              </>
            )}
          </button>
        );
      })}
      {upgrade.error && <p role="alert">{upgrade.error.message}</p>}
    </>
  );
}

function Quote({
  active,
  quote,
  error,
  loading,
  busy,
  onStart,
  onRetry,
  refresh,
}: {
  refresh: () => void;
  active: boolean;
  quote?: ExperimentalHybridQuote;
  error: Error | null;
  loading: boolean;
  busy: boolean;
  onStart: (approval?: string) => void;
  onRetry: () => void;
}) {
  const stats = quote?.estimatedStats;
  const [approved, setApproved] = useState<string>();
  const exception = quote?.qualityException;
  useEffect(() => setApproved(undefined), [exception?.signature]);
  const missingMaterials = quote?.ingredients.some(({ available, amount }) => available < amount);
  return (
    <section className="hybrid-lab__quote" aria-labelledby="experiment-quote">
      <div className="hybrid-lab__quote-heading">
        <h2 id="experiment-quote">합성 견적</h2>
        {quote?.design && !error && !active && (
          <button
            className="hybrid-lab__action"
            type="button"
            onClick={() => onStart(exception ? approved : undefined)}
            disabled={
              busy ||
              loading ||
              !!quote.blockers.length ||
              (!!exception && approved !== exception.signature)
            }
          >
            {busy ? '합성 요청 중…' : '합성 시작'}
          </button>
        )}
      </div>
      {loading && <p role="status">재료와 성공 확률을 확인하고 있어요…</p>}
      {error && (
        <>
          <p role="alert" className="hybrid-lab__muted">
            {error.message}
          </p>
          <button className="hybrid-lab__secondary" type="button" onClick={onRetry}>
            다시 확인
          </button>
        </>
      )}
      {!quote && !loading && !error && (
        <p className="hybrid-lab__muted">
          육상 공룡·익룡·해양 공룡 중 서로 다른 두 종을 고르세요. 다른 환경에 사는 원종끼리도 합성할
          수 있어요.
        </p>
      )}
      {quote && !error && (
        <>
          {quote.design && (
            <>
              <div className="hybrid-lab__identity">
                {quote.design.artwork && (
                  <img src={hybridArtworkUrl(quote.design.artwork.idleUrl)} alt="" />
                )}
                <LineageInfo lineage={quote.design} />
              </div>
              <p className="hybrid-lab__stats">
                {quote.registered ? '조합 재현' : '새 조합 실험'} · {number.format(quote.gold)}골드
                {quote.leaderGoldSaved
                  ? ` (이네스 ${number.format(quote.leaderGoldSaved)}골드 절약)`
                  : ''}{' '}
                · {formatDuration(quote.durationSeconds * 1000)}
              </p>
              <p className="hybrid-lab__stats">
                합성 성공률 {Math.round(quote.successChance * 100)}% · {quote.attempt}번째 시도 ·{' '}
                {quote.guaranteedAttempt}번째 확정
              </p>
              {quote.alreadyDeveloped !== undefined && (
                <p className="hybrid-lab__muted">
                  {quote.alreadyDeveloped
                    ? '이미 얻은 계통이에요. 새 개발 성과를 내려면 원종이나 성향, 등급을 바꿔 보세요.'
                    : 'Lv.20~49 · 배양이 끝난 레벨에서 이 계통을 처음 받아야 개발 성과가 돼요. 외형 생성 중에도 다음 레벨로 이월되지 않아요.'}
                </p>
              )}
            </>
          )}
          {quote.habitats && (
            <HabitatAdvice
              options={quote.habitats}
              pendingAffinity={(quote.design?.species.habitat.length ?? 0) > 1}
            />
          )}
          {quote.ingredients.length > 0 && (
            <dl className="hybrid-lab__ingredients">
              {quote.ingredients.map((item) => (
                <div key={item.material}>
                  <dt>
                    {MATERIAL_QUALITY_LABELS[item.quality]}{' '}
                    {RESEARCH_MATERIAL_LABELS[item.material]}
                  </dt>
                  <dd className={item.available < item.amount ? 'hybrid-lab__shortage' : undefined}>
                    {item.amount}개 필요 · {item.available}개 보유
                  </dd>
                  <dd className="hybrid-lab__consumption">
                    {item.available < item.amount
                      ? `${item.amount - item.available}개 부족`
                      : `실패 시 ${item.amount - item.failureRefund}개 소모`}
                    {item.allocations.some(({ quality }) => quality !== item.quality) &&
                      ` · ${item.allocations.map(({ quality, amount }) => `${MATERIAL_QUALITY_LABELS[quality]} ${amount}개`).join(' + ')} 사용`}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {exception && !active && (
            <label className="hybrid-lab__check">
              <input
                type="checkbox"
                checked={approved === exception.signature}
                onChange={(e) => setApproved(e.target.checked ? exception.signature : undefined)}
              />
              이번 실험에만 상위 재료 대체 허용 · {exception.items.join(' · ')}
            </label>
          )}
          {stats && (
            <details>
              <summary>예상 능력치와 확률</summary>
              <dl className="hybrid-lab__ingredients">
                {statLabels.map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>
                      {stats[key].map(({ value, chance }) => `${value} (${chance}%)`).join(' · ')}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
          {!!quote.reasons.length && (
            <details>
              <summary>재료가 달라진 이유</summary>
              <ul className="hybrid-lab__notes">
                {quote.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </details>
          )}
          {!!quote.blockers.length && (
            <ul className="hybrid-lab__notes" aria-label="합성에 필요한 준비">
              {quote.blockers.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
          {missingMaterials && (
            <div className="hybrid-lab__actions">
              <Link className="hybrid-lab__secondary" to="/exploration?resume=experiment">
                재료를 모으러 탐험으로
              </Link>
              {!active &&
                !loading &&
                quote.ingredients.some((i) => i.quality > 1 && i.available < i.amount) && (
                  <Shortfall quote={quote} refresh={refresh} />
                )}
              <Link
                className="hybrid-lab__secondary"
                to="/park?panel=resources&tab=quality&resume=experiment"
              >
                재료 등급 올리기
              </Link>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ExperimentJob({
  job,
  notesHref,
  serverTime,
  updatedAt,
  busy,
  onClaim,
  onPlace,
  state,
  onReview,
}: {
  state: ExperimentalHybridState;
  onReview: () => void;
  job: ExperimentalHybridJobState;
  notesHref: string;
  serverTime: string;
  updatedAt: number;
  busy: boolean;
  onClaim: () => void;
  onPlace: (id: string, speciesId: string) => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (job.status !== 'incubating') return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [job.status]);
  const clock = Date.parse(serverTime) + Math.max(0, now - updatedAt);
  const remaining = Math.max(0, Math.ceil((Date.parse(job.readyAt) - clock) / 1000));
  const { species, artwork } = job.design;
  const { stats, dinosaurId } = job;
  if (job.status === 'succeeded') {
    return (
      <section className="hybrid-lab__notice hybrid-lab__result" aria-label="합성 결과">
        {artwork && <img src={hybridArtworkUrl(artwork.idleUrl)} alt="" />}
        <div>
          <h2>{species.nameKo} 탄생</h2>
          <HybridAppearance speciesId={species.id} name={species.nameKo} {...artwork} />
          <HybridHabitats lineage={job.design} />
          <p className="hybrid-lab__muted" role="status">
            연구 노트와 도감에 기록했어요.
          </p>
          {stats && (
            <p className="hybrid-lab__stats">
              {statLabels.map(([key, label]) => `${label} ${stats[key]}`).join(' · ')}
            </p>
          )}
          {state.parkLevel === 50 && (
            <div className="hybrid-lab__stats">
              {state.firstViewing && <p>첫 유료 관람 {state.firstViewing.visitors}/30명</p>}
              {state.firstViewing && !state.firstViewing.placed && (
                <HabitatAdvice options={state.firstViewing.habitats} />
              )}
              <Link className="hybrid-lab__secondary" to="/park?panel=growth">
                재건 목표에서 공개 기록 보기
              </Link>
            </div>
          )}
          {state.firstViewing &&
            state.parkLevel &&
            state.parkLevel >= 20 &&
            state.parkLevel < 50 && <ViewingGoal state={state} />}
          <div className="hybrid-lab__actions">
            <Link
              className="hybrid-lab__secondary"
              to={`/dinosaur?species=${encodeURIComponent(species.id)}`}
            >
              도감 보기
            </Link>
            <Link className="hybrid-lab__secondary" to={notesHref}>
              연구 노트
            </Link>
          </div>
        </div>
        {dinosaurId && !state.firstViewing?.placed && (
          <button
            className="hybrid-lab__action"
            type="button"
            onClick={() => onPlace(dinosaurId, species.id)}
          >
            파크에 배치
          </button>
        )}
      </section>
    );
  }
  if (job.status === 'failed' || job.status === 'refunded') {
    return (
      <section className="hybrid-lab__notice" role="status">
        <div>
          <h2>
            {job.status === 'failed'
              ? '배양에 실패했어요'
              : '외형 생성이 지연되어 비용을 돌려드렸어요'}
          </h2>
          <p className="hybrid-lab__muted">
            {job.refunds.length
              ? `돌려받은 재료 · ${job.refunds.map(({ quality, material, amount }) => `${MATERIAL_QUALITY_LABELS[quality]} ${RESEARCH_MATERIAL_LABELS[material]} ${amount}개`).join(' · ')}`
              : '원종과 보유 재료를 확인한 뒤 다시 시도할 수 있어요.'}
          </p>
          <p className="hybrid-lab__muted">합성에 쓴 두 부모는 그대로 남아요.</p>
          <button
            type="button"
            className="hybrid-lab__secondary"
            disabled={busy}
            onClick={onReview}
          >
            이 조합의 부족분 확인
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="hybrid-lab__notice" aria-label="진행 중인 실험">
      <div>
        <h2>
          {job.status === 'ready'
            ? '결과를 수령할 수 있어요'
            : job.status === 'generating'
              ? '계통 외형을 만들고 있어요'
              : '배양 중'}
        </h2>
        <p className="hybrid-lab__muted">
          {species.nameKo}{' '}
          {job.status === 'incubating' && remaining > 0 && (
            <time dateTime={job.readyAt}>· {formatFacilityCountdown(remaining)} 남음</time>
          )}
        </p>
        <p className="hybrid-lab__muted">결과를 받기 전까지 두 부모는 방생할 수 없어요.</p>
      </div>
      {job.status === 'ready' && (
        <button className="hybrid-lab__action" type="button" disabled={busy} onClick={onClaim}>
          {busy ? '확인 중…' : '합성 결과 수령'}
        </button>
      )}
    </section>
  );
}

function SellForm({
  document,
  busy,
  run,
}: {
  document: ExperimentalHybridDocument;
  busy: boolean;
  run: Action;
}) {
  const [price, setPrice] = useState('');
  const pending = useRef<{ price: number; requestId: string }>();
  const value = Number(price);
  const priceAccepted =
    Number.isSafeInteger(value) &&
    value >= EXPERIMENTAL_HYBRID_LISTING_MIN_GOLD &&
    value <= EXPERIMENTAL_HYBRID_LISTING_MAX_GOLD;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!priceAccepted) return;
    if (pending.current?.price !== value)
      pending.current = { price: value, requestId: createRequestId() };
    run(
      {
        kind: 'list',
        request: {
          price: value,
          requestId: pending.current.requestId,
          lineageId: document.lineage.species.id,
        },
      },
      () => {
        pending.current = undefined;
        setPrice('');
      },
    );
  }
  if (!document.canPublish) return null;
  return (
    <form onSubmit={submit}>
      <label className="hybrid-lab__field">
        판매가 (골드)
        <input
          type="number"
          min={EXPERIMENTAL_HYBRID_LISTING_MIN_GOLD}
          max={EXPERIMENTAL_HYBRID_LISTING_MAX_GOLD}
          step="1"
          inputMode="numeric"
          value={price}
          onChange={({ target }) => setPrice(target.value)}
          required
        />
      </label>
      <button className="hybrid-lab__action" type="submit" disabled={busy || !priceAccepted}>
        문서 판매 등록
      </button>
    </form>
  );
}

function Notebook({
  state,
  busy,
  run,
  onUse,
}: {
  state: ExperimentalHybridState;
  busy: boolean;
  run: Action;
  onUse: (lineage: ExperimentalHybridIdentity) => void;
}) {
  const archivePath = `/exploration?${new URLSearchParams({
    mission: state.archive.missionId,
    spot: 'wall-store',
    returnTo: 'hybrid-notebook',
  })}`;
  const sourceLabels = {
    discovered: '직접 발견',
    archive: '폐허에서 복원',
    market: '야시장에서 구매',
  };
  return (
    <div className="hybrid-lab__split">
      <section>
        <h2>내 조합법</h2>
        {!state.documents.length && (
          <p className="hybrid-lab__muted">
            실험에 성공하거나 폐허에서 문서를 복원하면 조합법이 여기에 기록돼요.
          </p>
        )}
        {state.documents.map((document) => (
          <article key={document.id} className="hybrid-lab__record">
            {document.lineage.artwork && (
              <img src={hybridArtworkUrl(document.lineage.artwork.idleUrl)} alt="" />
            )}
            <div>
              <LineageInfo lineage={document.lineage} />
              <HybridAppearance
                speciesId={document.lineage.species.id}
                name={document.lineage.species.nameKo}
                {...document.lineage.artwork}
              />
              <p className="hybrid-lab__muted">
                {sourceLabels[document.source]}
                {document.author ? ` · 기록 ${document.author}` : ''}
                {document.activeListingId ? ' · 판매 중' : ''}
              </p>
            </div>
            <button
              className="hybrid-lab__secondary"
              type="button"
              onClick={() => onUse(document.lineage)}
            >
              조합 고르기
            </button>
            <RecipeDisclosure lineage={document.lineage} tier={document.tier} />
          </article>
        ))}
      </section>
      <aside className="hybrid-lab__quote">
        <h2>버려진 연구소 기록</h2>
        {state.archive.recovered ? (
          <p className="hybrid-lab__muted">
            폐허의 조합법을 복원했어요. 내 조합법에서 확인할 수 있어요.
          </p>
        ) : state.archive.reportReceived ? (
          <>
            <p className="hybrid-lab__muted">
              귀환 보고서에서 건진 기록을 연구 노트에 옮길 수 있어요.
            </p>
            <div className="hybrid-lab__actions">
              <button
                className="hybrid-lab__action"
                type="button"
                disabled={busy}
                onClick={() => run({ kind: 'recover' })}
              >
                조합법 복원
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="hybrid-lab__muted">
              외벽 보관동을 조사하고 탐험가의 귀환 보고서를 받으세요.
            </p>
            <Link className="hybrid-lab__secondary" to={archivePath}>
              외벽 보관동으로
            </Link>
          </>
        )}
      </aside>
    </div>
  );
}

function Listing({
  item,
  gold,
  busy,
  run,
}: {
  item: ExperimentalHybridListing;
  gold: number;
  busy: boolean;
  run: Action;
}) {
  return (
    <article className="hybrid-lab__record">
      {item.lineage.artwork && <img src={hybridArtworkUrl(item.lineage.artwork.idleUrl)} alt="" />}
      <div>
        <LineageInfo lineage={item.lineage} />
        <p className="hybrid-lab__muted">
          {item.seller} · {number.format(item.price)}골드 ·{' '}
          {item.registered
            ? '등록한 자료'
            : gold >= item.price
              ? '구매 후 ' + number.format(gold - item.price) + '골드'
              : '잔액 부족'}
        </p>
      </div>
      {item.mine ? (
        <button
          className="hybrid-lab__secondary"
          type="button"
          disabled={busy}
          onClick={() => run({ kind: 'cancel', id: item.id })}
        >
          판매 취소
        </button>
      ) : (
        <button
          className="hybrid-lab__action"
          type="button"
          disabled={busy || item.registered || gold < item.price}
          onClick={() => run({ kind: 'buy', id: item.id })}
        >
          {item.registered
            ? '등록한 조합'
            : gold < item.price
              ? '골드 부족'
              : `${number.format(item.price)}골드에 구매`}
        </button>
      )}
      <RecipeDisclosure lineage={item.lineage} tier={item.tier} />
    </article>
  );
}

function Market({
  state,
  busy,
  run,
}: {
  state: ExperimentalHybridState;
  busy: boolean;
  run: Action;
}) {
  const publishable = state.documents.filter(({ canPublish }) => canPublish);
  return (
    <div className="hybrid-lab__split">
      <section>
        <h2>조합 연구자료</h2>
        <p className="hybrid-lab__muted">자료를 구매하면 내 연구 노트에 조합법이 등록돼요.</p>
        {!state.market.length && <p className="hybrid-lab__muted">아직 등록된 매물이 없어요.</p>}
        {state.market.map((item) => (
          <Listing key={item.id} item={item} gold={state.gold} busy={busy} run={run} />
        ))}
      </section>
      <section>
        <h2>내 자료 판매</h2>
        {state.pendingProceeds > 0 && (
          <div className="hybrid-lab__proceeds">
            <div>
              <h3>받을 판매 대금 · {number.format(state.pendingProceeds)}골드</h3>
              <p className="hybrid-lab__muted">금고의 빈 공간만큼 받을 수 있어요.</p>
            </div>
            <button
              className="hybrid-lab__action"
              type="button"
              disabled={busy}
              onClick={() => run({ kind: 'collect' })}
            >
              판매 대금 수령
            </button>
          </div>
        )}
        {!publishable.length && (
          <p className="hybrid-lab__muted">
            {state.documents.some(({ source }) => source !== 'market')
              ? '현재 올릴 수 있는 사본이 없어요. 등록한 매물은 매물 목록에서 확인할 수 있어요.'
              : '직접 발견하거나 복원한 조합법의 사본을 올릴 수 있어요.'}
          </p>
        )}
        {publishable.map((document) => (
          <article key={document.id} className="hybrid-lab__record">
            <LineageInfo lineage={document.lineage} />
            <SellForm document={document} busy={busy} run={run} />
          </article>
        ))}
      </section>
    </div>
  );
}

export default function ExperimentalHybridPage() {
  const authenticated = useAuthStore((state) => state.isAuthenticated);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const origin =
    params.get('from') === 'growth' ? parseParkGrowthStage(params.get('stage')) : undefined;
  const returnParams = origin ? growthOriginParams(origin) : new URLSearchParams();
  function tabHref(id: string) {
    const search = new URLSearchParams(returnParams);
    if (id !== 'experiment') search.set('tab', id);
    return search.size ? `${labPath}?${search}` : labPath;
  }
  const requestedTab = params.get('tab');
  const tab: Tab =
    requestedTab === 'notes' || requestedTab === 'market' ? requestedTab : 'experiment';
  const query = useExperimentalHybridState();
  const action = useExperimentalHybridAction();
  const state = query.data;
  const draftKey = 'hybrid:resume:' + useAuthStore((s) => s.user?.id);
  const investmentKey = useLocation().state?.investmentKey;
  const [draft] = useState<ExperimentalHybridSelection | undefined>(() => {
    if (typeof investmentKey === 'string') {
      const [kind, one, two, rawFocus, tier, environment, rawQuality] = investmentKey.split(':');
      const quality = Number(rawQuality);
      const focus = REPEAT_SYNTHESIS_FOCI.find((v) => v === rawFocus);
      if (
        kind === 'hybrid' &&
        one &&
        two &&
        focus &&
        (tier === Rarity.EPIC || tier === Rarity.LEGENDARY)
      )
        return {
          parentIds: [one, two],
          focus,
          tier,
          guidance:
            (environment === 'land' || environment === 'flight' || environment === 'water') &&
            (quality === MaterialQuality.MIDDLE || quality === MaterialQuality.HIGH)
              ? { environment, quality }
              : undefined,
        };
      return;
    }
    try {
      return params.get('resume') === 'experiment'
        ? JSON.parse(sessionStorage.getItem(draftKey) ?? 'null')
        : undefined;
    } catch {
      return undefined;
    }
  });
  const [parentIds, setParentIds] = useState<[string, string]>(draft?.parentIds ?? ['', '']);
  const [focus, setFocus] = useState<RepeatSynthesisFocus>(draft?.focus ?? 'balanced');
  const [tier, setTier] = useState<ExperimentalHybridTier>(draft?.tier ?? Rarity.EPIC);
  const [stabilizer, setStabilizer] = useState(false);
  const [guidance, setGuidance] = useState<HybridGuidance | undefined>(draft?.guidance);
  useEffect(() => {
    if (parentIds.every(Boolean))
      sessionStorage.setItem(draftKey, JSON.stringify({ parentIds, tier, focus, guidance }));
  }, [parentIds, tier, focus, guidance, draftKey]);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();
  const pending = useRef<{ signature: string; id: string }>();
  const startPlacement = useGameStore((state) => state.startPlacement);
  const closeModal = useUIStore((state) => state.closeModal);
  const closeSidePanel = useUIStore((state) => state.closeSidePanel);
  const job = state?.job;
  const hasParents = !!state && new Set(state.parents.map(({ speciesId }) => speciesId)).size >= 2;
  const active =
    job?.status === 'incubating' || job?.status === 'generating' || job?.status === 'ready';
  const [firstParent, secondParent] = parentIds.map((id) =>
    parentSpecies(state?.parents ?? [], id),
  );
  const environments = [firstParent, secondParent].flatMap((parent) => {
    const environment = parent && experimentalHybridEnvironment(parent);
    return environment ? [environment] : [];
  });
  const mixed = new Set(environments).size === 2;
  const selectedGuidance =
    mixed && guidance && environments.includes(guidance.environment) ? guidance : undefined;
  const selection: ExperimentalHybridSelection | null =
    state?.unlocked &&
    tab === 'experiment' &&
    firstParent &&
    secondParent &&
    canPairExperimentalHybridParents(firstParent, secondParent)
      ? {
          parentIds,
          focus,
          tier,
          stabilizer,
          ...(selectedGuidance && { guidance: selectedGuidance }),
        }
      : null;
  const quote = useExperimentalHybridQuote(selection);
  useEffect(() => {
    const result = quote.data;
    if (!result?.design || !result.gold) return;
    const target = result.selection;
    sessionStorage.setItem(
      draftKey.replace('resume', 'budget'),
      JSON.stringify({
        title: '최근 합성 · ' + result.design.species.nameKo,
        gold: result.gold,
        key: [
          'hybrid',
          ...target.parentIds,
          target.focus,
          target.tier,
          ...(target.guidance ? [target.guidance.environment, target.guidance.quality] : []),
        ].join(':'),
      }),
    );
  }, [quote.data, draftKey]);
  const [preparing, setPreparing] = useState(false);
  function loadCombination(s: ExperimentalHybridSelection) {
    setTier(s.tier);
    setParentIds(s.parentIds);
    setFocus(s.focus);
    setStabilizer(!!s.stabilizer);
    setGuidance(s.guidance);
    setPreparing(true);
  }
  function prepareNext() {
    if (!state || !job) return;
    if (!selection) useDocument(job.design);
    setPreparing(true);
  }

  if (!authenticated) return <Navigate to="/" replace />;
  function run(request: ExperimentalHybridAction, onSuccess?: () => void) {
    setFeedback(undefined);
    action.mutate(request, {
      onSuccess: () => {
        onSuccess?.();
        if (request.kind === 'buy')
          setFeedback({ message: '구매한 조합법을 연구 노트에 등록했어요.' });
        if (request.kind === 'list') setFeedback({ message: '부두 야시장에 연구자료를 올렸어요.' });
        if (request.kind === 'collect')
          setFeedback({ message: '받은 판매 대금을 금고에 넣었어요.' });
        if (request.kind === 'cancel') setFeedback({ message: '매물을 거뒀어요.' });
      },
      onError: (error) => setFeedback({ message: error.message, error: true }),
    });
  }
  function start(qualityApproval?: string) {
    if (!selection) return;
    const signature = JSON.stringify(selection);
    if (pending.current?.signature !== signature)
      pending.current = { signature, id: createRequestId() };
    run(
      {
        kind: 'start',
        request: {
          ...selection,
          requestId: pending.current.id,
          ...(qualityApproval && { qualityApproval }),
        },
      },
      () => {
        pending.current = undefined;
        setPreparing(false);
      },
    );
  }
  function useDocument(lineage: ExperimentalHybridIdentity) {
    const parents = lineage.parentSpeciesIds.map(
      (id) =>
        state?.parents.find(
          (parent) => parent.speciesId === id && parent.happiness >= 30 && parent.hunger <= 80,
        )?.id ??
        state?.parents.find((parent) => parent.speciesId === id)?.id ??
        '',
    );
    setFocus(lineage.focus);
    setGuidance(undefined);
    setTier(lineage.species.rarity === Rarity.LEGENDARY ? Rarity.LEGENDARY : Rarity.EPIC);
    setParentIds([parents[0] ?? '', parents[1] ?? '']);
    if (parents.some((id) => !id))
      setFeedback({ message: '재현에 필요한 원종을 파크에 보유해야 해요.' });
    else setFeedback(undefined);
    setParams(returnParams);
  }
  function place(id: string, speciesId: string) {
    closeModal();
    closeSidePanel();
    startPlacement({ type: 'dinosaur', id, speciesId });
    navigate('/park');
  }
  return (
    <div className="hybrid-lab">
      <header className="hybrid-lab__header">
        {origin ? (
          <Link to={parkGrowthHref(origin)}>← 성장 목표</Link>
        ) : (
          <Link to="/research">← DNA 연구소</Link>
        )}
        <h1>{tabs[tab]}</h1>
        {state && <span className="hybrid-lab__balance">{number.format(state.gold)}골드</span>}
      </header>
      <nav className="hybrid-lab__nav" aria-label="하이브리드 연구 메뉴">
        {Object.entries(tabs).map(([id, label]) => (
          <Link
            key={id}
            to={tabHref(id)}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setFeedback(undefined)}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="hybrid-lab__outer">
        {feedback && (
          <p
            className={feedback.error ? 'hybrid-lab__alert' : 'hybrid-lab__muted'}
            role={feedback.error ? 'alert' : 'status'}
          >
            {feedback.message}
          </p>
        )}
        {query.error && (
          <div className="hybrid-lab__alert" role="alert">
            <p>{query.error.message}</p>
            <button
              className="hybrid-lab__secondary"
              type="button"
              onClick={() => void query.refetch()}
            >
              다시 불러오기
            </button>
          </div>
        )}
        {query.isPending && <p role="status">연구 노트를 불러오고 있어요…</p>}
        {state && !state.unlocked && (
          <section className="hybrid-lab__quote">
            <h2>실험 합성 준비</h2>
            <ul className="hybrid-lab__notes">
              {state.lockReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            <div className="hybrid-lab__actions">
              <Link
                className="hybrid-lab__secondary"
                to="/research?technology=gene-analysis&level=2"
              >
                유전자 분석 연구
              </Link>
              <Link
                className="hybrid-lab__secondary"
                to="/research?facility=research-dna-lab&level=5"
              >
                DNA 연구소 시설
              </Link>
              <Link className="hybrid-lab__secondary" to={parkGrowthHref(origin)}>
                파크 성장 목표
              </Link>
            </div>
          </section>
        )}
        {state?.unlocked && tab === 'notes' && (
          <Notebook state={state} busy={action.isPending} run={run} onUse={useDocument} />
        )}
        {state?.unlocked && tab === 'market' && (
          <Market state={state} busy={action.isPending} run={run} />
        )}
        {state?.unlocked && tab === 'experiment' && (
          <>
            {job && (
              <ExperimentJob
                job={job}
                state={state}
                onReview={() => useDocument(job.design)}
                notesHref={tabHref('notes')}
                serverTime={state.serverTime}
                updatedAt={query.dataUpdatedAt}
                busy={action.isPending}
                onClaim={() => run({ kind: 'claim', id: job.id })}
                onPlace={place}
              />
            )}
            {active && job.status === 'incubating' && !preparing && (
              <button type="button" className="hybrid-lab__secondary" onClick={prepareNext}>
                다음 실험 준비
              </button>
            )}
            {(!active || preparing) && (
              <div className="hybrid-lab__split">
                <section>
                  <h2>{active ? '다음 실험의 원종과 성향' : '원종과 성향 선택'}</h2>
                  <fieldset disabled={action.isPending || !hasParents}>
                    <div className="hybrid-lab__choices hybrid-lab__parents">
                      <ParentSelect
                        label="첫 번째 원종"
                        parents={state.parents}
                        selected={parentIds[0]}
                        other={parentIds[1]}
                        onChange={(id) => {
                          setParentIds([id, parentIds[1]]);
                          setGuidance(undefined);
                        }}
                      />
                      <ParentSelect
                        label="두 번째 원종"
                        parents={state.parents}
                        selected={parentIds[1]}
                        other={parentIds[0]}
                        onChange={(id) => {
                          setParentIds([parentIds[0], id]);
                          setGuidance(undefined);
                        }}
                      />
                    </div>
                    <div className="hybrid-lab__choices">
                      <label className="hybrid-lab__field">
                        성향
                        <select
                          value={focus}
                          onChange={({ target }) => setFocus(target.value as RepeatSynthesisFocus)}
                        >
                          {Object.entries(focuses).map(([id, name]) => (
                            <option key={id} value={id}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="hybrid-lab__field">
                        결과 등급
                        <select
                          value={tier}
                          onChange={({ target }) => setTier(target.value as ExperimentalHybridTier)}
                        >
                          <option value={Rarity.EPIC}>영웅 · 중급 이상</option>
                          <option value={Rarity.LEGENDARY}>전설 · 상급</option>
                        </select>
                      </label>
                    </div>
                    {mixed && (
                      <GuidanceField
                        environments={environments}
                        value={selectedGuidance}
                        onChange={setGuidance}
                        quote={quote.data}
                      />
                    )}
                    <label className="hybrid-lab__check">
                      <input
                        type="checkbox"
                        checked={stabilizer}
                        onChange={({ target }) => setStabilizer(target.checked)}
                      />
                      안정제 1개 사용
                    </label>
                  </fieldset>
                  {hasParents && (
                    <p className="hybrid-lab__muted">
                      합성에 실패해도 두 부모는 남아요. 결과를 받은 뒤에 방생할 수 있어요.
                    </p>
                  )}
                  {!hasParents && (
                    <Link className="hybrid-lab__secondary" to="/exploration">
                      원종을 찾으러 탐험으로
                    </Link>
                  )}
                </section>
                <Quote
                  active={!!active}
                  quote={quote.data}
                  error={quote.error}
                  loading={!!selection && quote.isFetching}
                  busy={action.isPending}
                  onStart={start}
                  onRetry={() => void quote.refetch()}
                  refresh={() => {
                    void query.refetch();
                    void quote.refetch();
                  }}
                />
              </div>
            )}
            {state.parkLevel !== undefined && (
              <>
                {quote.data && (!active || preparing) && (
                  <ParentCare
                    state={state}
                    quote={quote.data}
                    refresh={() => {
                      void query.refetch();
                      void quote.refetch();
                    }}
                  />
                )}
                <HybridSurvey
                  state={state}
                  quote={active && !preparing ? undefined : quote.data}
                  active={!!active}
                  onUse={loadCombination}
                />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

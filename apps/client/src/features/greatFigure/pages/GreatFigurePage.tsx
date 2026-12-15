import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  type GreatFigureCareerTrack,
  type GreatFigureJob,
  type GreatFigureResponse,
  type GreatFigureTypeResponse,
  GREAT_FIGURE_GP_TRACK_LABELS,
  getGreatFigurePointTrack,
} from '@dino-park/shared';
import {
  useGreatFigures,
  useAvailableGreatFigures,
  useGreatFigurePoints,
  useRecruitGreatFigure,
  useLevelUpGreatFigure,
  useAssignGreatFigure,
  useUnassignGreatFigure,
  useSetThemedExhibition,
  useThemedExhibition,
} from '@/api/queries';
import { Badge, Button, Modal } from '@/components/ui';
import FigurePointAllocation from '../components/FigurePointAllocation';
import FigurePointGuide from '../components/FigurePointGuide';
import {
  careerDetails,
  pointCareers,
  pointNumber as number,
} from '../components/figurePointCareers';

const jobs: Record<string, { label: string; icon: string }> = {
  scientist: { label: '과학자', icon: '🔬' },
  architect: { label: '건축과 설계', icon: '🏗️' },
  manager: { label: '경영', icon: '📊' },
  explorer: { label: '탐험가', icon: '🧭' },
  trainer: { label: '조련사', icon: '🦖' },
  vet: { label: '수의사', icon: '💉' },
  security: { label: '보안', icon: '🛡️' },
  special: { label: '특수 인물', icon: '⭐' },
};

const rarities: Record<string, { label: string; style: string }> = {
  common: { label: '일반', style: 'border-gray-300 bg-gray-100' },
  uncommon: { label: '고급', style: 'border-green-300 bg-green-50' },
  rare: { label: '희귀', style: 'border-blue-300 bg-blue-50' },
  epic: { label: '영웅', style: 'border-purple-300 bg-purple-50' },
  legendary: { label: '전설', style: 'border-yellow-400 bg-yellow-50' },
};

type View = 'catalogue' | 'owned';
type Dialog = { kind: 'points' } | { kind: 'allocate' } | { kind: 'figure'; id: string };

const personalStoryLinks: Record<string, string> = {
  'gf-007': 'side-lewis-accountability',
  'gf-030': 's3-1',
  'gf-047': 's1-ch5',
  'gf-048': 's2-5',
  'gf-049': 'side-rex-secret',
  'gf-050': 'side-true-successor',
};

export default function GreatFigurePage() {
  const [view, setView] = useState<View>('catalogue');
  const [career, setCareer] = useState<GreatFigureCareerTrack | ''>('');
  const [dialog, setDialog] = useState<Dialog>();
  const [notice, setNotice] = useState('');
  const owned = useGreatFigures();
  const catalogue = useAvailableGreatFigures();
  const wallet = useGreatFigurePoints();
  const recruit = useRecruitGreatFigure();
  const levelUp = useLevelUpGreatFigure();

  const ownedFigures = owned.data?.greatFigures ?? [];
  const catalogueFigures = catalogue.data?.greatFigures ?? [];
  const balances = wallet.data?.balances;
  const commonPoints = balances?.general ?? 0;
  const canAllocate = commonPoints > 0 && wallet.data?.legacyAllocationAvailable === true;
  const activeBalance = career ? balances?.[career] : undefined;
  const visibleOwned = career
    ? ownedFigures.filter(
        (figure) => getGreatFigurePointTrack(figure.job as GreatFigureJob) === career,
      )
    : ownedFigures;
  const [eligibleOnly, filterEligible] = useState(false);
  const trackCatalogue = career
    ? catalogueFigures.filter(({ pointTrack }) => pointTrack === career)
    : catalogueFigures;
  const visibleCatalogue = eligibleOnly
    ? trackCatalogue.filter(
        (fig) =>
          fig.isUnlocked && fig.canRecruit && (balances?.[fig.pointTrack] ?? 0) >= fig.recruitCost,
      )
    : trackCatalogue;
  const selectedId = dialog?.kind === 'figure' ? dialog.id : undefined;
  const selectedOwned = ownedFigures.find((figure) => figure.figureId === selectedId);
  const selectedCatalogue = catalogueFigures.find((figure) => figure.id === selectedId);
  const selected = selectedOwned ?? selectedCatalogue;
  const dialogTitle =
    dialog?.kind === 'points'
      ? 'GP 모으는 법'
      : dialog?.kind === 'allocate'
        ? '기존 GP 배분'
        : selected?.nameKo;

  const selectFigure = (id: string) => {
    recruit.reset();
    levelUp.reset();
    setNotice('');
    setDialog({ kind: 'figure', id });
  };
  const handleRecruit = (figure: GreatFigureTypeResponse) => {
    recruit.mutate(
      { figureId: figure.id },
      {
        onSuccess: () => {
          setNotice(
            `${figure.nameKo}${figure.id === 'gf-047' ? '의 유산 기록을 등록했어요.' : ' 영입을 완료했어요.'}`,
          );
          setDialog(undefined);
        },
      },
    );
  };

  const listQuery = view === 'owned' ? owned : catalogue;

  return (
    <section className="flex h-full flex-col bg-gray-50" aria-labelledby="great-figure-title">
      <header className="border-b border-gray-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <h1 id="great-figure-title" className="text-lg font-bold text-gray-900">
            위인 도감
          </h1>
          <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'points' })}>
            GP 모으는 법
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            aria-label="위인 계열"
            className="min-h-10 rounded-lg border border-gray-300 bg-white px-2 text-sm"
            value={career}
            onChange={(event) => setCareer(event.target.value as GreatFigureCareerTrack | '')}
          >
            <option value="">전체 계열</option>
            {pointCareers.map((track) => (
              <option key={track} value={track}>
                {careerDetails[track].label}
              </option>
            ))}
          </select>
          {career && (
            <p className="rounded-lg bg-purple-50 px-3 py-2 text-sm font-semibold tabular-nums text-purple-900">
              {GREAT_FIGURE_GP_TRACK_LABELS[career]}{' '}
              {activeBalance === undefined ? '—' : number.format(activeBalance)}
            </p>
          )}
          {canAllocate && (
            <Button variant="outline" size="sm" onClick={() => setDialog({ kind: 'allocate' })}>
              기존 공용 GP {number.format(commonPoints)} 배분
            </Button>
          )}
        </div>
        {wallet.isError && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            GP 잔액을 불러오지 못했어요.{' '}
            <button type="button" className="underline" onClick={() => void wallet.refetch()}>
              다시 시도
            </button>
          </p>
        )}
      </header>

      <nav className="flex border-b border-gray-200 bg-white" aria-label="위인 보기">
        {(
          [
            ['catalogue', '전체 위인'],
            ['owned', owned.data ? `보유 위인 ${ownedFigures.length}명` : '보유 위인'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={
              view === id
                ? 'border-primary-600 text-primary-700 flex-1 border-b-2 py-3 font-bold'
                : 'flex-1 py-3 font-medium text-gray-600'
            }
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {notice && (
          <p role="status" className="mb-3 text-sm font-medium text-green-800">
            {notice}
          </p>
        )}
        {listQuery.isPending && <p role="status">위인 목록을 불러오고 있어요…</p>}
        {listQuery.isError && (
          <p role="alert" className="text-sm text-red-700">
            위인 목록을 불러오지 못했어요.{' '}
            <button type="button" className="underline" onClick={() => void listQuery.refetch()}>
              다시 시도
            </button>
          </p>
        )}
        {view === 'owned' &&
          (owned.data && visibleOwned.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-600">
              {career ? '이 계열에 보유한 위인이 없어요.' : '아직 영입한 위인이 없어요.'}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {visibleOwned.map((figure) => (
                <FigureCard key={figure.figureId} figure={figure} onSelect={selectFigure} />
              ))}
            </div>
          ))}
        {view === 'catalogue' && (
          <label>
            <input
              type="checkbox"
              checked={eligibleOnly}
              onChange={(e) => filterEligible(e.target.checked)}
            />
            지금 영입 가능한 위인만 보기{' '}
            {eligibleOnly &&
              visibleCatalogue.length === 0 &&
              ' · 이 분야의 GP와 해금 조건을 확인하세요.'}
          </label>
        )}
        {view === 'catalogue' && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {visibleCatalogue.map((figure) => (
              <FigureCard key={figure.id} figure={figure} onSelect={selectFigure} />
            ))}
          </div>
        )}
      </div>

      <Modal isOpen={dialog !== undefined} onClose={() => setDialog(undefined)} title={dialogTitle}>
        {dialog?.kind === 'points' && (
          <FigurePointGuide
            initialCareer={career || undefined}
            wallet={wallet.data}
            onNavigate={() => setDialog(undefined)}
          />
        )}
        {dialog?.kind === 'allocate' && (
          <FigurePointAllocation
            total={commonPoints}
            available={canAllocate}
            onComplete={() => {
              setNotice('공용 GP를 배분했어요.');
              setDialog(undefined);
            }}
          />
        )}
        {dialog?.kind === 'figure' && selectedOwned && (
          <div className="space-y-4">
            <FigureProfile figure={selectedOwned} />
            <Assignment key={selectedOwned.figureId} figure={selectedOwned} />
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
              <strong>
                Lv.{selectedOwned.level} · {number.format(selectedOwned.exp)}
                {selectedOwned.level < 10 && selectedOwned.nextLevelExp
                  ? ` / ${number.format(selectedOwned.nextLevelExp)}`
                  : ''}{' '}
                XP
              </strong>
              {selectedOwned.trainingPreview && (
                <p className="mt-1">다음 레벨 · {selectedOwned.trainingPreview}</p>
              )}
              {selectedOwned.level < 10 && (
                <p className="mt-1">
                  {selectedOwned.admissionProgress ? (
                    <>
                      {selectedOwned.figureId === 'gf-047'
                        ? '유산 등록 후'
                        : '담당 효과가 적용되는 동안'}{' '}
                      유료 입장 {number.format(selectedOwned.admissionProgress.count)} /{' '}
                      {number.format(selectedOwned.admissionProgress.target)}명 · 달성하면 20 XP.
                      이후 6,000명마다 20 XP를 받아요.
                    </>
                  ) : selectedOwned.support?.key === 'medical' ? (
                    '동물병원 배정 중 관람객이 다녀간 전시를 60분간 행복 50 초과, 스트레스 경고 없이 유지하면 10 XP를 받아요. 회복 급식과 합쳐 병원당 1시간에 한 번, 24시간에 최대 20 XP예요.'
                  ) : (
                    '업무를 맡기면 경험치가 쌓여요.'
                  )}{' '}
                  부족한 1 XP당 10골드로 훈련할 수 있어요.
                </p>
              )}
            </div>
            {levelUp.error && (
              <p role="alert" className="text-sm text-red-700">
                {levelUp.error.message}
              </p>
            )}
            <Button
              className="w-full"
              onClick={() => levelUp.mutate(selectedOwned)}
              isLoading={levelUp.isPending}
              disabled={selectedOwned.level >= 10}
            >
              {selectedOwned.level >= 10
                ? '최대 레벨'
                : selectedOwned.trainingGold !== undefined
                  ? `${selectedOwned.figureId === 'gf-047' ? '기록 정리' : '훈련'} · ${number.format(selectedOwned.trainingGold)}골드`
                  : '골드로 레벨업'}
            </Button>
          </div>
        )}
        {dialog?.kind === 'figure' && !selectedOwned && selectedCatalogue && (
          <RecruitDetail
            figure={selectedCatalogue}
            points={balances?.[selectedCatalogue.pointTrack]}
            onRecruit={() => handleRecruit(selectedCatalogue)}
            isRecruiting={recruit.isPending}
            error={recruit.error?.message}
          />
        )}
        {dialog?.kind === 'figure' && (selectedId === 'gf-020' || selectedId === 'gf-037') && (
          <HerbivoreExhibition />
        )}
      </Modal>
    </section>
  );
}

function FigureCard({
  figure,
  onSelect,
}: {
  figure: GreatFigureResponse | GreatFigureTypeResponse;
  onSelect: (id: string) => void;
}) {
  const rarity = rarities[figure.rarity];
  const job = jobs[figure.job];
  const owned = 'level' in figure;
  const status = owned
    ? `Lv.${figure.level}`
    : figure.isOwned
      ? '보유'
      : figure.canRecruit
        ? '영입 가능'
        : figure.isUnlocked
          ? 'GP 부족'
          : '조건 미달';

  return (
    <button
      type="button"
      onClick={() => onSelect(owned ? figure.figureId : figure.id)}
      className={`min-w-0 rounded-xl border-2 p-3 text-center transition-transform active:scale-95 ${rarity?.style ?? 'border-gray-200 bg-white'}`}
    >
      <span
        aria-hidden="true"
        className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-white text-2xl shadow-sm"
      >
        {job?.icon ?? '👤'}
      </span>
      <strong className="block text-gray-900">{figure.nameKo}</strong>
      <span className="mt-1 block text-xs text-gray-700">
        {rarity?.label ?? figure.rarity} · {status}
      </span>
      {!owned && !figure.isOwned && (
        <span className="mt-1 block text-sm font-medium text-purple-800">
          {number.format(figure.recruitCost)} {GREAT_FIGURE_GP_TRACK_LABELS[figure.pointTrack]}
        </span>
      )}
    </button>
  );
}

function Assignment({ figure: f }: { figure: GreatFigureResponse }) {
  const assign = useAssignGreatFigure();
  const release = useUnassignGreatFigure();
  const [target, setTarget] = useState('');
  if (!f.support?.assigned) return null;
  const choices = f.facilities ?? [];
  const id = choices.find((b) => b.id === target)?.id ?? choices[0]?.id;
  return (
    <div className="space-y-2 text-sm text-gray-800">
      {f.assignedBuildingId ? (
        <div className="flex items-center justify-between gap-2">
          <strong>
            {choices.find((b) => b.id === f.assignedBuildingId)?.name ?? f.support.target} 담당
          </strong>
          <Button
            isLoading={release.isPending}
            onClick={() => release.mutate(f.assignedBuildingId!)}
          >
            배정 해제
          </Button>
        </div>
      ) : id ? (
        <div className="flex items-center gap-2">
          <select
            aria-label="지원할 시설"
            className="min-w-0 flex-1 rounded-lg border p-2"
            value={id}
            onChange={(e) => setTarget(e.target.value)}
          >
            {choices.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <Button
            isLoading={assign.isPending}
            onClick={() => assign.mutate({ buildingId: id, greatFigureId: f.id })}
          >
            배정
          </Button>
        </div>
      ) : (
        <p>배정할 수 있는 빈 시설이 없어요. 필요한 시설은 {f.support.target}입니다.</p>
      )}
      {(assign.error || release.error) && (
        <p role="alert" className="text-red-700">
          {(assign.error ?? release.error)?.message}
        </p>
      )}
    </div>
  );
}

function FigureProfile({ figure }: { figure: GreatFigureResponse | GreatFigureTypeResponse }) {
  return (
    <div className="space-y-2 text-center">
      <span
        aria-hidden="true"
        className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-purple-50 text-3xl"
      >
        {jobs[figure.job]?.icon ?? '👤'}
      </span>
      <Badge variant="default">
        {rarities[figure.rarity]?.label ?? figure.rarity} · {jobs[figure.job]?.label ?? figure.job}
      </Badge>
      <p className="text-sm text-gray-700">{figure.description}</p>
      {figure.support && (
        <div className="mt-2 rounded-lg bg-green-50 p-3 text-left text-sm text-green-950">
          <p>
            보유 · {figure.support.held} {figure.support.heldPercent}%
          </p>
          {figure.support.assigned && (
            <p>
              {figure.support.target} 배정 · {figure.support.assigned}{' '}
              {figure.support.assignedPercent}%
            </p>
          )}
          {'activeSynergies' in figure &&
            figure.activeSynergies?.map((s) => (
              <p key={s.name + s.label}>
                {s.name} · {s.label} {s.percent}%
              </p>
            ))}
          <p className="mt-1 text-xs">
            같은 효과는 보유·배정·관계별 최댓값을 합쳐요.{' '}
            {figure.support.assigned ? '배정 효과' : '보유 효과'}의 합계는 최대 {figure.support.cap}
            %예요.
          </p>
        </div>
      )}
      {figure.quote && <p className="text-sm italic text-gray-500">“{figure.quote}”</p>}
    </div>
  );
}

function RecruitDetail({
  figure,
  points,
  onRecruit,
  isRecruiting,
  error,
}: {
  figure: GreatFigureTypeResponse;
  points?: number;
  onRecruit: () => void;
  isRecruiting: boolean;
  error?: string;
}) {
  const { recruitCost, pointTrack } = figure;
  const canAfford = points !== undefined && points >= recruitCost;
  const unit = GREAT_FIGURE_GP_TRACK_LABELS[pointTrack];
  const activity = careerDetails[pointTrack];
  const action = figure.id === 'gf-047' ? '유산 기록 등록' : '영입하기';
  const personalStory = personalStoryLinks[figure.id];

  return (
    <div className="space-y-4">
      <FigureProfile figure={figure} />
      <div className="rounded-lg bg-gray-100 p-3 text-sm">
        <p className="font-semibold text-gray-900">
          영입 조건 · {figure.isUnlocked ? '달성' : '미달성'}
        </p>
        <p className="mt-1 text-gray-700">{figure.unlockRequirement}</p>
        {!figure.isUnlocked && personalStory && (
          <Link
            to={`/story?chapter=${personalStory}`}
            className="text-primary-700 mt-1 inline-block font-medium underline"
          >
            {personalStory.startsWith('side-') ? '동료 후일담 보기' : '시즌 기록 보기'}
          </Link>
        )}
      </div>
      {!figure.isOwned && (
        <div className="rounded-lg bg-purple-50 p-3 text-sm text-purple-900">
          <p className="font-semibold">
            영입 비용 {number.format(recruitCost)} {unit}
          </p>
          {points !== undefined && (
            <>
              <progress
                aria-label={`${unit} 영입 진행`}
                className="mt-2 block h-2 w-full accent-purple-700"
                max={recruitCost}
                value={Math.min(points, recruitCost)}
              />
              <p className="mt-1" aria-live="polite">
                보유 {number.format(points)} {unit}
                {!canAfford && ` · ${number.format(recruitCost - points)} ${unit} 부족`}
              </p>
            </>
          )}
          {!canAfford && (
            <Link to={activity.href} className="mt-2 inline-block font-medium underline">
              {activity.action}
            </Link>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <Button
        className="w-full"
        onClick={onRecruit}
        isLoading={isRecruiting}
        disabled={!figure.isUnlocked || !figure.canRecruit || !canAfford}
      >
        {figure.isOwned ? '등록 완료' : action}
      </Button>
    </div>
  );
}

function HerbivoreExhibition() {
  const exhibition = useThemedExhibition();
  const toggle = useSetThemedExhibition();
  const state = exhibition.data;
  const dinosaurs: Record<string, string> = {
    brachiosaurus: '브라키오사우루스',
    diplodocus: '디플로도쿠스',
    argentinosaurus: '아르젠티노사우루스',
    parasaurolophus: '파라',
    iguanodon: '이구아노돈',
    triceratops: '트리케라톱스',
  };

  return (
    <section className="mt-4 space-y-2 rounded-lg border border-gray-200 p-3 text-sm">
      <h3 className="font-bold text-gray-900">
        {state?.giants?.selected ? '거대한 발자국전' : '초식 친구전'}
      </h3>
      {exhibition.isPending && <p role="status">전시 상태를 확인하고 있어요…</p>}
      {exhibition.error && (
        <p role="alert" className="text-red-700">
          전시 상태를 불러오지 못했어요.{' '}
          <button type="button" className="underline" onClick={() => void exhibition.refetch()}>
            다시 시도
          </button>
        </p>
      )}
      {state && (
        <>
          <p>
            {state.giants?.selected
              ? '브라키오사우루스·디플로도쿠스·아르젠티노사우루스'
              : '파라·이구아노돈·트리케라톱스'}
            가 모두 관람 가능하면 수요가 {state.giants?.selected ? 6 : 3}% 올라요.
          </p>
          {state.giants && (
            <>
              {!state.giants.selected && !!state.giants.missing.length && (
                <p>
                  거대한 발자국전에 필요한 전시 ·{' '}
                  {state.giants.missing.map((id) => dinosaurs[id]).join(' · ')}
                </p>
              )}
              <Button
                size="sm"
                variant="outline"
                isLoading={toggle.isPending}
                onClick={() => toggle.mutate(state.giants?.selected ? true : 'giant-footprints')}
              >
                {state.giants.selected ? '초식 친구전 선택' : '거대한 발자국전 선택'}
              </Button>
            </>
          )}
          {state.unlocked ? (
            <>
              <p role="status">
                {state.active ? '운영 중' : state.enabled ? '전시 준비 중' : '미운영'}
              </p>
              {state.missingSpecies.length > 0 && (
                <p>{state.missingSpecies.map((id) => dinosaurs[id] ?? id).join('·')} 전시 필요</p>
              )}
              <Button
                size="sm"
                variant="outline"
                isLoading={toggle.isPending}
                onClick={() => toggle.mutate(!state.enabled)}
              >
                {state.enabled ? '테마 전시 해제' : '테마 전시 선택'}
              </Button>
            </>
          ) : (
            <Link
              to="/research?technology=ops-exhibitions&level=1"
              className="text-primary-700 font-medium underline"
            >
              테마 전시 기획 Lv.1 연구 보기
            </Link>
          )}
        </>
      )}
      {toggle.error && (
        <p role="alert" className="text-red-700">
          {toggle.error.message}
        </p>
      )}
    </section>
  );
}

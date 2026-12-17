import {
  AVIARY_STAGES,
  GIANT_CARE_RESEARCH,
  dinosaurWelfareProfile,
  experimentalHybridHabitatRequirements,
  getBuildingById,
  getDinosaurWelfareSpace,
  getTechnology,
  hybridAffinityStress,
} from '@dino-park/game-data';
import type { ExperimentalHybridIdentity } from '@dino-park/shared';

function researchName(id: string, level: number) {
  return `${getTechnology(id)?.name ?? '사육 연구'} Lv.${level}`;
}

export function HybridHabitats({ lineage }: { lineage: ExperimentalHybridIdentity }) {
  const requirements = experimentalHybridHabitatRequirements(lineage.species);
  if (!requirements.length) return null;
  const profile = dinosaurWelfareProfile(lineage.species, lineage);
  const multiple = requirements.length > 1;
  return (
    <div className="mt-1 space-y-1 text-xs leading-relaxed">
      {multiple && !lineage.affinity && (
        <p>태어날 때 환경별 적응도가 정해져요. 전시할 곳은 배치할 때 고르세요.</p>
      )}
      {requirements.map(
        ({ environment, typeId, minimumLevel, care, giantCareLevel, securityPoints }) => {
          const name = getBuildingById(typeId)?.nameKo ?? '서식지';
          const affinity = lineage.affinity?.[environment];
          const space = getDinosaurWelfareSpace(profile.size, environment);
          const flight = environment === 'flight';
          const unit = flight ? '점' : '칸';
          const stage =
            flight &&
            AVIARY_STAGES.find(
              (s) =>
                s.flightPoints >= space.minimum && (profile.size !== 'giant' || s.giantLimit > 0),
            );
          return (
            <details key={typeId} className="rounded-md bg-amber-900/5 px-2">
              <summary className="cursor-pointer py-2 font-semibold">
                {name} Lv.{minimumLevel}
                {stage && ` · ${stage.stage}단계`}
                {multiple && affinity !== undefined && (
                  <>
                    {' '}
                    · 적응도 {affinity}% · 스트레스 +{hybridAffinityStress(lineage, environment)}
                  </>
                )}
              </summary>
              <div className="pb-2">
                <p>
                  {[
                    care && researchName(care.technologyId, care.level),
                    giantCareLevel > 0 && researchName(GIANT_CARE_RESEARCH, giantCareLevel),
                    securityPoints > 0 && `보안 ${securityPoints}점`,
                    profile.policy === 'solitary' && '단독 사육',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p>
                  {flight ? '비행 공간' : '사육 공간'} 최소 {space.minimum}
                  {unit} · 적정 {space.adequate}
                  {unit}
                </p>
              </div>
            </details>
          );
        },
      )}
    </div>
  );
}

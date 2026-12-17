import { getDinosaurById, getFreeSurveySpot, SCOUT_REGIONS } from '@dino-park/game-data';

export const discoveryMission = (spotId: string) => 'discovery:' + spotId;

export const speciesName = (id: string) => getDinosaurById(id)?.nameKo ?? id;
export const percent = (basisPoints: number) => `${basisPoints / 100}%`;

export const discoveryLocations = SCOUT_REGIONS.flatMap((region) =>
  region.spots.flatMap((spot) => {
    const survey = getFreeSurveySpot(spot.id);
    if (!survey) return [];
    return survey.candidates.map((candidate) => ({
      region,
      spot,
      candidate,
      fuel: survey.fuel,
    }));
  }),
);

export function discoveryLink(spotId: string, speciesId: string, growthReturnPath?: string) {
  const params = new URLSearchParams({
    mission: discoveryMission(spotId),
    spot: spotId,
    candidate: speciesId,
  });
  if (growthReturnPath) {
    params.set('from', 'growth');
    params.set(
      'stage',
      new URL(growthReturnPath, 'https://park.local').searchParams.get('stage') ?? '49',
    );
  }
  return '/exploration?' + params;
}

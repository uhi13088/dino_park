import { getFreeSurveySpot } from '@dino-park/game-data';

export const discoveryId = (spotId: string) => 'discovery:' + spotId;

// Crediting a survey never creates a receipt for the site's fixed or tutorial objectives.
export const discoverySite = (missionId: string, spotId: string) =>
  missionId === discoveryId(spotId) ? getFreeSurveySpot(spotId) : undefined;

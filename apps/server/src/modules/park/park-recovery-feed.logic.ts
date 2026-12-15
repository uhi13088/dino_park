import { STARTER_PARK } from '@dino-park/game-data';
import { habitatAt, habitatPlacementWelfare } from '../dinosaur/dinosaur-welfare-placement.logic';
import {
  admissionSnapshot,
  currentDinosaurState,
  type AdmissionWorld,
} from './park-admission.logic';
import { habitatFenceCuts } from './park-fence-state';
import { readRecoveryOpening } from './park-recovery.state';

export const STARTER_RECOVERY_FEED_FLAG = 'park-recovery-starter-feed';

export function starterRecoveryFeedDinosaur(
  park: AdmissionWorld,
  at: number,
  snapshot?: ReturnType<typeof admissionSnapshot>,
) {
  if (park.admissionCareCompleted || readRecoveryOpening(park.recoveryOpening)) return undefined;
  const opening = snapshot ?? admissionSnapshot(park, at);
  if (opening.canOpen) return undefined;
  return park.dinosaurs.find((dinosaur) => {
    if (
      dinosaur.isRelief ||
      dinosaur.speciesId !== STARTER_PARK.dinosaur.speciesId ||
      !opening.exhibitedDinosaurIds.includes(dinosaur.id) ||
      currentDinosaurState(dinosaur, at, park).hunger === 0
    )
      return false;
    const habitat = habitatAt(park.buildings, { x: dinosaur.positionX, y: dinosaur.positionY });
    if (!habitat) return false;
    return (
      habitatPlacementWelfare(
        habitat,
        park.dinosaurs,
        dinosaur,
        at,
        habitatFenceCuts(park.fenceLayout, habitat.id),
      )?.status === 'allowed'
    );
  });
}

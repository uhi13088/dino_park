import type { ParkRideTrainingView } from '@dino-park/shared';
import type { Prisma } from '@prisma/client';
import {
  admissionSnapshot,
  type AdmissionWorld,
  type AdmissionDinosaur,
} from './park-admission.logic';
import { candidateForRide, rideCareIssue } from './park-rides.logic';

type TrainingPark = { id: string; userId: string; level: number; leaderId: string | null };
export type RideTraining = {
  active: { dinosaurId: string; remainingMs: number } | null;
  completed: string[];
};

const trainingKey = (park: TrainingPark) => ({
  userId: park.userId,
  flagId: 'ride-training-v1:' + park.id,
});

// All reads and writes are serialized by settleInTransaction's park lock.
export async function loadRideTraining(
  tx: Prisma.TransactionClient,
  park: TrainingPark,
): Promise<RideTraining> {
  const blank = { active: null, completed: [] };
  if (park.leaderId !== 'mateo' || park.level < 10) return blank;
  const key = trainingKey(park);
  const [row] = await tx.storyFlag.findMany({
    where: { userId: key.userId, flagId: { in: [key.flagId] } },
    select: { value: true },
  });
  return row ? (row.value as unknown as RideTraining) : blank;
}

export async function saveRideTraining(
  tx: Prisma.TransactionClient,
  park: TrainingPark,
  value: RideTraining,
) {
  const key = trainingKey(park);
  await tx.storyFlag.upsert({
    where: { userId_flagId: key },
    create: { ...key, value },
    update: { value },
  });
}

export function trainingView(
  park: AdmissionWorld,
  snapshot: ReturnType<typeof admissionSnapshot>,
  dinosaur: AdmissionDinosaur,
  at: number,
  state: RideTraining,
): ParkRideTrainingView | undefined {
  const plan = candidateForRide(dinosaur)?.training;
  if (!plan) return;
  if (state.completed.includes(dinosaur.id))
    return { ...plan, status: 'completed', remainingSeconds: 0 };
  const current = state.active?.dinosaurId === dinosaur.id ? state.active : null;
  const reason =
    plan.reason ??
    ((park.level ?? 0) < plan.unlockLevel
      ? '파크 Lv.' + plan.unlockLevel + '부터 훈련할 수 있어요.'
      : state.active && !current
        ? '진행 중인 훈련을 먼저 마쳐주세요.'
        : snapshot.isRecovery
          ? '정상 운영으로 돌아오면 훈련할 수 있어요.'
          : rideCareIssue(park, snapshot, dinosaur, at));
  return {
    ...plan,
    reason,
    status: current ? (reason ? 'paused' : 'training') : reason ? 'locked' : 'available',
    remainingSeconds: current ? Math.ceil(current.remainingMs / 1000) : plan.seconds,
  };
}

export function advanceRideTraining(
  state: RideTraining,
  park: AdmissionWorld,
  start: number,
  end: number,
) {
  const active = state.active;
  if (!active || start >= end) return false;
  const dinosaur = park.dinosaurs.find(({ id }) => id === active.dinosaurId);
  if (!dinosaur) {
    state.active = null;
    return true;
  }
  if (
    trainingView(park, admissionSnapshot(park, start), dinosaur, start, state)?.status !==
    'training'
  )
    return false;
  active.remainingMs -= end - start;
  if (active.remainingMs <= 0) {
    state.completed.push(active.dinosaurId);
    state.active = null;
  }
  return true;
}

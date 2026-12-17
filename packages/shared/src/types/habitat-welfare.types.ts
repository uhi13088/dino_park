import type { DinosaurSize } from './dinosaur.types';

export type DinosaurWelfareEnvironment = 'land' | 'water' | 'flight';
export type DinosaurWelfareSensitivity = 'adaptive' | 'normal' | 'sensitive';
export type DinosaurWelfarePolicy = 'group' | 'same-species' | 'solitary';

export interface DinosaurWelfareTraits {
  size: DinosaurSize | 'tiny';
  group:
    | 'herbivore'
    | 'carnivore'
    | 'managed-herbivore'
    | 'hybrid-carnivore'
    | 'pterosaur'
    | 'marine';
  companions: number;
  sensitivity: DinosaurWelfareSensitivity;
  policy: DinosaurWelfarePolicy;
}

export interface DinosaurWelfareProfile extends DinosaurWelfareTraits {
  dinosaurId?: string;
  affinityStress?: number;
  speciesId: string;
  speciesName: string;
}

export interface DinosaurWelfareIssue {
  code:
    | 'affinity'
    | 'group'
    | 'solitary'
    | 'same-species'
    | 'minimum-space'
    | 'adequate-space'
    | 'missing-companions'
    | 'occupant-limit'
    | 'giant-area'
    | 'giant-limit'
    | 'placement';
  amount?: number;
  environment?: DinosaurWelfareEnvironment;
  dinosaurId?: string;
  speciesId?: string;
  speciesName?: string;
  message?: string;
}

export interface DinosaurWelfareOccupant {
  dinosaurId?: string;
  affinityStress?: number;
  speciesId: string;
  speciesName: string;
  missingCompanions: number;
  targetStress: number;
  sensitivity: DinosaurWelfareSensitivity;
}

export interface DinosaurWelfareAssessment {
  status: 'allowed' | 'warning' | 'blocked';
  issues: DinosaurWelfareIssue[];
  occupants: DinosaurWelfareOccupant[];
}

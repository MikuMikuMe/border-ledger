export interface ChangedPathClassification {
  needsAndroid: boolean;
  webOnly: boolean;
  reason: 'app-change' | 'unknown-change' | 'web-only-change' | 'no-changed-paths';
  appPaths: string[];
  webPaths: string[];
  unknownPaths: string[];
}

export function classifyChangedPaths(changedPaths: string[]): ChangedPathClassification;
export function parseChangedPathsFromDiffZ(output: string): string[];

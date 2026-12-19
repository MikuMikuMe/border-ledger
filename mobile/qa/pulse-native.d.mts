export function assertNativeResult(options: {
  tree: string; packageName: string; route: string; expected: string; query?: string; ime?: boolean; width: number; height: number;
}): string;
export function refreshResult(log: string, route: string, previous: number): { route: string; revision: number; expected: string };
export function priorRevision(log: string): number;
export function linkFrames(raw: string, pkg: string, timeline: string): { frameId: string; displayFrameId: string; endNs: number }[];

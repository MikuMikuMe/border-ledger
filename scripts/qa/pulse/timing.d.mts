export function correlate(trace: unknown): {
  total: number;
  usable: number;
  presented: number;
  samples: Array<{
    id: string | null;
    action: string | null;
    status: 'failed' | 'probe' | 'presented';
    reason?: string;
    feedbackMs?: number;
    usableMs?: number;
    presentedMs?: number;
    frameId?: string;
  }>;
};

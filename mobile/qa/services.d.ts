import type { seedLedger } from './seed.mjs';

type Owner = { userId: string; ledgerId: string };
type Operation = { operationId: string; kind: string; status: string };
export function initialize(data: ReturnType<typeof seedLedger>, timing?: boolean, identity?: Owner): void;
export function setConditions(next: { network?: 'online' | 'slow' | 'offline'; provider?: 'answers' | 'refuses' }): void;
export function useStoredDisplay(module: Pick<typeof import('../src/native/specs/NativePreferences').default, 'getSnapshot' | 'updateDisplay' | 'onChanged'> | undefined): void;
export const Preferences: Pick<typeof import('../src/native/specs/NativePreferences').default, 'getSnapshot' | 'updateDisplay' | 'onChanged'>;
export const Session: { readOperations(): Promise<Operation[]>; queryOperation(query: { operationId: string }): Promise<Operation | null> };
export const Analysis: { executePulse(body: string): Promise<string> };
export const Ledger: {
  refreshSnapshot(): Promise<unknown>;
  readReport(query: object): Promise<{ convertedTotals: { confirmedMinorUnits: string } | null }>;
  readReportEvidence(query: object): Promise<string>;
  startManualWrite(id: string, action: string, body: string): Promise<Operation>;
  resumeManualWrite(id: string): Promise<Operation>;
};

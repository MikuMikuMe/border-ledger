import type {ChartSelection} from './chart-evidence';
import type {ReportWindow} from '../src/domain/types';

export type HomeState = {
  preset: ReportWindow['key'];
  custom: ReportWindow | null;
  selection?: ChartSelection;
  day?: string;
  dayOnly?: boolean;
  currency?: string;
  grouping: 'daily' | 'weekly' | 'monthly';
  mode: 'chart' | 'quick_look';
  defaultApplied?: boolean;
  original?: boolean;
  scroll: number;
  focus?: string;
  includeProvisional: boolean;
  /** The person finished their look, so Home hides its amounts until asked. */
  done?: boolean;
};

export function freshHome(): HomeState {
  return {preset: 'month', custom: null, grouping: 'daily', mode: 'chart', scroll: 0, includeProvisional: false};
}

export type EvidenceScope = {
  selection?: ChartSelection;
  day?: string;
  throughDay?: string;
  paymentId?: string;
  periodKey?: import('./spending-periods').PeriodKey;
  budgetMode?: 'tracking' | 'envelope';
  budgetRevision?: number;
  returnKey?: string;
};

export type HomeNavigation = {
  state: HomeState;
  update(change: Partial<HomeState>): void;
  visible: boolean;
  identity: {userId: string; ledgerId: string} | null;
  openActivity(scope?: EvidenceScope): void;
  ask(scope: ChartSelection, evidence?: Omit<EvidenceScope, 'selection'>): void;
  review(): void;
  add(): void;
};

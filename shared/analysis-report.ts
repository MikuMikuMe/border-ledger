import type {AnalysisFx} from './analysis-currency';
import type {SpendingComparison} from './spending-comparison';
import type {MerchantHighlights,MerchantPatterns} from './merchant-patterns';

export type AnalysisReportData = {
  comparison?:SpendingComparison|null;
  reportingCurrency?:string|null;
  fx?:AnalysisFx;
  merchants?:MerchantHighlights[];
  merchantPatterns?:MerchantPatterns;
};

export type AnalysisRun = Omit<AnalysisReportData,'merchantPatterns'> & {analysis:string};

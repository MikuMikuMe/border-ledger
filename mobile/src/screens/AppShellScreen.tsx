import {AnalysisScreen} from './AnalysisScreen';
import {BudgetRoute} from '../features/budget/BudgetRoute';
import React, {useState} from 'react';
import {useIsFocused} from '@react-navigation/native';
import type {ShellDestination} from '@/features/auth/authModel';
import {FinanceScreen} from './FinanceScreen';
import {ManualConfirmation} from '../features/finance/ManualConfirmation';
import type {AddRequest} from '../features/finance/ManualTransactions';
import {DetailsScreen} from './DetailsScreen';
import {ToolsScreen} from './ToolsScreen';
import {WealthScreen} from './WealthScreen';
import {CategoriesScreen} from './CategoriesScreen';
import type {SpendingAnalysisScope, CategoryEvidence} from '../features/budget/AnalysisContent';
import {freshHome, type HomeNavigation} from '../../../shared/pulse-navigation';
import {ShellNavigation, type Page, type RouteScope} from './ShellNavigation';

type Props = {dark: boolean; identity?: HomeNavigation['identity']; initialDestination: ShellDestination; onAbout(): void; onSignOut(): Promise<void>};
function RecurringPanel({dark, isFocused}: {dark: boolean; isFocused: boolean}) {
  const [recurringId, setRecurringId] = useState<string | null>(null);
  return <>
    <FinanceScreen dark={dark} destination="recurring" isFocused={isFocused} onOpenRecurring={setRecurringId}/>
    <DetailsScreen dark={dark} destination="recurring" recurringId={recurringId} onCloseRecurring={() => setRecurringId(null)}/>
  </>;
}
function DestinationPanel({dark, selected, onOpen, isFocused, addRequest, analysisCategory, onExplainPeriod, home, evidence}: {dark: boolean; selected: Exclude<Page, 'analysis' | 'categories' | 'recurring'>; onOpen(page: Page): void; isFocused: boolean; addRequest: AddRequest | null; home: HomeNavigation; evidence: RouteScope; analysisCategory?: CategoryEvidence; onExplainPeriod(scope: SpendingAnalysisScope): void}) {
  if (selected === 'budget') return <BudgetRoute dark={dark} home={home} entry={evidence}/>;
  if (selected === 'wealth') return <WealthScreen dark={dark} isFocused={isFocused}/>;
  if (selected === 'overview' || selected === 'activity') return <FinanceScreen dark={dark} destination={selected} home={home} evidence={evidence} isFocused={isFocused} addRequest={addRequest} analysisCategory={analysisCategory} onExplainPeriod={onExplainPeriod} onOpenReview={() => onOpen('review')}/>;
  if (selected === 'review' || selected === 'accounts') return <DetailsScreen dark={dark} destination={selected}/>;
  if (selected === 'more') return null;
  return <ToolsScreen identity={isFocused ? home.identity : null} dark={dark} destination={selected} onCapture={() => onOpen('capture')} onReview={home.review}/>;
}
export function AppShellScreen(props: Props) {
  const isFocused = useIsFocused();
  const [state, setState] = useState(freshHome);
  return <ManualConfirmation><ShellNavigation {...props} isFocused={isFocused} renderPage={(page, onOpen, addRequest, scrollToTop, scope, visible, add) => {
    const home: HomeNavigation = {
      state, update: change => setState(current => ({...current, ...change})),
      identity: props.identity ?? null, visible: isFocused && visible, add,
      review: () => onOpen('review'),
      openActivity: evidence => onOpen('activity', {...evidence, returnKey:'overview'}),
      ask: (selection, evidence) => onOpen('analysis', {...evidence, selection, returnKey:page, period:{from:selection.from,to:selection.to}}),
    };
    if (page === 'analysis') return <AnalysisScreen identity={home.identity} evidence={scope} onEvidence={evidence=>onOpen('activity',{...evidence,returnKey:'analysis'})} isFocused={isFocused && visible} dark={props.dark} scrollToTop={scrollToTop} scope={scope.period} onCategoryActivity={category => onOpen('activity', {category})}/>;
    if (page === 'recurring') return <RecurringPanel dark={props.dark} isFocused={isFocused && visible}/>;
    if (page === 'categories') return <CategoriesScreen dark={props.dark}/>;
    // Keep the settings editor's height and draft while its own subpage covers it.
    const active = isFocused && (visible || page === 'settings');
    return <DestinationPanel dark={props.dark} selected={page} home={home} evidence={scope} onOpen={onOpen} isFocused={active} addRequest={addRequest} analysisCategory={scope.category} onExplainPeriod={period => onOpen('analysis', {period})}/>;
  }}/></ManualConfirmation>;
}

import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const nativeAccessibility = vi.hoisted(() => ({ backHandlers: [] as Array<() => boolean> }));
const require = createRequire(new URL('../mobile/package.json', import.meta.url));
const React = require('react');
const { act, create } = require('react-test-renderer');

vi.mock('../mobile/node_modules/react-native/index.js', () => ({
  useWindowDimensions: () => ({fontScale:1.3}),
  Text: 'Text', View: 'View', Pressable: 'Pressable', TextInput: 'TextInput', ActivityIndicator: 'ActivityIndicator', Modal: 'Modal', ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView',
  AppState: { addEventListener: () => ({ remove() {} }) }, BackHandler: { addEventListener: (_event: string, handler: () => boolean) => { nativeAccessibility.backHandlers.push(handler); return { remove: () => { nativeAccessibility.backHandlers = nativeAccessibility.backHandlers.filter(value => value !== handler); } }; } },
  StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 }, TurboModuleRegistry: { getEnforcing: () => ({}) },
}));

const { WealthOverview, WealthInvestments, WealthCashFlow } = await import('../mobile/src/features/wealth/WealthViews');
const { decodeWealthCsvPreview, decodeWealthEvents, decodeWealthSnapshot } = await import('../mobile/src/features/wealth/model');
const { WealthScreen, decodeQuoteReceiptError, decodeWealthWriteFailure } = await import('../mobile/src/screens/WealthScreen');

type AccessibilityNode = { props: { accessibilityRole?: unknown; accessibilityLabel?: unknown; accessible?: unknown } };

const data = {
  asOf: '2026-11-02T12:00:00Z', stale: true, missingData: ['VTI price'],
  accounts: [{ id: 'brokerage', name: 'Long view', kind: 'brokerage', mode: 'holdings', currency: 'CAD' }],
  positions: [{ accountId: 'brokerage', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, quantity: '2', costBasisMinor: 18000, basisKnown: true, realizedGainMinor: 1000, valuation: null, marketValueMinor: null, unrealizedGainMinor: null }],
  cash: [{ accountId: 'brokerage', currency: 'CAD', amountMinor: 5000 }], totalByCurrency: { CAD: 5000 }, history: [], cashFlows: [],
  modifiedDietz: { value: null, available: false, reason: 'missing_start_valuation' }, quote: { configured: false, provider: null, lastRefreshedAt: null },
  csv: { template: null, previewId: null, rowCount: 0, errors: [], duplicates: [] },
};

const reactNativeAccessibilityRoles = new Set([
  'none', 'button', 'dropdownlist', 'togglebutton', 'link', 'search', 'image', 'keyboardkey', 'text', 'adjustable',
  'imagebutton', 'header', 'summary', 'alert', 'checkbox', 'combobox', 'menu', 'menubar', 'menuitem', 'progressbar',
  'radio', 'radiogroup', 'scrollbar', 'spinbutton', 'switch', 'tab', 'tabbar', 'tablist', 'timer', 'list', 'toolbar',
  'grid', 'pager', 'scrollview', 'horizontalscrollview', 'viewgroup', 'webview', 'drawerlayout', 'slidingdrawer', 'iconmenu',
]);

describe('Android Wealth views', () => {
  it('keeps dated aggregate liabilities separate from holdings and marks missing balances', () => {
    const snapshot = decodeWealthSnapshot(JSON.stringify({...data, accounts: [
      {id:'mortgage',name:'Mortgage',kind:'debt',mode:'aggregate',currency:'CAD',valueMinor:120200,valueState:'fresh',valueObservedAt:'2026-10-25'},
      {id:'home',name:'Home',kind:'manual_asset',mode:'aggregate',currency:'CAD',valueMinor:null,valueState:'missing'},
      {...data.accounts[0],valueMinor:900000,valueState:'fresh'},
    ]}));
    let tree: any;
    act(() => { tree = create(React.createElement(WealthOverview, {dark:false,data:snapshot,onAction:vi.fn()})); });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('Mortgage');
    expect(text).toContain('1,202.00\u00a0CAD');
    expect(text).toContain('2026-10-25');
    expect(text).toContain('Home');
    expect(text).not.toContain('9,000.00');
    act(() => tree.unmount());
  });

  it('shows the newest valuation date only after the new column widths have had two frames to mount', () => {
    const frames: (() => void)[] = [], scrollToEnd = vi.fn();
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => frames.push(frame));
    let tree: any;
    const history = [{ date: '2026-11-01', totals: { CAD: 5000 }, complete: true }];
    act(() => { tree = create(React.createElement(WealthOverview, { dark: true, data: { ...data, history }, onAction: vi.fn() }), { createNodeMock: () => ({ scrollToEnd }) }); });
    act(() => tree.root.findByType('ScrollView').props.onContentSizeChange(900, 160));
    frames.shift()!();
    expect(scrollToEnd).not.toHaveBeenCalled();
    frames.shift()!();
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
    act(() => tree.unmount());
    vi.unstubAllGlobals();
  });
  it('keeps a long history compact and reveals all dated observations on demand', () => {
    const history = Array.from({length: 15}, (_, index) => ({
      date: '2026-10-' + String(index + 1).padStart(2, '0'), totals: {CAD: 12000 + index}, complete: true,
    }));
    let tree: any;
    act(() => { tree = create(React.createElement(WealthOverview, { dark: true, data: {...data, history}, onAction: vi.fn() })); });
    const list = () => tree.root.findByProps({accessibilityLabel: 'Net worth history list'});
    const strip = tree.root.findByType('ScrollView');
    expect(tree.root.findAllByProps({accessibilityRole:'radio'})).toHaveLength(0);
    act(() => strip.props.onLayout({nativeEvent:{layout:{width:344}}}));
    expect(strip.props.snapToInterval).toBe(86);
    const dates = tree.root.findAllByProps({accessibilityRole:'radio'});
    expect(dates).toHaveLength(12);
    expect(dates.every((date:any)=>date.props.style.width===86)).toBe(true);
    expect(list().findAllByProps({accessible: true})).toHaveLength(3);
    const toggle = () => tree.root.findByProps({accessibilityLabel: 'All dated observations'});
    act(() => toggle().props.onPress());
    expect(toggle().props.accessibilityState.expanded).toBe(true);
    expect(list().findAllByProps({accessible: true})).toHaveLength(15);
    act(() => toggle().props.onPress());
    expect(list().findAllByProps({accessible: true})).toHaveLength(3);
    act(() => tree.unmount());
  });

  it('uses one accessible tab group to leave and return to Wealth Overview', async () => {
    const service = { read: vi.fn(async () => JSON.stringify(data)), startWrite: vi.fn(), onChanged: () => ({ remove() {} }) };
    let tree: any;
    await act(async () => { tree = create(React.createElement(WealthScreen, { dark: false, service })); });
    const tab = (label: string) => tree.root.findByProps({ accessibilityRole: 'tab', accessibilityLabel: label });
    expect(tab('Overview').props.accessibilityState.selected).toBe(true);
    for (const label of ['Investments', 'Cash flow']) {
      await act(async () => tab(label).props.onPress());
      expect(tab(label).props.accessibilityState.selected).toBe(true);
      expect(tree.root.findAllByProps({ accessibilityLabel: 'Open Wealth Overview' })).toHaveLength(0);
    }
    await act(async () => tab('Overview').props.onPress());
    expect(tab('Overview').props.accessibilityState.selected).toBe(true);
    await act(async () => tree.unmount());
  });

  it('shows a failed initial load message once with a retry action', async () => {
    const service = { read: vi.fn(async () => { throw new Error('unavailable'); }), startWrite: vi.fn(), onChanged: () => ({ remove() {} }) };
    let tree: any;
    await act(async () => { tree = create(React.createElement(WealthScreen, { dark: false, service })); await Promise.resolve(); await Promise.resolve(); });
    const messages = tree.root.findAll((node: any) => node.type === 'Text' && node.children.join('') === 'The native service could not load this view. Try again.');
    expect(messages).toHaveLength(1);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Retry Wealth' })).toHaveLength(1);
  });

  it('announces missing valuation coverage once beside Wealth Overview totals', async () => {
    const snapshot = { ...data, stale: false };
    const service = { read: vi.fn(async () => JSON.stringify(snapshot)), startWrite: vi.fn(), onChanged: () => ({ remove() {} }) };
    let tree: any;
    await act(async () => { tree = create(React.createElement(WealthScreen, { dark: true, service })); });
    expect(JSON.stringify(tree.toJSON()).match(/Some balances or prices are missing/g)).toHaveLength(1);
    await act(async () => tree.unmount());
  });

  it('shows stale and missing-value explanations instead of zeroes', () => {
    let tree: any;
    act(() => { tree = create(React.createElement(WealthOverview, { dark: false, data, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('last confirmed');
    expect(output).toContain('Unavailable');
    expect(output).toContain('VTI price');
  });

  it('displays a zero-decimal original currency at its actual scale', () => {
    let tree: any;
    const snapshot = { ...data, totalByCurrency: { JPY: 12500 } };
    act(() => { tree = create(React.createElement(WealthOverview, { dark: false, data: snapshot, onAction: vi.fn() })); });
    expect(JSON.stringify(tree.toJSON())).toContain('12,500\u00a0JPY');
    act(() => tree.unmount());
  });

  it('renders one labeled net-worth chart per original currency', () => {
    let tree: any;
    const multiCurrency = { ...data, history: [{ date: '2026-11-01', totals: { CAD: 5000, USD: 3100 }, complete: true }, { date: '2026-11-02', totals: { CAD: 5100, USD: null }, complete: false }] };
    act(() => { tree = create(React.createElement(WealthOverview, { dark: false, data: multiCurrency, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(tree.root.findAll((node: AccessibilityNode) => typeof node.props.accessibilityLabel === 'string' && String(node.props.accessibilityLabel).startsWith('CAD net worth history chart · '))).toHaveLength(1);
    expect(tree.root.findAll((node: AccessibilityNode) => typeof node.props.accessibilityLabel === 'string' && String(node.props.accessibilityLabel).startsWith('USD net worth history chart · '))).toHaveLength(1);
    expect(output).toContain('Unavailable');
  });

  it('updates a selected currency and date without borrowing a missing comparison',()=>{
    const history=[
      {date:'2026-11-01',complete:true,totals:{CAD:5000,USD:9200}},
      {date:'2026-11-02',complete:true,totals:{CAD:7100,USD:null}},
      {date:'2026-11-03',complete:false,totals:{CAD:7300,USD:9100}},
    ];
    let tree:any;
    act(()=>{tree=create(React.createElement(WealthOverview,{dark:true,data:{...data,totalByCurrency:{CAD:7300,USD:9400},history},onAction:vi.fn()}));});
    const series=(currency:string)=>tree.root.findAll((node:any)=>node.type==='Text' && node.props.accessibilityLabel?.startsWith(currency+' net worth history chart'))[0].parent;
    const copy=(currency:string)=>series(currency).findAllByType('Text').map((node:any)=>node.children.join('').replaceAll('\u00a0',' ')).join('\n');
    const choose=(currency:string,date:string)=>act(()=>series(currency).findAll((node:any)=>node.type==='Pressable' && node.props.accessibilityLabel.includes(date))[0].props.onPress());
    act(()=>tree.root.findAllByType('ScrollView').forEach((strip:any)=>strip.props.onLayout({nativeEvent:{layout:{width:344}}})));
    expect(copy('CAD')).not.toMatch(/73\.00 CAD/);
    expect(copy('USD')).toMatch(/91\.00 USD/);
    choose('CAD','Nov 3, 2026');
    expect(copy('CAD')).toMatch(/73\.00 CAD/);
    expect(copy('CAD')).toMatch(/Observed subtotal change · \+CAD\s2\.00/);
    expect(copy('USD')).toContain('Unavailable');
    expect(copy('USD')).not.toContain('Observed subtotal change');
    choose('CAD','Nov 2, 2026');
    expect(copy('CAD')).toMatch(/Change since Nov 1, 2026 · \+CAD\s21\.00/);
    expect(copy('CAD')).toContain('Nov 2, 2026 · Complete observation');
    expect(copy('USD')).toContain('Nov 3, 2026 · Known subtotal');
    choose('CAD','Nov 1, 2026');
    expect(copy('CAD')).toMatch(/50\.00 CAD/);
    expect(copy('CAD')).not.toContain('Change since');
  });

  it('preserves handler history coverage and labels known subtotals without treating them as full net worth', () => {
    const decoded = decodeWealthSnapshot(JSON.stringify({
      ...data,
      history: [
        { date: '2026-11-01', totals: { CAD: 5000 }, complete: false },
        { date: '2026-11-02', totals: { CAD: 5100 }, complete: true },
      ],
    }));
    expect(decoded.history.map(point => ({ date: point.date, complete: point.complete }))).toEqual([
      { date: '2026-11-01', complete: false },
      { date: '2026-11-02', complete: true },
    ]);
    let tree: any;
    act(() => { tree = create(React.createElement(WealthOverview, { dark: false, data: decoded, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('Known subtotal');
    expect(output).toContain('Complete observation');
    expect(tree.root.findAllByProps({ accessible: true }).map((node: AccessibilityNode) => String(node.props.accessibilityLabel)).some((label: string) => label.includes('Known subtotal'))).toBe(true);
  });

  it('presents native CAD balances without requesting conversion coverage',()=>{
    let tree:any;
    act(()=>{tree=create(React.createElement(WealthOverview,{dark:false,data:{...data,totalByCurrency:{CAD:147000}},onAction:vi.fn()}));});
    const output=JSON.stringify(tree.toJSON());
    expect(output).toContain('1,470.00');
    expect(output).not.toContain('CAD estimate unavailable');
    expect(output).not.toContain('Add dated FX coverage');
  });

  it('renders the server CAD estimate with exact dated EUR-base FX provenance', () => {
    const decoded = decodeWealthSnapshot(JSON.stringify({
      ...data,
      asOf: '2026-11-02T12:00:00Z',
      totalByCurrency: { EUR: 10000 },
      fx: { convertedCadMinor: 14800, complete: true, unavailable: [], effectiveDate: '2026-11-02', provider: 'frankfurter', baseCurrency: 'EUR', rates: { CAD: '1.48' } },
    }));
    expect(decoded.fx).toEqual({ convertedCadMinor: 14800, complete: true, unavailable: [], effectiveDate: '2026-11-02', provider: 'frankfurter', baseCurrency: 'EUR', rates: { CAD: '1.48' } });
    let tree: any;
    act(() => { tree = create(React.createElement(WealthOverview, { dark: false, data: decoded, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('148.00\u00a0CAD');
    expect(output).toContain('frankfurter · EUR base · effective 2026-11-02 · EUR → CAD 1.48');
  });

  it('keeps an earlier provider effective date explicit instead of presenting it as the report date', () => {
    const decoded = decodeWealthSnapshot(JSON.stringify({
      ...data,
      asOf: '2026-11-03T12:00:00Z',
      totalByCurrency: { EUR: 10000 },
      fx: { convertedCadMinor: 14700, complete: true, unavailable: [], effectiveDate: '2026-11-02', provider: 'frankfurter', baseCurrency: 'EUR', rates: { CAD: '1.47' } },
    }));
    let tree: any;
    act(() => { tree = create(React.createElement(WealthOverview, { dark: false, data: decoded, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('effective 2026-11-02');
    expect(output).toContain('provider date precedes report date');
  });

  it('does not invent FX provenance or a zero estimate when metadata is missing', () => {
    const decoded = decodeWealthSnapshot(JSON.stringify({
      ...data,
      totalByCurrency: { EUR: 10000 },
      fx: { convertedCadMinor: null, complete: false, unavailable: ['EUR'], effectiveDate: null, provider: null, baseCurrency: null, rates: {} },
    }));
    let tree: any;
    act(() => { tree = create(React.createElement(WealthOverview, { dark: false, data: decoded, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('CAD estimate unavailable');
    expect(output).toContain('FX source details unavailable');
    expect(output).not.toMatch(/\b0\.00\u00a0CAD/);
  });

  it('exposes a text alternative for history and labeled investment actions', () => {
    let tree: any;
    act(() => { tree = create(React.createElement(WealthInvestments, { dark: true, data, onAction: vi.fn() })); });
    expect(JSON.stringify(tree.toJSON())).toContain('No dated prices');
    expect(tree.root.findAllByProps({ accessibilityRole: 'button' }).length).toBeGreaterThan(0);
  });

  it('opens the typed valuation editor when an overview action targets investments', () => {
    let tree: any;
    act(() => { tree = create(React.createElement(WealthInvestments, { dark: false, data, operation: 'valuation', onAction: vi.fn() })); });
    expect(JSON.stringify(tree.toJSON())).toContain('Dated balance or price');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Raw JSON');
  });

  it('uses the dedicated event history when the report omits event rows', () => {
    let tree: any;
    const dataWithoutEvents = { ...data, events: undefined };
    act(() => { tree = create(React.createElement(WealthInvestments, {
      dark: false,
      data: dataWithoutEvents,
      events: [{ id: 'event-1', sourceId: 'source-1', date: '2026-10-01', kind: 'contribution', label: 'Salary contribution', accountId: 'brokerage' }],
      operation: 'correction',
      onAction: vi.fn(),
    })); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Choose an existing event' }).props.onPress(); });
    expect(JSON.stringify(tree.toJSON())).toContain('Salary contribution');
  });

  it('announces an activated account detail and closes it with Android Back', async () => {
    nativeAccessibility.backHandlers.length = 0;
    const service = {
      read: vi.fn(async () => JSON.stringify(data)),
      readEvents: vi.fn(async () => JSON.stringify({ events: [{ id: 'event-1', sourceId: 'source-1', date: '2026-11-01', kind: 'contribution', accountId: 'brokerage', memo: 'Opening contribution' }] })),
      readValuations: vi.fn(async () => JSON.stringify({ valuations: [{ id: 'valuation-1', accountId: 'brokerage', instrument: null, asOf: '2026-11-01', priceMinor: 5000, source: 'manual', provider: null }] })),
      startWrite: vi.fn(async (operationId: string, action: string) => ({ operationId, kind: action, status: 'completed', updatedAt: 'now', resultId: null })),
      onChanged: () => ({ remove() {} }),
    };
    let tree: any;
    await act(async () => { tree = create(React.createElement(WealthScreen, { dark: false, service })); await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Investments' }).props.onPress(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Open Long view' }).props.onPress(); await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(tree.toJSON())).toContain('Selected Wealth detail');
    expect(JSON.stringify(tree.toJSON())).toContain('Long view');
    expect(JSON.stringify(tree.toJSON())).toContain('1 server events in this account.');
    const backHandler = nativeAccessibility.backHandlers[nativeAccessibility.backHandlers.length - 1];
    expect(backHandler?.()).toBe(true);
    await act(async () => { await Promise.resolve(); });
    expect(JSON.stringify(tree.toJSON())).not.toContain('Selected Wealth detail');
  });

  it('only registers detail Back handling while the shell is focused and clears detail on blur', async () => {
    nativeAccessibility.backHandlers.length = 0;
    const service = {
      read: vi.fn(async () => JSON.stringify(data)),
      readEvents: vi.fn(async () => JSON.stringify({ events: [] })),
      readValuations: vi.fn(async () => JSON.stringify({ valuations: [] })),
      startWrite: vi.fn(async (operationId: string, action: string) => ({ operationId, kind: action, status: 'completed', updatedAt: 'now', resultId: null })),
      onChanged: () => ({ remove() {} }),
    };
    let tree: any;
    await act(async () => { tree = create(React.createElement(WealthScreen, { dark: false, service, isFocused: true })); await Promise.resolve(); await Promise.resolve(); });
    expect(nativeAccessibility.backHandlers).toHaveLength(0);
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Investments' }).props.onPress(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Open Long view' }).props.onPress(); await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(tree.toJSON())).toContain('Selected Wealth detail');
    expect(nativeAccessibility.backHandlers).toHaveLength(1);
    await act(async () => { tree.update(React.createElement(WealthScreen, { dark: false, service, isFocused: false })); await Promise.resolve(); });
    expect(nativeAccessibility.backHandlers).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Selected Wealth detail');
    await act(async () => { tree.update(React.createElement(WealthScreen, { dark: false, service, isFocused: true })); await Promise.resolve(); });
    expect(nativeAccessibility.backHandlers).toHaveLength(0);
  });

  it('labels ambiguous cash flows and keeps missing performance unavailable', () => {
    let tree: any;
    act(() => { tree = create(React.createElement(WealthCashFlow, { dark: false, data, onAction: vi.fn() })); });
    expect(JSON.stringify(tree.toJSON())).toContain('Performance unavailable');
    expect(JSON.stringify(tree.toJSON())).toContain('No cash flows');
  });

  it('renders server-calculated performance independently for each original currency', () => {
    let tree: any;
    const byCurrency = { ...data, modifiedDietzByCurrency: { CAD: { value: 0.12, available: true, reason: null }, USD: { value: null, available: false, reason: 'missing_end_valuation' } } };
    act(() => { tree = create(React.createElement(WealthCashFlow, { dark: false, data: byCurrency, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('Performance by currency');
    expect(output).toContain('CAD');
    expect(output).toContain('USD');
    expect(output).toContain('12.00%');
    expect(output).toContain('Performance unavailable');
  });

  it('renders authoritative allocation rows without converting unavailable values to zero', () => {
    let tree: any;
    const allocated = {
      ...data,
      allocations: [
        { currency: 'CAD', accountId: 'brokerage', kind: 'cash', instrument: null, valueMinor: 5000, share: 0.25, available: true },
        { currency: 'CAD', accountId: 'brokerage', kind: 'holding', instrument: { exchange: 'TSX', ticker: 'SHOP', type: 'stock', currency: 'CAD' }, valueMinor: null, share: null, available: false },
      ],
    };
    act(() => { tree = create(React.createElement(WealthInvestments, { dark: false, data: allocated, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('Allocation by original currency');
    expect(output).toContain('25.00%');
    expect(output).toContain('Allocation unavailable');
    expect(output).not.toMatch(/\b0\.00\u00a0CAD/);
  });

  it('uses Android-safe roles while keeping list rows individually labelled for TalkBack', () => {
    const rowData = {
      ...data,
      history: [{ date: '2026-11-01', totals: { CAD: 5000 }, complete: true }],
      cashFlows: [{ sourceId: 'flow-1', date: '2026-11-01', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 500 }, classification: 'external_contribution', includedInPerformance: true, reason: 'Linked contribution' }],
      allocations: [{ currency: 'CAD', accountId: 'brokerage', kind: 'aggregate', instrument: null, valueMinor: 9000, share: 1, available: true }],
    };
    let overviewTree: any;
    let investmentsTree: any;
    let cashFlowTree: any;
    act(() => { overviewTree = create(React.createElement(WealthOverview, { dark: false, data: rowData, onAction: vi.fn() })); });
    act(() => { investmentsTree = create(React.createElement(WealthInvestments, { dark: false, data: rowData, onAction: vi.fn() })); });
    act(() => { cashFlowTree = create(React.createElement(WealthCashFlow, { dark: false, data: rowData, onAction: vi.fn() })); });
    const trees = [overviewTree, investmentsTree, cashFlowTree];
    const roles = trees.flatMap((tree: any) => tree.root.findAll((node: AccessibilityNode) => typeof node.props.accessibilityRole === 'string').map((node: AccessibilityNode) => node.props.accessibilityRole as string));
    expect(roles).not.toContain('table');
    expect(roles).not.toContain('row');
    roles.forEach(role => expect(reactNativeAccessibilityRoles.has(role)).toBe(true));
    expect(trees[0].root.findByProps({ accessibilityLabel: 'Net worth history list' })).toBeTruthy();
    expect(trees[1].root.findByProps({ accessibilityLabel: 'Wealth allocation by original currency' })).toBeTruthy();
    expect(trees[2].root.findByProps({ accessibilityLabel: 'Household cash flow list' })).toBeTruthy();
    expect(trees[0].root.findAllByProps({ accessible: true }).map((node: AccessibilityNode) => String(node.props.accessibilityLabel))).toContain('Nov 1, 2026 · Complete observation · 50.00\u00a0CAD');
  });

  it('keeps aggregate allocations and transfer/correction event provenance from the server report', () => {
    const decoded = decodeWealthSnapshot(JSON.stringify({
      ...data,
      allocations: [{ currency: 'CAD', accountId: 'brokerage', kind: 'aggregate', instrument: null, valueMinor: 9000, share: 1, available: true }],
      events: [{ id: 'transfer-1', sourceId: 'transfer-source', date: '2026-11-01', kind: 'transfer', fromAccountId: 'brokerage', toAccountId: 'other', transferKind: 'cash', linkedBankSourceId: null }, {
        id: 'correction-1', sourceId: 'correction-source', date: '2026-11-02', kind: 'correction', replacement: { accountId: 'brokerage', linkedBankSourceId: 'bank-source', kind: 'contribution' },
      }],
    }));
    expect(decoded.allocations).toHaveLength(1);
    expect(decoded.allocations?.[0]).toMatchObject({ kind: 'aggregate', valueMinor: 9000 });
    expect(decoded.events).toMatchObject([
      { accountId: 'brokerage', linkedBankSourceId: null },
      { accountId: 'brokerage', linkedBankSourceId: 'bank-source' },
    ]);
    expect(decodeWealthEvents(JSON.stringify({ events: [{ id: 'transfer-1', sourceId: 'transfer-source', date: '2026-11-01', kind: 'transfer', fromAccountId: 'brokerage', toAccountId: 'other' }] }))).toMatchObject([{ accountId: 'brokerage' }]);
  });

  it('normalizes authoritative investment cash-flow lanes, metadata, totals, and linked-bank deduplication', () => {
    const decoded = decodeWealthSnapshot(JSON.stringify({
      ...data,
      allocations: [{ currency: 'CAD', accountId: 'brokerage', kind: 'aggregate', instrument: null, valueMinor: 9000, share: 1, available: true }],
      householdCashFlows: [{
        sourceId: 'bank-dividend', date: '2026-11-01', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 300 },
        direction: 'inflow', kind: 'bank', classification: 'ambiguous', includedInPerformance: false, reason: 'Linked investment income',
        transactionId: 'tx-dividend', merchant: 'Brokerage sweep', accountName: 'Questrade', category: 'Dividend', bankKind: 'income',
        eventKind: 'dividend', linkedWealthSourceId: 'wealth-dividend', source: 'bank', status: 'confirmed', linkConflict: false, confirmed: true,
      }],
      investmentCashFlows: [
        {
          sourceId: 'bank-dividend', date: '2026-11-01', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 300 },
          direction: 'inflow', kind: 'bank', classification: 'ambiguous', includedInPerformance: false, reason: 'Linked investment income',
          transactionId: 'tx-dividend', merchant: 'Brokerage sweep', accountName: 'Questrade', category: 'Dividend', bankKind: 'income',
          eventKind: 'dividend', source: 'bank', status: 'confirmed', linkConflict: false, confirmed: true,
        },
        {
          sourceId: 'bank-dividend', date: '2026-11-01', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 300 },
          direction: 'inflow', kind: 'bank', classification: 'ambiguous', includedInPerformance: false, reason: 'Linked investment income',
          transactionId: 'tx-dividend', merchant: 'Brokerage sweep', accountName: 'Questrade', category: 'Dividend', bankKind: 'income',
          eventKind: 'dividend', source: 'bank', status: 'confirmed', linkConflict: false, confirmed: true,
        },
        {
          sourceId: 'wealth-fee', date: '2026-11-02', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 25 },
          direction: 'outflow', kind: 'fee', classification: 'trade', includedInPerformance: false, reason: 'Recorded investment fee',
          eventKind: 'fee', source: 'wealth', status: 'confirmed', confirmed: true,
        },
        {
          sourceId: 'wealth-withholding', date: '2026-11-02', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 10 },
          direction: 'outflow', kind: 'withdrawal', classification: 'trade', includedInPerformance: false, reason: 'Recorded withholding',
          eventKind: 'withholding', source: 'wealth', status: 'confirmed', confirmed: true,
        },
      ],
      investmentCashFlowTotals: { CAD: { inflowMinor: 300, outflowMinor: 35, netMinor: 265, incomeMinor: 300, expenseMinor: 35, refundMinor: 0, feeMinor: 25 } },
    }));
    expect(decoded.allocations?.[0]).toMatchObject({ kind: 'aggregate' });
    expect(decoded.householdCashFlows).toHaveLength(1);
    expect(decoded.investmentCashFlows).toHaveLength(3);
    expect(decoded.investmentCashFlows?.[0]).toMatchObject({ eventKind: 'dividend', transactionId: 'tx-dividend', merchant: 'Brokerage sweep', confirmed: true });
    expect(decoded.investmentCashFlows?.[1]).toMatchObject({ eventKind: 'fee' });
    expect(decoded.investmentCashFlows?.[2]).toMatchObject({ eventKind: 'withholding' });
    expect(decoded.investmentCashFlowTotals?.CAD).toMatchObject({ incomeMinor: 300, expenseMinor: 35, feeMinor: 25 });

    let tree: any;
    act(() => { tree = create(React.createElement(WealthCashFlow, { dark: false, data: decoded, onAction: vi.fn() })); });
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('Investment income and expenses');
    expect(output).toContain('Brokerage sweep');
    expect(output).not.toMatch(/\bconfirmed\b/i);
    expect(output).toContain('Linked bank record');
    expect(output).toContain('Fee');
    expect(output).toContain('Withholding');
    expect(output).toContain('3.00\u00a0CAD');
  });

  it('shows quote-provider failures without mislabeling a successful refresh', () => {
    expect(decodeQuoteReceiptError(JSON.stringify({ status: 'refreshed' }))).toBeNull();
    expect(decodeQuoteReceiptError(JSON.stringify({ status: 'provider_error', reason: 'Provider unavailable.' }))).toBe('Provider unavailable.');
  });

  it.each([
    { status: 'rejected', amount: 7000, revision: 4 },
    { status: 'rejected', amount: 5000, revision: 4 },
    { status: 'revision_conflict', amount: 5000, revision: 5 },
  ])('renews a draft operation after $status so a corrected submission can complete', async ({ status, amount, revision }) => {
    let attempt = 0;
    const service = {
      read: vi.fn(async () => JSON.stringify({ ...data, revision: attempt === 0 ? 4 : revision })),
      readEvents: vi.fn(async () => JSON.stringify({ events: [] })),
      startWrite: vi.fn(async (operationId: string, kind: string, _body: string) => ({ operationId, kind, status: attempt++ === 0 ? status : 'completed', updatedAt: 'now', resultId: null })),
      onChanged: () => ({ remove() {} }),
    };
    let tree: any;
    await act(async () => { tree = create(React.createElement(WealthScreen, { dark: false, service })); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Investments' }).props.onPress(); });
    const body = { kind: 'contribution', date: '2026-11-01', accountId: 'brokerage', money: { currency: 'CAD', amountMinor: 5000 }, expectedRevision: 4 };
    await act(async () => { tree.root.findByType(WealthInvestments).props.onAction('event', JSON.stringify(body), 'same-editor'); });
    expect(service.startWrite).toHaveBeenCalledTimes(1);
    await act(async () => { tree.root.findByType(WealthInvestments).props.onAction('event', JSON.stringify({ ...body, money: { currency: 'CAD', amountMinor: amount }, expectedRevision: revision }), 'same-editor'); });
    expect(service.startWrite).toHaveBeenCalledTimes(2);
    const [first, retry] = service.startWrite.mock.calls;
    expect(retry[0]).not.toBe(first[0]);
    expect(JSON.parse(retry[2])).toMatchObject({ id: retry[0], sourceId: retry[0], expectedRevision: revision });
    await act(async () => { tree.unmount(); });
  });

  it('keeps an account guard reason in the accessible write error copy', () => {
    expect(decodeWealthWriteFailure(JSON.stringify({ code: 'account_mode_conflict', reason: 'Only brokerage accounts support holdings plus cash representation.' }), 'rejected')).toBe('Only brokerage accounts support holdings plus cash representation.');
  });

  it('forwards injected CSV capabilities so the visible picker and template controls complete', async () => {
    const operation = (operationId: string, kind: string) => ({ operationId, kind, status: 'completed', updatedAt: 'now', resultId: null });
    const service = {
      read: vi.fn(async () => JSON.stringify(data)),
      startWrite: vi.fn(async (operationId: string, action: string) => operation(operationId, action)),
      startCsvImport: vi.fn(async (operationId: string) => operation(operationId, 'wealth_csv-preview')),
      startCsvTemplate: vi.fn(async (operationId: string) => operation(operationId, 'wealth_csv-template')),
      readCsvPreview: vi.fn(async (operationId: string) => JSON.stringify({
        previewId: operationId, revision: 1, rows: [{ rowId: 'row-1', rowIndex: 0, error: 'Invalid price' }], duplicates: [],
      })),
      onChanged: () => ({ remove() {} }),
    };
    let tree: any;
    await act(async () => { tree = create(React.createElement(WealthScreen, { dark: false, service })); await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Investments' }).props.onPress(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Choose Wealth action' }).props.onPress(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Preview CSV' }).props.onPress(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Choose Wealth CSV file' }).props.onPress(); await Promise.resolve(); await Promise.resolve(); });
    expect(JSON.stringify(tree.toJSON())).toContain('Error: Invalid price');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Saved. Refreshing server-calculated Wealth');
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Save Wealth CSV template' }).props.onPress(); await Promise.resolve(); });
    expect(service.startCsvImport).toHaveBeenCalledTimes(1);
    expect(service.readCsvPreview).toHaveBeenCalledWith(expect.any(String));
    expect(service.startCsvTemplate).toHaveBeenCalledTimes(1);
  });

  it('keeps a server preview reachable for commit before optional mapping', async () => {
    const operation = (operationId: string, kind: string) => ({ operationId, kind, status: 'completed', updatedAt: 'now', resultId: null });
    const previewRows = Array.from({ length: 10 }, (_, index) => ({
      rowId: `row-${index + 1}`, rowIndex: index, recordType: 'event',
      record: { recordType: 'event', event: { id: `event-${index + 1}`, sourceId: `source-${index + 1}`, date: '2026-11-01', kind: 'contribution', accountId: 'brokerage' } },
      event: { id: `event-${index + 1}`, sourceId: `source-${index + 1}`, date: '2026-11-01', kind: 'contribution', accountId: 'brokerage' },
      error: null, duplicateOf: null,
    }));
    const preview = {
      previewId: 'preview-10', revision: 8, sourceHeaders: ['record_type', 'id', 'date', 'kind', 'account_id'],
      canonicalHeaders: ['record_type', 'id', 'date', 'kind', 'account_id'], mapping: {}, rows: previewRows, errors: [], duplicates: [],
    };
    const startWrite = vi.fn(async (operationId: string, action: string, _body: string) => operation(operationId, action));
    const service = {
      read: vi.fn(async () => JSON.stringify(data)),
      startWrite,
      startCsvImport: vi.fn(async (operationId: string) => operation(operationId, 'wealth_csv-preview')),
      readCsvPreview: vi.fn(async () => JSON.stringify(preview)),
      onChanged: () => ({ remove() {} }),
    };
    let tree: any;
    await act(async () => { tree = create(React.createElement(WealthScreen, { dark: false, service })); await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Investments' }).props.onPress(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Choose Wealth action' }).props.onPress(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Preview CSV' }).props.onPress(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Choose Wealth CSV file' }).props.onPress(); await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Choose Wealth action' }).props.onPress(); });
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Commit CSV' }).props.onPress(); await Promise.resolve(); });
    expect(JSON.stringify(tree.toJSON())).toContain('10 rows ready to commit · 10 staged');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Saved. Refreshing server-calculated Wealth');
    expect(tree.root.findByProps({ accessibilityLabel: 'Show CSV column mapping' })).toBeTruthy();
    expect(tree.root.findAllByProps({ accessibilityRole: 'button' }).length).toBeLessThan(100);
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Commit previewed Wealth CSV' }).props.onPress(); await Promise.resolve(); });
    const commitCall = startWrite.mock.calls.find(([, action]) => action === 'csv-commit');
    expect(commitCall).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain('Saved. Refreshing server-calculated Wealth');
    expect(JSON.parse(String(commitCall?.[2]))).toEqual({ previewId: 'preview-10', expectedRevision: 8, rowIds: previewRows.map(row => row.rowId) });
  });

  it('names both transfer accounts from the ledger and the preview when accountId is blank', () => {
    const event = { kind: 'transfer', accountId: '', fromAccountId: 'brokerage', toAccountId: 'new' };
    const rows = [
      { rowId: 'open', rowIndex: 0, recordType: 'account', record: { account: { id: 'new', name: 'Retirement' } } },
      { rowId: 'move', rowIndex: 1, recordType: 'event', event, record: { event } },
    ];
    const csv = decodeWealthCsvPreview(JSON.stringify({ previewId: 'transfer', revision: 4, rows }));
    let tree: any;
    act(() => { tree = create(React.createElement(WealthInvestments, { dark: false, data, csv, operation: 'csv-commit', onAction: vi.fn() })); });
    expect(JSON.stringify(tree.toJSON())).toContain('Long view → Retirement');
  });

  it.each(['Cash balance cannot become negative.', 'Valuation invalid references an unknown account.'])('distinguishes a row error from portfolio error %s and blocks the entire import', portfolioError => {
    const error = 'Valuation invalid references an unknown account.';
    const rows = [{ rowId: 'first', rowIndex: 0, error: null }, { rowId: 'second', rowIndex: 1, error }];
    const errors = [rows[1], { rowId: '__portfolio__', rowIndex: -1, error: portfolioError }];
    const csv = decodeWealthCsvPreview(JSON.stringify({ previewId: 'mixed', revision: 4, rows, errors }));
    let tree: any;
    act(() => { tree = create(React.createElement(WealthInvestments, { dark: false, data, csv, operation: 'csv-commit', onAction: vi.fn() })); });
    const text = tree.root.findAllByType('Text').map((node: any) => node.children.join('')).join('\n');
    expect(text).toMatch(/Row 1 · .* · Ready/);
    expect(text).toMatch(/Row 2 · .* · Error: Valuation invalid references an unknown account\./);
    expect(text).toContain('Portfolio · ' + portfolioError);
    expect(text).not.toContain('2 row errors');
    expect(tree.root.findByProps({ accessibilityLabel: 'Commit previewed Wealth CSV' }).props.disabled).toBe(true);
  });

  it('keeps custom mapping compact and re-previews one selected field', () => {
    const onRemap = vi.fn();
    const csv = {
      ...data.csv, previewId: 'preview-map', revision: 9, sourceHeaders: ['trade date', 'type', 'acct'],
      canonicalHeaders: ['date', 'kind', 'account_id'], mapping: {}, validRowIds: ['row-1'], rowCount: 1,
      previewRows: [{ rowId: 'row-1', rowIndex: 0, recordType: 'event', record: null, event: null, date: '2026-11-01', kind: 'contribution', accountId: 'brokerage', details: null, error: null, duplicateOf: null }],
    };
    let tree: any;
    act(() => { tree = create(React.createElement(WealthInvestments, { dark: false, data, csv, csvSourceOperationId: 'source-1', onCsvRemap: onRemap, operation: 'csv-commit', onAction: vi.fn() })); });
    expect(tree.root.findAllByProps({ accessibilityRole: 'button' }).length).toBeLessThan(100);
    expect(tree.root.findByProps({ accessibilityLabel: 'Show CSV column mapping' }).props.android_ripple?.color).toBeTruthy();
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Show CSV column mapping' }).props.onPress(); });
    expect(tree.root.findByProps({ accessibilityLabel: 'Choose source column for date' }).props.android_ripple?.color).toBeTruthy();
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Choose source column for date' }).props.onPress(); });
    act(() => { tree.root.findByType('Modal').props.onRequestClose(); });
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Close source column picker' })).toHaveLength(0);
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Choose source column for date' }).props.onPress(); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'trade date for date' }).props.onPress(); });
    expect(JSON.stringify(tree.toJSON())).toContain('trade date');
    expect(tree.root.findByProps({accessibilityLabel: 'Commit previewed Wealth CSV'}).props.disabled).toBe(true);
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Re-preview mapped CSV' }).props.onPress(); });
    expect(onRemap).toHaveBeenCalledWith(expect.objectContaining({ date: 'trade date' }));
  });

  it('speaks mode-transition opening positions in Japanese and Spanish', async () => {
    const mobileLanguage = await import('../mobile/src/i18n/mobile-language');
    const { translatorFor } = await import('../shared/i18n');
    const decoded = decodeWealthCsvPreview(JSON.stringify({
      previewId: 'preview-opening', revision: 12, errors: [], duplicates: [],
      rows: [{
        rowId: 'transition-opening', rowIndex: 1, recordType: 'mode_transition',
        record: { recordType: 'mode_transition', transition: { id: 'transition-2', accountId: 'brokerage', effectiveDate: '2026-11-01', fromMode: 'aggregate', toMode: 'holdings', openingPositions: [{ ticker: 'SHOP' }, { ticker: 'VTI' }] } },
        event: null, error: null, duplicateOf: null,
      }],
    }));
    const cases = [
      ['ja', '口座 brokerage ・ 総額モード → 保有銘柄モード ・ 適用日 2026-11-01 ・期首ポジション 2 件'],
      ['es', 'Cuenta brokerage · Modo agregado → Modo de posiciones · efectivo el 2026-11-01 · 2 posiciones de apertura'],
    ] as const;
    for (const [locale, expected] of cases) {
      const language = vi.spyOn(mobileLanguage, 'useMobileLanguage').mockReturnValue({ language: locale, status: 'idle', t: translatorFor('mobile', locale) });
      try {
        let tree: any;
        act(() => { tree = create(React.createElement(WealthInvestments, { dark: false, data, csv: decoded, operation: 'csv-commit', onAction: vi.fn() })); });
        const text = JSON.stringify(tree.toJSON());
        expect(text).toContain(expected);
        expect(text).not.toContain('opening position');
        act(() => tree.unmount());
      } finally { language.mockRestore(); }
    }
  });

  it('keeps mode-transition CSV preview rows addressable with human details', () => {
    const decoded = decodeWealthCsvPreview(JSON.stringify({
      previewId: 'preview-transition', revision: 12, errors: [], duplicates: [],
      rows: [{
        rowId: 'transition-row-1', rowIndex: 0, recordType: 'mode_transition',
        record: { recordType: 'mode_transition', transition: { id: 'transition-1', accountId: 'brokerage', effectiveDate: '2026-11-01', fromMode: 'aggregate', toMode: 'holdings', openingCashMinor: 1000, openingPositions: [] } },
        event: null, error: null, duplicateOf: null,
      }],
    }));
    expect(decoded.validRowIds).toEqual(['transition-row-1']);
    expect(decoded.previewRows).toEqual([expect.objectContaining({ rowId: 'transition-row-1', recordType: 'mode_transition', date: '2026-11-01', accountId: 'brokerage', details: null, transition: { accountId: 'brokerage', fromMode: 'aggregate', toMode: 'holdings', effectiveDate: '2026-11-01', openingPositions: 0, openingCash: true, openingValue: false } })]);
    expect(decoded.previewRows?.[0].record).toMatchObject({ recordType: 'mode_transition', transition: { id: 'transition-1', fromMode: 'aggregate', toMode: 'holdings' } });
  });

  it('tells the person why a Wealth form cannot be sent, in their language', () => {
    const quote = { configured: true, provider: 'manual', lastRefreshedAt: '2026-11-01T12:00:00Z' };
    let tree: any;
    act(() => { tree = create(React.createElement(WealthInvestments, { dark: false, data, csv: data.csv, operation: 'account', onAction: vi.fn(), quote })); });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('Enter an account name.');
    act(() => tree.unmount());
  });
});

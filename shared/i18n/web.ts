import workspaceExtra from './web/workspace-extra';
import recordsExtra from './web/records-extra';
import recurringExtra from './web/recurring-extra';
import budgetExtra from './web/budget-extra';
import routeDetails from './web/route-details';
import formatLabels from './web/format-labels';
import authorization from './web/authorization';
import wealthHelp from './web/wealthHelp';
import wealth from './web/wealth';
import landing from './web/landing';
import overview from './web/overview';
import workspace from './web/workspace';
import settings from './web/settings';
import analysis from './web/analysis';
import budget from './web/budget';
import categories from './web/categories';
import records from './web/records';
import recurring from './web/recurring';

export default {
  ...routeDetails,
  ...formatLabels,
  ...authorization,
  ...workspace,
  ...workspaceExtra,
  ...overview,
  ...landing,
  ...wealth,
  ...wealthHelp,
  ...settings,
  ...analysis,
  ...budget,
  ...budgetExtra,
  ...categories,
  ...records,
  ...recordsExtra,
  ...recurring,
  ...recurringExtra,
} satisfies Record<string, [string, string, string, string, string, string]>;

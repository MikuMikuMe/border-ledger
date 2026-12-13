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
  ...overview,
  ...landing,
  ...wealth,
  ...wealthHelp,
  ...settings,
  ...analysis,
  ...budget,
  ...categories,
  ...records,
  ...recurring,
} satisfies Record<string, [string, string, string, string, string, string]>;

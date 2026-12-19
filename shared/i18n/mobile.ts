import auth from "./mobile/auth"
import budget from "./mobile/budget"
import details from "./mobile/details"
import finance from "./mobile/finance"
import merchants from "./mobile/merchants"
import shell from "./mobile/shell"
import tools from "./mobile/tools"
import update from "./mobile/update"
import wealth from "./mobile/wealth"

export default {
  ...auth,
  ...budget,
  ...details,
  ...finance,
  ...merchants,
  ...shell,
  ...tools,
  ...update,
  ...wealth,
} satisfies Record<string, [string, string, string, string, string, string]>

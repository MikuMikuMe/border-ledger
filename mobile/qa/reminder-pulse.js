// Isolated Metro probe. No OS permission, worker or Android notification is used.
let active=false,denied=false;
export function resetReminderProbe(blocked=false){
  active=false;
  denied=blocked;
}
const token='synthetic-reminder';
export default {
  async read(_user,_ledger,disabled){if(disabled)active=false;return active;},
  async stop(){active=false;},
  async activate(value){active=value===token;return active;},
  async request(){return denied?null:token;},
};

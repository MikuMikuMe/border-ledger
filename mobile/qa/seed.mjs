const merchants = ['Juniper Bakery', 'Harbour Cafe', 'Market Grocer', 'Paper Lantern', 'West End Books', 'Union Rail', 'Maple Kitchen'];
const primaryCategories = ['Food', 'Rent', 'Transport', 'Books', 'Groceries', 'Dining', 'Archived bills'];
function recurringDates(referenceDate) {
  const reference = new Date(referenceDate + 'T12:00:00Z');
  const nextMonth = reference.getUTCDate() >= 28;
  const billingDay = nextMonth ? 1 : reference.getUTCDate() + 1;
  const month = reference.getUTCMonth() + Number(nextMonth);
  const occurrence = offset => new Date(Date.UTC(reference.getUTCFullYear(), month + offset, billingDay)).toISOString().slice(0, 10);
  return {firstDate:occurrence(-2), lastDate:occurrence(-1), predictedNextDate:occurrence(0), sourceUpdatedAt:reference.toISOString()};
}
export function seedLedger(count, today) {
  if (![50, 500].includes(count)) throw Error('Unsupported fixture size');
  const categories = Array.from({length:100}, (_, index) => ({
    name:primaryCategories[index] ?? 'Category ' + index,
    parent:index === 4 || index === 5 ? 'Food' : null,
    archived:index === 6, restorable:index === 6, position:index,
  }));
  const transactions = Array.from({length:count}, (_, index) => {
    const date = new Date(today + 'T16:00:00Z');
    date.setUTCDate(date.getUTCDate() - index % 12);
    const amount = 325 + (index * 713) % 9300;
    return {id:'ux-' + index, occurredAt:date.toISOString(), currency:index % 4 ? 'CAD' : 'CNY',
      signedMinorUnits:String(amount), sourceAmountMinor:String(-amount), merchant:merchants[index % merchants.length],
      accountLabel:'Everyday', accountId:'everyday', status:index % 19 === 18 ? 'reversed' : 'confirmed',
      sourceLabel:'manual', category:primaryCategories[index % 6], note:null, kind:'expense', revision:1, editRevision:1};
  }).sort((a,b) => b.occurredAt.localeCompare(a.occurredAt));
  const content = JSON.stringify({categories,transactions});
  let hash = 2166136261;
  for (let index = 0; index < content.length; index++) hash = Math.imul(hash ^ content.charCodeAt(index), 16777619);
  return {categories,transactions,recurringDates:recurringDates(today),id:(hash >>> 0).toString(16).padStart(8,'0')};
}

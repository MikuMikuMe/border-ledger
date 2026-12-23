type Account = {id:string; institution?:string|null; name:string};

// Assign ordinals within each identical label, independent of the order returned by the service.
export function accountOptions(accounts:Account[]) {
  const options = accounts.map(({id,institution,name}) => ({id,label:[institution,name].filter(Boolean).join(' · ')}));
  options.sort((a,b) => a.label.localeCompare(b.label) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const counts = new Map<string,number>();
  for (const {label} of options) counts.set(label,(counts.get(label) ?? 0) + 1);
  const positions = new Map<string,number>();
  return options.map(({id,label}) => {
    if (counts.get(label) === 1) return {id,label};
    const position = (positions.get(label) ?? 0) + 1;
    positions.set(label,position);
    return {id,label:position + ' · ' + label};
  });
}

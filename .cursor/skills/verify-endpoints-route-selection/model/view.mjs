/** Plain-English labels for /statechart charts of EndpointRouteSelection. */
export const title = 'EndpointRouter route selection';

export const colors = {
  Config: 'blue',
  Selected: 'teal',
  Rejected: 'orange',
};

export function state(v) {
  if (v.phase === 'config') return 'Configuring request flags';
  if (v.chosen === 'None' || v.chosen == null) return '501 no returning handler';
  return `Selected ${v.chosen}`;
}

export function group(v) {
  if (v.phase === 'config') return 'Config';
  if (v.chosen === 'None' || v.chosen == null) return 'Rejected';
  return 'Selected';
}

export function step(action) {
  if (action === 'Select') return 'handle() selects a route';
  if (action === 'Done') return 'idle after selection';
  return null;
}

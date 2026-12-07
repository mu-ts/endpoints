/** Plain-English labels for /statechart charts of EndpointRouteSelection. */
export const title = 'Router path:action lookup';

export const colors = {
  Config: 'blue',
  Selected: 'teal',
  Rejected: 'orange',
};

export function state(v) {
  if (v.phase === 'config') return 'Configuring request';
  if (v.chosen === 'None' || v.chosen == null) return '501 no route';
  return `Selected ${v.chosen}`;
}

export function group(v) {
  if (v.phase === 'config') return 'Config';
  if (v.chosen === 'None' || v.chosen == null) return 'Rejected';
  return 'Selected';
}

export function step(action) {
  if (action === 'Select') return 'handle() looks up a route';
  if (action === 'Done') return 'idle after selection';
  return null;
}

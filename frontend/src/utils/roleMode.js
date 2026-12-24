// One account can be a salon owner and a barber. The side it opens on is the one last chosen,
// and only a side the account really has.
const ROOTS = { Owner: 'SALON_OWNER', Barber: 'BARBER' };

export function homeFor(roles, saved) {
  const list = Array.isArray(roles) ? roles : [];
  if (ROOTS[saved] && list.includes(ROOTS[saved])) return saved;
  if (list.includes('SALON_OWNER')) return 'Owner';
  if (list.includes('BARBER')) return 'Barber';
  return 'Customer';
}

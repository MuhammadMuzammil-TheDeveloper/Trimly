import useAuthStore from './useAuthStore';
import useOwnerSalonStore, { activeSalonId } from './useOwnerSalonStore';
import { accountOf } from '../utils/bookingUtils';

// Read live ownership before and after a decision, including after an alert dialog.
export const scopeNow = () => ({
  branchId: activeSalonId(useOwnerSalonStore.getState()),
  account: accountOf(useAuthStore.getState()),
});
export const sameScope = (a, b) => !!a.branchId && a.branchId === b.branchId && a.account === b.account;

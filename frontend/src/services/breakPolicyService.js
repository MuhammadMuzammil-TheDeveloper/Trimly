import api from './api';
import useAuthStore from '../store/useAuthStore';
import useOwnerSalonStore, { activeSalonId } from '../store/useOwnerSalonStore';

export const policyProblem = (daily, shortest) => {
  if (!/^\d+$/.test(daily) || !/^\d+$/.test(shortest)) return 'Enter whole minutes for both limits.';
  if (Number(daily) < 15 || Number(shortest) < 15) return 'Both limits must be at least 15 minutes.';
  if (Number(shortest) > 60) return 'The shortest break cannot be more than 60 minutes.';
  if (Number(shortest) > Number(daily)) return 'The shortest break cannot exceed the daily limit.';
  return '';
};

// Only these two fields are sent, so the salon's other policies are kept.
export async function saveBreakPolicy(token, branchId, daily, shortest) {
  const problem = policyProblem(daily, shortest);
  if (problem) throw new Error(problem);
  const store = useOwnerSalonStore.getState();
  if (!token || token !== useAuthStore.getState().token || !branchId ||
      !store.loaded || store.loading || activeSalonId(store) !== branchId) {
    throw new Error('Select your salon again.');
  }
  const { data } = await api.put('/api/owner/salon/' + branchId + '/policy',
    { maxBreakMinutesPerDay: Number(daily), minBreakDuration: Number(shortest) },
    { headers: { Authorization: 'Bearer ' + token } });
  const saved = data?.data;
  if (token !== useAuthStore.getState().token || activeSalonId(useOwnerSalonStore.getState()) !== branchId ||
      data?.success !== true || String(saved?.branchId) !== String(branchId) ||
      saved.policy?.maxBreakMinutesPerDay !== Number(daily) ||
      saved.policy?.minBreakDuration !== Number(shortest)) {
    throw new Error('The new limits were not confirmed.');
  }
  return saved;
}

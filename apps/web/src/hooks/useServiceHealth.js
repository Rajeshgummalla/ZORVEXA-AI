import { useCallback, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { loadServiceHealth } from '../features/health/healthSlice.js';

export function useServiceHealth() {
  const dispatch = useDispatch();
  const { data, loading, error, lastCheckedAt } = useSelector((state) => state.health);

  const refresh = useCallback(() => {
    dispatch(loadServiceHealth());
  }, [dispatch]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { data, loading, error, lastCheckedAt, refresh };
}

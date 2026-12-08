import { configureStore } from '@reduxjs/toolkit';
import authReducer, { clearSession, setSession } from '../features/auth/authSlice.js';
import healthReducer from '../features/health/healthSlice.js';
import subscriptionReducer from '../features/billing/subscriptionSlice.js';
import { configureApiAuth } from '../services/apiClient.js';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    health: healthReducer,
    subscription: subscriptionReducer,
  },
});

configureApiAuth({
  getAccessToken: () => store.getState().auth.accessToken,
  handleRefreshed: (payload) => store.dispatch(setSession(payload)),
  handleExpired: () => store.dispatch(clearSession()),
});

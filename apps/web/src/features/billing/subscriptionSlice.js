import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import {
  cancelSubscriptionRequest,
  changeSubscriptionPlanRequest,
  fetchCurrentSubscriptionRequest,
  fetchPaymentHistoryRequest,
  fetchSubscriptionPlansRequest,
  fetchSubscriptionUsageRequest,
  reconcileSubscriptionRequest,
  submitUpiQrPaymentRequest,
} from '../../services/apiClient.js';

export function extractPaywallPayload(error) {
  if (!error) return null;
  const apiError = error.response?.data?.error;
  const code = apiError?.code || error.code;
  const status = error.response?.status || error.statusCode;
  const details = apiError?.details || error.details || null;
  const message = apiError?.message || error.message;

  if (
    code === 'USAGE_LIMIT_EXCEEDED' ||
    code === 'FEATURE_NOT_IN_PLAN' ||
    status === 429 ||
    status === 402
  ) {
    return {
      code: code || 'USAGE_LIMIT_EXCEEDED',
      message: message || 'Subscription limit reached for this feature.',
      details,
    };
  }
  return null;
}

export const fetchPlans = createAsyncThunk(
  'subscription/fetchPlans',
  async (params = {}, { rejectWithValue }) => {
    try {
      const res = await fetchSubscriptionPlansRequest(params);
      return res.data?.plans || [];
    } catch (error) {
      return rejectWithValue(error.response?.data?.error?.message || 'Unable to load plans');
    }
  }
);

export const fetchCurrentSubscription = createAsyncThunk(
  'subscription/fetchCurrent',
  async (_, { rejectWithValue }) => {
    try {
      const res = await fetchCurrentSubscriptionRequest();
      return res.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.error?.message || 'Unable to load subscription'
      );
    }
  }
);

export const fetchSubscriptionUsage = createAsyncThunk(
  'subscription/fetchUsage',
  async (_, { rejectWithValue }) => {
    try {
      const res = await fetchSubscriptionUsageRequest();
      return res.data;
    } catch (error) {
      return rejectWithValue(error.response?.data?.error?.message || 'Unable to load usage');
    }
  }
);

export const fetchPaymentHistory = createAsyncThunk(
  'subscription/fetchPaymentHistory',
  async (params = {}, { rejectWithValue }) => {
    try {
      const res = await fetchPaymentHistoryRequest(params);
      return {
        items: res.data || [],
        pagination: res.meta?.pagination || null,
      };
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.error?.message || 'Unable to load payment history'
      );
    }
  }
);

export const cancelSubscription = createAsyncThunk(
  'subscription/cancel',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const res = await cancelSubscriptionRequest(payload);
      await dispatch(fetchSubscriptionUsage());
      return res.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.error?.message || 'Unable to cancel subscription'
      );
    }
  }
);

export const changeSubscriptionPlan = createAsyncThunk(
  'subscription/changePlan',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const res = await changeSubscriptionPlanRequest(payload);
      await dispatch(fetchSubscriptionUsage());
      return res.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.error?.message || 'Unable to change subscription plan'
      );
    }
  }
);

export const reconcileSubscription = createAsyncThunk(
  'subscription/reconcile',
  async (_, { dispatch, rejectWithValue }) => {
    try {
      const res = await reconcileSubscriptionRequest();
      await dispatch(fetchSubscriptionUsage());
      return res.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.error?.message || 'Unable to reconcile subscription'
      );
    }
  }
);

export const refreshBillingState = createAsyncThunk(
  'subscription/refreshAll',
  async (_, { dispatch }) => {
    await Promise.allSettled([
      dispatch(fetchCurrentSubscription()),
      dispatch(fetchSubscriptionUsage()),
      dispatch(fetchPaymentHistory({ page: 1, limit: 20 })),
    ]);
  }
);

export const submitUpiQrPayment = createAsyncThunk(
  'subscription/submitUpiQr',
  async (payload, { dispatch, rejectWithValue }) => {
    try {
      const res = await submitUpiQrPaymentRequest(payload);
      await dispatch(refreshBillingState());
      return res.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.error?.message || 'Unable to submit UPI payment reference'
      );
    }
  }
);

const initialState = {
  plans: [],
  currentSubscription: null,
  effectivePlan: null,
  effectiveTier: 'free',
  features: {},
  usageLimits: {},
  paymentProvider: null,
  upiQr: null,
  pendingUpiRequests: [],
  usage: null,
  paymentHistory: [],
  paymentPagination: null,
  loading: false,
  plansLoading: false,
  mutating: false,
  error: null,
  paywall: null,
};

const subscriptionSlice = createSlice({
  name: 'subscription',
  initialState,
  reducers: {
    showPaywall(state, action) {
      state.paywall = action.payload;
    },
    dismissPaywall(state) {
      state.paywall = null;
    },
    clearSubscriptionError(state) {
      state.error = null;
    },
    resetSubscriptionState() {
      return initialState;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchPlans.pending, (state) => {
        state.plansLoading = true;
      })
      .addCase(fetchPlans.fulfilled, (state, action) => {
        state.plansLoading = false;
        state.plans = action.payload;
      })
      .addCase(fetchPlans.rejected, (state, action) => {
        state.plansLoading = false;
        state.error = action.payload;
      })
      .addCase(fetchCurrentSubscription.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchCurrentSubscription.fulfilled, (state, action) => {
        state.loading = false;
        state.currentSubscription = action.payload?.subscription || null;
        state.effectivePlan = action.payload?.plan || null;
        state.effectiveTier = action.payload?.effectiveTier || 'free';
        state.features = action.payload?.features || {};
        state.usageLimits = action.payload?.usageLimits || {};
        state.paymentProvider = action.payload?.paymentProvider || null;
        state.upiQr = action.payload?.upiQr || null;
        state.pendingUpiRequests = action.payload?.pendingUpiRequests || [];
      })
      .addCase(fetchCurrentSubscription.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(fetchSubscriptionUsage.fulfilled, (state, action) => {
        state.usage = action.payload || null;
      })
      .addCase(fetchPaymentHistory.fulfilled, (state, action) => {
        state.paymentHistory = action.payload.items || [];
        state.paymentPagination = action.payload.pagination || null;
      })
      .addCase(cancelSubscription.pending, (state) => {
        state.mutating = true;
        state.error = null;
      })
      .addCase(cancelSubscription.fulfilled, (state, action) => {
        state.mutating = false;
        state.currentSubscription = action.payload?.subscription || state.currentSubscription;
        state.effectivePlan = action.payload?.plan || state.effectivePlan;
        state.effectiveTier = action.payload?.effectiveTier || state.effectiveTier;
        state.features = action.payload?.features || state.features;
        state.usageLimits = action.payload?.usageLimits || state.usageLimits;
      })
      .addCase(cancelSubscription.rejected, (state, action) => {
        state.mutating = false;
        state.error = action.payload;
      })
      .addCase(changeSubscriptionPlan.pending, (state) => {
        state.mutating = true;
        state.error = null;
      })
      .addCase(changeSubscriptionPlan.fulfilled, (state, action) => {
        state.mutating = false;
        state.currentSubscription = action.payload?.subscription || state.currentSubscription;
        state.effectivePlan = action.payload?.plan || state.effectivePlan;
        state.effectiveTier = action.payload?.effectiveTier || state.effectiveTier;
        state.features = action.payload?.features || state.features;
        state.usageLimits = action.payload?.usageLimits || state.usageLimits;
      })
      .addCase(changeSubscriptionPlan.rejected, (state, action) => {
        state.mutating = false;
        state.error = action.payload;
      })
      .addCase(reconcileSubscription.fulfilled, (state, action) => {
        state.currentSubscription = action.payload?.subscription || state.currentSubscription;
        state.effectivePlan = action.payload?.plan || state.effectivePlan;
        state.effectiveTier = action.payload?.effectiveTier || state.effectiveTier;
        state.features = action.payload?.features || state.features;
        state.usageLimits = action.payload?.usageLimits || state.usageLimits;
      })
      .addCase(submitUpiQrPayment.pending, (state) => {
        state.mutating = true;
        state.error = null;
      })
      .addCase(submitUpiQrPayment.fulfilled, (state) => {
        state.mutating = false;
      })
      .addCase(submitUpiQrPayment.rejected, (state, action) => {
        state.mutating = false;
        state.error = action.payload;
      });
  },
});

export const {
  showPaywall,
  dismissPaywall,
  clearSubscriptionError,
  resetSubscriptionState,
} = subscriptionSlice.actions;

export default subscriptionSlice.reducer;

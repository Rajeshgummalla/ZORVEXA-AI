import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { fetchServicesHealth } from '../../services/apiClient.js';

export const loadServiceHealth = createAsyncThunk(
  'health/loadServiceHealth',
  async (_, { rejectWithValue }) => {
    try {
      const payload = await fetchServicesHealth();
      return payload.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.error?.message || error.message || 'Unable to reach API service'
      );
    }
  }
);

const initialState = {
  data: null,
  loading: false,
  error: null,
  lastCheckedAt: null,
};

const healthSlice = createSlice({
  name: 'health',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadServiceHealth.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loadServiceHealth.fulfilled, (state, action) => {
        state.loading = false;
        state.data = action.payload;
        state.lastCheckedAt = new Date().toISOString();
      })
      .addCase(loadServiceHealth.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || 'Health check failed';
        state.lastCheckedAt = new Date().toISOString();
      });
  },
});

export default healthSlice.reducer;

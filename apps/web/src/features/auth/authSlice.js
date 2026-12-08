import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import {
  loginRequest,
  logoutRequest,
  refreshRequest,
  registerRequest,
  updateMeRequest,
} from '../../services/apiClient.js';

function extractErrorMessage(error, fallback) {
  const apiError = error.response?.data?.error;
  if (apiError?.details?.length) {
    return apiError.details.map((item) => item.message).join('. ');
  }
  return apiError?.message || error.message || fallback;
}

export const bootstrapSession = createAsyncThunk(
  'auth/bootstrapSession',
  async (_, { rejectWithValue }) => {
    try {
      const response = await refreshRequest();
      return response.data;
    } catch {
      return rejectWithValue(null);
    }
  }
);

export const registerUser = createAsyncThunk(
  'auth/registerUser',
  async (credentials, { rejectWithValue }) => {
    try {
      const response = await registerRequest(credentials);
      return response.data;
    } catch (error) {
      return rejectWithValue(extractErrorMessage(error, 'Registration failed'));
    }
  }
);

export const loginUser = createAsyncThunk(
  'auth/loginUser',
  async (credentials, { rejectWithValue }) => {
    try {
      const response = await loginRequest(credentials);
      return response.data;
    } catch (error) {
      return rejectWithValue(extractErrorMessage(error, 'Invalid credentials'));
    }
  }
);

export const logoutUser = createAsyncThunk('auth/logoutUser', async () => {
  try {
    await logoutRequest();
  } catch {
    // Always clear client session state even if server logout fails.
  }
  return true;
});

export const updateProfile = createAsyncThunk(
  'auth/updateProfile',
  async (updates, { rejectWithValue }) => {
    try {
      const response = await updateMeRequest(updates);
      return response.data.user;
    } catch (error) {
      return rejectWithValue(extractErrorMessage(error, 'Profile update failed'));
    }
  }
);

const initialState = {
  user: null,
  accessToken: null,
  initializing: true,
  loading: false,
  error: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    clearAuthError(state) {
      state.error = null;
    },
    setSession(state, action) {
      state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
    },
    clearSession(state) {
      state.user = null;
      state.accessToken = null;
      state.initializing = false;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(bootstrapSession.pending, (state) => {
        state.initializing = true;
      })
      .addCase(bootstrapSession.fulfilled, (state, action) => {
        state.initializing = false;
        state.user = action.payload.user;
        state.accessToken = action.payload.accessToken;
      })
      .addCase(bootstrapSession.rejected, (state) => {
        state.initializing = false;
        state.user = null;
        state.accessToken = null;
      })
      .addCase(registerUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload.user;
        state.accessToken = action.payload.accessToken;
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload.user;
        state.accessToken = action.payload.accessToken;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
        state.accessToken = null;
        state.error = null;
      })
      .addCase(updateProfile.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(updateProfile.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload;
      })
      .addCase(updateProfile.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });
  },
});

export const { clearAuthError, setSession, clearSession } = authSlice.actions;
export default authSlice.reducer;

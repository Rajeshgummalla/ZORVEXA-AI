import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const apiTimeoutMs = Number(import.meta.env.VITE_API_TIMEOUT_MS) || 15000;

let accessTokenGetter = () => null;
let onSessionRefreshed = () => {};
let onSessionExpired = () => {};

export function configureApiAuth({ getAccessToken, handleRefreshed, handleExpired }) {
  accessTokenGetter = getAccessToken;
  onSessionRefreshed = handleRefreshed;
  onSessionExpired = handleExpired;
}

export const apiClient = axios.create({
  baseURL,
  timeout: apiTimeoutMs,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = accessTokenGetter();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshPromise = null;

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const url = originalRequest?.url || '';

    const isAuthEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh');

    if (status === 401 && !originalRequest?._retry && !isAuthEndpoint) {
      originalRequest._retry = true;

      try {
        if (!refreshPromise) {
          refreshPromise = apiClient.post('/auth/refresh').finally(() => {
            refreshPromise = null;
          });
        }

        const refreshRes = await refreshPromise;
        const payload = refreshRes.data?.data;
        if (payload?.accessToken) {
          onSessionRefreshed(payload);
          originalRequest.headers.Authorization = `Bearer ${payload.accessToken}`;
          return apiClient(originalRequest);
        }
      } catch (refreshError) {
        onSessionExpired();
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export async function fetchServicesHealth() {
  const response = await apiClient.get('/health/services');
  return response.data;
}

export async function registerRequest(payload) {
  const response = await apiClient.post('/auth/register', payload);
  return response.data;
}

export async function loginRequest(payload) {
  const response = await apiClient.post('/auth/login', payload);
  return response.data;
}

export async function refreshRequest() {
  const response = await apiClient.post('/auth/refresh');
  return response.data;
}

export async function logoutRequest() {
  const response = await apiClient.post('/auth/logout');
  return response.data;
}

export async function getMeRequest() {
  const response = await apiClient.get('/auth/me');
  return response.data;
}

export async function updateMeRequest(payload) {
  const response = await apiClient.patch('/auth/me', payload);
  return response.data;
}

export async function forgotPasswordRequest(payload) {
  const response = await apiClient.post('/auth/forgot-password', payload);
  return response.data;
}

export async function resetPasswordRequest(payload) {
  const response = await apiClient.post('/auth/reset-password', payload);
  return response.data;
}

export async function listUsersRequest(params) {
  const response = await apiClient.get('/users', { params });
  return response.data;
}

export async function updateUserAccessRequest(userId, payload) {
  const response = await apiClient.patch(`/users/${userId}/role`, payload);
  return response.data;
}

export async function fetchDashboardStats() {
  const response = await apiClient.get('/dashboard/stats');
  return response.data;
}

export async function listOrganizationsRequest() {
  const response = await apiClient.get('/organizations');
  return response.data;
}

export async function createOrganizationRequest(payload) {
  const response = await apiClient.post('/organizations', payload);
  return response.data;
}

export async function listProjectsRequest(params = {}) {
  const response = await apiClient.get('/projects', { params });
  return response.data;
}

export async function createProjectRequest(payload) {
  const response = await apiClient.post('/projects', payload);
  return response.data;
}

export async function getProjectRequest(id) {
  const response = await apiClient.get(`/projects/${id}`);
  return response.data;
}

export async function updateProjectRequest(id, payload) {
  const response = await apiClient.patch(`/projects/${id}`, payload);
  return response.data;
}

export async function deleteProjectRequest(id) {
  const response = await apiClient.delete(`/projects/${id}`);
  return response.data;
}

export async function listRepositoriesRequest(params = {}) {
  const response = await apiClient.get('/repositories', { params });
  return response.data;
}

export async function connectRepositoryRequest(payload) {
  const response = await apiClient.post('/repositories/connect', payload);
  return response.data;
}

export async function getRepoBranchesRequest(id) {
  const response = await apiClient.get(`/repositories/${id}/branches`);
  return response.data;
}

export async function getRepoCommitsRequest(id, branch) {
  const response = await apiClient.get(`/repositories/${id}/commits`, {
    params: branch ? { branch } : {},
  });
  return response.data;
}

export async function getRepoPullsRequest(id) {
  const response = await apiClient.get(`/repositories/${id}/pulls`);
  return response.data;
}

export async function getGitHubStatusRequest() {
  const response = await apiClient.get('/github/status');
  return response.data;
}

export async function getGitHubOAuthConfigRequest() {
  const response = await apiClient.get('/github/oauth/config');
  return response.data;
}

export async function getGitHubOAuthLoginUrlRequest() {
  const response = await apiClient.get('/github/oauth/login-url');
  return response.data;
}

export async function getGitHubOAuthUrlRequest() {
  const response = await apiClient.get('/github/oauth/url');
  return response.data;
}

export async function connectGitHubAccountRequest(payload) {
  const response = await apiClient.post('/github/connect', payload);
  return response.data;
}

export async function disconnectGitHubAccountRequest() {
  const response = await apiClient.delete('/github/disconnect');
  return response.data;
}

export async function listGitHubAccountReposRequest() {
  const response = await apiClient.get('/github/repos');
  return response.data;
}

export async function deleteRepositoryRequest(id) {
  const response = await apiClient.delete(`/repositories/${id}`);
  return response.data;
}

export async function listReviewsRequest(params = {}) {
  const response = await apiClient.get('/reviews', { params });
  return response.data;
}

export async function createReviewRequest(payload) {
  const response = await apiClient.post('/reviews', payload);
  return response.data;
}

export async function getReviewRequest(id) {
  const response = await apiClient.get(`/reviews/${id}`);
  return response.data;
}

export async function cancelReviewRequest(id) {
  const response = await apiClient.post(`/reviews/${id}/cancel`);
  return response.data;
}

export async function listReviewFindingsRequest(id, params = {}) {
  const response = await apiClient.get(`/reviews/${id}/findings`, { params });
  return response.data;
}

export async function updateFindingStatusRequest(reviewId, findingId, status) {
  const response = await apiClient.patch(`/reviews/${reviewId}/findings/${findingId}`, { status });
  return response.data;
}

export async function getReviewJsonReportRequest(id) {
  const response = await apiClient.get(`/reviews/${id}/report`, {
    params: { format: 'json' },
  });
  return response.data;
}

export async function downloadReviewPdfReport(id) {
  const response = await apiClient.get(`/reviews/${id}/report`, {
    params: { format: 'pdf' },
    responseType: 'blob',
  });
  return response.data;
}

export async function listAgentsRequest() {
  const response = await apiClient.get('/agents');
  return response.data;
}

export async function listGeneratedProjectsRequest() {
  const response = await apiClient.get('/builder');
  return response.data;
}

export async function getGeneratedProjectRequest(id) {
  const response = await apiClient.get(`/builder/${id}`);
  return response.data;
}

export async function generateProjectRequest(payload) {
  const response = await apiClient.post('/builder/generate', payload, { timeout: 95000 });
  return response.data;
}

export async function chatGeneratedProjectRequest(id, message) {
  const response = await apiClient.post(
    `/builder/${id}/chat`,
    { message },
    { timeout: 95000 }
  );
  return response.data;
}

export async function verifyGeneratedProjectRequest(id) {
  const response = await apiClient.post(`/builder/${id}/verify`, {}, { timeout: 50000 });
  return response.data;
}

export async function converseBuilderRequest(payload, { signal } = {}) {
  const response = await apiClient.post('/builder/converse', payload, { timeout: 95000, signal });
  return response.data;
}

async function consumeSseResponse(res, { onEvent, defaultErrorMsg }) {
  if (!res.ok) {
    let errMsg = `${defaultErrorMsg} (${res.status})`;
    let errCode = null;
    let errDetails = null;
    try {
      const errJson = await res.json();
      errMsg = errJson?.error?.message || errMsg;
      errCode = errJson?.error?.code || null;
      errDetails = errJson?.error?.details || null;
    } catch {
      // Ignore JSON parse failure
    }
    const err = new Error(errMsg);
    err.statusCode = res.status;
    err.code = errCode;
    err.details = errDetails;
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let donePayload = null;

  const processFrame = (frame) => {
    const lines = frame.split('\n');
    let eventName = 'message';
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    try {
      const parsed = JSON.parse(dataLines.join('\n'));
      if (eventName === 'done') donePayload = parsed;
      if (eventName === 'error') {
        const streamErr = new Error(parsed?.message || defaultErrorMsg);
        streamErr.statusCode = parsed?.statusCode || 500;
        streamErr.code = parsed?.code || 'STREAM_ERROR';
        streamErr.details = parsed?.details || null;
        throw streamErr;
      }
      onEvent?.(eventName, parsed);
    } catch (err) {
      if (err instanceof SyntaxError) return;
      throw err;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const frame of frames) {
      processFrame(frame);
    }
  }

  if (buffer.trim()) {
    processFrame(buffer.trim());
  }

  return donePayload;
}

export async function streamBuilderChatRequest(payload, { signal, onEvent } = {}) {
  const res = await authorizedFetch('/builder/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(payload),
    signal,
  });

  return consumeSseResponse(res, {
    onEvent,
    defaultErrorMsg: 'Builder stream failed',
  });
}

export async function downloadGeneratedProjectZip(id) {
  const response = await apiClient.get(`/builder/${id}/download`, {
    responseType: 'blob',
  });
  return response.data;
}

export async function reviewGeneratedProjectRequest(id) {
  const response = await apiClient.post(`/builder/${id}/review`);
  return response.data;
}

export async function deleteGeneratedProjectRequest(id) {
  const response = await apiClient.delete(`/builder/${id}`);
  return response.data;
}

export async function listConversationsRequest(params = {}) {
  const response = await apiClient.get('/conversations', { params });
  return response.data;
}

export async function createConversationRequest(payload = {}) {
  const response = await apiClient.post('/conversations', payload);
  return response.data;
}

export async function getConversationRequest(id) {
  const response = await apiClient.get(`/conversations/${id}`);
  return response.data;
}

export async function updateConversationRequest(id, payload) {
  const response = await apiClient.patch(`/conversations/${id}`, payload);
  return response.data;
}

export async function deleteConversationRequest(id) {
  const response = await apiClient.delete(`/conversations/${id}`);
  return response.data;
}

export async function chatAssistantRequest(payload, { signal } = {}) {
  const response = await apiClient.post('/assistant/chat', payload, { timeout: 65000, signal });
  return response.data;
}

async function authorizedFetch(path, options = {}) {
  const doFetch = (tokenOverride = null) => {
    const token = tokenOverride || accessTokenGetter();
    return fetch(`${baseURL}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        ...(options.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  };

  let res = await doFetch();
  if (res.status === 401) {
    try {
      if (!refreshPromise) {
        refreshPromise = apiClient.post('/auth/refresh').finally(() => {
          refreshPromise = null;
        });
      }
      const refreshRes = await refreshPromise;
      const payload = refreshRes.data?.data;
      if (payload?.accessToken) {
        onSessionRefreshed(payload);
        res = await doFetch(payload.accessToken);
      }
    } catch {
      onSessionExpired();
    }
  }
  return res;
}

export async function streamAssistantRequest(payload, { signal, onEvent } = {}) {
  const res = await authorizedFetch('/assistant/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(payload),
    signal,
  });

  return consumeSseResponse(res, {
    onEvent,
    defaultErrorMsg: 'Assistant stream failed',
  });
}

export async function editAssistantMessageRequest(messageId, content) {
  const response = await apiClient.patch(
    `/assistant/messages/${messageId}`,
    { content },
    { timeout: 65000 }
  );
  return response.data;
}

export async function regenerateAssistantResponseRequest(conversationId) {
  const response = await apiClient.post(
    `/assistant/conversations/${conversationId}/regenerate`,
    {},
    { timeout: 65000 }
  );
  return response.data;
}

export async function uploadAssistantAttachmentsRequest(files, conversationId = null) {
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  if (conversationId) {
    formData.append('conversationId', conversationId);
  }
  const response = await apiClient.post('/assistant/attachments', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 30000,
  });
  return response.data;
}

export async function transcribeAudioRequest(audioBlob, filename = 'recording.webm', language = '') {
  const formData = new FormData();
  formData.append('audio', audioBlob, filename);
  if (language) {
    formData.append('language', language);
  }
  const response = await apiClient.post('/assistant/transcribe', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 45000,
  });
  return response.data;
}

export async function synthesizeSpeechRequest({ text, voice = 'alloy', speed = 1.0, language = 'auto' }) {
  const res = await authorizedFetch('/assistant/speech', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text, voice, speed, language }),
  });

  if (!res.ok) {
    let message = 'Speech generation failed';
    try {
      const errJson = await res.json();
      message = errJson?.error?.message || message;
    } catch {
      // Ignore JSON error
    }
    throw new Error(message);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('audio/')) {
    const blob = await res.blob();
    return { mode: 'audio_blob', blob };
  }
  const json = await res.json();
  return json?.data || { mode: 'browser_synthesis', fallback: true, text, voice, speed, language };
}

export async function manageVoiceSessionRequest(payload) {
  const response = await apiClient.post('/assistant/voice-session', payload);
  return response.data;
}

export async function createRealtimeSessionRequest(payload) {
  const response = await apiClient.post('/assistant/realtime-session', payload);
  return response.data;
}

export async function executeAssistantToolRequest(payload) {
  const response = await apiClient.post('/assistant/tool-call', payload, { timeout: 60000 });
  return response.data;
}

export async function fetchSubscriptionPlansRequest(params = {}) {
  const response = await apiClient.get('/subscriptions/plans', { params });
  return response.data;
}

export async function fetchCurrentSubscriptionRequest() {
  const response = await apiClient.get('/subscriptions/current');
  return response.data;
}

export async function fetchSubscriptionUsageRequest() {
  const response = await apiClient.get('/subscriptions/usage');
  return response.data;
}

export async function fetchPaymentHistoryRequest(params = {}) {
  const response = await apiClient.get('/subscriptions/payment-history', { params });
  return response.data;
}

export async function createSubscriptionCheckoutRequest(payload) {
  const response = await apiClient.post('/subscriptions/checkout', payload);
  return response.data;
}

export async function verifySubscriptionPaymentRequest(payload) {
  const response = await apiClient.post('/subscriptions/verify-payment', payload);
  return response.data;
}

export async function cancelSubscriptionRequest(payload) {
  const response = await apiClient.post('/subscriptions/cancel', payload);
  return response.data;
}

export async function changeSubscriptionPlanRequest(payload) {
  const response = await apiClient.post('/subscriptions/change-plan', payload);
  return response.data;
}

export async function reconcileSubscriptionRequest() {
  const response = await apiClient.post('/subscriptions/reconcile');
  return response.data;
}

export async function submitUpiQrPaymentRequest(payload) {
  const response = await apiClient.post('/subscriptions/upi-qr/submit', payload);
  return response.data;
}

export async function fetchAdminUpiRequests(params = {}) {
  const response = await apiClient.get('/subscriptions/admin/upi-requests', { params });
  return response.data;
}

export async function approveAdminUpiRequest(paymentId) {
  const response = await apiClient.post(`/subscriptions/admin/upi-requests/${paymentId}/approve`);
  return response.data;
}

export async function rejectAdminUpiRequest(paymentId, payload = {}) {
  const response = await apiClient.post(
    `/subscriptions/admin/upi-requests/${paymentId}/reject`,
    payload
  );
  return response.data;
}

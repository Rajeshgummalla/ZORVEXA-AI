import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import authReducer from '../features/auth/authSlice.js';
import healthReducer from '../features/health/healthSlice.js';
import { LandingPage } from '../features/landing/LandingPage.jsx';
import { WelcomePage } from '../features/landing/WelcomePage.jsx';
import { LoginPage } from '../features/auth/LoginPage.jsx';
import { ProtectedRoute } from '../components/ProtectedRoute.jsx';
import { AppShell } from '../layouts/AppShell.jsx';
import { AssistantPage } from '../features/assistant/AssistantPage.jsx';
import { AIBuilderPage } from '../features/builder/AIBuilderPage.jsx';
import { tokenizeCodeLine } from '../features/assistant/speechUtils.js';
import { encodeWavFromFloat32 } from '../features/assistant/pcmRecorder.js';

function renderWithStore(ui, preloadedAuth = {}) {
  const testStore = configureStore({
    reducer: {
      auth: authReducer,
      health: healthReducer,
    },
    preloadedState: {
      auth: {
        user: null,
        accessToken: null,
        initializing: false,
        loading: false,
        error: null,
        ...preloadedAuth,
      },
    },
  });

  return render(<Provider store={testStore}>{ui}</Provider>);
}

describe('DevCrew AI Auth & Routing', () => {
  it('renders WelcomePage pre-home intro with Login, Sign Up, and Home links', () => {
    renderWithStore(
      <MemoryRouter initialEntries={['/']}>
        <WelcomePage />
      </MemoryRouter>
    );

    expect(screen.getByText(/welcome to/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /enter zorvexa ai/i })).toHaveAttribute('href', '/home');
    expect(screen.getAllByRole('link', { name: /^login$/i })[0]).toHaveAttribute('href', '/login');
    expect(screen.getAllByRole('link', { name: /^sign up$/i })[0]).toHaveAttribute(
      'href',
      '/register'
    );
  });

  it('renders LandingPage with sign-in and register actions when signed out', () => {
    renderWithStore(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );

    expect(screen.getAllByText('ZORVEXA AI').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/build smarter\./i)).toBeInTheDocument();
    expect(screen.getByText(/everything your development workflow needs/i)).toBeInTheDocument();
    expect(screen.getAllByText(/product demonstration/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('link', { name: /sign in/i })[0]).toHaveAttribute('href', '/login');
    expect(screen.getAllByRole('link', { name: /get started/i })[0]).toHaveAttribute(
      'href',
      '/register'
    );
    expect(screen.getAllByRole('link', { name: /start building free/i })[0]).toHaveAttribute(
      'href',
      '/register'
    );
  });

  it('redirects unauthenticated users from ProtectedRoute to /login', () => {
    renderWithStore(
      <MemoryRouter initialEntries={['/overview']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/overview"
            element={
              <ProtectedRoute>
                <div>Protected Workspace</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('Sign in to your workspace')).toBeInTheDocument();
  });

  it('enforces RBAC allowedRoles inside ProtectedRoute', () => {
    renderWithStore(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <div>Admin Console</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>,
      {
        user: { id: '1', name: 'Dev', email: 'dev@devcrew.ai', role: 'developer' },
        accessToken: 'token-123',
      }
    );

    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
  });

  it('renders RBAC-assigned sidebar options and marks restricted items for viewer role', () => {
    renderWithStore(
      <MemoryRouter initialEntries={['/overview']}>
        <Routes>
          <Route path="/overview" element={<AppShell />} />
        </Routes>
      </MemoryRouter>,
      {
        user: { id: '2', name: 'Read Only', email: 'viewer@devcrew.ai', role: 'viewer' },
        accessToken: 'token-viewer',
      }
    );

    expect(screen.getByRole('link', { name: /projects/i })).toHaveAttribute('href', '/projects');
    expect(screen.getByRole('link', { name: /repositories/i })).toHaveAttribute(
      'href',
      '/repositories'
    );
    expect(screen.getByRole('link', { name: /code reviews/i })).toHaveAttribute('href', '/reviews');
    expect(screen.getByRole('link', { name: /reports/i })).toHaveAttribute('href', '/reports');
    expect(screen.queryByRole('link', { name: /ai agents/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /ai builder/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /settings/i })).not.toBeInTheDocument();
    expect(screen.getAllByText('Restricted')).toHaveLength(3);
  });

  it('renders ZORVEXA AI Assistant workspace with voice, search, and suggested prompts', () => {
    window.HTMLElement.prototype.scrollIntoView = () => {};
    renderWithStore(
      <MemoryRouter initialEntries={['/assistant']}>
        <Routes>
          <Route path="/assistant" element={<AssistantPage />} />
        </Routes>
      </MemoryRouter>,
      {
        user: { id: '3', name: 'Engineer', email: 'eng@zorvexa.ai', role: 'developer' },
        accessToken: 'token-dev',
      }
    );

    expect(screen.getByText('ZORVEXA AI ASSISTANT')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /new chat/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /voice conversation mode/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByPlaceholderText(/search conversations/i)).toBeInTheDocument();
    expect(screen.getByText('Security & Auth Audit')).toBeInTheDocument();
  });

  it('tokenizes syntax-highlighted code lines safely without HTML injection', () => {
    const tokens = tokenizeCodeLine('const x = "hello"; // comment');
    expect(tokens.some((t) => t.type === 'keyword' && t.text === 'const')).toBe(true);
    expect(tokens.some((t) => t.type === 'string' && t.text === '"hello"')).toBe(true);
    expect(tokens.some((t) => t.type === 'comment' && t.text === '// comment')).toBe(true);
  });

  it('encodes 16kHz PCM audio samples into valid audio/wav Blob', async () => {
    const samples = new Float32Array(4800).fill(0.1);
    const wavBlob = encodeWavFromFloat32(samples, 48000, 16000);
    expect(wavBlob.type).toBe('audio/wav');
    expect(wavBlob.size).toBe(44 + 1600 * 2);
    const buf = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(wavBlob);
    });
    const header = new Uint8Array(buf).slice(0, 4);
    expect(String.fromCharCode(...header)).toBe('RIFF');
  });

  it('renders AIBuilderPage workspace with starter prompts and stack selector', () => {
    window.HTMLElement.prototype.scrollIntoView = () => {};
    renderWithStore(
      <MemoryRouter initialEntries={['/builder']}>
        <Routes>
          <Route path="/builder" element={<AIBuilderPage />} />
        </Routes>
      </MemoryRouter>,
      {
        user: { id: '4', name: 'Architect', email: 'arch@zorvexa.ai', role: 'developer' },
        accessToken: 'token-builder',
      }
    );

    expect(screen.getByRole('button', { name: /new agent chat/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/stack selector/i)).toBeInTheDocument();
    expect(screen.getByText(/ask a programming question/i)).toBeInTheDocument();
    expect(screen.getByText(/fastapi microservice/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /setup & run/i })).toBeInTheDocument();
    expect(
      screen.getByText(/ask questions or request a project to generate code here/i)
    ).toBeInTheDocument();
  });
});

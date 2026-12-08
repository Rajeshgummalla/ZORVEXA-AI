import { createBrowserRouter } from 'react-router-dom';
import { NAVIGATION_MODULES, USER_ROLES } from '@devcrew/shared-types';
import { AppShell } from '../layouts/AppShell.jsx';
import { ProtectedRoute } from '../components/ProtectedRoute.jsx';
import { WelcomePage } from '../features/landing/WelcomePage.jsx';
import { LandingPage } from '../features/landing/LandingPage.jsx';
import { LoginPage } from '../features/auth/LoginPage.jsx';
import { RegisterPage } from '../features/auth/RegisterPage.jsx';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage.jsx';
import { DashboardOverviewPage } from '../features/dashboard/DashboardOverviewPage.jsx';
import { ProjectsPage } from '../features/projects/ProjectsPage.jsx';
import { ProjectDetailPage } from '../features/projects/ProjectDetailPage.jsx';
import { RepositoriesPage } from '../features/repositories/RepositoriesPage.jsx';
import { ReviewsPage } from '../features/reviews/ReviewsPage.jsx';
import { ReviewDetailPage } from '../features/reviews/ReviewDetailPage.jsx';
import { AgentsPage } from '../features/agents/AgentsPage.jsx';
import { AIBuilderPage } from '../features/builder/AIBuilderPage.jsx';
import { AssistantPage } from '../features/assistant/AssistantPage.jsx';
import { ReportsPage } from '../features/reports/ReportsPage.jsx';
import { ProfilePage } from '../features/profile/ProfilePage.jsx';
import { SettingsPage } from '../features/settings/SettingsPage.jsx';
import { PricingPage } from '../features/billing/PricingPage.jsx';
import { BillingDashboardPage } from '../features/billing/BillingDashboardPage.jsx';

function rolesFor(moduleKey) {
  return NAVIGATION_MODULES.find((item) => item.key === moduleKey)?.allowedRoles || null;
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: <WelcomePage />,
  },
  {
    path: '/home',
    element: <LandingPage />,
  },
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/register',
    element: <RegisterPage />,
  },
  {
    path: '/forgot-password',
    element: <ForgotPasswordPage />,
  },
  {
    path: '/pricing',
    element: (
      <div className="min-h-screen bg-canvas text-slate-100">
        <PricingPage />
      </div>
    ),
  },
  {
    path: '/assistant',
    element: (
      <ProtectedRoute allowedRoles={rolesFor('assistant')}>
        <AssistantPage />
      </ProtectedRoute>
    ),
  },
  {
    element: (
      <ProtectedRoute>
        <AppShell />
      </ProtectedRoute>
    ),
    children: [
      {
        path: '/overview',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('overview')}>
            <DashboardOverviewPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/projects',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('projects')}>
            <ProjectsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/projects/:id',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('projects')}>
            <ProjectDetailPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/repositories',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('repositories')}>
            <RepositoriesPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/reviews',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('reviews')}>
            <ReviewsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/reviews/:id',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('reviews')}>
            <ReviewDetailPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/agents',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('agents')}>
            <AgentsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/builder',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('builder')}>
            <AIBuilderPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/reports',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('reports')}>
            <ReportsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/settings',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('settings')}>
            <SettingsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/billing',
        element: (
          <ProtectedRoute allowedRoles={rolesFor('billing')}>
            <BillingDashboardPage />
          </ProtectedRoute>
        ),
      },
      {
        path: '/profile',
        element: (
          <ProtectedRoute allowedRoles={Object.values(USER_ROLES)}>
            <ProfilePage />
          </ProtectedRoute>
        ),
      },
    ],
  },
]);

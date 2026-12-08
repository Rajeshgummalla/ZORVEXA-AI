export const API_VERSION = 'v1';
export const API_BASE_PATH = `/api/${API_VERSION}`;

export const SERVICE_STATUS = Object.freeze({
  HEALTHY: 'healthy',
  DEGRADED: 'degraded',
  UNAVAILABLE: 'unavailable',
  NOT_CONFIGURED: 'not_configured',
});

export const REVIEW_TYPES = Object.freeze({
  FULL: 'full',
  SECURITY: 'security',
  PERFORMANCE: 'performance',
  BUG_DETECTION: 'bug_detection',
  CODE_QUALITY: 'code_quality',
});

export const SEVERITY_LEVELS = Object.freeze({
  CRITICAL: 'critical',
  HIGH: 'high',
  MEDIUM: 'medium',
  LOW: 'low',
  INFO: 'informational',
});

export const AGENT_ROLES = Object.freeze({
  SUPERVISOR: 'supervisor',
  BUG_DETECTION: 'bug_detection',
  SECURITY: 'security',
  PERFORMANCE: 'performance',
  CODE_QUALITY: 'code_quality',
  REVIEWER: 'reviewer',
});

export const REVIEW_STATUS = Object.freeze({
  QUEUED: 'queued',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
});

export const FINDING_STATUS = Object.freeze({
  OPEN: 'open',
  RESOLVED: 'resolved',
  DISMISSED: 'dismissed',
});

export const AGENT_RUN_STATUS = Object.freeze({
  PENDING: 'pending',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  SKIPPED: 'skipped',
});

export const USER_ROLES = Object.freeze({
  ADMIN: 'admin',
  DEVELOPER: 'developer',
  VIEWER: 'viewer',
});

export const PERMISSIONS = Object.freeze({
  OVERVIEW_VIEW: 'overview:view',
  PROJECTS_READ: 'projects:read',
  PROJECTS_WRITE: 'projects:write',
  REPOSITORIES_READ: 'repositories:read',
  REPOSITORIES_WRITE: 'repositories:write',
  REVIEWS_READ: 'reviews:read',
  REVIEWS_EXECUTE: 'reviews:execute',
  AGENTS_READ: 'agents:read',
  AGENTS_MANAGE: 'agents:manage',
  REPORTS_READ: 'reports:read',
  REPORTS_EXPORT: 'reports:export',
  SETTINGS_VIEW: 'settings:view',
  USERS_MANAGE: 'users:manage',
  PROFILE_MANAGE: 'profile:manage',
  ASSISTANT_USE: 'assistant:use',
  BILLING_READ: 'billing:read',
  BILLING_MANAGE: 'billing:manage',
});

export const ROLE_PERMISSIONS = Object.freeze({
  [USER_ROLES.ADMIN]: Object.freeze(Object.values(PERMISSIONS)),
  [USER_ROLES.DEVELOPER]: Object.freeze([
    PERMISSIONS.OVERVIEW_VIEW,
    PERMISSIONS.PROJECTS_READ,
    PERMISSIONS.PROJECTS_WRITE,
    PERMISSIONS.REPOSITORIES_READ,
    PERMISSIONS.REPOSITORIES_WRITE,
    PERMISSIONS.REVIEWS_READ,
    PERMISSIONS.REVIEWS_EXECUTE,
    PERMISSIONS.AGENTS_READ,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.SETTINGS_VIEW,
    PERMISSIONS.PROFILE_MANAGE,
    PERMISSIONS.ASSISTANT_USE,
    PERMISSIONS.BILLING_READ,
    PERMISSIONS.BILLING_MANAGE,
  ]),
  [USER_ROLES.VIEWER]: Object.freeze([
    PERMISSIONS.OVERVIEW_VIEW,
    PERMISSIONS.PROJECTS_READ,
    PERMISSIONS.REPOSITORIES_READ,
    PERMISSIONS.REVIEWS_READ,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.PROFILE_MANAGE,
    PERMISSIONS.ASSISTANT_USE,
    PERMISSIONS.BILLING_READ,
  ]),
});

export const PLAN_TIERS = Object.freeze({
  FREE: 'free',
  PRO: 'pro',
  ENTERPRISE: 'enterprise',
});

export const BILLING_INTERVALS = Object.freeze({
  MONTH: 'month',
  YEAR: 'year',
  CUSTOM: 'custom',
});

export const SUBSCRIPTION_STATUS = Object.freeze({
  CREATED: 'CREATED',
  AUTHENTICATED: 'AUTHENTICATED',
  ACTIVE: 'ACTIVE',
  PENDING: 'PENDING',
  HALTED: 'HALTED',
  PAST_DUE: 'PAST_DUE',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
});

export const PAYMENT_STATUS = Object.freeze({
  CREATED: 'created',
  AUTHORIZED: 'authorized',
  CAPTURED: 'captured',
  FAILED: 'failed',
  REFUNDED: 'refunded',
});

export const USAGE_FEATURES = Object.freeze({
  AI_MESSAGES: 'ai_messages',
  CODE_GENERATIONS: 'code_generations',
  PROJECTS: 'projects',
  AGENT_AUDITS: 'agent_audits',
  VOICE_AI: 'voice_ai',
});

export const PAYMENT_PROVIDERS = Object.freeze({
  INTERNAL: 'internal',
  RAZORPAY: 'razorpay',
  STRIPE: 'stripe',
  UPI_QR: 'upi_qr',
});

export const VOICE_STATES = Object.freeze({
  IDLE: 'IDLE',
  LISTENING: 'LISTENING',
  TRANSCRIBING: 'TRANSCRIBING',
  THINKING: 'THINKING',
  EXECUTING_AGENTS: 'EXECUTING_AGENTS',
  SPEAKING: 'SPEAKING',
  ERROR: 'ERROR',
});

export const ASSISTANT_INTENTS = Object.freeze({
  GENERAL_EXPLANATION: 'general_explanation',
  CODE_GENERATION: 'code_generation',
  CODE_DEBUGGING: 'code_debugging',
  CODE_REVIEW: 'code_review',
  SECURITY_ANALYSIS: 'security_analysis',
  PERFORMANCE_OPTIMIZATION: 'performance_optimization',
  REPOSITORY_ANALYSIS: 'repository_analysis',
  ARCHITECTURE_RECOMMENDATION: 'architecture_recommendation',
  DOCUMENTATION_GENERATION: 'documentation_generation',
  MULTI_AGENT_EXECUTION: 'multi_agent_execution',
});

export const NAVIGATION_MODULES = Object.freeze([
  {
    key: 'assistant',
    label: 'ZORVEXA Assistant',
    path: '/assistant',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER, USER_ROLES.VIEWER],
    requiredPermission: PERMISSIONS.ASSISTANT_USE,
    phase: 'Active',
    implemented: true,
    description: 'Voice and text conversational intelligence connected to multi-agent workflows.',
  },
  {
    key: 'overview',
    label: 'Overview',
    path: '/overview',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER, USER_ROLES.VIEWER],
    requiredPermission: PERMISSIONS.OVERVIEW_VIEW,
    phase: 'Active',
    implemented: true,
    description: 'Live platform metrics, review activity, and service telemetry.',
  },
  {
    key: 'projects',
    label: 'Projects',
    path: '/projects',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER, USER_ROLES.VIEWER],
    requiredPermission: PERMISSIONS.PROJECTS_READ,
    phase: 'Active',
    implemented: true,
    description: 'Create and organize engineering projects and team memberships.',
  },
  {
    key: 'repositories',
    label: 'Repositories',
    path: '/repositories',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER, USER_ROLES.VIEWER],
    requiredPermission: PERMISSIONS.REPOSITORIES_READ,
    phase: 'Active',
    implemented: true,
    description: 'Connect GitHub repositories, inspect branches, and verify commits.',
  },
  {
    key: 'reviews',
    label: 'Code Reviews',
    path: '/reviews',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER, USER_ROLES.VIEWER],
    requiredPermission: PERMISSIONS.REVIEWS_READ,
    phase: 'Active',
    implemented: true,
    description: 'Trigger multi-agent code reviews and inspect evidence-backed findings.',
  },
  {
    key: 'agents',
    label: 'AI Agents',
    path: '/agents',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER],
    requiredPermission: PERMISSIONS.AGENTS_READ,
    phase: 'Active',
    implemented: true,
    description: 'Monitor Supervisor and specialist LangGraph agent execution and logs.',
  },
  {
    key: 'builder',
    label: 'AI Builder',
    path: '/builder',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER],
    requiredPermission: PERMISSIONS.PROJECTS_WRITE,
    phase: 'Active',
    implemented: true,
    description: 'Generate multi-file software projects from natural language prompts.',
  },
  {
    key: 'reports',
    label: 'Reports',
    path: '/reports',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER, USER_ROLES.VIEWER],
    requiredPermission: PERMISSIONS.REPORTS_READ,
    phase: 'Active',
    implemented: true,
    description: 'Review engineering audit summaries and export PDF/JSON reports.',
  },
  {
    key: 'settings',
    label: 'Settings',
    path: '/settings',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER],
    requiredPermission: PERMISSIONS.SETTINGS_VIEW,
    phase: 'Active',
    implemented: true,
    description: 'Session security, RBAC policy matrix, and admin user management.',
  },
  {
    key: 'billing',
    label: 'Billing & Plans',
    path: '/billing',
    allowedRoles: [USER_ROLES.ADMIN, USER_ROLES.DEVELOPER, USER_ROLES.VIEWER],
    requiredPermission: PERMISSIONS.BILLING_READ,
    phase: 'Active',
    implemented: true,
    description: 'Subscription management, usage telemetry, invoices, and plan upgrades.',
  },
]);

export function getRolePermissions(role) {
  return ROLE_PERMISSIONS[role] || [];
}

export function hasPermission(role, permission) {
  return getRolePermissions(role).includes(permission);
}

export const AUDIT_ACTIONS = Object.freeze({
  AUTH_REGISTER: 'auth.register',
  AUTH_LOGIN: 'auth.login',
  AUTH_LOGIN_FAILED: 'auth.login_failed',
  AUTH_REFRESH: 'auth.refresh',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_PASSWORD_RESET_REQUESTED: 'auth.password_reset_requested',
  AUTH_PASSWORD_RESET: 'auth.password_reset',
  USER_PROFILE_UPDATED: 'user.profile_updated',
  USER_ROLE_UPDATED: 'user.role_updated',
  ORG_CREATED: 'organization.created',
  PROJECT_CREATED: 'project.created',
  PROJECT_UPDATED: 'project.updated',
  PROJECT_DELETED: 'project.deleted',
  REPO_CONNECTED: 'repository.connected',
  REPO_DELETED: 'repository.deleted',
  REVIEW_CREATED: 'review.created',
  REVIEW_CANCELLED: 'review.cancelled',
  REVIEW_COMPLETED: 'review.completed',
  SUBSCRIPTION_ASSIGNED: 'subscription.assigned',
  SUBSCRIPTION_CHECKOUT_CREATED: 'subscription.checkout_created',
  SUBSCRIPTION_PAYMENT_VERIFIED: 'subscription.payment_verified',
  SUBSCRIPTION_ACTIVATED: 'subscription.activated',
  SUBSCRIPTION_RENEWED: 'subscription.renewed',
  SUBSCRIPTION_PAYMENT_FAILED: 'subscription.payment_failed',
  SUBSCRIPTION_CANCELLED: 'subscription.cancelled',
  SUBSCRIPTION_CHANGED: 'subscription.changed',
  SUBSCRIPTION_EXPIRED: 'subscription.expired',
  SUBSCRIPTION_WEBHOOK_PROCESSED: 'subscription.webhook_processed',
  SUBSCRIPTION_UPI_SUBMITTED: 'subscription.upi_submitted',
});

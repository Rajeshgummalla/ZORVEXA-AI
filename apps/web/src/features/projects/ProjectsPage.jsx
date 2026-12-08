import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { hasPermission, PERMISSIONS } from '@devcrew/shared-types';
import { Building2, FolderGit2, Plus, Trash2 } from 'lucide-react';
import { extractPaywallPayload, showPaywall } from '../billing/subscriptionSlice.js';
import {
  createOrganizationRequest,
  createProjectRequest,
  deleteProjectRequest,
  listOrganizationsRequest,
  listProjectsRequest,
} from '../../services/apiClient.js';

export function ProjectsPage() {
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);
  const canWrite = hasPermission(user?.role, PERMISSIONS.PROJECTS_WRITE);

  const [organizations, setOrganizations] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultBranch, setDefaultBranch] = useState('main');
  const [creating, setCreating] = useState(false);

  const [orgName, setOrgName] = useState('');
  const [creatingOrg, setCreatingOrg] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [orgsRes, projectsRes] = await Promise.all([
        listOrganizationsRequest(),
        listProjectsRequest(selectedOrgId ? { organizationId: selectedOrgId } : {}),
      ]);
      setOrganizations(orgsRes.data || []);
      setProjects(projectsRes.data || []);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Unable to load projects');
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateProject = async (event) => {
    event.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await createProjectRequest({
        name,
        description,
        defaultBranch,
        ...(selectedOrgId ? { organizationId: selectedOrgId } : {}),
      });
      setName('');
      setDescription('');
      await loadData();
    } catch (err) {
      const paywall = extractPaywallPayload(err);
      if (paywall) {
        dispatch(showPaywall(paywall));
      }
      setError(err.response?.data?.error?.message || 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const handleCreateOrg = async (event) => {
    event.preventDefault();
    if (!orgName.trim()) return;
    setCreatingOrg(true);
    setError(null);
    try {
      const res = await createOrganizationRequest({ name: orgName.trim() });
      setOrgName('');
      setSelectedOrgId(res.data.organization.id);
      await loadData();
    } catch (err) {
      const paywall = extractPaywallPayload(err);
      if (paywall) {
        dispatch(showPaywall(paywall));
      }
      setError(err.response?.data?.error?.message || 'Failed to create organization');
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleDeleteProject = async (id) => {
    setError(null);
    try {
      await deleteProjectRequest(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Failed to delete project');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-borderSubtle pb-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold text-white">Projects & Organizations</h1>
          <p className="mt-1 text-sm text-slate-400">
            Organize repositories and multi-agent code review pipelines by project.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-accentCyan" />
          <select
            aria-label="Filter by organization"
            value={selectedOrgId}
            onChange={(e) => setSelectedOrgId(e.target.value)}
            className="rounded-lg border border-borderSubtle bg-surface px-3 py-2 text-xs text-slate-200"
          >
            <option value="">All Organizations</option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {canWrite && (
        <div className="grid gap-5 lg:grid-cols-3">
          <form
            onSubmit={handleCreateProject}
            className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-5 lg:col-span-2"
          >
            <h2 className="text-sm font-semibold text-white">Create Project</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300">Project Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Core Payments API"
                  className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Default Branch</label>
                <input
                  type="text"
                  value={defaultBranch}
                  onChange={(e) => setDefaultBranch(e.target.value)}
                  placeholder="main"
                  className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white focus:border-accentBlue focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Microservice handling checkout and webhooks"
                className="mt-1.5 w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 rounded-lg bg-accentBlue px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              {creating ? 'Creating...' : 'Create Project'}
            </button>
          </form>

          <form
            onSubmit={handleCreateOrg}
            className="space-y-4 rounded-xl border border-borderSubtle bg-surface p-5"
          >
            <h2 className="text-sm font-semibold text-white">New Organization</h2>
            <p className="text-xs text-slate-400">
              Create a shared workspace for team repositories and RBAC memberships.
            </p>
            <input
              type="text"
              required
              minLength={2}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="Platform Security Team"
              className="w-full rounded-lg border border-borderSubtle bg-panel px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-accentBlue focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingOrg}
              className="w-full rounded-lg border border-borderSubtle bg-panel px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-60"
            >
              {creatingOrg ? 'Creating...' : 'Create Organization'}
            </button>
          </form>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((project) => (
          <div
            key={project.id}
            className="flex flex-col justify-between rounded-xl border border-borderSubtle bg-surface p-5 transition-colors hover:border-slate-700"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <Link
                  to={`/projects/${project.id}`}
                  className="flex items-center gap-2.5 text-sm font-semibold text-white hover:text-accentCyan"
                >
                  <FolderGit2 className="h-4 w-4 text-accentBlue" />
                  {project.name}
                </Link>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => handleDeleteProject(project.id)}
                    title="Delete project"
                    className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-2 text-xs text-slate-400">
                {project.description || 'No description provided.'}
              </p>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-borderSubtle pt-3 text-[11px] text-slate-400">
              <span>{project.organizationId?.name || 'Organization'}</span>
              <span className="font-mono text-slate-300">{project.defaultBranch}</span>
            </div>
          </div>
        ))}
      </div>

      {!loading && projects.length === 0 && (
        <div className="rounded-xl border border-dashed border-borderSubtle p-10 text-center text-sm text-slate-400">
          No projects yet. Create your first project above to connect repositories.
        </div>
      )}
    </div>
  );
}

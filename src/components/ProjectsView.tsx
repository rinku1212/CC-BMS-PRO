import React, {useMemo, useState} from 'react';
import {
  Briefcase,
  Building2,
  Camera,
  Check,
  FileSignature,
  FileText,
  MapPin,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {api} from '../lib/api';
import {hasSnapshotChanged} from '../lib/formValidation';
import type {
  AgreementSummary,
  CustomerRecord,
  FollowupRecord,
  ProjectRecord,
  ProjectStatus,
  QuotationSummary,
  SiteVisitRecord,
} from '../types';

interface ProjectsViewProps {
  projects: ProjectRecord[];
  customers: CustomerRecord[];
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  siteVisits: SiteVisitRecord[];
  followups: FollowupRecord[];
  onRefresh: () => void;
  onStartQuotationForProject: (customerId: string | null, projectId: string) => void;
  onOpenClients: () => void;
}

const STATUS_FILTERS: Array<'All' | ProjectStatus> = [
  'All',
  'Active',
  'Lead',
  'On Hold',
  'Completed',
  'Cancelled',
];

function getStatusColorClass(status: string): string {
  switch (status) {
    case 'Active':
      return 'text-[#008C72] dark:text-[#27C98A] bg-[#008C72]/10 dark:bg-[#00BFA5]/15';
    case 'Lead':
      return 'text-[#008FAE] dark:text-[#00CFFF] bg-[#008FAE]/10 dark:bg-[#00CFFF]/15';
    case 'On Hold':
      return 'text-[#B77910] dark:text-[#FFB547] bg-[#B77910]/10 dark:bg-[#FFB547]/15';
    case 'Completed':
      return 'text-[#1769E8] dark:text-[#66A8FF] bg-[#1769E8]/10 dark:bg-[#1677FF]/15';
    case 'Cancelled':
      return 'text-[#D83B50] dark:text-[#FF5C70] bg-[#D83B50]/10 dark:bg-[#FF5C70]/15';
    default:
      return 'text-[var(--cc-text-2)] bg-[var(--cc-surface-2)]';
  }
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  customers,
  quotations,
  agreements,
  siteVisits,
  followups,
  onRefresh,
  onStartQuotationForProject,
  onOpenClients,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | ProjectStatus>('All');
  const [editing, setEditing] = useState<Partial<ProjectRecord> | null>(null);
  const [editingBaseline, setEditingBaseline] = useState('');
  const [confirmDiscardProject, setConfirmDiscardProject] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const customerMap = useMemo(() => {
    const map = new Map<string, CustomerRecord>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'All' && p.status !== statusFilter) return false;
      if (!q) return true;
      const custName = p.customer_id ? customerMap.get(p.customer_id)?.name || '' : '';
      return [p.name, p.area_name, p.area_code, p.address, p.property_type, custName, p.notes]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [projects, statusFilter, search, customerMap]);

  const summary = useMemo(
    () => ({
      total: projects.length,
      active: projects.filter((p) => p.status === 'Active').length,
      lead: projects.filter((p) => p.status === 'Lead').length,
      completed: projects.filter((p) => p.status === 'Completed').length,
    }),
    [projects],
  );

  function openCreateProject() {
    setErrMsg('');
    setOkMsg('');
    setConfirmDiscardProject(false);
    const initial: Partial<ProjectRecord> = {
      name: '',
      customer_id: customers[0]?.id || null,
      area_name: '',
      area_code: 'cc',
      property_type: 'Residential Building',
      address: '',
      status: 'Active',
      notes: '',
    };
    setEditingBaseline(JSON.stringify(initial));
    setEditing(initial);
  }

  function openEditProject(p: ProjectRecord) {
    setErrMsg('');
    setOkMsg('');
    setConfirmDiscardProject(false);
    const initial = {...p};
    setEditingBaseline(JSON.stringify(initial));
    setEditing(initial);
  }

  function requestCloseEditing() {
    if (
      editing &&
      hasSnapshotChanged(editingBaseline, JSON.stringify(editing)) &&
      !confirmDiscardProject
    ) {
      setConfirmDiscardProject(true);
      return;
    }
    setConfirmDiscardProject(false);
    setEditing(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing?.name?.trim()) {
      setErrMsg('Project name is required.');
      return;
    }
    setSaving(true);
    setErrMsg('');
    setOkMsg('');
    try {
      const savedName = editing.name.trim();
      const wasUpdate = Boolean(editing.id);
      await api.saveProject(editing);
      setEditing(null);
      setConfirmDiscardProject(false);
      setOkMsg(wasUpdate ? `Updated project "${savedName}".` : `Created project "${savedName}".`);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save project.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-12 pt-5 md:pt-7 space-y-5 cc-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)] flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--cc-emerald)]/15 text-[var(--cc-emerald)]">
              <Briefcase className="w-5 h-5" />
            </span>
            Projects Directory
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--cc-text-2)]">
            Track building projects, linked clients, quotations, agreements, and inspection history.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateProject}
          className="inline-flex items-center gap-1.5 rounded-xl cc-grad-emerald px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-md hover:opacity-95 min-h-[44px]"
        >
          <Plus className="w-4 h-4" />
          New Project
        </button>
      </div>

      {errMsg && (
        <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
          {errMsg}
        </div>
      )}
      {okMsg && (
        <div className="rounded-xl border border-[var(--cc-success)]/40 bg-[var(--cc-success)]/10 px-4 py-3 text-sm text-[var(--cc-success)] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{okMsg}</span>
        </div>
      )}

      {/* Status Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="cc-card p-3.5">
          <div className="text-xs text-[var(--cc-text-muted)]">Total Projects</div>
          <div className="mt-1 font-display text-2xl font-bold text-[var(--cc-text)] tabular-nums">
            {summary.total}
          </div>
        </div>
        <div className="cc-card p-3.5">
          <div className="text-xs text-[var(--cc-text-muted)]">Active Sites</div>
          <div className="mt-1 font-display text-2xl font-bold text-[var(--cc-emerald)] tabular-nums">
            {summary.active}
          </div>
        </div>
        <div className="cc-card p-3.5">
          <div className="text-xs text-[var(--cc-text-muted)]">Lead / Pipeline</div>
          <div className="mt-1 font-display text-2xl font-bold text-[var(--cc-cyan)] tabular-nums">
            {summary.lead}
          </div>
        </div>
        <div className="cc-card p-3.5">
          <div className="text-xs text-[var(--cc-text-muted)]">Completed</div>
          <div className="mt-1 font-display text-2xl font-bold text-[var(--cc-blue)] tabular-nums">
            {summary.completed}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="cc-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl bg-[var(--cc-surface-2)] p-1 max-w-full">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors min-h-[38px] sm:min-h-[34px] ${
                statusFilter === st
                  ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] shadow-xs border border-[var(--cc-border)]'
                  : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
          <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects, area, client..."
            className="cc-input w-full pl-9 pr-3 py-2 text-sm min-h-[40px]"
          />
        </div>
      </div>

      {/* Add / Edit Project Form */}
      {editing && (
        <form onSubmit={handleSave} className="cc-card p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              {editing.id ? 'Edit Project' : 'Create New Project'}
            </h2>
            <button
              type="button"
              onClick={requestCloseEditing}
              aria-label="Close project form"
              className="p-2 rounded-lg text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] hover:bg-[var(--cc-surface-2)] min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {confirmDiscardProject && (
            <div className="rounded-xl border border-[var(--cc-warning)]/40 bg-[var(--cc-warning)]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--cc-warning)]">
                Discard unsaved project changes?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscardProject(false)}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscardProject(false);
                    setEditing(null);
                  }}
                  className="rounded-lg bg-[var(--cc-danger)] px-3 py-1.5 font-semibold text-white min-h-[36px]"
                >
                  Discard
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Project Name *
              </label>
              <input
                type="text"
                required
                value={editing.name || ''}
                onChange={(e) => setEditing({...editing, name: e.target.value})}
                placeholder="e.g. Nasirabad Duplex Renovation"
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Linked Customer
              </label>
              <select
                value={editing.customer_id || ''}
                onChange={(e) => setEditing({...editing, customer_id: e.target.value || null})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              >
                <option value="">No Linked Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Status
              </label>
              <select
                value={editing.status || 'Active'}
                onChange={(e) => setEditing({...editing, status: e.target.value as ProjectStatus})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              >
                <option value="Lead">Lead</option>
                <option value="Active">Active</option>
                <option value="On Hold">On Hold</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Property Type
              </label>
              <input
                type="text"
                value={editing.property_type || ''}
                onChange={(e) => setEditing({...editing, property_type: e.target.value})}
                placeholder="Residential / Commercial / Industrial"
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Area Name
              </label>
              <input
                type="text"
                value={editing.area_name || ''}
                onChange={(e) => setEditing({...editing, area_name: e.target.value})}
                placeholder="e.g. Khulshi / Halishahar"
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Area Code
              </label>
              <input
                type="text"
                value={editing.area_code || ''}
                onChange={(e) => setEditing({...editing, area_code: e.target.value})}
                placeholder="cc"
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Site Address
              </label>
              <input
                type="text"
                value={editing.address || ''}
                onChange={(e) => setEditing({...editing, address: e.target.value})}
                placeholder="Full site location address"
                className="cc-input w-full px-3 py-2 text-sm min-h-[42px]"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Notes
              </label>
              <textarea
                rows={2}
                value={editing.notes || ''}
                onChange={(e) => setEditing({...editing, notes: e.target.value})}
                placeholder="Project scope, floor count, remarks..."
                className="cc-input w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={requestCloseEditing}
              className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[42px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl cc-grad-emerald px-4 py-2 text-xs font-semibold text-white min-h-[42px] disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Project'}
            </button>
          </div>
        </form>
      )}

      {/* Project List */}
      {filtered.length === 0 ? (
        <div className="cc-card p-10 text-center space-y-2">
          <p className="text-sm text-[var(--cc-text-2)]">No projects found matching this filter.</p>
          <p className="text-xs text-[var(--cc-text-muted)]">
            Create a project here or link projects directly from a customer profile.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map((p) => {
            const client = p.customer_id ? customerMap.get(p.customer_id) : undefined;
            const linkedQuotes = quotations.filter((q) => q.project_id === p.id).length;
            const linkedAgreements = agreements.filter((a) => a.project_id === p.id).length;
            const linkedVisits = siteVisits.filter((v) => v.project_id === p.id).length;
            const linkedFollowups = followups.filter(
              (f) => f.project_id === p.id && f.status === 'Pending',
            ).length;

            return (
              <div
                key={p.id}
                className="cc-card p-4 flex flex-col justify-between gap-3 hover:border-[var(--cc-emerald)]/60 transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-bold text-[var(--cc-text)] truncate">
                        {p.name}
                      </h3>
                      <div className="mt-0.5 text-xs text-[var(--cc-text-2)]">
                        {client ? (
                          <button
                            type="button"
                            onClick={onOpenClients}
                            className="font-semibold text-[var(--cc-cyan)] hover:underline"
                          >
                            {client.name}
                          </button>
                        ) : (
                          <span>Unassigned Client</span>
                        )}
                        {p.property_type ? ` · ${p.property_type}` : ''}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${getStatusColorClass(
                        p.status,
                      )}`}
                    >
                      {p.status}
                    </span>
                  </div>

                  {(p.address || p.area_name) && (
                    <div className="flex items-start gap-1.5 text-xs text-[var(--cc-text-muted)]">
                      <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--cc-emerald)]" />
                      <span>{[p.address, p.area_name].filter(Boolean).join(' · ')}</span>
                    </div>
                  )}

                  {p.notes && (
                    <p className="text-xs text-[var(--cc-text-2)] line-clamp-2">{p.notes}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[var(--cc-text-muted)] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5 text-[var(--cc-blue)]" />
                      {linkedQuotes} quotes
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileSignature className="w-3.5 h-3.5 text-[var(--cc-magenta)]" />
                      {linkedAgreements} agr.
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Camera className="w-3.5 h-3.5 text-[var(--cc-purple)]" />
                      {linkedVisits} visits
                    </span>
                    {linkedFollowups > 0 && (
                      <span className="inline-flex items-center gap-1 text-[var(--cc-amber)] font-semibold">
                        <Building2 className="w-3.5 h-3.5" />
                        {linkedFollowups} pending follow-ups
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--cc-border-subtle)]">
                  <button
                    type="button"
                    onClick={() => onStartQuotationForProject(p.customer_id || null, p.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg cc-grad-blue px-3 py-1.5 text-xs font-semibold text-white min-h-[40px] sm:min-h-[36px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Quotation
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditProject(p)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-emerald)] min-h-[40px]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

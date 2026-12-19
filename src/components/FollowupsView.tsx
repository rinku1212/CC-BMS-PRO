import React, {useEffect, useMemo, useState} from 'react';
import {Bell, Check, CheckCircle2, Plus, RotateCcw, Search, X} from 'lucide-react';
import {api} from '../lib/api';
import {getDhakaDateStr} from '../lib/dhakaTime';
import {
  filterRecordsByCustomer,
  hasSnapshotChanged,
  reconcileLinkedChildId,
} from '../lib/formValidation';
import {useBeforeUnloadGuard} from '../lib/useUnsavedGuard';
import type {
  AgreementSummary,
  CustomerPriority,
  CustomerRecord,
  FollowupRecord,
  ProjectRecord,
  QuotationSummary,
  SiteVisitRecord,
} from '../types';

interface Props {
  followups: FollowupRecord[];
  customers: CustomerRecord[];
  projects: ProjectRecord[];
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  siteVisits: SiteVisitRecord[];
  preselectedCustomerId?: string | null;
  onRefresh: () => void;
}

export const FollowupsView: React.FC<Props> = ({
  followups,
  customers,
  projects,
  quotations,
  agreements,
  siteVisits,
  preselectedCustomerId,
  onRefresh,
}) => {
  const todayIso = getDhakaDateStr();
  const [tab, setTab] = useState<'today' | 'overdue' | 'upcoming' | 'completed' | 'all'>('today');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<FollowupRecord> | null>(null);
  const [editingBaseline, setEditingBaseline] = useState<Partial<FollowupRecord> | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [notifNote, setNotifNote] = useState('');
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  const isDirty = Boolean(editing && editingBaseline && hasSnapshotChanged(editingBaseline, editing));
  useBeforeUnloadGuard(isDirty);

  function openEditor(draft: Partial<FollowupRecord>) {
    setConfirmDiscard(false);
    setErrMsg('');
    setOkMsg('');
    setEditing(draft);
    setEditingBaseline(draft);
  }

  function requestCloseEditor() {
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setEditing(null);
    setEditingBaseline(null);
  }

  useEffect(() => {
    if (preselectedCustomerId) {
      openEditor({
        customer_id: preselectedCustomerId,
        title: 'Client Follow-up',
        due_date: todayIso,
        priority: 'Normal',
        purpose: 'Quotation / Project Follow-up',
        next_action: '',
        notes: '',
        status: 'Pending',
      });
    }
  }, [preselectedCustomerId, todayIso]);

  const counts = useMemo(() => {
    let today = 0;
    let overdue = 0;
    let upcoming = 0;
    let completed = 0;
    for (const f of followups) {
      if (f.status === 'Completed') {
        completed += 1;
      } else if (f.status === 'Pending') {
        if (f.due_date && f.due_date < todayIso) overdue += 1;
        else if (f.due_date === todayIso) today += 1;
        else upcoming += 1;
      }
    }
    return {today, overdue, upcoming, completed, all: followups.length};
  }, [followups, todayIso]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return followups.filter((f) => {
      if (tab === 'today' && !(f.status === 'Pending' && f.due_date === todayIso)) return false;
      if (tab === 'overdue' && !(f.status === 'Pending' && f.due_date && f.due_date < todayIso))
        return false;
      if (tab === 'upcoming' && !(f.status === 'Pending' && (!f.due_date || f.due_date > todayIso)))
        return false;
      if (tab === 'completed' && f.status !== 'Completed') return false;
      if (q) {
        const hay = [
          f.title,
          f.customer_name,
          f.customer_phone,
          f.project_name,
          f.quotation_no,
          f.next_action,
          f.notes,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [followups, tab, search, todayIso]);

  async function handleEnableNotifications() {
    setNotifNote('');
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifNote('Browser notifications are not supported on this device/browser.');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      const dueNow = counts.today + counts.overdue;
      new Notification('CC BMS PRO Reminders Active', {
        body:
          dueNow > 0
            ? `You have ${dueNow} follow-up reminder(s) due today or overdue.`
            : 'Follow-up notifications are enabled.',
      });
      setNotifNote('Browser notifications enabled.');
    } else {
      setNotifNote(`Notification permission is "${perm}".`);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing?.title?.trim()) {
      setErrMsg('Follow-up title is required.');
      return;
    }
    if (!editing?.due_date?.trim()) {
      setErrMsg('Due date is required.');
      return;
    }
    setSaving(true);
    setErrMsg('');
    setOkMsg('');
    setConfirmDiscard(false);
    try {
      await api.saveFollowup({...editing, title: editing.title.trim()});
      setEditing(null);
      setEditingBaseline(null);
      setOkMsg(`Saved follow-up "${editing.title.trim()}".`);
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save follow-up.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(f: FollowupRecord) {
    if (togglingId) return;
    setTogglingId(f.id);
    setErrMsg('');
    setOkMsg('');
    try {
      const next = f.status === 'Completed' ? 'Pending' : 'Completed';
      await api.updateFollowupStatus(f.id, next);
      setOkMsg(
        next === 'Completed'
          ? `Marked "${f.title}" completed.`
          : `Reopened "${f.title}".`,
      );
      onRefresh();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setTogglingId(null);
    }
  }

  const scopedProjects = useMemo(
    () => filterRecordsByCustomer(projects, editing?.customer_id),
    [projects, editing?.customer_id],
  );
  const scopedQuotations = useMemo(
    () => filterRecordsByCustomer(quotations, editing?.customer_id),
    [quotations, editing?.customer_id],
  );
  const scopedSiteVisits = useMemo(
    () => filterRecordsByCustomer(siteVisits, editing?.customer_id),
    [siteVisits, editing?.customer_id],
  );
  const scopedAgreements = useMemo(
    () => filterRecordsByCustomer(agreements, editing?.customer_id),
    [agreements, editing?.customer_id],
  );

  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:pt-6 lg:pb-12 cc-fade-in">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--cc-text)]">
            Follow-ups &amp; Reminders
          </h1>
          <p className="text-xs sm:text-sm text-[var(--cc-text-2)]">
            Track today&apos;s, overdue, and upcoming client calls, site visits, and quotation follow-ups.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleEnableNotifications}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-amber)] whitespace-nowrap min-h-[42px]"
          >
            <Bell className="w-4 h-4 text-[var(--cc-amber)]" />
            {notifPerm === 'granted' ? 'Notifications On' : 'Enable Notifications'}
          </button>
          <button
            type="button"
            onClick={() =>
              openEditor({
                title: '',
                due_date: todayIso,
                priority: 'Normal',
                purpose: 'Quotation Follow-up',
                next_action: '',
                notes: '',
                status: 'Pending',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl cc-grad-amber px-4 py-2 text-sm font-semibold text-white shadow-md hover:opacity-95 whitespace-nowrap shrink-0 min-h-[42px]"
          >
            <Plus className="w-4 h-4" />
            New Follow-up
          </button>
        </div>
      </div>

      {errMsg && (
        <div className="mb-4 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-sm text-[var(--cc-danger)]">
          {errMsg}
        </div>
      )}
      {okMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#168653]/30 bg-[#168653]/10 px-4 py-3 text-sm text-[#168653] dark:text-[#27C98A]">
          <Check className="w-4 h-4 shrink-0" />
          <span>{okMsg}</span>
        </div>
      )}
      {notifNote && (
        <div className="mb-4 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2.5 text-xs text-[var(--cc-text-2)]">
          {notifNote}
        </div>
      )}

      {/* Segmented Queue Tabs & Search */}
      <div className="mb-4 cc-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--cc-surface-2)] p-1 max-w-full">
          {(
            [
              ['today', `Today (${counts.today})`],
              ['overdue', `Overdue (${counts.overdue})`],
              ['upcoming', `Upcoming (${counts.upcoming})`],
              ['completed', `Completed (${counts.completed})`],
              ['all', `All (${counts.all})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors min-h-[38px] sm:min-h-[34px] ${
                tab === id
                  ? 'bg-[var(--cc-surface)] text-[var(--cc-text)] shadow-xs border border-[var(--cc-border)]'
                  : id === 'overdue' && counts.overdue > 0
                    ? 'text-[var(--cc-danger)]'
                    : 'text-[var(--cc-text-2)] hover:text-[var(--cc-text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
          <Search className="w-4 h-4 text-[var(--cc-text-muted)] absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search follow-ups..."
            className="cc-input w-full pl-9 pr-3 py-2 text-sm min-h-[40px]"
          />
        </div>
      </div>

      {/* Add / Edit Follow-up */}
      {editing && (
        <form onSubmit={handleSave} className="mb-5 cc-card p-4 md:p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--cc-border-subtle)] pb-2.5">
            <h2 className="text-sm font-bold text-[var(--cc-text)]">
              {editing.id ? 'Edit Follow-up' : 'Create Follow-up Reminder'}
            </h2>
            <button
              type="button"
              aria-label="Close follow-up form"
              onClick={requestCloseEditor}
              className="text-[var(--cc-text-muted)] hover:text-[var(--cc-text)] p-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {confirmDiscard && (
            <div className="rounded-xl border border-[#B77910]/40 bg-[#B77910]/10 dark:border-[#FFB547]/40 dark:bg-[#FFB547]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#B77910] dark:text-[#FFB547]">
                You have unsaved reminder changes. Discard them?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscard(false)}
                  className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 font-semibold text-[var(--cc-text)] min-h-[36px]"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscard(false);
                    setEditing(null);
                    setEditingBaseline(null);
                  }}
                  className="rounded-lg bg-[#D83B50] dark:bg-[#FF5C70] px-3 py-1.5 font-semibold text-white min-h-[36px]"
                >
                  Discard Changes
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Reminder Title <span className="text-[#D83B50]">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Call client for quotation feedback"
                value={editing.title || ''}
                onChange={(e) => setEditing({...editing, title: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Due Date <span className="text-[#D83B50]">*</span>
              </label>
              <input
                type="date"
                required
                value={editing.due_date || ''}
                onChange={(e) => setEditing({...editing, due_date: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Priority Level
              </label>
              <select
                value={editing.priority || 'Normal'}
                onChange={(e) =>
                  setEditing({...editing, priority: e.target.value as CustomerPriority})
                }
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="VIP">VIP</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Customer (Optional)
              </label>
              <select
                value={editing.customer_id || ''}
                onChange={(e) => {
                  const cid = e.target.value || null;
                  setEditing({
                    ...editing,
                    customer_id: cid,
                    project_id: reconcileLinkedChildId(editing.project_id, projects, cid),
                    quotation_id: reconcileLinkedChildId(editing.quotation_id, quotations, cid),
                    site_visit_id: reconcileLinkedChildId(editing.site_visit_id, siteVisits, cid),
                    agreement_id: reconcileLinkedChildId(editing.agreement_id, agreements, cid),
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No customer linked --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Linked Project (Optional)
              </label>
              <select
                value={editing.project_id || ''}
                onChange={(e) => {
                  const pid = e.target.value || null;
                  const proj = projects.find((p) => p.id === pid);
                  setEditing({
                    ...editing,
                    project_id: pid,
                    customer_id: editing.customer_id || proj?.customer_id || null,
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No project linked --</option>
                {scopedProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Linked Quotation (Optional)
              </label>
              <select
                value={editing.quotation_id || ''}
                onChange={(e) => {
                  const qid = e.target.value || null;
                  const qtn = quotations.find((q) => q.id === qid);
                  setEditing({
                    ...editing,
                    quotation_id: qid,
                    customer_id: editing.customer_id || qtn?.customer_id || null,
                    project_id: editing.project_id || qtn?.project_id || null,
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No quotation linked --</option>
                {scopedQuotations.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.quotation_no} · {q.client_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Linked Site Visit (Optional)
              </label>
              <select
                value={editing.site_visit_id || ''}
                onChange={(e) => {
                  const svid = e.target.value || null;
                  const sv = siteVisits.find((v) => v.id === svid);
                  setEditing({
                    ...editing,
                    site_visit_id: svid,
                    customer_id: editing.customer_id || sv?.customer_id || null,
                    project_id: editing.project_id || sv?.project_id || null,
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No site visit linked --</option>
                {scopedSiteVisits.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.ref_number} · {v.visit_date}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Linked Agreement (Optional)
              </label>
              <select
                value={editing.agreement_id || ''}
                onChange={(e) => {
                  const aid = e.target.value || null;
                  const agr = agreements.find((a) => a.id === aid);
                  setEditing({
                    ...editing,
                    agreement_id: aid,
                    customer_id: editing.customer_id || agr?.customer_id || null,
                    project_id: editing.project_id || agr?.project_id || null,
                  });
                }}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              >
                <option value="">-- No agreement linked --</option>
                {scopedAgreements.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.ref_number} · {a.client_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
                Next Action
              </label>
              <input
                type="text"
                placeholder="e.g. Call client at 4 PM"
                value={editing.next_action || ''}
                onChange={(e) => setEditing({...editing, next_action: e.target.value})}
                className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--cc-text-2)] mb-1">
              Notes / Context
            </label>
            <input
              type="text"
              placeholder="Optional reminder notes or talking points"
              value={editing.notes || ''}
              onChange={(e) => setEditing({...editing, notes: e.target.value})}
              className="cc-input w-full px-3 py-2 text-sm min-h-[44px]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={requestCloseEditor}
              className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-4 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[42px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl cc-grad-amber px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 min-h-[42px]"
            >
              {saving ? 'Saving...' : 'Save Follow-up'}
            </button>
          </div>
        </form>
      )}

      {/* List */}
      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="cc-card p-10 text-center text-sm text-[var(--cc-text-muted)]">
            No follow-up reminders in this view.
          </div>
        ) : (
          filtered.map((f) => {
            const isOverdue = f.status === 'Pending' && Boolean(f.due_date && f.due_date < todayIso);
            return (
              <div
                key={f.id}
                className="cc-card p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2 text-xs">
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        isOverdue ? 'text-[var(--cc-danger)]' : 'text-[var(--cc-amber)]'
                      }`}
                    >
                      {f.due_date || 'No date'}
                      {isOverdue ? ' (Overdue)' : ''}
                    </span>
                    <span className="text-[var(--cc-text-muted)]">·</span>
                    <span className="text-[var(--cc-text-2)]">{f.priority}</span>
                    {f.quotation_no && (
                      <>
                        <span className="text-[var(--cc-text-muted)]">·</span>
                        <span className="font-mono text-[var(--cc-text-muted)]">{f.quotation_no}</span>
                      </>
                    )}
                  </div>
                  <h3 className="mt-1 text-sm font-bold text-[var(--cc-text)]">
                    {f.title}
                    {f.customer_name ? ` — ${f.customer_name}` : ''}
                  </h3>
                  {(f.next_action || f.notes) && (
                    <div className="mt-0.5 text-xs text-[var(--cc-text-2)]">
                      {[f.next_action, f.notes].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={togglingId === f.id}
                    onClick={() => handleToggleStatus(f)}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold whitespace-nowrap min-h-[40px] disabled:opacity-60 ${
                      f.status === 'Completed'
                        ? 'border border-[var(--cc-border)] bg-[var(--cc-surface-2)] text-[var(--cc-text-2)]'
                        : 'cc-grad-emerald text-white'
                    }`}
                  >
                    {f.status === 'Completed' ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        {togglingId === f.id ? 'Updating...' : 'Reopen'}
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {togglingId === f.id ? 'Updating...' : 'Mark Complete'}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditor(f)}
                    className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] min-h-[40px]"
                  >
                    Edit
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

import React, {useMemo, useState} from 'react';
import {Edit3, Plus, Search, Trash2, X} from 'lucide-react';
import {api} from '../lib/api';
import type {AgreementSummary, CustomerRecord, QuotationSummary} from '../types';

interface Props {
  customers: CustomerRecord[];
  quotations: QuotationSummary[];
  agreements: AgreementSummary[];
  onRefresh: () => void;
}

export const CustomersView: React.FC<Props> = ({
  customers,
  quotations,
  agreements,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<CustomerRecord> | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      [c.name, c.phone, c.project_name, c.address].join(' ').toLowerCase().includes(q),
    );
  }, [customers, search]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing?.name?.trim()) {
      setErrorMsg('Customer name is required.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await api.saveCustomer(editing);
      setEditing(null);
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(c: CustomerRecord) {
    setErrorMsg('');
    try {
      await api.deleteCustomer(c.id);
      onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete customer.');
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:pb-12">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F3557] dark:text-white">
            Customer Database
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Saved customers automatically populate new quotations and remain linked to quotations and agreements.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            setEditing({
              name: '',
              designation: '',
              attention: '',
              phone: '',
              nid: '',
              father_name: '',
              address: '',
              project_name: '',
              area_code: '',
              notes: '',
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#F26A10] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#d95b09] min-h-[44px]"
        >
          <Plus className="w-4 h-4" />
          Add Customer
        </button>
      </div>

      {errorMsg && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {errorMsg}
        </div>
      )}

      <div className="mb-4 relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer by name, phone, project, or address..."
          className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm min-h-[44px]"
        />
      </div>

      {editing && (
        <form
          onSubmit={handleSave}
          className="mb-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F3557] dark:text-white">
              {editing.id ? 'Edit Customer' : 'New Customer'}
            </h2>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Customer Name *"
              value={editing.name || ''}
              onChange={(e) => setEditing({...editing, name: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Designation"
              value={editing.designation || ''}
              onChange={(e) => setEditing({...editing, designation: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Phone Number"
              value={editing.phone || ''}
              onChange={(e) => setEditing({...editing, phone: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Project / Building Name"
              value={editing.project_name || ''}
              onChange={(e) => setEditing({...editing, project_name: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Attention Person"
              value={editing.attention || ''}
              onChange={(e) => setEditing({...editing, attention: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Area Code (e.g. khu, bak)"
              value={editing.area_code || ''}
              onChange={(e) => setEditing({...editing, area_code: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Father's Name (for Agreements)"
              value={editing.father_name || ''}
              onChange={(e) => setEditing({...editing, father_name: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="NID Number (for Agreements)"
              value={editing.nid || ''}
              onChange={(e) => setEditing({...editing, nid: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono"
            />
            <input
              type="text"
              placeholder="Address"
              value={editing.address || ''}
              onChange={(e) => setEditing({...editing, address: e.target.value})}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0F3557] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a2742]"
            >
              {saving ? 'Saving...' : 'Save Customer'}
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
            No customers saved yet. Customers are automatically added when you save quotations, or you can add one above.
          </div>
        ) : (
          filtered.map((c) => {
            const qtCount = quotations.filter((q) => q.customer_id === c.id).length;
            const agrCount = agreements.filter((a) => a.customer_id === c.id).length;
            return (
              <div
                key={c.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[#0F3557] dark:text-white">
                      {c.name}
                    </h3>
                    {c.designation && (
                      <span className="text-xs text-slate-500">· {c.designation}</span>
                    )}
                    {c.phone && (
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        · {c.phone}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {[c.project_name, c.address].filter(Boolean).join(' — ') || 'No address recorded'}
                  </div>
                  <div className="mt-1 text-xs text-slate-400 tabular-nums">
                    {qtCount} quotation{qtCount !== 1 ? 's' : ''} · {agrCount} agreement
                    {agrCount !== 1 ? 's' : ''}
                    {c.nid ? ` · NID: ${c.nid}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(c)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(c)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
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

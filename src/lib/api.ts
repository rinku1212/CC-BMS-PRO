import type {
  AgreementData,
  AgreementPageSetup,
  AgreementSummary,
  AgreementVersion,
  AgreementClause,
  BoqRow,
  CustomerRecord,
  DocumentFormatPref,
  DocumentLanguage,
  DocumentStatus,
  QuotationAnswers,
  QuotationExtraConfig,
  QuotationLengthMode,
  QuotationSummary,
  QuotationVersion,
} from '../types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Customers
  listCustomers: (q = '') =>
    request<{customers: CustomerRecord[]}>(`/api/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  saveCustomer: (customer: Partial<CustomerRecord>) =>
    request<{customer: CustomerRecord; deduplicated?: boolean}>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(customer),
    }),
  deleteCustomer: (id: string) =>
    request<{ok: boolean}>(`/api/customers/${encodeURIComponent(id)}`, {method: 'DELETE'}),

  // Reference numbers
  getNextRef: (kind: 'quotation' | 'agreement', areaCode: string, date: string) =>
    request<{ref_number: string; quotation_no?: string}>(
      `/api/next-ref?kind=${encodeURIComponent(kind)}&areaCode=${encodeURIComponent(areaCode)}&date=${encodeURIComponent(date)}`,
    ),

  // Quotations
  listQuotations: (filters?: {q?: string; status?: string; dateFrom?: string; dateTo?: string}) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.dateFrom) params.set('dateFrom', filters.dateFrom);
    if (filters?.dateTo) params.set('dateTo', filters.dateTo);
    const qs = params.toString();
    return request<{quotations: QuotationSummary[]}>(`/api/quotations${qs ? `?${qs}` : ''}`);
  },
  getQuotation: (id: string) =>
    request<{quotation: QuotationSummary; versions: QuotationVersion[]}>(
      `/api/quotations/${encodeURIComponent(id)}`,
    ),
  saveQuotation: (payload: {
    id?: string;
    ref_number: string;
    quotation_no: string;
    customer_id?: string | null;
    client_name: string;
    phone: string;
    project_name: string;
    quote_date: string;
    status: DocumentStatus;
    language: DocumentLanguage;
    length_mode: QuotationLengthMode;
    format_pref: DocumentFormatPref;
    answers: QuotationAnswers;
    boq_rows: BoqRow[];
    extra_config: QuotationExtraConfig;
    version_note?: string;
  }) =>
    request<{quotation: QuotationSummary; version_number: number}>('/api/quotations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateQuotationStatus: (id: string, status: DocumentStatus) =>
    request<{quotation: QuotationSummary}>(`/api/quotations/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({status}),
    }),

  // Agreements
  listAgreements: (filters?: {q?: string; status?: string; dateFrom?: string; dateTo?: string}) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.dateFrom) params.set('dateFrom', filters.dateFrom);
    if (filters?.dateTo) params.set('dateTo', filters.dateTo);
    const qs = params.toString();
    return request<{agreements: AgreementSummary[]}>(`/api/agreements${qs ? `?${qs}` : ''}`);
  },
  getAgreement: (id: string) =>
    request<{agreement: AgreementSummary; versions: AgreementVersion[]}>(
      `/api/agreements/${encodeURIComponent(id)}`,
    ),
  saveAgreement: (payload: {
    id?: string;
    ref_number: string;
    quotation_id?: string | null;
    quotation_ref?: string;
    quotation_version?: number | null;
    customer_id?: string | null;
    client_name: string;
    phone: string;
    project_name: string;
    agreement_date: string;
    status: DocumentStatus;
    language: DocumentLanguage;
    page_setup: AgreementPageSetup;
    data: AgreementData;
    clauses: AgreementClause[];
    version_note?: string;
  }) =>
    request<{agreement: AgreementSummary; version_number: number}>('/api/agreements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAgreementStatus: (id: string, status: DocumentStatus) =>
    request<{agreement: AgreementSummary}>(`/api/agreements/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({status}),
    }),

  // Settings
  getSettings: () => request<{settings: Record<string, unknown>}>('/api/settings'),
  saveSetting: (key: string, value: unknown) =>
    request<{ok: boolean}>(`/api/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({value}),
    }),

  // Backup & Restore
  downloadBackup: () => request<Record<string, unknown>>('/api/backup'),
  restoreBackup: (backup: Record<string, unknown>, mode: 'merge' | 'overwrite') =>
    request<{ok: boolean; counts: {customers: number; quotations: number; agreements: number}}>(
      '/api/restore',
      {
        method: 'POST',
        body: JSON.stringify({backup, mode}),
      },
    ),
};

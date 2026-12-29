import type {
  AgreementCategory,
  AgreementClause,
  AgreementData,
  AgreementPageSetup,
  AgreementSummary,
  AgreementVersion,
  BoqRow,
  CentralDocumentRecord,
  CustomerRecord,
  DocumentCustomizationSettings,
  DocumentFormatPref,
  DocumentLanguage,
  DocumentStatus,
  FollowupRecord,
  FollowupStatus,
  KnowledgeDocStatus,
  KnowledgeDocumentRecord,
  KnowledgePageRecord,
  KnowledgeSearchHit,
  AiDoctorAnswerPayload,
  AiDoctorChatTurn,
  GlobalSearchResponse,
  ProjectRecord,
  QuotationAnswers,
  QuotationExtraConfig,
  QuotationLengthMode,
  QuotationSummary,
  QuotationVersion,
  SiteVisitRecord,
  WorkerCategoryRecord,
  WorkerDuplicateMatch,
  WorkerNoteRecord,
  WorkerProfileBundle,
  WorkerProjectAssignmentRecord,
  WorkerRecord,
} from '../types';

import {resolveApiUrl} from './apiBase';
import {getSessionToken, handleUnauthorizedResponse, type AppUserRole} from './auth';

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = getSessionToken();
  const resolvedUrl = resolveApiUrl(url);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(resolvedUrl, {
      ...options,
      headers,
    });
  } catch (err) {
    throw new ApiError(
      `Failed to connect to server (${resolvedUrl}). Please check your connection or server status.`,
      503,
      {originalError: String(err)}
    );
  }
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    handleUnauthorizedResponse();
  }
  if (res.status === 204) {
    return {} as T;
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    throw new ApiError(
      isJson
        ? String((data as {error?: string}).error || `Request failed (${res.status})`)
        : `Server returned a non-JSON error response (HTTP ${res.status}) for ${resolvedUrl}.`,
      res.status,
      (data && typeof data === 'object' ? data : {}) as Record<string, unknown>,
    );
  }
  if (!isJson) {
    throw new ApiError(
      `Server returned a non-JSON response for ${resolvedUrl}. Verify the API route or deployment.`,
      502,
      {contentType},
    );
  }
  return data as T;
}

export const api = {
  // Customers
  listCustomers: (filters?: {
    q?: string;
    area?: string;
    status?: string;
    priority?: string;
    archived?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.area) params.set('area', filters.area);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.priority) params.set('priority', filters.priority);
    if (filters?.archived) params.set('archived', '1');
    const qs = params.toString();
    return request<{customers: CustomerRecord[]}>(`/api/customers${qs ? `?${qs}` : ''}`);
  },
  checkDuplicateCustomer: (payload: {
    name?: string;
    phone?: string;
    alt_phone?: string;
    address?: string;
    excludeId?: string;
  }) =>
    request<{matches: Array<{customer: CustomerRecord; reason: string}>}>(
      '/api/customers/check-duplicate',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  getCustomerProfile: (id: string) =>
    request<{
      customer: CustomerRecord;
      projects: ProjectRecord[];
      site_visits: SiteVisitRecord[];
      quotations: QuotationSummary[];
      agreements: AgreementSummary[];
      followups: FollowupRecord[];
      documents: CentralDocumentRecord[];
    }>(`/api/customers/${encodeURIComponent(id)}/profile`),
  saveCustomer: (customer: Partial<CustomerRecord> & {forceCreate?: boolean}) =>
    request<{customer: CustomerRecord; deduplicated?: boolean}>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(customer),
    }),
  deleteCustomer: (id: string) =>
    request<{ok: boolean}>(`/api/customers/${encodeURIComponent(id)}`, {method: 'DELETE'}),

  // Projects
  listProjects: (filters?: {customer_id?: string; q?: string}) => {
    const params = new URLSearchParams();
    if (filters?.customer_id) params.set('customer_id', filters.customer_id);
    if (filters?.q) params.set('q', filters.q);
    const qs = params.toString();
    return request<{projects: Array<ProjectRecord & {customer_name?: string}>}>(
      `/api/projects${qs ? `?${qs}` : ''}`,
    );
  },
  saveProject: (project: Partial<ProjectRecord>) =>
    request<{project: ProjectRecord & {customer_name?: string}}>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(project),
    }),

  // Site Visits
  listSiteVisits: (filters?: {q?: string; customer_id?: string; worker_id?: string; status?: string}) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.customer_id) params.set('customer_id', filters.customer_id);
    if (filters?.worker_id) params.set('worker_id', filters.worker_id);
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString();
    return request<{site_visits: SiteVisitRecord[]}>(`/api/site-visits${qs ? `?${qs}` : ''}`);
  },
  saveSiteVisit: (visit: Partial<SiteVisitRecord> & {create_followup?: boolean}) =>
    request<{site_visit: SiteVisitRecord}>('/api/site-visits', {
      method: 'POST',
      body: JSON.stringify(visit),
    }),

  // Follow-ups
  listFollowups: (filters?: {customer_id?: string; status?: string}) => {
    const params = new URLSearchParams();
    if (filters?.customer_id) params.set('customer_id', filters.customer_id);
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString();
    return request<{followups: FollowupRecord[]}>(`/api/followups${qs ? `?${qs}` : ''}`);
  },
  saveFollowup: (followup: Partial<FollowupRecord>) =>
    request<{followup: FollowupRecord}>('/api/followups', {
      method: 'POST',
      body: JSON.stringify(followup),
    }),
  updateFollowupStatus: (id: string, status: FollowupStatus) =>
    request<{followup: FollowupRecord}>(`/api/followups/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({status}),
    }),

  // Central Documents
  listDocuments: (filters?: {
    q?: string;
    customer_id?: string;
    project_id?: string;
    site_visit_id?: string;
    quotation_id?: string;
    agreement_id?: string;
    worker_id?: string;
    category?: string;
    archived?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.customer_id) params.set('customer_id', filters.customer_id);
    if (filters?.project_id) params.set('project_id', filters.project_id);
    if (filters?.site_visit_id) params.set('site_visit_id', filters.site_visit_id);
    if (filters?.quotation_id) params.set('quotation_id', filters.quotation_id);
    if (filters?.agreement_id) params.set('agreement_id', filters.agreement_id);
    if (filters?.worker_id) params.set('worker_id', filters.worker_id);
    if (filters?.category) params.set('category', filters.category);
    if (filters?.archived) params.set('archived', '1');
    const qs = params.toString();
    return request<{documents: CentralDocumentRecord[]}>(`/api/documents${qs ? `?${qs}` : ''}`);
  },
  uploadDocument: (payload: {
    customer_id?: string | null;
    project_id?: string | null;
    site_visit_id?: string | null;
    quotation_id?: string | null;
    agreement_id?: string | null;
    worker_id?: string | null;
    category: string;
    title: string;
    file_name: string;
    mime_type: string;
    content_base64: string;
    caption?: string;
    notes?: string;
    is_protected?: boolean;
  }) =>
    request<{document: CentralDocumentRecord}>('/api/documents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDocument: (
    id: string,
    patch: Partial<{
      title: string;
      category: string;
      customer_id: string | null;
      project_id: string | null;
      site_visit_id: string | null;
      worker_id: string | null;
      caption: string;
      notes: string;
      archived: boolean;
    }>,
  ) =>
    request<{document: CentralDocumentRecord}>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteDocument: (id: string) =>
    request<{ok: boolean}>(`/api/documents/${encodeURIComponent(id)}`, {method: 'DELETE'}),

  // Reference numbers
  getNextRef: (
    kind: 'quotation' | 'agreement' | 'painter_agreement' | 'site_visit',
    areaCode: string,
    date: string,
  ) =>
    request<{ref_number: string; quotation_no?: string}>(
      `/api/next-ref?kind=${encodeURIComponent(kind)}&areaCode=${encodeURIComponent(areaCode)}&date=${encodeURIComponent(date)}`,
    ),

  // Quotations
  listQuotations: (filters?: {
    q?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
    customer_id?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.dateFrom) params.set('dateFrom', filters.dateFrom);
    if (filters?.dateTo) params.set('dateTo', filters.dateTo);
    if (filters?.customer_id) params.set('customer_id', filters.customer_id);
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
    project_id?: string | null;
    site_visit_id?: string | null;
    client_name: string;
    phone: string;
    project_name: string;
    quote_date: string;
    status: DocumentStatus;
    language: DocumentLanguage;
    length_mode: QuotationLengthMode;
    format_pref: DocumentFormatPref;
    followup_date?: string;
    next_action?: string;
    answers: QuotationAnswers;
    boq_rows: BoqRow[];
    extra_config: QuotationExtraConfig;
    settings_snapshot?: Partial<DocumentCustomizationSettings> | null;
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
  listAgreements: (filters?: {
    q?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
    category?: AgreementCategory | 'all';
    customer_id?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.dateFrom) params.set('dateFrom', filters.dateFrom);
    if (filters?.dateTo) params.set('dateTo', filters.dateTo);
    if (filters?.category) params.set('category', filters.category);
    if (filters?.customer_id) params.set('customer_id', filters.customer_id);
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
    agreement_category?: AgreementCategory;
    quotation_id?: string | null;
    quotation_ref?: string;
    quotation_version?: number | null;
    customer_id?: string | null;
    project_id?: string | null;
    worker_id?: string | null;
    client_name: string;
    phone: string;
    project_name: string;
    painter_name?: string;
    painter_phone?: string;
    work_type?: string;
    agreement_date: string;
    status: DocumentStatus;
    language: DocumentLanguage;
    page_setup: AgreementPageSetup;
    data: AgreementData;
    clauses: AgreementClause[];
    settings_snapshot?: Partial<DocumentCustomizationSettings> | null;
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

  // Worker Contact Book
  listWorkerCategories: (archived = false) =>
    request<{categories: WorkerCategoryRecord[]}>(
      `/api/worker-categories${archived ? '?archived=1' : ''}`,
    ),
  createWorkerCategory: (name: string) =>
    request<{category: WorkerCategoryRecord}>('/api/worker-categories', {
      method: 'POST',
      body: JSON.stringify({name}),
    }),
  renameWorkerCategory: (id: string, name: string) =>
    request<{category: WorkerCategoryRecord}>(`/api/worker-categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({name}),
    }),
  listWorkers: (filters?: {
    q?: string;
    category_id?: string;
    availability?: string;
    area?: string;
    min_exp?: string;
    max_exp?: string;
    favorites?: boolean;
    recent?: 'added' | 'contacted' | 'viewed';
    sort?: 'recent' | 'alpha' | 'category';
    archived?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.category_id) params.set('category_id', filters.category_id);
    if (filters?.availability) params.set('availability', filters.availability);
    if (filters?.area) params.set('area', filters.area);
    if (filters?.min_exp) params.set('min_exp', filters.min_exp);
    if (filters?.max_exp) params.set('max_exp', filters.max_exp);
    if (filters?.favorites) params.set('favorites', '1');
    if (filters?.recent) params.set('recent', filters.recent);
    if (filters?.sort) params.set('sort', filters.sort);
    if (filters?.archived) params.set('archived', '1');
    const qs = params.toString();
    return request<{workers: WorkerRecord[]}>(`/api/workers${qs ? `?${qs}` : ''}`);
  },
  checkWorkerDuplicates: (payload: {
    primary_phone?: string;
    alt_phone?: string;
    excludeId?: string;
  }) =>
    request<{matches: WorkerDuplicateMatch[]}>('/api/workers/check-duplicates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getWorkerProfile: (id: string, trackView = false) =>
    request<WorkerProfileBundle>(
      `/api/workers/${encodeURIComponent(id)}/profile${trackView ? '?trackView=1' : ''}`,
    ),
  saveWorker: (payload: Partial<WorkerRecord> & {forceCreate?: boolean; forceSave?: boolean}) =>
    request<{worker: WorkerRecord}>('/api/workers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importWorkers: (
    items: Array<{
      full_name: string;
      primary_phone: string;
      alt_phone?: string;
      address?: string;
      working_area?: string;
      personal_notes?: string;
      primary_category_id?: string | null;
      category_ids?: string[];
      skills?: string[];
      import_source?: 'phone_picker' | 'vcf';
      action?: 'skip' | 'update' | 'create';
      targetWorkerId?: string;
    }>,
  ) =>
    request<{
      ok: boolean;
      createdCount: number;
      updatedCount: number;
      skippedCount: number;
      importedIds: string[];
    }>('/api/workers/import', {
      method: 'POST',
      body: JSON.stringify({items}),
    }),
  updateWorkerCategory: (
    id: string,
    payload: {primary_category_id: string; category_ids?: string[]},
  ) =>
    request<{worker: WorkerRecord}>(`/api/workers/${encodeURIComponent(id)}/category`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  toggleWorkerFavorite: (id: string, is_favorite: boolean) =>
    request<{ok: boolean; is_favorite: number}>(`/api/workers/${encodeURIComponent(id)}/favorite`, {
      method: 'PATCH',
      body: JSON.stringify({is_favorite}),
    }),
  logWorkerCall: (id: string, phone: string) =>
    request<{ok: boolean; last_contacted_at: string}>(
      `/api/workers/${encodeURIComponent(id)}/log-call`,
      {
        method: 'POST',
        body: JSON.stringify({phone}),
      },
    ),
  markWorkerSavedToPhone: (id: string) =>
    request<{ok: boolean; saved_to_phone_at: string}>(
      `/api/workers/${encodeURIComponent(id)}/saved-to-phone`,
      {
        method: 'PATCH',
      },
    ),
  archiveWorker: (id: string, archived: boolean) =>
    request<{ok: boolean; archived: number}>(`/api/workers/${encodeURIComponent(id)}/archive`, {
      method: 'PATCH',
      body: JSON.stringify({archived}),
    }),
  deleteWorker: (id: string) =>
    request<{ok: boolean}>(`/api/workers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  addWorkerNote: (
    id: string,
    note_text: string,
    note_type: WorkerNoteRecord['note_type'] = 'General',
  ) =>
    request<{note: WorkerNoteRecord}>(`/api/workers/${encodeURIComponent(id)}/notes`, {
      method: 'POST',
      body: JSON.stringify({note_text, note_type}),
    }),
  saveWorkerAssignment: (
    workerId: string,
    payload: Partial<WorkerProjectAssignmentRecord>,
  ) =>
    request<{assignment: WorkerProjectAssignmentRecord}>(
      `/api/workers/${encodeURIComponent(workerId)}/assignments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  deleteWorkerAssignment: (workerId: string, assignmentId: string) =>
    request<{ok: boolean}>(
      `/api/workers/${encodeURIComponent(workerId)}/assignments/${encodeURIComponent(assignmentId)}`,
      {method: 'DELETE'},
    ),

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
    request<{
      ok: boolean;
      counts: {
        customers: number;
        quotations: number;
        agreements: number;
        projects?: number;
        site_visits?: number;
        followups?: number;
        documents?: number;
        workers?: number;
        ref_counters?: number;
        upload_files?: number;
      };
      migratedFrom?: string;
    }>('/api/restore', {
      method: 'POST',
      body: JSON.stringify({backup, mode}),
    }),

  // Document Storage Reconciliation (Admin Only)
  reconcileDocuments: (cleanupOrphans = false) =>
    request<{
      ok: boolean;
      missingIds: string[];
      orphanFiles: string[];
      deletedOrphans: string[];
    }>('/api/documents/reconcile', {
      method: 'POST',
      body: JSON.stringify({cleanupOrphans}),
    }),

  // Access Control & User Management (Admin Only)
  listAuthUsers: () =>
    request<{
      users: Array<{
        id: string;
        email: string;
        display_name: string;
        role: AppUserRole;
        status: 'active' | 'disabled';
        auth_provider: string;
        last_login_at: string;
        created_at: string;
        updated_at: string;
      }>;
    }>('/api/auth/users'),
  createAuthUser: (payload: {
    email: string;
    display_name?: string;
    role: AppUserRole;
    auth_provider: 'password' | 'firebase';
    password?: string;
  }) =>
    request<{user: Record<string, unknown>}>('/api/auth/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAuthUser: (
    id: string,
    patch: Partial<{
      display_name: string;
      role: AppUserRole;
      status: 'active' | 'disabled';
      password: string;
    }>,
  ) =>
    request<{user: Record<string, unknown>}>(`/api/auth/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  // Technical Knowledge Library & AI Building Doctor
  listKnowledgeDocuments: (filters?: {
    status?: string;
    category?: string;
    language?: string;
    q?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.category) params.set('category', filters.category);
    if (filters?.language) params.set('language', filters.language);
    if (filters?.q) params.set('q', filters.q);
    const qs = params.toString();
    return request<{documents: KnowledgeDocumentRecord[]}>(
      `/api/knowledge/documents${qs ? `?${qs}` : ''}`,
    );
  },
  getKnowledgeDocument: (id: string) =>
    request<{document: KnowledgeDocumentRecord; pages: KnowledgePageRecord[]}>(
      `/api/knowledge/documents/${encodeURIComponent(id)}`,
    ),
  searchKnowledge: (params: {
    q: string;
    status?: string;
    category?: string;
    language?: string;
    doc_id?: string;
    limit?: number;
  }) => {
    const sp = new URLSearchParams();
    sp.set('q', params.q);
    if (params.status) sp.set('status', params.status);
    if (params.category) sp.set('category', params.category);
    if (params.language) sp.set('language', params.language);
    if (params.doc_id) sp.set('doc_id', params.doc_id);
    if (params.limit) sp.set('limit', String(params.limit));
    return request<{hits: KnowledgeSearchHit[]; query: string}>(
      `/api/knowledge/search?${sp.toString()}`,
    );
  },
  uploadKnowledgeDocument: (payload: {
    title_bn: string;
    title_en?: string;
    category: string;
    document_type: string;
    language: string;
    file_name: string;
    content_base64: string;
    tags?: string[];
    status?: KnowledgeDocStatus;
    skip_index?: boolean;
  }) =>
    request<{document: KnowledgeDocumentRecord; warning?: string}>('/api/knowledge/documents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reindexKnowledgeDocument: (id: string) =>
    request<{document: KnowledgeDocumentRecord}>(
      `/api/knowledge/documents/${encodeURIComponent(id)}/reindex`,
      {method: 'POST'},
    ),
  updateKnowledgeDocumentStatus: (id: string, status: KnowledgeDocStatus) =>
    request<{document: KnowledgeDocumentRecord}>(
      `/api/knowledge/documents/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({status}),
      },
    ),
  deleteKnowledgeDocument: (id: string) =>
    request<{ok: boolean}>(`/api/knowledge/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  globalSearch: (q: string) =>
    request<GlobalSearchResponse>(`/api/search?q=${encodeURIComponent(q)}`),
  askAiDoctor: (payload: {
    query: string;
    doc_id?: string;
    language?: string;
    history?: AiDoctorChatTurn[];
  }) =>
    request<AiDoctorAnswerPayload>('/api/ai-doctor/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

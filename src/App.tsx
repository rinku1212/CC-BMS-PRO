import React, {useCallback, useEffect, useState} from 'react';
import {
  ArrowRight,
  FileSignature,
  FileText,
  FolderOpen,
  Home,
  Settings,
  Users,
} from 'lucide-react';
import {AgreementBuilder} from './components/AgreementBuilder';
import {CustomersView} from './components/CustomersView';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {QuotationBuilder} from './components/QuotationBuilder';
import {SavedDocumentsView} from './components/SavedDocumentsView';
import {SettingsCustomizationView} from './components/SettingsCustomizationView';
import {DEFAULT_DOC_SETTINGS} from './data/defaultSettings';
import {DEFAULT_FORM_SECTIONS} from './data/quotationFormSchema';
import {api} from './lib/api';
import type {
  AgreementSummary,
  CustomerRecord,
  DocumentCustomizationSettings,
  FormSection,
  QuotationSummary,
} from './types';

type AppView =
  | 'dashboard'
  | 'quotation'
  | 'agreement'
  | 'history'
  | 'customers'
  | 'settings';

export default function App() {
  const [view, setView] = useState<AppView>('dashboard');
  const [editingQuotationId, setEditingQuotationId] = useState<string | null>(null);
  const [quotationInitialTab, setQuotationInitialTab] = useState<'form' | 'preview'>('form');
  const [editingAgreementId, setEditingAgreementId] = useState<string | null>(null);

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [quotations, setQuotations] = useState<QuotationSummary[]>([]);
  const [agreements, setAgreements] = useState<AgreementSummary[]>([]);
  const [formSections, setFormSections] = useState<FormSection[]>(DEFAULT_FORM_SECTIONS);
  const [docSettings, setDocSettings] = useState<DocumentCustomizationSettings>(DEFAULT_DOC_SETTINGS);
  const [loadError, setLoadError] = useState('');

  const refreshAll = useCallback(async () => {
    try {
      setLoadError('');
      const [custRes, qtRes, agrRes, setRes] = await Promise.all([
        api.listCustomers(),
        api.listQuotations(),
        api.listAgreements(),
        api.getSettings(),
      ]);
      setCustomers(custRes.customers || []);
      setQuotations(qtRes.quotations || []);
      setAgreements(agrRes.agreements || []);

      const savedForm = setRes.settings?.form_schema;
      if (Array.isArray(savedForm) && savedForm.length > 0) {
        setFormSections(savedForm as FormSection[]);
      }
      const savedDoc = setRes.settings?.doc_settings;
      if (savedDoc && typeof savedDoc === 'object') {
        setDocSettings({...DEFAULT_DOC_SETTINGS, ...(savedDoc as Partial<DocumentCustomizationSettings>)});
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not connect to database.');
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  function openNewQuotation() {
    setEditingQuotationId(null);
    setQuotationInitialTab('form');
    setView('quotation');
  }

  function openEditQuotation(id: string) {
    setEditingQuotationId(id);
    setQuotationInitialTab('form');
    setView('quotation');
  }

  function openPreviewQuotation(id: string) {
    setEditingQuotationId(id);
    setQuotationInitialTab('preview');
    setView('quotation');
  }

  function openNewAgreement() {
    setEditingAgreementId(null);
    setView('agreement');
  }

  function openEditAgreement(id: string) {
    setEditingAgreementId(id);
    setView('agreement');
  }

  async function handleUpdateFormSections(next: FormSection[]) {
    await api.saveSetting('form_schema', next);
    setFormSections(next);
  }

  async function handleUpdateDocSettings(next: DocumentCustomizationSettings) {
    await api.saveSetting('doc_settings', next);
    setDocSettings(next);
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B131E] text-[#14202E] dark:text-slate-100">
      {/* Top Bar Contract: Brand wordmark — Nav links — Primary action */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 h-14">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <img
              src="/templates/logo-emblem.png"
              alt="COLOUR CAT Logo"
              className="h-7 w-auto object-contain"
              referrerPolicy="no-referrer"
            />
            <span className="font-display text-base font-bold tracking-tight text-[#0F3557] dark:text-white">
              COLOUR CAT
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                view === 'dashboard'
                  ? 'border-[#F26A10] text-[#0F3557] dark:text-white font-semibold'
                  : 'border-transparent hover:text-[#0F3557] dark:hover:text-white'
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setView('history')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                view === 'history'
                  ? 'border-[#F26A10] text-[#0F3557] dark:text-white font-semibold'
                  : 'border-transparent hover:text-[#0F3557] dark:hover:text-white'
              }`}
            >
              Saved Documents
            </button>
            <button
              type="button"
              onClick={() => setView('customers')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                view === 'customers'
                  ? 'border-[#F26A10] text-[#0F3557] dark:text-white font-semibold'
                  : 'border-transparent hover:text-[#0F3557] dark:hover:text-white'
              }`}
            >
              Customers
            </button>
            <button
              type="button"
              onClick={() => setView('settings')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                view === 'settings'
                  ? 'border-[#F26A10] text-[#0F3557] dark:text-white font-semibold'
                  : 'border-transparent hover:text-[#0F3557] dark:hover:text-white'
              }`}
            >
              Settings
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={openNewQuotation}
              className="rounded-lg bg-[#F26A10] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#d95b09] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              New Quotation
            </button>
          </div>
        </div>
      </header>

      {loadError && (
        <div className="no-print mx-auto max-w-6xl px-4 pt-4">
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {loadError}
          </div>
        </div>
      )}

      {/* Main Views */}
      <main>
        {view === 'dashboard' && (
          <div className="mx-auto max-w-5xl px-4 pb-24 pt-8 md:pt-12">
            {/* Simple, Brand-Grounded Header */}
            <div className="mb-8 flex flex-col items-start gap-3">
              <img
                src="/templates/logo-full.png"
                alt="COLOUR CAT — Paint Your Dream"
                className="h-11 md:h-12 w-auto object-contain"
                referrerPolicy="no-referrer"
              />
              <div>
                <h1 className="font-display text-2xl md:text-3xl font-bold text-[#0F3557] dark:text-white">
                  Quotation &amp; Agreement Management
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
                  Collect customer requirements and generate editable DOCX and print-ready PDF quotations and agreements from manually supplied project and financial information.
                </p>
              </div>
            </div>

            {/* Only Two Primary Actions on Dashboard */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <button
                type="button"
                onClick={openNewQuotation}
                className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 hover:border-[#F26A10] transition-colors flex flex-col justify-between min-h-[180px]"
              >
                <div>
                  <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#0F3557] text-white mb-4">
                    <FileText className="w-5 h-5" />
                  </div>
                  <h2 className="text-lg font-bold text-[#0F3557] dark:text-white">
                    1. Quotation Making
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Enter client &amp; project details using the 81-question bilingual smart form and generate an official COLOUR CAT quotation.
                  </p>
                </div>
                <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#F26A10]">
                  <span>Start Quotation</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>

              <button
                type="button"
                onClick={openNewAgreement}
                className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 hover:border-[#0F3557] transition-colors flex flex-col justify-between min-h-[180px]"
              >
                <div>
                  <div className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#F26A10] text-white mb-4">
                    <FileSignature className="w-5 h-5" />
                  </div>
                  <h2 className="text-lg font-bold text-[#0F3557] dark:text-white">
                    2. Agreement Making
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Select a saved quotation to automatically load project details, scope, and rates into a stamp-paper or letterhead agreement.
                  </p>
                </div>
                <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F3557] dark:text-slate-200">
                  <span>Create Agreement</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            </div>

            {/* Secondary Navigation Links */}
            <div className="mt-8 border-t border-slate-200 dark:border-slate-800 pt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setView('history')}
                className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[56px]"
              >
                <FolderOpen className="w-5 h-5 text-[#0F3557] dark:text-slate-200 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[#0F3557] dark:text-white">
                    Saved Documents / History
                  </div>
                  <div className="text-xs text-slate-500">
                    Open, edit versions, or export DOCX &amp; PDF
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setView('customers')}
                className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[56px]"
              >
                <Users className="w-5 h-5 text-[#0F3557] dark:text-slate-200 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[#0F3557] dark:text-white">
                    Customer Database
                  </div>
                  <div className="text-xs text-slate-500">
                    Reuse and manage saved client details
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setView('settings')}
                className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[56px]"
              >
                <Settings className="w-5 h-5 text-[#0F3557] dark:text-slate-200 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[#0F3557] dark:text-white">
                    Settings &amp; Customization
                  </div>
                  <div className="text-xs text-slate-500">
                    Form builder, document defaults &amp; backup
                  </div>
                </div>
              </button>
            </div>
          </div>
        )}

        {view === 'quotation' && (
          <QuotationBuilder
            editingId={editingQuotationId}
            initialTab={quotationInitialTab}
            formSections={formSections}
            settings={docSettings}
            customers={customers}
            onSaved={() => {
              refreshAll();
            }}
            onCustomersRefresh={refreshAll}
            onBack={() => setView('dashboard')}
          />
        )}

        {view === 'agreement' && (
          <AgreementBuilder
            editingId={editingAgreementId}
            quotations={quotations}
            customers={customers}
            settings={docSettings}
            onSaved={() => {
              refreshAll();
            }}
            onBack={() => setView('dashboard')}
          />
        )}

        {view === 'history' && (
          <SavedDocumentsView
            quotations={quotations}
            agreements={agreements}
            settings={docSettings}
            onEditQuotation={openEditQuotation}
            onPreviewQuotation={openPreviewQuotation}
            onEditAgreement={openEditAgreement}
            onRefresh={refreshAll}
          />
        )}

        {view === 'customers' && (
          <CustomersView
            customers={customers}
            quotations={quotations}
            agreements={agreements}
            onRefresh={refreshAll}
          />
        )}

        {view === 'settings' && (
          <SettingsCustomizationView
            formSections={formSections}
            docSettings={docSettings}
            onUpdateFormSections={handleUpdateFormSections}
            onUpdateDocSettings={handleUpdateDocSettings}
            onRestored={refreshAll}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation (Touch-friendly 44px+ targets, <= 15% sticky height) */}
      <nav className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
        <div className="grid grid-cols-5 h-16">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            className={`flex flex-col items-center justify-center text-[10px] font-medium ${
              view === 'dashboard' ? 'text-[#F26A10]' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Home className="w-5 h-5 mb-0.5" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={openNewQuotation}
            className={`flex flex-col items-center justify-center text-[10px] font-medium ${
              view === 'quotation' ? 'text-[#F26A10]' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <FileText className="w-5 h-5 mb-0.5" />
            <span>Quotation</span>
          </button>
          <button
            type="button"
            onClick={openNewAgreement}
            className={`flex flex-col items-center justify-center text-[10px] font-medium ${
              view === 'agreement' ? 'text-[#F26A10]' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <FileSignature className="w-5 h-5 mb-0.5" />
            <span>Agreement</span>
          </button>
          <button
            type="button"
            onClick={() => setView('history')}
            className={`flex flex-col items-center justify-center text-[10px] font-medium ${
              view === 'history' ? 'text-[#F26A10]' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <FolderOpen className="w-5 h-5 mb-0.5" />
            <span>History</span>
          </button>
          <button
            type="button"
            onClick={() => setView('settings')}
            className={`flex flex-col items-center justify-center text-[10px] font-medium ${
              view === 'settings' || view === 'customers'
                ? 'text-[#F26A10]'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Settings className="w-5 h-5 mb-0.5" />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}

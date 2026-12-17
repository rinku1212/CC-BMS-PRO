import React, {useEffect, useState} from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Send,
  ShieldCheck,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import {api} from '../lib/api';
import type {AiDoctorAnswerPayload, KnowledgeDocumentRecord} from '../types';

interface Props {
  initialDocId?: string | null;
  onOpenKnowledgePage: (docId: string, pageNumber: number) => void;
  onOpenLibrary: () => void;
}

interface DoctorHistoryEntry {
  id: string;
  query: string;
  askedAt: string;
  response: AiDoctorAnswerPayload;
}

const QUICK_FIELD_QUESTIONS = [
  'হাত লাগালে দেয়াল থেকে পাউডারের মতো গুঁড়ো পড়ছে কেন এবং এর সমাধান কী?',
  'What happens when a wall is burnished or over-polished with a steel trowel?',
  'How do you verify paint adhesion and surface readiness on site?',
  'দেয়াল অতিরিক্ত ঘষামাজা করে ফেললে কী কী মেরামত ও প্রাইমার ব্যবহার করতে হবে?',
  'What safety precautions and PPE should workers use during wall sanding?',
];

export const AiBuildingDoctorView: React.FC<Props> = ({
  initialDocId,
  onOpenKnowledgePage,
  onOpenLibrary,
}) => {
  const [publishedDocs, setPublishedDocs] = useState<KnowledgeDocumentRecord[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>(initialDocId || 'all');
  const [query, setQuery] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<DoctorHistoryEntry[]>([]);

  useEffect(() => {
    if (initialDocId) {
      setSelectedDocId(initialDocId);
    }
  }, [initialDocId]);

  useEffect(() => {
    api
      .listKnowledgeDocuments({status: 'published'})
      .then((res) => setPublishedDocs(res.documents))
      .catch(() => {});
  }, []);

  async function submitQuestion(text: string) {
    const q = text.trim();
    if (!q || asking) return;
    setAsking(true);
    setError('');
    try {
      const response = await api.askAiDoctor({
        query: q,
        doc_id: selectedDocId !== 'all' ? selectedDocId : undefined,
      });
      setHistory((prev) => [
        {
          id: `${Date.now()}`,
          query: q,
          askedAt: new Date().toLocaleTimeString(),
          response,
        },
        ...prev,
      ]);
      setQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to query AI Building Doctor.');
    } finally {
      setAsking(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitQuestion(query);
  }

  return (
    <div className="space-y-4">
      {/* Header & Query Composer */}
      <div className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold text-[var(--cc-text)] flex items-center gap-2">
              <Stethoscope className="w-5 h-5 text-[#008FAE] dark:text-[#00CFFF]" />
              <span>AI Building Doctor</span>
            </h1>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Evidence-grounded wall finishing &amp; surface preparation diagnostics backed strictly by published Technical Knowledge documents.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenLibrary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-emerald)] min-h-[42px] sm:min-h-0"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#008C72] dark:text-[#27C98A]" />
            <span>Browse Knowledge Library</span>
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <select
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              aria-label="Filter AI Building Doctor scope"
              className="md:col-span-4 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-2 text-xs text-[var(--cc-text)] min-h-[44px] sm:min-h-0"
            >
              <option value="all">
                All Published Guides ({publishedDocs.length})
              </option>
              {publishedDocs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title_bn || d.title_en} ({d.page_count}p)
                </option>
              ))}
            </select>

            <div className="md:col-span-8 flex flex-col min-[380px]:flex-row gap-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask a technical question in বাংলা or English (e.g., What causes surface powdering after sanding?)..."
                className="min-w-0 flex-1 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2 text-xs text-[var(--cc-text)] focus:outline-none focus:border-[var(--cc-cyan)] min-h-[44px] sm:min-h-0"
              />
              <button
                type="submit"
                disabled={asking || !query.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--cc-blue)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 min-h-[44px] sm:min-h-0 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{asking ? 'Diagnosing...' : 'Diagnose'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-medium text-[var(--cc-text-muted)] mr-1">
              Field Presets:
            </span>
            {QUICK_FIELD_QUESTIONS.map((qText) => (
              <button
                key={qText}
                type="button"
                disabled={asking}
                onClick={() => void submitQuestion(qText)}
                className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 sm:py-1 text-xs sm:text-[11px] text-[var(--cc-text-2)] hover:text-[var(--cc-text)] hover:border-[var(--cc-cyan)]/50 text-left transition min-h-[38px] sm:min-h-0"
              >
                {qText}
              </button>
            ))}
          </div>
        </form>

        {error && (
          <div className="rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-2 text-xs text-[var(--cc-danger)]">
            {error}
          </div>
        )}
      </div>

      {/* Diagnostic Responses */}
      {history.length === 0 ? (
        <div className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-6 text-center space-y-2">
          <Sparkles className="w-7 h-7 mx-auto text-[#008FAE] dark:text-[#00CFFF] opacity-75" />
          <div className="text-sm font-bold text-[var(--cc-text)]">
            Ready for Technical Site Diagnostics
          </div>
          <p className="text-xs text-[var(--cc-text-muted)] max-w-xl mx-auto leading-relaxed">
            Every diagnostic answer is synthesized strictly from published guides in the CC BMS PRO Technical Knowledge Library and cites exact document titles and page numbers. If a topic is not covered in the library, the AI Building Doctor explicitly reports insufficient evidence.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {history.map((entry) => {
            const {response} = entry;
            return (
              <div
                key={entry.id}
                className="rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[var(--cc-border)]">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[var(--cc-text-muted)] tabular-nums">
                      Field Question · {entry.askedAt}
                    </div>
                    <div className="text-sm font-bold text-[var(--cc-text)] mt-0.5 break-words">
                      {entry.query}
                    </div>
                  </div>
                  <div className="sm:text-right text-[11px] font-semibold">
                    {response.evidenceSufficient ? (
                      <span className="inline-flex items-center gap-1 text-[#008C72] dark:text-[#27C98A]">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Verified Evidence ({response.citations.length} page citation
                          {response.citations.length === 1 ? '' : 's'})
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#D97706] dark:text-[#FFB547]">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Insufficient Library Evidence</span>
                      </span>
                    )}
                    <div className="text-[10px] font-normal text-[var(--cc-text-muted)] mt-0.5">
                      Mode: {response.generationMode === 'gemini' ? 'Gemini Grounded Synthesis' : 'Grounded Retrieval'}
                    </div>
                  </div>
                </div>

                {/* Grounded Answer Body */}
                <div className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3.5 text-sm text-[var(--cc-text)] whitespace-pre-wrap break-words leading-relaxed font-sans">
                  {response.answer}
                </div>

                {/* Verified Citations */}
                {response.citations.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[var(--cc-text-2)] flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#008C72] dark:text-[#27C98A]" />
                      <span>Verified Source Citations</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {response.citations.map((c, idx) => (
                        <div
                          key={`${c.knowledgeDocId}-${c.pageNumber}-${idx}`}
                          className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] p-3 flex flex-col justify-between gap-2 min-w-0"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="text-xs font-bold text-[var(--cc-text)] break-words">
                              {c.docTitleBn || c.docTitleEn}
                            </div>
                            <div className="text-[11px] font-semibold text-[#008FAE] dark:text-[#00CFFF] tabular-nums break-words">
                              Page {c.pageNumber} of {c.pageCount} · {c.sectionHeading}
                            </div>
                            <p className="text-xs text-[var(--cc-text-2)] leading-relaxed break-words">
                              &ldquo;{c.quote}&rdquo;
                            </p>
                          </div>
                          <div className="pt-1.5 border-t border-[var(--cc-border)]/60 flex justify-end">
                            <button
                              type="button"
                              onClick={() => onOpenKnowledgePage(c.knowledgeDocId, c.pageNumber)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--cc-blue)] hover:underline min-h-[36px] sm:min-h-0"
                            >
                              <span>Inspect Page {c.pageNumber}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="text-[11px] text-[var(--cc-text-muted)]">{response.disclaimer}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

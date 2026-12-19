import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import {api} from '../lib/api';
import type {
  AiDoctorAnswerPayload,
  AiDoctorChatTurn,
  KnowledgeDocumentRecord,
} from '../types';

interface Props {
  initialDocId?: string | null;
  onOpenKnowledgePage: (docId: string, pageNumber: number) => void;
  onOpenLibrary: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  payload?: AiDoctorAnswerPayload;
  error?: boolean;
}

const STORAGE_KEY = 'cc_bms_ai_doctor_thread_v1';

const QUICK_FIELD_QUESTIONS = [
  'হাত লাগালে দেয়াল থেকে পাউডারের মতো গুঁড়ো পড়ছে কেন এবং এর সমাধান কী?',
  'What happens when a wall is burnished or over-polished with a steel trowel?',
  'How do you verify paint adhesion and surface readiness on site?',
  'দেয়াল অতিরিক্ত ঘষামাজা করে ফেললে কী কী মেরামত ও প্রাইমার ব্যবহার করতে হবে?',
  'What safety precautions and PPE should workers use during wall sanding?',
];

function loadSavedThread(): ChatMessage[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-30) : [];
  } catch {
    return [];
  }
}

function formatFallbackReason(reason?: AiDoctorAnswerPayload['fallbackReason']): string {
  switch (reason) {
    case 'gemini_unconfigured':
      return 'Grounded retrieval (model key not configured)';
    case 'gemini_timeout':
      return 'Grounded retrieval (synthesis timed out)';
    case 'gemini_error':
      return 'Grounded retrieval (synthesis unavailable)';
    case 'citation_unverified':
      return 'Grounded retrieval (strict citation verification)';
    default:
      return 'Grounded retrieval';
  }
}

export const AiBuildingDoctorView: React.FC<Props> = ({
  initialDocId,
  onOpenKnowledgePage,
  onOpenLibrary,
}) => {
  const [publishedDocs, setPublishedDocs] = useState<KnowledgeDocumentRecord[]>([]);
  const [docsError, setDocsError] = useState('');
  const [selectedDocId, setSelectedDocId] = useState<string>(initialDocId || 'all');
  const [query, setQuery] = useState('');
  const [asking, setAsking] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadSavedThread());
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (initialDocId) {
      setSelectedDocId(initialDocId);
    }
  }, [initialDocId]);

  useEffect(() => {
    let active = true;
    setDocsError('');
    api
      .listKnowledgeDocuments({status: 'published'})
      .then((res) => {
        if (active) setPublishedDocs(res.documents || []);
      })
      .catch((err) => {
        if (active) {
          setDocsError(
            err instanceof Error ? err.message : 'Unable to load published Knowledge Library guides.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // Ignore storage quota issues
    }
  }, [messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages, asking]);

  function handleNewChat() {
    setMessages([]);
    setQuery('');
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    textareaRef.current?.focus();
  }

  async function submitQuestion(text: string) {
    const q = text.trim();
    if (!q || asking) return;

    const nowLabel = new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
    const historyTurns: AiDoctorChatTurn[] = messages
      .filter((m) => !m.error && m.content.trim())
      .slice(-6)
      .map((m) => ({role: m.role, content: m.content}));

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: q,
      createdAt: nowLabel,
    };

    setMessages((prev) => [...prev, userMsg]);
    setQuery('');
    setAsking(true);

    try {
      const response = await api.askAiDoctor({
        query: q,
        doc_id: selectedDocId !== 'all' ? selectedDocId : undefined,
        history: historyTurns,
      });
      const assistantMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: response.answer,
        createdAt: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
        payload: response,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const errText =
        err instanceof Error ? err.message : 'Unable to reach AI Building Doctor service.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: errText,
          createdAt: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
          error: true,
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitQuestion(query);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitQuestion(query);
    }
  }

  return (
    <div className="flex flex-col h-[calc(100dvh-11rem)] lg:h-[calc(100dvh-7.5rem)] min-h-[480px] rounded-2xl border border-[var(--cc-border)] bg-[var(--cc-surface)] overflow-hidden">
      {/* Top Chat Toolbar */}
      <div className="shrink-0 px-4 py-3 border-b border-[var(--cc-border)] bg-[var(--cc-surface)] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[var(--cc-surface-2)] border border-[var(--cc-border)] flex items-center justify-center shrink-0">
            <Stethoscope className="w-4 h-4 text-[#008FAE] dark:text-[#00CFFF]" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-bold text-[var(--cc-text)] truncate">
              AI Building Doctor
            </h1>
            <p className="text-[11px] text-[var(--cc-text-muted)] truncate">
              Grounded in {publishedDocs.length} published Knowledge Library guide{publishedDocs.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            aria-label="Filter AI Building Doctor scope"
            className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-2.5 py-1.5 text-xs text-[var(--cc-text)] max-w-[200px] min-h-[38px]"
          >
            <option value="all">All Published Guides ({publishedDocs.length})</option>
            {publishedDocs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title_bn || d.title_en} ({d.page_count}p)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-blue)] min-h-[38px] whitespace-nowrap"
          >
            {messages.length > 0 ? <Trash2 className="w-3.5 h-3.5" /> : <MessageSquarePlus className="w-3.5 h-3.5" />}
            <span>New Chat</span>
          </button>

          <button
            type="button"
            onClick={onOpenLibrary}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] hover:border-[var(--cc-emerald)] min-h-[38px] whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#008C72] dark:text-[#27C98A]" />
            <span className="hidden sm:inline">Library</span>
          </button>
        </div>
      </div>

      {docsError && (
        <div className="shrink-0 mx-4 mt-3 rounded-xl border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-3 py-2 text-xs text-[var(--cc-danger)]">
          {docsError}
        </div>
      )}

      {/* Scrollable Conversation Area */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto py-6 sm:py-10 text-center space-y-5">
            <div className="space-y-1.5">
              <div className="font-display text-lg font-bold text-[var(--cc-text)]">
                Ask about any painting, plaster, or waterproofing issue
              </div>
              <p className="text-xs sm:text-sm text-[var(--cc-text-muted)] leading-relaxed">
                Ask follow-up questions in বাংলা or English. Every answer cites verified pages from your published Technical Knowledge Library.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
              {QUICK_FIELD_QUESTIONS.map((qText) => (
                <button
                  key={qText}
                  type="button"
                  disabled={asking}
                  onClick={() => void submitQuestion(qText)}
                  className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/60 hover:bg-[var(--cc-surface-2)] hover:border-[var(--cc-cyan)]/50 px-3.5 py-2.5 text-xs text-[var(--cc-text-2)] hover:text-[var(--cc-text)] transition-colors min-h-[44px]"
                >
                  {qText}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-4">
            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-sm bg-[var(--cc-blue)] text-white px-4 py-2.5 space-y-1">
                      <div className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                        {msg.content}
                      </div>
                      <div className="text-[10px] text-white/75 text-right tabular-nums">
                        {msg.createdAt}
                      </div>
                    </div>
                  </div>
                );
              }

              if (msg.error) {
                return (
                  <div key={msg.id} className="flex justify-start">
                    <div className="max-w-[92%] sm:max-w-[82%] rounded-2xl rounded-bl-sm border border-[var(--cc-danger)]/40 bg-[var(--cc-danger)]/10 px-4 py-3 text-xs text-[var(--cc-danger)] flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-semibold">Unable to complete diagnostic</div>
                        <div className="break-words">{msg.content}</div>
                      </div>
                    </div>
                  </div>
                );
              }

              const res = msg.payload;
              return (
                <div key={msg.id} className="flex justify-start">
                  <div className="w-full max-w-[95%] sm:max-w-[86%] rounded-2xl rounded-bl-sm border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/70 px-4 py-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--cc-text)]">
                        <Stethoscope className="w-3.5 h-3.5 text-[#008FAE] dark:text-[#00CFFF]" />
                        <span>AI Building Doctor</span>
                        <span aria-hidden="true" className="text-[var(--cc-text-muted)]">·</span>
                        <span className="font-normal text-[var(--cc-text-muted)] tabular-nums">
                          {msg.createdAt}
                        </span>
                      </div>
                      {res && (
                        <div className="flex items-center gap-1.5">
                          {res.evidenceSufficient ? (
                            <span className="inline-flex items-center gap-1 font-medium text-[#008C72] dark:text-[#27C98A]">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{res.citations.length} cited</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-[#D97706] dark:text-[#FFB547]">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>Insufficient evidence</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="text-sm text-[var(--cc-text)] whitespace-pre-wrap break-words leading-relaxed">
                      {msg.content}
                    </div>

                    {res && res.citations.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-[var(--cc-border)]/70">
                        <div className="text-[11px] font-semibold text-[var(--cc-text-2)] flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#008C72] dark:text-[#27C98A]" />
                          <span>Verified Source Citations</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {res.citations.map((c, idx) => (
                            <div
                              key={`${c.knowledgeDocId}-${c.pageNumber}-${idx}`}
                              className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] p-2.5 flex flex-col justify-between gap-1.5 min-w-0"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="text-[11px] font-bold text-[var(--cc-text)] truncate">
                                  {c.docTitleBn || c.docTitleEn}
                                </div>
                                <div className="text-[10px] font-semibold text-[#008FAE] dark:text-[#00CFFF] tabular-nums">
                                  Page {c.pageNumber} of {c.pageCount}
                                </div>
                                <p className="text-[11px] text-[var(--cc-text-2)] line-clamp-2 break-words">
                                  &ldquo;{c.quote}&rdquo;
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => onOpenKnowledgePage(c.knowledgeDocId, c.pageNumber)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--cc-blue)] hover:underline self-end"
                              >
                                <span>Inspect Page {c.pageNumber}</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {res && (
                      <div className="text-[10px] text-[var(--cc-text-muted)] flex flex-wrap items-center justify-between gap-2">
                        <span>{res.disclaimer}</span>
                        <span>
                          {res.generationMode === 'gemini'
                            ? 'Gemini Grounded Synthesis'
                            : formatFallbackReason(res.fallbackReason)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {asking && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-sm border border-[var(--cc-border)] bg-[var(--cc-surface-2)]/70 px-4 py-3 text-xs text-[var(--cc-text-2)] inline-flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--cc-blue)]" />
                  <span>Searching Knowledge Library &amp; preparing grounded answer...</span>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Sticky Bottom Composer */}
      <form
        onSubmit={handleFormSubmit}
        className="shrink-0 p-3 sm:px-6 border-t border-[var(--cc-border)] bg-[var(--cc-surface)]"
      >
        <div className="max-w-3xl mx-auto flex items-end gap-2">
          <textarea
            ref={textareaRef}
            rows={1}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a follow-up or new technical question in বাংলা or English... (Enter to send)"
            className="flex-1 min-w-0 max-h-32 resize-none rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface-2)] px-3.5 py-2.5 text-sm text-[var(--cc-text)] placeholder:text-[var(--cc-text-muted)] focus:outline-none focus:border-[var(--cc-blue)] min-h-[44px]"
          />
          <button
            type="submit"
            disabled={asking || !query.trim()}
            aria-label="Send message"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--cc-blue)] px-4 py-2.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 min-h-[44px] min-w-[44px] shrink-0"
          >
            {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      </form>
    </div>
  );
};

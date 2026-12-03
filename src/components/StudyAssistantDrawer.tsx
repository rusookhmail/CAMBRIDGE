import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, BookOpen, Loader2, Send, Trash2, X } from 'lucide-react';
import { AssistantCitation, ChatMessage, Subject } from '../types';
import { apiFetch } from '../utils/api';
import { MarkdownView } from './MarkdownView';

interface StudyAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  activeSubject: Subject | null;
  subjects: Subject[];
  contextLabel: string;
  onOpenDocumentById: (docId: string) => void;
  onNoteSaved?: () => void;
}

export const StudyAssistantDrawer: React.FC<StudyAssistantDrawerProps> = ({
  open,
  onClose,
  activeSubject,
  subjects,
  contextLabel,
  onOpenDocumentById,
  onNoteSaved,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(activeSubject?.id || '');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedSubjectId(activeSubject?.id || '');
  }, [activeSubject?.id]);

  useEffect(() => {
    if (!open) return;
    const qs = selectedSubjectId ? `?subjectId=${encodeURIComponent(selectedSubjectId)}` : '';
    apiFetch<ChatMessage[]>(`/api/assistant/messages${qs}`)
      .then(setMessages)
      .catch(() => {});
  }, [open, selectedSubjectId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  if (!open) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sending) return;
    const q = input.trim();
    setInput('');
    setSending(true);
    setError('');
    try {
      const res = await apiFetch<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>('/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          subjectId: selectedSubjectId || null,
          contextLabel,
        }),
      });
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
    } catch (err) {
      setError((err as Error).message);
      setInput(q);
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    await apiFetch('/api/assistant/messages', { method: 'DELETE' });
    setMessages([]);
  };

  const handleSaveToNotes = async (msg: ChatMessage) => {
    await apiFetch('/api/notes', {
      method: 'POST',
      body: JSON.stringify({
        subject_id: selectedSubjectId || null,
        topic: contextLabel || 'AI Study Assistant',
        category: 'AI Summary',
        title: `Study Assistant Insight — ${new Date().toLocaleDateString('en-GB')}`,
        content: msg.content,
        source_ref: msg.citations?.map((c) => `${c.documentTitle} (p.${c.pageNumber})`).join(', ') || null,
      }),
    });
    setSavedNotice('Saved to Stored AI Notes');
    setTimeout(() => setSavedNotice(''), 2500);
    onNoteSaved?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-xs">
      <div className="w-full max-w-xl bg-[#F9FBFD] dark:bg-[#131B24] border-l border-slate-200/80 dark:border-slate-800 h-full flex flex-col shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-100">
              AI Study Assistant
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Prioritises your uploaded textbooks, syllabus, past papers, and notes
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <button
                onClick={handleClear}
                title="Clear conversation"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Close AI Study Assistant"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 py-2.5 bg-slate-100/75 dark:bg-slate-900/50 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <select
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-100"
          >
            <option value="">All Uploaded Resources</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
            Context: {contextLabel}
          </span>
        </div>

        {savedNotice && (
          <div className="px-5 py-2 bg-teal-50 dark:bg-teal-950/40 border-b border-teal-200 dark:border-teal-800 text-xs text-teal-800 dark:text-teal-300">
            {savedNotice}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 ? (
            <div className="py-10 space-y-4">
              <div className="text-center space-y-2">
                <BookOpen className="w-8 h-8 mx-auto text-slate-400" />
                <h3 className="text-base font-medium text-slate-800 dark:text-slate-100">
                  Ask about your Cambridge AS Level study materials
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                  I search across your uploaded textbooks, official syllabi, past papers, mark schemes, examiner reports, and personal notes first, citing page numbers whenever available.
                </p>
              </div>
              <div className="grid gap-2 pt-2">
                {[
                  'Summarise what my uploaded mark schemes look for in high-level evaluation.',
                  'Which topics in my uploaded syllabus carry the highest analytical demand?',
                  'Explain price elasticity of demand vs income elasticity for AS Economics 9708.',
                ].map((promptText) => (
                  <button
                    key={promptText}
                    onClick={() => setInput(promptText)}
                    className="text-left px-3.5 py-2.5 text-xs rounded-lg border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/75 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded-xl px-4 py-3 ${
                    msg.role === 'user'
                      ? 'bg-teal-700 text-white hover:bg-teal-600 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 text-sm'
                      : 'bg-slate-100/75 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 w-full'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  ) : (
                    <div className="space-y-3">
                      <MarkdownView content={msg.content} />
                      {msg.citations && msg.citations.length > 0 && (
                        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Referenced Uploaded Sources
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.citations.slice(0, 5).map((cit: AssistantCitation, idx: number) => (
                              <button
                                key={idx}
                                onClick={() => cit.documentId && onOpenDocumentById(cit.documentId)}
                                className="text-left text-xs text-teal-700 dark:text-teal-400 hover:underline font-medium"
                              >
                                {cit.documentTitle}
                                {cit.pageNumber ? ` (p. ${cit.pageNumber})` : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="pt-1 flex justify-end">
                        <button
                          onClick={() => handleSaveToNotes(msg)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 transition-colors"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          Save to Notes
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching uploaded documents & generating response…
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && (
          <div className="px-5 py-2 bg-red-50 dark:bg-red-950/30 border-t border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSend} className="p-4 border-t border-slate-200/80 dark:border-slate-800 flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend(e);
              }
            }}
            rows={2}
            placeholder="Ask a question about your uploaded materials or syllabus…"
            className="flex-1 px-3.5 py-2.5 text-sm rounded-lg bg-slate-100/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-teal-600/30"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-4 py-2.5 rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 text-sm font-medium shrink-0"
          >
            <Send className="w-4 h-4" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
};

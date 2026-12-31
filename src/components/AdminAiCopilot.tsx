import { useEffect, useRef, useState } from 'react';
import { Bot, Check, CheckCircle2, Copy, Maximize2, Minimize2, Send, ShieldCheck, Sparkles, Trash2, Wrench, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AiMarkdown } from './AiMarkdown';

interface ActionChange {
  label: string;
  before: string;
  after: string;
}

interface PendingAction {
  type: string;
  summary: string;
  changes: ActionChange[];
  payload: { type: string; params: Record<string, unknown> };
}

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
  pendingAction?: PendingAction | null;
  actionState?: 'pending' | 'applying' | 'applied' | 'cancelled' | 'error';
  actionNote?: string;
}

const STARTER_PROMPTS = [
  'Live rates, commission & writer quota dikhao',
  'Delivery fee ₹15 aur advance 30% set karo',
  'Sab students ke naam, email, wallet & orders dikhao',
  'Aaj ka revenue, orders & pending support tickets batao',
];

export function AdminAiCopilot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('echo_ai_copilot_expanded') === '1';
    } catch {
      return false;
    }
  });
  const endRef = useRef<HTMLDivElement>(null);

  const toggleExpanded = () => {
    setExpanded(prev => {
      const next = !prev;
      try {
        window.localStorage.setItem('echo_ai_copilot_expanded', next ? '1' : '0');
      } catch {
        // Storage unavailable
      }
      return next;
    });
  };

  const copyMessage = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      window.setTimeout(() => setCopiedIdx(cur => (cur === idx ? null : cur)), 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  useEffect(() => {
    if (!open) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open, busy]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const ask = async (rawText: string) => {
    const question = rawText.trim();
    if (!question || !supabase || busy) return;
    setError('');
    setInput('');
    const nextHistory = [...messages, { role: 'user' as const, content: question }];
    setMessages(nextHistory);
    setBusy(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('admin-ai-assistant', {
        body: {
          question,
          history: messages.slice(-6).map(m => ({ role: m.role, content: m.content })),
        },
      });
      if (fnErr) {
        const msg =
          typeof data?.error === 'string' && data.error
            ? data.error
            : fnErr.message || 'Could not reach ECHO AI Copilot.';
        setError(msg);
        return;
      }
      if (data?.error) {
        setError(String(data.error));
        return;
      }
      const reply = String(data?.reply || 'No response received.');
      const meta = [data?.provider, data?.model].filter(Boolean).join(' · ');
      const pendingAction = data?.pending_action && typeof data.pending_action === 'object'
        ? (data.pending_action as PendingAction)
        : null;
      const actionNote = typeof data?.action_error === 'string' && data.action_error ? data.action_error : undefined;
      setMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: reply,
          meta,
          pendingAction,
          actionState: pendingAction ? 'pending' : actionNote ? 'error' : undefined,
          actionNote,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setBusy(false);
    }
  };

  const applyAction = async (msgIdx: number) => {
    const target = messages[msgIdx];
    if (!supabase || !target?.pendingAction || target.actionState === 'applying' || target.actionState === 'applied') return;
    setMessages(prev => prev.map((m, i) => (i === msgIdx ? { ...m, actionState: 'applying', actionNote: undefined } : m)));
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('admin-ai-assistant', {
        body: {
          mode: 'execute_action',
          action: target.pendingAction.payload,
        },
      });
      if (fnErr || data?.error) {
        const msg = typeof data?.error === 'string' && data.error ? data.error : fnErr?.message || 'Action failed.';
        setMessages(prev => prev.map((m, i) => (i === msgIdx ? { ...m, actionState: 'error', actionNote: msg } : m)));
        return;
      }
      setMessages(prev =>
        prev.map((m, i) =>
          i === msgIdx
            ? { ...m, actionState: 'applied', actionNote: String(data?.message || 'Applied live!') }
            : m,
        ),
      );
    } catch (err) {
      setMessages(prev =>
        prev.map((m, i) =>
          i === msgIdx ? { ...m, actionState: 'error', actionNote: err instanceof Error ? err.message : 'Network error.' } : m,
        ),
      );
    }
  };

  const cancelAction = (msgIdx: number) => {
    setMessages(prev => prev.map((m, i) => (i === msgIdx ? { ...m, actionState: 'cancelled', actionNote: 'Cancelled — no changes made.' } : m)));
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open ECHO AI Copilot"
        className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-full bg-[#263500] border border-[#B6F20D]/50 text-[#D7FF81] hover:bg-[#B6F20D] hover:text-[#141F00] text-[12px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
      >
        <Sparkles size={14} aria-hidden="true" />
        <span>Ask AI</span>
      </button>

      {open && (
        <div
          className={
            expanded
              ? 'fixed inset-0 z-[95] bg-black/75 flex items-center justify-center sm:p-4'
              : 'fixed inset-0 z-[95] bg-black/60 flex justify-end'
          }
          role="dialog"
          aria-modal="true"
          aria-label="ECHO AI Copilot"
          onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}
        >
          <aside
            className={
              expanded
                ? 'w-full max-w-[1140px] h-full sm:h-[92vh] bg-[#0F110F] sm:rounded-[20px] sm:border border-[#343834] flex flex-col shadow-2xl overflow-hidden transition-all duration-200'
                : 'w-full max-w-[500px] h-full bg-[#0F110F] border-l border-[#343834] flex flex-col shadow-2xl transition-all duration-200'
            }
          >
            <div className="px-5 py-4 border-b border-[#262A26] flex items-center justify-between gap-3 bg-[#151715]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-[11px] bg-[#263500] border border-[#B6F20D]/40 text-[#B6F20D] flex items-center justify-center shrink-0">
                  <Bot size={18} />
                </span>
                <div className="min-w-0">
                  <h3 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0 leading-tight">ECHO AI Copilot</h3>
                  <p className="text-[11px] text-[#92978F] m-0 truncate">Student 360 · Rate Actions · Admin only</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => { setMessages([]); setError(''); }}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="w-8 h-8 !min-h-[32px] !p-0 rounded-[9px] bg-[#222522] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleExpanded}
                  title={expanded ? 'Collapse to side panel' : 'Expand chat'}
                  aria-label={expanded ? 'Collapse chat' : 'Expand chat'}
                  className="hidden sm:flex w-8 h-8 !min-h-[32px] !p-0 rounded-[9px] bg-[#222522] border border-[#343834] text-[#92978F] hover:text-[#B6F20D] hover:border-[#B6F20D]/50 items-center justify-center cursor-pointer transition-colors"
                >
                  {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close ECHO AI Copilot"
                  className="w-8 h-8 !min-h-[32px] !p-0 rounded-[9px] bg-[#222522] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="px-4 py-2 bg-[#0D1A12] border-b border-[#225435]/40 flex items-center gap-2 text-[11px] text-[#86EFAC]">
              <ShieldCheck size={13} className="shrink-0" />
              <span>Admin-only AI · Student 360 lookup &amp; 1-click confirmed updates (no passwords, tokens, CVV, or bank numbers).</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              <div className={expanded ? 'max-w-[960px] mx-auto w-full flex flex-col gap-3.5' : 'flex flex-col gap-3'}>
              {messages.length === 0 ? (
                <div className="flex flex-col gap-3">
                  <p className="text-[13px] text-[#B8BEB4] m-0 leading-relaxed">
                    Hinglish ya English me kuch bhi poochho — main aapke live orders, revenue, refunds, Echo Wallet, mentorship &amp; pending queues dekh kar answer dunga!
                  </p>
                  <div className="flex flex-col gap-2">
                    {STARTER_PROMPTS.map(prompt => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void ask(prompt)}
                        className="text-left px-3.5 py-2.5 rounded-[12px] bg-[#171817] border border-[#343834] hover:border-[#B6F20D]/60 text-[12.5px] text-[#F5F5F0] cursor-pointer transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m, idx) =>
                  m.role === 'user' ? (
                    <div
                      key={idx}
                      className="self-end max-w-[85%] px-4 py-2.5 rounded-[18px] rounded-br-[6px] bg-[#263500] border border-[#B6F20D]/30 text-[13.5px] leading-[1.5] text-[#F5F5F0] whitespace-pre-wrap break-words"
                    >
                      {m.content}
                    </div>
                  ) : (
                    <div key={idx} className="self-stretch flex items-start gap-2.5 min-w-0">
                      <span className="mt-0.5 w-7 h-7 rounded-full bg-[#263500] border border-[#B6F20D]/40 text-[#B6F20D] flex items-center justify-center shrink-0">
                        <Bot size={14} />
                      </span>
                      <div className="flex-1 min-w-0 rounded-[16px] rounded-tl-[6px] bg-[#161816] border border-[#2C302C] px-4 py-3">
                        <AiMarkdown content={m.content} />
                        {m.pendingAction && (
                          <div className="mt-3 rounded-[12px] bg-[#111311] border border-[#B6F20D]/40 p-3 space-y-2.5">
                            <div className="flex items-center gap-2 text-[12px] font-semibold text-[#D7FF81]">
                              <Wrench size={14} className="text-[#B6F20D] shrink-0" />
                              <span className="truncate">{m.pendingAction.summary}</span>
                            </div>
                            <div className="space-y-1">
                              {m.pendingAction.changes.map((c, ci) => (
                                <div key={ci} className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] bg-[#171A17] px-2.5 py-1.5 rounded-[8px]">
                                  <span className="text-[#B8BEB4]">{c.label}</span>
                                  <span className="font-mono-code text-[#F5F5F0]">
                                    <span className="text-[#92978F] line-through mr-1.5">{c.before}</span>
                                    <span className="text-[#B6F20D] font-semibold">→ {c.after}</span>
                                  </span>
                                </div>
                              ))}
                            </div>
                            {m.actionState === 'applied' ? (
                              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#86EFAC]">
                                <CheckCircle2 size={14} />
                                <span>{m.actionNote || 'Applied live!'}</span>
                              </div>
                            ) : m.actionState === 'cancelled' ? (
                              <p className="text-[11.5px] text-[#92978F] m-0">{m.actionNote || 'Cancelled.'}</p>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={m.actionState === 'applying'}
                                  onClick={() => void applyAction(idx)}
                                  className="px-3.5 !min-h-[34px] rounded-[9px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] text-[12px] font-bold cursor-pointer disabled:opacity-60 border-0"
                                >
                                  {m.actionState === 'applying' ? 'Applying…' : 'Confirm & Apply'}
                                </button>
                                <button
                                  type="button"
                                  disabled={m.actionState === 'applying'}
                                  onClick={() => cancelAction(idx)}
                                  className="px-3 !min-h-[34px] rounded-[9px] bg-[#222522] border border-[#343834] text-[#C8CDC4] hover:text-[#F5F5F0] text-[12px] font-medium cursor-pointer disabled:opacity-60"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                            {m.actionState === 'error' && m.actionNote && (
                              <p className="text-[11.5px] text-[#FCA5A5] m-0">{m.actionNote}</p>
                            )}
                          </div>
                        )}
                        {!m.pendingAction && m.actionState === 'error' && m.actionNote && (
                          <div className="mt-2.5 p-2.5 rounded-[10px] bg-[#3B1214] border border-[#DC2626]/40 text-[11.5px] text-[#FCA5A5]">
                            Action blocked for safety: {m.actionNote}
                          </div>
                        )}
                        <div className="mt-2.5 pt-2 border-t border-[#252925] flex items-center justify-between gap-2 flex-wrap">
                          {m.meta ? (
                            <span className="px-2 py-0.5 rounded-full bg-[#202320] border border-[#2F332F] text-[10px] font-mono-code text-[#9BA197]">
                              {m.meta}
                            </span>
                          ) : (
                            <span />
                          )}
                          <button
                            type="button"
                            onClick={() => void copyMessage(m.content, idx)}
                            aria-label="Copy response"
                            className="inline-flex items-center gap-1 !min-h-[26px] !px-2.5 !py-0.5 rounded-full bg-[#202320] border border-[#343834] hover:border-[#B6F20D]/55 text-[11px] font-medium text-[#C8CDC4] hover:text-[#F5F5F0] cursor-pointer"
                          >
                            {copiedIdx === idx ? (
                              <Check size={12} className="text-[#B6F20D]" />
                            ) : (
                              <Copy size={12} />
                            )}
                            <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ),
                )
              )}

              {busy && (
                <div className="self-stretch flex items-start gap-2.5">
                  <span className="mt-0.5 w-7 h-7 rounded-full bg-[#263500] border border-[#B6F20D]/40 text-[#B6F20D] flex items-center justify-center shrink-0">
                    <Bot size={14} />
                  </span>
                  <div className="px-4 py-3 rounded-[16px] rounded-tl-[6px] bg-[#161816] border border-[#2C302C] flex items-center gap-2.5 text-[12.5px] text-[#C8CDC4]">
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#B6F20D] animate-bounce [animation-delay:0ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#B6F20D] animate-bounce [animation-delay:120ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#B6F20D] animate-bounce [animation-delay:240ms]" />
                    </span>
                    <span>Analyzing live ECHO stats…</span>
                  </div>
                </div>
              )}
              {error && (
                <div className="p-3 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[12px] leading-relaxed">
                  {error}
                </div>
              )}
              <div ref={endRef} />
              </div>
            </div>

            <form
              onSubmit={e => { e.preventDefault(); void ask(input); }}
              className="p-3.5 border-t border-[#262A26] bg-[#151715]"
            >
              <div className={expanded ? 'max-w-[960px] mx-auto w-full flex items-end gap-2' : 'flex items-end gap-2'}>
                <textarea
                  rows={1}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void ask(input);
                    }
                  }}
                  placeholder="Ask about any student, order, or say 'delivery fee ₹15 kar do'…"
                  className="flex-1 resize-none rounded-[12px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13px] text-[#F5F5F0] focus:border-[#B6F20D] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !input.trim()}
                  aria-label="Send message"
                  className="w-10 h-10 !min-h-[40px] !p-0 rounded-[12px] bg-[#B6F20D] text-[#141F00] disabled:opacity-40 flex items-center justify-center border-0 cursor-pointer shrink-0"
                >
                  <Send size={16} />
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}

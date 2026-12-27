import { useEffect, useRef, useState } from 'react';
import { Bot, Send, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
}

const STARTER_PROMPTS = [
  'Aaj ka revenue aur orders status batao',
  'Pending queues (quotes, mini-services, ambassadors, notes) summary do',
  'Kis mentorship session me kitni seats book hui hain?',
  'Order quote reminder ka polite WhatsApp/email draft karo',
];

export function AdminAiCopilot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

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
      setMessages(prev => [...prev, { role: 'assistant', content: reply, meta }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setBusy(false);
    }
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
          className="fixed inset-0 z-[95] bg-black/60 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="ECHO AI Copilot"
          onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}
        >
          <aside className="w-full max-w-[440px] h-full bg-[#111311] border-l border-[#343834] flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-[#262A26] flex items-center justify-between gap-3 bg-[#151715]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-[11px] bg-[#263500] border border-[#B6F20D]/40 text-[#B6F20D] flex items-center justify-center shrink-0">
                  <Bot size={18} />
                </span>
                <div className="min-w-0">
                  <h3 className="font-headline text-[17px] font-bold text-[#F5F5F0] m-0 leading-tight">ECHO AI Copilot</h3>
                  <p className="text-[11px] text-[#92978F] m-0 truncate">Live anonymized stats · Admin only</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => { setMessages([]); setError(''); }}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="w-8 h-8 rounded-[9px] bg-[#222522] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close ECHO AI Copilot"
                  className="w-8 h-8 rounded-[9px] bg-[#222522] border border-[#343834] text-[#92978F] hover:text-[#F5F5F0] flex items-center justify-center cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="px-4 py-2 bg-[#0D1A12] border-b border-[#225435]/40 flex items-center gap-2 text-[11px] text-[#86EFAC]">
              <ShieldCheck size={13} className="shrink-0" />
              <span>Privacy safe: no emails, phones, PAN, Aadhaar, or passwords are sent to AI.</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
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
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={
                      m.role === 'user'
                        ? 'self-end max-w-[88%] px-3.5 py-2.5 rounded-[14px] rounded-br-[4px] bg-[#263500] border border-[#B6F20D]/30 text-[13px] text-[#F5F5F0] whitespace-pre-wrap'
                        : 'self-start max-w-[94%] px-3.5 py-2.5 rounded-[14px] rounded-bl-[4px] bg-[#171817] border border-[#343834] text-[13px] text-[#E6E9E1] leading-relaxed whitespace-pre-wrap'
                    }
                  >
                    <div>{m.content}</div>
                    {m.meta && (
                      <div className="mt-1.5 text-[10px] font-mono-code text-[#8A9087]">{m.meta}</div>
                    )}
                  </div>
                ))
              )}

              {busy && (
                <div className="self-start px-3.5 py-2.5 rounded-[14px] bg-[#171817] border border-[#343834] text-[12.5px] text-[#B6F20D]">
                  Analyzing live ECHO stats… (private Modal GPU may take ~25s to wake from idle)
                </div>
              )}
              {error && (
                <div className="p-3 rounded-[12px] bg-[#3B1214] border border-[#DC2626]/50 text-[#FCA5A5] text-[12px] leading-relaxed">
                  {error}
                </div>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={e => { e.preventDefault(); void ask(input); }}
              className="p-3.5 border-t border-[#262A26] bg-[#151715] flex items-end gap-2"
            >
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
                placeholder="Ask about orders, revenue, refunds…"
                className="flex-1 resize-none rounded-[12px] bg-[#0A0A0A] border border-[#343834] px-3.5 py-2.5 text-[13px] text-[#F5F5F0] focus:border-[#B6F20D] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label="Send message"
                className="w-10 h-10 rounded-[12px] bg-[#B6F20D] text-[#141F00] disabled:opacity-40 flex items-center justify-center border-0 cursor-pointer shrink-0"
              >
                <Send size={16} />
              </button>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}

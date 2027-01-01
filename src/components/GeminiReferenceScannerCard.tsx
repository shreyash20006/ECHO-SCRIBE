import { useState } from 'react';
import { CheckCircle2, FileSearch, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface ReferenceFileLite {
  path: string;
  name: string;
  mime: string;
  bytes: number;
}

interface ScanResult {
  model: string;
  scanned_files: number;
  text_pages: number;
  diagram_pages: number;
  estimated_handwritten_pages: number;
  detected_subject: string;
  complexity: 'Easy' | 'Standard' | 'Heavy Diagrams' | string;
  summary: string;
  writing_tip: string;
  pricing: {
    text_rate_rupees: number;
    diagram_rate_rupees: number;
    delivery_fee_rupees: number;
    advance_percent: number;
    writing_subtotal_rupees: number;
    estimated_total_rupees: number;
    estimated_advance_rupees: number;
  };
}

export function GeminiReferenceScannerCard({
  files,
  onApply,
}: {
  files: ReferenceFileLite[];
  onApply: (payload: { pages: number; subjectHint?: string; tip?: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [applied, setApplied] = useState(false);

  const scannable = files.filter(f =>
    /^(application\/pdf|image\/(jpeg|jpg|png|webp))$/i.test(f.mime) ||
    /\.(pdf|jpe?g|png|webp)$/i.test(f.name),
  );

  if (scannable.length === 0) return null;

  const runScan = async () => {
    if (!supabase || busy) return;
    setBusy(true);
    setError('');
    setApplied(false);
    try {
      const selected = scannable.slice(0, 3).map(f => ({
        path: f.path,
        name: f.name,
        mime: f.mime,
      }));
      const { data, error: fnErr } = await supabase.functions.invoke('gemini-scan-reference', {
        body: { files: selected },
      });
      if (fnErr || data?.error) {
        const msg = typeof data?.error === 'string' && data.error
          ? data.error
          : fnErr?.message || 'Could not scan reference files right now.';
        setError(msg);
        return;
      }
      setResult(data as ScanResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Gemini scanner.');
    } finally {
      setBusy(false);
    }
  };

  const handleApply = () => {
    if (!result) return;
    onApply({
      pages: result.estimated_handwritten_pages,
      subjectHint: result.detected_subject,
      tip: result.writing_tip,
    });
    setApplied(true);
  };

  return (
    <div className="mt-3 rounded-[14px] bg-[#141714] border border-[#B6F20D]/40 p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-[10px] bg-[#263500] border border-[#B6F20D]/40 text-[#B6F20D] flex items-center justify-center shrink-0">
            <FileSearch size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-[#F5F5F0] m-0 flex items-center gap-1.5">
              <span>Gemini AI Page &amp; Diagram Scanner</span>
            </p>
            <p className="text-[11.5px] text-[#92978F] m-0">
              Auto-counts text vs diagram pages &amp; gives an accurate estimate ({Math.min(scannable.length, 3)} file{scannable.length > 1 ? 's' : ''} ready).
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runScan()}
          className="inline-flex items-center gap-1.5 px-3.5 !min-h-[38px] rounded-[10px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] text-[12px] font-bold cursor-pointer disabled:opacity-60 border-0 shrink-0"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          <span>{busy ? 'Scanning…' : result ? 'Re-scan' : 'Auto-Scan with Gemini'}</span>
        </button>
      </div>

      {error && (
        <div className="p-2.5 rounded-[10px] bg-[#3B1214] border border-[#DC2626]/40 text-[12px] text-[#FCA5A5]">
          {error}
        </div>
      )}

      {result && (
        <div className="rounded-[12px] bg-[#1C201C] border border-[#343834] p-3.5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-[#F5F5F0] truncate">
              {result.detected_subject}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#263500] border border-[#B6F20D]/40 text-[#D7FF81] text-[10.5px] font-semibold shrink-0">
              {result.complexity}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-[10px] bg-[#111311] border border-[#2C302C] py-2 px-1">
              <div className="font-mono-code text-[16px] font-bold text-[#F5F5F0]">{result.text_pages}</div>
              <div className="text-[10.5px] text-[#92978F]">Text pages</div>
            </div>
            <div className="rounded-[10px] bg-[#111311] border border-[#2C302C] py-2 px-1">
              <div className="font-mono-code text-[16px] font-bold text-[#B6F20D]">{result.diagram_pages}</div>
              <div className="text-[10.5px] text-[#92978F]">Diagram pages</div>
            </div>
            <div className="rounded-[10px] bg-[#111311] border border-[#2C302C] py-2 px-1">
              <div className="font-mono-code text-[16px] font-bold text-[#86EFAC]">₹{result.pricing.estimated_total_rupees}</div>
              <div className="text-[10.5px] text-[#92978F]">Est. total</div>
            </div>
          </div>

          <p className="text-[12px] text-[#C8CDC4] m-0 leading-relaxed">{result.summary}</p>
          <p className="text-[11px] text-[#92978F] m-0">
            ₹{result.pricing.text_rate_rupees}/text · ₹{result.pricing.diagram_rate_rupees}/diagram + ₹{result.pricing.delivery_fee_rupees} delivery ·{' '}
            {result.pricing.advance_percent}% advance: <b className="text-[#D7FF81]">₹{result.pricing.estimated_advance_rupees}</b>
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {applied ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#86EFAC]">
                <CheckCircle2 size={15} />
                Applied {result.estimated_handwritten_pages} pages to your order!
              </span>
            ) : (
              <button
                type="button"
                onClick={handleApply}
                className="inline-flex items-center gap-1.5 px-3.5 !min-h-[36px] rounded-[9px] bg-[#B6F20D] hover:bg-[#c8fb34] text-[#141F00] text-[12px] font-bold cursor-pointer border-0"
              >
                Apply {result.estimated_handwritten_pages} Pages to Order
              </button>
            )}
            <span className="font-mono-code text-[10px] text-[#92978F]">
              Powered by {result.model} · store=false
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

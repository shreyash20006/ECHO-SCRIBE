import { Loader2 } from 'lucide-react';

interface BrandedSplashScreenProps {
  message?: string;
}

export function BrandedSplashScreen({
  message = 'Checking your campus session…',
}: BrandedSplashScreenProps) {
  return (
    <div
      className="echo-splash-screen min-h-screen w-full bg-[#0A0A0A] text-[#F5F5F0] flex flex-col items-center justify-center px-6 py-12 relative overflow-hidden"
      role="status"
      aria-live="polite"
    >
      <div
        className="w-64 h-64 rounded-full bg-[#B6F20D]/10 blur-3xl absolute pointer-events-none"
        aria-hidden="true"
      />
      <div className="relative z-10 flex flex-col items-center text-center max-w-[320px]">
        <div className="w-24 h-24 rounded-[22px] bg-[#171817] border border-[#343834] p-2.5 shadow-[0_0_40px_rgba(182,242,13,0.16)] mb-5 animate-[pulse_2.2s_ease-in-out_infinite]">
          <img
            src="/brand/echo-scribe-logo.jpeg"
            alt="ECHO SCRIBE"
            className="w-full h-full object-cover rounded-[14px]"
          />
        </div>
        <h1 className="font-display text-[28px] font-bold tracking-tight text-[#F5F5F0] m-0">
          ECHO <span className="text-[#B6F20D]">SCRIBE</span>
        </h1>
        <p className="font-body text-[14px] text-[#92978F] mt-1.5 mb-6">
          Student to student. On campus.
        </p>
        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#171817] border border-[#343834] text-[12px] text-[#C8CDC4]">
          <Loader2 size={14} className="animate-spin text-[#B6F20D]" aria-hidden="true" />
          <span>{message}</span>
        </div>
      </div>
    </div>
  );
}

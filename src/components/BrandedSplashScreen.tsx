interface BrandedSplashScreenProps {
  message?: string;
}

export function BrandedSplashScreen({
  message = 'Checking your campus session…',
}: BrandedSplashScreenProps) {
  return (
    <div
      className="echo-splash-screen min-h-screen w-full bg-[#0A0A0A] text-[#F5F5F0] flex flex-col items-center justify-center px-6 py-12"
      role="status"
      aria-live="polite"
    >
      <div className="relative z-10 flex flex-col items-center text-center max-w-[320px]">
        <div className="echo-splash-mark w-20 h-20 rounded-[18px] bg-[#171817] border border-[#343834] p-2 mb-4">
          <img
            src="/brand/echo-scribe-logo.jpeg"
            alt="ECHO SCRIBE"
            className="w-full h-full object-cover rounded-[14px]"
          />
        </div>
        <h1 className="font-display text-[28px] font-bold tracking-tight text-[#F5F5F0] m-0">
          ECHO <span className="text-[#B6F20D]">SCRIBE</span>
        </h1>
        <p className="font-body text-[14px] text-[#92978F] mt-1.5 mb-5">
          Student to student. On campus.
        </p>
        <p className="echo-splash-message m-0 text-[12px] text-[#C8CDC4]">{message}</p>
        <div className="echo-splash-progress mt-3 w-32 h-[3px] rounded-full bg-[#292D28] overflow-hidden" aria-hidden="true"><span /></div>
      </div>
    </div>
  );
}

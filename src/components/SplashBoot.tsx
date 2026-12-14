import React from 'react';

interface SplashBootProps {
  visible: boolean;
}

export const SplashBoot: React.FC<SplashBootProps> = ({visible}) => {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading CC BMS PRO"
      className="no-print fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#080B14] text-[#F5F7FC] px-6 transition-opacity duration-300"
    >
      {/* Subtle controlled aurora ambient depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-30"
        style={{
          background:
            'radial-gradient(circle at 30% 25%, rgba(22, 119, 255, 0.25), transparent 45%), radial-gradient(circle at 72% 70%, rgba(139, 53, 255, 0.2), transparent 45%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center text-center max-w-sm">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F7FC]">
          CC BMS PRO
        </h1>
        <p className="mt-1.5 text-sm font-medium text-[#B2BED1]">
          One Platform. Complete Business Control.
        </p>

        <div className="mt-6 w-48 h-1 rounded-full bg-[#182338] overflow-hidden">
          <div className="h-full w-2/3 rounded-full cc-grad-aurora animate-pulse" />
        </div>
        <p className="mt-2.5 text-xs text-[#8492A8]">Loading COLOUR CAT workspace…</p>
      </div>
    </div>
  );
};

'use client';

/** Opens the browser's print dialog (print, or save as PDF). */
export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="no-print min-h-[44px] rounded bg-green-700 px-4 font-semibold text-white">
      Print
    </button>
  );
}

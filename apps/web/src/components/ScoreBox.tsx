'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * A hole score you can type (Dave, 2026-12-10: "typed input would be better than the arrows"): tap it, the iPhone number
 * keypad opens, type the score, then Done or tap the next player. It saves when the box is left or Enter is pressed;
 * 1–20, anything else puts the old number back. Empty shows "–".
 */
export default function ScoreBox({ value, onCommit, label, disabled, className = '' }: {
  value: number | null;
  onCommit: (gross: number) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const focused = useRef(false);
  // Follow the saved number (+/−, another phone), but never while typing in it.
  useEffect(() => { if (!focused.current) setText(value == null ? '' : String(value)); }, [value]);
  const commit = () => {
    const n = Number(text);
    if (text !== '' && Number.isInteger(n) && n >= 1 && n <= 20) {
      if (n !== value) onCommit(n);
    } else setText(value == null ? '' : String(value));
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      enterKeyHint="done"
      autoComplete="off"
      maxLength={2}
      aria-label={label}
      disabled={disabled}
      value={text}
      placeholder="–"
      onFocus={(e) => { focused.current = true; e.currentTarget.select(); }}
      onBlur={() => { focused.current = false; commit(); }}
      onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 2))}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className={`display w-[3ch] rounded-lg border-2 border-white/25 bg-navy-950/60 text-center text-5xl tabular-nums text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none disabled:border-transparent disabled:bg-transparent ${className}`}
    />
  );
}

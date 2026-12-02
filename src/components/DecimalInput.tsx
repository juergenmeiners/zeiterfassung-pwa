import { useEffect, useState } from 'react';
import { formatDecimal, parseDecimal } from '../lib/timeCalc';

interface Props {
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  digits?: number;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

const toText = (v: number | null | undefined, digits: number) =>
  v == null || Number.isNaN(v) ? '' : formatDecimal(v, digits).replace(/,?0+$/, '');

/** Zahlenfeld mit Komma-Eingabe; behält beim Tippen den Text, meldet gültige Werte sofort */
const DecimalInput = ({ value, onChange, digits = 2, placeholder, className, ariaLabel }: Props) => {
  const [text, setText] = useState(() => toText(value, digits));

  useEffect(() => {
    const parsed = parseDecimal(text);
    const same = (Number.isNaN(parsed) && value == null) || parsed === value;
    if (!same) setText(toText(value, digits));
    // nur auf Änderungen von außen reagieren
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, digits]);

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        const t = e.target.value;
        if (t !== '' && !/^[0-9]*[.,]?[0-9]*$/.test(t)) return;
        setText(t);
        const parsed = parseDecimal(t);
        onChange(Number.isNaN(parsed) ? null : parsed);
      }}
      className={className ?? 'w-24 p-2 border rounded text-right'}
    />
  );
};

export default DecimalInput;

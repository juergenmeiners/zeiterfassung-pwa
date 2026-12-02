import { useEffect, useMemo, useState } from 'react';
import type { Order } from '../types';
import { formatClock, formatDecimal, type CheckoutLine } from '../lib/timeCalc';
import DecimalInput from './DecimalInput';

interface Props {
  orders: Order[];
  /** Vorschlag für die Abmeldung zum Zeitpunkt `at` */
  suggest: (at: Date) => CheckoutLine[];
  onConfirm: (lines: CheckoutLine[]) => void;
  onCancel: () => void;
  label: (o: Order) => string;
}

const toTimeInput = (d: Date) => formatClock(new Date(Math.floor(d.getTime() / 60000) * 60000));

/** Abmelden: abzumeldende Stück/Std. je Vorgang, vorgeschlagen und korrigierbar */
const CheckoutDialog = ({ orders, suggest, onConfirm, onCancel, label }: Props) => {
  const [time, setTime] = useState(() => toTimeInput(new Date()));
  const at = useMemo(() => {
    const [h, m] = time.split(':').map(Number);
    const d = new Date();
    d.setHours(h || 0, m || 0, 0, 0);
    return d;
  }, [time]);

  const suggestion = useMemo(() => suggest(at), [suggest, at]);
  const [values, setValues] = useState<Record<number, number | null>>({});

  useEffect(() => {
    setValues(Object.fromEntries(suggestion.map((l) => [l.id, l.pieces ?? l.hours ?? 0])));
  }, [suggestion]);

  const byId = new Map(orders.map((o) => [o.id, o]));

  const confirm = () => {
    onConfirm(
      suggestion.map((l) => {
        const v = values[l.id] ?? 0;
        return l.pieces !== null ? { ...l, pieces: v } : { ...l, hours: v };
      }),
    );
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-2">
      <div className="bg-white rounded-2xl w-full max-w-lg p-4 max-h-[90vh] overflow-y-auto">
        <h2 className="text-xl font-semibold mb-1">Abmelden</h2>
        <p className="text-sm text-gray-600 mb-3">
          Vorschlag nach Vorgabezeit und Leistungsgrad, auf 2 Nachkommastellen abgerundet. Trag ein,
          was du tatsächlich abmeldest.
        </p>
        <label className="flex items-center gap-2 mb-4">
          <span className="text-sm">Abmeldezeit</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="p-2 border rounded" />
        </label>

        {suggestion.length === 0 && <p className="text-gray-500">Keine offenen Vorgänge.</p>}

        <div className="divide-y">
          {suggestion.map((l) => {
            const o = byId.get(l.id);
            if (!o) return null;
            const isPieces = l.pieces !== null;
            const rest = isPieces ? (o.qty ?? 0) - (o.doneQty ?? 0) : (o.hours || 0) - (o.doneHours ?? 0);
            return (
              <div key={l.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium truncate">{label(o)}</div>
                  <div className="text-xs text-gray-500">
                    offen: {formatDecimal(rest)} {isPieces ? 'St.' : 'Std.'}
                    {l.complete && ' · fertig'}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <DecimalInput
                    value={values[l.id] ?? 0}
                    onChange={(v) => setValues((prev) => ({ ...prev, [l.id]: v == null ? 0 : Math.min(v, rest) }))}
                    ariaLabel={`Abmelden ${label(o)}`}
                  />
                  <span className="text-sm w-8">{isPieces ? 'St.' : 'Std.'}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex gap-2 mt-4">
          <button onClick={onCancel} className="flex-1 py-3 rounded-lg bg-gray-100">
            Abbrechen
          </button>
          <button onClick={confirm} className="flex-1 py-3 rounded-lg bg-blue-600 text-white font-medium">
            Abmelden
          </button>
        </div>
      </div>
    </div>
  );
};

export default CheckoutDialog;

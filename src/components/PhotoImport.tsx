import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, Loader2, X } from 'lucide-react';
import type { Order, RecognizedOperation, Settings } from '../types';
import { recognizeOrder } from '../lib/recognize';
import { isPlausible } from '../lib/parseOrder';
import {
  collectiveProposal,
  formatClock,
  formatDecimal,
  shiftEndOfDay,
  type WorkCalendar,
} from '../lib/timeCalc';
import DecimalInput from './DecimalInput';

interface Row extends RecognizedOperation {
  key: string;
  duplicate: boolean;
}

interface Props {
  settings: Settings;
  calendar: WorkCalendar;
  /** Ab wann gerechnet wird (Anmeldung bzw. jetzt) */
  from: Date;
  /** Offene Vorgabezeit, die vor den neuen Vorgängen noch erledigt werden muss (Std.) */
  busyHours: number;
  existing: Order[];
  onImport: (orders: Order[]) => void;
  onClose: () => void;
}

const opKey = (orderNo: string, operationNo: string) => `${orderNo.trim()}/${operationNo.trim()}`;

const stdHours = (r: RecognizedOperation): number =>
  r.qty != null && r.te != null && r.qty > 0 && r.te > 0 ? (r.tr ?? 0) + (r.qty * r.te) / 1000 : r.tGes;

const PhotoImport = ({ settings, calendar, from, busyHours, existing, onImport, onClose }: Props) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [collective, setCollective] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const existingKeys = useMemo(
    () => new Set(existing.filter((o) => o.orderNo && o.operationNo).map((o) => opKey(o.orderNo!, o.operationNo!))),
    [existing],
  );

  const markDuplicates = (list: Row[]): Row[] => {
    const seen = new Set<string>();
    return list.map((r) => {
      const k = opKey(r.orderNo, r.operationNo);
      const duplicate = !!r.orderNo && (existingKeys.has(k) || seen.has(k));
      seen.add(k);
      return { ...r, duplicate, selected: duplicate ? false : r.selected };
    });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (settings.recognitionMode === 'ai' && !settings.accessCode) {
      setError('Für die KI-Erkennung fehlt der Zugangscode (Einstellungen).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await recognizeOrder(file, settings.recognitionMode, settings.accessCode, settings.workplaces);
      if (result.operations.length === 0) {
        setError('Keine Vorgänge erkannt. Foto gerade und scharf aufnehmen, Arbeitsplan ganz im Bild.');
      }
      const stamp = Date.now();
      setRows((prev) =>
        markDuplicates([...prev, ...result.operations.map((op, i) => ({ ...op, key: `${stamp}-${i}`, duplicate: false }))]),
      );
    } catch (e) {
      setError(`Erkennung fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const update = (key: string, patch: Partial<Row>) =>
    setRows((prev) =>
      markDuplicates(
        prev.map((r) => {
          if (r.key !== key) return r;
          const next = { ...r, ...patch };
          return { ...next, plausible: isPlausible(next) };
        }),
      ),
    );

  /** Auftragsnummer für alle Zeilen eines Fotos setzen (z. B. wenn sie abgeschnitten war) */
  const setOrderNo = (oldNo: string, newNo: string) =>
    setRows((prev) => markDuplicates(prev.map((r) => (r.orderNo === oldNo ? { ...r, orderNo: newNo } : r))));

  const selected = rows.filter((r) => r.selected);
  const selectedHours = selected.reduce((s, r) => s + stdHours(r), 0);

  // Sammelauftrag: was passt bis Dienstschluss komplett?
  const deadline = shiftEndOfDay(from, calendar);
  const proposal = useMemo(() => {
    if (!collective || !deadline || selected.length === 0) return null;
    // Erst die schon offenen Vorgänge, dann die neuen in Scan-Reihenfolge
    const grade = settings.timeGrade || 1;
    const offset = collectiveProposal([busyHours], from, deadline, grade, calendar);
    if (!offset.selected[0]) return { fits: new Set<string>(), end: offset.end, minutesLeft: 0, busyTooLong: true };
    const r = collectiveProposal(selected.map(stdHours), offset.end, deadline, grade, calendar);
    return {
      fits: new Set(selected.filter((_, i) => r.selected[i]).map((x) => x.key)),
      end: r.end,
      minutesLeft: r.minutesLeft,
      busyTooLong: false,
    };
  }, [collective, deadline, selected, busyHours, from, calendar, settings.timeGrade]);

  const doImport = () => {
    const list = proposal
      ? [...selected.filter((r) => proposal.fits.has(r.key)), ...selected.filter((r) => !proposal.fits.has(r.key))]
      : selected;
    const base = Date.now();
    onImport(
      list.map((r, i) => ({
        id: base + i,
        name: '',
        hours: r.tGes,
        orderNo: r.orderNo || undefined,
        operationNo: r.operationNo,
        workplace: r.workplace,
        description: r.description,
        qty: r.qty ?? undefined,
        te: r.te ?? undefined,
        tr: r.tr ?? undefined,
        source: 'photo',
      })),
    );
  };

  const orderNos = [...new Set(rows.map((r) => r.orderNo))];
  const small = 'w-full p-1 border rounded text-right';

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-2">
      <div className="bg-white rounded-2xl w-full max-w-2xl p-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xl font-semibold">Auftrag fotografieren</h2>
          <button onClick={onClose} className="p-2" aria-label="Schließen">
            <X size={20} />
          </button>
        </div>

        <div className="flex gap-2 mb-3 text-sm">
          <button
            onClick={() => setCollective(false)}
            className={`px-3 py-1 rounded-full ${!collective ? 'bg-indigo-600 text-white' : 'bg-gray-100'}`}
          >
            Einzelauftrag
          </button>
          <button
            onClick={() => setCollective(true)}
            className={`px-3 py-1 rounded-full ${collective ? 'bg-indigo-600 text-white' : 'bg-gray-100'}`}
          >
            Sammelauftrag
          </button>
        </div>
        <p className="text-xs text-gray-600 mb-3">
          {collective
            ? 'Alle kleinen Aufträge nacheinander fotografieren. Die App schlägt vor, welche bis Dienstschluss komplett fertig werden.'
            : 'Mehrseitige Aufträge: einfach jede Seite nacheinander fotografieren.'}{' '}
          Erkennung: {settings.recognitionMode === 'ai' ? 'KI (Foto geht an den Server)' : 'offline auf dem Handy'}.
        </p>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-lg bg-indigo-600 text-white font-medium disabled:opacity-60 mb-3"
        >
          {busy ? <Loader2 className="animate-spin" size={20} /> : <Camera size={20} />}
          {busy ? 'Wird gelesen …' : rows.length ? 'Weiteres Foto' : 'Foto aufnehmen'}
        </button>

        {error && <div className="text-sm text-red-700 bg-red-50 rounded p-2 mb-3">{error}</div>}

        {orderNos.map((no) => (
          <div key={no || 'leer'} className="mb-4">
            <label className="flex items-center gap-2 text-sm mb-1">
              <span className="text-gray-600">Auftrags-Nr.</span>
              <input
                type="text"
                inputMode="numeric"
                defaultValue={no}
                placeholder="nicht lesbar – bitte eintragen"
                onBlur={(e) => e.target.value !== no && setOrderNo(no, e.target.value.trim())}
                className="p-1 border rounded flex-1"
              />
            </label>
            <div className="space-y-2">
              {rows
                .filter((r) => r.orderNo === no)
                .map((r) => {
                  const fits = proposal?.fits.has(r.key);
                  return (
                    <div
                      key={r.key}
                      className={`border rounded-lg p-2 text-sm ${r.selected ? 'border-indigo-400' : 'opacity-70'}`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={r.selected}
                          disabled={r.duplicate}
                          onChange={(e) => update(r.key, { selected: e.target.checked })}
                          aria-label={`Vorgang ${r.operationNo} übernehmen`}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium">
                            Vorg. {r.operationNo} · AP {r.workplace}
                            {r.description ? ` · ${r.description}` : ''}
                          </div>
                          <div className="flex flex-wrap gap-2 mt-1 text-xs">
                            {!r.plausible && (
                              <span className="flex items-center gap-1 text-amber-700">
                                <AlertTriangle size={14} /> Zahlen prüfen (T-Ges. ≠ tr + Menge × te / 1000)
                              </span>
                            )}
                            {r.duplicate && <span className="text-gray-600">schon in der Liste</span>}
                            {proposal && r.selected && (
                              <span className={fits ? 'text-green-700' : 'text-orange-700'}>
                                {fits ? 'heute anmelden' : 'passt heute nicht mehr → morgen'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-4 gap-1 mt-2">
                        {(
                          [
                            ['qty', 'Menge', 0],
                            ['tGes', 'T-Ges.', 2],
                            ['te', 'te', 2],
                            ['tr', 'tr', 2],
                          ] as const
                        ).map(([field, label, digits]) => (
                          <label key={field} className="text-xs text-gray-500">
                            {label}
                            <DecimalInput
                              value={r[field]}
                              digits={digits}
                              onChange={(v) => update(r.key, { [field]: field === 'tGes' ? v ?? 0 : v } as Partial<Row>)}
                              className={small}
                            />
                          </label>
                        ))}
                      </div>
                      <label className="text-xs text-gray-500 block mt-1">
                        Arbeitsplatz
                        <input
                          type="text"
                          inputMode="numeric"
                          value={r.workplace}
                          onChange={(e) => {
                            const workplace = e.target.value.trim();
                            const own = settings.workplaces.includes(workplace);
                            update(r.key, { workplace, ...(own && r.plausible ? { selected: true } : {}) });
                          }}
                          className="w-full p-1 border rounded"
                        />
                      </label>
                    </div>
                  );
                })}
            </div>
          </div>
        ))}

        {rows.length > 0 && (
          <div className="bg-gray-50 rounded-lg p-3 text-sm mb-3 space-y-1">
            <div>
              Ausgewählt: <strong>{selected.length}</strong> Vorgänge · <strong>{formatDecimal(selectedHours)} Std.</strong>{' '}
              Vorgabe
            </div>
            {proposal && deadline && (
              proposal.busyTooLong ? (
                <div className="text-orange-700">
                  Die offenen Vorgänge füllen die Zeit bis Dienstschluss ({formatClock(deadline)}) schon aus.
                </div>
              ) : (
                <>
                  <div>
                    Bis Dienstschluss {formatClock(deadline)} passen <strong>{proposal.fits.size}</strong> von{' '}
                    {selected.length} komplett.
                  </div>
                  <div>
                    Abmelden um <strong>{formatClock(proposal.end)}</strong> · danach noch{' '}
                    {Math.floor(proposal.minutesLeft)} Min. bis Dienstschluss
                  </div>
                </>
              )
            )}
          </div>
        )}

        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-3 rounded-lg bg-gray-100">
            Abbrechen
          </button>
          <button
            onClick={doImport}
            disabled={selected.length === 0}
            className="flex-1 py-3 rounded-lg bg-blue-600 text-white font-medium disabled:opacity-40"
          >
            {selected.length} übernehmen
          </button>
        </div>
      </div>
    </div>
  );
};

export default PhotoImport;

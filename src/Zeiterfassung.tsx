import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  Bell,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  LogIn,
  LogOut,
  Plus,
  Settings as SettingsIcon,
  Trash2,
} from 'lucide-react';
import { useAlarmManager } from './hooks/useAlarmManager';
import { androidAlarmUrl, isAndroid, useReminders, type Reminder } from './hooks/useReminders';
import AlarmDialog from './components/AlarmDialog';
import AlarmSettings from './components/AlarmSettings';
import SettingsPanel from './components/SettingsPanel';
import CheckoutDialog from './components/CheckoutDialog';
import DecimalInput from './components/DecimalInput';
import PhotoImport from './components/PhotoImport';
import type { Order, Settings } from './types';
import {
  applyCheckout,
  calendarUntil,
  ceilToMinute,
  checkoutAt,
  dateKey,
  formatClock,
  formatDayTime,
  formatDecimal,
  hasPieces,
  remainingQty,
  remainingStdHours,
  schedule,
  shiftEndOfDay,
  type CheckoutLine,
  type WorkCalendar,
} from './lib/timeCalc';
import { loadDayState, loadSettings, saveDayState, saveSettings, type DayState } from './lib/storage';

const COMPARE_GRADES = [1.1, 1.15, 1.2];

export const orderLabel = (o: Order): string => {
  if (o.orderNo || o.operationNo) {
    const head = [o.orderNo, o.operationNo].filter(Boolean).join('/');
    return [head, o.description].filter(Boolean).join(' · ');
  }
  return o.name || 'Auftrag';
};

const percent = (g: number) => `${Math.round(g * 1000) / 10} %`;

const TimeTrackingApp = () => {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [state, setState] = useState<DayState>(loadDayState);
  const [now, setNow] = useState(() => new Date());
  const [showSettings, setShowSettings] = useState(false);
  const [showAlarmSettings, setShowAlarmSettings] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);

  const {
    alarms,
    activeAlarm,
    setBreakAlarm,
    setEndAlarm,
    setMaxHoursWarning,
    addCustomAlarm,
    updateCustomAlarm,
    deleteCustomAlarm,
    updateWorkDays,
    dismissAlarm,
    snoozeAlarm,
    testAlarm,
    clearAlarm,
    isAudioSupported,
    isPushSupported,
    triggerAlarm,
    pushSubscription,
  } = useAlarmManager();

  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => saveDayState(state), [state]);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const { orders, loginAt } = state;
  const setOrders = (fn: (o: Order[]) => Order[]) => setState((s) => ({ ...s, orders: fn(s.orders) }));
  /** Anmeldung minutengenau wie an der Stempeluhr */
  const setLoginAt = (d: Date | null) =>
    setState((s) => ({
      ...s,
      loginAt: d ? new Date(Math.floor(d.getTime() / 60_000) * 60_000).toISOString() : null,
    }));

  // ---------------------------------------------------------------- Neuer Tag
  const todayKey = dateKey(now);
  const isNewDay = state.day !== todayKey;
  const completedCount = orders.filter((o) => o.completed).length;
  const startNewDay = (removeCompleted: boolean) =>
    setState((s) => ({
      day: todayKey,
      loginAt: null,
      orders: removeCompleted ? s.orders.filter((o) => !o.completed) : s.orders,
    }));

  // ---------------------------------------------------------------- Rechnung
  const grade = settings.timeGrade > 0 ? settings.timeGrade : 1;
  const cal: WorkCalendar = useMemo(
    () => ({ shifts: settings.shifts, breaks: settings.breaks }),
    [settings.shifts, settings.breaks],
  );
  const start = loginAt ? new Date(loginAt) : now;
  const calNow = loginAt ? calendarUntil(cal, start, now) : cal;
  const sched = schedule(orders, start, grade, calNow);
  const itemById = new Map(sched.items.map((i) => [i.id, i]));
  const live = loginAt ? checkoutAt(orders, sched, now, grade, calNow) : [];
  const liveById = new Map(live.map((l) => [l.id, l]));
  const running = loginAt
    ? sched.items.find((i) => i.start <= now && (i.end === null || i.end > now))
    : undefined;

  const shiftEnd = shiftEndOfDay(now, cal);
  const afterShift = !!shiftEnd && now >= shiftEnd;
  const atShiftEnd =
    shiftEnd && shiftEnd > start && !afterShift ? checkoutAt(orders, sched, shiftEnd, grade, cal) : null;
  const comparisons = COMPARE_GRADES.map((g) => ({ g, end: schedule(orders, start, g, calNow).end }));

  // ---------------------------------------------------------------- Erinnerungen
  const reminders: Reminder[] = [];
  if (loginAt) {
    const todays = sched.items.filter((i) => i.end && i.end > now && dateKey(i.end) === todayKey);
    todays.forEach((i, idx) => {
      const o = orders.find((x) => x.id === i.id);
      const last = idx === todays.length - 1 && i.id === sched.items[sched.items.length - 1].id;
      reminders.push({
        key: `end-${i.id}`,
        at: ceilToMinute(i.end!),
        title: last ? 'Alles fertig – abmelden' : 'Ummelden',
        body: `${o ? orderLabel(o) : 'Vorgang'} ist fertig${last ? '' : ' – jetzt ummelden'}.`,
      });
    });
    if (shiftEnd && shiftEnd > now && atShiftEnd && sched.end && sched.end > shiftEnd) {
      const parts = atShiftEnd
        .filter((l) => (l.pieces ?? l.hours ?? 0) > 0)
        .map((l) => {
          const o = orders.find((x) => x.id === l.id);
          const v = l.pieces !== null ? `${formatDecimal(l.pieces)} St.` : `${formatDecimal(l.hours ?? 0)} Std.`;
          return `${o ? orderLabel(o) : 'Vorgang'}: ${v}`;
        });
      reminders.push({
        key: 'shift-end',
        at: shiftEnd,
        title: 'Dienstschluss – abmelden',
        body: parts.length ? parts.join(', ') : 'Abmelden nicht vergessen.',
      });
    }
  }
  const nextReminder = reminders.find((r) => r.at > now);
  const { pushStatus } = useReminders(reminders, {
    onInApp: (r) => triggerAlarm('UMMELDEN', `${r.title}: ${r.body}`),
    push: settings.pushReminders,
    subscription: pushSubscription,
    accessCode: settings.accessCode,
  });

  const suggest = useCallback(
    (at: Date): CheckoutLine[] => {
      if (!loginAt) return [];
      const from = new Date(loginAt);
      const c = calendarUntil(cal, from, at);
      const s = schedule(orders, from, grade, c);
      return checkoutAt(orders, s, at, grade, c).filter((l) => (l.pieces ?? l.hours ?? 0) > 0 || l.id === s.items[0]?.id);
    },
    [orders, loginAt, cal, grade],
  );

  // ---------------------------------------------------------------- Aktionen
  const addOrder = () => {
    const id = Date.now();
    setOrders((o) => [...o, { id, name: '', hours: 0, source: 'manual' }]);
    setExpanded(id);
  };
  const updateOrder = (id: number, patch: Partial<Order>) =>
    setOrders((os) => os.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  const removeOrder = (id: number) => setOrders((os) => os.filter((o) => o.id !== id));
  const moveUp = (id: number) =>
    setOrders((os) => {
      const i = os.findIndex((o) => o.id === id);
      if (i <= 0) return os;
      const copy = [...os];
      [copy[i - 1], copy[i]] = [copy[i], copy[i - 1]];
      return copy;
    });

  /** Vorgang fertig gemeldet (umgemeldet): komplett abschließen, Rest läuft ab jetzt */
  const finishOrder = (id: number) => {
    setOrders((os) =>
      os.map((o) =>
        o.id === id
          ? hasPieces(o)
            ? { ...o, doneQty: o.qty, setupDone: true, completed: true }
            : { ...o, doneHours: o.hours, completed: true }
          : o,
      ),
    );
    if (loginAt) setLoginAt(new Date());
  };

  const confirmCheckout = (lines: CheckoutLine[]) => {
    setState((s) => ({ ...s, orders: applyCheckout(s.orders, lines), loginAt: null }));
    setShowCheckout(false);
  };

  const setLoginTime = (value: string) => {
    if (!value) return;
    const [h, m] = value.split(':').map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    setLoginAt(d);
  };

  const openOrders = orders.filter((o) => !o.completed && remainingStdHours(o) > 0);

  // ---------------------------------------------------------------- Anzeige
  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-2 sm:p-4">
      <div className="max-w-3xl mx-auto">
        <div className="bg-white rounded-2xl shadow-xl p-4 sm:p-6">
          {/* Kopf */}
          <div className="flex items-center justify-between mb-4 gap-2">
            <div className="flex items-center gap-2">
              <Clock className="text-blue-600" size={28} />
              <h1 className="text-xl sm:text-2xl font-bold text-gray-800">Zeiterfassung</h1>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setShowAlarmSettings(!showAlarmSettings)}
                className={`p-2 rounded-lg ${showAlarmSettings ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-100'}`}
                aria-label="Alarme"
              >
                <Bell size={20} />
              </button>
              <button
                onClick={() => setShowSettings(!showSettings)}
                className={`p-2 rounded-lg ${showSettings ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-100'}`}
                aria-label="Einstellungen"
              >
                <SettingsIcon size={20} />
              </button>
            </div>
          </div>

          {isNewDay && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-4">
              <div className="font-medium">Neuer Tag</div>
              <div className="text-sm text-gray-700 mb-2">
                {completedCount > 0
                  ? `${completedCount} erledigte Vorgänge von gestern entfernen? Offene Vorgänge bleiben stehen.`
                  : 'Offene Vorgänge von gestern bleiben stehen.'}
                {state.loginAt && ' Gestern wurde nicht abgemeldet – die Anmeldung wird zurückgesetzt.'}
              </div>
              <div className="flex gap-2">
                {completedCount > 0 && (
                  <button onClick={() => startNewDay(true)} className="px-3 py-2 rounded bg-amber-600 text-white">
                    Erledigte entfernen
                  </button>
                )}
                <button onClick={() => startNewDay(false)} className="px-3 py-2 rounded bg-white border">
                  {completedCount > 0 ? 'Alles behalten' : 'OK'}
                </button>
              </div>
            </div>
          )}

          {showAlarmSettings && (
            <AlarmSettings
              alarms={alarms}
              onSetBreakAlarm={setBreakAlarm}
              onSetEndAlarm={setEndAlarm}
              onSetMaxHoursWarning={setMaxHoursWarning}
              onTestAlarm={testAlarm}
              onClearAlarm={clearAlarm}
              onAddCustomAlarm={addCustomAlarm}
              onUpdateCustomAlarm={updateCustomAlarm}
              onDeleteCustomAlarm={deleteCustomAlarm}
              onUpdateWorkDays={updateWorkDays}
              isAudioSupported={isAudioSupported}
              isPushSupported={isPushSupported}
            />
          )}

          {showSettings && <SettingsPanel settings={settings} onChange={setSettings} />}

          {/* Anmeldung + Ergebnis */}
          <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-xl p-4 mb-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              {loginAt ? (
                <div>
                  <div className="text-sm text-gray-600">Angemeldet seit</div>
                  <div className="text-lg font-semibold">{formatDayTime(new Date(loginAt), now)}</div>
                </div>
              ) : (
                <div className="text-sm text-gray-600">Nicht angemeldet – Vorschau ab jetzt ({formatClock(now)})</div>
              )}
              <div className="flex gap-2 items-center">
                <input
                  type="time"
                  aria-label="Anmeldezeit"
                  value={loginAt ? formatClock(new Date(loginAt)) : ''}
                  onChange={(e) => setLoginTime(e.target.value)}
                  className="p-2 border rounded bg-white"
                />
                {loginAt ? (
                  <button
                    onClick={() => setShowCheckout(true)}
                    className="flex items-center gap-1 px-4 py-2 rounded-lg bg-orange-500 text-white font-medium"
                  >
                    <LogOut size={18} /> Abmelden
                  </button>
                ) : (
                  <button
                    onClick={() => setLoginAt(new Date())}
                    disabled={openOrders.length === 0}
                    className="flex items-center gap-1 px-4 py-2 rounded-lg bg-green-600 text-white font-medium disabled:opacity-40"
                  >
                    <LogIn size={18} /> Jetzt anmelden
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-lg p-3 shadow-sm">
                <div className="text-xs text-gray-600">Vorgabe offen</div>
                <div className="text-2xl font-bold text-blue-600">{formatDecimal(sched.totalStdHours)} Std.</div>
              </div>
              <div className="bg-white rounded-lg p-3 shadow-sm">
                <div className="text-xs text-gray-600">Fertig bei {percent(grade)}</div>
                <div className="text-2xl font-bold text-green-600">
                  {openOrders.length ? formatDayTime(sched.end, now) : '--:--'}
                </div>
              </div>
            </div>

            {openOrders.length > 0 && (
              <div className="text-sm text-gray-700 flex flex-wrap gap-x-4">
                {comparisons.map(({ g, end }) => (
                  <span key={g}>
                    {percent(g)}: <strong>{formatDayTime(end, now)}</strong>
                  </span>
                ))}
              </div>
            )}

            {loginAt && live.length > 0 && (
              <div className="bg-white rounded-lg p-3 shadow-sm">
                <div className="text-xs text-gray-600">Jetzt abmelden ({formatClock(now)})</div>
                <LineSummary lines={live} orders={orders} />
              </div>
            )}

            {atShiftEnd && shiftEnd && atShiftEnd.some((l) => (l.pieces ?? l.hours ?? 0) > 0) && (
              <div className="bg-white rounded-lg p-3 shadow-sm">
                <div className="text-xs text-gray-600">Bis Dienstschluss {formatClock(shiftEnd)} abmelden</div>
                <LineSummary lines={atShiftEnd} orders={orders} />
              </div>
            )}
            {nextReminder && (
              <div className="bg-white rounded-lg p-3 shadow-sm flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs text-gray-600">Nächste Erinnerung</div>
                  <div className="font-semibold">
                    {formatClock(nextReminder.at)} · {nextReminder.title}
                  </div>
                  {pushStatus && <div className="text-xs text-gray-500">{pushStatus}</div>}
                </div>
                {isAndroid() && (
                  <a
                    href={androidAlarmUrl(nextReminder.at, nextReminder.title)}
                    className="shrink-0 px-3 py-2 rounded-lg bg-indigo-100 text-indigo-800 text-sm font-medium"
                  >
                    Wecker stellen
                  </a>
                )}
              </div>
            )}
            {afterShift && loginAt && (
              <div className="text-sm text-orange-700">
                Dienstschluss ({formatClock(shiftEnd!)}) ist vorbei – die Abmeldung zählt bis zur echten Uhrzeit.
              </div>
            )}
          </div>

          {/* Vorgänge */}
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-lg font-semibold">Vorgänge</h2>
          </div>
          <div className="space-y-2 mb-4">
            {orders.length === 0 && (
              <div className="text-gray-500 text-sm">Noch keine Vorgänge. Foto machen oder von Hand hinzufügen.</div>
            )}
            {orders.map((o, index) => {
              const item = itemById.get(o.id);
              const liveLine = liveById.get(o.id);
              const isRunning = running?.id === o.id;
              const isOpen = expanded === o.id;
              const pieces = hasPieces(o);
              return (
                <div
                  key={o.id}
                  className={`border rounded-lg p-3 ${o.completed ? 'bg-gray-50 opacity-60' : ''} ${
                    isRunning ? 'border-green-500 ring-1 ring-green-500' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button className="text-left min-w-0 flex-1" onClick={() => setExpanded(isOpen ? null : o.id)}>
                      <div className="font-medium truncate">{orderLabel(o)}</div>
                      <div className="text-xs text-gray-500">
                        {o.workplace && <>AP {o.workplace} · </>}
                        {pieces ? (
                          <>
                            {formatDecimal(o.doneQty ?? 0)} / {o.qty} St. · te {formatDecimal(o.te!)} · tr{' '}
                            {formatDecimal(o.tr ?? 0)}
                            {o.setupDone ? ' (gerüstet)' : ''}
                          </>
                        ) : (
                          <>
                            {formatDecimal(o.hours || 0)} Std.
                            {(o.doneHours ?? 0) > 0 && <> · {formatDecimal(o.doneHours!)} abgemeldet</>}
                          </>
                        )}
                      </div>
                    </button>
                    <div className="text-right shrink-0">
                      {o.completed ? (
                        <span className="text-green-700 text-sm font-medium">erledigt</span>
                      ) : item ? (
                        <>
                          <div className="text-xs text-gray-500">{isRunning ? 'ummelden um' : 'fertig'}</div>
                          <div className="font-semibold">{formatDayTime(item.end, now)}</div>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {isRunning && liveLine && pieces && (
                    <div className="mt-2 text-sm text-green-800">
                      Stück jetzt: <strong>{formatDecimal(liveLine.pieces ?? 0)}</strong> von{' '}
                      {formatDecimal(remainingQty(o))} offen
                    </div>
                  )}

                  {isOpen && (
                    <div className="mt-3 pt-3 border-t space-y-2">
                      <OrderEditor order={o} onChange={(p) => updateOrder(o.id, p)} />
                      <div className="flex gap-2 flex-wrap">
                        {!o.completed && (
                          <button
                            onClick={() => finishOrder(o.id)}
                            className="flex items-center gap-1 px-3 py-2 rounded bg-green-100 text-green-800 text-sm"
                          >
                            <Check size={16} /> Komplett fertig gemeldet
                          </button>
                        )}
                        {o.completed && (
                          <button
                            onClick={() => updateOrder(o.id, { completed: false })}
                            className="px-3 py-2 rounded bg-gray-100 text-sm"
                          >
                            Wieder öffnen
                          </button>
                        )}
                        {index > 0 && (
                          <button
                            onClick={() => moveUp(o.id)}
                            className="flex items-center gap-1 px-3 py-2 rounded bg-gray-100 text-sm"
                          >
                            <ArrowUp size={16} /> nach oben
                          </button>
                        )}
                        <button
                          onClick={() => removeOrder(o.id)}
                          className="flex items-center gap-1 px-3 py-2 rounded bg-red-50 text-red-700 text-sm"
                        >
                          <Trash2 size={16} /> Löschen
                        </button>
                      </div>
                    </div>
                  )}
                  <button
                    className="w-full flex justify-center text-gray-400 mt-1"
                    onClick={() => setExpanded(isOpen ? null : o.id)}
                    aria-label={isOpen ? 'Details schließen' : 'Details öffnen'}
                  >
                    {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setShowImport(true)}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-indigo-600 text-white rounded-lg"
            >
              <Camera size={20} /> Foto
            </button>
            <button
              onClick={addOrder}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-blue-600 text-white rounded-lg"
            >
              <Plus size={20} /> Von Hand
            </button>
          </div>
        </div>
      </div>

      {showImport && (
        <PhotoImport
          settings={settings}
          calendar={calNow}
          from={start}
          busyHours={sched.totalStdHours}
          existing={orders}
          onImport={(added) => {
            setOrders((os) => [...os, ...added]);
            setShowImport(false);
          }}
          onClose={() => setShowImport(false)}
        />
      )}

      {showCheckout && (
        <CheckoutDialog
          orders={orders}
          suggest={suggest}
          label={orderLabel}
          onConfirm={confirmCheckout}
          onCancel={() => setShowCheckout(false)}
        />
      )}

      <AlarmDialog alarm={activeAlarm} onDismiss={dismissAlarm} onSnooze={snoozeAlarm} />
    </div>
  );
};

const LineSummary = ({ lines, orders }: { lines: CheckoutLine[]; orders: Order[] }) => {
  const byId = new Map(orders.map((o) => [o.id, o]));
  const shown = lines.filter((l) => (l.pieces ?? l.hours ?? 0) > 0);
  if (shown.length === 0) return <div className="text-sm text-gray-500">noch nichts</div>;
  return (
    <ul className="text-sm space-y-0.5">
      {shown.map((l) => {
        const o = byId.get(l.id);
        if (!o) return null;
        return (
          <li key={l.id} className="flex justify-between gap-2">
            <span className="truncate">{orderLabel(o)}</span>
            <strong className="shrink-0">
              {l.pieces !== null ? `${formatDecimal(l.pieces)} St.` : `${formatDecimal(l.hours ?? 0)} Std.`}
              {l.complete ? ' ✓' : ''}
            </strong>
          </li>
        );
      })}
    </ul>
  );
};

const OrderEditor = ({ order, onChange }: { order: Order; onChange: (p: Partial<Order>) => void }) => {
  const field = 'w-full p-2 border rounded';
  const num = (key: keyof Order, label: string, digits = 2) => (
    <label className="text-xs text-gray-600">
      {label}
      <DecimalInput
        value={(order[key] as number | undefined) ?? null}
        digits={digits}
        onChange={(v) => onChange({ [key]: v ?? undefined } as Partial<Order>)}
        className={field}
      />
    </label>
  );
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      <label className="text-xs text-gray-600 col-span-2 sm:col-span-3">
        Bezeichnung
        <input
          type="text"
          value={order.orderNo ? order.description ?? '' : order.name}
          onChange={(e) => onChange(order.orderNo ? { description: e.target.value } : { name: e.target.value })}
          className={field}
        />
      </label>
      <label className="text-xs text-gray-600">
        Auftrags-Nr.
        <input
          type="text"
          inputMode="numeric"
          value={order.orderNo ?? ''}
          onChange={(e) => onChange({ orderNo: e.target.value || undefined })}
          className={field}
        />
      </label>
      <label className="text-xs text-gray-600">
        Vorg.
        <input
          type="text"
          inputMode="numeric"
          value={order.operationNo ?? ''}
          onChange={(e) => onChange({ operationNo: e.target.value || undefined })}
          className={field}
        />
      </label>
      <label className="text-xs text-gray-600">
        Arbeitsplatz
        <input
          type="text"
          inputMode="numeric"
          value={order.workplace ?? ''}
          onChange={(e) => onChange({ workplace: e.target.value || undefined })}
          className={field}
        />
      </label>
      {num('hours', 'T-Ges. (Std.)')}
      {num('qty', 'Menge (St.)', 0)}
      {num('te', 'te (Std./1000 St.)')}
      {num('tr', 'tr Rüsten (Std.)')}
      {hasPieces(order) ? num('doneQty', 'schon abgemeldet (St.)') : num('doneHours', 'schon abgemeldet (Std.)')}
      {(order.tr ?? 0) > 0 && (
        <label className="text-xs text-gray-600 flex items-center gap-2 mt-4">
          <input
            type="checkbox"
            checked={!!order.setupDone}
            onChange={(e) => onChange({ setupDone: e.target.checked })}
          />
          schon gerüstet
        </label>
      )}
    </div>
  );
};

export default TimeTrackingApp;

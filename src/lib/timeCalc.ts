import type { BreakPeriod, Order, ShiftTime, WeekShifts, WorkDay } from '../types';

/** Reihenfolge wie Date.getDay() */
export const DAY_KEYS: WorkDay[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

export const DAY_LABELS: Record<WorkDay, string> = {
  monday: 'Mo',
  tuesday: 'Di',
  wednesday: 'Mi',
  thursday: 'Do',
  friday: 'Fr',
  saturday: 'Sa',
  sunday: 'So',
};

export interface WorkCalendar {
  shifts: WeekShifts;
  breaks: BreakPeriod[];
  /** Abweichende Schicht für einzelne Tage (Schlüssel: dateKey), null = frei */
  overrides?: Record<string, ShiftTime | null>;
}

const MAX_DAYS = 366;
const MS_PER_MIN = 60_000;

// ---------------------------------------------------------------------------
// Grundfunktionen
// ---------------------------------------------------------------------------

export const timeToMinutes = (timeStr: string): number => {
  if (!timeStr) return 0;
  const [hours, minutes] = timeStr.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
};

export const minutesToTime = (totalMinutes: number): string => {
  const minutes = Math.round(totalMinutes);
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours % 24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
};

/** Auf 2 Nachkommastellen abrunden (abmelden kann man nur, was fertig ist) */
export const floor2 = (x: number): number => Math.floor(x * 100 + 1e-7) / 100;

/** Komma- oder Punkt-Dezimalzahl lesen; NaN bei ungültiger Eingabe */
export const parseDecimal = (value: string): number => {
  const trimmed = value.trim().replace(',', '.');
  if (trimmed === '') return NaN;
  return Number(trimmed);
};

export const formatDecimal = (x: number, digits = 2): string =>
  x.toFixed(digits).replace('.', ',');

export const dateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Uhrzeit (Minuten ab Mitternacht) an einem Tag, sommerzeitsicher über die Ortszeit */
const atMinutes = (day: Date, minutes: number): Date =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);

const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// ---------------------------------------------------------------------------
// Arbeitsfenster
// ---------------------------------------------------------------------------

export const shiftForDay = (day: Date, cal: WorkCalendar): ShiftTime | null => {
  const key = dateKey(day);
  if (cal.overrides && key in cal.overrides) return cal.overrides[key];
  return cal.shifts[DAY_KEYS[day.getDay()]] ?? null;
};

/** Arbeitsfenster eines Tages in Minuten ab Mitternacht: Schicht minus Pausen */
export const dayWindows = (day: Date, cal: WorkCalendar): Array<[number, number]> => {
  const shift = shiftForDay(day, cal);
  if (!shift || !shift.start || !shift.end) return [];
  const shiftStart = timeToMinutes(shift.start);
  const shiftEnd = timeToMinutes(shift.end);
  if (shiftEnd <= shiftStart) return [];

  const breaks = cal.breaks
    .filter((b) => b.start && b.end && timeToMinutes(b.end) > timeToMinutes(b.start))
    .map((b) => [timeToMinutes(b.start), timeToMinutes(b.end)] as [number, number])
    .sort((a, b) => a[0] - b[0]);

  const windows: Array<[number, number]> = [];
  let cursor = shiftStart;
  for (const [bs, be] of breaks) {
    if (be <= cursor) continue;
    if (bs >= shiftEnd) break;
    if (bs > cursor) windows.push([cursor, bs]);
    cursor = Math.max(cursor, be);
  }
  if (cursor < shiftEnd) windows.push([cursor, shiftEnd]);
  return windows;
};

export interface TimeWindow {
  start: Date;
  end: Date;
}

/** Fortlaufende Arbeitsfenster ab `from` (das erste ggf. angeschnitten) */
export function* windowsFrom(from: Date, cal: WorkCalendar): Generator<TimeWindow> {
  const firstDay = startOfDay(from);
  for (let i = 0; i < MAX_DAYS; i++) {
    const day = addDays(firstDay, i);
    for (const [ws, we] of dayWindows(day, cal)) {
      const start = atMinutes(day, ws);
      const end = atMinutes(day, we);
      if (end.getTime() <= from.getTime()) continue;
      yield { start: start.getTime() < from.getTime() ? new Date(from) : start, end };
    }
  }
}

/**
 * Zeitpunkt, an dem `minutes` Arbeitsminuten ab `from` erreicht sind.
 * Pausen und Zeiten außerhalb der Schicht zählen nicht. null, wenn kein Ende in Sicht
 * (z. B. keine Schichtzeiten eingestellt).
 */
export const addWorkMinutes = (from: Date, minutes: number, cal: WorkCalendar): Date | null => {
  if (minutes <= 0) return new Date(from);
  let remaining = minutes;
  for (const w of windowsFrom(from, cal)) {
    const len = (w.end.getTime() - w.start.getTime()) / MS_PER_MIN;
    if (remaining <= len + 1e-9) {
      return new Date(w.start.getTime() + remaining * MS_PER_MIN);
    }
    remaining -= len;
  }
  return null;
};

/** Arbeitsminuten zwischen zwei Zeitpunkten (ohne Pausen/Freizeit) */
export const workMinutesBetween = (from: Date, to: Date, cal: WorkCalendar): number => {
  if (to.getTime() <= from.getTime()) return 0;
  let total = 0;
  for (const w of windowsFrom(from, cal)) {
    if (w.start.getTime() >= to.getTime()) break;
    const end = Math.min(w.end.getTime(), to.getTime());
    total += (end - w.start.getTime()) / MS_PER_MIN;
  }
  return total;
};

/**
 * Kalender, in dem bis `at` gearbeitet wurde: Liegt `at` nach dem Dienstschluss (z. B. erst
 * um 14:40 an der Stempeluhr), zählt die Zeit bis `at` mit. An einem freien Tag zählt die
 * Zeit ab `from` (Anmeldung) bis `at`.
 */
export const calendarUntil = (cal: WorkCalendar, from: Date, at: Date): WorkCalendar => {
  const key = dateKey(at);
  const shift = shiftForDay(at, cal);
  const atStr = formatClockExact(at);
  if (!shift) {
    const start = dateKey(from) === key ? formatClockExact(from) : '00:00';
    return { ...cal, overrides: { ...cal.overrides, [key]: { start, end: atStr } } };
  }
  if (timeToMinutes(atStr) > timeToMinutes(shift.end)) {
    return { ...cal, overrides: { ...cal.overrides, [key]: { start: shift.start, end: atStr } } };
  }
  return cal;
};

const formatClockExact = (d: Date): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Ende der Schicht am Tag von `at` (letztes Arbeitsfenster), null wenn frei */
export const shiftEndOfDay = (at: Date, cal: WorkCalendar): Date | null => {
  const windows = dayWindows(startOfDay(at), cal);
  if (windows.length === 0) return null;
  return atMinutes(startOfDay(at), windows[windows.length - 1][1]);
};

// ---------------------------------------------------------------------------
// Vorgänge
// ---------------------------------------------------------------------------

export const hasPieces = (o: Order): boolean =>
  o.qty != null && o.te != null && o.qty > 0 && o.te > 0;

export const remainingQty = (o: Order): number =>
  hasPieces(o) ? Math.max(0, (o.qty as number) - (o.doneQty ?? 0)) : 0;

/** Offene Vorgabezeit in Std. (inkl. Rüstzeit, solange nicht gerüstet) */
export const remainingStdHours = (o: Order): number => {
  if (o.completed) return 0;
  if (hasPieces(o)) {
    const rest = remainingQty(o);
    if (rest <= 0) return 0;
    const setup = o.setupDone ? 0 : o.tr ?? 0;
    return setup + (rest * (o.te as number)) / 1000;
  }
  return Math.max(0, (o.hours || 0) - (o.doneHours ?? 0));
};

export interface ScheduledItem {
  id: number;
  start: Date;
  /** null = Ende nicht berechenbar (keine Schichtzeiten) */
  end: Date | null;
  stdHours: number;
}

export interface ScheduleResult {
  items: ScheduledItem[];
  end: Date | null;
  totalStdHours: number;
}

/** Offene Vorgänge der Reihe nach ab `from` auf die Arbeitszeit verteilen */
export const schedule = (
  orders: Order[],
  from: Date,
  timeGrade: number,
  cal: WorkCalendar,
): ScheduleResult => {
  const grade = timeGrade > 0 ? timeGrade : 1;
  const items: ScheduledItem[] = [];
  let cursor: Date | null = new Date(from);
  let total = 0;
  for (const o of orders) {
    const std = remainingStdHours(o);
    if (std <= 0) continue;
    total += std;
    if (cursor === null) {
      items.push({ id: o.id, start: from, end: null, stdHours: std });
      continue;
    }
    const end = addWorkMinutes(cursor, (std * 60) / grade, cal);
    items.push({ id: o.id, start: cursor, end, stdHours: std });
    cursor = end;
  }
  return { items, end: items.length === 0 ? new Date(from) : cursor, totalStdHours: total };
};

export interface CheckoutLine {
  id: number;
  /** Abzumeldende Stück (bei Vorgängen mit Stückzeit) */
  pieces: number | null;
  /** Abzumeldende Std. (bei manuellen Einträgen) */
  hours: number | null;
  /** Vorgang ist zum Zeitpunkt komplett fertig */
  complete: boolean;
  /** Rüstzeit ist (spätestens jetzt) verbraucht */
  setupDone: boolean;
}

/** Was bei Abmeldung zum Zeitpunkt `at` je Vorgang abzumelden ist */
export const checkoutAt = (
  orders: Order[],
  sched: ScheduleResult,
  at: Date,
  timeGrade: number,
  cal: WorkCalendar,
): CheckoutLine[] => {
  const grade = timeGrade > 0 ? timeGrade : 1;
  const byId = new Map(orders.map((o) => [o.id, o]));
  return sched.items.map((item) => {
    const o = byId.get(item.id) as Order;
    const pieces = hasPieces(o);
    const finished = item.end !== null && item.end.getTime() <= at.getTime();
    if (finished) {
      return {
        id: o.id,
        pieces: pieces ? remainingQty(o) : null,
        hours: pieces ? null : floor2(remainingStdHours(o)),
        complete: true,
        setupDone: true,
      };
    }
    const earned = (workMinutesBetween(item.start, at, cal) * grade) / 60;
    if (pieces) {
      const pendingSetup = o.setupDone ? 0 : o.tr ?? 0;
      const raw = Math.max(0, earned - pendingSetup) / ((o.te as number) / 1000);
      const p = Math.min(remainingQty(o), floor2(raw));
      return {
        id: o.id,
        pieces: p,
        hours: null,
        complete: p >= remainingQty(o),
        setupDone: !!o.setupDone || (earned > 0 && earned >= pendingSetup),
      };
    }
    const h = Math.min(floor2(earned), floor2(remainingStdHours(o)));
    return { id: o.id, pieces: null, hours: h, complete: false, setupDone: true };
  });
};

/** Abmeldung auf die Vorgänge anwenden */
export const applyCheckout = (
  orders: Order[],
  lines: Array<{ id: number; pieces: number | null; hours: number | null; setupDone: boolean }>,
): Order[] => {
  const byId = new Map(lines.map((l) => [l.id, l]));
  return orders.map((o) => {
    const line = byId.get(o.id);
    if (!line) return o;
    if (hasPieces(o)) {
      const doneQty = Math.min(o.qty as number, floor2((o.doneQty ?? 0) + (line.pieces ?? 0)));
      const setupDone = !!o.setupDone || line.setupDone || (line.pieces ?? 0) > 0;
      return { ...o, doneQty, setupDone, completed: doneQty >= (o.qty as number) };
    }
    const doneHours = floor2((o.doneHours ?? 0) + (line.hours ?? 0));
    return { ...o, doneHours, completed: doneHours >= (o.hours || 0) - 1e-9 };
  });
};

// ---------------------------------------------------------------------------
// Sammelauftrag
// ---------------------------------------------------------------------------

/**
 * Vorschlag für einen Sammelauftrag: in Scan-Reihenfolge alle Vorgänge nehmen, die bis
 * `deadline` komplett fertig werden (passt einer nicht, wird der nächste geprüft).
 */
export const collectiveProposal = (
  stdHours: number[],
  from: Date,
  deadline: Date,
  timeGrade: number,
  cal: WorkCalendar,
): { selected: boolean[]; end: Date; minutesLeft: number } => {
  const grade = timeGrade > 0 ? timeGrade : 1;
  const available = workMinutesBetween(from, deadline, cal);
  let used = 0;
  const selected = stdHours.map((h) => {
    const need = (h * 60) / grade;
    if (used + need <= available + 1e-9) {
      used += need;
      return true;
    }
    return false;
  });
  const end = addWorkMinutes(from, used, cal) ?? new Date(from);
  return { selected, end, minutesLeft: Math.max(0, available - used) };
};

// ---------------------------------------------------------------------------
// Anzeige
// ---------------------------------------------------------------------------

const WEEKDAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/**
 * Auf die nächste volle Minute aufrunden (1 s Toleranz gegen Rundungsfehler):
 * „fertig um“ / „ummelden um“ darf nie vor dem echten Ende liegen.
 */
export const ceilToMinute = (d: Date): Date =>
  new Date(Math.ceil((d.getTime() - 1000) / MS_PER_MIN) * MS_PER_MIN);

export const formatClock = (date: Date): string => {
  const d = ceilToMinute(date);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** „14:30“ am selben Tag, sonst „Do 09:45“ bzw. „Do 10.12. 09:45“ ab einer Woche */
export const formatDayTime = (date: Date | null, ref: Date): string => {
  if (!date) return '--:--';
  const d = ceilToMinute(date);
  if (dateKey(d) === dateKey(ref)) return formatClock(d);
  const days = Math.round((startOfDay(d).getTime() - startOfDay(ref).getTime()) / 86_400_000);
  const wd = WEEKDAY_SHORT[d.getDay()];
  if (days >= 1 && days < 7) return `${wd} ${formatClock(d)}`;
  return `${wd} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}. ${formatClock(d)}`;
};

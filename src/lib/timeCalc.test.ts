import { describe, expect, it } from 'vitest';
import type { Order, WeekShifts } from '../types';
import {
  addWorkMinutes,
  applyCheckout,
  calendarUntil,
  checkoutAt,
  collectiveProposal,
  formatClock,
  formatDayTime,
  schedule,
  type WorkCalendar,
} from './timeCalc';

const shifts: WeekShifts = {
  monday: { start: '06:00', end: '14:30' },
  tuesday: { start: '06:00', end: '14:30' },
  wednesday: { start: '06:00', end: '14:30' },
  thursday: { start: '06:00', end: '14:30' },
  friday: { start: '06:00', end: '12:00' },
  saturday: null,
  sunday: null,
};

const cal: WorkCalendar = {
  shifts,
  breaks: [
    { start: '09:00', end: '09:20' },
    { start: '12:00', end: '12:20' },
  ],
};

// Mittwoch, 2. Dezember 2026
const wed = (h: number, m: number) => new Date(2026, 11, 2, h, m);

const manual = (id: number, hours: number): Order => ({ id, name: '', hours });

const pieceOrder = (id: number, qty: number, te: number, tr: number): Order => ({
  id,
  name: '',
  hours: tr + (qty * te) / 1000,
  qty,
  te,
  tr,
});

describe('addWorkMinutes / Pausen', () => {
  it('Foto 1 komplett (2,70 Std.) @100 % ab 07:00 endet 10:02 (Pause 9 Uhr)', () => {
    const end = addWorkMinutes(wed(7, 0), 2.7 * 60, cal);
    expect(formatClock(end!)).toBe('10:02');
  });

  it('Start mitten in der Pause (09:10) beginnt erst 09:20', () => {
    const end = addWorkMinutes(wed(9, 10), 30, cal);
    expect(formatClock(end!)).toBe('09:50');
  });

  it('Ende würde in die Pause fallen und wird verschoben', () => {
    const end = addWorkMinutes(wed(8, 50), 15, cal);
    expect(formatClock(end!)).toBe('09:25');
  });

  it('keine Schichtzeiten → kein Ende', () => {
    const empty: WorkCalendar = { ...cal, shifts: { ...shifts, wednesday: null, thursday: null, friday: null, monday: null, tuesday: null } };
    expect(addWorkMinutes(wed(7, 0), 60, empty)).toBeNull();
  });
});

describe('Vorgänge mit Stückzeit', () => {
  it('Foto 2, Vorg. 10 @115 % ab 11:00 ist am selben Tag fertig', () => {
    const o = pieceOrder(1, 140, 18.33, 0.25);
    const s = schedule([o], wed(11, 0), 1.15, cal);
    // (0,25 + 140 × 0,01833) × 60 / 1,15 = 146,9 Min.: 60 bis 12:00, Rest ab 12:20 → 13:47
    expect(formatClock(s.end!)).toBe('13:47');
    const co = checkoutAt([o], s, wed(14, 30), 1.15, cal);
    expect(co[0]).toMatchObject({ pieces: 140, complete: true });
  });

  it('mehrtägig: Stück bis Dienstschluss, Folgetag ohne Rüstzeit, Wochenende frei', () => {
    const o = pieceOrder(1, 1000, 18.33, 0.25);
    const s = schedule([o], wed(11, 0), 1.0, cal);
    // 11:00–14:30 abzüglich Mittagspause = 190 Min. = 3,1667 Std.; minus 0,25 Rüsten
    const co = checkoutAt([o], s, wed(14, 30), 1.0, cal);
    expect(co[0].pieces).toBe(159.11);
    expect(co[0].complete).toBe(false);
    expect(co[0].setupDone).toBe(true);

    // Abmeldung 10 Minuten später zählt mit
    const later = checkoutAt([o], s, wed(14, 40), 1.0, cal);
    expect(later[0].pieces).toBe(co[0].pieces);

    const [after] = applyCheckout([o], co);
    expect(after.doneQty).toBe(159.11);
    expect(after.setupDone).toBe(true);

    // Donnerstag 06:00: Rest 840,89 St. × 0,01833 = 15,41 Std.
    const thu = new Date(2026, 11, 3, 6, 0);
    const s2 = schedule([after], thu, 1.0, cal);
    expect(s2.totalStdHours).toBeCloseTo((1000 - 159.11) * 0.01833, 6);
    // Do 7,83 Std. + Fr 5,33 Std. → Rest Montag
    expect(s2.end!.getDay()).toBe(1);
    expect(formatDayTime(s2.end, thu)).toMatch(/^Mo /);
  });

  it('Abmeldung erst um 14:40 an der Stempeluhr: die 10 Minuten zählen mit', () => {
    const o = pieceOrder(1, 1000, 18.33, 0.25);
    const at = wed(14, 40);
    const cal2 = calendarUntil(cal, wed(14, 0), at);
    const s = schedule([o], wed(14, 0), 1.0, cal2);
    const p = checkoutAt([o], s, at, 1.0, cal2)[0].pieces!;
    // 40 Min. = 0,6667 Std. − 0,25 = 0,4167 / 0,01833 = 22,73
    expect(p).toBe(22.73);
    // Ohne Verlängerung wären es nur 30 Min. → 13,63
    const s1 = schedule([o], wed(14, 0), 1.0, cal);
    expect(checkoutAt([o], s1, at, 1.0, cal)[0].pieces).toBe(13.63);
  });

  it('Arbeit an einem freien Tag zählt ab Anmeldung', () => {
    const sat = (h: number, m: number) => new Date(2026, 11, 5, h, m);
    const o = manual(1, 5);
    const cal2 = calendarUntil(cal, sat(8, 0), sat(10, 0));
    const s = schedule([o], sat(8, 0), 1.0, cal2);
    // 08:00–10:00 minus Pause 09:00–09:20
    expect(checkoutAt([o], s, sat(10, 0), 1.0, cal2)[0].hours).toBe(1.66);
  });

  it('mehrere Vorgänge nacheinander: fertige komplett, laufender anteilig, spätere 0', () => {
    const a = manual(1, 0.5);
    const b = pieceOrder(2, 100, 10, 0);
    const c = manual(3, 1);
    const s = schedule([a, b, c], wed(7, 0), 1.0, cal);
    // a: 07:00–07:30, b: 1 Std. → 07:30–08:30, c: danach
    const co = checkoutAt([a, b, c], s, wed(8, 0), 1.0, cal);
    expect(co[0]).toMatchObject({ hours: 0.5, complete: true });
    expect(co[1]).toMatchObject({ pieces: 50, complete: false });
    expect(co[2]).toMatchObject({ hours: 0, complete: false });
  });
});

describe('Sammelauftrag', () => {
  it('nimmt in Scan-Reihenfolge, was bis Dienstschluss passt', () => {
    const r = collectiveProposal([0.6, 0.2, 0.3, 0.5, 0.1], wed(13, 30), wed(14, 30), 1.0, cal);
    expect(r.selected).toEqual([true, true, false, false, true]);
    expect(formatClock(r.end)).toBe('14:24');
    expect(Math.round(r.minutesLeft)).toBe(6);
  });
});

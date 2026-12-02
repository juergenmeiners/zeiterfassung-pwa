import type { Order, Settings, WeekShifts } from '../types';
import { dateKey } from './timeCalc';

const SETTINGS_KEY = 'zeiterfassung-settings';
const ORDERS_KEY = 'zeiterfassung-orders';

export const DEFAULT_SHIFTS: WeekShifts = {
  monday: { start: '06:30', end: '14:30' },
  tuesday: { start: '06:30', end: '14:30' },
  wednesday: { start: '06:30', end: '14:30' },
  thursday: { start: '06:30', end: '14:30' },
  friday: { start: '06:30', end: '12:00' },
  saturday: null,
  sunday: null,
};

export const DEFAULT_SETTINGS: Settings = {
  timeGrade: 1.2,
  breaks: [
    { start: '09:00', end: '09:20' },
    { start: '12:00', end: '12:20' },
  ],
  workplaces: [],
  shifts: DEFAULT_SHIFTS,
  recognitionMode: 'offline',
  accessCode: '',
  pushReminders: false,
};

const readJson = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const writeJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Speicher voll oder gesperrt – App funktioniert trotzdem
  }
};

/** Gespeicherte Einstellungen mit Defaults zusammenführen (ältere Versionen kennen nicht alle Felder) */
export const loadSettings = (): Settings => {
  const saved = readJson<Partial<Settings>>(SETTINGS_KEY) ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    shifts: { ...DEFAULT_SHIFTS, ...(saved.shifts ?? {}) },
    breaks: saved.breaks ?? DEFAULT_SETTINGS.breaks,
    workplaces: saved.workplaces ?? [],
  };
};

export const saveSettings = (s: Settings) => writeJson(SETTINGS_KEY, s);

export interface DayState {
  /** Tag, an dem zuletzt gespeichert wurde (yyyy-mm-dd) */
  day: string;
  orders: Order[];
  /** Anmeldezeitpunkt (ISO) oder null, wenn nicht angemeldet */
  loginAt: string | null;
}

export const loadDayState = (): DayState => {
  const saved = readJson<DayState>(ORDERS_KEY);
  if (!saved || !Array.isArray(saved.orders)) {
    return { day: dateKey(new Date()), orders: [], loginAt: null };
  }
  return saved;
};

export const saveDayState = (s: DayState) => writeJson(ORDERS_KEY, s);

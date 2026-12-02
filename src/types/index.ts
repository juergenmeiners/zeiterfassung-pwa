export interface Order {
  id: number;
  name: string;
  /** Vorgabezeit gesamt in Std. (T-Ges.); bei manuellen Einträgen die einzige Zeitangabe */
  hours: number;
  // --- Felder aus dem Fertigungsauftrag (optional, für Foto-Import / Stückrechnung) ---
  orderNo?: string;
  operationNo?: string;
  workplace?: string;
  description?: string;
  /** Auftragsmenge in Stück */
  qty?: number;
  /** Stückzeit in Std. pro 1000 Stück */
  te?: number;
  /** Rüstzeit in Std. */
  tr?: number;
  /** Rüstzeit bereits verbraucht (erster Tag abgemeldet) */
  setupDone?: boolean;
  /** Bereits abgemeldete Stück (kumuliert) */
  doneQty?: number;
  /** Bereits abgemeldete Std. (nur für manuelle Einträge ohne Stückzeit) */
  doneHours?: number;
  completed?: boolean;
  source?: 'manual' | 'photo';
}

export interface BreakPeriod {
  start: string;
  end: string;
}

export interface ShiftTime {
  start: string;
  end: string;
}

export type WeekShifts = Record<WorkDay, ShiftTime | null>;

export interface Settings {
  timeGrade: number;
  breaks: BreakPeriod[];
  /** Eigene Arbeitsplatznummern für die Vorauswahl beim Foto-Import */
  workplaces: string[];
  /** Schichtzeiten je Wochentag, null = frei */
  shifts: WeekShifts;
  recognitionMode: 'offline' | 'ai';
  /** Zugangscode für KI-Erkennung und Push-Erinnerungen */
  accessCode: string;
  /** Erinnerungen zum Ummelden zusätzlich per Push (über den Server) */
  pushReminders: boolean;
}

export interface RecognizedOperation {
  orderNo: string;
  operationNo: string;
  workplace: string;
  description: string;
  qty: number | null;
  tGes: number;
  te: number | null;
  tr: number | null;
  plausible: boolean;
  selected: boolean;
}

export interface AlarmState {
  isActive: boolean;
  type: string;
  message: string;
  time: string;
}

export interface CustomAlarm {
  id: string;
  name: string;
  time: string;
  message: string;
  activeDays: WorkDay[];
  isActive: boolean;
}

export type WorkDay = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export interface AlarmConfig {
  breakReminder?: string;
  endReminder?: string;
  maxHoursWarning?: number;
  overtimeWarning?: boolean;
  customAlarms: CustomAlarm[];
  workDays: WorkDay[];
}

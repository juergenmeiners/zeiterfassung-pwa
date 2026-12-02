import { useEffect, useRef, useState } from 'react';

export interface Reminder {
  key: string;
  at: Date;
  title: string;
  body: string;
}

const STORE_KEY = 'zeiterfassung-reminders';

interface Stored {
  signature: string;
  messageIds: string[];
}

const loadStored = (): Stored => {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '') as Stored;
  } catch {
    return { signature: '', messageIds: [] };
  }
};

/**
 * Erinnerungen zum Ummelden / Dienstschluss:
 * - In der App: Alarm mit Ton, solange die App offen ist
 * - Push (optional): über den Server geplant, kommt auch bei geschlossener App
 */
export const useReminders = (
  reminders: Reminder[],
  options: {
    onInApp: (r: Reminder) => void;
    push: boolean;
    subscription: unknown | null;
    accessCode: string;
  },
) => {
  const [pushStatus, setPushStatus] = useState<string>('');
  const onInAppRef = useRef(options.onInApp);
  onInAppRef.current = options.onInApp;

  const signature = reminders.map((r) => `${r.key}@${Math.round(r.at.getTime() / 60_000)}:${r.body}`).join('|');

  // In-App-Alarm
  useEffect(() => {
    const now = Date.now();
    const timers = reminders
      .filter((r) => r.at.getTime() > now)
      .map((r) => setTimeout(() => onInAppRef.current(r), r.at.getTime() - now));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // Push über den Server (entprellt, nur bei Änderungen)
  useEffect(() => {
    if (!options.push || !options.subscription || !options.accessCode) return;
    const stored = loadStored();
    if (stored.signature === signature) return;
    const t = setTimeout(async () => {
      const post = (r: Reminder | null, replace: string[]) =>
        fetch('/api/schedule-reminder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-access-code': options.accessCode },
          body: JSON.stringify({
            subscription: options.subscription,
            at: (r?.at ?? new Date(0)).toISOString(),
            title: r?.title ?? '',
            body: r?.body ?? '',
            replace,
          }),
        }).then(async (res) => {
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error || `Fehler ${res.status}`);
          return body.messageId as string | null;
        });
      try {
        const future = reminders.filter((r) => r.at.getTime() > Date.now());
        const ids: string[] = [];
        if (future.length === 0) {
          if (stored.messageIds.length) await post(null, stored.messageIds);
        } else {
          for (let i = 0; i < future.length; i++) {
            const id = await post(future[i], i === 0 ? stored.messageIds : []);
            if (id) ids.push(id);
          }
        }
        localStorage.setItem(STORE_KEY, JSON.stringify({ signature, messageIds: ids }));
        setPushStatus(future.length ? `Push geplant (${future.length})` : '');
      } catch (e) {
        setPushStatus(`Push nicht möglich: ${e instanceof Error ? e.message : String(e)}`);
      }
    }, 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, options.push, options.subscription, options.accessCode]);

  return { pushStatus };
};

/** Android: Wecker-App mit vorausgefüllter Uhrzeit öffnen (funktioniert nicht auf jedem Gerät) */
export const androidAlarmUrl = (at: Date, message: string): string =>
  `intent:#Intent;action=android.intent.action.SET_ALARM;` +
  `i.android.intent.extra.alarm.HOUR=${at.getHours()};` +
  `i.android.intent.extra.alarm.MINUTES=${at.getMinutes()};` +
  `S.android.intent.extra.alarm.MESSAGE=${encodeURIComponent(message)};end`;

export const isAndroid = (): boolean => /Android/i.test(navigator.userAgent);

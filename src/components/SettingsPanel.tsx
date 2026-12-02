import { Plus, Trash2 } from 'lucide-react';
import type { Settings, WorkDay } from '../types';
import { DAY_LABELS } from '../lib/timeCalc';
import DecimalInput from './DecimalInput';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
}

const WEEK: WorkDay[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const SettingsPanel = ({ settings, onChange }: Props) => {
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });

  return (
    <div className="bg-gray-50 rounded-lg p-4 mb-6 space-y-6">
      <h3 className="text-lg font-semibold">Einstellungen</h3>

      <section>
        <label className="block text-sm font-medium mb-2">Leistungsgrad</label>
        <div className="flex items-center gap-2">
          <DecimalInput
            value={Math.round(settings.timeGrade * 1000) / 10}
            digits={1}
            onChange={(v) => v && v > 0 && set({ timeGrade: v / 100 })}
            ariaLabel="Leistungsgrad in Prozent"
          />
          <span>%</span>
        </div>
      </section>

      <section>
        <label className="block text-sm font-medium mb-2">
          Meine Arbeitsplätze <span className="text-gray-500 font-normal">(für die Vorauswahl beim Foto)</span>
        </label>
        <input
          type="text"
          inputMode="numeric"
          placeholder="z. B. 10055020, 10054020"
          defaultValue={settings.workplaces.join(', ')}
          onBlur={(e) =>
            set({
              workplaces: e.target.value
                .split(/[\s,;]+/)
                .map((w) => w.trim())
                .filter(Boolean),
            })
          }
          className="w-full p-2 border rounded-lg"
        />
      </section>

      <section>
        <label className="block text-sm font-medium mb-2">Schichtzeiten (Schichtbeginn – Dienstschluss)</label>
        <div className="space-y-2">
          {WEEK.map((day) => {
            const shift = settings.shifts[day];
            return (
              <div key={day} className="flex items-center gap-2 flex-wrap">
                <label className="flex items-center gap-2 w-16">
                  <input
                    type="checkbox"
                    checked={!!shift}
                    onChange={(e) =>
                      set({
                        shifts: {
                          ...settings.shifts,
                          [day]: e.target.checked ? { start: '06:30', end: day === 'friday' ? '12:00' : '14:30' } : null,
                        },
                      })
                    }
                  />
                  {DAY_LABELS[day]}
                </label>
                {shift ? (
                  <>
                    <input
                      type="time"
                      value={shift.start}
                      onChange={(e) =>
                        set({ shifts: { ...settings.shifts, [day]: { ...shift, start: e.target.value } } })
                      }
                      className="p-2 border rounded"
                    />
                    <span>–</span>
                    <input
                      type="time"
                      value={shift.end}
                      onChange={(e) =>
                        set({ shifts: { ...settings.shifts, [day]: { ...shift, end: e.target.value } } })
                      }
                      className="p-2 border rounded"
                    />
                  </>
                ) : (
                  <span className="text-gray-400 text-sm">frei</span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <label className="block text-sm font-medium mb-2">Pausen (werden nicht mitgerechnet)</label>
        {settings.breaks.map((b, index) => (
          <div key={index} className="flex items-center gap-2 mb-2">
            <input
              type="time"
              value={b.start}
              onChange={(e) =>
                set({ breaks: settings.breaks.map((x, i) => (i === index ? { ...x, start: e.target.value } : x)) })
              }
              className="p-2 border rounded"
            />
            <span>bis</span>
            <input
              type="time"
              value={b.end}
              onChange={(e) =>
                set({ breaks: settings.breaks.map((x, i) => (i === index ? { ...x, end: e.target.value } : x)) })
              }
              className="p-2 border rounded"
            />
            <button
              onClick={() => set({ breaks: settings.breaks.filter((_, i) => i !== index) })}
              className="p-2 text-red-600 hover:bg-red-50 rounded"
              aria-label="Pause entfernen"
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <button
          onClick={() => set({ breaks: [...settings.breaks, { start: '', end: '' }] })}
          className="flex items-center gap-1 text-sm text-blue-700"
        >
          <Plus size={16} /> Pause hinzufügen
        </button>
      </section>

      <section>
        <label className="block text-sm font-medium mb-2">Foto-Erkennung</label>
        <div className="space-y-1">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={settings.recognitionMode === 'offline'}
              onChange={() => set({ recognitionMode: 'offline' })}
            />
            <span>Offline auf dem Handy (nichts verlässt das Gerät, ungenauer)</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              checked={settings.recognitionMode === 'ai'}
              onChange={() => set({ recognitionMode: 'ai' })}
            />
            <span>KI-Erkennung (genauer, Foto wird an den Server/Claude gesendet)</span>
          </label>
        </div>
      </section>

      <section>
        <label className="block text-sm font-medium mb-2">Erinnerung zum Ummelden</label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={settings.pushReminders}
            onChange={(e) => set({ pushReminders: e.target.checked })}
          />
          <span>Auch per Push aufs Handy (kommt auch bei geschlossener App)</span>
        </label>
        <p className="text-xs text-gray-500 mt-1">
          In der App klingelt es immer, solange sie offen ist. iPhone: Push nur, wenn die App auf dem Home-Bildschirm
          installiert ist.
        </p>
      </section>

      <section>
        <label className="block text-sm font-medium mb-2">Zugangscode (KI-Erkennung und Push)</label>
        <input
          type="password"
          placeholder="Zugangscode"
          value={settings.accessCode}
          onChange={(e) => set({ accessCode: e.target.value })}
          className="w-full p-2 border rounded-lg"
        />
      </section>
    </div>
  );
};

export default SettingsPanel;

# zeiterfassung-pwa

Web-App (PWA) fürs Handy: Fertigungsaufträge fotografieren, Vorgabezeiten übernehmen und ausrechnen,
wann ein Vorgang bei einem bestimmten Leistungsgrad fertig sein muss – über Pausen, Dienstschluss und
mehrere Tage hinweg. Bei Dienstschluss zeigt die App, wie viele Stück abzumelden sind.

## So rechnet die App

- **Vorgabe offen** = Rüstzeit tr (nur bis zur ersten Abmeldung) + (Menge − abgemeldete Stück) × te / 1000.
  Manuelle Einträge ohne te zählen mit ihren Stunden.
- **Arbeitszeit nötig** = Vorgabe ÷ Leistungsgrad (z. B. 115 % → ÷ 1,15).
- Gezählt wird nur Arbeitszeit: Schichtbeginn bis Dienstschluss je Wochentag, **ohne Pausen**
  (Standard 09:00–09:20 und 12:00–12:20). Wochenende/freie Tage werden übersprungen.
- Vorgänge laufen der Reihe nach (Reihenfolge in der Liste).
- **Stück abmelden** = (gearbeitete Zeit × Leistungsgrad − offene Rüstzeit) ÷ (te / 1000), auf
  2 Nachkommastellen **abgerundet**. Gerechnet wird bis zur echten Abmeldezeit – wer erst um 14:40 an
  der Stempeluhr ist, bekommt die 10 Minuten mitgezählt.
- „Fertig um“ / „Ummelden um“ wird auf die volle Minute **aufgerundet**.
- **Sammelauftrag**: Die App nimmt in Scan-Reihenfolge die Vorgänge, die bis Dienstschluss komplett
  fertig werden, und sagt, wann abzumelden ist.

Die Rechnung steckt in `src/lib/timeCalc.ts` und ist mit `npm test` geprüft.

## Foto-Erkennung

Umschaltbar in den Einstellungen:

| | Offline (Standard) | KI |
|---|---|---|
| Wo | im Browser auf dem Handy (Tesseract) | Server → Claude |
| Datenschutz | Foto verlässt das Handy nicht | Foto geht an Anthropic – **mit dem Betrieb klären** („Zum internen Gebrauch“) |
| Genauigkeit | mäßig, Zahlen müssen öfter geprüft werden | deutlich besser |
| Kosten | keine | pro Foto wenige Cent (Modell `claude-opus-5-5`) |

Beide Wege prüfen jede Zeile mit **T-Ges. = tr + Menge × te / 1000** (Toleranz 0,015, weil das
Formular teils abschneidet). Unplausible Zeilen werden markiert und nicht vorausgewählt; die
Offline-Erkennung versucht typische Lesefehler (fehlendes Komma, Trennstrich als Ziffer) über
diese Formel zu reparieren.

## Einrichtung (Vercel)

Umgebungsvariablen:

| Variable | Wofür |
|---|---|
| `ORDER_ACCESS_CODE` | Zugangscode für KI-Erkennung und Push. Ohne ihn sind beide Endpunkte gesperrt. In der App unter Einstellungen eintragen. |
| `ANTHROPIC_API_KEY` | KI-Erkennung |
| `ORDER_DAILY_LIMIT` | optional, Fotos pro Tag (Standard 200; nur grob, je Server-Instanz) |
| `ORDER_MODEL` | optional anderes Claude-Modell |
| `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Push-Erinnerungen über [Upstash QStash](https://upstash.com) (kostenloser Tarif reicht) |
| `APP_URL` | öffentliche Adresse der App, z. B. `https://meine-app.vercel.app` (sonst die Vercel-Produktions-URL) |
| `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Web-Push (wie bisher) |

**Kostenbremse:** In der Anthropic-Konsole ein monatliches Ausgabenlimit setzen. Das Tageslimit im
Code ist nur ein grober Schutz.

## Erinnerungen

- In der App klingelt es zur Ummelde-Zeit und zum Dienstschluss, solange sie offen ist.
- Push (Einstellungen → „Auch per Push“) kommt auch bei geschlossener App. iPhone: nur, wenn die App
  über „Zum Home-Bildschirm“ installiert ist (iOS 16.4+).
- Android: Button „Wecker stellen“ öffnet die Wecker-App mit vorausgefüllter Uhrzeit. Ob das klappt,
  hängt vom Handy ab – bitte einmal ausprobieren.

## Entwicklung

```bash
npm install
npm run dev     # kopiert vorher die OCR-Dateien nach public/ocr
npm test
npm run build
```

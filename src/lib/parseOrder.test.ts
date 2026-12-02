import { describe, expect, it } from 'vitest';
import { isPlausible, parseOrderText, toRecognized } from './parseOrder';

// So ungefähr liefert die Texterkennung die beiden Beispielfotos
const FOTO1 = `
Fertigungsauftrag ARBEITSPLAN
Original Folge 0 Stammfolge :
Erstellungsdatum: Werk Arbeitsplatz Vorg. Menge T-Ges. te tr Ende
F.Auftrags-Nr. ST STD H/1.000 H
1000 | 10055020 | 10| 1| 0,49| 245| 0,25|23.11.26
13462755 CNC Fräsen Plattensatz
LS45128277
bestehend aus
1000 10054020 20 1 0,46 215 0,25 23.11.26
Kanten anfahren Plattensatz LS45128278
1000 10055020 30 1 0,75 500 0,25 23.11.26
Schubkasten fertigen
LS45128279
Werk Arbeitsplatz Vorg. Menge T-Ges. te tr Ende
1000 10053020 40 1 1 750 0,25 07.12.26
Korpus kompl. montieren
`;

const FOTO2 = `
ARBEITSPLAN
Folge 0 Stammfolge :
Werk Arbeitsplatz Vorg. Menge T-Ges. te tr Ende
F.Auftrags-Nr. 1000 10055020 10 140 2,81 18,33 0,25 30.11.26
3386771
CNC FRÄSEN FRONTBLENDE
1000 10054020 20 140 0,69 3,14 0,25 07.12.26
KANTEN ANFAHREN LS44805023
FRONTBLENDE
1000 10054020 30 140 0,67 3,06 0,25 14.12.26
HOLZDÜBEL SETZEN AN
1000 10054020 40 140 0 0 0 14.12.26
AUFTRAG FERTIGMELDEN AM
`;

describe('parseOrderText', () => {
  it('Foto 1: 4 Vorgänge, alle plausibel, Auftragsnummer erkannt', () => {
    const r = parseOrderText(FOTO1);
    expect(r.orderNo).toBe('13462755');
    expect(r.operations.map((o) => [o.workplace, o.operationNo, o.tGes])).toEqual([
      ['10055020', '10', 0.49],
      ['10054020', '20', 0.46],
      ['10055020', '30', 0.75],
      ['10053020', '40', 1],
    ]);
    expect(r.operations.every(isPlausible)).toBe(true);
    expect(r.operations[0].description).toBe('CNC Fräsen Plattensatz');
    expect(r.operations[1].description).toBe('Kanten anfahren Plattensatz');
  });

  it('Foto 2: Vorg. 40 (0 Std.) wird ignoriert, abgeschnittene T-Ges. sind plausibel', () => {
    const r = parseOrderText(FOTO2);
    const rec = toRecognized(r.operations, ['10054020']);
    expect(rec.map((o) => o.operationNo)).toEqual(['10', '20', '30']);
    expect(rec.every((o) => o.plausible)).toBe(true);
    // Vorauswahl nach Arbeitsplatz
    expect(rec.map((o) => o.selected)).toEqual([false, true, true]);
    expect(rec[0]).toMatchObject({ qty: 140, te: 18.33, tr: 0.25, tGes: 2.81 });
  });

  it('falsch gelesene Zahl wird als unplausibel markiert und nicht vorausgewählt', () => {
    const rec = toRecognized(
      [{ workplace: '10055020', operationNo: '10', qty: 1, tGes: 0.46, te: 245, tr: 0.25 }],
      ['10055020'],
    );
    expect(rec[0]).toMatchObject({ plausible: false, selected: false });
  });
});

// Echte Ausgabe von Tesseract (deu) für die beiden Beispielfotos – mit allen Lesefehlern
import { readFileSync } from 'node:fs';
const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8');

describe('echte OCR-Ausgabe', () => {
  it('Foto 1: Lesefehler werden über die Plausibilität repariert', () => {
    const r = parseOrderText(fixture('ocr-foto1.txt'));
    expect(r.orderNo).toBe('13462755');
    const rec = toRecognized(r.operations, ['10055020']);
    expect(rec.map((o) => [o.operationNo, o.tGes, o.plausible])).toEqual([
      ['10', 0.49, true], // „0049 | 2245“ → 0,49 / 245
      ['20', 0.46, true], // Menge fehlt → aus den anderen Zeilen
      ['30', 0.75, false], // Menge und T-Ges. verschmolzen → gerechnet, zur Prüfung markiert
      ['40', 1, true],
    ]);
    // Arbeitsplatz von Vorg. 10 falsch gelesen (40058020) → nicht vorausgewählt
    expect(rec[0].workplace).toBe('40058020');
    expect(rec.map((o) => o.selected)).toEqual([false, false, false, false]);
  });

  it('Foto 2: fehlende Kommas und Trennstriche werden repariert', () => {
    const r = parseOrderText(fixture('ocr-foto2.txt'));
    const rec = toRecognized(r.operations, ['10054020']);
    expect(rec.map((o) => [o.operationNo, o.qty, o.tGes, o.te, o.tr, o.plausible])).toEqual([
      ['10', 140, 2.81, 18.33, 0.25, true],
      ['20', 140, 0.69, 3.14, 0.25, true],
      ['30', 140, 0.67, 3.06, 0.25, true],
    ]);
    expect(rec.map((o) => o.selected)).toEqual([false, true, true]);
  });
});

describe('Bezeichnungen aus echter OCR-Ausgabe', () => {
  it('nimmt die fett gedruckte Überschrift, nicht die linke Formularspalte', () => {
    expect(parseOrderText(fixture('ocr-foto1.txt')).operations.map((o) => o.description)).toEqual([
      'CNC Fräsen Plattensatz',
      '', // Überschrift hat die Texterkennung nicht gelesen → lieber leer als falsch
      '',
      'Korpus kompl. montieren NT',
    ]);
    expect(parseOrderText(fixture('ocr-foto2.txt')).operations.slice(0, 3).map((o) => o.description)).toEqual([
      'CNC FRÄSEN FRONTBLENDE',
      'KANTEN ANFAHREN',
      'HOLZDÜBEL SETZEN AN WA',
    ]);
  });
});

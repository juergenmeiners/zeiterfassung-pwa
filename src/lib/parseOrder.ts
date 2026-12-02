import type { RecognizedOperation } from '../types';

/** Rohdaten eines Vorgangs, wie sie aus OCR oder KI kommen */
export interface RawOperation {
  orderNo?: string | null;
  operationNo: string;
  workplace: string;
  description?: string | null;
  qty?: number | null;
  tGes: number;
  te?: number | null;
  tr?: number | null;
  /** Werte teilweise gerechnet statt gelesen → muss geprüft werden */
  uncertain?: boolean;
}

/** Toleranz: Das Formular schneidet T-Ges. teils ab statt zu runden (2,816 → 2,81) */
export const PLAUSIBILITY_TOLERANCE = 0.015;

/** T-Ges. = tr + Menge × te / 1000 ? Ohne Menge/te kann nicht geprüft werden → unplausibel */
export const isPlausible = (op: RawOperation): boolean => {
  if (op.qty == null || op.te == null || op.tr == null) return false;
  if (!(op.tGes > 0)) return false;
  const expected = op.tr + (op.qty * op.te) / 1000;
  return Math.abs(op.tGes - expected) <= PLAUSIBILITY_TOLERANCE + 1e-9;
};

/** Ergebnis für die Auswahl-Tabelle: eigene Arbeitsplätze vorausgewählt, Unplausibles nicht */
export const toRecognized = (
  ops: RawOperation[],
  workplaces: string[],
  fallbackOrderNo = '',
): RecognizedOperation[] =>
  ops
    .filter((op) => op.tGes > 0) // „Auftrag fertigmelden am Terminal“ hat 0 Std.
    .map((op) => {
      const plausible = !op.uncertain && isPlausible(op);
      const own = workplaces.length === 0 || workplaces.includes(op.workplace);
      return {
        orderNo: op.orderNo || fallbackOrderNo,
        operationNo: op.operationNo,
        workplace: op.workplace,
        description: (op.description ?? '').trim(),
        qty: op.qty ?? null,
        tGes: op.tGes,
        te: op.te ?? null,
        tr: op.tr ?? null,
        plausible,
        selected: own && plausible,
      };
    });

const num = (s: string): number => Number(s.replace(',', '.'));

/**
 * Zeilenanfang eines Vorgangs: Werk (4–5 Ziffern, OCR hängt gern eine an), Arbeitsplatz (8),
 * Vorgang (1–4). Danach folgen Menge, T-Ges., te, tr und das Ende-Datum.
 */
const ROW_HEAD = /\b(\d{4,5})\s+(\d{8})\s+(\d{1,4})\b(.*)$/;
const TRAILING_DATE = /(\d{2})[.\s,](\d{2})[.\s,]?(\d{2,4})\s*$/;

const isNoise = (line: string): boolean =>
  /Werk|Arbeitsplatz|Vorg\.?|Menge|T-?Ges|H\/1\.?000/i.test(line) ||
  /^\W*$/.test(line) ||
  /^LS\d+$/i.test(line) ||
  // Stücklisten-Zeilen („Boden 828013906 grau 1176x500…1 Stück“)
  /St[üu]ck\b|\d+\s*x\s*\d+|\d{9}/i.test(line);

/** Beschriftungen der linken Formularspalte, die die Texterkennung in die Zeile mischt */
const LEFT_LABELS =
  /(?:Qualit[äa]ts-?Pr[üu]fung|[\w.]*Auftrags-?\s*(?:Nr|Ersteller)[\w.!_]*|s-Ersteller_*|Lager\s+\w+\s*\(LVS\)|Lagerplatz\S*|Kd\.-Best\.Nr\.?)/gi;

const cleanDescription = (line: string): string => {
  const words = line
    .replace(/\bLS\d+\b/gi, '')
    .replace(LEFT_LABELS, ' ')
    .replace(/^[^A-Za-zÄÖÜäöü]+/, '')
    .split(' ')
    .filter(Boolean);
  // Kurze Störzeichen am Ende („Il“, „7“, „_—“) abschneiden
  while (words.length && /^(?:[^A-Za-zÄÖÜäöü]+|[A-Za-z][a-z]?|[a-z]{1,2})$/.test(words[words.length - 1])) words.pop();
  return words.join(' ');
};

/** Typische OCR-Fehler bei Tabellen: Trennstriche als |, l, I, ı, ] gelesen */
const cleanLine = (l: string): string =>
  l
    .replace(/(\d)[lIı!|\]\[}{/](?=\s|$|\d)/g, '$1 ')
    .replace(/[|[\]{}!/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Mögliche Lesarten eines Zahl-Tokens mit „Kosten“ (0 = wie gelesen) */
const variants = (tok: string): Array<{ v: number; cost: number }> => {
  const out = new Map<number, number>();
  const add = (s: string, cost: number) => {
    if (!s || !/^\d+([.,]\d+)?$/.test(s)) return;
    const v = num(s);
    if (!Number.isFinite(v)) return;
    if (!out.has(v) || (out.get(v) as number) > cost) out.set(v, cost);
  };
  const withDecimals = (s: string, base: number) => {
    add(s, base);
    if (!/[.,]/.test(s)) for (let i = 1; i < s.length; i++) add(`${s.slice(0, i)}.${s.slice(i)}`, base + 1);
  };
  withDecimals(tok, 0);
  if (tok.length >= 2) {
    withDecimals(tok.slice(1), 1); // vorne eine Ziffer zu viel (Trennstrich als 1/2 gelesen)
    // hinten eine Ziffer zu viel – nur ohne Komma (Nachkommastellen werden zuverlässig gelesen)
    if (!/[.,]/.test(tok)) withDecimals(tok.slice(0, -1), 1);
  }
  return [...out].map(([v, cost]) => ({ v, cost }));
};

interface RowValues {
  qty: number;
  tGes: number;
  te: number;
  tr: number;
}

/** Lesart suchen, bei der T-Ges. = tr + Menge × te / 1000 aufgeht (wenigste Korrekturen) */
const repairRow = (tokens: string[], fixedQty?: number): { values: RowValues; ok: boolean } | null => {
  if (tokens.length !== 4) return null;
  const [qtyTok, tGesTok, teTok, trTok] = tokens;
  const qtys = fixedQty != null ? [{ v: fixedQty, cost: 0 }] : variants(qtyTok).filter((x) => Number.isInteger(x.v) && x.v >= 1);
  let best: { values: RowValues; cost: number } | null = null;
  for (const q of qtys)
    for (const g of variants(tGesTok))
      for (const e of variants(teTok))
        for (const r of variants(trTok)) {
          if (r.v > 10 || g.v <= 0 || e.v <= 0) continue;
          const values = { qty: q.v, tGes: g.v, te: e.v, tr: r.v };
          if (!isPlausible(values as RawOperation)) continue;
          const cost = q.cost + g.cost + e.cost + r.cost;
          if (!best || cost < best.cost) best = { values, cost };
        }
  if (best) return { values: best.values, ok: true };
  return { values: { qty: num(qtyTok), tGes: num(tGesTok), te: num(teTok), tr: num(trTok) }, ok: false };
};

/** Text aus der Offline-Texterkennung in Vorgänge zerlegen */
export const parseOrderText = (text: string): { orderNo: string; operations: RawOperation[] } => {
  const lines = text
    .split(/\r?\n/)
    .map(cleanLine)
    .filter(Boolean);

  interface Row {
    workplace: string;
    operationNo: string;
    tokens: string[];
    description: string;
  }
  const rows: Row[] = [];
  lines.forEach((line, i) => {
    const m = line.match(ROW_HEAD);
    if (!m) return;
    const [, , workplace, operationNo, rest] = m;
    const tokens = rest.replace(TRAILING_DATE, '').match(/\d+(?:[.,]\d+)?/g) ?? [];
    // Bezeichnung: erste Zeile danach mit genug echten Wörtern (linke Formularspalte rausfiltern)
    let description = '';
    for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
      if (ROW_HEAD.test(lines[j])) break;
      const cand = cleanDescription(lines[j]);
      if (isNoise(cand)) continue;
      const letters = (cand.match(/[A-Za-zÄÖÜäöüß]{4,}/g) ?? []).join('').length;
      if (letters >= 10) {
        description = cand;
        break;
      }
    }
    rows.push({ workplace, operationNo, tokens, description });
  });

  // Erster Durchgang: jede Zeile für sich reparieren
  const first = rows.map((r) => repairRow(r.tokens));
  // Menge ist im Auftrag meist überall gleich → häufigste plausible Menge für den 2. Versuch
  const qtyCount = new Map<number, number>();
  first.forEach((f) => f?.ok && qtyCount.set(f.values.qty, (qtyCount.get(f.values.qty) ?? 0) + 1));
  const commonQty = [...qtyCount].sort((a, b) => b[1] - a[1])[0]?.[0];

  const operations: RawOperation[] = rows.map((r, idx) => {
    let res = first[idx];
    let uncertain = false;
    // Abweichende Menge nur akzeptieren, wenn es mit der üblichen Menge nicht genauso gut passt
    if (res?.ok && commonQty != null && res.values.qty !== commonQty) {
      const alt = repairRow(r.tokens, commonQty);
      if (alt?.ok) res = alt;
    }
    if ((!res || !res.ok) && commonQty != null) {
      // Menge gar nicht gelesen (3 Zahlen) → mit der üblichen Menge ergänzen
      const toks = r.tokens.length === 3 ? [String(commonQty), ...r.tokens] : r.tokens;
      const retry = repairRow(toks, commonQty);
      if (retry?.ok) res = retry;
      else if (r.tokens.length === 3) {
        // Menge mit T-Ges. verschmolzen: te und tr übernehmen, T-Ges. rechnen (zur Prüfung markiert)
        const [, teTok, trTok] = r.tokens;
        const te = num(teTok);
        const tr = num(trTok);
        res = { values: { qty: commonQty, te, tr, tGes: Math.floor((tr + (commonQty * te) / 1000) * 100) / 100 }, ok: false };
        uncertain = true;
      }
    }
    const v = res?.values;
    const zero = r.tokens.length >= 2 && r.tokens.slice(1).every((t) => num(t) === 0);
    return {
      workplace: r.workplace,
      operationNo: r.operationNo,
      description: r.description,
      qty: v?.qty ?? null,
      tGes: zero ? 0 : v?.tGes ?? 0,
      te: v?.te ?? null,
      tr: v?.tr ?? null,
      uncertain: uncertain || !res?.ok,
    };
  });

  const workplaces = new Set(operations.map((o) => o.workplace));
  const labelled = text.match(/Auftrags-?\s*Nr\.?[^\d]{0,40}(\d{8})/i);
  let orderNo = labelled && !workplaces.has(labelled[1]) ? labelled[1] : '';
  if (!orderNo) {
    const candidates = text.match(/\b\d{8}\b/g) ?? [];
    orderNo = candidates.find((c) => !workplaces.has(c) && !/^1000\d{4}$/.test(c)) ?? '';
  }
  return { orderNo, operations: operations.map((o) => ({ ...o, orderNo })) };
};

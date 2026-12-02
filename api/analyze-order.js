import Anthropic from '@anthropic-ai/sdk';
import { timingSafeEqual } from 'node:crypto';

/**
 * Fertigungsauftrag per Foto auslesen (KI-Erkennung).
 *
 * POST { image: <base64 ohne data:-Präfix>, mediaType: 'image/jpeg' }
 * Header: x-access-code: <ORDER_ACCESS_CODE>
 *
 * Umgebungsvariablen:
 *   ANTHROPIC_API_KEY   – API-Schlüssel
 *   ORDER_ACCESS_CODE   – gemeinsamer Zugangscode (ohne ihn ist der Endpunkt gesperrt)
 *   ORDER_DAILY_LIMIT   – max. Fotos pro Tag (Standard 200). Nur grob: Serverless-Instanzen
 *                         teilen keinen Speicher. Die echte Kostenbremse ist das Ausgabenlimit
 *                         in der Anthropic-Konsole.
 *   ORDER_MODEL         – optional anderes Modell (Standard claude-opus-5-5)
 */

const MODEL = process.env.ORDER_MODEL || 'claude-opus-5-5';
const DAILY_LIMIT = Number(process.env.ORDER_DAILY_LIMIT || 200);
const usage = { day: '', count: 0 };

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['orderNo', 'operations'],
  properties: {
    orderNo: { type: 'string', description: 'F.Auftrags-Nr. (8 Ziffern), leer wenn nicht lesbar' },
    operations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['operationNo', 'workplace', 'description', 'qty', 'tGes', 'te', 'tr'],
        properties: {
          operationNo: { type: 'string', description: 'Spalte Vorg.' },
          workplace: { type: 'string', description: 'Spalte Arbeitsplatz (8 Ziffern)' },
          description: { type: 'string', description: 'Fett gedruckte Überschrift des Vorgangs' },
          qty: { type: 'number', description: 'Spalte Menge ST' },
          tGes: { type: 'number', description: 'Spalte T-Ges. (STD bzw. H)' },
          te: { type: 'number', description: 'Spalte te H/1.000' },
          tr: { type: 'number', description: 'Spalte tr H' },
        },
      },
    },
  },
};

const PROMPT = `Das Foto zeigt einen Fertigungsauftrag mit Arbeitsplan. Lies jeden Vorgang aus der Tabelle
(Werk | Arbeitsplatz | Vorg. | Menge ST | T-Ges. | te H/1.000 | tr H | Ende) und die F.Auftrags-Nr.
Dezimalzahlen stehen mit Komma (0,49 = 0.49). Gib Zahlen genau so zurück, wie sie gedruckt sind –
nichts runden, nichts ausrechnen. Ist eine Zahl unlesbar, gib -1 zurück. Nimm auch Vorgänge mit 0 Std. auf.`;

const codeMatches = (given, expected) => {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(String(expected ?? ''));
  return a.length === b.length && b.length > 0 && timingSafeEqual(a, b);
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!process.env.ORDER_ACCESS_CODE || !codeMatches(req.headers['x-access-code'], process.env.ORDER_ACCESS_CODE)) {
    return res.status(401).json({ error: 'Zugangscode fehlt oder ist falsch' });
  }

  const today = new Date().toISOString().slice(0, 10);
  if (usage.day !== today) {
    usage.day = today;
    usage.count = 0;
  }
  if (usage.count >= DAILY_LIMIT) {
    return res.status(429).json({ error: 'Tageslimit für Foto-Erkennung erreicht' });
  }

  const { image, mediaType = 'image/jpeg' } = req.body || {};
  if (typeof image !== 'string' || image.length < 100) {
    return res.status(400).json({ error: 'Kein Bild übergeben' });
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) {
    return res.status(400).json({ error: 'Bildformat nicht unterstützt' });
  }
  usage.count++;

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: SCHEMA },
      },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });

    if (response.stop_reason === 'refusal') {
      return res.status(422).json({ error: 'Das Foto konnte nicht ausgewertet werden' });
    }
    const text = response.content.find((b) => b.type === 'text')?.text;
    if (!text) return res.status(502).json({ error: 'Keine Antwort erhalten' });

    const data = JSON.parse(text);
    // -1 = unlesbar → null, damit die App die Zeile zur Prüfung markiert
    const clean = (v) => (typeof v === 'number' && v >= 0 ? v : null);
    return res.json({
      orderNo: data.orderNo || '',
      operations: (data.operations || []).map((op) => ({
        ...op,
        qty: clean(op.qty),
        tGes: clean(op.tGes),
        te: clean(op.te),
        tr: clean(op.tr),
      })),
    });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) {
      return res.status(429).json({ error: 'KI gerade ausgelastet, bitte gleich nochmal' });
    }
    if (error instanceof Anthropic.AuthenticationError) {
      console.error('analyze-order: API-Schlüssel ungültig');
      return res.status(500).json({ error: 'Server nicht richtig eingerichtet' });
    }
    console.error('analyze-order failed:', error);
    return res.status(500).json({ error: 'Auswertung fehlgeschlagen' });
  }
}

import { Receiver } from '@upstash/qstash';
import webpush from 'web-push';
import { publicOrigin } from './_access.js';

/**
 * Wird von QStash zur geplanten Zeit aufgerufen und schickt die Push-Nachricht.
 * Nur Aufrufe mit gültiger QStash-Signatur werden angenommen.
 *
 * Umgebungsvariablen: QSTASH_CURRENT_SIGNING_KEY, QSTASH_NEXT_SIGNING_KEY,
 * VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
 */
export const config = { api: { bodyParser: false } };

const readRawBody = (req) =>
  new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const raw = await readRawBody(req);
  const receiver = new Receiver({
    currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY,
    devMode: false,
  });
  try {
    await receiver.verify({
      signature: String(req.headers['upstash-signature'] || ''),
      body: raw,
      url: `${publicOrigin()}/api/send-push`,
    });
  } catch {
    return res.status(401).json({ error: 'Ungültige Signatur' });
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: 'Ungültiger Inhalt' });
  }

  webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  try {
    await webpush.sendNotification(
      payload.subscription,
      JSON.stringify({ title: payload.title, body: payload.body, data: { type: 'UMMELDEN' } }),
      { TTL: 60 * 30, urgency: 'high' },
    );
    return res.json({ sent: true });
  } catch (error) {
    // 404/410: Handy hat das Abo beendet → nicht erneut versuchen
    if (error?.statusCode === 404 || error?.statusCode === 410) return res.json({ sent: false, gone: true });
    console.error('send-push failed:', error);
    return res.status(500).json({ error: 'Push fehlgeschlagen' });
  }
}

import { Client } from '@upstash/qstash';
import { hasAccess, publicOrigin } from './_access.js';

/**
 * Push-Erinnerung zu einer Uhrzeit planen (z. B. „Ummelden um 10:34“).
 * QStash ruft zur gewünschten Minute /api/send-push auf – auch wenn die App zu ist.
 *
 * POST { subscription, at: ISO-Zeit, title, body, replace?: messageId[] }
 * Antwort { messageId }
 *
 * Umgebungsvariablen: QSTASH_TOKEN, ORDER_ACCESS_CODE, APP_URL (oder Vercel-Produktions-URL)
 */
const MAX_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!hasAccess(req)) return res.status(401).json({ error: 'Zugangscode fehlt oder ist falsch' });
  if (!process.env.QSTASH_TOKEN || !publicOrigin()) {
    return res.status(501).json({ error: 'Push-Erinnerungen sind auf dem Server nicht eingerichtet' });
  }

  const { subscription, at, title, body, replace = [] } = req.body || {};
  const when = new Date(at).getTime();
  if (!subscription?.endpoint || !Number.isFinite(when)) {
    return res.status(400).json({ error: 'subscription und at sind nötig' });
  }

  const client = new Client({ token: process.env.QSTASH_TOKEN });
  try {
    // Alte Erinnerungen (geänderte Zeit) zurückziehen
    const ids = (Array.isArray(replace) ? replace : []).filter((id) => typeof id === 'string').slice(0, 20);
    if (ids.length) await client.messages.cancel(ids).catch(() => undefined);

    if (when <= Date.now() || when - Date.now() > MAX_AHEAD_MS) {
      return res.json({ messageId: null });
    }
    const result = await client.publishJSON({
      url: `${publicOrigin()}/api/send-push`,
      body: {
        subscription,
        title: String(title || 'Zeiterfassung').slice(0, 100),
        body: String(body || '').slice(0, 300),
      },
      notBefore: Math.floor(when / 1000),
      retries: 2,
    });
    return res.json({ messageId: result.messageId });
  } catch (error) {
    console.error('schedule-reminder failed:', error);
    return res.status(502).json({ error: 'Erinnerung konnte nicht geplant werden' });
  }
}

import { timingSafeEqual } from 'node:crypto';

/** Zugangscode prüfen (gemeinsam für KI-Erkennung und Push-Erinnerungen) */
export const hasAccess = (req) => {
  const expected = process.env.ORDER_ACCESS_CODE;
  if (!expected) return false;
  const a = Buffer.from(String(req.headers['x-access-code'] ?? ''));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Öffentliche Adresse der App, an die QStash die Erinnerung zurückschickt */
export const publicOrigin = () =>
  process.env.APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');

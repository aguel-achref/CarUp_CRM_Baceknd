import 'dotenv/config';

export const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Qatar';

// Current wall-clock time in the business timezone, as 'YYYY-MM-DD HH:MM:SS'
export function nowLocal(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: APP_TIMEZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export const todayLocal = () => nowLocal().slice(0, 10);

// Accepts '2026-12-21T10:30', '2026-12-21 10:30' or with seconds -> 'YYYY-MM-DD HH:MM:SS', or null if invalid
export function normalizeDateTime(value) {
  if (typeof value !== 'string') return null;
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '00'] = m;
  const dt = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
  const valid = dt.getUTCFullYear() === +y && dt.getUTCMonth() === +mo - 1 && dt.getUTCDate() === +d
    && +h <= 23 && +mi <= 59 && +s <= 59;
  return valid ? `${y}-${mo}-${d} ${h}:${mi}:${s}` : null;
}

// Compares two local 'YYYY-MM-DD HH:MM:SS' strings safely
const toMs = (local) => Date.parse(`${local.replace(' ', 'T')}Z`);

export function isPast(local, graceMinutes = 5) {
  return toMs(local) < toMs(nowLocal()) - graceMinutes * 60000;
}
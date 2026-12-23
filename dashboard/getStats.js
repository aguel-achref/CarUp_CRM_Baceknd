import { pool } from '../utils/db.js';
import { nowLocal, todayLocal } from '../utils/timeUtils.js';

const DAY_MS = 86400000;
const msOf = (iso) => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (iso, n) => isoOf(msOf(iso) + n * DAY_MS);

function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = msOf(s);
  return !Number.isNaN(ms) && isoOf(ms) === s;
}

const num = (v) => Number(v) || 0;
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

// Events that HAPPENED inside the period (contacts made, cars booked, deals closed...)
async function getActivity(userId, from, to) {
  const [[row]] = await pool.query(
    `SELECT
       SUM(contact_date BETWEEN ? AND ?) AS contacts,
       SUM(arrived_date BETWEEN ? AND ?) AS arrived,
       SUM(booking_date BETWEEN ? AND ?) AS bookings,
       SUM(closing_date BETWEEN ? AND ?) AS deals,
       SUM(CASE WHEN closing_date BETWEEN ? AND ? THEN deal_value END) AS revenue
     FROM customers WHERE user_id = ?`,
    [from, to, from, to, from, to, from, to, from, to, userId]
  );
  return {
    contacts: num(row.contacts),
    arrived: num(row.arrived),
    bookings: num(row.bookings),
    deals: num(row.deals),
    revenue: num(row.revenue),
  };
}

// Customers first contacted in the period, and how far they got in the pipeline
async function getFunnel(userId, from, to) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS contacts,
            SUM(arrived_date IS NOT NULL) AS arrived,
            SUM(booking_date IS NOT NULL) AS booked,
            SUM(closing_date IS NOT NULL) AS closed
     FROM customers WHERE user_id = ? AND contact_date BETWEEN ? AND ?`,
    [userId, from, to]
  );
  const funnel = {
    contacts: num(row.contacts),
    arrived: num(row.arrived),
    booked: num(row.booked),
    closed: num(row.closed),
  };
  return { ...funnel, conversion_rate: pct(funnel.closed, funnel.contacts) };
}

// column comes from our own whitelist below, never from the request
async function getBreakdown(userId, column, from, to) {
  const [rows] = await pool.query(
    `SELECT label, SUM(contact_date BETWEEN ? AND ?) AS contacts, SUM(closing_date BETWEEN ? AND ?) AS deals
     FROM (
       SELECT COALESCE(NULLIF(TRIM(${column}), ''), 'Unknown') AS label, contact_date, closing_date
       FROM customers WHERE user_id = ?
     ) t
     GROUP BY label
     HAVING contacts > 0 OR deals > 0
     ORDER BY deals DESC, contacts DESC
     LIMIT 8`,
    [from, to, from, to, userId]
  );
  return rows.map((r) => ({ label: r.label, contacts: num(r.contacts), deals: num(r.deals) }));
}

function lastMonths(n, today) {
  const [y, m] = today.split('-').map(Number);
  const list = [];
  for (let i = n - 1; i >= 0; i--) {
    list.push(new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
  }
  return list;
}

async function getMonthly(userId, months, today) {
  const list = lastMonths(months, today);
  const [y, m] = today.split('-').map(Number);
  const from = `${list[0]}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

  const monthly = (column, extra = '') =>
    pool.query(
      `SELECT DATE_FORMAT(${column}, '%Y-%m') AS ym, COUNT(*) AS n ${extra}
       FROM customers WHERE user_id = ? AND ${column} BETWEEN ? AND ? GROUP BY ym`,
      [userId, from, to]
    );

  const [[contacts], [bookings], [deals]] = await Promise.all([
    monthly('contact_date'),
    monthly('booking_date'),
    monthly('closing_date', ', COALESCE(SUM(deal_value), 0) AS revenue'),
  ]);

  const byMonth = (rows) => new Map(rows.map((r) => [r.ym, r]));
  const c = byMonth(contacts);
  const b = byMonth(bookings);
  const d = byMonth(deals);

  return list.map((month) => ({
    month,
    contacts: num(c.get(month)?.n),
    bookings: num(b.get(month)?.n),
    deals: num(d.get(month)?.n),
    revenue: num(d.get(month)?.revenue),
  }));
}

async function getFollowUpCounts(userId, today) {
  const [[row]] = await pool.query(
    `SELECT SUM(DATE(scheduled_at) = ?) AS today,
            SUM(scheduled_at < ?) AS overdue,
            SUM(scheduled_at >= ? AND DATE(scheduled_at) <= ?) AS next_7_days
     FROM follow_ups WHERE user_id = ? AND status = 'pending'`,
    [today, nowLocal(), nowLocal(), addDays(today, 7), userId]
  );
  return { today: num(row.today), overdue: num(row.overdue), next_7_days: num(row.next_7_days) };
}

// Open customers with NOTHING scheduled: exactly the ones that get forgotten
async function getNeedsFollowUp(userId) {
  const openAndUnscheduled = `
    FROM customers c
    WHERE c.user_id = ?
      AND c.closing_date IS NULL
      AND c.status NOT IN ('closed', 'delivered', 'lost')
      AND NOT EXISTS (SELECT 1 FROM follow_ups f WHERE f.customer_id = c.id AND f.status = 'pending')`;

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${openAndUnscheduled}`, [userId]);
  const [rows] = await pool.query(
    `SELECT c.id, c.customer_name, c.mobile, c.car_model, c.status, c.contact_date
     ${openAndUnscheduled}
     ORDER BY c.contact_date DESC, c.id DESC LIMIT 10`,
    [userId]
  );
  return { total: num(total), customers: rows };
}

async function getUpcomingDeliveries(userId, today) {
  const [rows] = await pool.query(
    `SELECT id, customer_name, car_model, status, est_delivery_date
     FROM customers
     WHERE user_id = ? AND est_delivery_date BETWEEN ? AND ?
       AND status NOT IN ('delivered', 'lost')
     ORDER BY est_delivery_date, id LIMIT 10`,
    [userId, today, addDays(today, 14)]
  );
  return rows;
}

// GET /api/dashboard?from=2026-12-01&to=2026-12-31&months=6   (default period: this month so far)
export default async function getDashboard(req, res) {
  const today = todayLocal();
  const from = req.query.from || `${today.slice(0, 8)}01`;
  const to = req.query.to || today;

  if (!isValidDate(from) || !isValidDate(to)) {
    return res.status(400).json({ message: 'from and to must be dates like 2026-12-31' });
  }
  if (from > to) return res.status(400).json({ message: 'from must be before to' });

  const days = Math.round((msOf(to) - msOf(from)) / DAY_MS) + 1;
  if (days > 1830) return res.status(400).json({ message: 'The period cannot be longer than 5 years' });

  const months = Math.min(Math.max(parseInt(req.query.months) || 6, 1), 24);
  const previousTo = addDays(from, -1);
  const previousFrom = addDays(previousTo, -(days - 1));
  const userId = req.user.id;

  try {
    const [
      activity, previousActivity, funnel, [[avg]], monthly,
      byCarModel, bySource, followUps, needsFollowUp, upcomingDeliveries,
    ] = await Promise.all([
      getActivity(userId, from, to),
      getActivity(userId, previousFrom, previousTo),
      getFunnel(userId, from, to),
      pool.query(
        `SELECT AVG(DATEDIFF(closing_date, contact_date)) AS avg_days FROM customers
         WHERE user_id = ? AND closing_date BETWEEN ? AND ?
           AND contact_date IS NOT NULL AND closing_date >= contact_date`,
        [userId, from, to]
      ),
      getMonthly(userId, months, today),
      getBreakdown(userId, 'car_model', from, to),
      getBreakdown(userId, 'source', from, to),
      getFollowUpCounts(userId, today),
      getNeedsFollowUp(userId),
      getUpcomingDeliveries(userId, today),
    ]);

    res.json({
      period: { from, to, days },
      previous_period: { from: previousFrom, to: previousTo },
      activity,
      previous_activity: previousActivity,
      funnel,
      avg_days_to_close: avg.avg_days === null ? null : Math.round(Number(avg.avg_days) * 10) / 10,
      monthly,
      by_car_model: byCarModel,
      by_source: bySource,
      follow_ups: followUps,
      needs_follow_up: needsFollowUp,
      upcoming_deliveries: upcomingDeliveries,
    });
  } catch (err) {
    console.error('Error building dashboard:', err);
    res.status(500).json({ message: 'Error building dashboard' });
  }
}
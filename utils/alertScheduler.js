import 'dotenv/config';
import cron from 'node-cron';
import nodemailer from 'nodemailer';
import { pool } from './db.js';
import { nowLocal, todayLocal } from './timeUtils.js';

const TYPE_LABEL = { call: 'Call', message: 'Send a message to', visit: 'Meet' };

let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user: process.env.EMAIL, pass: process.env.EMAIL_PASSWORD },
    });
  }
  return transporter;
}

const emailEnabled = () =>
  process.env.ALERT_EMAIL_ENABLED === 'true' && process.env.EMAIL && process.env.EMAIL_PASSWORD;

function buildNotification(f) {
  const day = f.scheduled_at.slice(0, 10);
  const time = f.scheduled_at.slice(11, 16);
  const when = day === todayLocal() ? `at ${time}` : `on ${day} at ${time}`;

  const title = `${TYPE_LABEL[f.type]} ${f.customer_name} ${when}`.slice(0, 150);
  const body = [f.car_model, f.mobile || 'no phone number', f.note].filter(Boolean).join(' · ').slice(0, 255);
  return { title, body };
}

// Creates one notification (and optionally one email) for every follow-up whose reminder time has come
export async function checkDueFollowUps(now = nowLocal()) {
  const [due] = await pool.query(
    `SELECT f.id, f.user_id, f.type, f.scheduled_at, f.note,
            c.customer_name, c.mobile, c.car_model, u.email
     FROM follow_ups f
     JOIN customers c ON c.id = f.customer_id
     JOIN users u ON u.id = f.user_id
     WHERE f.status = 'pending' AND f.reminded_at IS NULL
       AND DATE_SUB(f.scheduled_at, INTERVAL f.remind_before_minutes MINUTE) <= ?
     ORDER BY f.scheduled_at LIMIT 200`,
    [now]
  );

  let sent = 0;
  for (const f of due) {
    // Claim it first, so two servers (or two overlapping checks) never remind twice
    const [claim] = await pool.query(
      "UPDATE follow_ups SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL AND status = 'pending'",
      [now, f.id]
    );
    if (claim.affectedRows !== 1) continue;

    const { title, body } = buildNotification(f);
    try {
      await pool.query(
        'INSERT INTO notifications (user_id, follow_up_id, title, body, created_at) VALUES (?, ?, ?, ?, ?)',
        [f.user_id, f.id, title, body, now]
      );
      sent += 1;
    } catch (err) {
      // give the reminder another chance on the next check
      await pool.query('UPDATE follow_ups SET reminded_at = NULL WHERE id = ?', [f.id]);
      console.error(`[alerts] could not create notification for follow-up ${f.id}:`, err.message);
      continue;
    }

    if (emailEnabled() && f.email) {
      getTransporter()
        .sendMail({
          from: `"Car Sales CRM" <${process.env.EMAIL}>`,
          to: f.email,
          subject: `Reminder: ${title}`,
          text: `${title}\n${body}`,
        })
        .catch((err) => console.error(`[alerts] email failed for follow-up ${f.id}:`, err.message));
    }
  }
  return sent;
}

export function startAlertScheduler() {
  const expression = process.env.ALERT_CHECK_CRON || '* * * * *';
  if (!cron.validate(expression)) {
    throw new Error(`ALERT_CHECK_CRON is not a valid cron expression: ${expression}`);
  }

  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const sent = await checkDueFollowUps();
      if (sent > 0) console.log(`[alerts] ${sent} reminder(s) created`);
    } catch (err) {
      console.error('[alerts] check failed:', err.message);
    } finally {
      running = false;
    }
  };

  cron.schedule(expression, run);
  run(); // also catches reminders that came due while the server was off
  console.log(`[alerts] scheduler started (${expression}, ${process.env.APP_TIMEZONE || 'Asia/Qatar'})`);
}
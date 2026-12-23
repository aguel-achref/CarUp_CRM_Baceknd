import { pool } from '../utils/db.js';
import { APP_TIMEZONE, nowLocal, todayLocal, normalizeDateTime, isPast } from '../utils/timeUtils.js';
import { buildMessage, contactLinks } from '../utils/messageUtils.js';

const TYPES = ['call', 'message', 'visit'];

const SELECT_FOLLOWUP = `
  SELECT f.id, f.customer_id, f.type, f.scheduled_at, f.remind_before_minutes,
         f.template_id, f.note, f.status, f.reminded_at, f.completed_at,
         c.customer_name, c.mobile, c.car_model,
         t.title AS template_title
  FROM follow_ups f
  JOIN customers c ON c.id = f.customer_id
  LEFT JOIN message_templates t ON t.id = f.template_id`;

async function getFollowUpRow(id, userId, conn = pool) {
  const [rows] = await conn.query(`${SELECT_FOLLOWUP} WHERE f.id = ? AND f.user_id = ?`, [id, userId]);
  return rows[0] || null;
}

// Validates the fields; with partial=true only the fields that were sent are returned
function cleanFollowUp(body, { partial }) {
  const data = {};

  if (!partial || body.type !== undefined) {
    const type = String(body.type ?? '').toLowerCase();
    if (!TYPES.includes(type)) throw new Error(`type must be one of: ${TYPES.join(', ')}`);
    data.type = type;
  }
  if (!partial || body.scheduled_at !== undefined) {
    const when = normalizeDateTime(body.scheduled_at);
    if (!when) throw new Error('scheduled_at must look like 2026-12-21T10:30');
    data.scheduled_at = when;
  }
  if (body.remind_before_minutes !== undefined || !partial) {
    const minutes = body.remind_before_minutes === undefined ? 30 : Number(body.remind_before_minutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 10080) {
      throw new Error('remind_before_minutes must be a whole number between 0 and 10080');
    }
    data.remind_before_minutes = minutes;
  }
  if (body.template_id !== undefined || !partial) {
    if (body.template_id === null || body.template_id === undefined || body.template_id === '') {
      data.template_id = null;
    } else {
      const templateId = Number(body.template_id);
      if (!Number.isInteger(templateId)) throw new Error('template_id must be a number');
      data.template_id = templateId;
    }
  }
  if (body.note !== undefined || !partial) {
    const note = body.note === undefined || body.note === null ? '' : String(body.note).trim();
    if (note.length > 255) throw new Error('note is too long (max 255 characters)');
    data.note = note || null;
  }
  return data;
}

async function templateBelongsToUser(templateId, userId) {
  const [rows] = await pool.query(
    'SELECT id FROM message_templates WHERE id = ? AND user_id = ?', [templateId, userId]
  );
  return rows.length > 0;
}

const pastMessage = `scheduled_at is in the past (times are read in the ${APP_TIMEZONE} timezone)`;

export async function createFollowUp(req, res) {
  const customerId = Number(req.body.customer_id);
  if (!Number.isInteger(customerId)) return res.status(400).json({ message: 'customer_id is required' });

  let data;
  try {
    data = cleanFollowUp(req.body, { partial: false });
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
  if (isPast(data.scheduled_at)) return res.status(400).json({ message: pastMessage });

  try {
    const [customer] = await pool.query(
      'SELECT id FROM customers WHERE id = ? AND user_id = ?', [customerId, req.user.id]
    );
    if (customer.length === 0) return res.status(404).json({ message: 'Customer not found' });
    if (data.template_id && !(await templateBelongsToUser(data.template_id, req.user.id))) {
      return res.status(404).json({ message: 'Template not found' });
    }

    const [result] = await pool.query(
      `INSERT INTO follow_ups (user_id, customer_id, type, scheduled_at, remind_before_minutes, template_id, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, customerId, data.type, data.scheduled_at, data.remind_before_minutes, data.template_id, data.note]
    );
    res.status(201).json(await getFollowUpRow(result.insertId, req.user.id));
  } catch (err) {
    console.error('Error creating follow-up:', err);
    res.status(500).json({ message: 'Error creating follow-up' });
  }
}

// ?view=today | upcoming | overdue | done | all (default)   &customer_id=1
export async function getFollowUps(req, res) {
  const where = ['f.user_id = ?'];
  const params = [req.user.id];
  let orderBy = "f.status = 'pending' DESC, f.scheduled_at ASC";

  const now = nowLocal();
  switch (req.query.view) {
    case 'today':
      where.push("f.status = 'pending'", 'DATE(f.scheduled_at) = ?');
      params.push(todayLocal());
      break;
    case 'upcoming':
      where.push("f.status = 'pending'", 'f.scheduled_at >= ?');
      params.push(now);
      break;
    case 'overdue':
      where.push("f.status = 'pending'", 'f.scheduled_at < ?');
      params.push(now);
      break;
    case 'done':
      where.push("f.status = 'done'");
      orderBy = 'f.completed_at DESC';
      break;
    default:
      break;
  }

  if (req.query.customer_id) {
    where.push('f.customer_id = ?');
    params.push(Number(req.query.customer_id));
  }

  try {
    const [rows] = await pool.query(
      `${SELECT_FOLLOWUP} WHERE ${where.join(' AND ')} ORDER BY ${orderBy} LIMIT 200`,
      params
    );
    res.json(rows);
  } catch (err) {
    console.error('Error fetching follow-ups:', err);
    res.status(500).json({ message: 'Error fetching follow-ups' });
  }
}

// Reschedule or change a pending follow-up. A new time re-arms the reminder.
export async function editFollowUp(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid follow-up id' });

  let data;
  try {
    data = cleanFollowUp(req.body, { partial: true });
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
  const columns = Object.keys(data);
  if (columns.length === 0) return res.status(400).json({ message: 'No fields to update' });
  if (data.scheduled_at && isPast(data.scheduled_at)) return res.status(400).json({ message: pastMessage });

  try {
    const existing = await getFollowUpRow(id, req.user.id);
    if (!existing) return res.status(404).json({ message: 'Follow-up not found' });
    if (existing.status !== 'pending') {
      return res.status(409).json({ message: 'Only pending follow-ups can be edited' });
    }
    if (data.template_id && !(await templateBelongsToUser(data.template_id, req.user.id))) {
      return res.status(404).json({ message: 'Template not found' });
    }

    const sets = columns.map((c) => `${c} = ?`);
    if ('scheduled_at' in data || 'remind_before_minutes' in data) sets.push('reminded_at = NULL');

    await pool.query(
      `UPDATE follow_ups SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`,
      [...Object.values(data), id, req.user.id]
    );
    res.json(await getFollowUpRow(id, req.user.id));
  } catch (err) {
    console.error('Error updating follow-up:', err);
    res.status(500).json({ message: 'Error updating follow-up' });
  }
}

// Marks it done, writes it into the customer's call history, and can schedule the next one in the same step
// body: { note?, next_scheduled_at?, next_type?, next_template_id?, next_remind_before_minutes? }
export async function completeFollowUp(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid follow-up id' });

  const note = String(req.body.note ?? '').trim().slice(0, 300);

  // Validate the optional "next follow-up" first so nothing is half done
  let next = null;
  if (req.body.next_scheduled_at) {
    try {
      next = cleanFollowUp({
        type: req.body.next_type,
        scheduled_at: req.body.next_scheduled_at,
        remind_before_minutes: req.body.next_remind_before_minutes,
        template_id: req.body.next_template_id,
      }, { partial: false });
    } catch (err) {
      return res.status(400).json({ message: `next follow-up: ${err.message}` });
    }
    if (isPast(next.scheduled_at)) return res.status(400).json({ message: `next follow-up: ${pastMessage}` });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [update] = await conn.query(
      `UPDATE follow_ups SET status = 'done', completed_at = ?
       WHERE id = ? AND user_id = ? AND status = 'pending'`,
      [nowLocal(), id, req.user.id]
    );
    if (update.affectedRows === 0) {
      await conn.rollback();
      const existing = await getFollowUpRow(id, req.user.id);
      if (!existing) return res.status(404).json({ message: 'Follow-up not found' });
      return res.status(409).json({ message: `Follow-up is already ${existing.status}` });
    }

    const [[row]] = await conn.query(
      `SELECT f.customer_id, f.type, t.channel AS template_channel
       FROM follow_ups f LEFT JOIN message_templates t ON t.id = f.template_id
       WHERE f.id = ?`, [id]
    );

    // History entry, written the way the employee writes it in Excel: "20/12 call - note"
    const today = todayLocal();
    const [, month, day] = today.split('-');
    const text = `${day}/${month} ${row.type}${note ? ` - ${note}` : ' done'}`.slice(0, 500);
    const channel = row.type === 'call' ? 'call'
      : row.type === 'visit' ? 'visit'
      : row.template_channel || null;

    const [[{ nextNo }]] = await conn.query(
      'SELECT COALESCE(MAX(entry_no), 0) + 1 AS nextNo FROM contact_log WHERE customer_id = ?',
      [row.customer_id]
    );
    if (nextNo <= 127) {
      await conn.query(
        'INSERT INTO contact_log (customer_id, entry_no, raw_text, entry_date, channel) VALUES (?, ?, ?, ?, ?)',
        [row.customer_id, nextNo, text, today, channel]
      );
    }

    let nextId = null;
    if (next) {
      if (next.template_id && !(await templateBelongsToUser(next.template_id, req.user.id))) {
        await conn.rollback();
        return res.status(404).json({ message: 'Template not found' });
      }
      const [inserted] = await conn.query(
        `INSERT INTO follow_ups (user_id, customer_id, type, scheduled_at, remind_before_minutes, template_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [req.user.id, row.customer_id, next.type, next.scheduled_at, next.remind_before_minutes, next.template_id]
      );
      nextId = inserted.insertId;
    }

    await conn.commit();
    res.json({
      completed: await getFollowUpRow(id, req.user.id),
      next: nextId ? await getFollowUpRow(nextId, req.user.id) : null,
      history_entry: text,
    });
  } catch (err) {
    await conn.rollback();
    console.error('Error completing follow-up:', err);
    res.status(500).json({ message: 'Error completing follow-up' });
  } finally {
    conn.release();
  }
}

export async function deleteFollowUp(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid follow-up id' });
  try {
    const [result] = await pool.query('DELETE FROM follow_ups WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Follow-up not found' });
    res.json({ message: 'Follow-up deleted' });
  } catch (err) {
    console.error('Error deleting follow-up:', err);
    res.status(500).json({ message: 'Error deleting follow-up' });
  }
}

// What to write: the template filled with the customer's data, plus WhatsApp / phone links
export async function getFollowUpMessage(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid follow-up id' });

  try {
    const followUp = await getFollowUpRow(id, req.user.id);
    if (!followUp) return res.status(404).json({ message: 'Follow-up not found' });

    let message = null;
    let channel = null;
    if (followUp.template_id) {
      const [[template]] = await pool.query('SELECT * FROM message_templates WHERE id = ?', [followUp.template_id]);
      const [[user]] = await pool.query('SELECT first_name FROM users WHERE id = ?', [req.user.id]);
      if (template) {
        message = buildMessage(template, followUp, user?.first_name);
        channel = template.channel;
      }
    }
    res.json({ message, channel, ...contactLinks(followUp.mobile, message) });
  } catch (err) {
    console.error('Error building follow-up message:', err);
    res.status(500).json({ message: 'Error building message' });
  }
}
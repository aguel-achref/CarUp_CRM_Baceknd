import { pool } from '../utils/db.js';

const CHANNELS = ['call', 'whatsapp', 'sms', 'visit', 'email'];

export default async function addContactLog(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ message: 'Invalid customer id' });
  }

  const rawText = String(req.body.raw_text || '').trim();
  if (!rawText) {
    return res.status(400).json({ message: 'raw_text is required' });
  }

  const entryDate = req.body.entry_date || null;
  if (entryDate && !/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
    return res.status(400).json({ message: 'entry_date must be YYYY-MM-DD' });
  }

  const channel = req.body.channel ? String(req.body.channel).toLowerCase() : null;
  if (channel && !CHANNELS.includes(channel)) {
    return res.status(400).json({ message: `channel must be one of: ${CHANNELS.join(', ')}` });
  }

  try {
    const [owner] = await pool.query(
      'SELECT id FROM customers WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (owner.length === 0) {
      return res.status(404).json({ message: 'Customer not found' });
    }

    const [[{ next }]] = await pool.query(
      'SELECT COALESCE(MAX(entry_no), 0) + 1 AS next FROM contact_log WHERE customer_id = ?',
      [id]
    );

    const [result] = await pool.query(
      `INSERT INTO contact_log (customer_id, entry_no, raw_text, entry_date, channel)
       VALUES (?, ?, ?, ?, ?)`,
      [id, next, rawText.slice(0, 500), entryDate, channel]
    );

    res.status(201).json({
      id: result.insertId,
      entry_no: next,
      raw_text: rawText.slice(0, 500),
      entry_date: entryDate,
      channel,
    });
  } catch (err) {
    console.error('Error adding contact log:', err);
    res.status(500).json({ message: 'Error adding contact log' });
  }
}
import { pool } from '../utils/db.js';
import { DEFAULT_TEMPLATES } from '../utils/defaultTemplates.js';
import { buildMessage, contactLinks } from '../utils/messageUtils.js';

const CHANNELS = ['sms', 'whatsapp', 'email'];
const STAGES = ['new', 'arrived', 'booking', 'closing', 'delivery', 'general'];

function cleanTemplate(body, { partial }) {
  const data = {};

  if (!partial || body.title !== undefined) {
    const title = String(body.title ?? '').trim();
    if (!title) throw new Error('title is required');
    data.title = title.slice(0, 120);
  }
  if (!partial || body.content !== undefined) {
    const content = String(body.content ?? '').trim();
    if (!content) throw new Error('content is required');
    if (content.length > 2000) throw new Error('content is too long (max 2000 characters)');
    data.content = content;
  }
  if (body.channel !== undefined) {
    const channel = String(body.channel).toLowerCase();
    if (!CHANNELS.includes(channel)) throw new Error(`channel must be one of: ${CHANNELS.join(', ')}`);
    data.channel = channel;
  }
  if (body.stage !== undefined) {
    const stage = String(body.stage).toLowerCase();
    if (!STAGES.includes(stage)) throw new Error(`stage must be one of: ${STAGES.join(', ')}`);
    data.stage = stage;
  }
  return data;
}

export async function getTemplates(req, res) {
  const where = ['user_id = ?'];
  const params = [req.user.id];
  if (req.query.stage) {
    where.push('stage = ?');
    params.push(String(req.query.stage));
  }
  try {
    const [rows] = await pool.query(
      `SELECT id, title, channel, stage, content FROM message_templates
       WHERE ${where.join(' AND ')} ORDER BY stage, id`,
      params
    );
    res.json(rows);
  } catch (err) {
    console.error('Error fetching templates:', err);
    res.status(500).json({ message: 'Error fetching templates' });
  }
}

export async function createTemplate(req, res) {
  let data;
  try {
    data = cleanTemplate(req.body, { partial: false });
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
  const columns = ['user_id', ...Object.keys(data)];
  try {
    const [result] = await pool.query(
      `INSERT INTO message_templates (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      [req.user.id, ...Object.values(data)]
    );
    const [rows] = await pool.query(
      'SELECT id, title, channel, stage, content FROM message_templates WHERE id = ?',
      [result.insertId]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('Error creating template:', err);
    res.status(500).json({ message: 'Error creating template' });
  }
}

export async function editTemplate(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid template id' });

  let data;
  try {
    data = cleanTemplate(req.body, { partial: true });
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
  const columns = Object.keys(data);
  if (columns.length === 0) return res.status(400).json({ message: 'No fields to update' });

  try {
    await pool.query(
      `UPDATE message_templates SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ? AND user_id = ?`,
      [...Object.values(data), id, req.user.id]
    );
    const [rows] = await pool.query(
      'SELECT id, title, channel, stage, content FROM message_templates WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Template not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('Error updating template:', err);
    res.status(500).json({ message: 'Error updating template' });
  }
}

export async function deleteTemplate(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid template id' });
  try {
    const [result] = await pool.query(
      'DELETE FROM message_templates WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Template not found' });
    res.json({ message: 'Template deleted' });
  } catch (err) {
    console.error('Error deleting template:', err);
    res.status(500).json({ message: 'Error deleting template' });
  }
}

// Adds the ready-made templates the user does not have yet (matched by title)
export async function addDefaultTemplates(req, res) {
  try {
    const [existing] = await pool.query('SELECT title FROM message_templates WHERE user_id = ?', [req.user.id]);
    const have = new Set(existing.map((t) => t.title.toLowerCase()));
    const toAdd = DEFAULT_TEMPLATES.filter((t) => !have.has(t.title.toLowerCase()));

    if (toAdd.length > 0) {
      await pool.query(
        'INSERT INTO message_templates (user_id, title, channel, stage, content) VALUES ?',
        [toAdd.map((t) => [req.user.id, t.title, t.channel, t.stage, t.content])]
      );
    }
    res.status(201).json({ added: toAdd.length });
  } catch (err) {
    console.error('Error adding default templates:', err);
    res.status(500).json({ message: 'Error adding default templates' });
  }
}

// GET /api/templates/:id/render?customer_id=1 -> the finished message + one-tap links
export async function renderTemplateForCustomer(req, res) {
  const id = Number(req.params.id);
  const customerId = Number(req.query.customer_id);
  if (!Number.isInteger(id) || !Number.isInteger(customerId)) {
    return res.status(400).json({ message: 'Valid template id and customer_id are required' });
  }

  try {
    const [[template]] = await pool.query(
      'SELECT * FROM message_templates WHERE id = ? AND user_id = ?', [id, req.user.id]
    );
    const [[customer]] = await pool.query(
      'SELECT customer_name, mobile, car_model FROM customers WHERE id = ? AND user_id = ?',
      [customerId, req.user.id]
    );
    if (!template) return res.status(404).json({ message: 'Template not found' });
    if (!customer) return res.status(404).json({ message: 'Customer not found' });

    const [[user]] = await pool.query('SELECT first_name FROM users WHERE id = ?', [req.user.id]);
    const message = buildMessage(template, customer, user?.first_name);

    res.json({ message, channel: template.channel, ...contactLinks(customer.mobile, message) });
  } catch (err) {
    console.error('Error rendering template:', err);
    res.status(500).json({ message: 'Error rendering template' });
  }
}
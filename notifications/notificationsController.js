import { pool } from '../utils/db.js';

// GET /api/notifications?unread=true  -> { data, unread_count }
export async function getNotifications(req, res) {
  const where = ['n.user_id = ?'];
  const params = [req.user.id];
  if (req.query.unread === 'true') where.push('n.is_read = 0');

  try {
    const [rows] = await pool.query(
      `SELECT n.id, n.title, n.body, n.is_read, n.created_at, n.follow_up_id,
              f.customer_id, f.type, f.scheduled_at, f.status AS follow_up_status
       FROM notifications n
       LEFT JOIN follow_ups f ON f.id = n.follow_up_id
       WHERE ${where.join(' AND ')}
       ORDER BY n.id DESC LIMIT 50`,
      params
    );
    const [[{ unread }]] = await pool.query(
      'SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = 0',
      [req.user.id]
    );
    res.json({ data: rows, unread_count: unread });
  } catch (err) {
    console.error('Error fetching notifications:', err);
    res.status(500).json({ message: 'Error fetching notifications' });
  }
}

export async function markRead(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ message: 'Invalid notification id' });
  try {
    const [[found]] = await pool.query(
      'SELECT id FROM notifications WHERE id = ? AND user_id = ?', [id, req.user.id]
    );
    if (!found) return res.status(404).json({ message: 'Notification not found' });
    await pool.query('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [id, req.user.id]);
    res.json({ message: 'Marked as read' });
  } catch (err) {
    console.error('Error updating notification:', err);
    res.status(500).json({ message: 'Error updating notification' });
  }
}

export async function markAllRead(req, res) {
  try {
    const [result] = await pool.query(
      'UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [req.user.id]
    );
    res.json({ updated: result.affectedRows });
  } catch (err) {
    console.error('Error updating notifications:', err);
    res.status(500).json({ message: 'Error updating notifications' });
  }
}
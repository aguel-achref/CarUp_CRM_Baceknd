import { pool } from '../utils/db.js';

export default async function getOneCustomer(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ message: 'Invalid customer id' });
  }

  try {
    const [rows] = await pool.query(
      'SELECT * FROM customers WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Customer not found' });
    }

    const [log] = await pool.query(
      `SELECT id, entry_no, raw_text, entry_date, channel
       FROM contact_log WHERE customer_id = ? ORDER BY entry_no`,
      [id]
    );

    res.json({ ...rows[0], contact_log: log });
  } catch (err) {
    console.error('Error fetching customer:', err);
    res.status(500).json({ message: 'Error fetching customer' });
  }
}
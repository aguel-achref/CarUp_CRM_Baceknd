import { pool } from '../utils/db.js';
import { cleanCustomer } from '../utils/customerFields.js';

export default async function createCustomer(req, res) {
  let data;
  try {
    data = cleanCustomer(req.body);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }

  if (!data.customer_name) {
    return res.status(400).json({ message: 'customer_name is required' });
  }

  const columns = ['user_id', ...Object.keys(data)];
  const values = [req.user.id, ...Object.values(data)];

  try {
    const [result] = await pool.query(
      `INSERT INTO customers (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      values
    );
    const [rows] = await pool.query(
      'SELECT * FROM customers WHERE id = ? AND user_id = ?',
      [result.insertId, req.user.id]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('Error creating customer:', err);
    res.status(500).json({ message: 'Error creating customer' });
  }
}
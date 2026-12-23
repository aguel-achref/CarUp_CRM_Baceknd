import { pool } from '../utils/db.js';
import { cleanCustomer } from '../utils/customerFields.js';

export default async function editCustomer(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ message: 'Invalid customer id' });
  }

  let data;
  try {
    data = cleanCustomer(req.body);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }

  const columns = Object.keys(data);
  if (columns.length === 0) {
    return res.status(400).json({ message: 'No fields to update' });
  }
  if ('customer_name' in data && !data.customer_name) {
    return res.status(400).json({ message: 'customer_name cannot be empty' });
  }

  try {
    const [result] = await pool.query(
      `UPDATE customers SET ${columns.map((c) => `${c} = ?`).join(', ')}
       WHERE id = ? AND user_id = ?`,
      [...Object.values(data), id, req.user.id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Customer not found' });
    }

    const [rows] = await pool.query(
      'SELECT * FROM customers WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    res.json(rows[0]);
  } catch (err) {
    console.error('Error updating customer:', err);
    res.status(500).json({ message: 'Error updating customer' });
  }
}
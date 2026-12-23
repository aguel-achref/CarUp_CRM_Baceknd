import { pool } from '../utils/db.js';

const EXACT_FILTERS = ['status', 'source', 'car_model', 'gender', 'nationality'];

export default async function getCustomers(req, res) {
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 25, 1), 100);

  const where = ['user_id = ?'];
  const params = [req.user.id];

  if (req.query.search) {
    const s = `%${String(req.query.search).trim()}%`;
    where.push('(customer_name LIKE ? OR mobile LIKE ? OR car_model LIKE ?)');
    params.push(s, s, s);
  }

  for (const field of EXACT_FILTERS) {
    if (req.query[field]) {
      where.push(`${field} = ?`);
      params.push(String(req.query[field]));
    }
  }

  if (req.query.from) {
    where.push('contact_date >= ?');
    params.push(String(req.query.from));
  }
  if (req.query.to) {
    where.push('contact_date <= ?');
    params.push(String(req.query.to));
  }

  const whereSql = where.join(' AND ');

  try {
    const [[{ total }]] = await pool.query(
      `SELECT COUNT(*) AS total FROM customers WHERE ${whereSql}`,
      params
    );
    const [rows] = await pool.query(
      `SELECT * FROM customers WHERE ${whereSql}
       ORDER BY contact_date DESC, id DESC LIMIT ? OFFSET ?`,
      [...params, limit, (page - 1) * limit]
    );
    res.json({ data: rows, total, page, limit });
  } catch (err) {
    console.error('Error fetching customers:', err);
    res.status(500).json({ message: 'Error fetching customers' });
  }
}
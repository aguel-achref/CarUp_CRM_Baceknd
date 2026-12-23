import multer from 'multer';
import { pool } from '../utils/db.js';
import { parseWorkbookBuffer } from '../utils/excelParser.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/\.xlsx$/i.test(file.originalname)) return cb(null, true);
    cb(new Error('Only .xlsx files are allowed (save older .xls files as .xlsx first)'));
  },
}).single('file');

// Wraps multer so upload errors come back as clean JSON
export function handleUpload(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 5 MB)' : err.message;
    res.status(400).json({ message });
  });
}

// Same customer = same name + same phone digits (or same contact date when there is no phone)
function duplicateKey({ customer_name, mobile, contact_date }) {
  const phone = String(mobile || '').replace(/\D/g, '');
  return `${customer_name.toLowerCase()}|${phone || contact_date || ''}`;
}

export async function runImport(buffer, userId, { dryRun = false } = {}) {
  const { customers, warnings } = await parseWorkbookBuffer(buffer);

  const [existing] = await pool.query(
    'SELECT customer_name, mobile, contact_date FROM customers WHERE user_id = ?',
    [userId]
  );
  const seen = new Set(existing.map(duplicateKey));

  const toInsert = [];
  const duplicates = [];
  for (const c of customers) {
    const key = duplicateKey(c.data);
    if (seen.has(key)) {
      duplicates.push({ row: c.row, customer_name: c.data.customer_name });
    } else {
      seen.add(key);
      toInsert.push(c);
    }
  }

  const summary = {
    total_rows: customers.length,
    to_import: toInsert.length,
    duplicates_skipped: duplicates.length,
    duplicates,
    warnings,
  };

  if (dryRun) {
    return { dry_run: true, ...summary, preview: toInsert.slice(0, 5).map((c) => ({ ...c.data, contact_log: c.log })) };
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    for (const c of toInsert) {
      const columns = ['user_id', ...Object.keys(c.data)];
      const [result] = await conn.query(
        `INSERT INTO customers (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
        [userId, ...Object.values(c.data)]
      );

      if (c.log.length > 0) {
        await conn.query(
          'INSERT INTO contact_log (customer_id, entry_no, raw_text, entry_date, channel) VALUES ?',
          [c.log.map((l) => [result.insertId, l.entry_no, l.raw_text, l.entry_date, l.channel])]
        );
      }
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  return { dry_run: false, imported: toInsert.length, ...summary };
}

export default async function importCustomers(req, res) {
  if (!req.file) {
    return res.status(400).json({ message: 'Please upload an .xlsx file in the "file" field' });
  }

  try {
    const result = await runImport(req.file.buffer, req.user.id, {
      dryRun: req.query.dryRun === 'true',
    });
    res.status(result.dry_run ? 200 : 201).json(result);
  } catch (err) {
    if (err.isUserError) return res.status(400).json({ message: err.message });
    console.error('Error importing customers:', err);
    res.status(500).json({ message: 'Error importing customers' });
  }
}
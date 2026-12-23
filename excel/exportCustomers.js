import ExcelJS from 'exceljs';
import { pool } from '../utils/db.js';

// Same column order as the employee's original Excel file
const BEFORE_CALLS = [
  { header: 'Date of Contact', field: 'contact_date', type: 'date', width: 15 },
  { header: 'Customer Name', field: 'customer_name', width: 26 },
  { header: 'Mob', field: 'mobile', width: 16 },
  { header: 'Gender', field: 'gender', width: 10 },
  { header: 'Nationality', field: 'nationality', width: 14 },
  { header: 'Model Car', field: 'car_model', width: 18 },
  { header: 'Source', field: 'source', width: 14 },
];

const AFTER_CALLS = [
  { header: 'Arrived Date', field: 'arrived_date', type: 'date', width: 14 },
  { header: 'Booking Date', field: 'booking_date', type: 'date', width: 14 },
  { header: 'Closing Date', field: 'closing_date', type: 'date', width: 14 },
  { header: 'Status', field: 'status', width: 12 },
  { header: 'Est. Delivery Date', field: 'est_delivery_date', type: 'date', width: 16 },
  { header: 'Payment method', field: 'payment_method', width: 16 },
  { header: 'Group manager follow up', field: 'manager_follow_up', width: 28 },
];

const MIN_CALL_COLUMNS = 6;

// 'YYYY-MM-DD' -> Excel date without timezone shifts
function toExcelDate(value) {
  if (!value) return null;
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export default async function exportCustomers(req, res) {
  const where = ['user_id = ?'];
  const params = [req.user.id];

  if (req.query.status) {
    where.push('status = ?');
    params.push(String(req.query.status));
  }
  if (req.query.from) {
    where.push('contact_date >= ?');
    params.push(String(req.query.from));
  }
  if (req.query.to) {
    where.push('contact_date <= ?');
    params.push(String(req.query.to));
  }

  try {
    const [customers] = await pool.query(
      `SELECT * FROM customers WHERE ${where.join(' AND ')} ORDER BY id ASC`,
      params
    );

    // customer id -> { entry_no: raw_text }
    const logByCustomer = new Map();
    let maxEntry = MIN_CALL_COLUMNS;

    if (customers.length > 0) {
      const [logs] = await pool.query(
        'SELECT customer_id, entry_no, raw_text FROM contact_log WHERE customer_id IN (?)',
        [customers.map((c) => c.id)]
      );
      for (const l of logs) {
        if (!logByCustomer.has(l.customer_id)) logByCustomer.set(l.customer_id, {});
        logByCustomer.get(l.customer_id)[l.entry_no] = l.raw_text;
        maxEntry = Math.max(maxEntry, l.entry_no);
      }
    }

    const callColumns = Array.from({ length: maxEntry }, (_, i) => ({
      header: `Call Date ${i + 1}`, entryNo: i + 1, width: 30,
    }));
    const allColumns = [{ header: 'Item', item: true, width: 6 }, ...BEFORE_CALLS, ...callColumns, ...AFTER_CALLS];

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Customers');
    sheet.columns = allColumns.map((c) => ({ header: c.header, width: c.width }));

    customers.forEach((customer, index) => {
      const log = logByCustomer.get(customer.id) || {};
      const row = sheet.addRow(
        allColumns.map((c) => {
          if (c.item) return index + 1;
          if (c.entryNo) return log[c.entryNo] ?? null;
          if (c.type === 'date') return toExcelDate(customer[c.field]);
          return customer[c.field] ?? null;
        })
      );

      allColumns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        if (c.type === 'date') cell.numFmt = 'dd/mm/yyyy';
        if (c.entryNo || c.field === 'manager_follow_up') cell.alignment = { wrapText: true, vertical: 'top' };
      });
    });

    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.alignment = { vertical: 'middle', wrapText: true };
    header.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
    });
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: allColumns.length } };

    const today = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="customers_${today}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Error exporting customers:', err);
    if (!res.headersSent) res.status(500).json({ message: 'Error exporting customers' });
  }
}
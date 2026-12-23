import ExcelJS from 'exceljs';

// Excel header (normalized) -> database column
const FIELD_HEADERS = {
  'date of contact': 'contact_date',
  'customer name': 'customer_name',
  'mob': 'mobile',
  'mobile': 'mobile',
  'gender': 'gender',
  'nationality': 'nationality',
  'model car': 'car_model',
  'source': 'source',
  'arrived date': 'arrived_date',
  'booking date': 'booking_date',
  'closing date': 'closing_date',
  'status': 'status',
  'est delivery date': 'est_delivery_date',
  'payment method': 'payment_method',
  'group manager follow up': 'manager_follow_up',
};

const ALL_FIELDS = [...new Set(Object.values(FIELD_HEADERS))];
const DATE_FIELDS = new Set(['contact_date', 'arrived_date', 'booking_date', 'closing_date', 'est_delivery_date']);
const IGNORED_HEADERS = new Set(['item', '']);

// Max lengths of the VARCHAR columns in schema.sql
const LIMITS = {
  customer_name: 150, mobile: 60, gender: 10, nationality: 60,
  car_model: 100, source: 60, status: 30, payment_method: 60,
};

const MIN_YEAR = 2000;
const OUTLIER_DAYS = 120;

export class ImportError extends Error {
  constructor(message) {
    super(message);
    this.isUserError = true;
  }
}

// "Call \nDate 1" -> "call date 1", "Est. Delivery\nDate" -> "est delivery date"
function normalizeHeader(label) {
  return String(label ?? '').toLowerCase().replace(/[.\s]+/g, ' ').trim();
}

// ExcelJS can return rich text, formulas and hyperlinks as objects
function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return cellValue(v.result);
    if ('text' in v) return cellValue(v.text);
    return null;
  }
  return v;
}

function makeDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

const iso = (dt) => dt.toISOString().slice(0, 10);

// Accepts Date, Excel serial number, "dd/mm/yyyy" or "yyyy-mm-dd". Day comes first.
function toDate(v) {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()));
  }
  if (typeof v === 'number') {
    return toDate(new Date(Math.round((v - 25569) * 86400000)));
  }
  if (typeof v === 'string') {
    const s = v.trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return makeDate(Number(m[1]), Number(m[2]), Number(m[3]));
    m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
    if (m) {
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      return makeDate(y, Number(m[2]), Number(m[1]));
    }
  }
  return null;
}

function describe(raw) {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? 'invalid date' : iso(raw);
  return String(raw);
}

function textOf(raw) {
  return describe(raw).replace(/\s+/g, ' ').trim();
}

const titleCase = (s) => s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

function readDate(raw, label, rowNum, warnings) {
  const dt = toDate(raw);
  const year = dt ? dt.getUTCFullYear() : null;
  if (!dt || year < MIN_YEAR || year > new Date().getUTCFullYear() + 2) {
    warnings.push(`Row ${rowNum}: invalid ${label} "${describe(raw)}", left empty`);
    return null;
  }
  return iso(dt);
}

function readField(field, raw, label, rowNum, warnings) {
  if (DATE_FIELDS.has(field)) return readDate(raw, label, rowNum, warnings);

  let value = textOf(raw);
  if (!value) return null;

  if (field === 'gender' || field === 'source' || field === 'status') value = value.toLowerCase();
  if (field === 'nationality') value = titleCase(value);

  const limit = LIMITS[field];
  if (limit && value.length > limit) {
    warnings.push(`Row ${rowNum}: ${label} is longer than ${limit} characters and was shortened`);
    value = value.slice(0, limit);
  }
  return value;
}

// Best-effort: finds a "d/m" or "d/m/yyyy" date and the channel inside a free-text cell
function parseLogMeta(text, contactIso) {
  let channel = null;
  if (/\b(watts?|whats\s?app|wa)\b/i.test(text)) channel = 'whatsapp';
  else if (/\bsms\b/i.test(text)) channel = 'sms';

  let entryDate = null;
  const m = text.match(/\b(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?\b/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const ref = contactIso ? new Date(`${contactIso}T00:00:00Z`) : new Date();
    let dt;
    if (m[3]) {
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      dt = makeDate(y, month, day);
    } else {
      dt = makeDate(ref.getUTCFullYear(), month, day);
      // a call in January for a customer contacted in December belongs to the next year
      if (dt && dt.getTime() < ref.getTime() - 60 * 86400000) {
        dt = makeDate(ref.getUTCFullYear() + 1, month, day);
      }
    }
    if (dt && dt.getUTCFullYear() >= MIN_YEAR) entryDate = iso(dt);
  }
  return { entry_date: entryDate, channel };
}

export async function parseWorkbookBuffer(buffer) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new ImportError('Could not read the file. Please upload a valid .xlsx file.');
  }

  const ws = workbook.worksheets[0];
  if (!ws) throw new ImportError('The workbook has no sheet.');

  const warnings = [];
  const columns = [];

  ws.getRow(1).eachCell((cell, colNumber) => {
    const label = String(cellValue(cell.value) ?? '').replace(/\s+/g, ' ').trim();
    const key = normalizeHeader(label);
    const logMatch = key.match(/^call date (\d+)$/);

    if (FIELD_HEADERS[key]) columns.push({ colNumber, field: FIELD_HEADERS[key], label });
    else if (logMatch) columns.push({ colNumber, logNo: Number(logMatch[1]), label });
    else if (!IGNORED_HEADERS.has(key)) warnings.push(`Column "${label}" is not recognised and was ignored`);
  });

  if (!columns.some((c) => c.field === 'customer_name')) {
    throw new ImportError('Column "Customer Name" was not found in the first row of the first sheet.');
  }

  const customers = [];

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const data = Object.fromEntries(ALL_FIELDS.map((f) => [f, null]));
    const rawLog = [];
    let hasContent = false;

    for (const col of columns) {
      const raw = cellValue(row.getCell(col.colNumber).value);
      if (raw === null || (typeof raw === 'string' && raw.trim() === '')) continue;
      hasContent = true;

      if (col.logNo) rawLog.push({ n: col.logNo, text: String(describe(raw)).trim() });
      else data[col.field] = readField(col.field, raw, col.label, r, warnings);
    }

    if (!hasContent) continue;

    if (!data.customer_name) {
      warnings.push(`Row ${r}: missing Customer Name, row skipped`);
      continue;
    }

    const log = rawLog.map(({ n, text }) => {
      if (text.length > 500) warnings.push(`Row ${r}: Call Date ${n} is longer than 500 characters and was shortened`);
      return { entry_no: n, raw_text: text.slice(0, 500), ...parseLogMeta(text, data.contact_date) };
    });

    if (!data.status) {
      data.status = data.closing_date ? 'closed'
        : data.booking_date ? 'booked'
        : data.arrived_date ? 'arrived'
        : log.length ? 'contacted'
        : 'new';
    }

    customers.push({ row: r, data, log });
  }

  // Dates far away from all the others are probably typos: keep them but warn
  const dates = customers.map((c) => c.data.contact_date).filter(Boolean).sort();
  if (dates.length >= 3) {
    const median = new Date(`${dates[Math.floor(dates.length / 2)]}T00:00:00Z`).getTime();
    for (const c of customers) {
      if (!c.data.contact_date) continue;
      const diff = Math.abs(new Date(`${c.data.contact_date}T00:00:00Z`).getTime() - median) / 86400000;
      if (diff > OUTLIER_DAYS) {
        warnings.push(`Row ${c.row}: Date of Contact ${c.data.contact_date} is far from the other rows, please check it`);
      }
    }
  }

  return { customers, warnings };
}
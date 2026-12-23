export const CUSTOMER_FIELDS = [
  'contact_date', 'customer_name', 'mobile', 'gender', 'nationality',
  'car_model', 'source', 'arrived_date', 'booking_date', 'closing_date',
  'status', 'est_delivery_date', 'payment_method', 'manager_follow_up',
  'deal_value',
];

const DATE_FIELDS = ['contact_date', 'arrived_date', 'booking_date', 'closing_date', 'est_delivery_date'];

// Keeps only known fields, trims text, turns '' into null, validates dates and numbers
export function cleanCustomer(body = {}) {
  const data = {};

  for (const field of CUSTOMER_FIELDS) {
    if (body[field] === undefined) continue;

    let value = body[field];
    if (typeof value === 'string') value = value.trim();
    if (value === '') value = null;

    if (DATE_FIELDS.includes(field) && value !== null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
        throw new Error(`Invalid date for ${field}, expected YYYY-MM-DD`);
      }
    }

    if (field === 'deal_value' && value !== null) {
      value = Number(value);
      if (Number.isNaN(value)) throw new Error('deal_value must be a number');
    }

    if (field === 'gender' && value) value = value.toLowerCase();

    data[field] = value;
  }

  return data;
}
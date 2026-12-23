import 'dotenv/config';

// Replaces {{name}}, {{car}}, {{employee}}; unknown placeholders are left untouched
export function renderTemplate(content, vars) {
  return content.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => (vars[key] !== undefined ? vars[key] : match));
}

export function buildMessage(template, customer, employeeName) {
  return renderTemplate(template.content, {
    name: customer.customer_name,
    car: customer.car_model || 'car',
    employee: employeeName || '',
  });
}

// "31636340/55568163" -> first number, digits only, with the country code added when missing
export function phoneDigits(mobile) {
  if (!mobile) return null;
  let digits = String(mobile).split(/[/,;]/)[0].replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.length <= 8) digits = `${process.env.DEFAULT_COUNTRY_CODE || '974'}${digits}`;
  return digits;
}

// One-tap links: opens WhatsApp with the message already written, or the phone dialer
export function contactLinks(mobile, text) {
  const digits = phoneDigits(mobile);
  if (!digits) return { whatsapp_url: null, tel_url: null };
  return {
    whatsapp_url: `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`,
    tel_url: `tel:+${digits}`,
  };
}
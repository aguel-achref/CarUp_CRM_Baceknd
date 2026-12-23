export const DEFAULT_TEMPLATES = [
  {
    title: 'Thank you for contacting us', channel: 'whatsapp', stage: 'new',
    content: 'Hello {{name}}, thank you for your interest in the {{car}}. I am {{employee}} and I will be happy to answer any question or arrange a test drive. When is a good time for you?',
  },
  {
    title: 'Checking your decision', channel: 'whatsapp', stage: 'new',
    content: 'Hello {{name}}, this is {{employee}}. I wanted to follow up about the {{car}} you were interested in. Have you had a chance to decide? I can share the best available offer and financing options.',
  },
  {
    title: 'Thank you for visiting', channel: 'whatsapp', stage: 'arrived',
    content: 'Hello {{name}}, thank you for visiting our showroom today. It was a pleasure showing you the {{car}}. Please let me know if you have any questions.',
  },
  {
    title: 'Booking confirmation', channel: 'whatsapp', stage: 'booking',
    content: 'Hello {{name}}, your booking for the {{car}} is confirmed. I will keep you updated on every step until delivery. Please send me any missing documents when you can.',
  },
  {
    title: 'Thank you for your purchase', channel: 'whatsapp', stage: 'closing',
    content: 'Hello {{name}}, congratulations on your new {{car}}! Thank you for choosing us. I am here for anything you need.',
  },
  {
    title: 'Your car is ready', channel: 'whatsapp', stage: 'delivery',
    content: 'Hello {{name}}, good news: your {{car}} is ready for delivery. Please tell me what day and time suit you to collect it.',
  },
  {
    title: 'Special offer', channel: 'whatsapp', stage: 'general',
    content: 'Hello {{name}}, we have a special offer on the {{car}} this week. Would you like me to send you the details?',
  },
];
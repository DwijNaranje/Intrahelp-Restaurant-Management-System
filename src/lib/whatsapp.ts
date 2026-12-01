export interface WhatsAppOrderLineInput {
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface WhatsAppOrderMessageInput {
  headerPrefix?: string;
  restaurantName: string;
  tableName: string;
  orderCode: string;
  customerName: string;
  customerPhone?: string;
  specialInstructions?: string;
  items: WhatsAppOrderLineInput[];
  totalAmount: number;
  currencySymbol?: string;
}

function formatMoneyPlain(amount: number, symbol = '₹'): string {
  const n = Number(amount);
  const safe = Number.isFinite(n) ? n : 0;
  const formatted = Number.isInteger(safe) ? String(safe) : safe.toFixed(2);
  return `${symbol}${formatted}`;
}

export function normalizeWhatsAppNumber(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

export function isValidWhatsAppNumber(raw: string): boolean {
  const normalized = normalizeWhatsAppNumber(raw);
  return normalized.length >= 10 && normalized.length <= 15;
}

export function buildTableMenuPath(
  slug: string,
  tableNumber: number | string,
  qrVersion?: number
): string {
  const cleanSlug = encodeURIComponent(slug.trim().toLowerCase());
  const cleanTable = encodeURIComponent(String(tableNumber).trim());
  if (qrVersion && qrVersion > 1) {
    return `/menu/${cleanSlug}?table=${cleanTable}&v=${qrVersion}`;
  }
  return `/menu/${cleanSlug}?table=${cleanTable}`;
}

export function buildWhatsAppOrderMessage(input: WhatsAppOrderMessageInput): string {
  const symbol = input.currencySymbol || '₹';
  const header = (input.headerPrefix || 'NEW ORDER - INTRAHELP').trim();
  const formattedOrderId = input.orderCode.startsWith('#')
    ? input.orderCode
    : `#${input.orderCode}`;

  const lines: string[] = [
    header,
    '',
    `Restaurant: ${input.restaurantName.trim()}`,
    `Table: ${input.tableName.trim() || 'Walk-in / Counter'}`,
    `Order ID: ${formattedOrderId}`,
    `Customer: ${input.customerName.trim()}`,
  ];

  const cleanPhone = (input.customerPhone ?? '').trim();
  if (cleanPhone) {
    lines.push(`Mobile: ${cleanPhone}`);
  }

  lines.push('', 'ORDER DETAILS');

  input.items.forEach((item, index) => {
    lines.push(`${index + 1}. ${item.name}`);
    lines.push(`   Quantity: ${item.quantity}`);
    lines.push(`   Price: ${formatMoneyPlain(item.unitPrice, symbol)} each`);
    lines.push(`   Total: ${formatMoneyPlain(item.lineTotal, symbol)}`);
    if (index < input.items.length - 1) {
      lines.push('');
    }
  });

  const cleanNotes = (input.specialInstructions ?? '').trim();
  if (cleanNotes) {
    lines.push('', `Special Instructions: ${cleanNotes}`);
  }

  lines.push('', `TOTAL: ${formatMoneyPlain(input.totalAmount, symbol)}`, '', 'Please confirm this order.');

  return lines.join('\n');
}

export function buildWhatsAppOrderUrl(whatsappNumber: string, message: string): string {
  const digits = normalizeWhatsAppNumber(whatsappNumber);
  if (!digits) {
    return `https://wa.me/?text=${encodeURIComponent(message)}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function generateIdempotencyKey(prefix = 'ord'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

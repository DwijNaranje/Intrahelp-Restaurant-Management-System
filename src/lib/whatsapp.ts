import type { PlacedOrderResult } from '../types.ts';

function formatRupeePlain(amount: number, symbol = '₹'): string {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  return `${symbol}${Number.isInteger(safe) ? String(safe) : safe.toFixed(2)}`;
}

export function normalizeWhatsAppNumber(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function isValidIndianPhone(raw: string): boolean {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function buildTableMenuPath(slug: string, tableNumber: number | string, qrVersion?: number): string {
  const cleanSlug = encodeURIComponent(slug.trim().toLowerCase());
  const cleanTable = encodeURIComponent(String(tableNumber).trim());
  if (qrVersion && qrVersion > 1) {
    return `/menu?restaurant=${cleanSlug}&table=${cleanTable}&v=${qrVersion}`;
  }
  return `/menu?restaurant=${cleanSlug}&table=${cleanTable}`;
}

export function buildWhatsAppOrderMessage(order: PlacedOrderResult, currencySymbol = '₹'): string {
  const header = (order.whatsapp_order_prefix || 'NEW ORDER - CAFE DURGA').trim();
  const tableLabel =
    order.table_number != null
      ? String(order.table_number).padStart(2, '0')
      : order.table_name || 'Counter';

  const lines: string[] = [
    header,
    '',
    `Order ID: ${order.order_code}`,
    `Restaurant: ${order.restaurant_name}${order.branch_name ? ` (${order.branch_name})` : ''}`,
    `Table: ${tableLabel}`,
    '',
    `Customer: ${order.customer_name}`,
    `Mobile: ${order.customer_phone}`,
    '',
    'ORDER DETAILS:',
    '',
  ];

  order.items.forEach((item, idx) => {
    const extraTag = item.is_extra_charge ? ' [Extra]' : '';
    lines.push(`${idx + 1}. ${item.name}${extraTag}`);
    lines.push(`   Qty: ${item.quantity}`);
    lines.push(`   Price: ${formatRupeePlain(item.unit_price, currencySymbol)}`);
    lines.push(`   Total: ${formatRupeePlain(item.line_total, currencySymbol)}`);
    if (idx < order.items.length - 1) {
      lines.push('');
    }
  });

  if (order.special_instructions?.trim()) {
    lines.push('', `Special Instructions: ${order.special_instructions.trim()}`);
  }

  if (order.extras_amount > 0) {
    lines.push(
      '',
      `Subtotal: ${formatRupeePlain(order.subtotal_amount, currencySymbol)}`,
      `Extras: ${formatRupeePlain(order.extras_amount, currencySymbol)}`
    );
  }

  lines.push(
    '',
    `GRAND TOTAL: ${formatRupeePlain(order.total_amount, currencySymbol)}`,
    '',
    'Please confirm this order.'
  );

  return lines.join('\n');
}

export function buildWhatsAppUrl(whatsappNumber: string, message: string): string {
  const digits = normalizeWhatsAppNumber(whatsappNumber);
  const encoded = encodeURIComponent(message);
  if (!digits) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${digits}?text=${encoded}`;
}

export function generateIdempotencyKey(prefix = 'cd_ord'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

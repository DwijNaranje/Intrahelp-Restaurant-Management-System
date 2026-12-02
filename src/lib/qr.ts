import QRCode from 'qrcode';
import { buildTableMenuPath } from './whatsapp.ts';

export function getAbsoluteTableUrl(slug: string, tableNumber: number, qrVersion?: number): string {
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://cafedurga.app';
  return `${origin}${buildTableMenuPath(slug, tableNumber, qrVersion)}`;
}

export async function generateQrDataUrl(url: string, width = 320): Promise<string> {
  return QRCode.toDataURL(url, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#2E1638',
      light: '#FFFFFF',
    },
  });
}

export async function downloadTableQrCard(params: {
  restaurantName: string;
  branchName: string;
  tableName: string;
  tableNumber: number;
  url: string;
}): Promise<void> {
  const qrImgSrc = await generateQrDataUrl(params.url, 440);
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 840;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Clean light card background with deep Café Durga plum header
  ctx.fillStyle = '#FAF9F6';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#2E1638';
  ctx.fillRect(0, 0, canvas.width, 168);

  // Yellow-gold accent rule
  ctx.fillStyle = '#EAB308';
  ctx.fillRect(0, 168, canvas.width, 6);

  ctx.fillStyle = '#FACC15';
  ctx.font = 'bold 38px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(params.restaurantName, canvas.width / 2, 74);

  ctx.fillStyle = '#F3E8FF';
  ctx.font = '500 20px sans-serif';
  ctx.fillText(params.branchName || 'Hinjawadi Branch, Pune', canvas.width / 2, 114);

  ctx.fillStyle = '#86EFAC';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('SCAN TO VIEW DIGITAL MENU & ORDER', canvas.width / 2, 148);

  // Table title
  ctx.fillStyle = '#15803D';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText(params.tableName, canvas.width / 2, 232);

  // Draw QR code inside clean white frame
  await new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(100, 260, 440, 440);
      ctx.strokeStyle = '#E7E5E4';
      ctx.lineWidth = 2;
      ctx.strokeRect(100, 260, 440, 440);
      ctx.drawImage(img, 112, 272, 416, 416);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = qrImgSrc;
  });

  ctx.fillStyle = '#44403C';
  ctx.font = '600 20px sans-serif';
  ctx.fillText('1. Scan QR   •   2. Add Dishes   •   3. Order on WhatsApp', canvas.width / 2, 754);

  ctx.fillStyle = '#78716C';
  ctx.font = '400 15px monospace';
  ctx.fillText(`Table ${String(params.tableNumber).padStart(2, '0')} · Powered by Intrahelp`, canvas.width / 2, 796);

  const link = document.createElement('a');
  link.download = `cafe-durga-table-${String(params.tableNumber).padStart(2, '0')}-qr.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

import QRCode from 'qrcode';

export async function generateQrDataUrl(url: string, width = 320): Promise<string> {
  return QRCode.toDataURL(url, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

// Generates a crisp printable PNG card containing Restaurant Name + QR Code + Table Label
export async function generateLabeledQrCardPng(params: {
  restaurantName: string;
  tableName: string;
  url: string;
}): Promise<string> {
  const qrDataUrl = await generateQrDataUrl(params.url, 520);
  const canvas = document.createElement('canvas');
  canvas.width = 680;
  canvas.height = 880;
  const ctx = canvas.getContext('2d');
  if (!ctx) return qrDataUrl;

  // Clean card background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle hairline frame
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  // Top emerald accent bar
  ctx.fillStyle = '#15803d';
  ctx.fillRect(20, 20, canvas.width - 40, 14);

  // Restaurant Name
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 34px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(params.restaurantName.slice(0, 32), canvas.width / 2, 102);

  // Subtitle
  ctx.fillStyle = '#475569';
  ctx.font = '500 20px "DM Sans", sans-serif';
  ctx.fillText('Scan to view digital menu & order', canvas.width / 2, 140);

  // QR Image
  await new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 90, 175, 500, 500);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = qrDataUrl;
  });

  // Table Label Box
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(140, 710, 400, 74);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.tableName, canvas.width / 2, 758);

  // Footer
  ctx.fillStyle = '#64748b';
  ctx.font = '500 16px "DM Sans", sans-serif';
  ctx.fillText('Powered by Intrahelp', canvas.width / 2, 830);

  return canvas.toDataURL('image/png');
}

export function triggerFileDownload(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

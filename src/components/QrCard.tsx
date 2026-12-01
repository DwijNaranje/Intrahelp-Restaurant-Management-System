import React, { useEffect, useState } from 'react';
import { Copy, Check, Download, ExternalLink, RefreshCw } from 'lucide-react';
import {
  generateLabeledQrCardPng,
  generateQrDataUrl,
  triggerFileDownload,
} from '../lib/qr.ts';

interface QrCardProps {
  restaurantName: string;
  tableName: string;
  tableNumber?: number;
  qrVersion?: number;
  menuPath: string;
  onPreviewMenu?: (path: string) => void;
  onRegenerate?: () => Promise<void> | void;
  compact?: boolean;
}

export const QrCard: React.FC<QrCardProps> = ({
  restaurantName,
  tableName,
  tableNumber,
  qrVersion = 1,
  menuPath,
  onPreviewMenu,
  onRegenerate,
  compact = false,
}) => {
  const [qrSrc, setQrSrc] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const effectiveUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${menuPath}` : menuPath;

  useEffect(() => {
    let active = true;
    generateQrDataUrl(effectiveUrl, 260)
      .then((src) => {
        if (active) setQrSrc(src);
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [effectiveUrl]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const cardPng = await generateLabeledQrCardPng({
        restaurantName,
        tableName,
        url: effectiveUrl,
      });
      const safeName = `${restaurantName}-${tableName}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-');
      triggerFileDownload(cardPng, `${safeName}-qr.png`);
    } finally {
      setDownloading(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(effectiveUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleRegenerate = async () => {
    if (!onRegenerate) return;
    setRegenerating(true);
    try {
      await onRegenerate();
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col items-center text-center print-break-avoid">
      <p className="text-xs font-medium text-slate-500 truncate max-w-full">{restaurantName}</p>
      <h4 className="text-base font-semibold text-slate-900 mt-0.5">{tableName}</h4>
      <p className="text-xs text-slate-400 tabular-nums mt-0.5 no-print">
        {tableNumber ? `Table #${tableNumber}` : 'Digital Menu'} · v{qrVersion}
      </p>

      <div className="my-4 p-3 bg-white border border-slate-200 rounded-lg">
        {qrSrc ? (
          <img
            src={qrSrc}
            alt={`QR code for ${restaurantName} ${tableName}`}
            className={compact ? 'w-36 h-36' : 'w-44 h-44'}
          />
        ) : (
          <div
            className={`${compact ? 'w-36 h-36' : 'w-44 h-44'} bg-slate-100 rounded`}
            aria-label="Generating QR code"
          />
        )}
      </div>

      <p className="text-xs text-slate-500 mb-3 print-only hidden">
        Scan to view menu &amp; order on WhatsApp
      </p>

      <p className="text-[11px] font-mono text-slate-400 truncate max-w-full mb-3 no-print">
        {menuPath}
      </p>

      <div className="w-full flex items-center gap-1.5 no-print">
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap min-h-[38px]"
        >
          <Download className="w-3.5 h-3.5" />
          {downloading ? 'Saving...' : 'Download PNG'}
        </button>
        <button
          type="button"
          onClick={handleCopy}
          title="Copy table menu link"
          aria-label="Copy table menu link"
          className="inline-flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[38px] min-w-[38px]"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
        {onRegenerate && (
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={regenerating}
            title="Regenerate QR code version"
            aria-label="Regenerate QR code version"
            className="inline-flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[38px] min-w-[38px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
          </button>
        )}
        {onPreviewMenu && (
          <button
            type="button"
            onClick={() => onPreviewMenu(menuPath)}
            title="Open live customer QR menu"
            aria-label="Open live customer QR menu"
            className="inline-flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[38px] min-w-[38px]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

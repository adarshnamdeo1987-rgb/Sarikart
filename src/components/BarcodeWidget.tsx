import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ScanLine, X } from 'lucide-react';
import { encodeCode128B } from '../utils/code128';

export const SvgBarcode: React.FC<{
  code: string;
  height?: number;
  className?: string;
}> = ({ code, height = 34, className = '' }) => {
  const { bars, totalModules } = useMemo(() => encodeCode128B(code), [code]);
  const svgWidth = Math.max(120, Math.round(totalModules * 1.35));

  return (
    <div className={`inline-flex flex-col items-center ${className}`}>
      <svg
        width={svgWidth}
        height={height}
        viewBox={`0 0 ${totalModules} ${height}`}
        preserveAspectRatio="none"
        aria-label={`Code 128 Barcode ${code}`}
        className="max-w-full bg-white"
      >
        <rect width="100%" height="100%" fill="#FFFFFF" />
        {bars.map((r, idx) => (
          <rect key={idx} x={r.x} y={2} width={r.w} height={height - 4} fill="#111111" />
        ))}
      </svg>
      <span className="font-mono text-[10px] tracking-wider text-[#57534E] mt-0.5 tabular-nums">
        {code}
      </span>
    </div>
  );
};

interface BarcodeScannerModalProps {
  title?: string;
  subtitle?: string;
  submitLabel?: string;
  onDetected: (code: string) => void;
  onClose: () => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  title = 'Scan Product Barcode / SKU',
  subtitle = 'Point camera at printed sticker or scan directly using a handheld USB/Bluetooth barcode scanner.',
  submitLabel = 'Verify & Lookup',
  onDetected,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const firedRef = useRef(false);
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let active = true;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access unavailable. Type or scan with a USB barcode gun below.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setScanning(true);
        }

        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts?: { formats: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
            };
          }
        ).BarcodeDetector;

        if (BarcodeDetectorCtor) {
          const detector = new BarcodeDetectorCtor({
            formats: ['code_128', 'ean_13', 'ean_8', 'code_39', 'qr_code'],
          });
          timer = window.setInterval(async () => {
            if (!videoRef.current || !active || firedRef.current) return;
            try {
              const results = await detector.detect(videoRef.current);
              const val = results[0]?.rawValue?.trim();
              if (val) {
                firedRef.current = true;
                onDetected(val);
              }
            } catch {
              // Frame decode skip
            }
          }, 350);
        } else {
          setCameraError(
            'Camera live. If auto-detect is unsupported on this browser, type or scan with a USB barcode scanner below.'
          );
        }
      } catch {
        setCameraError('Camera permission declined or unavailable. Enter or scan SKU/barcode below.');
      }
    }

    void startCamera();
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [onDetected]);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#E5E0D8] p-6">
        <div className="flex items-start justify-between mb-3">
          <div>
            <div className="flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-[#8B1E24]" />
              <h3 className="font-display text-xl font-semibold text-[#1C1917]">{title}</h3>
            </div>
            <p className="text-[11px] text-[#78716C] mt-1">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="p-1 text-[#57534E] hover:text-[#1C1917]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative bg-[#1C1917] aspect-video overflow-hidden mb-4 flex items-center justify-center">
          <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
          {!scanning && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-[#FAF8F5]/80 text-xs px-4 text-center">
              <Camera className="w-6 h-6 mb-2" />
              <span>Initializing mobile/desktop camera feed...</span>
            </div>
          )}
          <div className="pointer-events-none absolute inset-6 border border-[#E2B96F]/70" />
        </div>

        {cameraError && (
          <p className="text-xs text-[#78716C] mb-3">{cameraError}</p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualCode.trim()) onDetected(manualCode.trim());
          }}
          className="flex gap-2"
        >
          <input
            ref={inputRef}
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Scan or type barcode (e.g. 8904123001015)"
            className="flex-1 px-3 py-2 border border-[#E5E0D8] text-sm font-mono focus:outline-none focus:border-[#8B1E24]"
          />
          <button
            type="submit"
            className="px-4 py-2 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B] transition-colors whitespace-nowrap"
          >
            {submitLabel}
          </button>
        </form>
      </div>
    </div>
  );
};

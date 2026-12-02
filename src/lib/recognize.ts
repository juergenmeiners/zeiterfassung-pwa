import type { RecognizedOperation } from '../types';
import { parseOrderText, toRecognized, type RawOperation } from './parseOrder';

export interface RecognitionResult {
  orderNo: string;
  operations: RecognizedOperation[];
}

/** Foto verkleinern (Upload-Größe, OCR-Tempo) und als JPEG liefern */
const prepareImage = async (file: File, maxSide: number, grayscale: boolean): Promise<string> => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas nicht verfügbar');
  if (grayscale) ctx.filter = 'grayscale(1) contrast(1.4)';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
};

const recognizeOffline = async (file: File): Promise<{ orderNo: string; operations: RawOperation[] }> => {
  const image = await prepareImage(file, 2400, true);
  // Erst bei Bedarf laden (Tesseract ist groß). Programm und Sprachdaten kommen aus /ocr
  // (vom eigenen Server, siehe scripts/copy-ocr-assets.mjs), nicht von einem CDN.
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const base = new URL(`${import.meta.env.BASE_URL}ocr/`, window.location.href).href;
  const worker = await createWorker('deu', OEM.LSTM_ONLY, {
    workerPath: `${base}worker.min.js`,
    corePath: base,
    langPath: base.replace(/\/$/, ''),
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const { data } = await worker.recognize(image);
    return parseOrderText(data.text);
  } finally {
    await worker.terminate();
  }
};

const recognizeAi = async (
  file: File,
  accessCode: string,
): Promise<{ orderNo: string; operations: RawOperation[] }> => {
  const dataUrl = await prepareImage(file, 2000, false);
  const res = await fetch('/api/analyze-order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-access-code': accessCode },
    body: JSON.stringify({ image: dataUrl.split(',')[1], mediaType: 'image/jpeg' }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Fehler ${res.status}`);
  const operations: RawOperation[] = (body.operations ?? []).map((op: RawOperation & { tGes: number | null }) => {
    // T-Ges. unlesbar, Rest da → rechnen und zur Prüfung markieren
    if (op.tGes == null && op.qty != null && op.te != null && op.tr != null) {
      return { ...op, tGes: Math.floor((op.tr + (op.qty * op.te) / 1000) * 100) / 100, uncertain: true };
    }
    return { ...op, tGes: op.tGes ?? 0, uncertain: op.qty == null || op.te == null || op.tr == null };
  });
  return { orderNo: body.orderNo ?? '', operations };
};

export const recognizeOrder = async (
  file: File,
  mode: 'offline' | 'ai',
  accessCode: string,
  workplaces: string[],
): Promise<RecognitionResult> => {
  const raw = mode === 'ai' ? await recognizeAi(file, accessCode) : await recognizeOffline(file);
  return { orderNo: raw.orderNo, operations: toRecognized(raw.operations, workplaces, raw.orderNo) };
};

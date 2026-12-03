import {
  API_PREFIX,
  RECEIPT_MAX_BYTES,
  receiptUploadResponseSchema,
  type ReceiptMimeType,
  type ReceiptUploadResponse,
} from '@montra/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { authorizedBlob, authorizedRequest } from './session';

/*
 * Receipts, from /businesses/:businessId/receipts. A photo is shrunk in the
 * browser before it is sent, so a receipt stays a few hundred KB however
 * large the camera's picture was.
 */

const receiptsPath = (businessId: string) =>
  `${API_PREFIX}/businesses/${encodeURIComponent(businessId)}/receipts`;

/** The longest side of a shrunk photo, in pixels: still sharp enough to read the print. */
const LONGEST_SIDE = 1800;
/** Aim for at most this many bytes; larger photos are sent at lower quality. */
const TARGET_BYTES = 350_000;

/** Why a file cannot be used as a receipt. */
export class ReceiptFileError extends Error {
  constructor(readonly reason: 'type' | 'size' | 'image') {
    super(reason);
    this.name = 'ReceiptFileError';
  }
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ReceiptFileError('image'))),
      'image/jpeg',
      quality,
    ),
  );
}

/** A photo, turned upright and shrunk to a JPEG. */
async function shrink(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ReceiptFileError('image');
  }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new ReceiptFileError('image');
  // White under a transparent PNG, as paper.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let blob = await toJpeg(canvas, 0.8);
  for (const quality of [0.65, 0.5]) {
    if (blob.size <= TARGET_BYTES) break;
    blob = await toJpeg(canvas, quality);
  }
  return blob;
}

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new ReceiptFileError('image'));
    reader.readAsDataURL(blob);
  });
}

/** A chosen file as it will be sent: a PDF as it is, any photo shrunk to a JPEG. */
export async function prepareReceipt(
  file: File,
): Promise<{ blob: Blob; mimeType: ReceiptMimeType }> {
  if (file.type === 'application/pdf') {
    if (file.size > RECEIPT_MAX_BYTES) throw new ReceiptFileError('size');
    return { blob: file, mimeType: 'application/pdf' };
  }
  if (!file.type.startsWith('image/')) throw new ReceiptFileError('type');
  const blob = await shrink(file);
  if (blob.size > RECEIPT_MAX_BYTES) throw new ReceiptFileError('size');
  return { blob, mimeType: 'image/jpeg' };
}

/** Keeps the receipt and has it read; its id goes with the transaction when that is saved. */
export async function uploadReceipt(
  businessId: string,
  { blob, mimeType }: { blob: Blob; mimeType: ReceiptMimeType },
  language: 'en' | 'bg',
  signal?: AbortSignal,
): Promise<ReceiptUploadResponse> {
  return authorizedRequest(receiptsPath(businessId), {
    method: 'POST',
    schema: receiptUploadResponseSchema,
    body: { mimeType, data: await base64Of(blob), language },
    signal,
  });
}

/** A receipt's file; a receipt never changes, so it is fetched once. */
export function useReceiptFile(businessId: string, receiptId: string | null) {
  return useQuery({
    queryKey: ['receipt', businessId, receiptId],
    queryFn: ({ signal }) =>
      authorizedBlob(`${receiptsPath(businessId)}/${encodeURIComponent(receiptId!)}`, signal),
    enabled: receiptId !== null,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  });
}

/** One object URL per file shown; receipts are small, so they are kept while the page lives. */
const objectUrls = new WeakMap<Blob, string>();

/** An object URL for a Blob, to show it and open it in a new tab. */
export function useObjectUrl(blob: Blob | null | undefined): string | null {
  return useMemo(() => {
    if (!blob) return null;
    let url = objectUrls.get(blob);
    if (!url) {
      url = URL.createObjectURL(blob);
      objectUrls.set(blob, url);
    }
    return url;
  }, [blob]);
}

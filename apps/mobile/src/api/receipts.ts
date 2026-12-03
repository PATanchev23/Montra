import {
  receiptUploadResponseSchema,
  transactionCategoryListResponseSchema,
  type ReceiptUploadResponse,
} from '@montra/shared';
import { useQuery } from '@tanstack/react-query';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { api, apiFile } from './client';
import { keys } from './queries';

/*
 * Receipts on the phone: a photo from the camera or the library, shrunk here
 * so it stays a few hundred KB, then sent to Montra, which keeps it and reads
 * the transaction on it.
 */

const base = (businessId: string) => `/businesses/${encodeURIComponent(businessId)}`;

/** The longest side of a sent photo: still sharp enough to read the print. */
const LONGEST_SIDE = 1800;

export type ReceiptSource = 'camera' | 'library';

/** A photo ready to send: shown from `uri`, sent as `base64`. */
export interface ReceiptPhoto {
  uri: string;
  base64: string;
}

/**
 * Asks for the camera (or the library) and returns the photo taken or
 * chosen, shrunk; null when the person cancels, 'denied' without permission.
 */
export async function pickReceipt(source: ReceiptSource): Promise<ReceiptPhoto | null | 'denied'> {
  const permission =
    source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return 'denied';
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;

  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > LONGEST_SIDE) {
    context.resize(
      asset.width >= asset.height
        ? { width: LONGEST_SIDE, height: null }
        : { width: null, height: LONGEST_SIDE },
    );
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  if (!saved.base64) throw new Error('The photo could not be read.');
  return { uri: saved.uri, base64: saved.base64 };
}

/** Keeps the receipt and has it read; its id goes with the transaction when that is saved. */
export function uploadReceipt(
  businessId: string,
  photo: ReceiptPhoto,
  language: 'en' | 'bg',
): Promise<ReceiptUploadResponse> {
  return api(`${base(businessId)}/receipts`, receiptUploadResponseSchema, {
    method: 'POST',
    body: { mimeType: 'image/jpeg', data: photo.base64, language },
  });
}

/** A saved receipt, to show; a receipt never changes, so it is fetched once. */
export function useReceipt(businessId: string, receiptId: string | null) {
  return useQuery({
    queryKey: [...keys.all(businessId), 'receipt', receiptId],
    queryFn: () => apiFile(`${base(businessId)}/receipts/${encodeURIComponent(receiptId!)}`),
    enabled: receiptId !== null,
    staleTime: Infinity,
  });
}

/** The categories the business uses, most used first, to suggest. */
export function useCategories(businessId: string) {
  return useQuery({
    queryKey: [...keys.all(businessId), 'categories'],
    queryFn: () =>
      api(`${base(businessId)}/transactions/categories`, transactionCategoryListResponseSchema),
    select: (data) =>
      [...data.items]
        .sort((a, b) => b.incomeCount + b.expenseCount - (a.incomeCount + a.expenseCount))
        .map((item) => ({ name: item.name, income: item.incomeCount > item.expenseCount })),
  });
}

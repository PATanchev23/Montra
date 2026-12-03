import {
  API_PREFIX,
  reviewResponseSchema,
  transactionSchema,
  type ReceiptUploadResponse,
  type ReviewKind,
} from '@montra/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { memberKeys } from './members';
import { prepareReceipt, uploadReceipt } from './receipts';
import { authorizedRequest } from './session';
import { transactionKeys } from './transactions';

/*
 * The review inbox on an accountant's clients page: what to check in each
 * client's books for a month, and the fixes, made with the normal endpoints
 * of whichever client the flag belongs to.
 */

export const reviewKeys = {
  all: ['review'] as const,
  month: (month: string) => ['review', month] as const,
};

const business = (businessId: string) =>
  `${API_PREFIX}/businesses/${encodeURIComponent(businessId)}`;

export function useReview(month: string, enabled = true) {
  return useQuery({
    queryKey: reviewKeys.month(month),
    queryFn: ({ signal }) =>
      authorizedRequest(`${API_PREFIX}/clients/review?month=${month}`, {
        schema: reviewResponseSchema,
        signal,
      }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export type ReviewFix =
  /** "Looks right": not asked about again. */
  | { kind: 'check'; flag: ReviewKind; transactionIds: string[] }
  | { kind: 'category'; transactionId: string; category: string }
  /** The receipt's figures in place of the ones typed in. */
  | { kind: 'correct'; transactionId: string; amountCents?: number; date?: string }
  /** The later copy of a payment entered twice. */
  | { kind: 'delete'; transactionId: string }
  | { kind: 'receipt'; transactionId: string; file: File; language: 'en' | 'bg' };

/** Fixes one flag in its client's books; the receipt fix answers with what the receipt reads. */
export function useReviewFix() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      businessId,
      fix,
    }: {
      businessId: string;
      fix: ReviewFix;
    }): Promise<ReceiptUploadResponse | null> => {
      const transaction = (id: string) =>
        `${business(businessId)}/transactions/${encodeURIComponent(id)}`;
      switch (fix.kind) {
        case 'check':
          await authorizedRequest(`${business(businessId)}/review/checks`, {
            method: 'PUT',
            body: { kind: fix.flag, transactionIds: fix.transactionIds, checked: true },
            schema: z.unknown(),
          });
          return null;
        case 'category':
          await authorizedRequest(transaction(fix.transactionId), {
            method: 'PATCH',
            body: { category: fix.category },
            schema: transactionSchema,
          });
          return null;
        case 'correct':
          await authorizedRequest(transaction(fix.transactionId), {
            method: 'PATCH',
            body: {
              ...(fix.amountCents !== undefined && { amountCents: fix.amountCents }),
              ...(fix.date !== undefined && { date: fix.date }),
            },
            schema: transactionSchema,
          });
          return null;
        case 'delete':
          await authorizedRequest(transaction(fix.transactionId), {
            method: 'DELETE',
            schema: z.unknown(),
          });
          return null;
        case 'receipt': {
          const read = await uploadReceipt(
            businessId,
            await prepareReceipt(fix.file),
            fix.language,
          );
          await authorizedRequest(transaction(fix.transactionId), {
            method: 'PATCH',
            body: { receiptId: read.receiptId },
            schema: transactionSchema,
          });
          return read;
        }
      }
    },
    onSuccess: (_result, { businessId }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: reviewKeys.all }),
        queryClient.invalidateQueries({ queryKey: memberKeys.clients }),
        queryClient.invalidateQueries({ queryKey: transactionKeys.all(businessId) }),
      ]),
  });
}

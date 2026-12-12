import {
  API_PREFIX,
  categoryRuleListResponseSchema,
  createCategoryRuleResponseSchema,
  mergeCategoriesResponseSchema,
  type CreateCategoryRuleRequest,
  type MergeCategoriesRequest,
} from '@montra/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { authorizedRequest } from './session';
import { transactionKeys } from './transactions';

/*
 * Tidying categories: merging names that mean one category, and rules that
 * file transactions by what they mention. Both can move transactions to
 * another category, so they refresh everything computed from them.
 */

const base = (businessId: string) =>
  `${API_PREFIX}/businesses/${encodeURIComponent(businessId)}/categories`;

export const categoryKeys = {
  rules: (businessId: string) => [...transactionKeys.all(businessId), 'category-rules'] as const,
};

export function useCategoryRules(businessId: string) {
  return useQuery({
    queryKey: categoryKeys.rules(businessId),
    queryFn: ({ signal }) =>
      authorizedRequest(`${base(businessId)}/rules`, {
        schema: categoryRuleListResponseSchema,
        signal,
      }),
  });
}

function useRefresh(businessId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: transactionKeys.all(businessId) });
}

export function useMergeCategories(businessId: string) {
  const refresh = useRefresh(businessId);
  return useMutation({
    mutationFn: (body: MergeCategoriesRequest) =>
      authorizedRequest(`${base(businessId)}/merge`, {
        method: 'POST',
        body,
        schema: mergeCategoriesResponseSchema,
      }),
    onSuccess: refresh,
  });
}

export function useCreateCategoryRule(businessId: string) {
  const refresh = useRefresh(businessId);
  return useMutation({
    mutationFn: (body: CreateCategoryRuleRequest) =>
      authorizedRequest(`${base(businessId)}/rules`, {
        method: 'POST',
        body,
        schema: createCategoryRuleResponseSchema,
      }),
    onSuccess: refresh,
  });
}

export function useDeleteCategoryRule(businessId: string) {
  const refresh = useRefresh(businessId);
  return useMutation({
    mutationFn: (ruleId: string) =>
      authorizedRequest(`${base(businessId)}/rules/${encodeURIComponent(ruleId)}`, {
        method: 'DELETE',
        // 204: no body.
        schema: z.unknown(),
      }),
    onSuccess: refresh,
  });
}

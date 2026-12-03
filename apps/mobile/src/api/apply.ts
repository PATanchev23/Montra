import {
  budgetMonthResponseSchema,
  cashFlowResponseSchema,
  type AssistantAction,
  type CashSettingsRequest,
} from '@montra/shared';
import type { QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { noteBalanceChange } from '../balanceChange';
import { api } from './client';
import { keys } from './queries';

/*
 * A change Ask Montra proposed, made once the reader presses Apply: through
 * the same endpoints the website uses, so the API checks the role and the
 * values again. Budgets and the cash settings are read fresh first, since
 * their endpoints replace the whole set and must not undo an edit made since.
 */

const base = (businessId: string) => `/businesses/${encodeURIComponent(businessId)}`;
const done = z.unknown();

export async function applyAction(
  businessId: string,
  action: AssistantAction,
  queryClient: QueryClient,
): Promise<void> {
  const b = base(businessId);
  switch (action.kind) {
    case 'set_budgets': {
      const current = await api(`${b}/budgets`, budgetMonthResponseSchema);
      const limits = new Map(
        current.categories
          .filter((c) => c.limitCents !== null)
          .map((c) => [
            c.category.toLocaleLowerCase('en'),
            { category: c.category, limitCents: c.limitCents! },
          ]),
      );
      for (const change of action.changes) {
        const key = change.category.trim().toLocaleLowerCase('en');
        if (change.limitCents === null) limits.delete(key);
        else
          limits.set(key, {
            // An existing budget keeps its spelling.
            category: limits.get(key)?.category ?? change.category.trim(),
            limitCents: change.limitCents,
          });
      }
      await api(`${b}/budgets`, done, { method: 'PUT', body: { limits: [...limits.values()] } });
      break;
    }
    case 'add_transaction':
      await api(`${b}/transactions`, done, {
        method: 'POST',
        body: { ...action.transaction, ...(action.receiptId && { receiptId: action.receiptId }) },
      });
      noteBalanceChange(
        queryClient,
        businessId,
        action.transaction.type,
        action.transaction.amountCents,
      );
      break;
    case 'update_transaction':
      await api(`${b}/transactions/${encodeURIComponent(action.target.id)}`, done, {
        method: 'PATCH',
        body: action.changes,
      });
      break;
    case 'delete_transaction':
      await api(`${b}/transactions/${encodeURIComponent(action.target.id)}`, done, {
        method: 'DELETE',
      });
      break;
    case 'update_cash_settings': {
      const { settings } = await api(`${b}/cash-flow`, cashFlowResponseSchema);
      const balanceChanges = action.balanceCents !== undefined;
      const request: CashSettingsRequest = {
        balanceCents: balanceChanges ? action.balanceCents! : settings.balanceCents,
        // A new balance is as of the day given (today when none); an unchanged one keeps its day.
        balanceDate: balanceChanges ? action.balanceDate : settings.balanceDate,
        lowBalanceThresholdCents:
          action.lowBalanceThresholdCents !== undefined
            ? action.lowBalanceThresholdCents
            : settings.lowBalanceThresholdCents,
      };
      await api(`${b}/cash-settings`, done, { method: 'PUT', body: request });
      break;
    }
    case 'create_scenario':
      // The phone has no Simulations page; the API does not offer one here.
      throw new Error('Scenarios are saved on the web.');
  }
  // Every screen shows the books as they now are.
  await queryClient.invalidateQueries({ queryKey: keys.all(businessId) });
}

const units = (cents: number) => (cents / 100).toFixed(2);

/** A change as the model is told about it in later turns (in English, like its instructions). */
export function describeAction(action: AssistantAction): string {
  switch (action.kind) {
    case 'set_budgets':
      return action.changes
        .map((c) =>
          c.limitCents === null
            ? `remove the ${c.category} budget`
            : `set the ${c.category} budget to ${units(c.limitCents)} a month`,
        )
        .join('; ');
    case 'add_transaction': {
      const t = action.transaction;
      return `add ${t.type.toLowerCase()} "${t.description}" (${t.category}) of ${units(t.amountCents)} on ${t.date}${action.receiptId ? ` with receipt ${action.receiptId}` : ''}`;
    }
    case 'update_transaction':
      return `edit transaction "${action.target.description}" (${action.target.date}): ${JSON.stringify(action.changes)}`;
    case 'delete_transaction':
      return `delete transaction "${action.target.description}" of ${units(action.target.amountCents)} on ${action.target.date}`;
    case 'update_cash_settings':
      return [
        action.balanceCents !== undefined &&
          `bank balance ${action.balanceCents === null ? 'cleared' : units(action.balanceCents)}`,
        action.lowBalanceThresholdCents !== undefined &&
          `low-balance warning ${action.lowBalanceThresholdCents === null ? 'off' : units(action.lowBalanceThresholdCents)}`,
      ]
        .filter(Boolean)
        .join(', ');
    case 'create_scenario':
      return `save the scenario "${action.name}"`;
  }
}

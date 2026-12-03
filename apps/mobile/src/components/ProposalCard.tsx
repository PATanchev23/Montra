import type { AssistantAction } from '@montra/shared';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import type { Proposal } from '../api/assistant';
import { useBudgets, useCashFlow } from '../api/queries';
import { useFormat } from '../i18n/format';
import { useT } from '../i18n';
import { radius, space, touch, useColors } from '../theme';
import { Icon } from './Icon';
import { Press } from './Pressable';
import { Text } from './Text';

type Line = { label: string; before?: string; after: string };

/**
 * A change Ask Montra proposed: what it would change, beside what it replaces,
 * and Apply or Dismiss. Nothing changes until Apply, as on the website.
 */
export function ProposalCard({
  proposal,
  businessId,
  currency,
  onApply,
  onDismiss,
}: {
  proposal: Proposal;
  businessId: string;
  currency: string;
  onApply: () => void;
  onDismiss: () => void;
}) {
  const c = useColors();
  const p = useT().ask.proposal;
  const { action, status } = proposal;
  const lines = useLines(action, businessId, currency);
  const title = {
    set_budgets: p.setBudgets,
    add_transaction: p.addTransaction,
    update_transaction: p.updateTransaction,
    delete_transaction: p.deleteTransaction,
    update_cash_settings: p.cashSettings,
    create_scenario: p.scenario,
  }[action.kind];

  return (
    <View
      accessibilityLabel={`${p.label}: ${title}`}
      style={[
        styles.card,
        { backgroundColor: c.raised, borderColor: c.line },
        status === 'dismissed' && { opacity: 0.6 },
      ]}
    >
      <View style={styles.head}>
        <Text variant="caption" tone="muted" weight="500">
          {p.label}
        </Text>
        <Text variant="headline">{title}</Text>
      </View>

      <View style={styles.lines}>
        {lines.map((line, i) => (
          <View key={i} style={styles.line}>
            <Text variant="subhead" tone="muted" numberOfLines={1} style={styles.label}>
              {line.label}
            </Text>
            <View style={styles.values}>
              {line.before !== undefined && line.before !== line.after && (
                <Text
                  variant="subhead"
                  tone="muted"
                  numeric
                  style={{ textDecorationLine: 'line-through' }}
                >
                  {line.before}
                </Text>
              )}
              <Text variant="subhead" weight="600" numeric style={styles.after}>
                {line.after}
              </Text>
            </View>
          </View>
        ))}
      </View>

      {status === 'failed' && proposal.error && (
        <Text variant="subhead" tone="negative" accessibilityRole="alert">
          {p.failed} {proposal.error}
        </Text>
      )}

      {status === 'applied' ? (
        <View style={styles.result}>
          <Icon name="check" size={16} color={c.ink} weight="semibold" />
          <Text variant="subhead" weight="600">
            {p.applied}
          </Text>
        </View>
      ) : status === 'dismissed' ? (
        <Text variant="subhead" tone="muted">
          {p.dismissed}
        </Text>
      ) : (
        <View style={styles.buttons}>
          <Press
            haptic
            onPress={onApply}
            disabled={status === 'applying'}
            accessibilityState={{ disabled: status === 'applying', busy: status === 'applying' }}
            style={[styles.apply, { backgroundColor: c.accent }]}
          >
            {status === 'applying' && <ActivityIndicator size="small" color={c.accentInk} />}
            <Text variant="subhead" weight="600" tone="accentInk">
              {status === 'applying' ? p.applying : status === 'failed' ? p.retry : p.apply}
            </Text>
          </Press>
          <Press
            onPress={onDismiss}
            disabled={status === 'applying'}
            style={[styles.dismiss, { backgroundColor: c.hover }]}
          >
            <Text variant="subhead" weight="500">
              {p.dismiss}
            </Text>
          </Press>
        </View>
      )}
    </View>
  );
}

/** What the change would do, in rows, with today's value where it replaces one. */
function useLines(action: AssistantAction, businessId: string, currency: string): Line[] {
  const p = useT().ask.proposal;
  const f = useFormat();
  const budgets = useBudgets(businessId);
  const cash = useCashFlow(businessId);
  const money = (cents: number) => f.money(cents, currency);
  const kind = (type: 'INCOME' | 'EXPENSE') => (type === 'INCOME' ? p.income : p.expense);

  switch (action.kind) {
    case 'set_budgets': {
      const today = new Map(
        (budgets.data?.categories ?? [])
          .filter((x) => x.limitCents !== null)
          .map((x) => [x.category.toLocaleLowerCase('en'), x.limitCents!]),
      );
      return action.changes.map((change) => {
        const was = today.get(change.category.trim().toLocaleLowerCase('en'));
        return {
          label: change.category,
          before: budgets.data
            ? was === undefined
              ? p.noBudget
              : p.perMonth(f.money(was, currency, { whole: true }))
            : undefined,
          after:
            change.limitCents === null
              ? p.removeBudget
              : p.perMonth(f.money(change.limitCents, currency, { whole: true })),
        };
      });
    }
    case 'add_transaction': {
      const t = action.transaction;
      return [
        { label: p.description, after: t.description },
        {
          label: p.amount,
          after: f.money(t.type === 'INCOME' ? t.amountCents : -t.amountCents, currency, {
            sign: true,
          }),
        },
        { label: p.type, after: kind(t.type) },
        { label: p.category, after: t.category },
        { label: p.date, after: f.dayMonth(t.date) },
        ...(action.receiptId ? [{ label: p.receipt, after: p.kept }] : []),
      ];
    }
    case 'update_transaction': {
      const { target, changes } = action;
      const rows: Line[] = [{ label: p.description, after: target.description }];
      if (changes.description !== undefined)
        rows[0] = { label: p.description, before: target.description, after: changes.description };
      if (changes.amountCents !== undefined)
        rows.push({
          label: p.amount,
          before: money(target.amountCents),
          after: money(changes.amountCents),
        });
      if (changes.type !== undefined)
        rows.push({ label: p.type, before: kind(target.type), after: kind(changes.type) });
      if (changes.category !== undefined)
        rows.push({ label: p.category, before: target.category, after: changes.category });
      if (changes.date !== undefined)
        rows.push({
          label: p.date,
          before: f.dayMonth(target.date),
          after: f.dayMonth(changes.date),
        });
      return rows;
    }
    case 'delete_transaction': {
      const t = action.target;
      return [
        { label: p.description, after: t.description },
        {
          label: p.amount,
          after: f.money(t.type === 'INCOME' ? t.amountCents : -t.amountCents, currency, {
            sign: true,
          }),
        },
        { label: p.date, after: f.dayMonth(t.date) },
      ];
    }
    case 'update_cash_settings': {
      const settings = cash.data?.settings;
      const rows: Line[] = [];
      if (action.balanceCents !== undefined)
        rows.push({
          label: p.balance,
          before: settings
            ? settings.balanceCents === null
              ? p.notSet
              : money(settings.balanceCents)
            : undefined,
          after:
            action.balanceCents === null
              ? p.notSet
              : `${money(action.balanceCents)}${action.balanceDate ? ` ${p.balanceOn(f.dayMonth(action.balanceDate))}` : ''}`,
        });
      if (action.lowBalanceThresholdCents !== undefined)
        rows.push({
          label: p.warning,
          before: settings
            ? settings.lowBalanceThresholdCents === null
              ? p.off
              : money(settings.lowBalanceThresholdCents)
            : undefined,
          after:
            action.lowBalanceThresholdCents === null
              ? p.off
              : money(action.lowBalanceThresholdCents),
        });
      return rows;
    }
    case 'create_scenario':
      return [{ label: action.name, after: p.onWeb }];
  }
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.field,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.lg,
    gap: space.md,
  },
  head: { gap: 2 },
  lines: { gap: space.sm },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  label: { flexShrink: 1, minWidth: 72 },
  values: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    columnGap: space.sm,
  },
  after: { textAlign: 'right', flexShrink: 1 },
  result: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  buttons: { flexDirection: 'row', gap: space.sm },
  apply: {
    minHeight: touch,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  dismiss: {
    minHeight: touch,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

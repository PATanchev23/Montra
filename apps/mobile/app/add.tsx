import type { TransactionType } from '@montra/shared';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useReducedMotion,
} from 'react-native-reanimated';
import { errorText } from '../src/api/client';
import { useAddTransaction, useCategories } from '../src/api/queries';
import { Press } from '../src/components/Pressable';
import { Segmented } from '../src/components/Segmented';
import { Text } from '../src/components/Text';
import { useFormat } from '../src/i18n/format';
import { useT } from '../src/i18n';
import { useCurrent } from '../src/session';
import { radius, space, tabular, type, useColors } from '../src/theme';

/** "12,50" or "12.50" → 1250 cents; null when it is not an amount. */
function toCents(text: string): number | null {
  const m = /^\s*(\d{1,9})(?:[.,](\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return cents > 0 ? cents : null;
}

const isoToday = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** Adding a transaction in a sheet: direction, amount, what, which category and when. */
export default function AddTransaction() {
  const { membership } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const f = useFormat();
  const reduced = useReducedMotion();
  const add = useAddTransaction(businessId);
  const categories = useCategories(businessId);

  const [kind, setKind] = useState<TransactionType>('EXPENSE');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [date, setDate] = useState(isoToday());
  const [showPicker, setShowPicker] = useState(Platform.OS === 'ios');
  const [tried, setTried] = useState(false);
  const descriptionRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const cents = toCents(amount);
  const errors = {
    amount: cents === null ? t.add.needAmount : null,
    description: description.trim() ? null : t.add.needDescription,
    category: category.trim() ? null : t.add.needCategory,
  };
  const valid = !errors.amount && !errors.description && !errors.category;

  // The categories this business uses for this direction, most used first.
  const suggestions = useMemo(
    () =>
      (categories.data?.items ?? [])
        .map((cat) => ({
          name: cat.name,
          n: kind === 'INCOME' ? cat.incomeCount : cat.expenseCount,
        }))
        .filter(
          (cat) => cat.n > 0 && cat.name.toLowerCase().includes(category.trim().toLowerCase()),
        )
        .sort((a, b) => b.n - a.n)
        .slice(0, 6),
    [categories.data, kind, category],
  );

  const save = () => {
    setTried(true);
    if (!valid || cents === null) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    add.mutate(
      {
        type: kind,
        amountCents: cents,
        description: description.trim(),
        category: category.trim(),
        date,
        currency,
      },
      {
        onSuccess: () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          router.back();
        },
      },
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.surface }}>
      <View style={styles.bar}>
        <Press onPress={() => router.back()} style={styles.barButton} hitSlop={6}>
          <Text variant="body" tone="ink2">
            {t.common.cancel}
          </Text>
        </Press>
        <Text variant="headline">{t.add.title}</Text>
        <Press onPress={save} disabled={add.isPending} style={styles.barButton} hitSlop={6}>
          <Text variant="body" weight="600" style={{ opacity: add.isPending ? 0.45 : 1 }}>
            {add.isPending ? t.add.saving : t.add.save}
          </Text>
        </Press>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Segmented
          values={[t.add.moneyOut, t.add.moneyIn]}
          selected={kind === 'EXPENSE' ? 0 : 1}
          onChange={(i) => setKind(i === 0 ? 'EXPENSE' : 'INCOME')}
        />

        <View style={styles.amountBlock}>
          <Text variant="footnote" tone="muted">
            {t.add.amount}
          </Text>
          <View style={styles.amountRow}>
            <Text style={[type.largeTitle, { color: kind === 'INCOME' ? c.positive : c.ink }]}>
              {kind === 'INCOME' ? '+' : '−'}
            </Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="0,00"
              placeholderTextColor={c.faint}
              keyboardType="decimal-pad"
              autoFocus
              returnKeyType="next"
              onSubmitEditing={() => descriptionRef.current?.focus()}
              accessibilityLabel={t.add.amount}
              style={[
                type.balance,
                tabular,
                styles.amountInput,
                { color: kind === 'INCOME' ? c.positive : c.ink },
              ]}
            />
            <Text variant="title" tone="muted">
              {currency}
            </Text>
          </View>
          {cents !== null && (
            <Text variant="footnote" tone="muted" numeric>
              {f.money(cents, currency)}
            </Text>
          )}
          {tried && errors.amount && <Hint text={errors.amount} />}
        </View>

        <Field
          label={t.add.description}
          error={tried ? errors.description : null}
          input={
            <TextInput
              ref={descriptionRef}
              value={description}
              onChangeText={setDescription}
              placeholder={t.add.descriptionPlaceholder}
              placeholderTextColor={c.faint}
              returnKeyType="next"
              maxLength={200}
              style={[
                type.body,
                styles.input,
                { color: c.ink, borderColor: c.lineStrong, backgroundColor: c.raised },
              ]}
            />
          }
        />

        <Field
          label={t.add.category}
          error={tried ? errors.category : null}
          input={
            <TextInput
              value={category}
              onChangeText={setCategory}
              placeholder={t.add.categoryPlaceholder}
              placeholderTextColor={c.faint}
              maxLength={60}
              style={[
                type.body,
                styles.input,
                { color: c.ink, borderColor: c.lineStrong, backgroundColor: c.raised },
              ]}
            />
          }
        />
        {suggestions.length > 0 && (
          <Animated.View
            layout={reduced ? undefined : LinearTransition.duration(200)}
            style={styles.chips}
          >
            {suggestions.map((s) => {
              const on = s.name.toLowerCase() === category.trim().toLowerCase();
              return (
                <Animated.View
                  key={s.name}
                  entering={reduced ? undefined : FadeIn.duration(160)}
                  exiting={reduced ? undefined : FadeOut.duration(120)}
                >
                  <Press
                    haptic
                    onPress={() => setCategory(s.name)}
                    style={[styles.chip, { backgroundColor: on ? c.accent : c.hover }]}
                    accessibilityState={{ selected: on }}
                  >
                    <Text variant="subhead" tone={on ? 'accentInk' : 'ink2'}>
                      {s.name}
                    </Text>
                  </Press>
                </Animated.View>
              );
            })}
          </Animated.View>
        )}

        <View style={styles.dateRow}>
          <Text variant="callout">{t.add.date}</Text>
          {Platform.OS === 'ios' || showPicker ? (
            <DateTimePicker
              value={new Date(`${date}T12:00:00`)}
              mode="date"
              display={Platform.OS === 'ios' ? 'compact' : 'default'}
              maximumDate={new Date(2199, 11, 31)}
              minimumDate={new Date(1900, 0, 1)}
              onValueChange={(_event, selected) => {
                if (Platform.OS !== 'ios') setShowPicker(false);
                const local = new Date(selected.getTime() - selected.getTimezoneOffset() * 60_000);
                setDate(local.toISOString().slice(0, 10));
              }}
              onDismiss={() => {
                if (Platform.OS !== 'ios') setShowPicker(false);
              }}
            />
          ) : (
            <Press
              onPress={() => setShowPicker(true)}
              style={[styles.dateButton, { backgroundColor: c.hover }]}
            >
              <Text variant="callout" numeric>
                {f.dayMonth(date)}
              </Text>
            </Press>
          )}
        </View>

        {add.error && (
          <Text variant="footnote" tone="negative" accessibilityRole="alert">
            {errorText(add.error)}
          </Text>
        )}

        <Press
          onPress={save}
          disabled={add.isPending}
          style={[styles.primary, { backgroundColor: c.accent, opacity: add.isPending ? 0.6 : 1 }]}
        >
          <Text variant="headline" tone="accentInk">
            {add.isPending ? t.add.saving : t.add.save}
          </Text>
        </Press>
      </ScrollView>
    </View>
  );
}

function Field({
  label,
  input,
  error,
}: {
  label: string;
  input: React.ReactNode;
  error: string | null;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text variant="footnote" tone="muted">
        {label}
      </Text>
      {input}
      {error && <Hint text={error} />}
    </View>
  );
}

function Hint({ text }: { text: string }) {
  return (
    <Text variant="footnote" tone="negative" accessibilityRole="alert">
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.sm,
    paddingTop: space.md,
  },
  barButton: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { padding: space.lg, gap: space.lg, paddingBottom: 60 },
  amountBlock: { gap: 2, paddingVertical: space.sm },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  amountInput: { flex: 1, padding: 0 },
  input: {
    minHeight: 48,
    borderRadius: radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: -space.sm },
  chip: {
    minHeight: 36,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  dateButton: {
    minHeight: 40,
    borderRadius: radius.control,
    paddingHorizontal: space.md,
    justifyContent: 'center',
  },
  primary: {
    minHeight: 52,
    borderRadius: radius.field,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.sm,
  },
});

import {
  newTransactionRequestSchema,
  toCents,
  transactionSchema,
  type ReceiptUploadResponse,
  type TransactionType,
} from '@montra/shared';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Stack, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { api, errorText } from '../src/api/client';
import { keys } from '../src/api/queries';
import { noteBalanceChange } from '../src/balanceChange';
import {
  pickReceipt,
  uploadReceipt,
  useCategories,
  type ReceiptPhoto,
  type ReceiptSource,
} from '../src/api/receipts';
import { Icon } from '../src/components/Icon';
import { Press } from '../src/components/Pressable';
import { Segmented } from '../src/components/Segmented';
import { Text } from '../src/components/Text';
import { useFormat } from '../src/i18n/format';
import { localeOf, useLanguage, useT } from '../src/i18n';
import { useCurrent } from '../src/session';
import { radius, space, tabular, touch, type, useColors } from '../src/theme';

const TYPES: TransactionType[] = ['EXPENSE', 'INCOME'];

/** A device date as yyyy-mm-dd, and back. */
const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
};

/** "42.60", "42,6" or "1 250" as cents; null when it is not an amount. */
function centsOf(text: string): number | null {
  const compact = text.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(compact)) return null;
  const cents = toCents(Number(compact));
  return cents > 0 && Number.isSafeInteger(cents) ? cents : null;
}

type Field = 'amount' | 'description' | 'category';

type Receipt =
  | { state: 'reading'; photo: ReceiptPhoto; source: ReceiptSource }
  | { state: 'ready'; photo: ReceiptPhoto; source: ReceiptSource; id: string; note: string };

/**
 * A new transaction, typed in or read off a receipt. With a receipt, Montra
 * fills the form in; the person checks it and saves, and the receipt is kept
 * with the transaction.
 */
export default function AddTransaction() {
  const { membership } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const a = t.add;
  const f = useFormat();
  const language = useLanguage();
  const router = useRouter();
  const queryClient = useQueryClient();
  const reduced = useReducedMotion();
  const categories = useCategories(businessId);

  const [kind, setKind] = useState(0);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [date, setDate] = useState(() => isoOf(new Date()));
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [receiptProblem, setReceiptProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [focused, setFocused] = useState<Field | null>(null);
  const descriptionRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const categoryRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const attempt = useRef(0);

  const field = (name: Field) => ({
    onFocus: () => setFocused(name),
    onBlur: () => setFocused((current) => (current === name ? null : current)),
    style: [
      styles.input,
      { color: c.ink, backgroundColor: c.surface, borderColor: c.line },
      focused === name && { borderColor: c.ink },
      errors[name] !== undefined && { borderColor: c.negative },
    ],
  });

  function fill({ suggestion, unread }: ReceiptUploadResponse): string {
    if (!suggestion) {
      return unread === 'DISABLED'
        ? a.disabled
        : unread === 'UNREADABLE'
          ? a.unreadable
          : a.unavailable;
    }
    setKind(TYPES.indexOf(suggestion.type));
    if (suggestion.amountCents !== null) setAmount((suggestion.amountCents / 100).toFixed(2));
    if (suggestion.description) setDescription(suggestion.description);
    if (suggestion.category) setCategory(suggestion.category);
    if (suggestion.date) setDate(suggestion.date);
    setErrors({});
    return suggestion.amountCents === null &&
      suggestion.currency &&
      suggestion.currency !== currency
      ? a.otherCurrency(suggestion.currency, currency)
      : a.read;
  }

  async function addReceipt(source: ReceiptSource) {
    setReceiptProblem(null);
    const mine = ++attempt.current;
    try {
      const photo = await pickReceipt(source);
      if (photo === 'denied') return setReceiptProblem(a.denied);
      if (!photo || mine !== attempt.current) return;
      setReceipt({ state: 'reading', photo, source });
      const result = await uploadReceipt(businessId, photo, language);
      if (mine !== attempt.current) return;
      const note = fill(result);
      setReceipt({ state: 'ready', photo, source, id: result.receiptId, note });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (error) {
      if (mine !== attempt.current) return;
      setReceipt(null);
      setReceiptProblem(errorText(error) || a.failed);
    }
  }

  function removeReceipt() {
    attempt.current++;
    setReceipt(null);
    setReceiptProblem(null);
  }

  function pickDate() {
    DateTimePickerAndroid.open({
      value: dateOf(date),
      mode: 'date',
      maximumDate: new Date(),
      onValueChange: (_event, picked) => setDate(isoOf(picked)),
    });
  }

  async function save() {
    const cents = centsOf(amount);
    const next: Partial<Record<Field, string>> = {};
    if (cents === null) next.amount = a.errors.amount;
    if (!description.trim()) next.description = a.errors.description;
    if (!category.trim()) next.category = a.errors.category;
    setErrors(next);
    if (Object.keys(next).length > 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    const request = newTransactionRequestSchema.safeParse({
      type: TYPES[kind],
      amountCents: cents,
      description,
      category,
      date,
      currency,
      ...(receipt?.state === 'ready' && { receiptId: receipt.id }),
    });
    if (!request.success) {
      setProblem(request.error.issues[0]?.message ?? a.saveFailed);
      return;
    }
    setProblem(null);
    setSaving(true);
    try {
      await api(`/businesses/${encodeURIComponent(businessId)}/transactions`, transactionSchema, {
        method: 'POST',
        body: request.data,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // Home shows it on the balance once, next time it is open.
      noteBalanceChange(queryClient, businessId, request.data.type, request.data.amountCents);
      await queryClient.invalidateQueries({ queryKey: keys.all(businessId) });
      router.back();
    } catch (error) {
      setProblem(errorText(error) || a.saveFailed);
      setSaving(false);
    }
  }

  const reading = receipt?.state === 'reading';
  const suggestions = (categories.data ?? [])
    .filter((item) => item.name.toLocaleLowerCase() !== category.trim().toLocaleLowerCase())
    .slice(0, 8);

  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Press onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
              <Text variant="body" tone="ink">
                {a.cancel}
              </Text>
            </Press>
          ),
        }}
      />
      <ScrollView
        style={{ backgroundColor: c.canvas }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
      >
        {/* The receipt: add one, or the one being read, or the one read. */}
        <View style={[styles.card, { backgroundColor: c.surface }]}>
          {receipt ? (
            <Animated.View
              entering={reduced ? undefined : FadeIn.duration(220)}
              style={styles.receiptRow}
            >
              <Image
                source={{ uri: receipt.photo.uri }}
                style={[styles.thumb, { backgroundColor: c.sunken, borderColor: c.line }]}
                accessibilityIgnoresInvertColors
              />
              <View style={styles.receiptText}>
                <View style={styles.receiptTitle}>
                  {reading && <ActivityIndicator size="small" color={c.muted} />}
                  <Text variant="subhead" weight="600">
                    {reading ? a.reading : a.receipt}
                  </Text>
                </View>
                {receipt.state === 'ready' && (
                  <Text variant="footnote" tone="muted" accessibilityLiveRegion="polite">
                    {receipt.note}
                  </Text>
                )}
                {!reading && (
                  <View style={styles.receiptActions}>
                    <Press
                      onPress={() => void addReceipt(receipt.source)}
                      hitSlop={8}
                      accessibilityRole="button"
                    >
                      <Text variant="footnote" weight="600">
                        {a.replace}
                      </Text>
                    </Press>
                    <Press onPress={removeReceipt} hitSlop={8} accessibilityRole="button">
                      <Text variant="footnote" weight="600" tone="muted">
                        {a.remove}
                      </Text>
                    </Press>
                  </View>
                )}
              </View>
            </Animated.View>
          ) : (
            <>
              <View style={styles.scanHead}>
                <View style={[styles.scanIcon, { backgroundColor: c.sunken }]}>
                  <Icon name="receipt" size={20} color={c.ink} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="headline">{a.scan}</Text>
                  <Text variant="footnote" tone="muted">
                    {a.scanHint}
                  </Text>
                </View>
              </View>
              <View style={styles.scanButtons}>
                <Press
                  haptic
                  onPress={() => void addReceipt('camera')}
                  style={[styles.pill, { backgroundColor: c.accent }]}
                  accessibilityRole="button"
                >
                  <Icon name="camera" size={16} color={c.accentInk} />
                  <Text variant="subhead" weight="600" tone="accentInk">
                    {a.camera}
                  </Text>
                </Press>
                <Press
                  haptic
                  onPress={() => void addReceipt('library')}
                  style={[styles.pill, { backgroundColor: c.hover }]}
                  accessibilityRole="button"
                >
                  <Icon name="photo" size={16} color={c.ink} />
                  <Text variant="subhead" weight="600">
                    {a.library}
                  </Text>
                </Press>
              </View>
            </>
          )}
          {receiptProblem && (
            <Text variant="footnote" tone="negative" accessibilityLiveRegion="polite">
              {receiptProblem}
            </Text>
          )}
        </View>

        {/* The amount, large, with its direction under it. */}
        <View style={styles.amountBlock}>
          <Text variant="footnote" tone="muted">
            {a.amountIn(currency)}
          </Text>
          <TextInput
            value={amount}
            onChangeText={(text) => {
              setAmount(text);
              if (errors.amount) setErrors((e) => ({ ...e, amount: undefined }));
            }}
            placeholder="0.00"
            placeholderTextColor={c.faint}
            keyboardType="decimal-pad"
            accessibilityLabel={`${a.amount}, ${currency}`}
            style={[
              type.balance,
              tabular,
              styles.amountInput,
              amountSize(amount),
              { color: c.ink },
            ]}
          />
          {errors.amount && (
            <Text variant="footnote" tone="negative" align="center">
              {errors.amount}
            </Text>
          )}
          <Segmented
            values={[a.moneyOut, a.moneyIn]}
            selected={kind}
            onChange={setKind}
            style={styles.segmented}
          />
        </View>

        {/* What, which category, when: each its own box. */}
        <View style={styles.group}>
          <TextInput
            ref={descriptionRef}
            value={description}
            onChangeText={(text) => {
              setDescription(text);
              if (errors.description) setErrors((e) => ({ ...e, description: undefined }));
            }}
            placeholder={a.descriptionPlaceholder}
            placeholderTextColor={c.muted}
            accessibilityLabel={a.description}
            returnKeyType="next"
            onSubmitEditing={() => categoryRef.current?.focus()}
            multiline
            scrollEnabled={false}
            submitBehavior="submit"
            maxLength={200}
            {...field('description')}
          />
          {errors.description && (
            <Text variant="footnote" tone="negative" style={styles.hint}>
              {errors.description}
            </Text>
          )}
          <TextInput
            ref={categoryRef}
            value={category}
            onChangeText={(text) => {
              setCategory(text);
              if (errors.category) setErrors((e) => ({ ...e, category: undefined }));
            }}
            placeholder={a.categoryPlaceholder}
            placeholderTextColor={c.muted}
            accessibilityLabel={a.category}
            returnKeyType="done"
            multiline
            scrollEnabled={false}
            submitBehavior="blurAndSubmit"
            maxLength={60}
            {...field('category')}
          />
          {errors.category && (
            <Text variant="footnote" tone="negative" style={styles.hint}>
              {errors.category}
            </Text>
          )}
          {suggestions.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.chips}
            >
              {suggestions.map((item) => (
                <Press
                  key={item.name}
                  onPress={() => {
                    setCategory(item.name);
                    setErrors((e) => ({ ...e, category: undefined }));
                  }}
                  style={[styles.chip, { backgroundColor: c.hover }]}
                  accessibilityRole="button"
                >
                  <Text variant="footnote" weight="500">
                    {item.name}
                  </Text>
                </Press>
              ))}
            </ScrollView>
          )}

          <View style={[styles.dateRow, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Text variant="body" tone="muted" style={styles.dateLabel}>
              {a.date}
            </Text>
            {Platform.OS === 'ios' ? (
              <DateTimePicker
                value={dateOf(date)}
                mode="date"
                display="compact"
                maximumDate={new Date()}
                locale={localeOf(language)}
                accentColor={c.ink}
                themeVariant={c.scheme === 'dark' ? 'dark' : 'light'}
                onValueChange={(_event, picked) => setDate(isoOf(picked))}
              />
            ) : (
              <Press
                onPress={pickDate}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={a.date}
                style={styles.dateValue}
              >
                <Text variant="body" numeric align="right" numberOfLines={2}>
                  {f.fullDate(date)}
                </Text>
              </Press>
            )}
          </View>
        </View>

        {problem && (
          <Text variant="footnote" tone="negative" align="center" accessibilityLiveRegion="polite">
            {problem}
          </Text>
        )}

        <Press
          haptic
          disabled={saving || reading}
          onPress={() => void save()}
          style={[styles.save, { backgroundColor: c.accent, opacity: saving || reading ? 0.5 : 1 }]}
          accessibilityRole="button"
          accessibilityState={{ disabled: saving || reading, busy: saving }}
        >
          {saving ? (
            <ActivityIndicator color={c.accentInk} />
          ) : (
            <Text variant="headline" tone="accentInk">
              {a.save}
            </Text>
          )}
        </Press>
      </ScrollView>
    </>
  );
}

/** The amount's size: the full figure size for an everyday total, smaller as it gets longer. */
function amountSize(amount: string) {
  const fits = 8;
  if (amount.length <= fits) return null;
  const fontSize = Math.max(30, Math.floor((type.balance.fontSize * fits) / amount.length));
  return { fontSize, lineHeight: type.balance.lineHeight, letterSpacing: -fontSize * 0.036 };
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.xl, paddingBottom: 48 },
  card: { borderRadius: radius.panel, padding: space.lg, gap: space.md },
  scanHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  scanIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanButtons: { flexDirection: 'row', gap: space.sm },
  pill: {
    flex: 1,
    minHeight: touch,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
  },
  receiptRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  thumb: {
    width: 60,
    height: 80,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  receiptText: { flex: 1, gap: 4 },
  receiptTitle: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  receiptActions: { flexDirection: 'row', gap: space.xl, marginTop: space.xs },
  amountBlock: { alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  amountInput: { alignSelf: 'stretch', textAlign: 'center', padding: 0 },
  segmented: { alignSelf: 'stretch' },
  group: { gap: space.sm },
  input: {
    minHeight: 54,
    paddingHorizontal: space.lg,
    // One line sits in the middle of the box; more lines grow it.
    paddingTop: 16,
    paddingBottom: 16,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderRadius: radius.field,
    ...type.body,
  },
  hint: { paddingHorizontal: space.lg },
  chips: { gap: space.sm, paddingVertical: 2 },
  chip: {
    minHeight: 34,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  dateRow: {
    minHeight: 54,
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
    borderWidth: 1,
    borderRadius: radius.field,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  dateLabel: { flexShrink: 0 },
  dateValue: { flexShrink: 1 },
  save: {
    minHeight: 54,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

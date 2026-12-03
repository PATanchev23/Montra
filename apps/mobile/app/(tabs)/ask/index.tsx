import {
  ASSISTANT_ERROR_CODES,
  ASSISTANT_QUESTION_MAX,
  receiptNote,
  receiptOutcome,
} from '@montra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  failureOf,
  historyFor,
  streamAnswer,
  useAssistantStatus,
  type Failure,
  type Proposal,
  type Turn,
} from '../../../src/api/assistant';
import { applyAction } from '../../../src/api/apply';
import { errorText } from '../../../src/api/client';
import { pickReceipt, uploadReceipt, type ReceiptSource } from '../../../src/api/receipts';
import { AskChart } from '../../../src/components/AskChart';
import { Icon } from '../../../src/components/Icon';
import { Press } from '../../../src/components/Pressable';
import { ProposalCard } from '../../../src/components/ProposalCard';
import { PulseMark } from '../../../src/components/PulseMark';
import { RichText, withoutNotes } from '../../../src/components/RichText';
import { EmptyState } from '../../../src/components/states';
import { Text } from '../../../src/components/Text';
import { useLanguage, useT } from '../../../src/i18n';
import { useCurrent } from '../../../src/session';
import { radius, space, touch, type as scale, useColors } from '../../../src/theme';

type Answer = Extract<Turn, { role: 'assistant' }>;
let ids = 0;
const nextId = () => `turn-${++ids}`;

/**
 * Ask Montra: questions about the business in plain words, answered from its
 * own figures, with a chart when one reads better. The website's assistant:
 * a change it proposes waits as a card until the reader presses Apply.
 */
export default function Ask() {
  const { me, membership } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const a = t.ask;
  const language = useLanguage();
  const status = useAssistantStatus(businessId);

  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const controller = useRef<AbortController | null>(null);
  const scroller = useRef<ScrollViewInstance>(null);
  const answering = turns.some((x) => x.role === 'assistant' && x.state === 'answering');

  // Another business, another conversation.
  useEffect(() => {
    controller.current?.abort();
    setTurns([]);
    setDraft('');
  }, [businessId]);
  useEffect(() => () => controller.current?.abort(), []);

  // With the keyboard up, the tab bar is behind it: the composer drops the space kept for it.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboard(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboard(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const update = useCallback((id: string, change: (answer: Answer) => Answer) => {
    setTurns((all) => all.map((x) => (x.id === id && x.role === 'assistant' ? change(x) : x)));
  }, []);

  const send = (asked: string) => {
    const question = asked.trim().slice(0, ASSISTANT_QUESTION_MAX);
    if (!question || answering) return;
    const history = historyFor(turns);
    const id = nextId();
    setTurns((all) => [
      ...all,
      { id: nextId(), role: 'user', text: question },
      {
        id,
        role: 'assistant',
        text: '',
        charts: [],
        proposals: [],
        step: 'reading',
        state: 'answering',
      },
    ]);
    setDraft('');

    const stop = new AbortController();
    controller.current = stop;
    let failure: Failure | null = null;
    streamAnswer(
      businessId,
      { messages: [...history, { role: 'user', text: question }], language },
      {
        signal: stop.signal,
        onEvent: (event) => {
          if (event.type === 'text') {
            update(id, (x) => ({ ...x, text: x.text + event.delta, step: null }));
          } else if (event.type === 'step') {
            update(id, (x) => ({ ...x, step: event.step }));
          } else if (event.type === 'chart') {
            update(id, (x) => ({
              ...x,
              charts: [...x.charts, { id: event.id, chart: event.chart }],
            }));
          } else if (event.type === 'action') {
            update(id, (x) => ({
              ...x,
              proposals: [
                ...x.proposals,
                { id: event.id, action: event.action, status: 'pending' },
              ],
            }));
          } else if (event.type === 'error') {
            failure = event.code === ASSISTANT_ERROR_CODES.BUSY ? 'busy' : 'unavailable';
          }
        },
      },
    )
      .catch((error: unknown) => {
        if (!stop.signal.aborted) failure = failureOf(error);
      })
      .finally(() => {
        if (stop.signal.aborted) return;
        update(id, (x) => {
          const said = withoutNotes(x.text) !== '' || x.charts.length > 0 || x.proposals.length > 0;
          if (failure || !said) {
            return {
              ...x,
              step: null,
              state: 'failed',
              failure: a.errors[failure ?? 'empty'],
            };
          }
          AccessibilityInfo.announceForAccessibility(withoutNotes(x.text));
          return { ...x, step: null, state: 'done' };
        });
      });
  };

  /** A receipt photo, read by Montra, answered with a transaction to apply (receipt attached). */
  const addReceipt = async (source: ReceiptSource) => {
    const r = a.receipt;
    let photo: Awaited<ReturnType<typeof pickReceipt>>;
    try {
      photo = await pickReceipt(source);
    } catch {
      Alert.alert(r.add, r.failed);
      return;
    }
    if (photo === 'denied') {
      Alert.alert(r.add, r.denied);
      return;
    }
    if (!photo) return;
    const id = nextId();
    setTurns((all) => [
      ...all,
      { id: nextId(), role: 'user', text: r.question, receipt: photo.uri },
      {
        id,
        role: 'assistant',
        text: '',
        charts: [],
        proposals: [],
        step: 'receipt',
        state: 'answering',
      },
    ]);
    const stop = new AbortController();
    controller.current = stop;
    try {
      const response = await uploadReceipt(businessId, photo, language);
      if (stop.signal.aborted) return;
      const outcome = receiptOutcome(response, currency);
      const text =
        outcome.kind === 'ready'
          ? r.read
          : outcome.kind === 'otherCurrency'
            ? r.otherCurrency(outcome.currency, currency)
            : outcome.kind === 'missing'
              ? r.missing
              : outcome.reason === 'DISABLED'
                ? r.disabled
                : outcome.reason === 'UNREADABLE'
                  ? r.unreadable
                  : r.unavailable;
      update(id, (x) => ({
        ...x,
        text,
        receiptNote: receiptNote(response.receiptId, response),
        proposals:
          outcome.kind === 'ready'
            ? [
                {
                  id: `${id}-receipt`,
                  action: {
                    kind: 'add_transaction',
                    transaction: outcome.transaction,
                    receiptId: response.receiptId,
                  },
                  status: 'pending',
                },
              ]
            : [],
        step: null,
        state: 'done',
      }));
      AccessibilityInfo.announceForAccessibility(text);
    } catch (error) {
      if (stop.signal.aborted) return;
      update(id, (x) => ({
        ...x,
        step: null,
        state: 'failed',
        failure: errorText(error) || r.failed,
      }));
    }
  };

  const chooseReceipt = () => {
    if (answering) return;
    // The browser has one file picker; a phone asks which.
    if (Platform.OS === 'web') return void addReceipt('library');
    Alert.alert(a.receipt.add, undefined, [
      { text: a.receipt.camera, onPress: () => void addReceipt('camera') },
      { text: a.receipt.library, onPress: () => void addReceipt('library') },
      { text: a.receipt.cancel, style: 'cancel' },
    ]);
  };

  const stopAnswer = () => {
    controller.current?.abort();
    setTurns((all) =>
      all.map((x) =>
        x.role === 'assistant' && x.state === 'answering'
          ? { ...x, step: null, state: 'stopped' }
          : x,
      ),
    );
  };

  const queryClient = useQueryClient();
  const setProposal = (answerId: string, proposalId: string, change: Partial<Proposal>) =>
    update(answerId, (x) => ({
      ...x,
      proposals: x.proposals.map((p) => (p.id === proposalId ? { ...p, ...change } : p)),
    }));
  const apply = async (answerId: string, proposal: Proposal) => {
    setProposal(answerId, proposal.id, { status: 'applying', error: undefined });
    try {
      await applyAction(businessId, proposal.action, queryClient);
      setProposal(answerId, proposal.id, { status: 'applied' });
    } catch (error) {
      setProposal(answerId, proposal.id, { status: 'failed', error: errorText(error) });
    }
  };

  const restart = () => {
    controller.current?.abort();
    setTurns([]);
    setDraft('');
  };

  const off = status.data?.enabled === false;
  const canAct = status.data?.canAct === true;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? a.morning : hour < 18 ? a.afternoon : a.evening;
  const firstName = me.user.name.trim().split(/\s+/)[0] ?? '';
  const mood = answering
    ? turns.some((x) => x.role === 'assistant' && x.state === 'answering' && x.text)
      ? 'speaking'
      : 'thinking'
    : 'idle';

  return (
    <SafeAreaView
      edges={keyboard ? ['top'] : ['top', 'bottom']}
      style={[styles.screen, { backgroundColor: c.canvas }]}
    >
      <View style={styles.top}>
        <View style={styles.title}>
          <PulseMark mood={mood} size="sm" color={c.ink} />
          <Text variant="headline">{a.title}</Text>
        </View>
        {turns.length > 0 && (
          <Press
            haptic
            onPress={restart}
            accessibilityLabel={a.newConversation}
            style={[styles.round, { backgroundColor: c.hover }]}
          >
            <Icon name="compose" size={17} color={c.ink} />
          </Press>
        )}
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {off ? (
          <View style={styles.flex}>
            <EmptyState icon="offline" title={a.off} body={a.offBody} />
          </View>
        ) : (
          <ScrollView
            ref={scroller}
            style={styles.flex}
            contentContainerStyle={styles.content}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => {
              if (turns.length > 0) scroller.current?.scrollToEnd({ animated: true });
            }}
          >
            {turns.length === 0 ? (
              <Animated.View entering={FadeIn.duration(300)} style={styles.welcome}>
                <PulseMark size="lg" color={c.ink} />
                <View style={styles.welcomeText}>
                  <Text variant="figure" accessibilityRole="header">
                    {a.greeting(greeting, firstName)}
                  </Text>
                  <Text tone="muted">{canAct ? a.leadAct : a.lead}</Text>
                </View>
                <View style={styles.suggestions}>
                  <Text variant="footnote" tone="muted" weight="500">
                    {a.suggestions}
                  </Text>
                  {a.questions.map((q) => (
                    <Press
                      key={q}
                      haptic
                      onPress={() => send(q)}
                      style={[styles.suggestion, { backgroundColor: c.surface }]}
                    >
                      <Text variant="callout" style={styles.flex}>
                        {q}
                      </Text>
                      <Icon name="chevronRight" size={14} color={c.faint} />
                    </Press>
                  ))}
                </View>
              </Animated.View>
            ) : (
              turns.map((turn) =>
                turn.role === 'user' ? (
                  <Animated.View
                    key={turn.id}
                    entering={FadeInDown.duration(220)}
                    style={styles.asked}
                  >
                    {turn.receipt && (
                      <Image
                        source={{ uri: turn.receipt }}
                        style={[styles.receipt, { backgroundColor: c.sunken, borderColor: c.line }]}
                        accessibilityLabel={a.receipt.question}
                        accessibilityIgnoresInvertColors
                      />
                    )}
                    <View style={[styles.question, { backgroundColor: c.hover }]}>
                      <Text>{turn.text}</Text>
                    </View>
                  </Animated.View>
                ) : (
                  <AnswerView
                    key={turn.id}
                    answer={turn}
                    businessId={businessId}
                    currency={currency}
                    onApply={(p) => apply(turn.id, p)}
                    onDismiss={(p) => setProposal(turn.id, p.id, { status: 'dismissed' })}
                  />
                ),
              )
            )}
          </ScrollView>
        )}

        {!off && (
          <View style={[styles.composer, { backgroundColor: c.canvas }]}>
            <View
              style={[
                styles.field,
                { backgroundColor: c.raised, borderColor: c.lineStrong },
                canAct && styles.fieldWithReceipt,
              ]}
            >
              {canAct && (
                <Press
                  haptic
                  onPress={chooseReceipt}
                  disabled={answering}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={a.receipt.add}
                  accessibilityState={{ disabled: answering }}
                  style={[styles.sendButton, { opacity: answering ? 0.4 : 1 }]}
                >
                  <Icon name="receipt" size={18} color={c.ink} />
                </Press>
              )}
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={a.placeholder}
                placeholderTextColor={c.muted}
                multiline
                maxLength={ASSISTANT_QUESTION_MAX}
                style={[scale.body, styles.input, { color: c.ink }]}
                accessibilityLabel={a.placeholder}
                submitBehavior="submit"
                returnKeyType="send"
                onSubmitEditing={() => send(draft)}
              />
              {answering ? (
                <Press
                  onPress={stopAnswer}
                  accessibilityLabel={a.stop}
                  style={[styles.sendButton, { backgroundColor: c.hover }]}
                >
                  <Icon name="stop" size={14} color={c.ink} />
                </Press>
              ) : (
                <Press
                  haptic
                  onPress={() => send(draft)}
                  disabled={!draft.trim()}
                  accessibilityLabel={a.send}
                  accessibilityState={{ disabled: !draft.trim() }}
                  style={[
                    styles.sendButton,
                    { backgroundColor: draft.trim() ? c.accent : c.hover },
                  ]}
                >
                  <Icon
                    name="send"
                    size={16}
                    color={draft.trim() ? c.accentInk : c.faint}
                    weight="semibold"
                  />
                </Press>
              )}
            </View>
            <Text variant="caption" tone="muted" align="center">
              {canAct ? a.noteAct : a.note}
            </Text>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function AnswerView({
  answer,
  businessId,
  currency,
  onApply,
  onDismiss,
}: {
  answer: Answer;
  businessId: string;
  currency: string;
  onApply: (proposal: Proposal) => void;
  onDismiss: (proposal: Proposal) => void;
}) {
  const c = useColors();
  const a = useT().ask;
  const text = withoutNotes(answer.text);
  return (
    <Animated.View entering={FadeIn.duration(250)} style={styles.answer}>
      {answer.state === 'answering' && !text && (
        <View style={styles.step} accessibilityLiveRegion="polite">
          <PulseMark mood="thinking" size="sm" color={c.ink} />
          <Text variant="subhead" tone="muted">
            {a.steps[answer.step ?? 'reading']}
          </Text>
        </View>
      )}
      {text !== '' && <RichText text={text} />}
      {answer.charts.map(({ id, chart }) => (
        <AskChart key={id} chart={chart} currency={currency} />
      ))}
      {answer.proposals.map((proposal) => (
        <ProposalCard
          key={proposal.id}
          proposal={proposal}
          businessId={businessId}
          currency={currency}
          onApply={() => onApply(proposal)}
          onDismiss={() => onDismiss(proposal)}
        />
      ))}
      {answer.state === 'failed' && answer.failure && (
        <View style={styles.step}>
          <Icon name="warning" size={16} color={c.muted} />
          <Text variant="subhead" tone="muted" style={styles.flex}>
            {answer.failure}
          </Text>
        </View>
      )}
      {answer.state === 'stopped' && (
        <Text variant="footnote" tone="muted">
          {a.stopped}
        </Text>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  top: {
    minHeight: 52,
    paddingHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  round: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.xl,
    gap: space.xl,
  },
  welcome: { gap: space.xl, paddingTop: space.xl },
  welcomeText: { gap: space.sm },
  suggestions: { gap: space.sm },
  suggestion: {
    minHeight: touch + 8,
    borderRadius: radius.field,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  asked: { alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '86%', gap: 6 },
  receipt: {
    width: 132,
    height: 176,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  question: {
    borderRadius: 20,
    borderBottomRightRadius: 6,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  answer: { gap: space.md },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  composer: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm, gap: 6 },
  field: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderWidth: 1,
    borderRadius: 24,
    paddingLeft: space.lg,
    paddingRight: 6,
    paddingVertical: 6,
    gap: space.sm,
  },
  fieldWithReceipt: { paddingLeft: 6 },
  input: { flex: 1, maxHeight: 120, paddingTop: 7, paddingBottom: 7 },
  sendButton: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

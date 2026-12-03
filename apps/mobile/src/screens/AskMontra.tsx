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
  useWindowDimensions,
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
import Animated, { FadeIn, FadeInDown, type SharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  failureOf,
  historyFor,
  streamAnswer,
  useAssistantStatus,
  type Failure,
  type Proposal,
  type Turn,
} from '../api/assistant';
import { applyAction } from '../api/apply';
import { errorText } from '../api/client';
import { pickReceipt, uploadReceipt, type ReceiptSource } from '../api/receipts';
import { AskChart } from '../components/AskChart';
import { Icon, type IconName } from '../components/Icon';
import { MaiDots } from '../components/MaiDots';
import { Press } from '../components/Pressable';
import { ProposalCard } from '../components/ProposalCard';
import { RichText, withoutNotes } from '../components/RichText';
import { EmptyState } from '../components/states';
import { Text } from '../components/Text';
import { useLanguage, useT } from '../i18n';
import { useCurrent } from '../session';
import { fonts, radius, space, touch, type as scale, useColors } from '../theme';

type Answer = Extract<Turn, { role: 'assistant' }>;
let ids = 0;
const nextId = () => `turn-${++ids}`;

/**
 * MAI (Montra AI): questions about the business in plain words, answered from
 * its own figures, with a chart when one reads better. The website's Ask
 * Montra: a change it proposes waits as a card until the reader presses Apply.
 */

/** A picture for each suggested question, in the order the catalogue gives them. */
const QUESTION_ICONS: IconName[] = ['outlook', 'list', 'budgets', 'check'];

/**
 * The conversation, kept while MAI is closed, so opening it again
 * carries on where it was. An answer still coming when it closed stops there.
 */
let kept: { businessId: string; turns: Turn[] } | null = null;

const reopened = (businessId: string): Turn[] =>
  kept?.businessId !== businessId
    ? []
    : kept.turns.map((x) =>
        x.role === 'assistant' && x.state === 'answering'
          ? { ...x, step: null, state: 'stopped' }
          : x,
      );

/** Within a finger's width of the end of the conversation. */
const atEnd = (n: {
  contentSize: { height: number };
  layoutMeasurement: { height: number };
  contentOffset: { y: number };
}) => n.contentSize.height - n.layoutMeasurement.height - n.contentOffset.y < 48;

type Props = {
  /** 0 on Home to 1 on MAI, following the swipe. */
  open: SharedValue<number>;
  /** Whether MAI is the page in front. */
  active: boolean;
  onClose: () => void;
};

/**
 * The page to Home's left: a swipe from left to right on Home brings it in;
 * `onClose` slides back. In the app's own monochrome, light or dark with it:
 * MAI has no avatar, its presence is Home's horizon dots gathered into a
 * waveform (MaiDots) that rises with the swipe, shows what MAI is doing, and
 * folds into a thin band at the top once a conversation starts.
 */
export function AskMontra({ open, active, onClose }: Props) {
  const { me, membership } = useCurrent();
  const businessId = membership.business.id;
  const currency = membership.business.currency;
  const c = useColors();
  const t = useT();
  const a = t.ask;
  const language = useLanguage();
  const status = useAssistantStatus(businessId);

  const [turns, setTurns] = useState<Turn[]>(() => reopened(businessId));
  const [draft, setDraft] = useState('');
  const controller = useRef<AbortController | null>(null);
  const scroller = useRef<ScrollViewInstance>(null);
  // Whether the conversation follows new words to the bottom: only while the
  // reader is there, so scrolling back up to read is never pulled away.
  const following = useRef(true);
  // While the reader scrolls, the dots hold still: their drawing every frame
  // would otherwise cut the scroll's glide short when the finger lifts.
  const [scrolling, setScrolling] = useState(false);
  const glide = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stillUntilDone = () => {
    clearTimeout(glide.current);
    setScrolling(true);
  };
  const moveAgain = (after: number) => {
    clearTimeout(glide.current);
    glide.current = setTimeout(() => setScrolling(false), after);
  };
  useEffect(() => () => clearTimeout(glide.current), []);
  const answering = turns.some((x) => x.role === 'assistant' && x.state === 'answering');

  // Another business, another conversation.
  const shownFor = useRef(businessId);
  useEffect(() => {
    if (shownFor.current === businessId) return;
    shownFor.current = businessId;
    controller.current?.abort();
    setTurns([]);
    setDraft('');
  }, [businessId]);
  useEffect(() => {
    kept = { businessId, turns };
  }, [businessId, turns]);
  useEffect(() => () => controller.current?.abort(), []);

  // Each finished answer is read out once, as it finishes (not the ones kept from before).
  const announced = useRef(new Set(turns.map((x) => x.id)));
  useEffect(() => {
    for (const x of turns) {
      if (x.role !== 'assistant' || x.state !== 'done' || announced.current.has(x.id)) continue;
      announced.current.add(x.id);
      AccessibilityInfo.announceForAccessibility(withoutNotes(x.text));
    }
  }, [turns]);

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
    following.current = true;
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
    following.current = true;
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

  // The dots fold away once there is a conversation, or the keyboard or large text needs the room.
  const { fontScale } = useWindowDimensions();
  const folded = turns.length > 0 || keyboard || off || fontScale > 1.3;

  return (
    <SafeAreaView
      edges={keyboard ? ['top'] : ['top', 'bottom']}
      style={[styles.screen, { backgroundColor: c.canvas }]}
    >
      <View style={styles.top}>
        <Text
          accessibilityRole="header"
          accessibilityLabel={`${a.title}, ${a.subtitle}`}
          style={[styles.name, { color: c.ink }]}
        >
          {a.title}
        </Text>
        <View style={styles.actions}>
          {turns.length > 0 && (
            <Press
              haptic
              hitSlop={(touch + 4 - 38) / 2}
              onPress={restart}
              accessibilityLabel={a.newConversation}
              style={[styles.round, { backgroundColor: c.hover }]}
            >
              <Icon name="compose" size={17} color={c.ink} />
            </Press>
          )}
          <Press
            haptic
            hitSlop={(touch + 4 - 38) / 2}
            onPress={onClose}
            accessibilityLabel={a.close}
            style={[styles.round, { backgroundColor: c.hover }]}
          >
            <Icon name="chevronRight" size={16} color={c.ink} weight="semibold" />
          </Press>
        </View>
      </View>

      <MaiDots mood={mood} open={open} folded={folded} active={active && !scrolling} />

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
            showsVerticalScrollIndicator={false}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            // Only the reader's own scrolling decides it, never the follow itself.
            onScrollBeginDrag={() => {
              following.current = false;
              stillUntilDone();
            }}
            onScrollEndDrag={({ nativeEvent: n }) => {
              following.current = atEnd(n);
              // A glide follows unless the finger stopped first; a long glide ends in momentum's end.
              moveAgain(Math.abs(n.velocity?.y ?? 0) < 0.05 ? 150 : 3000);
            }}
            onMomentumScrollBegin={stillUntilDone}
            onMomentumScrollEnd={({ nativeEvent: n }) => {
              following.current = atEnd(n);
              moveAgain(150);
            }}
            onContentSizeChange={() => {
              if (turns.length > 0 && following.current) {
                scroller.current?.scrollToEnd({ animated: true });
              }
            }}
          >
            {turns.length === 0 ? (
              <Animated.View entering={FadeIn.duration(300)} style={styles.welcome}>
                <View style={styles.hello}>
                  <Text variant="figure" align="center">
                    {a.greeting(greeting, firstName)}
                  </Text>
                  <Text variant="subhead" tone="muted" align="center">
                    {a.lead}
                  </Text>
                </View>
                <View style={styles.grid}>
                  {a.questions.map((q, i) => (
                    <Press
                      key={q}
                      haptic
                      scaleTo={0.98}
                      onPress={() => send(q)}
                      accessibilityRole="button"
                      style={[styles.tile, { backgroundColor: c.surface }]}
                    >
                      <View style={[styles.tileIcon, { backgroundColor: c.hover }]}>
                        <Icon name={QUESTION_ICONS[i] ?? 'search'} size={14} color={c.ink} />
                      </View>
                      <Text variant="subhead" weight="500">
                        {q}
                      </Text>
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
                        style={[styles.receipt, { backgroundColor: c.sunken }]}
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
          <View style={styles.composer}>
            <View
              style={[
                styles.field,
                { backgroundColor: c.surface, borderColor: c.line },
                canAct && styles.fieldWithReceipt,
              ]}
            >
              {canAct && (
                <Press
                  haptic
                  onPress={chooseReceipt}
                  disabled={answering}
                  hitSlop={(touch + 4 - 34) / 2}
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
                selectionColor={c.ink}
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
                  hitSlop={(touch + 4 - 34) / 2}
                  onPress={stopAnswer}
                  accessibilityLabel={a.stop}
                  style={[styles.sendButton, { backgroundColor: c.hover }]}
                >
                  <Icon name="stop" size={14} color={c.ink} />
                </Press>
              ) : (
                <Press
                  haptic
                  hitSlop={(touch + 4 - 34) / 2}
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
            {turns.length > 0 && (
              <Text variant="caption" tone="muted" align="center" numberOfLines={2}>
                {canAct ? a.noteAct : a.note}
              </Text>
            )}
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
      {/* While MAI reads, what it is doing, in words; the dots above show it moving. */}
      {answer.state === 'answering' && !text && (
        <Text variant="subhead" tone="muted" accessibilityLiveRegion="polite">
          {a.steps[answer.step ?? 'reading']}…
        </Text>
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
  name: { fontFamily: fonts.figure, fontSize: 20, lineHeight: 25, letterSpacing: -0.35 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  round: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xl,
    gap: space.xl,
  },
  welcome: { gap: space.xxl },
  hello: { gap: space.sm, alignItems: 'center', paddingHorizontal: space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 96,
    borderRadius: radius.field,
    padding: space.md,
    gap: space.md,
    justifyContent: 'space-between',
  },
  tileIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  asked: { alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '86%', gap: 6 },
  receipt: { width: 132, height: 176, borderRadius: radius.field },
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
    borderRadius: 25,
    minHeight: 50,
    paddingLeft: space.lg,
    paddingRight: 7,
    paddingVertical: 7,
    gap: space.sm,
  },
  fieldWithReceipt: { paddingLeft: 7 },
  input: { flex: 1, maxHeight: 120, paddingTop: 7, paddingBottom: 7 },
  sendButton: {
    width: 34,
    height: 34,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

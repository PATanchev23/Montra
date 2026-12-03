import { ArrowUp, ArrowUpRight, FileText, Receipt, Square, SquarePen, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Dialog } from 'radix-ui';
import {
  forwardRef,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
} from 'react';
import { ASSISTANT_QUESTION_MAX } from '@montra/shared';
import { useLocation } from 'react-router';
import { useAssistantStatus } from '../../api/assistant';
import { useBudgets, useCashFlow } from '../../api/finance';
import { IconButton } from '../../components/ui/IconButton';
import { Tooltip } from '../../components/ui/Tooltip';
import { useMessages } from '../../i18n';
import { common } from '../../i18n/common';
import { cn } from '../../lib/cn';
import { formatDate, greeting, money } from '../../lib/format';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { primaryNav, secondaryNav } from '../../app/navigation';
import { firstName } from '../auth/access';
import { useCurrentMembership, useSignedInUser } from '../auth/currentUser';
import { useUiStore } from '../../stores/ui';
import { AiAnswerView } from './AiAnswer';
import { Answer } from './answers';
import { addReceipt, askAssistant, historyFor, stopAssistant } from './conversation';
import { assistantMessages } from './messages';
import { PulseMark, type PulseMood } from './PulseMark';
import { replyText } from './replies';
import { duePayments, hasFailed, isReady, stepsFor, type AnswerData, type Failures } from './steps';
import {
  INTENTS,
  matchIntent,
  useAssistantStore,
  type AiAnswer,
  type ChatMessage,
  type Intent,
  type LocalAnswer,
} from './store';

const EASE = [0.22, 1, 0.36, 1] as const;
const NONE: ChatMessage[] = [];

/** What the panel suggests first, by the page it was opened on. */
const ORDER: Record<string, Intent[]> = {
  '/cash-flow': ['lowest', 'due', 'month', 'budget'],
  '/budgets': ['budget', 'month', 'due', 'lowest'],
  '/transactions': ['month', 'due', 'budget', 'lowest'],
  '/reports': ['month', 'budget', 'lowest', 'due'],
};

/**
 * The top bar's way in: a capsule that breathes, so the assistant reads as
 * present on every page without asking for attention. On phones it is the
 * mark alone, so only there does a tooltip name it.
 */
const Launcher = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  function Launcher({ className, ...props }, ref) {
    const m = useMessages(assistantMessages);
    const labelled = useMediaQuery('(min-width: 640px)');
    const button = (
      <button
        ref={ref}
        type="button"
        aria-label={m.open}
        className={cn(
          'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2.5 rounded-full text-body-sm font-medium text-ink transition-colors duration-150 select-none',
          'w-10 bg-transparent hover:bg-hover data-[state=open]:bg-hover sm:w-auto sm:bg-hover sm:pr-4 sm:pl-3.5 sm:hover:bg-pressed sm:data-[state=open]:bg-pressed',
          className,
        )}
        {...props}
      >
        <PulseMark size="sm" />
        <span className="hidden sm:inline">{m.name}</span>
      </button>
    );
    return labelled ? button : <Tooltip content={m.open}>{button}</Tooltip>;
  },
);

/**
 * Ask Montra: a conversation about the business's own figures, opened from
 * the top bar on every page. From 1024px it floats beside the page without
 * covering it in a scrim, so the reader can keep using the page; below that
 * it is a sheet, and on phones it fills the screen.
 *
 * With a language model on the server, free text goes to it: it answers
 * from the business's figures and can propose changes, which wait for the
 * reader's Apply. The suggested questions keep their built-in replies (with
 * their charts), and those replies stand in when the model is unavailable.
 */
export function AssistantLauncher() {
  const open = useAssistantStore((s) => s.open);
  const setOpen = useAssistantStore((s) => s.setOpen);
  const beside = useMediaQuery('(min-width: 1024px)');

  return (
    <Dialog.Root open={open} onOpenChange={setOpen} modal={!beside}>
      <Dialog.Trigger asChild>
        <Launcher />
      </Dialog.Trigger>
      <Dialog.Portal>
        {!beside && (
          <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay data-[state=closed]:animate-[fade-out_160ms_ease-in_forwards] data-[state=open]:animate-[fade-in_160ms_ease-out]" />
        )}
        <AssistantPanel beside={beside} onClose={() => setOpen(false)} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function AssistantPanel({ beside, onClose }: { beside: boolean; onClose: () => void }) {
  const m = useMessages(assistantMessages);
  const nav = useMessages(common).nav;
  const reduceMotion = useReducedMotion();
  const location = useLocation();
  const { business } = useCurrentMembership();
  const { user } = useSignedInUser();

  const cashFlow = useCashFlow(business.id);
  const budgets = useBudgets(business.id, undefined);
  const data = useMemo<AnswerData>(
    () => ({ cashFlow: cashFlow.data, budgets: budgets.data }),
    [cashFlow.data, budgets.data],
  );
  // A failure counts only with nothing loaded and nothing on the way: a failed refetch keeps
  // the figures it had, and "Try again" waits for its refetch instead of failing at once.
  const failures: Failures = {
    cashFlow: cashFlow.isError && !cashFlow.data && !cashFlow.isFetching,
    budgets: budgets.isError && !budgets.data && !budgets.isFetching,
  };
  const failed = failures.cashFlow;

  const all = useAssistantStore((s) => s.messages);
  const conversationOf = useAssistantStore((s) => s.businessId);
  const ask = useAssistantStore((s) => s.ask);
  const settle = useAssistantStore((s) => s.settle);
  const markRead = useAssistantStore((s) => s.markRead);
  const reset = useAssistantStore((s) => s.reset);
  const messages = conversationOf === business.id ? all : NONE;

  const [draft, setDraft] = useState('');
  const [beat, setBeat] = useState(0);
  const [listening, setListening] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  // With the model switched on, free text goes to it; until that is known, built-in replies.
  const assistant = useAssistantStatus(business.id).data;
  const ai = assistant?.enabled === true;
  // Only someone who keeps the books can add a transaction from a receipt.
  const receipts = ai && assistant?.canAct === true;
  const receiptInput = useRef<HTMLInputElement>(null);
  const language = useUiStore((s) => s.language);

  const locals = messages.filter(
    (x): x is LocalAnswer => x.role === 'assistant' && x.kind === 'local',
  );
  const thinking = locals.find((x) => x.state === 'thinking');
  const streaming = locals.find((x) => x.state === 'done' && x.fresh);
  const live = messages.find(
    (x): x is AiAnswer =>
      x.role === 'assistant' &&
      x.kind === 'ai' &&
      (x.state === 'thinking' || x.state === 'writing'),
  );
  const busy = !!thinking || !!streaming || !!live;

  // Today's limits by category, so a proposed budget shows what it replaces.
  const limits = useMemo(
    () =>
      new Map(
        (budgets.data?.categories ?? [])
          .filter((c) => c.limitCents !== null)
          .map((c) => [c.category.toLocaleLowerCase('en'), c.limitCents!]),
      ),
    [budgets.data],
  );

  const mood: PulseMood = failed
    ? 'offline'
    : thinking || live?.state === 'thinking'
      ? 'thinking'
      : streaming || live?.state === 'writing'
        ? 'speaking'
        : listening
          ? 'listening'
          : 'idle';

  // Typing nudges the mark; it settles back to breathing a moment after the last key.
  useEffect(() => {
    if (!listening) return;
    const timer = setTimeout(() => setListening(false), 900);
    return () => clearTimeout(timer);
  }, [listening, beat]);

  // Follow the conversation as it grows.
  useEffect(() => {
    const element = scroller.current;
    if (!element || messages.length === 0) return;
    element.scrollTo({ top: element.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [messages, reduceMotion]);

  const page =
    [...primaryNav, ...secondaryNav].find((item) =>
      item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to),
    )?.label ?? null;
  const status =
    mood === 'offline'
      ? m.status.offline
      : mood === 'thinking'
        ? null // the thinking row says what it is doing
        : mood === 'speaking'
          ? m.status.answering
          : mood === 'listening'
            ? m.status.listening
            : page
              ? m.status.idle(business.name, nav[page])
              : business.name;

  const order = ORDER[location.pathname] ?? INTENTS;

  const clearDraft = () => {
    setDraft('');
    if (input.current) input.current.style.height = '';
  };

  /** A question with a built-in reply. */
  const send = (text: string, intent: Intent | null) => {
    if (busy) return;
    ask(business.id, text, intent);
    clearDraft();
  };

  /** A question for the language model, with the conversation so far. */
  const sendAi = (text: string) => {
    if (busy) return;
    askAssistant({
      businessId: business.id,
      question: text,
      history: historyFor(messages, (answer) => replyText(answer.intent, answer.data, m)),
      language,
      page: location.pathname,
      failures: { ...m.ai.errors, empty: m.ai.empty },
    });
    clearDraft();
  };

  /** A receipt added in the conversation: read, then offered as a transaction to apply. */
  const sendReceipt = (file: File) => {
    if (busy) return;
    addReceipt({
      businessId: business.id,
      file,
      question: m.receipt.question,
      preview: file.type === 'application/pdf' ? 'pdf' : URL.createObjectURL(file),
      currency: business.currency,
      language,
      texts: m.receipt,
    });
  };

  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    if (ai) sendAi(text);
    else send(text, matchIntent(text));
  };

  const stop = () => {
    if (live) stopAssistant(live.id);
    else if (thinking) settle(thinking.id, 'stopped');
    else if (streaming) markRead(streaming.id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const grow = (element: HTMLTextAreaElement) => {
    element.style.height = '';
    element.style.height = `${Math.min(element.scrollHeight, 144)}px`;
  };

  const askAgain = (intent: Intent) => {
    void cashFlow.refetch();
    if (intent === 'budget') void budgets.refetch();
    send(m.questions[intent], intent);
  };

  const started = messages.length > 0;

  return (
    <Dialog.Content
      ref={panel}
      aria-describedby={undefined}
      onOpenAutoFocus={(event) => {
        // Beside the page, straight to the composer. Below that the panel itself takes
        // focus: the keyboard stays closed so the suggestions stay in view, and no
        // button's tooltip opens on arrival.
        event.preventDefault();
        if (beside) input.current?.focus();
        else panel.current?.focus();
      }}
      onInteractOutside={(event) => {
        // Beside the page, working on the page keeps the conversation open.
        if (beside) event.preventDefault();
      }}
      className={cn(
        'fixed inset-0 z-50 flex flex-col overflow-hidden bg-surface shadow-pop outline-none',
        'pt-[env(safe-area-inset-top)] data-[state=closed]:animate-[fade-out_160ms_ease-in_forwards] data-[state=open]:animate-[slide-in-up_280ms_var(--ease-out-soft)]',
        'sm:inset-auto sm:top-3 sm:right-3 sm:bottom-3 sm:w-[408px] sm:rounded-panel sm:border sm:border-line sm:pt-0',
        'sm:data-[state=closed]:animate-[slide-out-right_160ms_ease-in_forwards] sm:data-[state=open]:animate-[slide-in-right_280ms_var(--ease-out-soft)]',
      )}
    >
      {/* Header: the mark joins the title once a conversation starts. */}
      <div
        className={cn(
          'flex shrink-0 items-center gap-3 border-b px-5 pt-4 pb-3.5 transition-colors duration-200',
          scrolled ? 'border-line-soft' : 'border-transparent',
        )}
      >
        <AnimatePresence initial={false}>
          {started && (
            <motion.span
              layoutId="ask-montra-mark"
              className="flex"
              transition={{ duration: 0.5, ease: EASE }}
            >
              <PulseMark size="md" mood={mood} beat={beat} />
            </motion.span>
          )}
        </AnimatePresence>
        <motion.div
          layout="position"
          transition={{ duration: 0.5, ease: EASE }}
          className="min-w-0 flex-1"
        >
          <Dialog.Title className="text-title text-ink">{m.name}</Dialog.Title>
          <div className="relative h-4 overflow-hidden">
            <AnimatePresence initial={false} mode="popLayout">
              {status && (
                <motion.p
                  key={status}
                  className="truncate text-caption text-muted"
                  initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: EASE }}
                >
                  {status}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
        {started && (
          <IconButton label={m.newConversation} size="sm" onClick={reset} disabled={busy}>
            <SquarePen />
          </IconButton>
        )}
        <Dialog.Close asChild>
          <IconButton label={m.close} size="sm">
            <X />
          </IconButton>
        </Dialog.Close>
      </div>

      <div
        ref={scroller}
        onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 4)}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain sm:mr-1.5"
      >
        {!started ? (
          <Welcome
            name={firstName(user.name)}
            data={data}
            mood={mood}
            beat={beat}
            order={order}
            ai={ai}
            onAsk={(intent) => send(m.questions[intent], intent)}
          />
        ) : (
          <ol role="log" aria-live="polite" className="space-y-7 px-5 pt-5 pb-6 sm:pr-3.5">
            {messages.map((message) =>
              message.role === 'user' ? (
                <motion.li
                  key={message.id}
                  className="flex justify-end"
                  initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: EASE }}
                >
                  <div className="flex max-w-[85%] flex-col items-end gap-1.5">
                    {message.receipt &&
                      (message.receipt === 'pdf' ? (
                        <span className="flex items-center gap-2 rounded-[14px] border border-line-soft bg-sunken px-3 py-2.5 text-body-sm text-ink-2">
                          <FileText className="size-4 text-muted" strokeWidth={1.7} aria-hidden />
                          {m.receipt.pdf}
                        </span>
                      ) : (
                        <img
                          src={message.receipt}
                          alt={m.receipt.attached}
                          className="max-h-44 w-auto rounded-[14px] border border-line-soft object-cover"
                        />
                      ))}
                    <p className="rounded-[18px] bg-hover px-3.5 py-2 text-body break-words whitespace-pre-wrap text-ink">
                      <span className="sr-only">{m.you}: </span>
                      {message.text}
                    </p>
                  </div>
                </motion.li>
              ) : message.kind === 'ai' ? (
                // Announced once it is written, not word by word.
                <li key={message.id} aria-busy={message === live}>
                  <AiAnswerView
                    answer={message}
                    businessId={business.id}
                    currency={business.currency}
                    budgets={limits}
                    cash={cashFlow.data?.settings}
                    onNavigate={beside ? undefined : onClose}
                    retry={
                      // A receipt is added again with the button, not asked again.
                      message.step === 'receipt' ? null : (
                        <SuggestionChip disabled={busy} onClick={() => sendAi(message.question)}>
                          {m.answers.retry}
                        </SuggestionChip>
                      )
                    }
                  />
                </li>
              ) : (
                <li key={message.id}>
                  {message.standIn && message.state !== 'stopped' && (
                    <p className="mb-3 text-caption text-muted">{m.ai.standIn}</p>
                  )}
                  {message.state === 'thinking' ? (
                    <Thinking
                      steps={stepsFor(message.intent, data, m)}
                      ready={
                        hasFailed(message.intent, data, failures) || isReady(message.intent, data)
                      }
                      // Settles with the figures as they are now; the answer keeps them.
                      onDone={() =>
                        hasFailed(message.intent, data, failures)
                          ? settle(message.id, 'failed')
                          : settle(message.id, 'done', data)
                      }
                    />
                  ) : message.state === 'stopped' ? (
                    <p className="text-body-sm text-muted">{m.stopped}</p>
                  ) : message.state === 'failed' ? (
                    <div className="space-y-3">
                      <p className="text-body-lg text-ink">{m.answers.failed}</p>
                      {message.intent !== null && (
                        <SuggestionChip disabled={busy} onClick={() => askAgain(message.intent!)}>
                          {m.answers.retry}
                        </SuggestionChip>
                      )}
                    </div>
                  ) : (
                    <Answer
                      intent={message.intent}
                      data={message.data ?? data}
                      fresh={message.fresh}
                      onRead={() => markRead(message.id)}
                      onClose={beside ? undefined : onClose}
                      suggestions={
                        message.intent === null ? (
                          <div className="flex flex-wrap gap-2">
                            {order.slice(0, 3).map((intent) => (
                              <SuggestionChip
                                key={intent}
                                disabled={busy}
                                onClick={() => send(m.questions[intent], intent)}
                              >
                                {m.questions[intent]}
                              </SuggestionChip>
                            ))}
                          </div>
                        ) : undefined
                      }
                    />
                  )}
                </li>
              ),
            )}
          </ol>
        )}
      </div>

      {/* Composer */}
      <div className="shrink-0 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div
          className={cn(
            'flex items-end gap-2 rounded-[22px] border border-line-strong bg-raised py-1.5 pr-1.5 pl-4 transition-[border-color,box-shadow] duration-200',
            'focus-within:border-control focus-within:shadow-[0_0_0_4px_var(--hover)]',
          )}
        >
          {receipts && (
            <>
              <IconButton
                label={m.receipt.add}
                size="sm"
                onClick={() => receiptInput.current?.click()}
                disabled={busy}
                className="-ml-2.5 self-end"
              >
                <Receipt />
              </IconButton>
              <input
                ref={receiptInput}
                type="file"
                accept="image/*,application/pdf"
                aria-hidden
                className="sr-only"
                tabIndex={-1}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) sendReceipt(file);
                }}
              />
            </>
          )}
          <textarea
            ref={input}
            rows={1}
            value={draft}
            aria-label={m.composer.label}
            placeholder={ai ? m.composer.placeholderAi : m.composer.placeholder}
            maxLength={ASSISTANT_QUESTION_MAX}
            onChange={(event) => {
              setDraft(event.target.value);
              grow(event.target);
              setBeat((b) => b + 1);
              setListening(true);
            }}
            onKeyDown={onKeyDown}
            className="max-h-36 min-h-8 flex-1 resize-none self-center bg-transparent py-1 text-[16px] leading-6 text-ink outline-none placeholder:text-muted sm:text-body sm:leading-6"
          />
          {busy ? (
            <IconButton
              label={m.composer.stop}
              size="sm"
              onClick={stop}
              className="bg-accent text-accent-ink hover:bg-accent-hover hover:text-accent-ink [&_svg]:size-3"
            >
              <Square fill="currentColor" />
            </IconButton>
          ) : (
            <IconButton
              label={m.composer.send}
              size="sm"
              onClick={submit}
              disabled={!draft.trim()}
              className="bg-accent text-accent-ink hover:bg-accent-hover hover:text-accent-ink disabled:bg-hover disabled:text-muted disabled:opacity-100"
            >
              <ArrowUp strokeWidth={2.25} />
            </IconButton>
          )}
        </div>
        <p className="mt-2 px-1 text-center text-caption text-muted">
          {ai ? m.composer.noteAi : m.composer.note}
        </p>
      </div>
    </Dialog.Content>
  );
}

function Welcome({
  name,
  data,
  mood,
  beat,
  order,
  ai,
  onAsk,
}: {
  name: string;
  data: AnswerData;
  mood: PulseMood;
  beat: number;
  order: Intent[];
  /** The language model answers free text (and can make changes). */
  ai: boolean;
  onAsk: (intent: Intent) => void;
}) {
  const m = useMessages(assistantMessages);
  const reduceMotion = useReducedMotion();
  const noticed = useNoticed(data);
  const rise = (delay: number) =>
    reduceMotion
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.5, delay, ease: EASE },
        };

  return (
    <div className="px-5 pt-8 pb-6 sm:pr-3.5">
      <motion.span
        layoutId="ask-montra-mark"
        className="flex"
        transition={{ duration: 0.5, ease: EASE }}
      >
        <PulseMark size="lg" mood={mood} beat={beat} />
      </motion.span>
      <motion.h2 className="mt-6 text-figure-sm text-balance text-ink" {...rise(0.05)}>
        {m.welcome.title(greeting(), name)}
      </motion.h2>
      <motion.p className="mt-1.5 text-body text-pretty text-ink-2" {...rise(0.1)}>
        {ai ? m.welcome.leadAi : m.welcome.lead}
      </motion.p>

      <AnimatePresence>
        {noticed && (
          <motion.div
            className="mt-6 rounded-field bg-sunken px-4 py-3.5"
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.2, ease: EASE }}
          >
            <p className="text-caption font-medium text-muted">{m.welcome.noticedLabel}</p>
            <p className="mt-1 text-body text-ink">{noticed.text}</p>
            <button
              type="button"
              onClick={() => onAsk(noticed.intent)}
              className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-control text-body-sm font-medium text-ink underline-offset-4 hover:underline"
            >
              {m.welcome.tellMore}
              <ArrowUpRight className="size-3.5" strokeWidth={2} aria-hidden />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div className="mt-7" {...rise(0.15)}>
        <h3 className="text-caption font-medium text-muted">{m.welcome.suggestions}</h3>
        <ul className="-mx-2 mt-1.5">
          {order.map((intent, i) => (
            <motion.li
              key={intent}
              initial={reduceMotion ? false : { opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.4, delay: 0.2 + i * 0.05, ease: EASE }}
            >
              <button
                type="button"
                onClick={() => onAsk(intent)}
                className="group flex w-full cursor-pointer items-center gap-3 rounded-control px-2 py-2.5 text-left text-body text-ink-2 transition-colors duration-150 hover:bg-hover hover:text-ink"
              >
                <span className="min-w-0 flex-1">{m.questions[intent]}</span>
                <ArrowUp
                  aria-hidden
                  strokeWidth={2}
                  className="size-4 shrink-0 text-faint transition-[color,translate] duration-200 group-hover:-translate-y-0.5 group-hover:text-ink"
                />
              </button>
            </motion.li>
          ))}
        </ul>
      </motion.div>
    </div>
  );
}

/** One observation for the welcome, from the business's own forecast; none without one. */
function useNoticed(data: AnswerData): { text: string; intent: Intent } | null {
  const m = useMessages(assistantMessages).welcome;
  const cf = data.cashFlow;
  if (!cf || cf.transactionCount === 0) return null;
  const fmt = (cents: number) => money(cents, { decimals: 0, currency: cf.currency });
  const { lowestCents, lowestDate } = cf.stats;
  const threshold = cf.settings.lowBalanceThresholdCents;
  const date = formatDate(lowestDate, 'd MMM');
  if (threshold !== null && lowestCents < threshold) {
    return { text: m.noticedBelow(date, fmt(lowestCents), fmt(threshold)), intent: 'lowest' };
  }
  // Counted as the "due" answer counts it, so "Tell me more" repeats the same figure.
  const { out, outCents } = duePayments(cf);
  if (out.length > 0) {
    return { text: m.noticedDue(out.length, fmt(outCents)), intent: 'due' };
  }
  return { text: m.noticedLow(date, fmt(lowestCents)), intent: 'lowest' };
}

/** Seconds each thinking step stays up: long enough to read, short enough not to stall. */
const STEP_MS = 720;

/**
 * Before an answer: the mark's wave, and what it is doing, one step at a
 * time. It finishes once the last step has shown and the figures are in.
 */
function Thinking({
  steps,
  ready,
  onDone,
}: {
  steps: string[];
  ready: boolean;
  onDone: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState(0);
  const last = step >= steps.length - 1;
  // The parent re-renders on every keystroke; the timer must not restart with it.
  const done = useEffectEvent(onDone);

  useEffect(() => {
    if (last && !ready) return;
    const timer = setTimeout(
      () => (last ? done() : setStep((s) => s + 1)),
      reduceMotion ? 200 : STEP_MS,
    );
    return () => clearTimeout(timer);
  }, [step, last, ready, reduceMotion]);

  return (
    <div className="flex h-6 items-center gap-3">
      <PulseMark size="sm" mood="thinking" />
      <div className="relative h-5 min-w-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.p
            key={step}
            className="truncate text-body-sm text-muted"
            initial={reduceMotion ? false : { opacity: 0, y: 8, filter: 'blur(3px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -8, filter: 'blur(3px)' }}
            transition={{ duration: 0.28, ease: EASE }}
          >
            {steps[Math.min(step, steps.length - 1)]}…
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}

function SuggestionChip({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex min-h-8 cursor-pointer items-center rounded-full bg-hover px-3 py-1 text-left text-body-sm font-medium text-ink transition-colors duration-150 hover:bg-pressed disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    />
  );
}

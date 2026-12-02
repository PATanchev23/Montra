import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { useMessages } from '../../i18n';
import { cn } from '../../lib/cn';
import { AssistantChartView } from './AssistantChart';
import { withoutNotes } from './conversation';
import { assistantMessages } from './messages';
import { PulseMark } from './PulseMark';
import { ProposalCard } from './ProposalCard';
import type { AiAnswer, ProposalBefore } from './store';

const EASE = [0.22, 1, 0.36, 1] as const;

/** `**bold**` inside a line, as the model sometimes writes it; everything else stays text. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={i} className="font-semibold text-ink">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    ),
  );
}

const BULLET = /^(\s*)(?:[-•*]|\d+[.)])\s+/;

type Block =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; items: { nested: boolean; text: string }[] };

/**
 * Splits an answer into paragraphs and lists. A list can follow its lead-in
 * line directly ("By month:" then "- Aug …"), and an indented item belongs
 * under the one before it.
 */
function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      current = null;
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      const item = {
        nested: bullet[1]!.replace(/\t/g, '  ').length >= 2,
        text: line.slice(bullet[0].length),
      };
      if (current?.kind === 'list') current.items.push(item);
      else blocks.push((current = { kind: 'list', items: [item] }));
    } else if (current?.kind === 'paragraph') {
      current.lines.push(line.trim());
    } else {
      blocks.push((current = { kind: 'paragraph', lines: [line.trim()] }));
    }
  }
  return blocks;
}

/**
 * The model's words: paragraphs, "- " lists (one level of nesting) and bold.
 * Built from React elements only, never HTML, so nothing in an answer can
 * run or restyle the page.
 */
export function RichText({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-body text-ink">
      {blocksOf(text).map((block, b) =>
        block.kind === 'list' ? (
          <ul key={b} className="space-y-1.5 pl-1">
            {block.items.map((item, i) => (
              <li key={i} className={cn('flex gap-2.5', item.nested && 'pl-4')}>
                <span
                  aria-hidden
                  className={cn(
                    'mt-[0.6em] size-1 shrink-0 rounded-full',
                    item.nested ? 'border border-ink-2' : 'bg-ink-2',
                  )}
                />
                <span className="min-w-0 break-words">{inline(item.text)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={b} className="text-pretty break-words whitespace-pre-line">
            {inline(block.lines.join('\n'))}
          </p>
        ),
      )}
    </div>
  );
}

/** Before the first words: the mark's wave, and what the assistant is doing. */
function Working({ label }: { label: string }) {
  const reduceMotion = useReducedMotion();
  return (
    <div className="flex h-6 items-center gap-3">
      <PulseMark size="sm" mood="thinking" />
      <div className="relative h-5 min-w-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.p
            key={label}
            className="truncate text-body-sm text-muted"
            initial={reduceMotion ? false : { opacity: 0, y: 8, filter: 'blur(3px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -8, filter: 'blur(3px)' }}
            transition={{ duration: 0.28, ease: EASE }}
          >
            {label}…
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}

/**
 * An answer from the language model: its words as they arrive, the charts it
 * draws, the changes it proposes (each waiting for Apply or Dismiss), and why
 * it stopped short when it did.
 */
export function AiAnswerView({
  answer,
  businessId,
  currency,
  budgets,
  cash,
  retry,
  onNavigate,
}: {
  answer: AiAnswer;
  businessId: string;
  currency: string;
  budgets: Map<string, number>;
  cash?: ProposalBefore['cash'];
  /** Asks the same question again after a failure. */
  retry: ReactNode;
  onNavigate?: () => void;
}) {
  const m = useMessages(assistantMessages);
  const live = answer.state === 'thinking' || answer.state === 'writing';
  const text = withoutNotes(answer.text);

  return (
    <div className="space-y-4">
      {text ? <RichText text={text} /> : live && <Working label={m.ai.steps[answer.step]} />}

      {answer.charts.length > 0 && (
        <div className="space-y-3">
          {answer.charts.map(({ id, chart }) => (
            <AssistantChartView key={id} chart={chart} currency={currency} />
          ))}
        </div>
      )}

      {answer.proposals.length > 0 && (
        <div className="space-y-3">
          {answer.proposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              messageId={answer.id}
              proposal={proposal}
              businessId={businessId}
              currency={currency}
              budgets={budgets}
              cash={cash}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}

      {answer.state === 'stopped' && <p className="text-body-sm text-muted">{m.stopped}</p>}

      {answer.state === 'failed' && (
        <div className="space-y-3">
          <p className="text-body-lg text-ink">{answer.error}</p>
          {retry}
        </div>
      )}
    </div>
  );
}

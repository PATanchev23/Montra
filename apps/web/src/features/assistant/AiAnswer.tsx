import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { useMessages } from '../../i18n';
import { assistantMessages } from './messages';
import { PulseMark } from './PulseMark';
import { ProposalCard } from './ProposalCard';
import type { AiAnswer } from './store';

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

const BULLET = /^\s*(?:[-•*]|\d+[.)])\s+/;

/**
 * The model's words: paragraphs, "- " lists and bold. Built from React
 * elements only, never HTML, so nothing in an answer can run or restyle
 * the page.
 */
export function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).filter((block) => block.trim());
  return (
    <div className="space-y-3 text-body text-ink">
      {blocks.map((block, b) => {
        const lines = block.split('\n').filter((line) => line.trim());
        const items = lines.filter((line) => BULLET.test(line));
        if (items.length > 0 && items.length === lines.length) {
          return (
            <ul key={b} className="space-y-1.5 pl-1">
              {lines.map((line, i) => (
                <li key={i} className="flex gap-2.5">
                  <span aria-hidden className="mt-[0.6em] size-1 shrink-0 rounded-full bg-ink-2" />
                  <span className="min-w-0">{inline(line.replace(BULLET, ''))}</span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={b} className="text-pretty break-words whitespace-pre-line">
            {inline(lines.join('\n'))}
          </p>
        );
      })}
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
 * An answer from the language model: its words as they arrive, the changes
 * it proposes (each waiting for Apply or Dismiss), and why it stopped short
 * when it did.
 */
export function AiAnswerView({
  answer,
  businessId,
  currency,
  budgets,
  retry,
  onNavigate,
}: {
  answer: AiAnswer;
  businessId: string;
  currency: string;
  budgets: Map<string, number>;
  /** Asks the same question again after a failure. */
  retry: ReactNode;
  onNavigate?: () => void;
}) {
  const m = useMessages(assistantMessages);
  const live = answer.state === 'thinking' || answer.state === 'writing';

  return (
    <div className="space-y-4">
      {answer.text ? (
        <RichText text={answer.text} />
      ) : (
        live && <Working label={m.ai.steps[answer.step]} />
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

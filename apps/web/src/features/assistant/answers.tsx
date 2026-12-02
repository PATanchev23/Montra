import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useEffectEvent, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { useMessages } from '../../i18n';
import { formatDate } from '../../lib/format';
import { assistantMessages } from './messages';
import { buildReply, type Reply } from './replies';
import type { AnswerData } from './steps';
import type { Intent } from './store';

/** Seconds per word as an answer streams in; quick enough to read along, slow enough to notice. */
const WORD_S = 0.032;

/**
 * An answer, written out word by word the first time it is shown (each word
 * surfacing from a soft blur), then its figures and action beneath. Older
 * answers, and every answer with reduced motion, render whole.
 */
export function Answer({
  intent,
  data,
  fresh,
  onRead,
  onClose,
  suggestions,
}: {
  intent: Intent | null;
  data: AnswerData;
  fresh: boolean;
  onRead: () => void;
  onClose?: () => void;
  /** For a question it cannot answer: what it can. */
  suggestions?: ReactNode;
}) {
  const m = useMessages(assistantMessages);
  const reduceMotion = useReducedMotion();
  const reply = useMemo<Reply>(
    () => (intent === null ? { text: m.answers.fallback } : buildReply(intent, data, m)),
    [intent, data, m],
  );
  const words = reply.text.split(' ');
  const animate = fresh && !reduceMotion;
  const streamMs = animate ? words.length * WORD_S * 1000 + 350 : 0;

  // Called once the words are in; an effect event, so re-renders do not restart the clock.
  const read = useEffectEvent(onRead);
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => read(), streamMs);
    return () => clearTimeout(timer);
  }, [fresh, streamMs]);

  const after = animate ? words.length * WORD_S + 0.1 : 0;
  const today = data.cashFlow?.today;

  return (
    <div>
      <p className="text-body-lg text-ink">
        <span className="sr-only">{reply.text}</span>
        <span aria-hidden>
          {animate
            ? words.map((word, i) => (
                <motion.span
                  key={i}
                  className="inline-block whitespace-pre"
                  initial={{ opacity: 0, filter: 'blur(4px)', y: 2 }}
                  animate={{ opacity: 1, filter: 'blur(0px)', y: 0 }}
                  transition={{ duration: 0.32, delay: i * WORD_S, ease: [0.22, 1, 0.36, 1] }}
                >
                  {i < words.length - 1 ? `${word} ` : word}
                </motion.span>
              ))
            : reply.text}
        </span>
      </p>

      {(reply.blocks || suggestions) && (
        <motion.div
          className="mt-4 space-y-4"
          initial={animate ? { opacity: 0, y: 8 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: after, ease: [0.22, 1, 0.36, 1] }}
        >
          {reply.blocks}
          {suggestions}
        </motion.div>
      )}

      {(reply.action || (intent !== null && today)) && (
        <motion.div
          className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2"
          initial={animate ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3, delay: after + 0.15 }}
        >
          {reply.action && (
            <Button asChild size="sm" variant="secondary">
              <Link to={reply.action.to} onClick={onClose}>
                {reply.action.label}
              </Link>
            </Button>
          )}
          {intent !== null && today && data.cashFlow!.transactionCount > 0 && (
            <span className="tabular text-caption text-muted">
              {m.answers.source(formatDate(today, 'd MMM yyyy'))}
            </span>
          )}
        </motion.div>
      )}
    </div>
  );
}

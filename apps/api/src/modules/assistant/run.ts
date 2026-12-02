import {
  ASSISTANT_ACTIONS_MAX,
  ASSISTANT_ERROR_CODES,
  type AssistantEvent,
  type AssistantTurn,
} from '@montra/shared';
import { toResponseInputItems } from 'openai/lib/responses/ResponseInputItems';
import {
  AssistantFailure,
  type AssistantModel,
  type FunctionTool,
  type ModelResponse,
  type ResponseInputItem,
} from './model';
import { TOOL_STEPS, type ToolOutcome } from './tools';

/** Model calls per question: enough to look a few things up, then answer. */
export const MAX_ROUNDS = 5;

export interface RunOptions {
  model: AssistantModel;
  instructions: string;
  /** The conversation, ending with the reader's question. */
  history: AssistantTurn[];
  tools: FunctionTool[];
  runTool: (name: string, args: Record<string, unknown>) => Promise<ToolOutcome>;
  signal: AbortSignal;
  /** Tokens used by each model call, for the log. */
  onUsage?: (usage: ModelResponse['usage']) => void;
}

const failed = () =>
  new AssistantFailure(ASSISTANT_ERROR_CODES.UNAVAILABLE, 'Ask Montra could not answer just now.');

/**
 * One answer, as events for the reader: what it is doing, its words as they
 * are written, and any change it proposes. The model may call tools for a
 * few rounds; reading tools run at once, proposals go to the reader. The last
 * round offers no tools, so the model always ends by answering.
 */
export async function* runAssistant(options: RunOptions): AsyncGenerator<AssistantEvent> {
  const { model, instructions, tools, runTool, signal } = options;
  const input: ResponseInputItem[] = options.history.map((turn) => ({
    role: turn.role,
    content: turn.text,
  }));
  let wrote = false;
  let proposals = 0;

  yield { type: 'step', step: 'reading' };

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const last = round === MAX_ROUNDS - 1;
    const stream = await model({ instructions, input, tools: last ? [] : tools }, signal);
    let response: ModelResponse | null = null;
    // Words written after a tool call start a new paragraph.
    let paragraph = wrote;

    for await (const event of stream) {
      switch (event.type) {
        case 'response.output_text.delta':
          if (paragraph) {
            yield { type: 'text', delta: '\n\n' };
            paragraph = false;
          }
          wrote = true;
          yield { type: 'text', delta: event.delta };
          break;
        case 'response.output_item.added':
          if (event.item.type === 'function_call') {
            const name = event.item.name;
            yield {
              type: 'step',
              step: TOOL_STEPS[name] ?? (name.startsWith('propose_') ? 'proposing' : 'reading'),
            };
          }
          break;
        case 'response.completed':
        case 'response.incomplete':
          response = event.response;
          break;
        case 'response.failed':
        case 'error':
          throw failed();
      }
    }

    if (!response) throw failed();
    options.onUsage?.(response.usage);
    const calls = response.output.filter((item) => item.type === 'function_call');
    // Cut short (the length limit): what was written stands.
    if (calls.length === 0 || response.status === 'incomplete') break;

    // With nothing stored at OpenAI, the next round needs this one's items, reasoning included.
    input.push(...toResponseInputItems(response.output));
    for (const call of calls) {
      let outcome: ToolOutcome;
      let args: unknown;
      try {
        args = JSON.parse(call.arguments);
      } catch {
        args = null;
      }
      if (typeof args !== 'object' || args === null) {
        outcome = { output: { error: 'The arguments were not valid JSON.' } };
      } else if (call.name.startsWith('propose_') && proposals >= ASSISTANT_ACTIONS_MAX) {
        outcome = {
          output: {
            error: `At most ${ASSISTANT_ACTIONS_MAX} changes per answer. Ask the reader to apply these first.`,
          },
        };
      } else {
        outcome = await runTool(call.name, args as Record<string, unknown>);
      }
      if ('proposal' in outcome) {
        proposals++;
        yield { type: 'action', id: call.call_id, action: outcome.proposal };
      }
      input.push({
        type: 'function_call_output',
        call_id: call.call_id,
        output: JSON.stringify(outcome.output),
      });
    }
  }

  yield { type: 'done' };
}

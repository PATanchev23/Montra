import { ASSISTANT_ERROR_CODES } from '@montra/shared';
import OpenAI, { APIError, APIUserAbortError } from 'openai';

export type ResponseStreamEvent = OpenAI.Responses.ResponseStreamEvent;
export type ResponseInputItem = OpenAI.Responses.ResponseInputItem;
export type FunctionTool = OpenAI.Responses.FunctionTool;
export type ModelResponse = OpenAI.Responses.Response;

/** What one turn of the conversation asks of the model. */
export interface ModelRequest {
  instructions: string;
  input: ResponseInputItem[];
  tools: FunctionTool[];
}

/**
 * The one call Ask Montra makes: a streamed response. The app gets it from
 * OPENAI_API_KEY; tests pass a fake that replays scripted events.
 */
export type AssistantModel = (
  request: ModelRequest,
  signal: AbortSignal,
) => Promise<AsyncIterable<ResponseStreamEvent>>;

/**
 * The model behind Ask Montra, through the Responses API. Nothing is stored
 * on OpenAI's side (`store: false`), so each turn sends the conversation and
 * the reasoning it needs back with it, encrypted.
 */
export function openAiModel(apiKey: string, model: string): AssistantModel {
  const client = new OpenAI({ apiKey, maxRetries: 1, timeout: 45_000 });
  return async ({ instructions, input, tools }, signal) =>
    client.responses.create(
      {
        model,
        instructions,
        input,
        tools,
        stream: true,
        store: false,
        include: ['reasoning.encrypted_content'],
        reasoning: { effort: 'low' },
        parallel_tool_calls: true,
        max_output_tokens: 4000,
      },
      { signal },
    );
}

export class AssistantFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AssistantFailure';
  }
}

/** True when the reader stopped the answer (the request was aborted), not a failure. */
export function isAbort(err: unknown): boolean {
  return (
    err instanceof APIUserAbortError ||
    (err instanceof Error && (err.name === 'AbortError' || err.name === 'APIUserAbortError'))
  );
}

/**
 * The provider's failures, as the reader should hear them. Details (which can
 * name the account) go to the log, never into the answer.
 */
export function toFailure(err: unknown): AssistantFailure {
  if (err instanceof AssistantFailure) return err;
  if (err instanceof APIError) {
    if (err.status === 401 || err.status === 403) {
      return new AssistantFailure(
        ASSISTANT_ERROR_CODES.MISCONFIGURED,
        'Ask Montra is not set up correctly on the server.',
      );
    }
    if (err.status === 429) {
      return new AssistantFailure(
        ASSISTANT_ERROR_CODES.BUSY,
        err.code === 'insufficient_quota'
          ? 'Ask Montra has reached its spending limit for now.'
          : 'Ask Montra is busy. Try again in a moment.',
      );
    }
  }
  return new AssistantFailure(
    ASSISTANT_ERROR_CODES.UNAVAILABLE,
    'Ask Montra could not answer just now.',
  );
}

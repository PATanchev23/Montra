import { z } from 'zod';

/*
 * Push notifications through Expo's push service, which hands them on to Apple
 * (APNs) and Google (FCM). Apple's and Google's keys live in the Expo project,
 * not here. https://docs.expo.dev/push-notifications/sending-notifications/
 */

export interface PushMessage {
  /** The phone's Expo push token. */
  to: string;
  title: string;
  body: string;
  /** Read by the app when the notification is tapped. */
  data?: Record<string, string>;
  sound?: 'default';
  /** The Android channel the app created. */
  channelId?: string;
  priority?: 'default' | 'normal' | 'high';
}

const ticketSchema = z.union([
  z.object({ status: z.literal('ok'), id: z.string() }),
  z.object({
    status: z.literal('error'),
    message: z.string(),
    /** DeviceNotRegistered: the app was removed or its notifications refused. */
    details: z.object({ error: z.string().optional() }).optional(),
  }),
]);
export type PushTicket = z.infer<typeof ticketSchema>;

/** Sends messages and returns one ticket for each, in the same order. */
export type PushSender = (messages: PushMessage[]) => Promise<PushTicket[]>;

const SEND_URL = 'https://exp.host/--/api/v2/push/send';
/** The service takes up to 100 messages a request. */
const BATCH = 100;

const responseSchema = z.object({ data: z.array(ticketSchema) });

export function expoPushSender(accessToken?: string, fetcher: typeof fetch = fetch): PushSender {
  return async (messages) => {
    const tickets: PushTicket[] = [];
    for (let i = 0; i < messages.length; i += BATCH) {
      const batch = messages.slice(i, i + BATCH);
      const response = await fetcher(SEND_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'accept-encoding': 'gzip, deflate',
          'content-type': 'application/json',
          ...(accessToken && { authorization: `Bearer ${accessToken}` }),
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(15_000),
      });
      const payload: unknown = await response.json().catch(() => undefined);
      const parsed = responseSchema.safeParse(payload);
      if (!response.ok || !parsed.success || parsed.data.data.length !== batch.length) {
        throw new Error(`Push not sent: the service answered ${response.status}`);
      }
      tickets.push(...parsed.data.data);
    }
    return tickets;
  };
}

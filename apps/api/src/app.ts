import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import sensible from '@fastify/sensible';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { API_PREFIX } from '@montra/shared';
import Fastify, { type FastifyServerOptions } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import type { Env } from './config/env';
import { AppError } from './lib/app-error';
import { resendMailer, type Mailer } from './lib/email';
import { expoPushSender, type PushSender } from './lib/push';
import { openAiModel, type AssistantModel } from './modules/assistant/model';
import { assistantRoutes } from './modules/assistant/routes';
import { openAiReceiptReader, type ReceiptReader } from './modules/receipts/reader';
import { receiptRoutes } from './modules/receipts/routes';
import { reviewCheckRoutes, reviewRoutes } from './modules/review/routes';
import { clientRoutes, invitationRoutes, memberRoutes } from './modules/members/routes';
import { authRoutes } from './modules/auth/routes';
import { billingRoutes } from './modules/billing/routes';
import { businessRoutes } from './modules/businesses/routes';
import { dashboardRoutes } from './modules/dashboard/routes';
import { financeRoutes } from './modules/finance/routes';
import { categoryRoutes } from './modules/categories/routes';
import { healthRoutes } from './modules/health/routes';
import { importRoutes, importTemplateRoutes } from './modules/imports/routes';
import { onboardingRoutes } from './modules/onboarding/routes';
import { liveAlertsPlugin } from './modules/push/live';
import { transactionRoutes } from './modules/transactions/routes';
import { authPlugin } from './plugins/auth';
import { errorsPlugin } from './plugins/errors';
import { prismaPlugin } from './plugins/prisma';

const VERSION = '0.1.0';

// Pino logs no headers by default; this keeps credentials out even if a
// serializer or log call starts including them.
const REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.refreshToken',
  '*.accessToken',
];

function loggerOptions(env: Env): FastifyServerOptions['logger'] {
  if (env.NODE_ENV === 'test') return false;
  if (env.NODE_ENV === 'development') {
    return {
      level: env.LOG_LEVEL,
      redact: REDACT,
      transport: {
        target: 'pino-pretty',
        options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
      },
    };
  }
  return { level: env.LOG_LEVEL, redact: REDACT };
}

export interface AppDependencies {
  /** Replaces the Stripe client made from STRIPE_SECRET_KEY (tests pass one with stubbed calls). */
  stripe?: Stripe | null;
  /** Replaces Ask Montra's model made from OPENAI_API_KEY (tests pass a scripted one). */
  assistantModel?: AssistantModel | null;
  /** Replaces the receipt reader made from OPENAI_API_KEY (tests pass a scripted one). */
  receiptReader?: ReceiptReader | null;
  /** Replaces the Resend mailer made from RESEND_API_KEY (tests pass one that records). */
  mailer?: Mailer | null;
  /** Replaces Expo's push service for notifications as things happen; none in tests unless given. */
  pushSender?: PushSender | null;
}

/** Builds a fully configured app without listening, so tests can drive it via `app.inject`. */
export async function buildApp(env: Env, dependencies: AppDependencies = {}) {
  const stripe =
    dependencies.stripe !== undefined
      ? dependencies.stripe
      : env.STRIPE_SECRET_KEY
        ? new Stripe(env.STRIPE_SECRET_KEY, { appInfo: { name: 'Montra', version: VERSION } })
        : null;
  const assistantModel =
    dependencies.assistantModel !== undefined
      ? dependencies.assistantModel
      : env.OPENAI_API_KEY
        ? openAiModel(env.OPENAI_API_KEY, env.OPENAI_MODEL)
        : null;
  const mailer =
    dependencies.mailer !== undefined
      ? dependencies.mailer
      : env.RESEND_API_KEY
        ? resendMailer(env.RESEND_API_KEY, env.EMAIL_FROM)
        : null;

  const receiptReader =
    dependencies.receiptReader !== undefined
      ? dependencies.receiptReader
      : env.OPENAI_API_KEY
        ? openAiReceiptReader(env.OPENAI_API_KEY, env.OPENAI_MODEL)
        : null;
  const pushSender =
    dependencies.pushSender !== undefined
      ? dependencies.pushSender
      : env.NODE_ENV === 'test'
        ? null
        : expoPushSender(env.EXPO_ACCESS_TOKEN);

  const app = Fastify({
    logger: loggerOptions(env),
    genReqId: (request) => {
      const incoming = request.headers['x-request-id'];
      return typeof incoming === 'string' && incoming.length <= 128 ? incoming : randomUUID();
    },
    trustProxy: env.NODE_ENV === 'production',
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    credentials: true,
    exposedHeaders: ['x-request-id'],
  });
  await app.register(sensible);
  await app.register(errorsPlugin);
  await app.register(prismaPlugin, { databaseUrl: env.DATABASE_URL });
  await app.register(cookie);
  // Opt-in per route (see config.rateLimit on the auth routes).
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_request, context) =>
      new AppError(
        context.statusCode,
        'TOO_MANY_REQUESTS',
        `Too many attempts. Try again in ${context.after}.`,
      ),
  });
  await app.register(authPlugin, {
    secret: env.JWT_SECRET,
    accessTokenTtlMinutes: env.ACCESS_TOKEN_TTL_MINUTES,
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Montra API',
        description: 'Cash-flow management for e-commerce',
        version: VERSION,
      },
      components: {
        securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      },
    },
    transform: jsonSchemaTransform,
  });
  // staticCSP adds the CSP header swagger-ui needs alongside helmet's defaults.
  await app.register(swaggerUi, { routePrefix: '/api/docs', staticCSP: true });

  // Before the routes, so their writes are watched.
  if (pushSender) await app.register(liveAlertsPlugin, { send: pushSender });
  await app.register(healthRoutes, { prefix: API_PREFIX, version: VERSION });
  await app.register(authRoutes, { prefix: `${API_PREFIX}/auth`, env, mailer });
  await app.register(onboardingRoutes, { prefix: `${API_PREFIX}/onboarding` });
  await app.register(businessRoutes, { prefix: `${API_PREFIX}/businesses`, env });
  await app.register(transactionRoutes, {
    prefix: `${API_PREFIX}/businesses/:businessId/transactions`,
  });
  await app.register(importRoutes, { prefix: `${API_PREFIX}/businesses/:businessId/imports` });
  await app.register(dashboardRoutes, {
    prefix: `${API_PREFIX}/businesses/:businessId/dashboard`,
  });
  await app.register(financeRoutes, { prefix: `${API_PREFIX}/businesses/:businessId` });
  await app.register(categoryRoutes, {
    prefix: `${API_PREFIX}/businesses/:businessId/categories`,
  });
  await app.register(memberRoutes, {
    prefix: `${API_PREFIX}/businesses/:businessId`,
    env,
    mailer,
  });
  await app.register(invitationRoutes, { prefix: `${API_PREFIX}/invitations` });
  await app.register(clientRoutes, { prefix: `${API_PREFIX}/clients` });
  await app.register(reviewRoutes, { prefix: `${API_PREFIX}/clients/review` });
  await app.register(reviewCheckRoutes, { prefix: `${API_PREFIX}/businesses/:businessId/review` });
  await app.register(assistantRoutes, {
    prefix: `${API_PREFIX}/businesses/:businessId/assistant`,
    model: assistantModel,
    modelName: env.OPENAI_MODEL,
    rateLimitMax: env.ASSISTANT_RATE_LIMIT_MAX,
  });
  await app.register(receiptRoutes, {
    prefix: `${API_PREFIX}/businesses/:businessId/receipts`,
    reader: receiptReader,
    rateLimitMax: env.ASSISTANT_RATE_LIMIT_MAX,
  });
  await app.register(importTemplateRoutes, { prefix: `${API_PREFIX}/imports` });
  await app.register(billingRoutes, {
    prefix: `${API_PREFIX}/billing`,
    billing: {
      stripe,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      products: { pro: env.STRIPE_PRODUCT_PRO, business: env.STRIPE_PRODUCT_BUSINESS },
      webAppUrl: env.WEB_APP_URL.replace(/\/+$/, ''),
      // Only a production server may hold a live key (see config/env.ts).
      testMode: !env.STRIPE_SECRET_KEY?.includes('_live_'),
    },
  });

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;

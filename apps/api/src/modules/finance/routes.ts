import {
  alertsResponseSchema,
  apiErrorSchema,
  budgetLimitsResponseSchema,
  budgetMonthResponseSchema,
  budgetQuerySchema,
  budgetRecommendationQuerySchema,
  budgetRecommendationSchema,
  cashFlowResponseSchema,
  cashSettingsRequestSchema,
  cashSettingsSchema,
  forecastMethodsResponseSchema,
  reportQuerySchema,
  reportResponseSchema,
  scenarioPresetsResponseSchema,
  scenarioQuerySchema,
  simulationResponseSchema,
  updateBudgetsRequestSchema,
  updateForecastMethodRequestSchema,
  vatSettingsRequestSchema,
  vatSettingsSchema,
} from '@montra/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { authOf } from '../../plugins/auth';
import { editorOnly, requireMembership } from '../businesses/access';
import {
  getAlerts,
  getBudgetRecommendation,
  getBudgets,
  getCashFlow,
  getForecastMethods,
  getReport,
  getScenarioPresets,
  replaceBudgets,
  runSimulation,
  updateCashSettings,
  updateForecastMethod,
  updateVatSettings,
} from './service';

const businessParamsSchema = z.object({ businessId: z.string().min(1).max(64) });

const readErrors = { 400: apiErrorSchema, 401: apiErrorSchema, 404: apiErrorSchema };
const writeErrors = { ...readErrors, 403: apiErrorSchema };

/**
 * Everything under /businesses/:businessId that is computed from the ledger:
 * cash flow, budgets, simulations, reports and alerts. Any member may read;
 * only the OWNER or the ACCOUNTANT may change the cash settings or the budgets.
 */
export const financeRoutes: FastifyPluginAsyncZod = async (app) => {
  app.addHook('onRequest', app.authenticate);
  const owner = editorOnly(app.db);
  const member = async (businessId: string, userId: string) =>
    requireMembership(app.db, userId, businessId);

  app.get(
    '/cash-flow',
    {
      schema: {
        tags: ['finance'],
        summary: 'Monthly cash flow, the balance with its 90-day projection, and upcoming payments',
        description:
          'Recurring payments are recognised from the ledger (a description paid once a month in at least three of the last six months); everything else is projected at its rate over the last 90 days. Balances start from the bank balance in the cash settings, or from zero without one.',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        response: { 200: cashFlowResponseSchema, ...readErrors },
      },
    },
    async (request) => {
      await member(request.params.businessId, authOf(request).userId);
      return getCashFlow(app.db, request.params.businessId);
    },
  );

  app.put(
    '/cash-settings',
    {
      onRequest: owner,
      schema: {
        tags: ['finance'],
        summary: 'Set the bank balance today and the low-balance warning (OWNER or ACCOUNTANT)',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        body: cashSettingsRequestSchema,
        response: { 200: cashSettingsSchema, ...writeErrors },
      },
    },
    async (request) => updateCashSettings(app.db, request.params.businessId, request.body),
  );

  app.put(
    '/vat-settings',
    {
      onRequest: owner,
      schema: {
        tags: ['finance'],
        summary:
          'Set whether the business is registered for VAT, its sales before Montra, and which income counts toward the threshold (OWNER or ACCOUNTANT)',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        body: vatSettingsRequestSchema,
        response: { 200: vatSettingsSchema, ...writeErrors },
      },
    },
    async (request) => updateVatSettings(app.db, request.params.businessId, request.body),
  );

  app.get(
    '/forecast-methods',
    {
      schema: {
        tags: ['finance'],
        summary: 'How the forecast projects each category that does not repeat on a schedule',
        description:
          'Every category spread by the forecast: its method (the 90-day average unless set), and what its history suggests for the others.',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        response: { 200: forecastMethodsResponseSchema, ...readErrors },
      },
    },
    async (request) => {
      await member(request.params.businessId, authOf(request).userId);
      return getForecastMethods(app.db, request.params.businessId);
    },
  );

  app.put(
    '/forecast-methods',
    {
      onRequest: owner,
      schema: {
        tags: ['finance'],
        summary: "Set one category's forecast method (OWNER or ACCOUNTANT)",
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        body: updateForecastMethodRequestSchema,
        response: { 200: forecastMethodsResponseSchema, ...writeErrors },
      },
    },
    async (request) => updateForecastMethod(app.db, request.params.businessId, request.body),
  );

  app.get(
    '/budgets',
    {
      schema: {
        tags: ['finance'],
        summary: 'Spending against each monthly budget, for one month',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        querystring: budgetQuerySchema,
        response: { 200: budgetMonthResponseSchema, ...readErrors },
      },
    },
    async (request) => {
      await member(request.params.businessId, authOf(request).userId);
      return getBudgets(app.db, request.params.businessId, request.query.month);
    },
  );

  app.get(
    '/budgets/recommendation',
    {
      schema: {
        tags: ['finance'],
        summary: 'A recommended monthly limit for every expense category',
        description:
          'Drawn from the last six full months (the median month, never below what repeats monthly) and checked against the income expected over the next three months, less the share the goal saves. Flexible categories are trimmed by up to half to fit; recurring ones never are.',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        querystring: budgetRecommendationQuerySchema,
        response: { 200: budgetRecommendationSchema, ...readErrors },
      },
    },
    async (request) => {
      await member(request.params.businessId, authOf(request).userId);
      return getBudgetRecommendation(app.db, request.params.businessId, request.query.goal);
    },
  );

  app.put(
    '/budgets',
    {
      onRequest: owner,
      schema: {
        tags: ['finance'],
        summary: 'Replace every monthly budget (OWNER or ACCOUNTANT)',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        body: updateBudgetsRequestSchema,
        response: { 200: budgetLimitsResponseSchema, ...writeErrors },
      },
    },
    async (request) => replaceBudgets(app.db, request.params.businessId, request.body),
  );

  app.get(
    '/simulations',
    {
      schema: {
        tags: ['finance'],
        summary: 'Ready-made what-if scenarios, sized to this business',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        response: { 200: scenarioPresetsResponseSchema, ...readErrors },
      },
    },
    async (request) => {
      await member(request.params.businessId, authOf(request).userId);
      return getScenarioPresets(app.db, request.params.businessId);
    },
  );

  app.get(
    '/simulations/run',
    {
      schema: {
        tags: ['finance'],
        summary: 'The 90-day plan with and without a what-if',
        description:
          'Read-only: the rule is sent in the query string and nothing is saved, so viewers can run scenarios too.',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        querystring: scenarioQuerySchema,
        response: { 200: simulationResponseSchema, ...readErrors },
      },
    },
    async (request) => {
      await member(request.params.businessId, authOf(request).userId);
      return runSimulation(app.db, request.params.businessId, request.query);
    },
  );

  app.get(
    '/reports',
    {
      schema: {
        tags: ['finance'],
        summary: 'Profit and loss by category and quarter, monthly totals and top income',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        querystring: reportQuerySchema,
        response: { 200: reportResponseSchema, ...readErrors },
      },
    },
    async (request) => {
      await member(request.params.businessId, authOf(request).userId);
      return getReport(app.db, request.params.businessId, request.query.year);
    },
  );

  app.get(
    '/alerts',
    {
      schema: {
        tags: ['finance'],
        summary: 'Payments due within three days, overspent budgets and a projected low balance',
        security: [{ bearerAuth: [] }],
        params: businessParamsSchema,
        response: { 200: alertsResponseSchema, ...readErrors },
      },
    },
    async (request) => {
      await member(request.params.businessId, authOf(request).userId);
      return getAlerts(app.db, request.params.businessId);
    },
  );
};

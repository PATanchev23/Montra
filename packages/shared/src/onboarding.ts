import { z } from 'zod';
import {
  businessNameSchema,
  currencySchema,
  INDUSTRY_MAX_LENGTH,
  membershipSummarySchema,
  timeZoneSchema,
} from './business';
import { MAX_CENTS } from './money';

/** `error.code` values the onboarding endpoints add to the standard error envelope. */
export const ONBOARDING_ERROR_CODES = {
  /** Onboarding already created this user's business; it cannot be changed or repeated. */
  ALREADY_COMPLETED: 'ONBOARDING_ALREADY_COMPLETED',
  /** The saved draft is missing required answers; `details` lists them like VALIDATION_ERROR. */
  INCOMPLETE: 'ONBOARDING_INCOMPLETE',
  /** The draft was saved again while completing; nothing was created. Review and retry. */
  CHANGED: 'ONBOARDING_CHANGED',
} as const;
export type OnboardingErrorCode =
  (typeof ONBOARDING_ERROR_CODES)[keyof typeof ONBOARDING_ERROR_CODES];

/** Mirrors the database's OnboardingStep enum, in the order the user walks through it. */
export const onboardingStepSchema = z.enum(['BUSINESS_DETAILS', 'FINANCIAL_PREFERENCES', 'REVIEW']);
export type OnboardingStep = z.infer<typeof onboardingStepSchema>;

/**
 * NOT_STARTED: no progress saved yet. IN_PROGRESS: resume at `currentStep`.
 * COMPLETED: the business has been created.
 */
export const onboardingStatusSchema = z.enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED']);
export type OnboardingStatus = z.infer<typeof onboardingStatusSchema>;

export const businessDetailsSchema = z.object({
  name: businessNameSchema,
  /** Free-form business type, e.g. "Consumer electronics". Blank means not provided. */
  industry: z
    .string()
    .trim()
    .max(INDUSTRY_MAX_LENGTH, `Use at most ${INDUSTRY_MAX_LENGTH} characters.`)
    .optional(),
  currency: currencySchema,
  timezone: timeZoneSchema,
});
export type BusinessDetails = z.infer<typeof businessDetailsSchema>;

/**
 * PATCH /businesses/:businessId (owner only): the same details onboarding asks
 * for. The currency can change only while `currencyLocked` is false.
 */
export const updateBusinessRequestSchema = businessDetailsSchema;
export type UpdateBusinessRequest = z.infer<typeof updateBusinessRequestSchema>;

/** Every preference is optional; omitted ones fall back to the business defaults. */
export const financialPreferencesSchema = z.object({
  /** Month the financial year starts, 1 (January) to 12. */
  fiscalYearStartMonth: z
    .int('Choose a month.')
    .min(1, 'Choose a month.')
    .max(12, 'Choose a month.')
    .optional(),
  /** Warn when the projected balance drops below this many cents. Null clears it. */
  lowBalanceThresholdCents: z
    .int('Enter a whole amount in cents.')
    .min(0, 'The threshold cannot be negative.')
    .max(MAX_CENTS, 'The threshold is too large.')
    .nullable()
    .optional(),
  /**
   * The starting balance: cash in the business's bank accounts before its
   * first transaction; negative if overdrawn. Every transaction is added on
   * top of it, so today's balance follows from the records. Null or omitted:
   * not given (it can be entered later, on Cash flow).
   */
  bankBalanceCents: z
    .int('Enter a whole amount in cents.')
    .min(-MAX_CENTS, 'The balance is too large.')
    .max(MAX_CENTS, 'The balance is too large.')
    .nullable()
    .optional(),
});
export type FinancialPreferences = z.infer<typeof financialPreferencesSchema>;

/**
 * Answers saved so far. Fields may be missing, but any field present must be
 * valid, so a resumed draft never holds data the final step would reject.
 */
export const onboardingDraftSchema = z.object({
  businessDetails: businessDetailsSchema.partial().optional(),
  financialPreferences: financialPreferencesSchema.optional(),
});
export type OnboardingDraft = z.infer<typeof onboardingDraftSchema>;

/** The complete answers needed to create the business. */
export const onboardingSubmissionSchema = z.object({
  businessDetails: businessDetailsSchema,
  financialPreferences: financialPreferencesSchema.optional(),
});
export type OnboardingSubmission = z.infer<typeof onboardingSubmissionSchema>;

/** Saves progress so the user can leave and resume. Replaces the previously saved draft. */
export const saveOnboardingRequestSchema = z.object({
  currentStep: onboardingStepSchema,
  draft: onboardingDraftSchema,
});
export type SaveOnboardingRequest = z.infer<typeof saveOnboardingRequestSchema>;

export const onboardingProgressSchema = z.object({
  status: onboardingStatusSchema,
  currentStep: onboardingStepSchema,
  draft: onboardingDraftSchema,
  completedAt: z.iso.datetime().nullable(),
  /** The business onboarding created; set once status is COMPLETED. */
  businessId: z.string().nullable(),
});
export type OnboardingProgress = z.infer<typeof onboardingProgressSchema>;

/**
 * Completing takes no body: the server validates the saved draft against
 * onboardingSubmissionSchema, then creates the business and OWNER membership.
 */
export const completeOnboardingResponseSchema = z.object({
  onboarding: onboardingProgressSchema,
  membership: membershipSummarySchema,
});
export type CompleteOnboardingResponse = z.infer<typeof completeOnboardingResponseSchema>;

/**
 * POST /businesses: another business for an account that already owns one,
 * from the same answers onboarding asks for. Allowed while the account owns
 * fewer businesses than its plan's limit (BUSINESS_LIMITS).
 */
export const createBusinessRequestSchema = onboardingSubmissionSchema;
export type CreateBusinessRequest = z.infer<typeof createBusinessRequestSchema>;

export const createBusinessResponseSchema = z.object({ membership: membershipSummarySchema });
export type CreateBusinessResponse = z.infer<typeof createBusinessResponseSchema>;

/** Why POST /businesses refused, for the web app to explain. */
export const BUSINESS_ERROR_CODES = {
  /** The account owns as many businesses as its plan allows. */
  LIMIT_REACHED: 'BUSINESS_LIMIT_REACHED',
  /** The account owns no business yet: the first one is created through onboarding. */
  ONBOARD_FIRST: 'BUSINESS_ONBOARD_FIRST',
  /** The currency cannot change once money is recorded in it. */
  CURRENCY_LOCKED: 'CURRENCY_LOCKED',
} as const;

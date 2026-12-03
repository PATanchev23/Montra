import { z } from 'zod';
import { membershipSummarySchema } from './business';
import { onboardingStatusSchema, onboardingStepSchema } from './onboarding';

export const PASSWORD_MIN_LENGTH = 10;
/** Upper bound keeps hashing cost predictable and blocks oversized-input abuse. */
export const PASSWORD_MAX_LENGTH = 128;
/** The longest address SMTP can deliver to (RFC 5321). */
export const EMAIL_MAX_LENGTH = 254;
export const USER_NAME_MAX_LENGTH = 100;

/** The database only accepts emails in this form (see User_email_normalized_check). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Accepts any casing and surrounding spaces; always yields the normalised form. */
export const emailSchema = z
  .string()
  .overwrite(normalizeEmail)
  .max(EMAIL_MAX_LENGTH, 'Use a shorter email address.')
  .pipe(z.email('Enter a valid email address.'));

/**
 * Rules for choosing a password. Length is the only rule, as NIST SP 800-63B
 * recommends. Passwords are never trimmed: every character counts.
 */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`);

export const userNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name.')
  .max(USER_NAME_MAX_LENGTH, `Use at most ${USER_NAME_MAX_LENGTH} characters.`);

/** Creates the account only; the business is set up afterwards in onboarding. */
/**
 * What someone signs up as: running a business (set up next, as its owner),
 * or an accountant (who works in the firms that invite them).
 */
export const accountTypeSchema = z.enum(['BUSINESS', 'ACCOUNTANT']);
export type AccountType = z.infer<typeof accountTypeSchema>;

/** The language of emails Montra sends the reader (confirm your email, reset links…). */
export const emailLanguageSchema = z.enum(['en', 'bg']).default('en');

export const registerRequestSchema = z.object({
  name: userNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
  accountType: accountTypeSchema.default('BUSINESS'),
  /** For the "confirm your email" message. */
  language: emailLanguageSchema,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: emailSchema,
  // Not checked against the current policy, so a policy change never locks
  // existing users out. The cap still bounds hashing work.
  password: z
    .string()
    .min(1, 'Enter your password.')
    .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** DELETE /auth/me: the current password, so an unattended signed-in tab cannot delete the account. */
export const deleteAccountRequestSchema = z.object({
  password: loginRequestSchema.shape.password,
});
export type DeleteAccountRequest = z.infer<typeof deleteAccountRequestSchema>;

// ── Profile and password ─────────────────────────────────────────────────

/** The current password, to confirm a sensitive change; any length, like signing in. */
const currentPasswordSchema = loginRequestSchema.shape.password;

/**
 * PATCH /auth/me: name and email. A new email also needs the current
 * password, so an unattended signed-in tab cannot take the account over.
 */
export const updateProfileRequestSchema = z.object({
  name: userNameSchema,
  email: emailSchema,
  currentPassword: currentPasswordSchema.optional(),
  /** For the "confirm your email" message a new email gets. */
  language: emailLanguageSchema,
});
export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;

/** PUT /auth/password: signs out every other session. */
export const changePasswordRequestSchema = z.object({
  currentPassword: currentPasswordSchema,
  newPassword: newPasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

// ── Forgotten password ───────────────────────────────────────────────────

/** How long a password reset link works. */
export const PASSWORD_RESET_MINUTES = 60;

/** POST /auth/forgot-password: always answers the same, whether or not the email has an account. */
export const forgotPasswordRequestSchema = z.object({
  email: emailSchema,
  /** The language of the email: the reader's, as they asked in it. */
  language: emailLanguageSchema,
});
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;

/** The token in a reset link: 32 random bytes, base64url. */
export const passwordResetTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** POST /auth/reset-password: a new password for the link's account; ends every session. */
export const resetPasswordRequestSchema = z.object({
  token: passwordResetTokenSchema,
  password: newPasswordSchema,
});
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

// ── Confirming the email ─────────────────────────────────────────────────

/** How long a "confirm your email" link works. */
export const EMAIL_VERIFICATION_HOURS = 48;

/** POST /auth/verify-email: the token from the link; works signed in or not. */
export const verifyEmailRequestSchema = z.object({ token: passwordResetTokenSchema });
export type VerifyEmailRequest = z.infer<typeof verifyEmailRequestSchema>;

/**
 * PUT /auth/me/weekly-summary: Monday's email on or off, and the language it
 * is written in (the reader's, as they switch it on).
 */
export const weeklySummaryRequestSchema = z.object({
  enabled: z.boolean(),
  language: emailLanguageSchema,
});
export type WeeklySummaryRequest = z.infer<typeof weeklySummaryRequestSchema>;

/** An Expo push token, as the phone app gets it: ExponentPushToken[…]. */
export const pushTokenSchema = z
  .string()
  .trim()
  .max(200)
  .regex(/^Expo(nent)?PushToken\[[^\]\s]{8,}\]$/, 'must be an Expo push token');

/** PUT /auth/me/push-device: this phone gets the account's alerts as push notifications. */
export const pushDeviceRequestSchema = z.object({
  token: pushTokenSchema,
  platform: z.enum(['ios', 'android']),
  /** The language the notifications are written in: the app's, on that phone. */
  language: emailLanguageSchema,
});
export type PushDeviceRequest = z.infer<typeof pushDeviceRequestSchema>;

/** DELETE /auth/me/push-device: this phone stops getting them (switched off, or signing out). */
export const removePushDeviceRequestSchema = z.object({ token: pushTokenSchema });
export type RemovePushDeviceRequest = z.infer<typeof removePushDeviceRequestSchema>;

/** POST /auth/verify-email/resend: a new link to the signed-in account's email. */
export const resendVerificationRequestSchema = z.object({ language: emailLanguageSchema });
export type ResendVerificationRequest = z.infer<typeof resendVerificationRequestSchema>;

/**
 * `error.code` values the auth endpoints add to the standard error envelope.
 * INVALID_ACCESS_TOKEN means "refresh and retry"; INVALID_REFRESH_TOKEN means
 * "sign in again".
 */
export const AUTH_ERROR_CODES = {
  /** Wrong email or password; deliberately does not say which. */
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  INVALID_ACCESS_TOKEN: 'INVALID_ACCESS_TOKEN',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  /** The password given to confirm a sensitive action (deleting the account) is wrong. */
  INVALID_PASSWORD: 'INVALID_PASSWORD',
  /** The shared demo accounts cannot be changed or deleted, so every judge finds them intact. */
  ACCOUNT_PROTECTED: 'ACCOUNT_PROTECTED',
  /** A password reset link that is unknown, already used or expired. */
  RESET_LINK_INVALID: 'RESET_LINK_INVALID',
  /** A "confirm your email" link that is unknown, used, expired or for an old email. */
  VERIFY_LINK_INVALID: 'VERIFY_LINK_INVALID',
  /** The action needs a confirmed email (invitations found by email). */
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
} as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

/** The signed-in user. Never includes the password hash. */
export const authUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  accountType: accountTypeSchema,
  /** Whether the account has confirmed it owns `email` (the link Montra sent). */
  emailVerified: z.boolean().default(true),
  /** Monday's summary email is on (Settings → Notifications). */
  weeklySummary: z.boolean().default(false),
});
export type AuthUser = z.infer<typeof authUserSchema>;

/** GET /auth/me: who is signed in, which businesses they can open, and whether setup is pending. */
export const currentUserResponseSchema = z.object({
  user: authUserSchema,
  memberships: z.array(membershipSummarySchema),
  onboarding: z.object({
    status: onboardingStatusSchema,
    currentStep: onboardingStepSchema,
  }),
});
export type CurrentUserResponse = z.infer<typeof currentUserResponseSchema>;

/**
 * Returned by register, login and refresh. The access token is sent back as
 * `Authorization: Bearer <token>` and kept in memory only. The refresh token
 * never appears in a body: it travels in an httpOnly cookie.
 */
export const authResponseSchema = currentUserResponseSchema.extend({
  accessToken: z.string().min(1),
  accessTokenExpiresAt: z.iso.datetime(),
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

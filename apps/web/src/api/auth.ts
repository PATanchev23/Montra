import {
  API_PREFIX,
  authResponseSchema,
  currentUserResponseSchema,
  type AuthResponse,
  type ChangePasswordRequest,
  type CurrentUserResponse,
  type DeleteAccountRequest,
  type ForgotPasswordRequest,
  type LoginRequest,
  type RegisterRequest,
  type ResendVerificationRequest,
  type ResetPasswordRequest,
  type UpdateProfileRequest,
  type WeeklySummaryRequest,
} from '@montra/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { apiRequest } from './client';
import {
  authorizedRequest,
  endDeletedSession,
  endSessionAfterPasswordReset,
  signIn,
  signOut,
  useSession,
} from './session';

const AUTH = `${API_PREFIX}/auth`;

export const authKeys = { me: ['auth', 'me'] as const };

export function fetchCurrentUser(signal?: AbortSignal): Promise<CurrentUserResponse> {
  return authorizedRequest(`${AUTH}/me`, { schema: currentUserResponseSchema, signal });
}

const currentUserQuery = {
  queryKey: authKeys.me,
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchCurrentUser(signal),
};

/** Who is signed in, which businesses they can open, and their onboarding status. */
export function useCurrentUser() {
  const { status } = useSession();
  return useQuery({ ...currentUserQuery, enabled: status === 'authenticated' });
}

/**
 * Signs in, then loads the profile from /auth/me before resolving, so the
 * form stays busy until the next page has what it needs.
 */
async function signInAndLoad(
  queryClient: QueryClient,
  request: () => Promise<AuthResponse>,
): Promise<CurrentUserResponse> {
  await signIn(request);
  return queryClient.fetchQuery(currentUserQuery);
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginRequest) =>
      signInAndLoad(queryClient, () =>
        apiRequest(`${AUTH}/login`, { method: 'POST', body: input, schema: authResponseSchema }),
      ),
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterRequest) =>
      signInAndLoad(queryClient, () =>
        apiRequest(`${AUTH}/register`, { method: 'POST', body: input, schema: authResponseSchema }),
      ),
  });
}

export function useLogout() {
  return useMutation({ mutationFn: signOut });
}

/**
 * Deletes the signed-in user's account after checking their password, then
 * signs out in every tab. A failure (such as a wrong password) leaves the
 * session as it was.
 */
export function useDeleteAccount() {
  return useMutation({
    mutationFn: async (input: DeleteAccountRequest) => {
      await authorizedRequest(`${AUTH}/me`, { method: 'DELETE', body: input, schema: z.unknown() });
      endDeletedSession();
    },
  });
}

/** Saves the name and email; the profile everywhere updates from the answer. */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileRequest) =>
      authorizedRequest(`${AUTH}/me`, {
        method: 'PATCH',
        body: input,
        schema: currentUserResponseSchema,
      }),
    onSuccess: (me) => queryClient.setQueryData(authKeys.me, me),
  });
}

/** A new password; the server signs out every other device, this one stays. */
export function useChangePassword() {
  return useMutation({
    mutationFn: (input: ChangePasswordRequest) =>
      authorizedRequest(`${AUTH}/password`, { method: 'PUT', body: input, schema: z.unknown() }),
  });
}

/** Asks for a reset link by email. Answers the same whether or not the email has an account. */
export function useForgotPassword() {
  return useMutation({
    mutationFn: (input: ForgotPasswordRequest) =>
      apiRequest(`${AUTH}/forgot-password`, { method: 'POST', body: input, schema: z.unknown() }),
  });
}

/** Sets the password from a reset link, then signs out everywhere: sign-in comes next. */
export function useResetPassword() {
  return useMutation({
    mutationFn: async (input: ResetPasswordRequest) => {
      await apiRequest(`${AUTH}/reset-password`, {
        method: 'POST',
        body: input,
        schema: z.unknown(),
      });
      endSessionAfterPasswordReset();
    },
  });
}

/**
 * Confirms the email from the link Montra sent. Signed in, the profile is read
 * again so the reminder goes away.
 */
export function useVerifyEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      apiRequest(`${AUTH}/verify-email`, { method: 'POST', body: { token }, schema: z.unknown() }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.me }),
  });
}

/** Emails a new confirmation link to the signed-in account. */
export function useResendVerification() {
  return useMutation({
    mutationFn: (input: ResendVerificationRequest) =>
      authorizedRequest(`${AUTH}/verify-email/resend`, {
        method: 'POST',
        body: input,
        schema: z.unknown(),
      }),
  });
}

/** Monday's summary email on or off; the profile updates at once. */
export function useWeeklySummary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: WeeklySummaryRequest) =>
      authorizedRequest(`${AUTH}/me/weekly-summary`, {
        method: 'PUT',
        body: input,
        schema: z.unknown(),
      }),
    onSuccess: (_, { enabled }) =>
      queryClient.setQueryData<CurrentUserResponse>(authKeys.me, (me) =>
        me ? { ...me, user: { ...me.user, weeklySummary: enabled } } : me,
      ),
  });
}

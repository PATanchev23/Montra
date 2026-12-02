import {
  acceptInvitationResponseSchema,
  activityResponseSchema,
  API_PREFIX,
  clientsResponseSchema,
  createInvitationResponseSchema,
  invitationPreviewSchema,
  membersResponseSchema,
  receivedInvitationsResponseSchema,
  type CreateInvitationRequest,
} from '@montra/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { authKeys } from './auth';
import { authorizedRequest } from './session';

/*
 * Who has access to a business, and invitations to join it. Joining or
 * leaving changes the account's businesses, so /auth/me is read again.
 */

export const memberKeys = {
  list: (businessId: string) => ['members', businessId] as const,
  invitation: (token: string) => ['invitation', token] as const,
  received: ['invitations', 'received'] as const,
  clients: ['clients'] as const,
  activity: (businessId: string) => ['activity', businessId] as const,
};

/** Like the alerts: checked again every few minutes, also in a background tab, for desktop notifications. */
const ACTIVITY_REFRESH_MS = 5 * 60_000;

const base = (businessId: string) => `${API_PREFIX}/businesses/${encodeURIComponent(businessId)}`;

/** What the other people in the business did this week, for the notification bell. */
export function useActivity(businessId: string, enabled = true) {
  return useQuery({
    queryKey: memberKeys.activity(businessId),
    queryFn: ({ signal }) =>
      authorizedRequest(`${base(businessId)}/activity`, { schema: activityResponseSchema, signal }),
    enabled,
    refetchInterval: ACTIVITY_REFRESH_MS,
    refetchIntervalInBackground: true,
  });
}

export function useMembers(businessId: string) {
  return useQuery({
    queryKey: memberKeys.list(businessId),
    queryFn: ({ signal }) =>
      authorizedRequest(`${base(businessId)}/members`, { schema: membersResponseSchema, signal }),
  });
}

export function useInvite(businessId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateInvitationRequest) =>
      authorizedRequest(`${base(businessId)}/invitations`, {
        method: 'POST',
        body,
        schema: createInvitationResponseSchema,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: memberKeys.list(businessId) }),
  });
}

export function useRevokeInvitation(businessId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      authorizedRequest(`${base(businessId)}/invitations/${encodeURIComponent(invitationId)}`, {
        method: 'DELETE',
        schema: z.unknown(),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: memberKeys.list(businessId) }),
  });
}

/** Removes someone (the owner), or the reader themselves (leaving). */
export function useRemoveMember(businessId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      authorizedRequest(`${base(businessId)}/members/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        schema: z.unknown(),
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: memberKeys.list(businessId) }),
        queryClient.invalidateQueries({ queryKey: authKeys.me }),
      ]),
  });
}

export function useInvitation(token: string) {
  return useQuery({
    queryKey: memberKeys.invitation(token),
    queryFn: ({ signal }) =>
      authorizedRequest(`${API_PREFIX}/invitations/${encodeURIComponent(token)}`, {
        schema: invitationPreviewSchema,
        signal,
      }),
    retry: false,
  });
}

export function useAcceptInvitation(token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      authorizedRequest(`${API_PREFIX}/invitations/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        schema: acceptInvitationResponseSchema,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.me }),
  });
}

/** Every business the account can open, at a glance (the Clients page). */
export function useClients() {
  return useQuery({
    queryKey: memberKeys.clients,
    queryFn: ({ signal }) =>
      authorizedRequest(`${API_PREFIX}/clients`, { schema: clientsResponseSchema, signal }),
  });
}

/** Invitations waiting for the signed-in account's email. */
export function useReceivedInvitations() {
  return useQuery({
    queryKey: memberKeys.received,
    queryFn: ({ signal }) =>
      authorizedRequest(`${API_PREFIX}/invitations`, {
        schema: receivedInvitationsResponseSchema,
        signal,
      }),
  });
}

/** Accepts one of them from the list, without its link. */
export function useAcceptReceivedInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      authorizedRequest(
        `${API_PREFIX}/invitations/received/${encodeURIComponent(invitationId)}/accept`,
        { method: 'POST', schema: acceptInvitationResponseSchema },
      ),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: memberKeys.received }),
        queryClient.invalidateQueries({ queryKey: memberKeys.clients }),
        queryClient.invalidateQueries({ queryKey: authKeys.me }),
      ]),
  });
}

/** The link to send: this app's address and the token. */
export const invitationLink = (token: string) => `${window.location.origin}/invite/${token}`;

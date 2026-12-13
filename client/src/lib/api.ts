import { detectBasePath, resolveApiUrl } from './routing';
import type {
  AuthResponse,
  BillingCheckoutResponse,
  BillingOverviewResponse,
  BriefPreviewResponse,
  BriefSendResponse,
  CalendarDispatch,
  DeliveryProviderStatus,
  DemoSamplesResponse,
  DispatchLogResponse,
  EventDispatchResponse,
  EventInvitePreview,
  ExtractedEvent,
  FeedBroadcastResponse,
  FeedsHubResponse,
  HouseholdSnapshot,
  HydratedSharedFeed,
  IcsIngestResponse,
  ParentMember,
  PublicFeedJoinResponse,
  PublicFeedResponse,
  ReviewQueueResponse,
  SharedFeedBroadcast,
  SubscriptionInfo,
  TextIngestResponse,
} from '../types';

const SESSION_STORAGE_KEY = 'bb_session_token';

export function getStoredSessionToken(): string | null {
  try {
    return window.localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredSessionToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(SESSION_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {},
  basePath = detectBasePath()
): Promise<T> {
  const token = getStoredSessionToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('X-Session-Token', token);
  }

  const url = resolveApiUrl(endpoint, basePath);
  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      setStoredSessionToken(null);
    }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }

  return data as T;
}

async function apiDownloadText(
  endpoint: string,
  fallbackFileName: string,
  basePath = detectBasePath()
): Promise<{ content: string; fileName: string }> {
  const token = getStoredSessionToken();
  const headers = new Headers();
  if (token) {
    headers.set('X-Session-Token', token);
  }
  const url = resolveApiUrl(endpoint, basePath);
  const res = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data?.error || `Download failed (${res.status})`, res.status);
  }
  const content = await res.text();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const fileName = match ? match[1] : fallbackFileName;

  // Trigger browser file download cleanly
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

  return { content, fileName };
}

export const api = {
  getSession: () =>
    apiFetch<({ authenticated: true } & AuthResponse) | { authenticated: false }>('auth/session'),

  getMe: () => apiFetch<AuthResponse>('auth/me'),

  startDemoSession: async () => {
    const res = await apiFetch<AuthResponse>('auth/demo', { method: 'POST' });
    if (res.token) setStoredSessionToken(res.token);
    return res;
  },

  signup: async (payload: {
    fullName: string;
    householdName?: string;
    email: string;
    password: string;
    phone?: string;
  }) => {
    const res = await apiFetch<AuthResponse>('auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) setStoredSessionToken(res.token);
    return res;
  },

  login: async (payload: { email: string; password: string }) => {
    const res = await apiFetch<AuthResponse>('auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) setStoredSessionToken(res.token);
    return res;
  },

  logout: async () => {
    try {
      await apiFetch<{ ok: boolean }>('auth/logout', { method: 'POST' });
    } finally {
      setStoredSessionToken(null);
    }
  },

  getDashboard: () => apiFetch<HouseholdSnapshot>('household/dashboard'),

  updateHousehold: (payload: {
    name?: string;
    forwardingLocalPart?: string;
    timezone?: string;
    briefTime?: string;
    onboardingStep?: number;
    onboardingCompleted?: boolean;
  }) =>
    apiFetch<HouseholdSnapshot>('household', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  regenerateForwardingAddress: (seed?: string) =>
    apiFetch<HouseholdSnapshot>('household/forwarding-address/regenerate', {
      method: 'POST',
      body: JSON.stringify({ seed }),
    }),

  saveParents: (parents: ParentMember[]) =>
    apiFetch<HouseholdSnapshot>('household/parents', {
      method: 'PUT',
      body: JSON.stringify({ parents }),
    }),

  addKid: (payload: {
    name: string;
    gradeOrAge?: string;
    schoolName?: string;
    colorHex?: string;
  }) =>
    apiFetch<HouseholdSnapshot & { createdKidId: string }>('household/kids', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteKid: (id: string) =>
    apiFetch<HouseholdSnapshot>(`household/kids/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  addActivity: (payload: {
    name: string;
    category: 'school' | 'sports' | 'music' | 'other';
    kidId?: string | null;
    organization?: string;
    feedUrl?: string;
  }) =>
    apiFetch<HouseholdSnapshot & { createdActivityId: string }>('household/activities', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteActivity: (id: string) =>
    apiFetch<HouseholdSnapshot>(`household/activities/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  completeOnboarding: () =>
    apiFetch<HouseholdSnapshot>('household/onboarding/complete', {
      method: 'POST',
    }),

  // Stage 2: Universal Ingestion Pipes
  getIngestSamples: () => apiFetch<DemoSamplesResponse>('ingest/samples'),

  ingestEmail: (payload: {
    subject?: string;
    sender?: string;
    sourceLabel?: string;
    rawText?: string;
    fileName?: string;
    fileContentBase64?: string;
    pipeType?: 'email' | 'pdf';
    kidId?: string | null;
    activityId?: string | null;
  }) =>
    apiFetch<TextIngestResponse>('ingest/email', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  ingestIcs: (payload: {
    feedUrl?: string;
    rawIcs?: string;
    sourceLabel?: string;
    activityId?: string | null;
    kidId?: string | null;
    simulateRainout?: boolean;
  }) =>
    apiFetch<IcsIngestResponse>('ingest/ics', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  ingestFlyer: (payload: {
    sourceLabel?: string;
    sender?: string;
    captureType?: 'flyer' | 'chat_screenshot';
    rawText?: string;
    imageName?: string;
    imageDataUrl?: string;
    kidId?: string | null;
    activityId?: string | null;
  }) =>
    apiFetch<TextIngestResponse>('ingest/flyer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Stage 2: 1-Tap Low-Confidence Review Queue
  getReviewQueue: () => apiFetch<ReviewQueueResponse>('review'),

  updateReviewEvent: (
    eventId: string,
    payload: {
      title?: string;
      startAt?: string;
      endAt?: string | null;
      allDay?: boolean;
      location?: string;
      actionRequired?: string;
      description?: string;
      kidId?: string | null;
      activityId?: string | null;
      eventType?: 'event' | 'action_item' | 'change_alert';
      icsMethod?: 'REQUEST' | 'CANCEL';
    }
  ) =>
    apiFetch<{ event: ExtractedEvent; snapshot: HouseholdSnapshot }>(
      `review/${encodeURIComponent(eventId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  approveReviewEvent: (
    eventId: string,
    payload?: {
      title?: string;
      startAt?: string;
      endAt?: string | null;
      allDay?: boolean;
      location?: string;
      actionRequired?: string;
      description?: string;
      kidId?: string | null;
      activityId?: string | null;
      eventType?: 'event' | 'action_item' | 'change_alert';
      icsMethod?: 'REQUEST' | 'CANCEL';
    }
  ) =>
    apiFetch<{ event: ExtractedEvent; snapshot: HouseholdSnapshot }>(
      `review/${encodeURIComponent(eventId)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      }
    ),

  dismissReviewEvent: (eventId: string) =>
    apiFetch<{ event: ExtractedEvent; snapshot: HouseholdSnapshot }>(
      `review/${encodeURIComponent(eventId)}/dismiss`,
      {
        method: 'POST',
      }
    ),

  restoreReviewEvent: (eventId: string) =>
    apiFetch<{ event: ExtractedEvent; snapshot: HouseholdSnapshot }>(
      `review/${encodeURIComponent(eventId)}/restore`,
      {
        method: 'POST',
      }
    ),

  // Stage 3: RFC 5545 Invites, Parent Dispatch Log & 7:00 AM Action Brief
  getEventInvitePreview: (eventId: string) =>
    apiFetch<EventInvitePreview>(`events/${encodeURIComponent(eventId)}/invite`),

  downloadEventIcs: (eventId: string, fallbackName = 'backpackbrief-invite.ics') =>
    apiDownloadText(`events/${encodeURIComponent(eventId)}/invite.ics`, fallbackName),

  updateEventAndDispatch: (
    eventId: string,
    payload: {
      title?: string;
      startAt?: string;
      endAt?: string | null;
      allDay?: boolean;
      location?: string;
      actionRequired?: string;
      description?: string;
      reason?: string;
      dispatchUpdate?: boolean;
    }
  ) =>
    apiFetch<EventDispatchResponse>(`events/${encodeURIComponent(eventId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  dispatchEventInvite: (
    eventId: string,
    payload?: {
      method?: 'REQUEST' | 'CANCEL';
      bumpSequence?: boolean;
      reason?: string;
      parentIds?: string[];
    }
  ) =>
    apiFetch<EventDispatchResponse>(`events/${encodeURIComponent(eventId)}/dispatch`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  cancelEventInvite: (eventId: string, reason?: string) =>
    apiFetch<EventDispatchResponse>(`events/${encodeURIComponent(eventId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  reinstateEventInvite: (eventId: string, reason?: string) =>
    apiFetch<EventDispatchResponse>(`events/${encodeURIComponent(eventId)}/reinstate`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getDispatches: (filters?: {
    channel?: string;
    method?: string;
    parentId?: string;
    limit?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.channel && filters.channel !== 'all') params.set('channel', filters.channel);
    if (filters?.method && filters.method !== 'all') params.set('method', filters.method);
    if (filters?.parentId && filters.parentId !== 'all') params.set('parentId', filters.parentId);
    if (filters?.limit) params.set('limit', String(filters.limit));
    const qs = params.toString();
    return apiFetch<DispatchLogResponse>(`dispatches${qs ? `?${qs}` : ''}`);
  },

  downloadDispatchIcs: (dispatchId: string, fallbackName = 'backpackbrief-dispatch.ics') =>
    apiDownloadText(`dispatches/${encodeURIComponent(dispatchId)}/invite.ics`, fallbackName),

  batchDispatchWeek: (includeAlreadyDispatched = false) =>
    apiFetch<{
      eventsDispatched: number;
      dispatchesCreated: number;
      dispatches: CalendarDispatch[];
      providerStatus: DeliveryProviderStatus;
      snapshot: HouseholdSnapshot;
    }>('dispatches/batch-week', {
      method: 'POST',
      body: JSON.stringify({ includeAlreadyDispatched }),
    }),

  getBriefPreview: (params?: {
    date?: string;
    kidId?: string;
    includePending?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.date) qs.set('date', params.date);
    if (params?.kidId && params.kidId !== 'all') qs.set('kidId', params.kidId);
    if (params?.includePending === false) qs.set('includePending', 'false');
    const query = qs.toString();
    return apiFetch<BriefPreviewResponse>(`brief/preview${query ? `?${query}` : ''}`);
  },

  sendActionBrief: (payload: {
    date?: string;
    kidId?: string;
    includePending?: boolean;
    channel?: 'both' | 'sms' | 'email';
  }) =>
    apiFetch<BriefSendResponse>('brief/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Stage 4: Shared Classroom & Team Feeds + Public /join/:slug
  getPublicFeed: (slug: string) =>
    apiFetch<PublicFeedResponse>(`feeds/public/${encodeURIComponent(slug)}`),

  joinPublicFeed: (
    slug: string,
    payload: {
      parentName: string;
      parentEmail: string;
      parentPhone?: string;
      kidName?: string;
      coParentName?: string;
      coParentEmail?: string;
    }
  ) =>
    apiFetch<PublicFeedJoinResponse>(`feeds/public/${encodeURIComponent(slug)}/join`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  downloadPublicFeedEventIcs: (slug: string, eventId: string, fallbackName = 'feed-event.ics') =>
    apiDownloadText(
      `feeds/public/${encodeURIComponent(slug)}/events/${encodeURIComponent(eventId)}/invite.ics`,
      fallbackName
    ),

  downloadPublicFeedCalendarIcs: (slug: string, fallbackName = 'shared-feed.ics') =>
    apiDownloadText(`feeds/public/${encodeURIComponent(slug)}/calendar.ics`, fallbackName),

  getFeedsHub: () => apiFetch<FeedsHubResponse>('feeds'),

  createSharedFeed: (payload: {
    name: string;
    slug?: string;
    category: 'school' | 'sports' | 'music' | 'other';
    organization?: string;
    organizerName?: string;
    autoDispatchThreshold?: number;
  }) =>
    apiFetch<{ feed: HydratedSharedFeed; snapshot: HouseholdSnapshot }>('feeds', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSharedFeed: (
    feedId: string,
    payload: {
      name?: string;
      category?: 'school' | 'sports' | 'music' | 'other';
      organization?: string;
      organizerName?: string;
      autoDispatchThreshold?: number;
    }
  ) =>
    apiFetch<{ feed: HydratedSharedFeed; snapshot: HouseholdSnapshot }>(
      `feeds/${encodeURIComponent(feedId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  deleteSharedFeed: (feedId: string) =>
    apiFetch<{ deleted: boolean; snapshot: HouseholdSnapshot }>(
      `feeds/${encodeURIComponent(feedId)}`,
      {
        method: 'DELETE',
      }
    ),

  removeFeedSubscriber: (feedId: string, subId: string) =>
    apiFetch<{ feed: HydratedSharedFeed; snapshot: HouseholdSnapshot }>(
      `feeds/${encodeURIComponent(feedId)}/subscribers/${encodeURIComponent(subId)}`,
      {
        method: 'DELETE',
      }
    ),

  broadcastToSharedFeed: (
    feedId: string,
    payload: { rawText: string; sourceLabel?: string }
  ) =>
    apiFetch<FeedBroadcastResponse>(`feeds/${encodeURIComponent(feedId)}/broadcast`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  approveAndBroadcastFeedEvent: (
    feedId: string,
    eventId: string,
    payload?: { method?: 'REQUEST' | 'CANCEL'; bumpSequence?: boolean; reason?: string }
  ) =>
    apiFetch<{
      feed: HydratedSharedFeed;
      broadcast: SharedFeedBroadcast;
      recipientCount: number;
      snapshot: HouseholdSnapshot;
    }>(`feeds/${encodeURIComponent(feedId)}/events/${encodeURIComponent(eventId)}/broadcast`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  downloadFeedBroadcastIcs: (
    feedId: string,
    broadcastId: string,
    fallbackName = 'feed-broadcast.ics'
  ) =>
    apiDownloadText(
      `feeds/${encodeURIComponent(feedId)}/broadcasts/${encodeURIComponent(broadcastId)}/invite.ics`,
      fallbackName
    ),

  // Stage 4: Household Pricing, Stripe Checkout & Billing Sandbox
  getBillingOverview: () => apiFetch<BillingOverviewResponse>('billing'),

  startBillingCheckout: (payload: {
    planTier: 'monthly' | 'annual';
    returnUrl?: string;
    forceSandbox?: boolean;
  }) =>
    apiFetch<BillingCheckoutResponse>('billing/checkout', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  switchBillingPlan: (planTier: 'monthly' | 'annual') =>
    apiFetch<{
      subscription: SubscriptionInfo;
      overview: BillingOverviewResponse;
      snapshot: HouseholdSnapshot;
    }>('billing/switch-plan', {
      method: 'POST',
      body: JSON.stringify({ planTier }),
    }),

  cancelBillingSubscription: (reason?: string) =>
    apiFetch<{
      subscription: SubscriptionInfo;
      overview: BillingOverviewResponse;
      snapshot: HouseholdSnapshot;
    }>('billing/cancel', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  reactivateBillingSubscription: (planTier: 'monthly' | 'annual' = 'annual') =>
    apiFetch<{
      subscription: SubscriptionInfo;
      overview: BillingOverviewResponse;
      snapshot: HouseholdSnapshot;
    }>('billing/reactivate', {
      method: 'POST',
      body: JSON.stringify({ planTier }),
    }),

  resetBillingTrial: () =>
    apiFetch<{
      subscription: SubscriptionInfo;
      overview: BillingOverviewResponse;
      snapshot: HouseholdSnapshot;
    }>('billing/reset-trial', {
      method: 'POST',
    }),

  openBillingPortal: (returnUrl?: string) =>
    apiFetch<{ mode: 'sandbox' | 'stripe'; portalUrl: string | null; message?: string }>(
      'billing/portal',
      {
        method: 'POST',
        body: JSON.stringify({ returnUrl }),
      }
    ),
};

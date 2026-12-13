import { detectBasePath, resolveApiUrl } from './routing';
import type {
  AuthResponse,
  DemoSamplesResponse,
  ExtractedEvent,
  HouseholdSnapshot,
  IcsIngestResponse,
  ParentMember,
  ReviewQueueResponse,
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
};

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

export interface Household {
  id: string;
  name: string;
  forwardingLocalPart: string;
  forwardingEmail: string;
  timezone: string;
  briefTime: string;
  onboardingCompleted: boolean;
  onboardingStep: number;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ParentMember {
  id?: string;
  slot: 1 | 2;
  name: string;
  email: string;
  phone: string;
  receiveInvites: boolean;
  receiveBriefSms: boolean;
  receiveBriefEmail: boolean;
}

export interface Kid {
  id: string;
  name: string;
  gradeOrAge: string;
  schoolName: string;
  colorHex: string;
}

export interface Activity {
  id: string;
  kidId: string | null;
  name: string;
  category: 'school' | 'sports' | 'music' | 'other';
  organization: string;
  feedUrl: string;
  feedLastSyncedAt: string | null;
}

export interface ExtractedEvent {
  id: string;
  ingestionItemId?: string | null;
  kidId: string | null;
  kidName: string;
  kidColor: string;
  activityId: string | null;
  activityName: string;
  activityCategory: string;
  sourcePipeType?: 'email' | 'pdf' | 'ics_feed' | 'flyer' | null;
  sourceLabel?: string;
  sourceSender?: string;
  sourceRawContent?: string;
  icsUid: string;
  icsSequence: number;
  icsMethod: 'REQUEST' | 'CANCEL';
  title: string;
  eventType: 'event' | 'action_item' | 'change_alert';
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  location: string;
  actionRequired: string;
  description: string;
  sourceQuote: string;
  confidence: number;
  reviewStatus: 'confirmed' | 'pending_review' | 'dismissed';
  diffSummary: string;
  updatedAt?: string;
}

export interface IngestionHistoryItem {
  id: string;
  pipeType: 'email' | 'pdf' | 'ics_feed' | 'flyer';
  sourceLabel: string;
  sender: string;
  subject: string;
  fileName: string;
  parseStatus: string;
  parserMode: 'deterministic' | 'llm';
  createdAt: string;
  totalEvents: number;
  confirmedEvents: number;
  pendingEvents: number;
}

export interface EmailDemoSample {
  id: string;
  label: string;
  pipeType: 'email' | 'pdf';
  sender: string;
  subject: string;
  sourceLabel: string;
  rawText: string;
  fileName: string;
  fileContentBase64?: string;
}

export interface IcsDemoSample {
  id: string;
  label: string;
  feedUrl: string;
  sourceLabel: string;
  rawIcs: string;
  simulateRainout: boolean;
}

export interface FlyerDemoSample {
  id: string;
  label: string;
  captureType: 'flyer' | 'chat_screenshot';
  sender: string;
  sourceLabel: string;
  rawText: string;
  imageName: string;
  imageDataUrl: string;
}

export interface DemoSamplesResponse {
  parserMode: 'deterministic' | 'llm';
  samples: {
    email: EmailDemoSample[];
    ics: IcsDemoSample[];
    flyer: FlyerDemoSample[];
  };
}

export interface IcsDiffReport {
  totalParsed: number;
  added: number;
  updated: number;
  cancelled: number;
  unchanged: number;
  heldForReview: number;
}

export interface IcsDiffChangeItem {
  id: string;
  changeType: 'added' | 'updated' | 'cancelled' | 'unchanged';
  title: string;
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  location: string;
  icsMethod: 'REQUEST' | 'CANCEL';
  icsSequence: number;
  confidence: number;
  reviewStatus: 'confirmed' | 'pending_review' | 'dismissed';
  diffSummary: string;
  sourceQuote: string;
}

export interface TextIngestResponse {
  ingestionItem: {
    id: string;
    pipeType: 'email' | 'pdf' | 'flyer';
    sourceLabel: string;
    sender: string;
    subject?: string;
    fileName: string;
    parserMode: 'deterministic' | 'llm';
    createdAt: string;
  };
  extractedEvents: Array<{
    id: string;
    title: string;
    eventType: 'event' | 'action_item' | 'change_alert';
    startAt: string;
    endAt: string | null;
    allDay: boolean;
    location: string;
    actionRequired: string;
    sourceQuote: string;
    confidence: number;
    reviewStatus: 'confirmed' | 'pending_review' | 'dismissed';
    diffSummary: string;
    icsMethod: 'REQUEST' | 'CANCEL';
  }>;
  summary: {
    total: number;
    confirmed: number;
    pendingReview: number;
  };
  snapshot: HouseholdSnapshot;
}

export interface IcsIngestResponse {
  ingestionItem: {
    id: string;
    pipeType: 'ics_feed';
    sourceLabel: string;
    feedUrl: string;
    calendarName: string;
    parserMode: 'deterministic' | 'llm';
    createdAt: string;
  };
  diffReport: IcsDiffReport;
  changes: IcsDiffChangeItem[];
  snapshot: HouseholdSnapshot;
}

export interface ReviewQueueResponse {
  pendingEvents: ExtractedEvent[];
  dismissedEvents: ExtractedEvent[];
  counts: {
    pending: number;
    dismissed: number;
  };
}

export interface CalendarDispatch {
  id: string;
  eventId: string | null;
  recipientEmail: string;
  recipientPhone: string;
  channel: 'ics_email' | 'brief_email' | 'brief_sms';
  icsMethod: 'REQUEST' | 'CANCEL' | null;
  icsSequence: number;
  deliveryMode: string;
  status: string;
  subject: string;
  payloadPreview: string;
  createdAt: string;
}

export interface SharedFeedSummary {
  id: string;
  slug: string;
  name: string;
  category: string;
  organization: string;
  forwardingEmail: string;
  organizerName: string;
  autoDispatchThreshold: number;
  memberCount: number;
}

export interface SubscriptionInfo {
  id: string;
  planTier: 'trial' | 'monthly' | 'annual' | 'canceled';
  status: 'trialing' | 'active' | 'canceled';
  priceCents: number;
  billingInterval: 'month' | 'year' | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  providerMode: 'sandbox' | 'stripe';
}

export interface HouseholdStats {
  confirmedCount: number;
  actionItemsCount: number;
  pendingReviewCount: number;
  ingestionCount?: number;
  dispatchCount: number;
  sharedFeedCount: number;
  parentCount: number;
  kidCount: number;
}

export interface HouseholdSnapshot {
  household: Household;
  parents: ParentMember[];
  kids: Kid[];
  activities: Activity[];
  subscription: SubscriptionInfo | null;
  confirmedEvents: ExtractedEvent[];
  pendingReviewEvents: ExtractedEvent[];
  recentIngestions?: IngestionHistoryItem[];
  dispatches: CalendarDispatch[];
  sharedFeeds: SharedFeedSummary[];
  stats: HouseholdStats;
}

export interface AuthResponse extends HouseholdSnapshot {
  token?: string;
  user: User;
}

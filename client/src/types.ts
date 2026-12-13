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
  parentId?: string | null;
  parentName?: string;
  eventTitle?: string;
  eventUid?: string;
  recipientEmail: string;
  recipientPhone: string;
  channel: 'ics_email' | 'brief_email' | 'brief_sms';
  icsMethod: 'REQUEST' | 'CANCEL' | null;
  icsSequence: number;
  deliveryMode: string;
  status: string;
  subject: string;
  payloadPreview: string;
  hasIcs?: boolean;
  icsContent?: string;
  createdAt: string;
}

export interface DeliveryProviderStatus {
  emailMode: 'sandbox' | 'smtp' | 'resend';
  smsMode: 'sandbox' | 'twilio';
  isSandboxDefault: boolean;
  emailFrom: string;
  providers: {
    resend: { configured: boolean; envVars: string[] };
    smtp: { configured: boolean; envVars: string[] };
    twilio: { configured: boolean; envVars: string[] };
  };
}

export interface DispatchLogResponse {
  dispatches: CalendarDispatch[];
  summary: {
    total: number;
    icsRequests: number;
    icsCancels: number;
    briefSms: number;
    briefEmail: number;
  };
  providerStatus: DeliveryProviderStatus;
}

export interface EventInvitePreview {
  event: ExtractedEvent;
  icsContent: string;
  fileName: string;
  method: 'REQUEST' | 'CANCEL';
  sequence: number;
  uid: string;
  organizerEmail: string;
  attendees: Array<{ id: string | null; name: string; email: string }>;
}

export interface EventDispatchResponse {
  event: ExtractedEvent;
  icsContent: string;
  fileName: string;
  method?: 'REQUEST' | 'CANCEL';
  sequence?: number;
  dispatches: CalendarDispatch[];
  providerStatus?: DeliveryProviderStatus;
  snapshot: HouseholdSnapshot;
}

export interface BriefAvailableDate {
  dateKey: string;
  label: string;
  shortLabel: string;
  fullLabel: string;
  eventCount: number;
  actionCount: number;
  changeCount: number;
}

export interface ActionBriefDigest {
  dateKey: string;
  dateLabel: string;
  longDateLabel: string;
  shortDateLabel: string;
  briefTime: string;
  briefTimeLabel: string;
  timezone: string;
  householdName: string;
  selectedKidId: string;
  includePending: boolean;
  isQuietDay: boolean;
  scheduleItems: Array<{
    id: string;
    title: string;
    kidId: string | null;
    kidName: string;
    kidColor: string;
    activityName: string;
    startAt: string;
    endAt: string | null;
    allDay: boolean;
    timeLabel: string;
    shortTime: string;
    location: string;
    actionRequired: string;
    icsMethod: 'REQUEST' | 'CANCEL';
    icsSequence: number;
    isCancelled: boolean;
    diffSummary: string;
    sourceQuote: string;
  }>;
  packItems: Array<{
    eventId: string;
    kidName: string;
    kidColor: string;
    title: string;
    timeLabel: string;
    actionRequired: string;
  }>;
  changeAlerts: Array<{
    eventId: string;
    title: string;
    kidName: string;
    dayTag: string;
    timeLabel: string;
    location: string;
    icsMethod: 'REQUEST' | 'CANCEL';
    icsSequence: number;
    summary: string;
  }>;
  pendingItems: Array<{
    eventId: string;
    title: string;
    confidence: number;
    diffSummary: string;
  }>;
  tomorrowPreview: Array<{
    eventId: string;
    title: string;
    kidName: string;
    timeLabel: string;
    actionRequired: string;
  }>;
  availableDates: BriefAvailableDate[];
  smsText: string;
  smsCharCount: number;
  smsSegmentCount: number;
  emailSubject: string;
  emailText: string;
  emailHtml: string;
  recipients: {
    smsParents: Array<{ id?: string; name: string; phone: string; email: string }>;
    emailParents: Array<{ id?: string; name: string; email: string; phone: string }>;
  };
  kids: Array<{ id: string; name: string; colorHex: string }>;
}

export interface BriefPreviewResponse {
  brief: ActionBriefDigest;
  providerStatus: DeliveryProviderStatus;
}

export interface BriefSendResponse {
  brief: ActionBriefDigest;
  dispatches: CalendarDispatch[];
  providerStatus: DeliveryProviderStatus;
  snapshot: HouseholdSnapshot;
}

export interface SharedFeedSummary {
  id: string;
  slug: string;
  name: string;
  category: 'school' | 'sports' | 'music' | 'other' | string;
  organization: string;
  forwardingEmail: string;
  organizerName: string;
  autoDispatchThreshold: number;
  memberCount: number;
}

export interface SharedFeedSubscriber {
  id: string;
  sharedFeedId: string;
  householdId: string | null;
  parentName: string;
  parentEmail: string;
  parentPhone: string;
  kidName: string;
  createdAt: string;
}

export interface SharedFeedBroadcast {
  id: string;
  sharedFeedId: string;
  eventId: string | null;
  eventTitle: string;
  icsMethod: 'REQUEST' | 'CANCEL';
  icsSequence: number;
  recipientCount: number;
  recipientSample: string[];
  deliveryMode: string;
  status: string;
  subject: string;
  hasIcs: boolean;
  createdAt: string;
}

export interface SharedFeedEvent {
  id: string;
  sharedFeedId: string;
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

export interface HydratedSharedFeed extends SharedFeedSummary {
  ownerHouseholdId?: string;
  createdAt?: string;
  updatedAt?: string;
  subscribers: SharedFeedSubscriber[];
  confirmedEvents: SharedFeedEvent[];
  pendingEvents: SharedFeedEvent[];
  broadcasts: SharedFeedBroadcast[];
}

export interface SharedFeedDemoBroadcast {
  id: string;
  label: string;
  category: string;
  sourceLabel: string;
  rawText: string;
}

export interface FeedsHubResponse {
  ownedFeeds: HydratedSharedFeed[];
  joinedFeeds: SharedFeedSummary[];
  demoBroadcasts: SharedFeedDemoBroadcast[];
}

export interface PublicFeedResponse {
  feed: SharedFeedSummary & { broadcastCount: number };
  upcomingEvents: SharedFeedEvent[];
}

export interface PublicFeedJoinResponse {
  subscribed: boolean;
  alreadySubscribed: boolean;
  subscriber: SharedFeedSubscriber;
  coParentSubscriber: SharedFeedSubscriber | null;
  welcomeIcsCount: number;
  feed: SharedFeedSummary & { broadcastCount: number };
  upcomingEvents: SharedFeedEvent[];
}

export interface FeedBroadcastResponse {
  feed: HydratedSharedFeed;
  autoDispatched: Array<{ event: SharedFeedEvent; broadcast: SharedFeedBroadcast }>;
  heldForReview: SharedFeedEvent[];
  summary: {
    totalParsed: number;
    autoBroadcastCount: number;
    heldCount: number;
    recipientCount: number;
  };
  snapshot: HouseholdSnapshot;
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
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  updatedAt?: string | null;
}

export interface BillingPlan {
  id: 'trial' | 'monthly' | 'annual';
  name: string;
  priceCents: number;
  priceDisplay: string;
  intervalLabel: string;
  billingInterval: 'month' | 'year' | null;
  badge: string;
  recommended?: boolean;
  savingsCents?: number;
  monthlyEquivalent?: string;
  description: string;
  features: string[];
}

export interface BillingEventItem {
  id: string;
  eventType: string;
  planTier: string;
  amountCents: number;
  providerMode: string;
  externalRef: string;
  summary: string;
  createdAt: string;
}

export interface BillingProviderStatus {
  mode: 'sandbox' | 'stripe';
  isSandbox: boolean;
  stripeConfigured: boolean;
  hasMonthlyPrice: boolean;
  hasAnnualPrice: boolean;
  hasWebhookSecret: boolean;
  envVars: string[];
}

export interface BillingOverviewResponse {
  subscription: SubscriptionInfo;
  plans: BillingPlan[];
  trialPlan: BillingPlan;
  providerStatus: BillingProviderStatus;
  billingHistory: BillingEventItem[];
  entitlements: {
    active: boolean;
    maxParents: number;
    unlimitedKids: boolean;
    unlimitedSharedFeeds: boolean;
    dailyActionBrief: boolean;
    icsAutoDispatch: boolean;
  };
}

export interface BillingCheckoutResponse {
  mode: 'sandbox' | 'stripe';
  checkoutCompleted: boolean;
  checkoutUrl?: string;
  sessionId?: string;
  subscription?: SubscriptionInfo;
  overview: BillingOverviewResponse;
  snapshot?: HouseholdSnapshot;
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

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
  kidId: string | null;
  kidName: string;
  kidColor: string;
  activityId: string | null;
  activityName: string;
  activityCategory: string;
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
  dispatches: CalendarDispatch[];
  sharedFeeds: SharedFeedSummary[];
  stats: HouseholdStats;
}

export interface AuthResponse extends HouseholdSnapshot {
  token?: string;
  user: User;
}

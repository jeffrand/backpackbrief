export function formatHousehold(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    forwardingLocalPart: row.forwarding_local_part,
    forwardingEmail: row.forwarding_email,
    timezone: row.timezone,
    briefTime: row.brief_time,
    onboardingCompleted: Boolean(row.onboarding_completed),
    onboardingStep: row.onboarding_step,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function formatParent(row) {
  return {
    id: row.id,
    slot: row.slot,
    name: row.name,
    email: row.email,
    phone: row.phone,
    receiveInvites: Boolean(row.receive_invites),
    receiveBriefSms: Boolean(row.receive_brief_sms),
    receiveBriefEmail: Boolean(row.receive_brief_email),
  };
}

export function formatKid(row) {
  return {
    id: row.id,
    name: row.name,
    gradeOrAge: row.grade_or_age,
    schoolName: row.school_name,
    colorHex: row.color_hex,
  };
}

export function formatActivity(row) {
  return {
    id: row.id,
    kidId: row.kid_id,
    name: row.name,
    category: row.category,
    organization: row.organization,
    feedUrl: row.feed_url,
    feedLastSyncedAt: row.feed_last_synced_at,
  };
}

export function getHouseholdSnapshot(db, householdId) {
  const hhRow = db.prepare('SELECT * FROM households WHERE id = ?').get(householdId);
  if (!hhRow) return null;

  const parents = db
    .prepare('SELECT * FROM parents WHERE household_id = ? ORDER BY slot ASC')
    .all(householdId)
    .map(formatParent);

  const kids = db
    .prepare('SELECT * FROM kids WHERE household_id = ? ORDER BY created_at ASC')
    .all(householdId)
    .map(formatKid);

  const activities = db
    .prepare('SELECT * FROM activities WHERE household_id = ? ORDER BY created_at ASC')
    .all(householdId)
    .map(formatActivity);

  const subRow = db
    .prepare('SELECT * FROM subscriptions WHERE household_id = ?')
    .get(householdId);

  const subscription = subRow
    ? {
        id: subRow.id,
        planTier: subRow.plan_tier,
        status: subRow.status,
        priceCents: subRow.price_cents,
        billingInterval: subRow.billing_interval,
        trialEndsAt: subRow.trial_ends_at,
        currentPeriodEnd: subRow.current_period_end,
        providerMode: subRow.provider_mode,
      }
    : null;

  const events = db
    .prepare(`
      SELECT e.*, k.name AS kid_name, k.color_hex AS kid_color, a.name AS activity_name, a.category AS activity_category
      FROM extracted_events e
      LEFT JOIN kids k ON k.id = e.kid_id
      LEFT JOIN activities a ON a.id = e.activity_id
      WHERE e.household_id = ? AND e.review_status != 'dismissed'
      ORDER BY e.start_at ASC
    `)
    .all(householdId)
    .map((row) => ({
      id: row.id,
      kidId: row.kid_id,
      kidName: row.kid_name || 'All Family',
      kidColor: row.kid_color || '#475569',
      activityId: row.activity_id,
      activityName: row.activity_name || '',
      activityCategory: row.activity_category || 'school',
      icsUid: row.ics_uid,
      icsSequence: row.ics_sequence,
      icsMethod: row.ics_method,
      title: row.title,
      eventType: row.event_type,
      startAt: row.start_at,
      endAt: row.end_at,
      allDay: Boolean(row.all_day),
      location: row.location,
      actionRequired: row.action_required,
      description: row.description,
      sourceQuote: row.source_quote,
      confidence: row.confidence,
      reviewStatus: row.review_status,
      diffSummary: row.diff_summary,
    }));

  const confirmedEvents = events.filter((e) => e.reviewStatus === 'confirmed');
  const pendingReviewEvents = events.filter((e) => e.reviewStatus === 'pending_review');

  const dispatches = db
    .prepare(`
      SELECT id, event_id, recipient_email, recipient_phone, channel, ics_method,
             ics_sequence, delivery_mode, status, subject, payload_preview, created_at
      FROM calendar_dispatches
      WHERE household_id = ?
      ORDER BY created_at DESC
      LIMIT 10
    `)
    .all(householdId)
    .map((row) => ({
      id: row.id,
      eventId: row.event_id,
      recipientEmail: row.recipient_email,
      recipientPhone: row.recipient_phone,
      channel: row.channel,
      icsMethod: row.ics_method,
      icsSequence: row.ics_sequence,
      deliveryMode: row.delivery_mode,
      status: row.status,
      subject: row.subject,
      payloadPreview: row.payload_preview,
      createdAt: row.created_at,
    }));

  const sharedFeeds = db
    .prepare(`
      SELECT id, slug, name, category, organization, forwarding_email,
             organizer_name, auto_dispatch_threshold, member_count
      FROM shared_feeds
      WHERE owner_household_id = ?
      ORDER BY created_at ASC
    `)
    .all(householdId)
    .map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: row.category,
      organization: row.organization,
      forwardingEmail: row.forwarding_email,
      organizerName: row.organizer_name,
      autoDispatchThreshold: row.auto_dispatch_threshold,
      memberCount: row.member_count,
    }));

  return {
    household: formatHousehold(hhRow),
    parents,
    kids,
    activities,
    subscription,
    confirmedEvents,
    pendingReviewEvents,
    dispatches,
    sharedFeeds,
    stats: {
      confirmedCount: confirmedEvents.length,
      actionItemsCount: confirmedEvents.filter((e) => Boolean(e.actionRequired)).length,
      pendingReviewCount: pendingReviewEvents.length,
      dispatchCount: dispatches.length,
      sharedFeedCount: sharedFeeds.length,
      parentCount: parents.filter((p) => p.email || p.phone).length,
      kidCount: kids.length,
    },
  };
}

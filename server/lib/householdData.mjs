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
      SELECT e.*, k.name AS kid_name, k.color_hex AS kid_color,
             a.name AS activity_name, a.category AS activity_category,
             i.pipe_type AS source_pipe_type, i.source_label AS source_label,
             i.sender AS source_sender, i.raw_content AS source_raw_content
      FROM extracted_events e
      LEFT JOIN kids k ON k.id = e.kid_id
      LEFT JOIN activities a ON a.id = e.activity_id
      LEFT JOIN ingestion_items i ON i.id = e.ingestion_item_id
      WHERE e.household_id = ? AND e.review_status != 'dismissed'
      ORDER BY e.start_at ASC
    `)
    .all(householdId)
    .map((row) => ({
      id: row.id,
      ingestionItemId: row.ingestion_item_id,
      kidId: row.kid_id,
      kidName: row.kid_name || 'All Family',
      kidColor: row.kid_color || '#475569',
      activityId: row.activity_id,
      activityName: row.activity_name || '',
      activityCategory: row.activity_category || 'school',
      sourcePipeType: row.source_pipe_type || null,
      sourceLabel: row.source_label || '',
      sourceSender: row.source_sender || '',
      sourceRawContent: row.source_raw_content || '',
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

  const recentIngestions = db
    .prepare(`
      SELECT i.id, i.pipe_type, i.source_label, i.sender, i.subject, i.file_name,
             i.parse_status, i.parser_mode, i.created_at,
             COUNT(e.id) AS total_events,
             SUM(CASE WHEN e.review_status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_events,
             SUM(CASE WHEN e.review_status = 'pending_review' THEN 1 ELSE 0 END) AS pending_events
      FROM ingestion_items i
      LEFT JOIN extracted_events e ON e.ingestion_item_id = i.id
      WHERE i.household_id = ?
      GROUP BY i.id
      ORDER BY i.created_at DESC
      LIMIT 12
    `)
    .all(householdId)
    .map((row) => ({
      id: row.id,
      pipeType: row.pipe_type,
      sourceLabel: row.source_label,
      sender: row.sender,
      subject: row.subject,
      fileName: row.file_name,
      parseStatus: row.parse_status,
      parserMode: row.parser_mode,
      createdAt: row.created_at,
      totalEvents: Number(row.total_events || 0),
      confirmedEvents: Number(row.confirmed_events || 0),
      pendingEvents: Number(row.pending_events || 0),
    }));

  const dispatches = db
    .prepare(`
      SELECT d.id, d.event_id, d.parent_id, p.name AS parent_name,
             e.title AS event_title, e.ics_uid AS event_uid,
             d.recipient_email, d.recipient_phone, d.channel, d.ics_method,
             d.ics_sequence, d.delivery_mode, d.status, d.subject, d.payload_preview,
             CASE WHEN LENGTH(d.ics_content) > 0 THEN 1 ELSE 0 END AS has_ics,
             d.created_at
      FROM calendar_dispatches d
      LEFT JOIN parents p ON p.id = d.parent_id
      LEFT JOIN extracted_events e ON e.id = d.event_id
      WHERE d.household_id = ?
      ORDER BY d.created_at DESC, d.rowid DESC
      LIMIT 12
    `)
    .all(householdId)
    .map((row) => ({
      id: row.id,
      eventId: row.event_id,
      parentId: row.parent_id || null,
      parentName: row.parent_name || '',
      eventTitle: row.event_title || '',
      eventUid: row.event_uid || '',
      recipientEmail: row.recipient_email,
      recipientPhone: row.recipient_phone,
      channel: row.channel,
      icsMethod: row.ics_method,
      icsSequence: row.ics_sequence,
      deliveryMode: row.delivery_mode,
      status: row.status,
      subject: row.subject,
      payloadPreview: row.payload_preview,
      hasIcs: Boolean(row.has_ics),
      createdAt: row.created_at,
    }));

  const dispatchTotalRow = db
    .prepare('SELECT COUNT(*) AS total FROM calendar_dispatches WHERE household_id = ?')
    .get(householdId);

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
    recentIngestions,
    dispatches,
    sharedFeeds,
    stats: {
      confirmedCount: confirmedEvents.length,
      actionItemsCount: confirmedEvents.filter((e) => Boolean(e.actionRequired)).length,
      pendingReviewCount: pendingReviewEvents.length,
      ingestionCount: recentIngestions.length,
      dispatchCount: Number(dispatchTotalRow?.total || dispatches.length),
      sharedFeedCount: sharedFeeds.length,
      parentCount: parents.filter((p) => p.email || p.phone).length,
      kidCount: kids.length,
    },
  };
}

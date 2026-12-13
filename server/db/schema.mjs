export function applySchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS households (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      forwarding_local_part TEXT NOT NULL UNIQUE,
      forwarding_email TEXT NOT NULL UNIQUE,
      timezone TEXT NOT NULL DEFAULT 'America/New_York',
      brief_time TEXT NOT NULL DEFAULT '07:00',
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      onboarding_step INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS parents (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      slot INTEGER NOT NULL CHECK (slot IN (1, 2)),
      name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      receive_invites INTEGER NOT NULL DEFAULT 1,
      receive_brief_sms INTEGER NOT NULL DEFAULT 1,
      receive_brief_email INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (household_id, slot)
    );

    CREATE TABLE IF NOT EXISTS kids (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      grade_or_age TEXT NOT NULL DEFAULT '',
      school_name TEXT NOT NULL DEFAULT '',
      color_hex TEXT NOT NULL DEFAULT '#0F766E',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      kid_id TEXT REFERENCES kids(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'school' CHECK (category IN ('school', 'sports', 'music', 'other')),
      organization TEXT NOT NULL DEFAULT '',
      feed_url TEXT NOT NULL DEFAULT '',
      feed_last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shared_feeds (
      id TEXT PRIMARY KEY,
      owner_household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'school' CHECK (category IN ('school', 'sports', 'music', 'other')),
      organization TEXT NOT NULL DEFAULT '',
      forwarding_email TEXT NOT NULL UNIQUE,
      organizer_name TEXT NOT NULL DEFAULT '',
      auto_dispatch_threshold INTEGER NOT NULL DEFAULT 85,
      member_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shared_feed_subscriptions (
      id TEXT PRIMARY KEY,
      shared_feed_id TEXT NOT NULL REFERENCES shared_feeds(id) ON DELETE CASCADE,
      household_id TEXT REFERENCES households(id) ON DELETE SET NULL,
      parent_name TEXT NOT NULL,
      parent_email TEXT NOT NULL,
      parent_phone TEXT NOT NULL DEFAULT '',
      kid_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ingestion_items (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      shared_feed_id TEXT REFERENCES shared_feeds(id) ON DELETE SET NULL,
      pipe_type TEXT NOT NULL CHECK (pipe_type IN ('email', 'pdf', 'ics_feed', 'flyer')),
      source_label TEXT NOT NULL DEFAULT '',
      sender TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      raw_content TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      parse_status TEXT NOT NULL DEFAULT 'parsed',
      parser_mode TEXT NOT NULL DEFAULT 'deterministic' CHECK (parser_mode IN ('deterministic', 'llm')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS extracted_events (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      ingestion_item_id TEXT REFERENCES ingestion_items(id) ON DELETE SET NULL,
      shared_feed_id TEXT REFERENCES shared_feeds(id) ON DELETE SET NULL,
      kid_id TEXT REFERENCES kids(id) ON DELETE SET NULL,
      activity_id TEXT REFERENCES activities(id) ON DELETE SET NULL,
      ics_uid TEXT NOT NULL,
      ics_sequence INTEGER NOT NULL DEFAULT 0,
      ics_method TEXT NOT NULL DEFAULT 'REQUEST' CHECK (ics_method IN ('REQUEST', 'CANCEL')),
      title TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT 'event' CHECK (event_type IN ('event', 'action_item', 'change_alert')),
      start_at TEXT NOT NULL,
      end_at TEXT,
      all_day INTEGER NOT NULL DEFAULT 0,
      location TEXT NOT NULL DEFAULT '',
      action_required TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      source_quote TEXT NOT NULL DEFAULT '',
      confidence INTEGER NOT NULL DEFAULT 95 CHECK (confidence >= 0 AND confidence <= 100),
      review_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (review_status IN ('confirmed', 'pending_review', 'dismissed')),
      diff_summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_dispatches (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      event_id TEXT REFERENCES extracted_events(id) ON DELETE SET NULL,
      parent_id TEXT REFERENCES parents(id) ON DELETE SET NULL,
      recipient_email TEXT NOT NULL DEFAULT '',
      recipient_phone TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL CHECK (channel IN ('ics_email', 'brief_email', 'brief_sms')),
      ics_method TEXT CHECK (ics_method IN ('REQUEST', 'CANCEL') OR ics_method IS NULL),
      ics_sequence INTEGER NOT NULL DEFAULT 0,
      delivery_mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (delivery_mode IN ('sandbox', 'smtp', 'resend', 'twilio')),
      status TEXT NOT NULL DEFAULT 'sandbox_recorded',
      subject TEXT NOT NULL DEFAULT '',
      payload_preview TEXT NOT NULL DEFAULT '',
      ics_content TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL UNIQUE REFERENCES households(id) ON DELETE CASCADE,
      plan_tier TEXT NOT NULL DEFAULT 'trial' CHECK (plan_tier IN ('trial', 'monthly', 'annual', 'canceled')),
      status TEXT NOT NULL DEFAULT 'trialing' CHECK (status IN ('trialing', 'active', 'canceled')),
      price_cents INTEGER NOT NULL DEFAULT 0,
      billing_interval TEXT CHECK (billing_interval IN ('month', 'year') OR billing_interval IS NULL),
      trial_ends_at TEXT,
      current_period_end TEXT,
      provider_mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (provider_mode IN ('sandbox', 'stripe')),
      stripe_customer_id TEXT,
      stripe_subscription_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shared_feed_broadcasts (
      id TEXT PRIMARY KEY,
      shared_feed_id TEXT NOT NULL REFERENCES shared_feeds(id) ON DELETE CASCADE,
      event_id TEXT REFERENCES extracted_events(id) ON DELETE SET NULL,
      ics_method TEXT NOT NULL DEFAULT 'REQUEST' CHECK (ics_method IN ('REQUEST', 'CANCEL')),
      ics_sequence INTEGER NOT NULL DEFAULT 0,
      recipient_count INTEGER NOT NULL DEFAULT 0,
      recipient_sample_json TEXT NOT NULL DEFAULT '[]',
      delivery_mode TEXT NOT NULL DEFAULT 'sandbox',
      status TEXT NOT NULL DEFAULT 'sandbox_broadcast',
      subject TEXT NOT NULL DEFAULT '',
      ics_content TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS billing_events (
      id TEXT PRIMARY KEY,
      household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      plan_tier TEXT NOT NULL,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      provider_mode TEXT NOT NULL DEFAULT 'sandbox',
      external_ref TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_household ON sessions(household_id);
    CREATE INDEX IF NOT EXISTS idx_parents_household ON parents(household_id);
    CREATE INDEX IF NOT EXISTS idx_kids_household ON kids(household_id);
    CREATE INDEX IF NOT EXISTS idx_activities_household ON activities(household_id);
    CREATE INDEX IF NOT EXISTS idx_events_household_start ON extracted_events(household_id, start_at);
    CREATE INDEX IF NOT EXISTS idx_events_review_status ON extracted_events(household_id, review_status);
    CREATE INDEX IF NOT EXISTS idx_dispatches_household ON calendar_dispatches(household_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_shared_feeds_slug ON shared_feeds(slug);
    CREATE INDEX IF NOT EXISTS idx_feed_subs_feed ON shared_feed_subscriptions(shared_feed_id);
    CREATE INDEX IF NOT EXISTS idx_feed_broadcasts_feed ON shared_feed_broadcasts(shared_feed_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_billing_events_household ON billing_events(household_id, created_at);
  `);
}

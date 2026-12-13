import express from 'express';
import { createId, requireAuth } from '../lib/auth.mjs';
import {
  buildForwardingEmail,
  generateUniqueForwardingAddress,
  isValidLocalPart,
  normalizeLocalPart,
} from '../lib/forwarding.mjs';
import { getHouseholdSnapshot } from '../lib/householdData.mjs';

const VALID_CATEGORIES = new Set(['school', 'sports', 'music', 'other']);
const KID_COLORS = ['#0F766E', '#B45309', '#1D4ED8', '#9D174D', '#4338CA', '#047857'];

function isValidTimeHHMM(val) {
  return typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
}

export function createHouseholdRouter(db) {
  const router = express.Router();
  router.use(requireAuth(db));

  router.get('/dashboard', (req, res) => {
    const snapshot = getHouseholdSnapshot(db, req.auth.householdId);
    if (!snapshot) {
      return res.status(404).json({ error: 'Household not found.' });
    }
    return res.json(snapshot);
  });

  router.patch('/', (req, res) => {
    const householdId = req.auth.householdId;
    const current = db.prepare('SELECT * FROM households WHERE id = ?').get(householdId);
    if (!current) {
      return res.status(404).json({ error: 'Household not found.' });
    }

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : current.name;
    const timezone = req.body?.timezone !== undefined ? String(req.body.timezone).trim() : current.timezone;
    const briefTime = req.body?.briefTime !== undefined ? String(req.body.briefTime).trim() : current.brief_time;
    const onboardingStep =
      req.body?.onboardingStep !== undefined
        ? Math.min(3, Math.max(1, Number(req.body.onboardingStep) || 1))
        : current.onboarding_step;
    const onboardingCompleted =
      req.body?.onboardingCompleted !== undefined
        ? req.body.onboardingCompleted
          ? 1
          : 0
        : current.onboarding_completed;

    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Household name must be at least 2 characters.' });
    }
    if (!isValidTimeHHMM(briefTime)) {
      return res.status(400).json({ error: 'Brief time must be formatted as HH:MM (24-hour).' });
    }

    let localPart = current.forwarding_local_part;
    let forwardingEmail = current.forwarding_email;

    if (req.body?.forwardingLocalPart !== undefined) {
      const normalized = normalizeLocalPart(req.body.forwardingLocalPart);
      if (!isValidLocalPart(normalized)) {
        return res.status(400).json({
          error: 'Forwarding handle must be 3–32 characters using lowercase letters, numbers, and hyphens.',
        });
      }
      const conflict = db
        .prepare('SELECT id FROM households WHERE forwarding_local_part = ? AND id != ?')
        .get(normalized, householdId);
      if (conflict) {
        return res.status(409).json({
          error: `The forwarding address ${buildForwardingEmail(normalized)} is already taken. Try adding numbers or a family nickname.`,
        });
      }
      localPart = normalized;
      forwardingEmail = buildForwardingEmail(normalized);
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE households
      SET name = ?, forwarding_local_part = ?, forwarding_email = ?, timezone = ?,
          brief_time = ?, onboarding_step = ?, onboarding_completed = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name,
      localPart,
      forwardingEmail,
      timezone || 'America/New_York',
      briefTime,
      onboardingStep,
      onboardingCompleted,
      now,
      householdId
    );

    return res.json(getHouseholdSnapshot(db, householdId));
  });

  router.post('/forwarding-address/regenerate', (req, res) => {
    const householdId = req.auth.householdId;
    const current = db.prepare('SELECT * FROM households WHERE id = ?').get(householdId);
    if (!current) {
      return res.status(404).json({ error: 'Household not found.' });
    }

    const seed = String(req.body?.seed || current.name || 'family');
    // Force a fresh random suffix so regenerate always gives a new unique address
    const generated = generateUniqueForwardingAddress(db, `${seed}-${Math.floor(Math.random() * 900 + 100)}`, householdId);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE households
      SET forwarding_local_part = ?, forwarding_email = ?, updated_at = ?
      WHERE id = ?
    `).run(generated.localPart, generated.email, now, householdId);

    return res.json(getHouseholdSnapshot(db, householdId));
  });

  router.put('/parents', (req, res) => {
    const householdId = req.auth.householdId;
    const incoming = Array.isArray(req.body?.parents) ? req.body.parents : [];

    if (incoming.length === 0) {
      return res.status(400).json({ error: 'At least Parent 1 must be provided.' });
    }

    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      for (const slot of [1, 2]) {
        const entry = incoming.find((p) => Number(p.slot) === slot);
        if (!entry) {
          if (slot === 2) {
            db.prepare('DELETE FROM parents WHERE household_id = ? AND slot = 2').run(householdId);
          }
          continue;
        }

        const name = String(entry.name || '').trim();
        const email = String(entry.email || '').trim().toLowerCase();
        const phone = String(entry.phone || '').trim();

        if (slot === 1 && (!name || !email)) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'Parent 1 requires both a name and email address.' });
        }

        if (slot === 2 && !name && !email && !phone) {
          db.prepare('DELETE FROM parents WHERE household_id = ? AND slot = 2').run(householdId);
          continue;
        }

        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: `Parent ${slot} has an invalid email address.` });
        }

        const receiveInvites = entry.receiveInvites !== false ? 1 : 0;
        const receiveBriefSms = entry.receiveBriefSms !== false ? 1 : 0;
        const receiveBriefEmail = entry.receiveBriefEmail !== false ? 1 : 0;

        const existing = db
          .prepare('SELECT id FROM parents WHERE household_id = ? AND slot = ?')
          .get(householdId, slot);

        if (existing) {
          db.prepare(`
            UPDATE parents
            SET name = ?, email = ?, phone = ?, receive_invites = ?,
                receive_brief_sms = ?, receive_brief_email = ?, updated_at = ?
            WHERE id = ?
          `).run(
            name || `Parent ${slot}`,
            email,
            phone,
            receiveInvites,
            receiveBriefSms,
            receiveBriefEmail,
            now,
            existing.id
          );
        } else {
          db.prepare(`
            INSERT INTO parents (
              id, household_id, slot, name, email, phone,
              receive_invites, receive_brief_sms, receive_brief_email, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            createId('par'),
            householdId,
            slot,
            name || `Parent ${slot}`,
            email,
            phone,
            receiveInvites,
            receiveBriefSms,
            receiveBriefEmail,
            now,
            now
          );
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return res.json(getHouseholdSnapshot(db, householdId));
  });

  router.post('/kids', (req, res) => {
    const householdId = req.auth.householdId;
    const name = String(req.body?.name || '').trim();
    const gradeOrAge = String(req.body?.gradeOrAge || '').trim();
    const schoolName = String(req.body?.schoolName || '').trim();

    if (!name) {
      return res.status(400).json({ error: 'Kid name is required.' });
    }

    const existingCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM kids WHERE household_id = ?')
      .get(householdId).cnt;
    const colorHex = String(req.body?.colorHex || '').trim() || KID_COLORS[existingCount % KID_COLORS.length];

    const id = createId('kid');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO kids (id, household_id, name, grade_or_age, school_name, color_hex, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, householdId, name, gradeOrAge, schoolName, colorHex, now, now);

    return res.status(201).json({
      createdKidId: id,
      ...getHouseholdSnapshot(db, householdId),
    });
  });

  router.patch('/kids/:id', (req, res) => {
    const householdId = req.auth.householdId;
    const existing = db
      .prepare('SELECT * FROM kids WHERE id = ? AND household_id = ?')
      .get(req.params.id, householdId);

    if (!existing) {
      return res.status(404).json({ error: 'Kid not found.' });
    }

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    const gradeOrAge =
      req.body?.gradeOrAge !== undefined ? String(req.body.gradeOrAge).trim() : existing.grade_or_age;
    const schoolName =
      req.body?.schoolName !== undefined ? String(req.body.schoolName).trim() : existing.school_name;
    const colorHex =
      req.body?.colorHex !== undefined ? String(req.body.colorHex).trim() : existing.color_hex;

    if (!name) {
      return res.status(400).json({ error: 'Kid name cannot be empty.' });
    }

    db.prepare(`
      UPDATE kids
      SET name = ?, grade_or_age = ?, school_name = ?, color_hex = ?, updated_at = ?
      WHERE id = ? AND household_id = ?
    `).run(name, gradeOrAge, schoolName, colorHex, new Date().toISOString(), req.params.id, householdId);

    return res.json(getHouseholdSnapshot(db, householdId));
  });

  router.delete('/kids/:id', (req, res) => {
    const householdId = req.auth.householdId;
    const result = db
      .prepare('DELETE FROM kids WHERE id = ? AND household_id = ?')
      .run(req.params.id, householdId);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Kid not found.' });
    }

    return res.json(getHouseholdSnapshot(db, householdId));
  });

  router.post('/activities', (req, res) => {
    const householdId = req.auth.householdId;
    const name = String(req.body?.name || '').trim();
    const category = String(req.body?.category || 'school').trim().toLowerCase();
    const organization = String(req.body?.organization || '').trim();
    const feedUrl = String(req.body?.feedUrl || '').trim();
    const kidId = req.body?.kidId ? String(req.body.kidId).trim() : null;

    if (!name) {
      return res.status(400).json({ error: 'Activity name is required.' });
    }
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'Activity category must be school, sports, music, or other.' });
    }

    if (kidId) {
      const kid = db
        .prepare('SELECT id FROM kids WHERE id = ? AND household_id = ?')
        .get(kidId, householdId);
      if (!kid) {
        return res.status(400).json({ error: 'Selected kid does not belong to this household.' });
      }
    }

    const id = createId('act');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO activities (
        id, household_id, kid_id, name, category, organization, feed_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, householdId, kidId, name, category, organization, feedUrl, now, now);

    return res.status(201).json({
      createdActivityId: id,
      ...getHouseholdSnapshot(db, householdId),
    });
  });

  router.delete('/activities/:id', (req, res) => {
    const householdId = req.auth.householdId;
    const result = db
      .prepare('DELETE FROM activities WHERE id = ? AND household_id = ?')
      .run(req.params.id, householdId);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Activity not found.' });
    }

    return res.json(getHouseholdSnapshot(db, householdId));
  });

  router.post('/onboarding/complete', (req, res) => {
    const householdId = req.auth.householdId;
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE households
      SET onboarding_completed = 1, onboarding_step = 3, updated_at = ?
      WHERE id = ?
    `).run(now, householdId);

    return res.json(getHouseholdSnapshot(db, householdId));
  });

  return router;
}

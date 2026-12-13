import crypto from 'node:crypto';
import { parseTextIngestion } from './textParser.mjs';

export function getActiveParserMode() {
  if (process.env.BACKPACKBRIEF_DISABLE_LLM === '1') {
    return 'deterministic';
  }
  if (process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY) {
    return 'llm';
  }
  return 'deterministic';
}

function validateLlmEvents(rawEvents, rawText, pipeType) {
  if (!Array.isArray(rawEvents) || rawEvents.length === 0) return null;
  const cleaned = [];
  for (const item of rawEvents) {
    if (!item || typeof item.title !== 'string' || !item.title.trim()) continue;
    const startAt = item.startAt && !Number.isNaN(new Date(item.startAt).getTime())
      ? new Date(item.startAt).toISOString()
      : new Date(Date.now() + 86400000).toISOString();
    const endAt = item.endAt && !Number.isNaN(new Date(item.endAt).getTime())
      ? new Date(item.endAt).toISOString()
      : new Date(new Date(startAt).getTime() + 3600000).toISOString();

    const confidence = Math.max(0, Math.min(100, Math.round(Number(item.confidence) || 75)));
    const quote = typeof item.sourceQuote === 'string' && rawText.includes(item.sourceQuote.trim())
      ? item.sourceQuote.trim()
      : rawText.slice(0, 220).trim();

    const uidHash = crypto
      .createHash('sha1')
      .update(`llm|${pipeType}|${item.title}|${startAt}`)
      .digest('hex')
      .slice(0, 12);

    cleaned.push({
      icsUid: `bb-${pipeType}-${uidHash}@backpackbrief.app`,
      icsSequence: 0,
      icsMethod: item.icsMethod === 'CANCEL' ? 'CANCEL' : 'REQUEST',
      kidId: null,
      activityId: null,
      title: item.title.trim().slice(0, 120),
      eventType: ['event', 'action_item', 'change_alert'].includes(item.eventType)
        ? item.eventType
        : 'event',
      startAt,
      endAt,
      allDay: Boolean(item.allDay),
      location: String(item.location || '').trim(),
      actionRequired: String(item.actionRequired || '').trim(),
      description: String(item.description || '').trim(),
      sourceQuote: quote,
      confidence,
      reviewStatus: confidence >= 85 ? 'confirmed' : 'pending_review',
      diffSummary: String(item.diffSummary || '').trim(),
    });
  }
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Parse text using deterministic parser by default, or upgrade automatically to live
 * OpenAI/Anthropic extraction when API keys are configured (with graceful fallback).
 */
export async function parseWithOptionalLlm(params) {
  const mode = getActiveParserMode();
  if (mode !== 'llm') {
    return parseTextIngestion(params);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const prompt = `Extract school/youth-sports events, deadlines, and parent action items from this text.
Return JSON object {"events":[{title,eventType,startAt,endAt,allDay,location,actionRequired,description,sourceQuote,confidence,diffSummary,icsMethod}]}.
- sourceQuote MUST be an exact verbatim substring from the input.
- confidence is 0-100 (<85 for tentative, conditional, TBD, or rainout items).
- Reference date: ${(params.referenceDate || new Date()).toISOString()}.

Input:
${params.rawText}`;

    let jsonText = '';
    if (process.env.OPENAI_API_KEY) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.1,
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        jsonText = data?.choices?.[0]?.message?.content || '';
      }
    } else if (process.env.ANTHROPIC_API_KEY) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest',
          max_tokens: 1200,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        jsonText = data?.content?.[0]?.text || '';
      }
    }

    if (jsonText) {
      const parsed = JSON.parse(jsonText.replace(/^```json\s*|\s*```$/g, '').trim());
      const validated = validateLlmEvents(parsed.events, params.rawText, params.pipeType);
      if (validated) {
        return { events: validated, parserMode: 'llm' };
      }
    }
  } catch {
    // Graceful fallback to deterministic local parser
  } finally {
    clearTimeout(timer);
  }

  return parseTextIngestion(params);
}

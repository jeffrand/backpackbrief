import { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, MapPin, Quote, Sparkles } from 'lucide-react';
import type { ExtractedEvent, Kid } from '../types';
import { formatDayHeading, formatEventTime } from '../lib/format';

interface WeekScheduleProps {
  events: ExtractedEvent[];
  kids: Kid[];
  onStartOnboarding: () => void;
}

export function WeekSchedule({ events, kids, onStartOnboarding }: WeekScheduleProps) {
  const [selectedKidId, setSelectedKidId] = useState<string>('all');

  const filteredEvents = useMemo(() => {
    if (selectedKidId === 'all') return events;
    return events.filter((ev) => ev.kidId === selectedKidId || ev.kidId === null);
  }, [events, selectedKidId]);

  const groupedDays = useMemo(() => {
    const groups = new Map<
      string,
      { label: string; sublabel: string; isToday: boolean; items: ExtractedEvent[] }
    >();

    for (const ev of filteredEvents) {
      const heading = formatDayHeading(ev.startAt);
      const existing = groups.get(heading.key);
      if (existing) {
        existing.items.push(ev);
      } else {
        groups.set(heading.key, {
          label: heading.label,
          sublabel: heading.sublabel,
          isToday: heading.isToday,
          items: [ev],
        });
      }
    }

    return Array.from(groups.entries());
  }, [filteredEvents]);

  return (
    <section className="card" aria-labelledby="week-schedule-heading">
      <div className="card-header">
        <div>
          <h2 id="week-schedule-heading" className="card-title">
            <Calendar size={19} aria-hidden="true" />
            This Week&apos;s Family Schedule
          </h2>
          <p className="card-subtitle">
            Confirmed school &amp; sports events with action reminders and verbatim source citations.
          </p>
        </div>
        <span className="badge badge-teal">
          <CheckCircle2 size={13} aria-hidden="true" />
          {filteredEvents.length} confirmed
        </span>
      </div>

      {kids.length > 0 && (
        <div className="filter-bar" role="group" aria-label="Filter schedule by child">
          <button
            type="button"
            className="filter-pill"
            aria-pressed={selectedKidId === 'all'}
            onClick={() => setSelectedKidId('all')}
          >
            All Kids ({events.length})
          </button>
          {kids.map((kid) => (
            <button
              key={kid.id}
              type="button"
              className="filter-pill"
              aria-pressed={selectedKidId === kid.id}
              onClick={() => setSelectedKidId(kid.id)}
            >
              <span
                className="kid-dot"
                style={{ backgroundColor: kid.colorHex }}
                aria-hidden="true"
              />
              {kid.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}

      {groupedDays.length === 0 ? (
        <div className="empty-state">
          <p style={{ marginTop: 0, fontWeight: 700, color: 'var(--ink-primary)' }}>
            No confirmed events in your week yet.
          </p>
          <p style={{ marginBottom: '1rem', fontSize: '0.9rem' }}>
            Finish your 2-minute household setup so BackpackBrief knows your kids, sports feeds, and
            both parents&apos; calendars.
          </p>
          <button type="button" className="btn btn-primary" onClick={onStartOnboarding}>
            <Sparkles size={16} aria-hidden="true" />
            Open 2-Min Setup Wizard
          </button>
        </div>
      ) : (
        groupedDays.map(([dayKey, group]) => (
          <div key={dayKey} className="day-group">
            <h3 className="day-heading">
              <span className={`day-label${group.isToday ? ' is-today' : ''}`}>
                {group.label}
              </span>
              <span className="day-sub">{group.sublabel}</span>
            </h3>

            <div className="event-list">
              {group.items.map((ev) => (
                <article
                  key={ev.id}
                  className="event-card"
                  style={{ borderLeftColor: ev.kidColor || '#0F766E' }}
                >
                  <div className="event-meta-top">
                    <div className="event-badges">
                      <span
                        className="badge"
                        style={{
                          backgroundColor: `${ev.kidColor}1A`,
                          color: ev.kidColor,
                        }}
                      >
                        <span
                          className="kid-dot"
                          style={{ backgroundColor: ev.kidColor }}
                          aria-hidden="true"
                        />
                        {ev.kidName}
                      </span>
                      {ev.activityName && (
                        <span className="badge badge-neutral">{ev.activityName}</span>
                      )}
                      {ev.icsMethod === 'CANCEL' && (
                        <span className="badge badge-crimson">CANCELLED</span>
                      )}
                      {ev.eventType === 'change_alert' && ev.icsMethod !== 'CANCEL' && (
                        <span className="badge badge-amber">Updated</span>
                      )}
                    </div>
                    <span className="badge badge-teal">{ev.confidence}% match</span>
                  </div>

                  <h4 className="event-title">{ev.title}</h4>

                  <div className="event-details">
                    <span className="event-detail-item">
                      <Clock size={14} aria-hidden="true" />
                      {formatEventTime(ev.startAt, ev.endAt, ev.allDay)}
                    </span>
                    {ev.location && (
                      <span className="event-detail-item">
                        <MapPin size={14} aria-hidden="true" />
                        {ev.location}
                      </span>
                    )}
                  </div>

                  {ev.actionRequired && (
                    <div className="action-callout">
                      <CheckCircle2 size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>Action: {ev.actionRequired}</span>
                    </div>
                  )}

                  {ev.sourceQuote && (
                    <blockquote className="quote-box">
                      <Quote size={12} aria-hidden="true" style={{ marginRight: 5, verticalAlign: 'middle' }} />
                      &ldquo;{ev.sourceQuote}&rdquo;
                    </blockquote>
                  )}
                </article>
              ))}
            </div>
          </div>
        ))
      )}
    </section>
  );
}

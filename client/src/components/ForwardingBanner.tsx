import { useState } from 'react';
import { Check, Copy, Inbox, Mail, Sparkles } from 'lucide-react';
import type { Household } from '../types';
import { formatBriefTime } from '../lib/format';

interface ForwardingBannerProps {
  household: Household;
  parentCount: number;
  onOpenOnboarding: () => void;
  onOpenIngest: () => void;
}

export function ForwardingBanner({
  household,
  parentCount,
  onOpenOnboarding,
  onOpenIngest,
}: ForwardingBannerProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(household.forwardingEmail);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <section className="forwarding-card" aria-labelledby="forwarding-heading">
      <div className="forwarding-eyebrow">
        <Mail size={14} aria-hidden="true" />
        Your Zero-App Family Forwarding Address
      </div>
      <h1 id="forwarding-heading" className="forwarding-title">
        {household.name} — Forward any newsletter, flyer, or team schedule
      </h1>
      <p className="forwarding-desc">
        Everything forwarded here turns into instant RFC 5545 calendar invites for{' '}
        <strong>{parentCount} {parentCount === 1 ? 'parent' : 'parents'}</strong> and rolls into
        your <strong>{formatBriefTime(household.briefTime)} Action Brief</strong>.
      </p>

      <div className="forwarding-address-row">
        <div className="forwarding-pill" data-testid="forwarding-email">
          <Mail size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          <span>{household.forwardingEmail}</span>
        </div>

        <button type="button" className="btn btn-light" onClick={handleCopy}>
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copied ? 'Copied!' : 'Copy address'}
        </button>

        <button type="button" className="btn btn-light" onClick={onOpenIngest}>
          <Inbox size={16} aria-hidden="true" />
          Ingest &amp; Test Pipes
        </button>

        <button type="button" className="btn btn-light" onClick={onOpenOnboarding}>
          <Sparkles size={16} aria-hidden="true" />
          {household.onboardingCompleted ? 'Edit setup wizard' : 'Finish 2-min setup'}
        </button>
      </div>
    </section>
  );
}

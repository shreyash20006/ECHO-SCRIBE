import { ArrowUpRight, Globe, Mail, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';

export const FOUNDER_LEGAL_NAME = 'SHREYASH UMEDKUMAR BORKAR';
export const BUSINESS_CONTACT_EMAIL = 'support@echoscribe.shop';
export const BUSINESS_WEBSITE_URL = 'https://www.echoscribe.shop';

export function FounderSection({ variant = 'home' }: { variant?: 'home' | 'page' }) {
  return (
    <section className="section-wrap founder-band" aria-labelledby="founder-heading">
      <div className="founder-card">
        <div className="founder-media">
          <div className="founder-frame">
            <img
              src="/brand/founder-shreyash-borkar.jpg"
              alt={`${FOUNDER_LEGAL_NAME}, Founder of ECHO SCRIBE`}
              className="founder-portrait"
              loading="lazy"
            />
            <span className="founder-badge">FOUNDER · ECHO SCRIBE</span>
          </div>
        </div>

        <div className="founder-content">
          <div className="eyebrow">ABOUT US / FOUNDER IDENTITY</div>
          <h2 id="founder-heading">
            Student built.<br />
            <span>Transparently led.</span>
          </h2>
          <p className="founder-legal-name">{FOUNDER_LEGAL_NAME}</p>
          <p className="founder-role-line">
            <UserRound size={15} aria-hidden="true" />
            <span>Founder, ECHO SCRIBE</span>
          </p>
          <p className="founder-bio">
            ECHO SCRIBE is an independent student-focused campus platform connecting students who need handwritten academic manuals with student writers and campus delivery partners, with quote confirmation and tracked campus handovers.
          </p>

          <div className="founder-contact-grid">
            <a className="founder-contact-item" href={`mailto:${BUSINESS_CONTACT_EMAIL}`}>
              <small>OFFICIAL SUPPORT EMAIL</small>
              <b>
                <Mail size={15} aria-hidden="true" /> {BUSINESS_CONTACT_EMAIL}
              </b>
            </a>
            <a
              className="founder-contact-item"
              href={BUSINESS_WEBSITE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <small>OFFICIAL WEBSITE</small>
              <b>
                <Globe size={15} aria-hidden="true" /> {BUSINESS_WEBSITE_URL}
              </b>
            </a>
          </div>

          {variant === 'home' && (
            <div className="founder-actions">
              <Link className="text-link" to="/about">
                About ECHO SCRIBE &amp; Founder <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

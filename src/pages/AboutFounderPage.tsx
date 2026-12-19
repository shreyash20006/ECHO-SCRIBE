import { Globe, Mail, UserRound } from 'lucide-react';
import {
  BUSINESS_CONTACT_EMAIL,
  BUSINESS_WEBSITE_URL,
  FOUNDER_LEGAL_NAME,
} from '../components/FounderSection';
import './about-founder.css';

export function AboutFounderPage() {
  return (
    <div className="af-page">
      <div className="af-shell">
        <section className="af-hero" aria-labelledby="af-founder-heading">
          <div className="af-portrait-col">
            <div className="af-frame">
              <img
                src="/brand/founder-shreyash-borkar.jpg"
                alt="Shreyash Umedkumar Borkar, Founder, ECHO SCRIBE"
                className="af-portrait"
              />
              <span className="af-badge">FOUNDER · ECHO SCRIBE</span>
            </div>
          </div>

          <div className="af-copy-col">
            <div className="af-eyebrow">
              <span className="af-eyebrow-dot" aria-hidden="true" />
              <span>ABOUT US / FOUNDER IDENTITY</span>
            </div>

            <h1 id="af-founder-heading" className="af-title">
              STUDENT BUILT.
              <br />
              <span>TRANSPARENTLY LED.</span>
            </h1>

            <div className="af-identity">
              <p className="af-name">{FOUNDER_LEGAL_NAME}</p>
              <p className="af-role">
                <UserRound size={15} aria-hidden="true" />
                <span>Founder, ECHO SCRIBE</span>
              </p>
            </div>

            <p className="af-bio">
              ECHO SCRIBE is an independent student-focused campus platform connecting students who
              need handwritten academic manuals with student writers and campus delivery partners,
              with quote confirmation and tracked campus handovers.
            </p>
            <p className="af-bio">
              ECHO SCRIBE coordinates handwritten academic manual requests, independent student
              writers, and verified campus pickups with transparent quotes before work starts.
            </p>

            <div className="af-contact-grid">
              <a className="af-contact-card" href={`mailto:${BUSINESS_CONTACT_EMAIL}`}>
                <span className="af-contact-label">OFFICIAL SUPPORT EMAIL</span>
                <span className="af-contact-value">
                  <Mail size={15} aria-hidden="true" />
                  <span>{BUSINESS_CONTACT_EMAIL}</span>
                </span>
              </a>
              <a
                className="af-contact-card"
                href={BUSINESS_WEBSITE_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="af-contact-label">OFFICIAL WEBSITE</span>
                <span className="af-contact-value">
                  <Globe size={15} aria-hidden="true" />
                  <span>{BUSINESS_WEBSITE_URL}</span>
                </span>
              </a>
            </div>
          </div>
        </section>

        <section className="af-pillars" aria-labelledby="af-about-heading">
          <div className="af-section-head">
            <h2 id="af-about-heading">About ECHO SCRIBE &amp; Founder</h2>
            <p>Student to student. On campus.</p>
          </div>

          <div className="af-pillar-grid">
            <article className="af-pillar-card">
              <span className="af-pillar-num">01</span>
              <h3>Founded by {FOUNDER_LEGAL_NAME}</h3>
              <p>
                ECHO SCRIBE is founded and operated by {FOUNDER_LEGAL_NAME} to support student
                coursework schedules and flexible student earning opportunities.
              </p>
            </article>

            <article className="af-pillar-card">
              <span className="af-pillar-num">02</span>
              <h3>How the service works</h3>
              <p>
                Students submit manual details and reference files, confirm quotes before writing
                begins, and track physical handovers across Student, Runner, and Writer stages.
              </p>
            </article>

            <article className="af-pillar-card">
              <span className="af-pillar-num">03</span>
              <h3>Direct contact &amp; support</h3>
              <p>
                For merchant inquiries, support, or account help, email {BUSINESS_CONTACT_EMAIL} or
                visit {BUSINESS_WEBSITE_URL}.
              </p>
            </article>
          </div>
        </section>
      </div>
    </div>
  );
}

import { ArrowUpRight, Instagram, Linkedin } from 'lucide-react';

export const INSTAGRAM_URL = 'https://www.instagram.com/echoscribe.shop?utm_source=ig_web_button_share_sheet&evlk=ZDNlZDc0MzIxNw==';
export const LINKEDIN_URL = 'https://www.linkedin.com/company/echoscribeshop';

export function InstagramFollowSection() {
  return (
    <section className="instagram-band" aria-labelledby="instagram-heading">
      <div className="section-wrap">
        <div className="instagram-card">
          <div className="instagram-copy">
            <div className="eyebrow">
              <span className="pulse" /> STAY CONNECTED WITH ECHO
            </div>
            <h2 id="instagram-heading">Follow our journey.</h2>
            <p>
              Campus stories, updates, student opportunities and everything happening at ECHO SCRIBE.
              Join our Instagram &amp; LinkedIn communities.
            </p>
            <div className="instagram-meta">
              <span>@echoscribe.shop</span>
              <span>Student to student. On campus.</span>
            </div>
          </div>

          <div className="instagram-actions" style={{ gap: '12px', display: 'flex', flexDirection: 'column' }}>
            <a
              className="instagram-cta"
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Follow ECHO SCRIBE on Instagram (opens in a new tab)"
            >
              <span className="instagram-icon-badge" aria-hidden="true">
                <Instagram size={22} />
              </span>
              <span className="instagram-cta-label">FOLLOW ON INSTAGRAM</span>
              <ArrowUpRight className="instagram-cta-arrow" size={20} aria-hidden="true" />
            </a>

            <a
              className="instagram-cta"
              href={LINKEDIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Connect with ECHO SCRIBE on LinkedIn (opens in a new tab)"
              style={{ background: '#0077B5', color: '#FFFFFF', borderColor: '#0077B5' }}
            >
              <span className="instagram-icon-badge" aria-hidden="true" style={{ background: '#FFFFFF', color: '#0077B5' }}>
                <Linkedin size={22} />
              </span>
              <span className="instagram-cta-label">CONNECT ON LINKEDIN</span>
              <ArrowUpRight className="instagram-cta-arrow" size={20} aria-hidden="true" />
            </a>
            <small className="instagram-hint">Opens in a new tab · Official ECHO SCRIBE handles</small>
          </div>
        </div>
      </div>
    </section>
  );
}

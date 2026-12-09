import { ArrowUpRight, Instagram } from 'lucide-react';

export const INSTAGRAM_URL = 'https://www.instagram.com/echoscribe.shop?utm_source=ig_web_button_share_sheet&evlk=ZDNlZDc0MzIxNw==';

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
              Join our Instagram community.
            </p>
            <div className="instagram-meta">
              <span>@echoscribe.shop</span>
              <span>Student to student. On campus.</span>
            </div>
          </div>

          <div className="instagram-actions">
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
              <span className="instagram-cta-label">FOLLOW US ON INSTAGRAM</span>
              <ArrowUpRight className="instagram-cta-arrow" size={20} aria-hidden="true" />
            </a>
            <small className="instagram-hint">Opens in a new tab · Official ECHO SCRIBE handle</small>
          </div>
        </div>
      </div>
    </section>
  );
}

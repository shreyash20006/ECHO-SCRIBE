import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Cpu, Pill } from 'lucide-react';
import { useHideOnScroll } from '../lib/useHideOnScroll';
import './roadmap.css';

export function RoadmapHubPage() {
  const headerHidden = useHideOnScroll('/roadmap');
  return (
    <div className="echo-road-hub">
      <header className="echo-road-nav" data-header-hidden={headerHidden ? 'true' : 'false'}>
        <div className="echo-road-nav-inner">
          <Link to="/" className="echo-road-brand" aria-label="ECHO SCRIBE Home">
            <img src="/brand/echo-scribe-logo.jpeg" alt="ECHO SCRIBE" className="echo-road-logo-mark" />
            <span className="echo-road-logo-text">ECHO <b>SCRIBE</b></span>
          </Link>
          <nav className="echo-road-links" aria-label="Roadmap navigation">
            <Link to="/">Home</Link>
            <Link to="/library">Digital Library</Link>
            <Link to="/mentorship">Mentorship</Link>
            <Link to="/roadmap" className="active">Roadmap</Link>
          </nav>
        </div>
      </header>

      <section className="echo-road-hero-band">
        <div className="echo-road-wrap echo-road-hero">
          <p className="echo-road-eye">ECHO SCRIBE / CAREER ROADMAPS</p>
          <h1>Pick Your Degree.<br /><em>Drive Your Journey.</em></h1>
          <p>
            Interactive 4-year semester-by-semester roadmaps with live scroll animations, skill garages, entrance exams, cut-offs, and career flowcharts.
          </p>
        </div>
      </section>

      <main className="echo-road-wrap">
        <div className="echo-road-grid">
          <Link to="/roadmap/bpharm" className="echo-road-card">
            <img src="/roadmaps/bpharm-roadmap-cover.jpg" alt="" className="echo-road-card-art" loading="eager" decoding="async" />
            <span className="echo-road-card-scrim" aria-hidden="true" />
            <div className="echo-road-card-top">
              <span>01 / PHARMACY</span>
              <Pill size={20} />
            </div>
            <div className="echo-road-card-body">
              <h2>B.Pharm Roadmap</h2>
              <p>
                4 years · 8 semesters · Skill Garage · GPAT, NIPER JEE &amp; GATE (XL/BT/CY) cut-offs, top NIRF colleges, and &ldquo;B.Pharm ke baad kya?&rdquo; career flowchart.
              </p>
            </div>
            <div className="echo-road-tags">
              <span>GPAT</span>
              <span>NIPER JEE</span>
              <span>GATE XL/BT/CY</span>
              <span>Drug Licence</span>
            </div>
            <span className="echo-road-cta">Open B.Pharm Roadmap <ArrowRight size={16} /></span>
          </Link>

          <Link to="/roadmap/btech" className="echo-road-card">
            <img src="/roadmaps/iit-delhi-bg.jpg" alt="" className="echo-road-card-art" loading="eager" decoding="async" />
            <span className="echo-road-card-scrim" aria-hidden="true" />
            <div className="echo-road-card-top">
              <span>02 / ENGINEERING</span>
              <Cpu size={20} />
            </div>
            <div className="echo-road-card-body">
              <h2>B.Tech Roadmap</h2>
              <p>
                4 years · 8 semesters (RTMNU &amp; DBATU) · Developer Skill Garage · GATE CS/DA, CAT, GRE/MS, Software/AI/Cloud/PSU &amp; Startup career flowchart.
              </p>
            </div>
            <div className="echo-road-tags">
              <span>GATE CS/DA</span>
              <span>Placements</span>
              <span>MS / CAT</span>
              <span>PSU &amp; Startups</span>
            </div>
            <span className="echo-road-cta">Open B.Tech Roadmap <ArrowRight size={16} /></span>
          </Link>
        </div>
      </main>
    </div>
  );
}

export function RoadmapDetailPage({ track }: { track: 'bpharm' | 'btech' }) {
  const src = track === 'bpharm' ? '/roadmaps/bpharm.html' : '/roadmaps/btech.html';
  const title = track === 'bpharm' ? 'ECHO SCRIBE B.Pharm Interactive Roadmap' : 'ECHO SCRIBE B.Tech Interactive Roadmap';

  return (
    <div className="echo-road-viewer">
      <div className="echo-road-viewer-bar">
        <Link
          to="/roadmap"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            color: '#F5F5F0',
            textDecoration: 'none',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <ArrowLeft size={15} /> All Roadmaps
        </Link>
        <div className="echo-road-switcher">
          <Link to="/roadmap/bpharm" className={track === 'bpharm' ? 'active' : ''}>B.Pharm</Link>
          <Link to="/roadmap/btech" className={track === 'btech' ? 'active' : ''}>B.Tech</Link>
          <Link to="/library">Library</Link>
          <Link to="/mentorship">Mentorship</Link>
        </div>
      </div>
      <iframe
        src={src}
        title={title}
        className="echo-road-frame"
      />
    </div>
  );
}

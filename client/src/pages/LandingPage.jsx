import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const FEATURES = [
  {
    badge: 'G1 · Zero Leaks',
    title: 'Private MongoDB GridFS Vault',
    subtitle: 'Zero static paths. Every byte checked live.',
    desc: 'Every uploaded file is streamed inside MongoDB GridFS with zero public URLs. Even knowing a document UUID grants zero access without explicit server verification.',
    metric: '100% Server-Checked',
    highlight: 'Cache-Control: no-store + CSP Sandbox headers prevent XSS & browser leaks.',
  },
  {
    badge: 'G2 · Instant Cut-off',
    title: 'Immediate Share & Token Revocation',
    subtitle: 'One click kills access everywhere.',
    desc: 'Revoking an individual recipient or hitting Revoke All Access immediately terminates document IDs, downloads, and identity-bound share links with zero stale sessions.',
    metric: '< 50ms Cutoff',
    highlight: 'Expired or revoked share tokens return 403 and log a security event.',
  },
  {
    badge: 'G3 / G4 · RBAC Isolation',
    title: '5-Role Zero-Trust Access Control',
    subtitle: 'Admin, Manager, Editor, Viewer & User',
    desc: 'Enforce strict boundaries on both frontend and API: Viewers preview without downloading unless permitted, Editors version & comment, and Managers oversee assigned projects.',
    metric: '5 Distinct Roles',
    highlight: 'Default-deny policy blocks role escalation attempts automatically.',
  },
  {
    badge: 'G5 · Tamper-Evident',
    title: 'SHA-256 Hash-Chained Audit Trail',
    subtitle: 'Cryptographic proof for every action.',
    desc: 'Logins, failed attempts, uploads, edits, downloads, revocations, role changes, and project updates are serialized into a SHA-256 append-only ledger.',
    metric: 'SHA-256 Verified',
    highlight: 'Live chain verification detects any direct database tampering instantly.',
  },
  {
    badge: 'Projects & Deadlines',
    title: 'Project Assignment & Status Tracking',
    subtitle: 'Deadlines, deliverables & Admin visibility.',
    desc: 'Admins assign projects, deadlines, and roles straight from the Users table. Users and Editors switch status between Not Started, In Process, and Submitted straight into Admin Notification History.',
    metric: 'Real-Time Tracking',
    highlight: 'Project isolation keeps outsiders completely blocked from unauthorized workspaces.',
  },
  {
    badge: 'Real-Time Notifications',
    title: 'Personal Messages & Invite Codes',
    subtitle: 'SSE alerts, share notes & SMTP mail.',
    desc: 'Share documents with personal notes, send direct messages across any role, and invite new Admins via one-time email-bound invite codes saved in notification history.',
    metric: 'SSE + SMTP Mail',
    highlight: 'Every alert, status update, and personal message stays archived for later review.',
  },
];

export default function LandingPage() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return undefined;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % FEATURES.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [paused]);

  function goPrev() {
    setActiveIndex((prev) => (prev - 1 + FEATURES.length) % FEATURES.length);
  }

  function goNext() {
    setActiveIndex((prev) => (prev + 1) % FEATURES.length);
  }

  function relativeOffset(idx) {
    const total = FEATURES.length;
    let diff = idx - activeIndex;
    if (diff > total / 2) diff -= total;
    if (diff < -total / 2) diff += total;
    return diff;
  }

  return (
    <div className="landing-wrap landing-immersive">
      <section className="hero-section hero-3d-stage">
        <div className="hero-grid-layout">
          <div className="hero-copy">
            <div className="hero-eyebrow">Zero-Trust Confidential Document Vault</div>
            <h1 className="hero-title">
              <span className="hero-brand-mark">TrustVault</span>
              <span className="hero-subtitle-line">
                Share confidential files where the wrong person cannot reach them — and prove every
                action.
              </span>
            </h1>
            <p className="hero-desc">
              Server-enforced RBAC, project deadline workflows, instant link revocation, personal
              secure messaging, and a SHA-256 hash-chained audit trail.
            </p>

            <div className="hero-actions">
              <Link to="/register" className="btn btn-primary btn-lg">
                Create Account
              </Link>
              <Link to="/login" className="btn btn-stage-secondary btn-lg">
                Sign In to Vault
              </Link>
            </div>
          </div>

          <div className="vault-orbit-wrap" aria-hidden="true">
            <div className="vault-cube-3d">
              <div className="vault-ring vault-ring-outer" />
              <div className="vault-ring vault-ring-mid" />
              <div className="vault-core-shield">
                <div className="vault-core-code">AES · SHA-256</div>
                <div className="vault-core-title">TV</div>
                <div className="vault-core-sub">ZERO-TRUST</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        className="carousel-section"
        aria-label="Interactive Security & Workspace Features Carousel"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="carousel-header-bar">
          <div>
            <div className="hero-eyebrow" style={{ marginBottom: 6 }}>
              Interactive Feature Showcase
            </div>
            <h2 className="carousel-heading">Explore TrustVault Guarantees & Workflows</h2>
          </div>

          <div className="row-actions">
            <button
              type="button"
              className="btn btn-stage-secondary btn-sm"
              onClick={() => setPaused((p) => !p)}
            >
              {paused ? 'Resume Auto-Play' : 'Pause'}
            </button>
            <button
              type="button"
              className="btn btn-stage-secondary btn-sm"
              onClick={goPrev}
              aria-label="Previous feature"
            >
              ← Prev
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={goNext}
              aria-label="Next feature"
            >
              Next →
            </button>
          </div>
        </div>

        <div className="carousel-3d-viewport">
          {FEATURES.map((feat, idx) => {
            const offset = relativeOffset(idx);
            const isActive = offset === 0;
            const visible = Math.abs(offset) <= 1;
            const transform =
              offset === 0
                ? 'translateX(-50%) translateZ(40px) rotateY(0deg) scale(1)'
                : offset === -1
                  ? 'translateX(-118%) translateZ(-90px) rotateY(16deg) scale(0.88)'
                  : offset === 1
                    ? 'translateX(18%) translateZ(-90px) rotateY(-16deg) scale(0.88)'
                    : 'translateX(-50%) translateZ(-220px) scale(0.75)';

            return (
              <article
                key={feat.badge}
                className={`carousel-card-3d ${isActive ? 'is-active' : ''}`}
                style={{
                  transform,
                  opacity: visible ? (isActive ? 1 : 0.62) : 0,
                  pointerEvents: visible ? 'auto' : 'none',
                  zIndex: isActive ? 3 : 1,
                }}
                onClick={() => !isActive && setActiveIndex(idx)}
              >
                <div className="carousel-card-top">
                  <span className="badge badge-info">{feat.badge}</span>
                  <span className="carousel-metric">{feat.metric}</span>
                </div>
                <h3 className="carousel-card-title">{feat.title}</h3>
                <div className="carousel-card-subtitle">{feat.subtitle}</div>
                <p className="carousel-card-desc">{feat.desc}</p>
                <div className="carousel-card-foot">{feat.highlight}</div>
              </article>
            );
          })}
        </div>

        <div className="carousel-dots" role="tablist" aria-label="Feature slides">
          {FEATURES.map((feat, idx) => (
            <button
              key={feat.badge}
              type="button"
              role="tab"
              aria-selected={idx === activeIndex}
              aria-label={`Slide ${idx + 1}: ${feat.title}`}
              className={`carousel-dot ${idx === activeIndex ? 'active' : ''}`}
              onClick={() => setActiveIndex(idx)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

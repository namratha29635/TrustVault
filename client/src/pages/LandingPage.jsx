import { Link } from 'react-router-dom';

const PILLARS = [
  {
    tag: 'G1 · Zero Leaks',
    title: 'Private by Default',
    desc: 'Every file is stored inside MongoDB GridFS with zero static paths or public URLs. Access is verified on the server for every request.',
  },
  {
    tag: 'G2 · Instant Cut-off',
    title: 'Immediate Revocation',
    desc: 'Revoking a share invalidates document IDs, download endpoints, and identity-bound share links instantly with no-store caching.',
  },
  {
    tag: 'G3 / G4 · RBAC & Owners',
    title: 'Role & Level Boundaries',
    desc: 'Server-enforced View vs Download levels plus User, Editor, Viewer, and Admin governance boundaries.',
  },
  {
    tag: 'G5 · Tamper-Evident',
    title: 'SHA-256 Audit Chain',
    desc: 'Every login, upload, share, view, download, revoke, and denied attempt is hash-chained into an append-only audit log.',
  },
];

export default function LandingPage() {
  return (
    <div className="landing-wrap">
      <section className="hero-section">
        <div className="hero-eyebrow">Zero-Trust Confidential Document Vault</div>
        <h1 className="hero-title">
          <span className="hero-brand-mark">TrustVault</span>
          <span className="hero-subtitle-line">
            Share confidential files where the wrong person cannot reach them — and prove every
            action.
          </span>
        </h1>
        <p className="hero-desc">
          Server-enforced document permissions, instant link revocation, role-based governance, and
          a cryptographically chained audit trail.
        </p>

        <div className="hero-actions">
          <Link to="/register" className="btn btn-primary btn-lg">
            Create Account
          </Link>
          <Link to="/login" className="btn btn-secondary btn-lg">
            Sign In to Vault
          </Link>
        </div>
      </section>

      <section className="pillar-grid" aria-label="Security Guarantees">
        {PILLARS.map((item) => (
          <div key={item.tag} className="pillar-card">
            <span className="badge badge-info" style={{ marginBottom: 10 }}>
              {item.tag}
            </span>
            <h2 className="pillar-title">{item.title}</h2>
            <p className="pillar-desc">{item.desc}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

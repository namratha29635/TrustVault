import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    try {
      await logout();
      navigate('/login');
    } catch {
      navigate('/login');
    }
  }

  return (
    <header className="navbar">
      <div className="navbar-brand">
        <span>TrustVault</span>
        <span className="badge badge-info">Zero-Trust Sharing</span>
      </div>

      {user ? (
        <>
          <nav className="navbar-links">
            <NavLink to="/" end>
              My Documents
            </NavLink>
            <NavLink to="/audit">Audit Trail</NavLink>
            {user.role === 'admin' && <NavLink to="/admin">Admin Console</NavLink>}
          </nav>

          <div className="navbar-user">
            <span>
              {user.name} ({user.email})
              <span
                className={`badge ${user.role === 'admin' ? 'badge-warn' : 'badge-neutral'}`}
                style={{ marginLeft: 8 }}
              >
                {user.role === 'admin' ? 'Admin' : 'User'}
              </span>
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleLogout}>
              Log out
            </button>
          </div>
        </>
      ) : (
        <nav className="navbar-links">
          <NavLink to="/login">Log in</NavLink>
          <NavLink to="/register">Sign up</NavLink>
        </nav>
      )}
    </header>
  );
}

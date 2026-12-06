import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { ThemeToggleButton } from '../context/ThemeContext.jsx';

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
      <Link to="/" className="navbar-brand" style={{ textDecoration: 'none' }}>
        <span className="brand-shield" aria-hidden="true">
          TV
        </span>
        <span>TrustVault</span>
      </Link>

      {user ? (
        <div className="navbar-user">
          <ThemeToggleButton />
          <span>
            {user.name} ({user.email})
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleLogout}>
            Log out
          </button>
        </div>
      ) : (
        <nav className="navbar-auth-actions" aria-label="Account Actions">
          <ThemeToggleButton />
          <NavLink to="/login" className="btn btn-ghost-light">
            Log in
          </NavLink>
          <NavLink to="/register" className="btn btn-primary">
            Sign up
          </NavLink>
        </nav>
      )}
    </header>
  );
}

import { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);

  function showFlash(message, type = 'success') {
    setFlash({ message, type });
  }

  function clearFlash() {
    setFlash(null);
  }

  async function refreshUnreadCount() {
    try {
      const data = await apiRequest('/api/notifications');
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Ignore if logged out
    }
  }

  async function refreshSession() {
    try {
      const data = await apiRequest('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshSession();
  }, []);

  // Subscribe to per-user Server-Sent Events stream when authenticated
  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      return undefined;
    }

    refreshUnreadCount();

    const source = new EventSource('/api/notifications/stream', { withCredentials: true });
    source.addEventListener('notification', (event) => {
      try {
        const payload = JSON.parse(event.data);
        setUnreadCount((c) => c + 1);
        showFlash(`${payload.title}: ${payload.message}`, 'info');
      } catch {
        // Ignore malformed event
      }
    });

    return () => {
      source.close();
    };
  }, [user?.id]);

  async function login(email, password, expectedRole = 'all') {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, expectedRole }),
    });
    setUser(data.user);
    showFlash(data.message || 'Signed in successfully!', 'success');
    return data.user;
  }

  async function register(name, email, password, role = 'user', adminInviteCode = '') {
    const data = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, role, adminInviteCode }),
    });
    showFlash(
      data.message || 'Account created successfully! Please sign in to continue.',
      'success'
    );
    return data;
  }

  async function logout() {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setUnreadCount(0);
    showFlash('Signed out successfully.', 'info');
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        flash,
        unreadCount,
        showFlash,
        clearFlash,
        refreshUnreadCount,
        login,
        register,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const signingOut = useRef(false);
  const sessionCheck = useRef(null);

  useEffect(() => {
    const responseInterceptor = api.interceptors.response.use(undefined, (error) => {
      if (!signingOut.current && error.response?.status === 401 && !['/auth/login', '/auth/qr-login'].includes(error.config?.url)) {
        setSession((current) => current.user ? { status: 'guest', expired: true } : current);
      }
      return Promise.reject(error);
    });
    const controller = new AbortController();
    sessionCheck.current = controller;
    api.get('/auth/me', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setSession({ status: 'ready', user: data.data });
    }).catch((error) => {
      if (controller.signal.aborted) return;
      if (error.response?.status === 401) setSession({ status: 'guest' });
      else setSession({ status: 'error', message: errorMessage(error) });
    });
    return () => {
      controller.abort();
      api.interceptors.response.eject(responseInterceptor);
    };
  }, [attempt]);

  async function signIn(credentials, studentOnly = false) {
    const { data } = await api.post(studentOnly ? '/auth/qr-login' : '/auth/login', credentials);
    setSession({ status: 'ready', user: data.data });
    return data.data;
  }

  async function signOut(locationKey) {
    signingOut.current = true;
    try {
      await api.post('/auth/logout');
      // A route still rendering during logout must not become a new sign-in destination.
      setSession({ status: 'guest', signedOutFrom: locationKey });
    } finally {
      signingOut.current = false;
    }
  }

  function retrySession() {
    setSession({ status: 'loading' });
    setAttempt((value) => value + 1);
  }

  function updateUser(user) {
    setSession((current) => current.user?.id === user.id ? { ...current, user } : current);
  }

  function clearAfterPasswordReset() {
    sessionCheck.current?.abort();
    setSession({ status: 'guest' });
  }

  return <AuthContext.Provider value={{
    ...session, signIn, signOut, retrySession, updateUser, clearAfterPasswordReset,
  }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

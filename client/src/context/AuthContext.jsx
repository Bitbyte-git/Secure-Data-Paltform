import { createContext, useContext, useEffect, useState } from "react";
import api, { setAccessToken } from "../services/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function initAuth() {
      try {
        const refreshRes = await api.post("/auth/refresh");
        const token = refreshRes.data?.data?.accessToken;
        if (token) {
          setAccessToken(token);
          const meRes = await api.get("/auth/me");
          setUser(meRes.data?.data?.user || null);
        }
      } catch {
        setAccessToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    }
    initAuth();
  }, []);

  async function login(email, password) {
    const res = await api.post("/auth/login", { email, password });
    const loginData = res.data.data;
    setAccessToken(null);
    setUser(null);
    if (loginData.accessToken && loginData.user) {
      setAccessToken(loginData.accessToken);
      setUser(loginData.user);
    }
    return loginData;
  }

  async function startMfaSetup(challengeToken) {
    const res = await api.post(
      "/auth/mfa/setup",
      {},
      { headers: { Authorization: `Bearer ${challengeToken}` } }
    );
    return res.data.data;
  }

  async function verifyMfaSetup(challengeToken, otp) {
    const res = await api.post(
      "/auth/mfa/verify-setup",
      { otp },
      { headers: { Authorization: `Bearer ${challengeToken}` } }
    );
    const result = res.data.data;
    setAccessToken(result.accessToken);
    setUser(result.user);
    return result;
  }

  async function verifyMfaLogin(challengeToken, factor) {
    const res = await api.post("/auth/mfa/verify-login", {
      challengeToken,
      ...factor,
    });
    const result = res.data.data;
    setAccessToken(result.accessToken);
    setUser(result.user);
    return result;
  }

  async function logout() {
    try {
      await api.post("/auth/logout");
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }

  function clearLocalSession() {
    setAccessToken(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        logout,
        clearLocalSession,
        startMfaSetup,
        verifyMfaSetup,
        verifyMfaLogin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

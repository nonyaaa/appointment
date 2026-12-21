"use client";

import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api, loginUser, logoutUser, fetchMe } from "../../lib/api";

const NAV = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/appointments", label: "Appointments" },
  { href: "/dashboard/queue", label: "Queue" },
  { href: "/dashboard/calendar", label: "Calendar" },
  { href: "/dashboard/services", label: "Services" },
  { href: "/dashboard/staff", label: "Staff" },
  { href: "/dashboard/branches", label: "Branches" },
  { href: "/dashboard/schedules", label: "Working hours" },
  { href: "/dashboard/business", label: "Business profile" },
  { href: "/dashboard/onboarding", label: "Onboarding" },
  { href: "/dashboard/settings", label: "Settings" },
];

export const BusinessContext = createContext(null);
export function useBusiness() {
  return useContext(BusinessContext);
}

export default function DashboardLayout({ children }) {
  const pathname = usePathname();
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businesses, setBusinesses] = useState([]);
  const [businessId, setBusinessId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const me = await fetchMe();
        setUser(me);
      } catch {
        setUser(null);
      } finally {
        setAuthLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (user) loadBusinesses();
    // eslint-disable-next-line
  }, [user]);

  async function loadBusinesses() {
    try {
      const res = await api.get("/businesses");
      const list = res.businesses || [];
      setBusinesses(list);
      if (list.length === 1) setBusinessId(list[0].id);
      else {
        const saved = typeof window !== "undefined" ? localStorage.getItem("slotwise-business-id") : null;
        if (saved && list.some((b) => b.id === saved)) setBusinessId(saved);
      }
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    if (businessId && typeof window !== "undefined") {
      localStorage.setItem("slotwise-business-id", businessId);
    }
  }, [businessId]);

  async function signIn(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await loginUser(email, password);
      const me = await fetchMe();
      setUser(me);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    await logoutUser();
    setUser(null);
    setBusinesses([]);
    setBusinessId("");
  }

  if (authLoading) {
    return (
      <main className="wrap">
        <p className="muted">Loading...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="wrap">
        <h1>Staff sign in</h1>
        <form className="panel" onSubmit={signIn}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button className="btn" type="submit" disabled={loading}>{loading ? "Signing in..." : "Sign in"}</button>
          </div>
          <p className="muted" style={{ marginTop: 12 }}>
            No account? <a href="/register">Create one</a>
          </p>
        </form>
      </main>
    );
  }

  const selectedBusiness = businesses.find((b) => b.id === businessId);
  const ctxValue = businessId ? { businessId, business: selectedBusiness, user, businesses, setBusinessId } : null;

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <aside
        style={{
          width: 240,
          flex: "0 0 240px",
          background: "var(--surface)",
          borderRight: "1px solid var(--line)",
          padding: 16,
          position: "sticky",
          top: 0,
          height: "100vh",
          overflowY: "auto",
        }}
      >
        <div style={{ marginBottom: 16 }}>
          <Link href="/" style={{ textDecoration: "none", color: "var(--fg)", fontWeight: 700, fontSize: 18 }}>
            Slotwise
          </Link>
        </div>
        <div className="field" style={{ marginBottom: 12 }}>
          <label htmlFor="biz">Business</label>
          <select id="biz" value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
            <option value="">Select business</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
        {selectedBusiness && (
          <p className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
            {selectedBusiness.name} · {selectedBusiness.role}
            {selectedBusiness.isPublished ? " · Published" : " · Draft"}
          </p>
        )}
        <nav style={{ display: "grid", gap: 4 }}>
          {NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  textDecoration: "none",
                  color: active ? "var(--accent)" : "var(--fg)",
                  background: active ? "var(--accent-soft)" : "transparent",
                  fontWeight: active ? 600 : 400,
                  fontSize: 14,
                }}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div style={{ marginTop: 24 }}>
          <button className="btn ghost small" onClick={signOut} style={{ width: "100%" }}>Sign out</button>
        </div>
      </aside>

      <main style={{ flex: 1, minWidth: 0, padding: 24 }}>
        {error && <p className="error" role="alert">{error}</p>}
        {!businessId && businesses.length > 0 && (
          <p className="empty">Select a business to continue.</p>
        )}
        <BusinessContext.Provider value={ctxValue}>{children}</BusinessContext.Provider>
      </main>
    </div>
  );
}
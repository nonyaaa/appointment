"use client";

import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api, loginUser, logoutUser, fetchMe } from "../../lib/api";

const NAV_GROUPS = [
  {
    title: "Workspace",
    items: [
      { href: "/dashboard", label: "Overview", icon: "◫" },
      { href: "/dashboard/appointments", label: "Appointments", icon: "▤" },
      { href: "/dashboard/queue", label: "Queue", icon: "▶" },
      { href: "/dashboard/calendar", label: "Calendar", icon: "▦" },
      { href: "/dashboard/services", label: "Services", icon: "✂" },
      { href: "/dashboard/staff", label: "Staff", icon: "☺" },
    ],
  },
  {
    title: "Configuration",
    items: [
      { href: "/dashboard/branches", label: "Branches", icon: "⌂" },
      { href: "/dashboard/schedules", label: "Working hours", icon: "◷" },
      { href: "/dashboard/business", label: "Business profile", icon: "▣" },
      { href: "/dashboard/onboarding", label: "Onboarding", icon: "◎" },
      { href: "/dashboard/settings", label: "Settings", icon: "⚙" },
    ],
  },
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
  const [bizLoading, setBizLoading] = useState(false);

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
    setBizLoading(true);
    try {
      const res = await api.get("/businesses");
      const list = res.businesses || [];
      setBusinesses(list);
      if (list.length > 0) {
        const saved = typeof window !== "undefined" ? localStorage.getItem("slotwise-business-id") : null;
        const stillThere = saved && list.some((b) => b.id === saved);
        setBusinessId(stillThere ? saved : list[0].id);
      } else {
        setBusinessId("");
      }
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setBizLoading(false);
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
      try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    await logoutUser();
    setUser(null);
    try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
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
      <main className="wrap auth-wrap">
        <div className="auth-grid">
          <div className="auth-art" style={{ backgroundImage: "url(/pics/tickets.jpg)" }}>
            <div className="auth-art-text">
              <span className="badge">QfromHome workspace</span>
              <h1>Run your whole day from one place.</h1>
              <p>Appointments, walk-in queue, staff schedules and reminders — all in one dashboard.</p>
            </div>
          </div>
          <div>
            <h1>Staff sign in</h1>
            <p className="lede">Use the demo account demo@slotwise.local to explore a full workspace.</p>
            <form className="panel" onSubmit={signIn}>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input id="password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              </div>
              {error && <p className="error" role="alert">{error}</p>}
              <div className="actions">
                <button className="btn" type="submit" disabled={loading}>{loading ? "Signing in..." : "Sign in"}</button>
              </div>
              <p className="muted" style={{ marginTop: 12 }}>
                No account? <a href="/register">Create one</a>
              </p>
            </form>
          </div>
        </div>
      </main>
    );
  }

  const selectedBusiness = businesses.find((b) => b.id === businessId);
  const ctxValue = { businessId, business: selectedBusiness, user, businesses, setBusinessId, refreshBusinesses: loadBusinesses };
  const fullName = user.name || user.email || "";
  const initials = fullName
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");

  return (
    <div className="dash-shell">
      <aside className="dash-sidebar">
        <div className="dash-brand-row">
          <Link href="/dashboard" className="dash-brand">
            <span className="brand-mark" aria-hidden="true" />
            QfromHome
          </Link>
          <Link href="/" className="dash-visit" title="Open public booking site">Public site ↗</Link>
        </div>

        <div className="dash-biz">
          <label htmlFor="biz">Business</label>
          {businesses.length > 1 ? (
            <select id="biz" value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          ) : (
            <div className="dash-biz-name">{selectedBusiness?.name || "No business yet"}</div>
          )}
          {selectedBusiness && (
            <div className="dash-biz-meta">
              {selectedBusiness.role} · {selectedBusiness.isPublished ? "Published" : "Draft"}
            </div>
          )}
        </div>

        <nav className="dash-nav">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="dash-nav-group">
              <div className="dash-nav-title">{group.title}</div>
              {group.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link key={item.href} href={item.href} className={`dash-link${active ? " active" : ""}`}>
                    <span aria-hidden="true" className="dash-link-icon">{item.icon}</span>
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="dash-user">
          <div className="dash-user-row">
            <span className="avatar" aria-hidden="true">{initials || "U"}</span>
            <div style={{ minWidth: 0 }}>
              <div className="dash-user-name">{fullName}</div>
              <div className="dash-user-email">{user.email}</div>
            </div>
          </div>
          <button className="dash-signout" onClick={signOut}>Sign out</button>
        </div>
      </aside>

      <main className="dash-main">
        {error && <p className="error" role="alert">{error}</p>}
        {bizLoading ? (
          <p className="muted">Loading workspace...</p>
        ) : businesses.length === 0 && error ? (
          <section className="panel" style={{ maxWidth: 520 }}>
            <div className="panel-head"><span className="step">Workspace</span><h2>Could not load your businesses</h2></div>
            <p className="muted">Your session may have expired. Refresh to try again.</p>
            <div className="actions">
              <button className="btn" onClick={loadBusinesses}>Try again</button>
            </div>
          </section>
        ) : businesses.length === 0 ? (
          <CreateBusiness onCreated={loadBusinesses} />
        ) : businessId ? (
          <BusinessContext.Provider value={ctxValue}>{children}</BusinessContext.Provider>
        ) : (
          <p className="muted">Loading workspace...</p>
        )}
      </main>
    </div>
  );
}

function CreateBusiness({ onCreated }) {
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState({ name: "", categoryId: "", timezone: "Africa/Addis_Ababa" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/categories").then((r) => setCategories(r.categories || [])).catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const payload = { name: form.name, timezone: form.timezone };
      if (form.categoryId) payload.categoryId = form.categoryId;
      const res = await api.post("/businesses", payload);
      const created = res.business || res;
      try {
        if (created?.id) localStorage.setItem("slotwise-business-id", created.id);
      } catch {}
      await onCreated();
      window.location.href = "/dashboard/onboarding";
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="wrap" style={{ paddingBlock: 12 }}>
      <div className="page-hero" style={{ backgroundImage: "url(/pics/aurora.jpg)" }}>
        <div>
          <span className="badge">Welcome to QfromHome</span>
          <h1>Create your first business</h1>
          <p>Add one basic detail now. You can set up branches, services, staff and working hours right after.</p>
        </div>
      </div>
      <form className="panel" onSubmit={submit} style={{ maxWidth: 560 }}>
        <div className="panel-head"><span className="step">Step 1</span><h2>Business details</h2></div>
        <div className="field">
          <label htmlFor="biz-name">Business name</label>
          <input id="biz-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Aurora Beauty Studio" />
        </div>
        <div className="field">
          <label htmlFor="biz-cat">Category</label>
          <select id="biz-cat" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
            <option value="">Choose a category</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="biz-tz">Timezone</label>
          <input id="biz-tz" required value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button className="btn" type="submit" disabled={saving}>{saving ? "Creating..." : "Create business"}</button>
        </div>
      </form>
    </div>
  );
}

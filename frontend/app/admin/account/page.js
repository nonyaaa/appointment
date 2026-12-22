"use client";

import { useEffect, useState } from "react";
import { api, clearSession, fetchMe, logoutUser } from "../../../lib/api";
import Link from "next/link";

export default function AdminAccountPage() {
  const [user, setUser] = useState(null);
  const [platformAdmin, setPlatformAdmin] = useState(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const me = await fetchMe();
        setUser(me);
        setName(me.name || "");
        setPhone(me.phone || "");
        const pa = await api.get("/platform/me");
        setPlatformAdmin(pa);
      } catch {
        window.location.href = "/admin";
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function save(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const updated = await api.patch("/me", { name: name.trim() || null, phone: phone.trim() || null });
      setUser(updated);
      setName(updated.name || "");
      setPhone(updated.phone || "");
      setMessage("Profile updated.");
      try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function signOut() {
    await logoutUser();
    try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
    window.location.href = "/admin";
  }

  if (loading) {
    return (
      <main className="wrap">
        <p className="muted">Loading...</p>
      </main>
    );
  }

  if (!user || !platformAdmin) return null;

  return (
    <main className="wrap">
      <div className="page-hero" style={{ backgroundImage: "url(/pics/hospital.jpg)" }}>
        <div>
          <span className="badge">Platform administrator</span>
          <h1>{user.name || user.email}</h1>
          <p>Manage your administrator profile.</p>
        </div>
      </div>

      <div className="overview-grid">
        <form className="panel" onSubmit={save} noValidate>
          <div className="panel-head"><span className="step">Profile</span><h2>Your details</h2></div>
          <div className="field">
            <label htmlFor="admin-name">Display name</label>
            <input id="admin-name" value={name} onChange={(e) => { setName(e.target.value); setError(""); setMessage(""); }} maxLength={120} />
          </div>
          <div className="field">
            <label htmlFor="admin-phone">Phone number</label>
            <input id="admin-phone" type="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setError(""); setMessage(""); }} maxLength={32} />
          </div>
          <div className="field">
            <label htmlFor="admin-email">Email</label>
            <input id="admin-email" value={user.email} readOnly disabled />
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {message && <p className="alert success" role="status">{message}</p>}
          <div className="actions">
            <button className="btn" type="submit" disabled={saving}>{saving ? "Saving..." : "Save profile"}</button>
            <button className="btn ghost" type="button" onClick={signOut}>Sign out</button>
          </div>
        </form>

        <aside className="panel">
          <div className="panel-head"><span className="step">Admin</span><h2>Administrator status</h2></div>
          <div className="summary-row"><span className="muted">Role</span><strong>{platformAdmin.role}</strong></div>
          <div className="summary-row"><span className="muted">Permissions</span><strong>{(platformAdmin.permissions || []).join(", ")}</strong></div>
          <div className="summary-row"><span className="muted">Email verified</span><strong>{user.emailVerifiedAt ? "Yes" : "Not yet"}</strong></div>
          <div className="summary-row"><span className="muted">Member since</span><strong>{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—"}</strong></div>
          <div className="actions" style={{ marginTop: 12 }}>
            <Link className="btn ghost small" href="/admin">Back to administration</Link>
          </div>
        </aside>
      </div>
    </main>
  );
}

"use client";

import { useEffect, useState } from "react";
import { api, clearSession, fetchMe, loginUser, logoutUser } from "../../lib/api";
import { formatDateLong, formatTime } from "../../lib/api";

export default function AccountPage() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [tab, setTab] = useState("upcoming");
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState([]);
  const [rescheduleSlot, setRescheduleSlot] = useState(null);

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

  async function loadList(statusFilter) {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      params.set("page", "1");
      params.set("limit", "50");
      if (statusFilter) params.set("status", statusFilter);
      const data = await api.get(`/appointments/me?${params.toString()}`);
      setAppointments(data.appointments || []);
    } catch (e) {
      setError(e.message);
      setAppointments([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    if (tab === "upcoming") loadList("CONFIRMED");
    else if (tab === "past") loadList("COMPLETED");
    else if (tab === "cancelled") loadList("CANCELLED");
    // eslint-disable-next-line
  }, [user, tab]);

  async function signIn(e) {
    e.preventDefault();
    setAuthError("");
    setAuthSubmitting(true);
    try {
      await loginUser(email, password);
      const me = await fetchMe();
      setUser(me);
    } catch (e) {
      setAuthError(e.message);
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function signOut() {
    await logoutUser();
    clearSession();
    setUser(null);
    setAppointments([]);
  }

  async function cancelAppointment(id) {
    if (!confirm("Cancel this appointment?")) return;
    try {
      await api.post(`/appointments/me/${id}/cancel`, { reason: null });
      loadList(tab === "upcoming" ? "CONFIRMED" : tab === "past" ? "COMPLETED" : "CANCELLED");
      setSelected(null);
    } catch (e) {
      setError(e.message);
    }
  }

  async function openDetail(a) {
    setSelected(a);
    setHistory([]);
    try {
      const h = await api.get(`/appointments/me/${a.id}/history`);
      setHistory(h.history || []);
    } catch {}
  }

  if (authLoading) return <main className="wrap"><p className="muted">Loading...</p></main>;

  if (!user) {
    return (
      <main className="wrap auth-wrap">
        <div className="auth-grid">
          <div className="auth-art" style={{ backgroundImage: "url(/pics/tickets.jpg)" }}>
            <div className="auth-art-text">
              <span className="badge">My account</span>
              <h1>Your bookings, all in one place.</h1>
              <p>Sign in to see upcoming visits, past appointments and cancellations.</p>
            </div>
          </div>
          <div>
            <h1>My account</h1>
            <p className="lede">Sign in to view your appointments.</p>
            <form className="panel" onSubmit={signIn}>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input id="password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              </div>
              {authError && <p className="error" role="alert">{authError}</p>}
              <div className="actions">
                <button className="btn" type="submit" disabled={authSubmitting}>{authSubmitting ? "Signing in..." : "Sign in"}</button>
              </div>
            </form>
            <p className="muted" style={{ marginTop: 12 }}>
              Booked as a guest? Use <a href="/manage">Manage booking</a> with your code and token.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="wrap">
      <div className="page-hero" style={{ backgroundImage: "url(/pics/hospital.jpg)" }}>
        <div>
          <span className="badge">My account</span>
          <h1>Welcome, {user.name || user.email}.</h1>
          <p>Track and manage your appointments.</p>
        </div>
      </div>
      <div className="actions" style={{ justifyContent: "flex-end" }}>
        <button className="btn ghost small" onClick={signOut}>Sign out</button>
      </div>

      <nav className="actions" aria-label="Appointment tabs">
        {["upcoming", "past", "cancelled"].map((t) => (
          <button
            key={t}
            className={`btn small${tab === t ? "" : " ghost"}`}
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </nav>

      {error && <p className="error" role="alert">{error}</p>}
      {loading && <p className="muted">Loading...</p>}

      {!loading && appointments.length === 0 && <p className="empty">No appointments in this view.</p>}

      {appointments.length > 0 && (
        <section className="panel">
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>When</th><th>Service</th><th>Branch</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {appointments.map((a) => (
                  <tr key={a.id}>
                    <td>
                      {a.localStartDate}<br />
                      <span className="muted">{formatTime(a.localStartTime)}–{formatTime(a.localEndTime)}</span>
                    </td>
                    <td>{a.service?.name}</td>
                    <td>{a.branch?.name}</td>
                    <td><span className={`badge ${String(a.status).toLowerCase()}`}>{String(a.status).toLowerCase()}</span></td>
                    <td>
                      <div className="actions">
                        <button className="btn ghost small" onClick={() => openDetail(a)}>Details</button>
                        {a.status === "CONFIRMED" && (
                          <button className="btn ghost small" onClick={() => cancelAppointment(a.id)}>Cancel</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {selected && (
        <section className="panel">
          <div className="panel-head"><span className="step">Details</span><h2>Appointment details</h2></div>
          <div className="fields">
            <div><strong>Code:</strong> {selected.bookingReference}</div>
            <div><strong>Status:</strong> {selected.status}</div>
            <div><strong>When:</strong> {selected.localStartDate} {formatTime(selected.localStartTime)}–{formatTime(selected.localEndTime)}</div>
            <div><strong>Service:</strong> {selected.service?.name}</div>
            <div><strong>Branch:</strong> {selected.branch?.name}</div>
            <div><strong>Staff:</strong> {selected.staff?.name || "—"}</div>
          </div>
          {history.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <h3>History</h3>
              <ul style={{ paddingLeft: 20 }}>
                {history.map((h) => (
                  <li key={h.id} className="muted" style={{ fontSize: 13 }}>
                    {h.createdAt} — {h.event} {h.fromStatus ? `${h.fromStatus} → ` : ""}{h.toStatus}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="btn ghost small" onClick={() => setSelected(null)}>Close</button>
          </div>
        </section>
      )}
    </main>
  );
}

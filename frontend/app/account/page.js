"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Calendar from "../../components/Calendar";
import {
  api,
  clearSession,
  fetchMe,
  formatDateLong,
  formatPrice,
  formatTime,
  loginUser,
  logoutUser,
  toISODate,
} from "../../lib/api";

const TABS = [
  { key: "upcoming", label: "Upcoming" },
  { key: "past", label: "Past" },
  { key: "cancelled", label: "Cancelled" },
  { key: "queue", label: "Queue tickets" },
  { key: "profile", label: "Profile" },
];

function statusLabel(status) {
  return String(status || "").toLowerCase().replace(/_/g, " ");
}

function todayInTz(timeZone) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return toISODate(new Date());
  }
}

/** Local path to return to after sign-in. Only same-site paths are allowed. */
function nextTarget() {
  try {
    const n = new URLSearchParams(window.location.search).get("next");
    if (n && n.startsWith("/") && !n.startsWith("//")) return n;
  } catch {}
  return null;
}

export default function AccountPage() {
  const [user, setUser] = useState(null);
  const [platformAdmin, setPlatformAdmin] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [tab, setTab] = useState("upcoming");

  useEffect(() => {
    try {
      const t = new URLSearchParams(window.location.search).get("tab");
      if (TABS.some((x) => x.key === t)) setTab(t);
    } catch {}
  }, []);

  useEffect(() => {
    function onProfile() { setTab("profile"); }
    function onAccount() { setTab("upcoming"); }
    window.addEventListener("slotwise-open-profile", onProfile);
    window.addEventListener("slotwise-open-account", onAccount);
    return () => {
      window.removeEventListener("slotwise-open-profile", onProfile);
      window.removeEventListener("slotwise-open-account", onAccount);
    };
  }, []);
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);

  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState(null);
  const [rescheduleAvailability, setRescheduleAvailability] = useState({});
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [rescheduleSlot, setRescheduleSlot] = useState(null);
  const [rescheduleStaffId, setRescheduleStaffId] = useState("");
  const [rescheduleError, setRescheduleError] = useState("");
  const rescheduleReqRef = useRef(0);

  const [queueTickets, setQueueTickets] = useState([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState("");
  const queueReqRef = useRef(0);

  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileMessage, setProfileMessage] = useState("");
  const [verifyMessage, setVerifyMessage] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const me = await fetchMe();
        setUser(me);
        setProfileName(me.name || "");
        setProfilePhone(me.phone || "");
        try { setPlatformAdmin(await api.get("/platform/me")); } catch { setPlatformAdmin(null); }
        const next = nextTarget();
        if (next) {
          window.location.replace(next);
          return;
        }
      } catch {
        setUser(null);
      } finally {
        setAuthLoading(false);
      }
    })();
  }, []);

  const loadAppointments = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.get("/appointments/me?page=1&limit=100");
      setAppointments(data.appointments || []);
    } catch (e) {
      setError(e.message);
      setAppointments([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) loadAppointments();
  }, [user, loadAppointments]);

  const loadQueue = useCallback(async (silent = false) => {
    const reqId = ++queueReqRef.current;
    if (!silent) {
      setQueueLoading(true);
      setQueueError("");
    }
    try {
      const data = await api.get("/queue-tickets/mine");
      if (reqId !== queueReqRef.current) return;
      setQueueTickets(data.tickets || []);
      setQueueError("");
    } catch (e) {
      if (reqId !== queueReqRef.current) return;
      if (!silent) {
        setQueueError(e.message);
        setQueueTickets([]);
      }
    } finally {
      if (!silent && reqId === queueReqRef.current) setQueueLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user || tab !== "queue") return undefined;
    loadQueue();
    const timer = setInterval(() => loadQueue(true), 20000);
    return () => clearInterval(timer);
  }, [user, tab, loadQueue]);

  const buckets = useMemo(() => {
    const upcoming = appointments
      .filter((a) => a.status === "CONFIRMED")
      .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
    const past = appointments
      .filter((a) => a.status === "COMPLETED" || a.status === "NO_SHOW")
      .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
    const cancelled = appointments
      .filter((a) => a.status === "CANCELLED")
      .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
    return { upcoming, past, cancelled };
  }, [appointments]);

  async function signIn(e) {
    e.preventDefault();
    setAuthError("");
    setAuthSubmitting(true);
    try {
      await loginUser(email.trim(), password);
      const next = nextTarget();
      if (next) {
        window.location.replace(next);
        return;
      }
      const me = await fetchMe();
      setUser(me);
      setProfileName(me.name || "");
        setProfilePhone(me.phone || "");
      setAppointments([]);
      try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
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
    try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
    setAppointments([]);
    setQueueTickets([]);
    setSelected(null);
    setTab("upcoming");
  }

  async function cancelAppointment(id) {
    setBusyAction("cancel");
    setMessage("");
    try {
      const res = await api.post(`/appointments/me/${id}/cancel`, { reason: null });
      const updated = res.appointment || res;
      setMessage("Appointment cancelled.");
      setConfirmCancel(false);
      await loadAppointments();
      if (selected?.id === id) {
        setSelected(updated);
        setRescheduleOpen(false);
        loadHistory(id);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyAction("");
    }
  }

  async function loadHistory(id) {
    setHistoryLoading(true);
    try {
      const h = await api.get(`/appointments/me/${id}/history`);
      setHistory(h.history || []);
    } catch {
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }

  function openDetail(a) {
    setSelected(a);
    setHistory([]);
    setRescheduleOpen(false);
    setConfirmCancel(false);
    setMessage("");
    setError("");
    loadHistory(a.id);
  }

  async function loadRescheduleAvailability(appointment, restoreDate = null) {
    const reqId = ++rescheduleReqRef.current;
    setRescheduleLoading(true);
    setRescheduleError("");
    const from = todayInTz(appointment.timezone);
    const [fy, fm, fd] = from.split("-").map(Number);
    const to = toISODate(new Date(fy, fm - 1, fd + 30));
    try {
      const res = await api.get(
        `/public/businesses/${appointment.businessId}/availability?branchId=${appointment.branchId}&serviceId=${appointment.serviceId}&from=${from}&to=${to}`,
      );
      if (reqId !== rescheduleReqRef.current) return;
      const map = {};
      (res.days || []).forEach((d) => {
        map[d.date] = d;
      });
      setRescheduleAvailability(map);
      setRescheduleLoading(false);
      const firstOpen = Object.keys(map).sort().find((d) => (map[d].slots || []).length > 0) || null;
      const wanted = restoreDate && map[restoreDate]?.slots?.length ? restoreDate : firstOpen;
      setRescheduleDate(wanted);
      setRescheduleSlot(null);
      setRescheduleStaffId("");
    } catch (e) {
      if (reqId !== rescheduleReqRef.current) return;
      setRescheduleAvailability({});
      setRescheduleLoading(false);
      setRescheduleError(e.message);
    }
  }

  function openReschedule() {
    if (!selected) return;
    setRescheduleOpen(true);
    setRescheduleDate(null);
    setRescheduleSlot(null);
    setRescheduleStaffId("");
    setConfirmCancel(false);
    setRescheduleError("");
    loadRescheduleAvailability(selected);
  }

  async function submitReschedule() {
    if (!selected || !rescheduleSlot) {
      setRescheduleError("Pick a new date and time first.");
      return;
    }
    setBusyAction("reschedule");
    setRescheduleError("");
    setMessage("");
    try {
      const staffForSlot =
        rescheduleSlot.staff.find((m) => m.id === rescheduleStaffId)?.id ||
        rescheduleSlot.staff.find((m) => m.id === selected.staffId)?.id ||
        rescheduleSlot.staff[0]?.id;
      const res = await api.post(`/appointments/me/${selected.id}/reschedule`, {
        startsAt: rescheduleSlot.start,
        staffId: staffForSlot,
      });
      const updated = res.appointment || res;
      setSelected(updated);
      setRescheduleOpen(false);
      setRescheduleSlot(null);
      setMessage(`Rescheduled to ${formatDateLong(updated.localStartDate)} at ${formatTime(updated.localStartTime)}.`);
      await loadAppointments();
      loadHistory(updated.id);
    } catch (e) {
      if (e.status === 409) {
        setRescheduleError("That time is no longer available. We refreshed the open times — please pick another.");
        setRescheduleSlot(null);
        loadRescheduleAvailability(selected, rescheduleDate);
      } else {
        setRescheduleError(e.message);
      }
    } finally {
      setBusyAction("");
    }
  }

  async function saveProfile(e) {
    e.preventDefault();
    setProfileError("");
    setProfileMessage("");
    if (profileName.trim().length > 0 && profileName.trim().length < 2) {
      setProfileError("Enter at least 2 characters for your name.");
      return;
    }
    if (profilePhone.trim().length > 0 && profilePhone.trim().length < 5) {
      setProfileError("Enter a valid phone number.");
      return;
    }
    setProfileSaving(true);
    try {
      const updated = await api.patch("/me", { name: profileName.trim() || null, phone: profilePhone.trim() || null });
      setUser(updated);
      setProfileName(updated.name || "");
      setProfilePhone(updated.phone || "");
      setProfileMessage("Profile updated.");
      try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
    } catch (e) {
      setProfileError(e.message);
    } finally {
      setProfileSaving(false);
    }
  }

  async function resendVerification() {
    setVerifyMessage("");
    try {
      await api.post("/auth/email/resend", {});
      setVerifyMessage("Verification email sent. Check your inbox.");
    } catch (e) {
      setVerifyMessage(e.message);
    }
  }

  if (authLoading) {
    return (
      <main className="wrap auth-wrap">
        <div className="auth-grid" aria-busy="true">
          <span className="skeleton" style={{ minHeight: 380, borderRadius: 20 }} />
          <div style={{ display: "grid", gap: 12 }}>
            <span className="skeleton" style={{ width: "55%", height: 30 }} />
            <span className="skeleton" style={{ width: "80%", height: 16 }} />
            <span className="skeleton" style={{ width: "100%", height: 180, borderRadius: 14 }} />
          </div>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="wrap auth-wrap">
        <div className="auth-grid">
          <div className="auth-art" style={{ backgroundImage: "url(/pics/tickets.jpg)" }}>
            <div className="auth-art-text">
              <span className="badge">My account</span>
              <h1>Your bookings, all in one place.</h1>
              <p>Sign in to see upcoming visits, past appointments, cancellations and queue tickets.</p>
            </div>
          </div>
          <div>
            <h1>My account</h1>
            <p className="lede">Sign in to view and manage your appointments.</p>
            <form className="panel" onSubmit={signIn} noValidate>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  aria-invalid={Boolean(authError)}
                />
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  aria-invalid={Boolean(authError)}
                />
              </div>
              {authError && <p className="error" role="alert">{authError}</p>}
              <div className="actions">
                <button className="btn" type="submit" disabled={authSubmitting}>
                  {authSubmitting ? "Signing in..." : "Sign in"}
                </button>
                <a className="btn ghost" href="/register">Create account</a>
              </div>
            </form>
            <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>
              You need an account to book appointments, manage bookings and follow queue tickets.
              Browsing companies is open to everyone.
            </p>
          </div>
        </div>
      </main>
    );
  }

  const activeList = tab === "upcoming" ? buckets.upcoming : tab === "past" ? buckets.past : buckets.cancelled;
  const emptyCopy = {
    upcoming: "You have no upcoming appointments.",
    past: "No past appointments yet.",
    cancelled: "No cancelled appointments.",
  };

  return (
    <main className="wrap">
      <div className="page-hero" style={{ backgroundImage: "url(/pics/hospital.jpg)" }}>
        <div>
          <span className="badge">My account</span>
          <h1>Welcome, {user.name || user.email}.</h1>
          <p>Track and manage your appointments and walk-in queue tickets.</p>
        </div>
      </div>

      <div className="actions" style={{ justifyContent: "space-between" }}>
        <nav className="tab-row" aria-label="Account sections">
          {TABS.map((t) => {
            const count =
              t.key === "upcoming"
                ? buckets.upcoming.length
                : t.key === "past"
                  ? buckets.past.length
                  : t.key === "cancelled"
                    ? buckets.cancelled.length
                    : t.key === "queue"
                      ? queueTickets.filter((q) => ["WAITING", "CALLED", "SERVING"].includes(q.status)).length
                      : null;
            return (
              <button
                key={t.key}
                type="button"
                className={`btn small${tab === t.key ? "" : " ghost"}`}
                onClick={() => { setTab(t.key); setMessage(""); setError(""); }}
                aria-pressed={tab === t.key}
              >
                {t.label}{count !== null && count > 0 ? ` (${count})` : ""}
              </button>
            );
          })}
        </nav>
        <div className="actions">
          <a className="btn small" href="/">Book appointment</a>
          <button className="btn ghost small" type="button" onClick={signOut}>Sign out</button>
        </div>
      </div>

      {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" className="btn ghost small" onClick={() => tab === "queue" ? loadQueue() : loadAppointments()}>Try again</button></div>}
      {message && <p className="alert success" role="status">{message}</p>}

      {(tab === "upcoming" || tab === "past" || tab === "cancelled") && (
        <>
          {loading && (
            <section className="panel" aria-busy="true">
              <div style={{ display: "grid", gap: 10 }}>
                {[1, 2, 3].map((i) => (
                  <span key={i} className="skeleton" style={{ height: 52, borderRadius: 10 }} />
                ))}
              </div>
            </section>
          )}
          {!loading && activeList.length === 0 && (
            <div className="empty-state panel">
              <strong>{emptyCopy[tab]}</strong>
              <p className="muted">
                {tab === "upcoming"
                  ? "Find a company and book a service in a few steps."
                  : "Appointments you finish or cancel will show up here."}
              </p>
              {tab === "upcoming" && <a className="btn small" href="/">Browse companies</a>}
            </div>
          )}
          {!loading && activeList.length > 0 && (
            <section className="panel">
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>When</th><th>Service</th><th>Branch</th><th>Staff</th><th>Price</th><th>Status</th><th></th></tr>
                  </thead>
                  <tbody>
                    {activeList.map((a) => (
                      <tr key={a.id}>
                        <td>
                          {formatDateLong(a.localStartDate)}<br />
                          <span className="muted">{formatTime(a.localStartTime)}–{formatTime(a.localEndTime)}</span>
                        </td>
                        <td>{a.service?.name}</td>
                        <td>{a.branch?.name}</td>
                        <td>{a.staff?.name || "—"}</td>
                        <td>{formatPrice(a.service?.priceAmount)}</td>
                        <td><span className={`badge ${statusLabel(a.status).replace(" ", "_")}`}>{statusLabel(a.status)}</span></td>
                        <td>
                          <div className="actions">
                            <button className="btn ghost small" type="button" onClick={() => openDetail(a)}>Details</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!loading && appointments.length >= 100 && (
                <p className="muted" style={{ fontSize: 12 }}>Showing your 100 most recent appointments.</p>
              )}
            </section>
          )}
        </>
      )}

      {tab === "queue" && (
        <>
          <div className="actions" style={{ justifyContent: "space-between" }}>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Walk-in queue tickets that staff created with <strong>{user.email}</strong>. Only your own tickets are shown.
            </p>
            <button className="btn ghost small" type="button" onClick={() => loadQueue()} disabled={queueLoading}>
              {queueLoading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          {queueError && (
            <div className="alert error" role="alert">
              <span>{queueError}</span>
              <button type="button" className="btn ghost small" onClick={() => loadQueue()}>Try again</button>
            </div>
          )}
          {queueLoading && queueTickets.length === 0 && (
            <section className="panel" aria-busy="true">
              <div style={{ display: "grid", gap: 10 }}>
                {[1, 2].map((i) => <span key={i} className="skeleton" style={{ height: 90, borderRadius: 12 }} />)}
              </div>
            </section>
          )}
          {!queueLoading && !queueError && queueTickets.length === 0 && (
            <div className="empty-state panel">
              <strong>No queue tickets yet</strong>
              <p className="muted">
                When staff add you to a walk-in queue with this email, your ticket number, position and estimated wait
                appear here. This page refreshes by itself.
              </p>
              <p className="muted" style={{ fontSize: 12 }}>
                Sign in with the email you gave the business. Your tickets then appear here.
              </p>
            </div>
          )}
          {queueTickets.length > 0 && (
            <div className="account-queue-list">
              {queueTickets.map((q) => {
                const active = ["WAITING", "CALLED", "SERVING"].includes(q.status);
                return (
                  <article key={q.id} className={`account-queue-card${active ? " active" : ""}`}>
                    <div className="account-queue-main">
                      <div className="ticket-stub" style={{ padding: "10px 12px", minWidth: 86 }}>
                        <span className="ticket-stub-label">Ticket</span>
                        <span className="ticket-stub-number" style={{ fontSize: 34 }}>#{q.ticketNumber}</span>
                      </div>
                      <div style={{ display: "grid", gap: 3 }}>
                        <strong>{q.business?.name || "Queue ticket"}</strong>
                        <span className="muted" style={{ fontSize: 13 }}>
                          {q.branch?.name || ""}{q.service?.name ? ` · ${q.service.name}` : " · Walk-in"}
                        </span>
                        <span style={{ fontSize: 13 }}>
                          <span className={`badge ${statusLabel(q.status).replace(" ", "_")}`}>{statusLabel(q.status)}</span>
                          {q.status === "WAITING" && q.position ? ` · Position ${q.position}` : ""}
                        </span>
                        {q.status === "WAITING" && q.estimatedWaitMinutes != null && (
                          <span className="muted" style={{ fontSize: 12 }}>
                            Estimated wait: ~{q.estimatedWaitMinutes} min (estimate)
                          </span>
                        )}
                        {q.status === "CALLED" && (
                          <span style={{ fontSize: 13, color: "var(--accent)", fontWeight: 600 }}>It is your turn — please go to the desk.</span>
                        )}
                        {q.status === "SERVING" && (
                          <span style={{ fontSize: 13, color: "var(--ok)", fontWeight: 600 }}>You are being served now.</span>
                        )}
                        <span className="muted" style={{ fontSize: 11 }}>
                          Created {new Date(q.createdAt).toLocaleString()}
                        </span>
                      </div>
                    </div>
                    <div className="actions" style={{ marginTop: 8 }}>
                      <a className="btn ghost small" href={`/queue/T-${q.ticketNumber}`}>Open tracker</a>
                    </div>
                  </article>
                );
              })}
              <p className="muted estimate-note">
                Estimated waiting time is an estimate only, not a guarantee. It uses the customers ahead of you and the
                duration of their services.
              </p>
            </div>
          )}
        </>
      )}

      {tab === "profile" && (
        <div className="overview-grid">
          {platformAdmin && (
            <section className="panel" style={{ gridColumn: "1 / -1" }}>
              <div className="panel-head"><span className="step">Admin</span><h2>Platform administrator</h2></div>
              <div className="summary-row"><span className="muted">Role</span><strong>{platformAdmin.role}</strong></div>
              <div className="summary-row"><span className="muted">Permissions</span><strong>{(platformAdmin.permissions || []).join(", ")}</strong></div>
            </section>
          )}
          <form className="panel" onSubmit={saveProfile} noValidate>
            <div className="panel-head"><span className="step">Profile</span><h2>Your details</h2></div>
            <div className="field">
              <label htmlFor="profile-name">Display name</label>
              <input
                id="profile-name"
                value={profileName}
                onChange={(e) => { setProfileName(e.target.value); setProfileError(""); setProfileMessage(""); }}
                autoComplete="name"
                maxLength={120}
                aria-invalid={Boolean(profileError)}
              />
              <span className="muted" style={{ fontSize: 12 }}>Used on booking confirmations and reminders.</span>
            </div>
            <div className="field">
              <label htmlFor="profile-phone">Phone number</label>
              <input
                id="profile-phone"
                type="tel"
                value={profilePhone}
                onChange={(e) => { setProfilePhone(e.target.value); setProfileError(""); setProfileMessage(""); }}
                autoComplete="tel"
                maxLength={32}
              />
              <span className="muted" style={{ fontSize: 12 }}>Used for reminders and bookings.</span>
            </div>
            <div className="field">
              <label htmlFor="profile-email">Email</label>
              <input id="profile-email" value={user.email} readOnly disabled />
              <span className="muted" style={{ fontSize: 12 }}>
                Email cannot be changed here. It is used to match bookings and queue tickets.
              </span>
            </div>
            {profileError && <p className="error" role="alert">{profileError}</p>}
            {profileMessage && <p className="alert success" role="status">{profileMessage}</p>}
            <div className="actions">
              <button className="btn" type="submit" disabled={profileSaving}>
                {profileSaving ? "Saving..." : "Save profile"}
              </button>
            </div>
          </form>
          <aside className="panel">
            <div className="panel-head"><span className="step">Account</span><h2>Account status</h2></div>
            <div className="summary-row"><span className="muted">Email</span><strong>{user.email}</strong></div>
            <div className="summary-row"><span className="muted">Phone</span><strong>{user.phone || "—"}</strong></div>
            <div className="summary-row">
              <span className="muted">Email verified</span>
              <strong>{user.emailVerifiedAt ? "Yes" : "Not yet"}</strong>
            </div>
            <div className="summary-row">
              <span className="muted">Member since</span>
              <strong>{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "—"}</strong>
            </div>
            {!user.emailVerifiedAt && (
              <>
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                  Check your inbox for the verification link, or request a new one.
                </p>
                <div className="actions">
                  <button className="btn ghost small" type="button" onClick={resendVerification}>Resend verification email</button>
                </div>
                {verifyMessage && <p className="muted" role="status" style={{ fontSize: 12 }}>{verifyMessage}</p>}
              </>
            )}
          </aside>
        </div>
      )}

      {selected && (tab === "upcoming" || tab === "past" || tab === "cancelled") && (
        <section className="panel appointment-detail-panel">
          <div className="panel-head">
            <span className="step">Details</span>
            <h2>Appointment {selected.bookingReference}</h2>
            <span className={`badge ${statusLabel(selected.status).replace(" ", "_")}`}>{statusLabel(selected.status)}</span>
          </div>
          <div className="ticket-detail-grid">
            <div><span className="ticket-card-label">When</span><strong>{formatDateLong(selected.localStartDate)}, {formatTime(selected.localStartTime)}–{formatTime(selected.localEndTime)}</strong></div>
            <div><span className="ticket-card-label">Service</span><strong>{selected.service?.name}{selected.service?.durationMinutes ? ` · ${selected.service.durationMinutes} min` : ""}</strong></div>
            <div><span className="ticket-card-label">Price</span><strong>{formatPrice(selected.service?.priceAmount)}</strong></div>
            <div><span className="ticket-card-label">Branch</span><strong>{selected.branch?.name}</strong></div>
            <div><span className="ticket-card-label">Staff</span><strong>{selected.staff?.name || "Any available staff"}</strong></div>
            <div><span className="ticket-card-label">Booked for</span><strong>{selected.customer?.name || user.name || "—"}{selected.customer?.email ? ` · ${selected.customer.email}` : ""}</strong></div>
            {selected.customer?.phone && <div><span className="ticket-card-label">Phone</span><strong>{selected.customer.phone}</strong></div>}
            <div><span className="ticket-card-label">Booking code</span><strong>{selected.bookingReference}</strong></div>
            <div><span className="ticket-card-label">Booked on</span><strong>{selected.createdAt ? new Date(selected.createdAt).toLocaleString() : "—"}</strong></div>
            {selected.customer?.notes && <div><span className="ticket-card-label">Notes</span><strong>{selected.customer.notes}</strong></div>}
            {selected.cancellationReason && <div><span className="ticket-card-label">Cancellation reason</span><strong>{selected.cancellationReason}</strong></div>}
          </div>

          {selected.status === "CONFIRMED" && (
            <div className="actions">
              <button className="btn small" type="button" onClick={() => (rescheduleOpen ? setRescheduleOpen(false) : openReschedule())} disabled={busyAction === "reschedule"}>
                {rescheduleOpen ? "Close reschedule" : "Reschedule"}
              </button>
              {!confirmCancel ? (
                <button className="btn ghost small" type="button" onClick={() => setConfirmCancel(true)}>Cancel appointment</button>
              ) : (
                <span className="inline-confirm">
                  <span>Cancel this appointment?</span>
                  <button className="btn small" type="button" onClick={() => cancelAppointment(selected.id)} disabled={busyAction === "cancel"}>
                    {busyAction === "cancel" ? "Cancelling..." : "Yes, cancel"}
                  </button>
                  <button className="btn ghost small" type="button" onClick={() => setConfirmCancel(false)}>Keep it</button>
                </span>
              )}
            </div>
          )}

          {rescheduleOpen && selected.status === "CONFIRMED" && (
            <div className="reschedule-box">
              <h3 style={{ fontSize: 16 }}>Pick a new date and time</h3>
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                Some businesses do not allow changes close to the start time.
              </p>
              {rescheduleError && <p className="error" role="alert">{rescheduleError}</p>}
              <div className="booking-calendar-row">
                <Calendar
                  selected={rescheduleDate}
                  onSelect={(iso) => { setRescheduleDate(iso); setRescheduleSlot(null); setRescheduleStaffId(""); setRescheduleError(""); }}
                  availableDays={
                    rescheduleLoading
                      ? null
                      : Object.fromEntries(
                          Object.values(rescheduleAvailability).map((d) => [d.date, (d.slots || []).length]),
                        )
                  }
                  loading={rescheduleLoading}
                />
                <div className="booking-times">
                  {rescheduleLoading && <p className="muted">Checking open times...</p>}
                  {!rescheduleLoading && !rescheduleDate && (
                    <p className="empty">No open days in the next 30 days. Please contact the business.</p>
                  )}
                  {!rescheduleLoading && rescheduleDate && (() => {
                    const day = rescheduleAvailability[rescheduleDate];
                    const slots = (day?.slots || []).map((s) => ({
                      start: s.start,
                      time: s.localStart,
                      staff: s.staff || [],
                    }));
                    return (
                      <>
                        <div className="times-head">
                          <strong>{formatDateLong(rescheduleDate)}</strong>
                          <span className="muted" style={{ fontSize: 13 }}>{slots.length ? `${slots.length} open times` : ""}</span>
                        </div>
                        {slots.length === 0 && (
                          <p className="empty">
                            {day?.holidayName ? `Closed for ${day.holidayName}.` : "No open times on this day. Pick another day."}
                          </p>
                        )}
                        {slots.length > 0 && (
                          <div className="slots" role="group" aria-label="New time">
                            {slots.map((s) => (
                              <button
                                key={s.start}
                                type="button"
                                className="slot"
                                aria-pressed={rescheduleSlot?.start === s.start}
                                onClick={() => {
                                  setRescheduleSlot(s);
                                  setRescheduleError("");
                                  const preferred = s.staff.find((m) => m.id === selected.staffId) || s.staff[0];
                                  setRescheduleStaffId(preferred?.id || "");
                                }}
                              >
                                {formatTime(s.time)}
                              </button>
                            ))}
                          </div>
                        )}
                        {rescheduleSlot && rescheduleSlot.staff.length > 1 && (
                          <div className="field" style={{ marginTop: 12 }}>
                            <label htmlFor="reschedule-staff">Staff member</label>
                            <select
                              id="reschedule-staff"
                              value={rescheduleStaffId}
                              onChange={(e) => setRescheduleStaffId(e.target.value)}
                            >
                              {rescheduleSlot.staff.map((m) => (
                                <option key={m.id} value={m.id}>{m.name}</option>
                              ))}
                            </select>
                          </div>
                        )}
                        {rescheduleSlot && rescheduleSlot.staff.length === 1 && (
                          <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>With {rescheduleSlot.staff[0].name}</p>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
              <div className="actions">
                <button className="btn" type="button" onClick={submitReschedule} disabled={!rescheduleSlot || busyAction === "reschedule"}>
                  {busyAction === "reschedule" ? "Rescheduling..." : "Confirm new time"}
                </button>
                <button className="btn ghost" type="button" onClick={() => setRescheduleOpen(false)}>Close</button>
              </div>
            </div>
          )}

          <div>
            <h3 style={{ fontSize: 15, marginBottom: 8 }}>Booking history</h3>
            {historyLoading && <p className="muted" style={{ fontSize: 13 }}>Loading history...</p>}
            {!historyLoading && history.length === 0 && <p className="muted" style={{ fontSize: 13 }}>No history entries.</p>}
            {!historyLoading && history.length > 0 && (
              <ol className="timeline">
                {history.map((h) => (
                  <li key={h.id}>
                    <span className="timeline-dot" aria-hidden="true" />
                    <div>
                      <strong>{String(h.event).toLowerCase().replace(/_/g, " ")}</strong>
                      <span className="muted"> · {new Date(h.createdAt).toLocaleString()}</span>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {h.fromStatus ? `${statusLabel(h.fromStatus)} → ` : ""}{statusLabel(h.toStatus)} · by {statusLabel(h.actorType)}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="actions">
            <button className="btn ghost small" type="button" onClick={() => { setSelected(null); setRescheduleOpen(false); setConfirmCancel(false); }}>Close details</button>
          </div>
        </section>
      )}
    </main>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "./layout";
import { api } from "../../lib/api";
import { businessImage, IMAGES } from "../../lib/images";

export default function OverviewPage() {
  const { businessId, business, user } = useBusiness() || {};
  const [stats, setStats] = useState(null);
  const [branches, setBranches] = useState([]);
  const [queue, setQueue] = useState(null);
  const [todayList, setTodayList] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!businessId) return;
    setLoading(true);
    setError("");
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    const todayParams = new URLSearchParams();
    todayParams.set("from", startOfDay.toISOString());
    todayParams.set("to", endOfDay.toISOString());
    todayParams.set("limit", "20");

    Promise.all([
      api.get(`/businesses/${businessId}/appointments/stats`),
      api.get(`/businesses/${businessId}/branches`).catch(() => ({ branches: [] })),
      api.get(`/businesses/${businessId}/appointments?${todayParams.toString()}`).catch(() => ({ appointments: [] })),
    ])
      .then(async ([s, b, t]) => {
        setStats(s);
        const branchList = b.branches || [];
        setBranches(branchList);
        setTodayList((t.appointments || []).slice().sort((a, z) => String(a.startsAt).localeCompare(String(z.startsAt))));
        const firstBranch = branchList.find((x) => x.isActive) || branchList[0];
        if (firstBranch) {
          try {
            const ov = await api.get(`/businesses/${businessId}/queue/overview?branchId=${firstBranch.id}`);
            setQueue({ ...ov, branchName: firstBranch.name });
          } catch {
            setQueue(null);
          }
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [businessId]);

  if (!businessId) return <p className="muted">Loading workspace...</p>;

  const firstName = (user?.name || "there").split(" ")[0];
  const cover = businessImage(business?.name, business?.categoryName);
  const serving = queue?.serving || [];
  const waiting = queue?.waiting || [];
  const current = serving.find((t) => t.status === "SERVING") || serving[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const cards = stats
    ? [
        { label: "Today", value: stats.today, tone: "blue", note: "Appointments today" },
        { label: "Upcoming", value: stats.upcoming, tone: "teal", note: "Still to come" },
        { label: "Confirmed", value: stats.confirmed, tone: "green", note: "All confirmed" },
        { label: "Completed", value: stats.completed, tone: "violet", note: "Finished visits" },
        { label: "Cancelled", value: stats.cancelled, tone: "red", note: "Cancelled bookings" },
        { label: "No-show", value: stats.noShow, tone: "amber", note: "Missed visits" },
        { label: "Total", value: stats.total, tone: "slate", note: "All appointments" },
      ]
    : [];

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div className="page-hero" style={{ backgroundImage: `url(${cover})` }}>
        <div className="page-hero-content">
          <span className="badge">{business?.isPublished ? "Published" : "Draft"}</span>
          <h1>{greeting}, {firstName}</h1>
          <p>
            {business?.name} · {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            {stats ? ` · ${stats.today} appointment${stats.today === 1 ? "" : "s"} today · ${waiting.length} in queue` : ""}
          </p>
          <div className="actions" style={{ marginTop: 12 }}>
            <a className="btn light" href="/">+ New booking page</a>
            <a className="btn ghost-light" href="/dashboard/queue">Open queue</a>
          </div>
        </div>
      </div>

      {loading && <p className="muted">Loading stats...</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {stats && (
        <>
          <div className="stat-grid">
            {cards.map((c) => (
              <div key={c.label} className={`stat-card tone-${c.tone}`}>
                <div className="stat-dot" aria-hidden="true" />
                <div className="stat-label">{c.label}</div>
                <div className="stat-value">{c.value}</div>
                <div className="stat-note">{c.note}</div>
              </div>
            ))}
          </div>

          <div className="overview-grid">
            <section className="panel">
              <div className="panel-head">
                <span className="step">Today</span>
                <h2>Today&apos;s schedule</h2>
                <a href="/dashboard/appointments" className="panel-link">Open appointments →</a>
              </div>
              {todayList.length === 0 && <p className="empty">No appointments scheduled for today.</p>}
              {todayList.length > 0 && (
                <div className="schedule-list">
                  {todayList.map((a) => (
                    <div key={a.id} className="schedule-row">
                      <div className="schedule-time">{a.localStartTime}</div>
                      <div className={`schedule-bar status-${String(a.status).toLowerCase()}`}>
                        <div>
                          <strong>{a.service?.name || a.serviceName}</strong>
                          <div className="muted">{a.customer?.name} · {a.staff?.name}</div>
                        </div>
                        <span className={`badge ${String(a.status).toLowerCase()}`}>{String(a.status).toLowerCase()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
              <section className="panel queue-snapshot">
                <div className="panel-head">
                  <span className="step">Queue</span>
                  <h2>Live queue · {queue?.branchName || "Branch"}</h2>
                </div>
                <div className="queue-display" style={{ backgroundImage: `url(${IMAGES.hospitalChina})` }}>
                  <div className="queue-display-inner">
                    <span className="queue-display-label">Now serving</span>
                    <span className="queue-display-number">
                      {current ? `#${current.ticketNumber}` : "—"}
                    </span>
                    <span className="queue-display-sub">
                      {current
                        ? `${current.customerName || "Walk-in"}${current.service?.name ? ` · ${current.service.name}` : ""}`
                        : "No one being served"}
                    </span>
                  </div>
                </div>
                <div className="queue-stats">
                  <div><strong>{waiting.length}</strong><span className="muted">Waiting</span></div>
                  <div><strong>{serving.length}</strong><span className="muted">Serving</span></div>
                  <a className="btn ghost small" href="/dashboard/queue">Manage queue</a>
                </div>
              </section>
            </div>
          </div>

          <section className="panel">
            <div className="panel-head">
              <span className="step">Trend</span>
              <h2>Appointments (last 14 days)</h2>
            </div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 120 }}>
              {stats.trends.map((t) => {
                const max = Math.max(1, ...stats.trends.map((x) => x.count));
                const h = (t.count / max) * 100;
                return (
                  <div key={t.date} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                    <div style={{ width: "100%", height: `${h}%`, minHeight: t.count ? 4 : 0, background: "var(--accent)", borderRadius: 4 }} />
                    <span className="muted" style={{ fontSize: 9 }}>{t.date.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="overview-grid">
            <section className="panel">
              <div className="panel-head">
                <span className="step">Recent</span>
                <h2>Recent bookings</h2>
              </div>
              {stats.recentBookings.length === 0 && <p className="empty">No bookings yet.</p>}
              {stats.recentBookings.length > 0 && (
                <div className="booking-list">
                  {stats.recentBookings.map((r) => (
                    <div key={r.id} className="booking-row">
                      <span className="avatar" aria-hidden="true">{(r.customer?.name || "G")[0].toUpperCase()}</span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong>{r.customer?.name || "Guest"}</strong>
                        <div className="muted" style={{ fontSize: 12 }}>{r.service?.name} · {r.localStartDate} {r.localStartTime}</div>
                      </div>
                      <span className={`badge ${r.status.toLowerCase()}`}>{r.status.toLowerCase()}</span>
                      <span className="muted" style={{ fontSize: 12 }}>{r.bookingReference}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <span className="step">Quick actions</span>
                <h2>Jump back in</h2>
              </div>
              <div className="quick-grid">
                <a className="quick-card" href="/dashboard/appointments">
                  <span className="quick-img" style={{ backgroundImage: `url(${IMAGES.tickets})` }} />
                  <span><strong>Appointments</strong><span className="muted">View and manage bookings</span></span>
                </a>
                <a className="quick-card" href="/dashboard/queue">
                  <span className="quick-img" style={{ backgroundImage: `url(${IMAGES.patientQueue})` }} />
                  <span><strong>Queue</strong><span className="muted">Call and serve walk-ins</span></span>
                </a>
                <a className="quick-card" href="/dashboard/services">
                  <span className="quick-img" style={{ backgroundImage: `url(${IMAGES.choosingPad})` }} />
                  <span><strong>Services</strong><span className="muted">Edit services and prices</span></span>
                </a>
                <a className="quick-card" href="/dashboard/settings">
                  <span className="quick-img" style={{ backgroundImage: `url(${IMAGES.aurora})` }} />
                  <span><strong>Settings</strong><span className="muted">Reminders and notifications</span></span>
                </a>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

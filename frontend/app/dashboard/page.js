"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "./layout";
import { api } from "../../lib/api";

export default function OverviewPage() {
  const { businessId, business } = useBusiness() || {};
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!businessId) return;
    setLoading(true);
    api
      .get(`/businesses/${businessId}/appointments/stats`)
      .then((r) => setStats(r))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [businessId]);

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div>
        <h1>Overview</h1>
        <p className="lede">{business?.name} · {business?.isPublished ? "Published" : "Draft"}</p>
      </div>

      {loading && <p className="muted">Loading stats...</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {stats && (
        <>
          <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
            {[
              { label: "Today", value: stats.today },
              { label: "Upcoming", value: stats.upcoming },
              { label: "Confirmed", value: stats.confirmed },
              { label: "Completed", value: stats.completed },
              { label: "Cancelled", value: stats.cancelled },
              { label: "No-show", value: stats.noShow },
              { label: "Total", value: stats.total },
            ].map((c) => (
              <div key={c.label} className="panel" style={{ padding: 16 }}>
                <div className="muted" style={{ fontSize: 12, textTransform: "uppercase" }}>{c.label}</div>
                <div style={{ fontSize: 28, fontWeight: 700, fontFamily: "var(--font-display)" }}>{c.value}</div>
              </div>
            ))}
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

          <section className="panel">
            <div className="panel-head">
              <span className="step">Recent</span>
              <h2>Recent bookings</h2>
            </div>
            {stats.recentBookings.length === 0 && <p className="empty">No bookings yet.</p>}
            {stats.recentBookings.length > 0 && (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Client</th>
                      <th>Service</th>
                      <th>Status</th>
                      <th>Code</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.recentBookings.map((r) => (
                      <tr key={r.id}>
                        <td>{r.localStartDate} {r.localStartTime}</td>
                        <td>{r.customer?.name}</td>
                        <td>{r.service?.name}</td>
                        <td><span className={`badge ${r.status.toLowerCase()}`}>{r.status.toLowerCase()}</span></td>
                        <td>{r.bookingReference}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <span className="step">Quick actions</span>
              <h2>Quick actions</h2>
            </div>
            <div className="actions">
              <a className="btn small" href="/dashboard/appointments">View appointments</a>
              <a className="btn ghost small" href="/dashboard/services">Manage services</a>
              <a className="btn ghost small" href="/dashboard/staff">Manage staff</a>
              <a className="btn ghost small" href="/dashboard/branches">Manage branches</a>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
"use client";

import { useEffect, useState } from "react";
import { api, formatDateLong, formatTime } from "../../lib/api";

export default function AdminPage() {
  const [token, setToken] = useState("");
  const [input, setInput] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatusFilter] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [services, setServices] = useState([]);
  const [rows, setRows] = useState(null);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("slotwise-admin-token");
      if (saved) setToken(saved);
    } catch {}
    api.get("/api/services").then(setServices).catch(() => {});
  }, []);

  async function load(t = token, d = date, st = status, sid = serviceId) {
    if (!t) return;
    try {
      const params = new URLSearchParams();
      if (d) params.set("date", d);
      if (st) params.set("status", st);
      if (sid) params.set("serviceId", sid);
      const query = params.toString() ? `?${params.toString()}` : "";
      const data = await api.get(`/api/admin/appointments${query}`, { "x-admin-token": t });
      setRows(data);
      const statsQuery = d ? `?date=${d}` : "";
      const s = await api.get(`/api/admin/stats${statsQuery}`, { "x-admin-token": t });
      setStats(s);
      setError("");
    } catch (e) {
      setRows(null);
      setError(e.message);
      if (e.status === 401) {
        setToken("");
        try { sessionStorage.removeItem("slotwise-admin-token"); } catch {}
      }
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, date, status, serviceId]);

  function signIn(e) {
    e.preventDefault();
    try { sessionStorage.setItem("slotwise-admin-token", input); } catch {}
    setToken(input);
  }

  async function setStatus(id, newStatus) {
    try {
      await api.patch(`/api/admin/appointments/${id}`, { status: newStatus }, { "x-admin-token": token });
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  if (!token) {
    return (
      <main className="wrap">
        <h1>Staff sign in</h1>
        <form className="panel" onSubmit={signIn}>
          <div className="field">
            <label htmlFor="token">Admin token</label>
            <input id="token" type="password" required value={input} onChange={(e) => setInput(e.target.value)} />
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button className="btn" type="submit">Sign in</button>
          </div>
        </form>
      </main>
    );
  }

  return (
    <main className="wrap">
      <div className="actions" style={{ justifyContent: "space-between" }}>
        <h1>Appointments</h1>
        <div className="actions">
          <div className="field">
            <label htmlFor="filter">Day</label>
            <input id="filter" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="statusFilter">Status</label>
            <select id="statusFilter" value={status} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All</option>
              <option value="confirmed">Confirmed</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="serviceFilter">Service</label>
            <select id="serviceFilter" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">All</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          {date && (
            <button className="btn ghost small" onClick={() => setDate("")}>Show upcoming</button>
          )}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      {stats && (
        <section className="panel" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", display: "grid" }}>
          <div><span className="muted">Confirmed</span><div style={{ fontSize: 24, fontWeight: 700 }}>{stats.confirmed}</div></div>
          <div><span className="muted">Completed</span><div style={{ fontSize: 24, fontWeight: 700 }}>{stats.completed}</div></div>
          <div><span className="muted">Cancelled</span><div style={{ fontSize: 24, fontWeight: 700 }}>{stats.cancelled}</div></div>
          <div><span className="muted">Total</span><div style={{ fontSize: 24, fontWeight: 700 }}>{stats.total}</div></div>
          <div><span className="muted">Upcoming (all)</span><div style={{ fontSize: 24, fontWeight: 700 }}>{stats.upcoming}</div></div>
          <div><span className="muted">Revenue (day)</span><div style={{ fontSize: 24, fontWeight: 700 }}>${(stats.revenueCents / 100).toFixed(0)}</div></div>
        </section>
      )}

      <section className="panel">
        {rows && rows.length === 0 && <p className="empty">No appointments for this view.</p>}
        {rows && rows.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Client</th>
                  <th>Service</th>
                  <th>Party</th>
                  <th>Code</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {formatDateLong(r.date)}
                      <br />
                      <span className="muted">
                        {formatTime(r.startTime)} to {formatTime(r.endTime)}
                      </span>
                    </td>
                    <td>
                      {r.name}
                      <br />
                      <span className="muted">{r.email}{r.phone ? ` · ${r.phone}` : ""}</span>
                    </td>
                    <td>{r.service}</td>
                    <td>{r.partySize}</td>
                    <td>{r.code}</td>
                    <td><span className={`badge ${r.status}`}>{r.status}</span></td>
                    <td>
                      {r.status === "confirmed" && (
                        <div className="actions">
                          <button className="btn ghost small" onClick={() => setStatus(r.id, "completed")}>
                            Complete
                          </button>
                          <button className="btn ghost small" onClick={() => setStatus(r.id, "cancelled")}>
                            Cancel
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

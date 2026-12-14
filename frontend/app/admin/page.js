"use client";

import { useEffect, useState } from "react";
import { api, formatDateLong, formatTime } from "../../lib/api";

export default function AdminPage() {
  const [token, setToken] = useState("");
  const [input, setInput] = useState("");
  const [date, setDate] = useState("");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("slotwise-admin-token");
      if (saved) setToken(saved);
    } catch {}
  }, []);

  async function load(t = token, d = date) {
    if (!t) return;
    try {
      const query = d ? `?date=${d}` : "";
      const data = await api.get(`/api/admin/appointments${query}`, { "x-admin-token": t });
      setRows(data);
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
  }, [token, date]);

  function signIn(e) {
    e.preventDefault();
    try { sessionStorage.setItem("slotwise-admin-token", input); } catch {}
    setToken(input);
  }

  async function setStatus(id, status) {
    try {
      await api.patch(`/api/admin/appointments/${id}`, { status }, { "x-admin-token": token });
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
          {date && (
            <button className="btn ghost small" onClick={() => setDate("")}>
              Show upcoming
            </button>
          )}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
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

"use client";

import { useEffect, useState } from "react";
import { api, formatDateLong, formatTime, loginUser, logoutUser, fetchMe } from "../../lib/api";

export default function AdminPage() {
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businesses, setBusinesses] = useState([]);
  const [businessId, setBusinessId] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatusFilter] = useState("");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadBusinesses() {
    try {
      const res = await api.get("/businesses");
      setBusinesses(res.businesses || []);
      if ((res.businesses || []).length === 1) setBusinessId(res.businesses[0].id);
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadAppointments(bid = businessId, d = date, st = status) {
    if (!bid) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (d) params.set("from", new Date(d).toISOString());
      if (st) params.set("status", st);
      const query = params.toString() ? `?${params.toString()}` : "";
      const data = await api.get(`/businesses/${bid}/appointments${query}`);
      setRows(data.appointments || []);
      setError("");
    } catch (e) {
      setRows(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (user) loadBusinesses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (user && businessId) loadAppointments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, businessId, date, status]);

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
    setRows(null);
  }

  async function setStatus(id, newStatus) {
    try {
      await api.patch(`/businesses/${businessId}/appointments/${id}/status`, { status: newStatus });
      loadAppointments();
    } catch (e) {
      setError(e.message);
    }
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
            <button className="btn" type="submit" disabled={loading}>Sign in</button>
          </div>
        </form>
      </main>
    );
  }

  const selectedBusiness = businesses.find((b) => b.id === businessId);

  return (
    <main className="wrap">
      <div className="actions" style={{ justifyContent: "space-between" }}>
        <h1>Appointments</h1>
        <div className="actions">
          <select value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
            <option value="">Select business</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <div className="field">
            <label htmlFor="filter">From day</label>
            <input id="filter" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="statusFilter">Status</label>
            <select id="statusFilter" value={status} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="NO_SHOW">No show</option>
            </select>
          </div>
          <button className="btn ghost small" onClick={signOut}>Sign out</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      {selectedBusiness && (
        <p className="lede">{selectedBusiness.name} · {selectedBusiness.role}</p>
      )}

      <section className="panel">
        {loading && <p className="muted">Loading...</p>}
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
                      {formatDateLong(r.localStartDate)}
                      <br />
                      <span className="muted">
                        {formatTime(r.localStartTime)} to {formatTime(r.localEndTime)}
                      </span>
                    </td>
                    <td>
                      {r.customer?.name}
                      <br />
                      <span className="muted">{r.customer?.email}{r.customer?.phone ? ` · ${r.customer.phone}` : ""}</span>
                    </td>
                    <td>{r.service?.name}</td>
                    <td>1</td>
                    <td>{r.bookingReference}</td>
                    <td><span className={`badge ${r.status.toLowerCase()}`}>{r.status.toLowerCase()}</span></td>
                    <td>
                      {r.status === "CONFIRMED" && (
                        <div className="actions">
                          <button className="btn ghost small" onClick={() => setStatus(r.id, "COMPLETED")}>
                            Complete
                          </button>
                          <button className="btn ghost small" onClick={() => setStatus(r.id, "NO_SHOW")}>
                            No show
                          </button>
                          <button className="btn ghost small" onClick={() => setStatus(r.id, "CANCELLED")}>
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

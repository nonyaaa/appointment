"use client";

import { useEffect, useState } from "react";
import { api, loginUser, logoutUser, fetchMe } from "../../lib/api";

export default function PlatformAdminPage() {
  const [user, setUser] = useState(null);
  const [platformAdmin, setPlatformAdmin] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("overview");

  const [overview, setOverview] = useState(null);
  const [businesses, setBusinesses] = useState(null);
  const [users, setUsers] = useState(null);
  const [auditLogs, setAuditLogs] = useState(null);

  async function signIn(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await loginUser(email, password);
      const me = await fetchMe();
      setUser(me);
      const pa = await api.get("/platform/me");
      setPlatformAdmin(pa);
    } catch (err) {
      setError(err.message || "Sign in failed.");
      await logoutUser().catch(() => {});
      setUser(null);
      setPlatformAdmin(null);
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    await logoutUser();
    setUser(null);
    setPlatformAdmin(null);
    setOverview(null);
    setBusinesses(null);
    setUsers(null);
    setAuditLogs(null);
  }

  async function loadOverview() {
    try {
      setOverview(await api.get("/platform/overview"));
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadBusinesses() {
    try {
      setBusinesses(await api.get("/platform/businesses?page=1&pageSize=50"));
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadUsers() {
    try {
      setUsers(await api.get("/platform/users?page=1&pageSize=50"));
    } catch (e) {
      setError(e.message);
    }
  }

  async function loadAudit() {
    try {
      setAuditLogs(await api.get("/platform/audit-logs?page=1&pageSize=50"));
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    if (!platformAdmin) return;
    if (tab === "overview" && !overview) loadOverview();
    if (tab === "businesses" && !businesses) loadBusinesses();
    if (tab === "users" && !users) loadUsers();
    if (tab === "audit" && !auditLogs) loadAudit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platformAdmin, tab]);

  async function suspendBusiness(id) {
    const reason = window.prompt("Reason for suspending this business (required for audit):");
    if (reason === null) return;
    try {
      await api.patch(`/platform/businesses/${id}/suspend`, { reason });
      await loadBusinesses();
    } catch (e) {
      setError(e.message);
    }
  }

  async function reactivateBusiness(id) {
    try {
      await api.patch(`/platform/businesses/${id}/reactivate`, {});
      await loadBusinesses();
    } catch (e) {
      setError(e.message);
    }
  }

  async function suspendUser(id) {
    const reason = window.prompt("Reason for suspending this user:");
    if (reason === null) return;
    try {
      await api.patch(`/platform/users/${id}/suspend`, { reason });
      await loadUsers();
    } catch (e) {
      setError(e.message);
    }
  }

  async function reactivateUser(id) {
    try {
      await api.patch(`/platform/users/${id}/reactivate`, {});
      await loadUsers();
    } catch (e) {
      setError(e.message);
    }
  }

  if (!user || !platformAdmin) {
    return (
      <main className="wrap">
        <h1>Platform administration</h1>
        <p className="lede">Sign in with a platform administrator account.</p>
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
        </form>
      </main>
    );
  }

  return (
    <main className="wrap">
      <div className="actions" style={{ justifyContent: "space-between" }}>
        <h1>Platform administration</h1>
        <div className="actions">
          <span className="badge">{platformAdmin.role}</span>
          <button className="btn ghost small" onClick={signOut}>Sign out</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="tab-row">
        {["overview", "businesses", "users", "audit"].map((t) => (
          <button
            key={t}
            type="button"
            className={`chip ${tab === t ? "active" : ""}`}
            onClick={() => setTab(t)}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === "overview" && overview && (
        <section className="panel">
          <div className="stat-grid">
            <div className="stat-card"><span className="stat-label">Total businesses</span><span className="stat-value">{overview.totalBusinesses}</span></div>
            <div className="stat-card"><span className="stat-label">Published businesses</span><span className="stat-value">{overview.publishedBusinesses}</span></div>
            <div className="stat-card"><span className="stat-label">Suspended businesses</span><span className="stat-value">{overview.suspendedBusinesses}</span></div>
            <div className="stat-card"><span className="stat-label">Registered users</span><span className="stat-value">{overview.totalUsers}</span></div>
            <div className="stat-card"><span className="stat-label">Suspended users</span><span className="stat-value">{overview.suspendedUsers}</span></div>
            <div className="stat-card"><span className="stat-label">Appointments</span><span className="stat-value">{overview.totalAppointments}</span></div>
            <div className="stat-card"><span className="stat-label">Queue tickets</span><span className="stat-value">{overview.totalQueueTickets}</span></div>
          </div>
          <h3>Business growth (last 6 months)</h3>
          <div className="chip-row">
            {overview.businessGrowth.map((g) => (
              <span key={g.month} className="chip">{g.month}: {g.count}</span>
            ))}
          </div>
        </section>
      )}

      {tab === "businesses" && businesses && (
        <section className="panel">
          <p className="muted">{businesses.total} businesses</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>Registered</th>
                  <th>Members</th>
                  <th>Appointments</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {businesses.businesses.map((b) => (
                  <tr key={b.id}>
                    <td>{b.name}<br /><span className="muted">{b.slug}</span></td>
                    <td>{b.category?.name || "-"}</td>
                    <td>
                      {b.suspended ? <span className="badge cancelled">suspended</span> : b.published ? <span className="badge confirmed">published</span> : <span className="badge">unpublished</span>}
                    </td>
                    <td>{new Date(b.registrationDate).toLocaleDateString()}</td>
                    <td>{b.memberCount}</td>
                    <td>{b.appointmentCount}</td>
                    <td>
                      <div className="actions">
                        {b.suspended ? (
                          <button className="btn ghost small" onClick={() => reactivateBusiness(b.id)}>Reactivate</button>
                        ) : (
                          <button className="btn ghost small" onClick={() => suspendBusiness(b.id)}>Suspend</button>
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

      {tab === "users" && users && (
        <section className="panel">
          <p className="muted">{users.total} users</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Verified</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Registered</th>
                  <th>Memberships</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {users.users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name || "-"}</td>
                    <td>{u.email}</td>
                    <td>{u.emailVerified ? "yes" : "no"}</td>
                    <td>{u.platformRole}</td>
                    <td>{u.suspended ? <span className="badge cancelled">suspended</span> : <span className="badge confirmed">active</span>}</td>
                    <td>{new Date(u.registrationDate).toLocaleDateString()}</td>
                    <td>{u.membershipCount}</td>
                    <td>
                      <div className="actions">
                        {u.platformRole === "NONE" && (u.suspended ? (
                          <button className="btn ghost small" onClick={() => reactivateUser(u.id)}>Reactivate</button>
                        ) : (
                          <button className="btn ghost small" onClick={() => suspendUser(u.id)}>Suspend</button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "audit" && auditLogs && (
        <section className="panel">
          <p className="muted">{auditLogs.total} log entries</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.logs.map((l) => (
                  <tr key={l.id}>
                    <td>{new Date(l.createdAt).toLocaleString()}</td>
                    <td>{l.actor?.email || "-"}</td>
                    <td>{l.action}</td>
                    <td>{l.entityType}{l.entityId ? ` · ${l.entityId}` : ""}</td>
                    <td>{l.ipAddress || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
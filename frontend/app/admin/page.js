"use client";

import { useEffect, useState } from "react";
import { api, loginUser, logoutUser, fetchMe } from "../../lib/api";
import Link from "next/link";

const PERMISSIONS = [
  "OVERVIEW_READ",
  "BUSINESSES_READ",
  "BUSINESSES_MANAGE",
  "USERS_READ",
  "USERS_MANAGE",
  "ADMINS_MANAGE",
  "AUDIT_READ",
];

const PERMISSION_LABELS = {
  OVERVIEW_READ: "View platform overview",
  BUSINESSES_READ: "View businesses",
  BUSINESSES_MANAGE: "Edit businesses (suspend, publish)",
  USERS_READ: "View users",
  USERS_MANAGE: "Edit users (suspend, reactivate)",
  ADMINS_MANAGE: "Add, edit, and remove administrators",
  AUDIT_READ: "View audit logs",
};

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
  const [admins, setAdmins] = useState(null);
  const [selectedBusiness, setSelectedBusiness] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedAdmin, setSelectedAdmin] = useState(null);
  const [selectedAudit, setSelectedAudit] = useState(null);

  const [adminForm, setAdminForm] = useState({
    email: "",
    password: "",
    name: "",
    role: "ADMIN",
    permissions: [...PERMISSIONS],
  });
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [addAdminOpen, setAddAdminOpen] = useState(false);
  const [makeSuperAdminId, setMakeSuperAdminId] = useState("");
  const [editForm, setEditForm] = useState({
    name: "",
    role: "ADMIN",
    permissions: [],
    password: "",
  });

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
      try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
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
    try { window.dispatchEvent(new Event("slotwise-auth-changed")); } catch {}
    setUser(null);
    setPlatformAdmin(null);
    window.location.href = "/admin";
    setPlatformAdmin(null);
    setOverview(null);
    setBusinesses(null);
    setUsers(null);
    setAuditLogs(null);
    setAdmins(null);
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

  async function loadAdmins() {
    try {
      setAdmins(await api.get("/platform/admins"));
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
    if (tab === "admins" && !admins) loadAdmins();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platformAdmin, tab]);

  async function suspendBusiness(id) {
    const reason = window.prompt("Reason for suspending this business (required for audit):");
    if (reason === null) return;
    try {
      await api.patch(`/platform/businesses/${id}/suspend`, { reason });
      await loadBusinesses();
      if (selectedBusiness?.id === id) setSelectedBusiness(await api.get(`/platform/businesses/${id}`));
    } catch (e) {
      setError(e.message);
    }
  }

  async function reactivateBusiness(id) {
    try {
      await api.patch(`/platform/businesses/${id}/reactivate`, {});
      await loadBusinesses();
      if (selectedBusiness?.id === id) setSelectedBusiness(await api.get(`/platform/businesses/${id}`));
    } catch (e) {
      setError(e.message);
    }
  }

  async function publishBusiness(id) {
    try {
      await api.post(`/platform/businesses/${id}/publish`, {});
      await loadBusinesses();
      setSelectedBusiness(await api.get(`/platform/businesses/${id}`));
    } catch (e) {
      setError(e.message);
    }
  }

  async function rejectBusiness(id) {
    const reason = window.prompt("Reason for rejecting this business (required for audit):");
    if (reason === null) return;
    try {
      await api.post(`/platform/businesses/${id}/reject`, { reason });
      await loadBusinesses();
      setSelectedBusiness(await api.get(`/platform/businesses/${id}`));
    } catch (e) {
      setError(e.message);
    }
  }

  async function unpublishBusiness(id) {
    try {
      await api.post(`/platform/businesses/${id}/unpublish`, {});
      await loadBusinesses();
      setSelectedBusiness(await api.get(`/platform/businesses/${id}`));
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
      if (selectedUser?.id === id) setSelectedUser(await api.get(`/platform/users/${id}`));
    } catch (e) {
      setError(e.message);
    }
  }

  async function reactivateUser(id) {
    try {
      await api.patch(`/platform/users/${id}/reactivate`, {});
      await loadUsers();
      if (selectedUser?.id === id) setSelectedUser(await api.get(`/platform/users/${id}`));
    } catch (e) {
      setError(e.message);
    }
  }

  async function createAdmin(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/platform/admins", {
        email: adminForm.email,
        password: adminForm.password,
        name: adminForm.name || undefined,
        role: adminForm.role,
        permissions: adminForm.role === "SUPER_ADMIN" ? undefined : adminForm.permissions,
      });
      setAdminForm({ email: "", password: "", name: "", role: "ADMIN", permissions: [...PERMISSIONS] });
      setAddAdminOpen(false);
      await loadAdmins();
    } catch (e) {
      setError(e.message);
    }
  }

  function startEditAdmin(a) {
    setEditingAdmin(a);
    setEditForm({
      name: a.name || "",
      role: a.role,
      permissions: a.permissions || [],
      password: "",
    });
  }

  async function saveEditAdmin(e) {
    e.preventDefault();
    if (!editingAdmin) return;
    setError("");
    try {
      const payload = {
        name: editForm.name,
        role: editForm.role,
        permissions: editForm.role === "SUPER_ADMIN" ? undefined : editForm.permissions,
      };
      if (editForm.password) payload.password = editForm.password;
      await api.patch(`/platform/admins/${editingAdmin.id}`, payload);
      setEditingAdmin(null);
      await loadAdmins();
    } catch (e) {
      setError(e.message);
    }
  }

  async function removeAdmin(id) {
    if (!window.confirm("Remove this administrator's access?")) return;
    setError("");
    try {
      await api.delete(`/platform/admins/${id}`);
      await loadAdmins();
    } catch (e) {
      setError(e.message);
    }
  }

  async function makeSuperAdmin() {
    if (!makeSuperAdminId) return;
    if (!window.confirm("Make this administrator a super admin?")) return;
    setError("");
    try {
      await api.patch(`/platform/admins/${makeSuperAdminId}`, { role: "SUPER_ADMIN" });
      setMakeSuperAdminId("");
      await loadAdmins();
    } catch (e) {
      setError(e.message);
    }
  }

  function togglePermission(formSetter, permission) {
    formSetter((prev) => {
      const set = new Set(prev.permissions);
      if (set.has(permission)) set.delete(permission);
      else set.add(permission);
      return { ...prev, permissions: Array.from(set) };
    });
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

  const isSuperAdmin = platformAdmin?.role === "SUPER_ADMIN";

  const navItems = [
    { key: "overview", label: "Dashboard / Overview" },
    { key: "businesses", label: "Businesses" },
    { key: "users", label: "Users" },
    { key: "admins", label: "Admins" },
    { key: "audit", label: "Audit" },
  ];

  return (
    <div className="dash-shell">
      <aside className="dash-sidebar">
        <div className="dash-brand-row">
          <Link href="/admin" className="dash-brand" aria-label="Platform administration">
            <span className="brand-mark qmark" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="24" height="24" fill="none">
                <circle cx="15" cy="15" r="8.5" stroke="currentColor" strokeWidth="3" />
                <path d="M19.5 19.5 25 25" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                <circle cx="24.5" cy="8" r="2.2" fill="#ffcb7d" />
              </svg>
            </span>
          </Link>
        </div>

        <nav className="dash-nav">
          <div className="dash-nav-group">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`dash-link ${tab === item.key ? "active" : ""}`}
                onClick={() => setTab(item.key)}
                style={{ border: "none", background: "transparent", width: "100%", textAlign: "left", cursor: "pointer" }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </nav>

        <div className="dash-user">
          <div className="dash-user-row">
            <span className="avatar" aria-hidden="true">{(user?.name || "A").slice(0, 1).toUpperCase()}</span>
            <div style={{ minWidth: 0 }}>
              <div className="dash-user-name">{user?.name || "Administrator"}</div>
              <div className="dash-user-email">{platformAdmin?.role || ""}</div>
              <div className="dash-user-email">{user?.email || ""}</div>
            </div>
          </div>
          <button className="dash-signout" onClick={signOut}>Sign out</button>
        </div>
      </aside>

      <main className="dash-main">
        {error && <p className="error" role="alert">{error}</p>}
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
                      <tr key={b.id} onClick={() => setSelectedBusiness(b)} style={{ cursor: "pointer" }} className={selectedBusiness?.id === b.id ? "selected-row" : ""}>
                        <td>{b.name}<br /><span className="muted">{b.slug}</span></td>
                        <td>{b.category?.name || "-"}</td>
                        <td>
                          {b.suspended ? <span className="badge cancelled">suspended</span> : b.published ? <span className="badge confirmed">published</span> : b.rejected ? <span className="badge cancelled">rejected</span> : <span className="badge">unpublished</span>}
                        </td>
                        <td>{new Date(b.registrationDate).toLocaleDateString()}</td>
                        <td>{b.memberCount}</td>
                        <td>{b.appointmentCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selectedBusiness && (
                <div className="panel" style={{ marginTop: 16 }}>
                  <div className="panel-head"><span className="step">Details</span><h2>{selectedBusiness.name}</h2></div>
                  <div className="summary-row"><span className="muted">Slug</span><strong>{selectedBusiness.slug}</strong></div>
                  <div className="summary-row"><span className="muted">Category</span><strong>{selectedBusiness.category?.name || "-"}</strong></div>
                  <div className="summary-row"><span className="muted">Status</span><strong>{selectedBusiness.suspended ? "suspended" : selectedBusiness.published ? "published" : selectedBusiness.rejected ? "rejected" : "unpublished"}</strong></div>
                  {selectedBusiness.rejectedReason && (
                    <div className="summary-row"><span className="muted">Rejection reason</span><strong>{selectedBusiness.rejectedReason}</strong></div>
                  )}
                  {selectedBusiness.suspendedReason && (
                    <div className="summary-row"><span className="muted">Suspension reason</span><strong>{selectedBusiness.suspendedReason}</strong></div>
                  )}
                  <div className="summary-row"><span className="muted">Registered</span><strong>{new Date(selectedBusiness.registrationDate).toLocaleString()}</strong></div>
                  <div className="summary-row"><span className="muted">Members</span><strong>{selectedBusiness.memberCount}</strong></div>
                  <div className="summary-row"><span className="muted">Appointments</span><strong>{selectedBusiness.appointmentCount}</strong></div>
                  <div className="summary-row"><span className="muted">Created by</span><strong>{selectedBusiness.createdBy?.email || "-"}</strong></div>
                  <div className="actions" style={{ marginTop: 12 }}>
                    {selectedBusiness.suspended ? (
                      <button className="btn ghost small" onClick={() => reactivateBusiness(selectedBusiness.id)}>Reactivate</button>
                    ) : (
                      <button className="btn ghost small" onClick={() => suspendBusiness(selectedBusiness.id)}>Suspend</button>
                    )}
                    {selectedBusiness.published ? (
                      <button className="btn ghost small" onClick={() => unpublishBusiness(selectedBusiness.id)}>Unpublish</button>
                    ) : (
                      <>
                        <button className="btn small" onClick={() => publishBusiness(selectedBusiness.id)}>Publish</button>
                        <button className="btn ghost small" onClick={() => rejectBusiness(selectedBusiness.id)}>Reject</button>
                      </>
                    )}
                  </div>
                </div>
              )}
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
                      <tr key={u.id} onClick={() => setSelectedUser(u)} style={{ cursor: "pointer" }} className={selectedUser?.id === u.id ? "selected-row" : ""}>
                        <td>{u.name || "-"}</td>
                        <td>{u.email}</td>
                        <td>{u.emailVerified ? "yes" : "no"}</td>
                        <td>{u.platformRole}</td>
                        <td>{u.suspended ? <span className="badge cancelled">suspended</span> : <span className="badge confirmed">active</span>}</td>
                        <td>{new Date(u.registrationDate).toLocaleDateString()}</td>
                        <td>{u.membershipCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selectedUser && (
                <div className="panel" style={{ marginTop: 16 }}>
                  <div className="panel-head"><span className="step">Details</span><h2>{selectedUser.name || selectedUser.email}</h2></div>
                  <div className="summary-row"><span className="muted">Email</span><strong>{selectedUser.email}</strong></div>
                  <div className="summary-row"><span className="muted">Verified</span><strong>{selectedUser.emailVerified ? "yes" : "no"}</strong></div>
                  <div className="summary-row"><span className="muted">Platform role</span><strong>{selectedUser.platformRole}</strong></div>
                  <div className="summary-row"><span className="muted">Status</span><strong>{selectedUser.suspended ? "suspended" : "active"}</strong></div>
                  {selectedUser.suspendedReason && (
                    <div className="summary-row"><span className="muted">Suspension reason</span><strong>{selectedUser.suspendedReason}</strong></div>
                  )}
                  <div className="summary-row"><span className="muted">Registered</span><strong>{new Date(selectedUser.registrationDate).toLocaleString()}</strong></div>
                  <div className="summary-row"><span className="muted">Memberships</span><strong>{selectedUser.membershipCount}</strong></div>
                  <div className="actions" style={{ marginTop: 12 }}>
                    {selectedUser.platformRole === "NONE" && (selectedUser.suspended ? (
                      <button className="btn ghost small" onClick={() => reactivateUser(selectedUser.id)}>Reactivate</button>
                    ) : (
                      <button className="btn ghost small" onClick={() => suspendUser(selectedUser.id)}>Suspend</button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {tab === "admins" && (
            <section className="panel">
              {isSuperAdmin && (
                <>
                  {!addAdminOpen && (
                    <div className="actions" style={{ marginBottom: 12 }}>
                      <button className="btn" type="button" onClick={() => setAddAdminOpen(true)}>Add admin</button>
                    </div>
                  )}
                  {addAdminOpen && (
                    <>
                      <h3>Add administrator</h3>
                      <form className="panel" onSubmit={createAdmin} style={{ marginBottom: 16 }}>
                <div className="field">
                  <label>Email</label>
                  <input type="email" required value={adminForm.email} onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })} />
                </div>
                <div className="field">
                  <label>Name</label>
                  <input value={adminForm.name} onChange={(e) => setAdminForm({ ...adminForm, name: e.target.value })} />
                </div>
                <div className="field">
                  <label>Password</label>
                  <input type="password" required minLength={8} value={adminForm.password} onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })} />
                </div>
                <div className="field">
                  <label>Role</label>
                  <select value={adminForm.role} onChange={(e) => setAdminForm({ ...adminForm, role: e.target.value })}>
                    <option value="ADMIN">Admin</option>
                    <option value="SUPER_ADMIN">Super admin</option>
                  </select>
                </div>
                {adminForm.role !== "SUPER_ADMIN" && (
                  <div className="field">
                    <label>Permissions</label>
                    <div className="perm-grid">
                      {PERMISSIONS.map((p) => (
                        <label key={p}>
                          <input
                            type="checkbox"
                            checked={adminForm.permissions.includes(p)}
                            onChange={() => togglePermission(setAdminForm, p)}
                          />
                          {PERMISSION_LABELS[p]}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div className="actions">
                  <button className="btn" type="submit">Add admin</button>
                  <button className="btn ghost" type="button" onClick={() => setAddAdminOpen(false)}>Cancel</button>
                </div>
              </form>
                    </>
                  )}
                </>
              )}

              {isSuperAdmin && editingAdmin && (
                <form className="panel" onSubmit={saveEditAdmin} style={{ marginBottom: 16 }}>
                  <h3>Edit: {editingAdmin.email}</h3>
                  <div className="field">
                    <label>Name</label>
                    <input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>New password (optional)</label>
                    <input type="password" minLength={8} value={editForm.password} onChange={(e) => setEditForm({ ...editForm, password: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>Role</label>
                    <select value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}>
                      <option value="ADMIN">Admin</option>
                      <option value="SUPER_ADMIN">Super admin</option>
                    </select>
                  </div>
                  {editForm.role !== "SUPER_ADMIN" && (
                    <div className="field">
                      <label>Permissions</label>
                      <div className="perm-grid">
                        {PERMISSIONS.map((p) => (
                          <label key={p}>
                            <input
                              type="checkbox"
                              checked={editForm.permissions.includes(p)}
                              onChange={() => togglePermission(setEditForm, p)}
                            />
                            {PERMISSION_LABELS[p]}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="actions">
                    <button className="btn" type="submit">Save</button>
                    <button className="btn ghost" type="button" onClick={() => setEditingAdmin(null)}>Cancel</button>
                  </div>
                </form>
              )}

              <p className="muted">{admins?.total ?? 0} administrators</p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Permissions</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(admins?.admins || []).map((a) => (
                      <tr key={a.id} onClick={() => setSelectedAdmin(a)} style={{ cursor: "pointer" }} className={selectedAdmin?.id === a.id ? "selected-row" : ""}>
                        <td>{a.name || "-"}</td>
                        <td>{a.email}</td>
                        <td>{a.role}</td>
                        <td style={{ fontSize: 12 }}>{a.permissions.join(", ")}</td>
                        <td>{a.suspended ? <span className="badge cancelled">suspended</span> : <span className="badge confirmed">active</span>}</td>
                        <td>
                          {isSuperAdmin && (
                            <div className="actions">
                              <button className="btn ghost small" onClick={() => startEditAdmin(a)}>Edit</button>
                              <button className="btn ghost small" onClick={() => removeAdmin(a.id)}>Remove</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedAdmin && (
                <div className="panel" style={{ marginTop: 16 }}>
                  <div className="panel-head"><span className="step">Details</span><h2>{selectedAdmin.name || selectedAdmin.email}</h2></div>
                  <div className="summary-row"><span className="muted">Email</span><strong>{selectedAdmin.email}</strong></div>
                  <div className="summary-row"><span className="muted">Role</span><strong>{selectedAdmin.role}</strong></div>
                  <div className="summary-row"><span className="muted">Status</span><strong>{selectedAdmin.suspended ? "suspended" : "active"}</strong></div>
                  <div className="summary-row"><span className="muted">Permissions</span><strong>{selectedAdmin.permissions.join(", ")}</strong></div>
                  <div className="summary-row"><span className="muted">Created</span><strong>{new Date(selectedAdmin.createdAt).toLocaleString()}</strong></div>
                  {isSuperAdmin && (
                    <div className="actions" style={{ marginTop: 12 }}>
                      <button className="btn ghost small" onClick={() => startEditAdmin(selectedAdmin)}>Edit</button>
                      <button className="btn ghost small" onClick={() => removeAdmin(selectedAdmin.id)}>Remove</button>
                    </div>
                  )}
                </div>
              )}

              {isSuperAdmin && (
                <div className="panel" style={{ marginTop: 16 }}>
                  <h3>Make someone a super admin</h3>
                  <p className="muted">A super admin can do everything and manage other admins.</p>
                  <div className="actions">
                    <select value={makeSuperAdminId} onChange={(e) => setMakeSuperAdminId(e.target.value)}>
                      <option value="">Select an administrator</option>
                      {(admins?.admins || [])
                        .filter((a) => a.role !== "SUPER_ADMIN")
                        .map((a) => (
                          <option key={a.id} value={a.id}>{a.name || a.email}</option>
                        ))}
                    </select>
                    <button className="btn" type="button" onClick={makeSuperAdmin} disabled={!makeSuperAdminId}>
                      Make super admin
                    </button>
                  </div>
                </div>
              )}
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
                      <tr key={l.id} onClick={() => setSelectedAudit(l)} style={{ cursor: "pointer" }} className={selectedAudit?.id === l.id ? "selected-row" : ""}>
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
              {selectedAudit && (
                <div className="panel" style={{ marginTop: 16 }}>
                  <div className="panel-head"><span className="step">Details</span><h2>{selectedAudit.action}</h2></div>
                  <div className="summary-row"><span className="muted">When</span><strong>{new Date(selectedAudit.createdAt).toLocaleString()}</strong></div>
                  <div className="summary-row"><span className="muted">Actor</span><strong>{selectedAudit.actor?.email || "-"}</strong></div>
                  <div className="summary-row"><span className="muted">Entity</span><strong>{selectedAudit.entityType}{selectedAudit.entityId ? ` · ${selectedAudit.entityId}` : ""}</strong></div>
                  <div className="summary-row"><span className="muted">IP</span><strong>{selectedAudit.ipAddress || "-"}</strong></div>
                  {selectedAudit.metadata && (
                    <div className="summary-row"><span className="muted">Metadata</span><strong style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(selectedAudit.metadata, null, 2)}</strong></div>
                  )}
                </div>
              )}
             </section>
           )}
       </main>
    </div>
  );
}

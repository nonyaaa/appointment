"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";

export default function StaffPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [staff, setStaff] = useState([]);
  const [services, setServices] = useState([]);
  const [branches, setBranches] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", title: "", userId: "" });
  const [editing, setEditing] = useState(null);

  async function load() {
    if (!businessId) return;
    setLoading(true);
    try {
      const r = await api.get(`/businesses/${businessId}/staff`);
      setStaff(r.staff || []);
      const s = await api.get(`/businesses/${businessId}/services`);
      setServices(s.services || []);
      const b = await api.get(`/businesses/${businessId}/branches`);
      setBranches(b.branches || []);
      setError("");
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [businessId]);

  async function create(e) {
    e.preventDefault();
    try {
      await api.post(`/businesses/${businessId}/staff`, {
        name: form.name,
        email: form.email || null,
        phone: form.phone || null,
        title: form.title || null,
        userId: form.userId || undefined,
      });
      setForm({ name: "", email: "", phone: "", title: "", userId: "" });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function saveEdit() {
    if (!editing) return;
    try {
      await api.patch(`/businesses/${businessId}/staff/${editing.id}`, {
        name: editing.name,
        email: editing.email || null,
        phone: editing.phone || null,
        title: editing.title || null,
      });
      setEditing(null);
      await load();
    } catch (e) { setError(e.message); }
  }

  async function toggle(s) {
    try {
      if (s.isActive) await api.post(`/businesses/${businessId}/staff/${s.id}/deactivate`, {});
      else await api.post(`/businesses/${businessId}/staff/${s.id}/activate`, {});
      await load();
    } catch (e) { setError(e.message); }
  }

  async function assignBranch(staffId, branchId) {
    try {
      await api.post(`/businesses/${businessId}/staff/${staffId}/branches`, { branchId });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function unassignBranch(staffId, branchId) {
    try {
      await api.delete(`/businesses/${businessId}/staff/${staffId}/branches/${branchId}`);
      await load();
    } catch (e) { setError(e.message); }
  }

  async function assignService(staffId, serviceId) {
    try {
      await api.post(`/businesses/${businessId}/staff/${staffId}/services`, { serviceId });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function unassignService(staffId, serviceId) {
    try {
      await api.delete(`/businesses/${businessId}/staff/${staffId}/services/${serviceId}`);
      await load();
    } catch (e) { setError(e.message); }
  }

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <h1>Staff</h1>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="panel">
        <div className="panel-head"><span className="step">Create</span><h2>New staff profile</h2></div>
        <form onSubmit={create} className="fields">
          <div className="field"><label>Name</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field"><label>Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div className="field"><label>Phone</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div className="field"><label>Title</label><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="field"><label>Linked user ID (optional)</label><input value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })} /></div>
          <div className="actions" style={{ gridColumn: "1 / -1" }}>
            <button className="btn" type="submit">Create staff</button>
          </div>
        </form>
      </section>

      {loading && <p className="muted">Loading...</p>}

      <section className="panel">
        <div className="panel-head"><span className="step">List</span><h2>Staff members</h2></div>
        {staff.length === 0 && <p className="empty">No staff yet.</p>}
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>Name</th><th>Contact</th><th>Status</th><th>Branches</th><th>Services</th><th></th></tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}<br /><span className="muted">{s.title}</span></td>
                  <td>{s.email}<br /><span className="muted">{s.phone}</span></td>
                  <td><span className={`badge ${s.isActive ? "" : "cancelled"}`}>{s.isActive ? "active" : "inactive"}</span></td>
                  <td>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      {branches.map((b) => {
                        const assigned = (s.branchIds || []).includes(b.id);
                        return (
                          <button
                            key={b.id}
                            className={`btn ${assigned ? "" : "ghost"} small`}
                            style={{ padding: "2px 8px", fontSize: 11 }}
                            onClick={() => assigned ? unassignBranch(s.id, b.id) : assignBranch(s.id, b.id)}
                          >
                            {b.name}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      {services.filter((sv) => sv.isActive).map((sv) => {
                        const assigned = (s.serviceIds || []).includes(sv.id);
                        return (
                          <button
                            key={sv.id}
                            className={`btn ${assigned ? "" : "ghost"} small`}
                            style={{ padding: "2px 8px", fontSize: 11 }}
                            onClick={() => assigned ? unassignService(s.id, sv.id) : assignService(s.id, sv.id)}
                          >
                            {sv.name}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td>
                    <div className="actions">
                      <button className="btn ghost small" onClick={() => setEditing({ ...s })}>Edit</button>
                      <button className="btn ghost small" onClick={() => toggle(s)}>{s.isActive ? "Deactivate" : "Activate"}</button>
                      <a className="btn ghost small" href={`/dashboard/schedules?staffId=${s.id}`}>Schedule</a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <section className="panel">
          <div className="panel-head"><span className="step">Edit</span><h2>Edit staff</h2></div>
          <div className="fields">
            <div className="field"><label>Name</label><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div className="field"><label>Email</label><input value={editing.email || ""} onChange={(e) => setEditing({ ...editing, email: e.target.value })} /></div>
            <div className="field"><label>Phone</label><input value={editing.phone || ""} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></div>
            <div className="field"><label>Title</label><input value={editing.title || ""} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></div>
          </div>
          <div className="actions">
            <button className="btn" onClick={saveEdit}>Save</button>
            <button className="btn ghost" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </section>
      )}
    </div>
  );
}
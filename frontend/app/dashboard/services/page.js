"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";

export default function ServicesPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [services, setServices] = useState([]);
  const [branches, setBranches] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: "", description: "", durationMinutes: 30, preBufferMinutes: 0, postBufferMinutes: 0, priceAmount: 0, currency: "USD" });
  const [branchAssign, setBranchAssign] = useState({});

  async function load() {
    if (!businessId) return;
    setLoading(true);
    try {
      const r = await api.get(`/businesses/${businessId}/services`);
      setServices(r.services || []);
      const b = await api.get(`/businesses/${businessId}/branches`);
      setBranches(b.branches || []);
      // load branch assignments per service
      const assign = {};
      for (const s of r.services || []) {
        try {
          const br = await api.get(`/businesses/${businessId}/services/${s.id}/branches`);
          assign[s.id] = (br.branchIds || br.branches?.map((x) => x.id) || []);
        } catch {
          assign[s.id] = [];
        }
      }
      setBranchAssign(assign);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [businessId]);

  async function create(e) {
    e.preventDefault();
    try {
      await api.post(`/businesses/${businessId}/services`, {
        ...form,
        durationMinutes: Number(form.durationMinutes),
        preBufferMinutes: Number(form.preBufferMinutes),
        postBufferMinutes: Number(form.postBufferMinutes),
        priceAmount: Number(form.priceAmount),
      });
      setForm({ name: "", description: "", durationMinutes: 30, preBufferMinutes: 0, postBufferMinutes: 0, priceAmount: 0, currency: "USD" });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function saveEdit() {
    if (!editing) return;
    try {
      await api.patch(`/businesses/${businessId}/services/${editing.id}`, {
        name: editing.name,
        description: editing.description,
        durationMinutes: Number(editing.durationMinutes),
        preBufferMinutes: Number(editing.preBufferMinutes),
        postBufferMinutes: Number(editing.postBufferMinutes),
        priceAmount: Number(editing.priceAmount),
        currency: editing.currency,
      });
      setEditing(null);
      await load();
    } catch (e) { setError(e.message); }
  }

  async function toggle(s) {
    try {
      if (s.isActive) await api.post(`/businesses/${businessId}/services/${s.id}/deactivate`, {});
      else await api.post(`/businesses/${businessId}/services/${s.id}/activate`, {});
      await load();
    } catch (e) { setError(e.message); }
  }

  async function assignBranch(serviceId, branchId) {
    try {
      await api.post(`/businesses/${businessId}/services/${serviceId}/branches`, { branchId });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function unassignBranch(serviceId, branchId) {
    try {
      await api.delete(`/businesses/${businessId}/services/${serviceId}/branches/${branchId}`);
      await load();
    } catch (e) { setError(e.message); }
  }

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <h1>Services</h1>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="panel">
        <div className="panel-head"><span className="step">Create</span><h2>New service</h2></div>
        <form onSubmit={create} className="fields">
          <div className="field"><label>Name</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field"><label>Description</label><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="field"><label>Duration (min)</label><input type="number" required value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })} /></div>
          <div className="field"><label>Pre buffer (min)</label><input type="number" value={form.preBufferMinutes} onChange={(e) => setForm({ ...form, preBufferMinutes: e.target.value })} /></div>
          <div className="field"><label>Post buffer (min)</label><input type="number" value={form.postBufferMinutes} onChange={(e) => setForm({ ...form, postBufferMinutes: e.target.value })} /></div>
          <div className="field"><label>Price (cents)</label><input type="number" value={form.priceAmount} onChange={(e) => setForm({ ...form, priceAmount: e.target.value })} /></div>
          <div className="field"><label>Currency</label><input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} /></div>
          <div className="actions" style={{ gridColumn: "1 / -1" }}>
            <button className="btn" type="submit">Create service</button>
          </div>
        </form>
      </section>

      {loading && <p className="muted">Loading...</p>}

      <section className="panel">
        <div className="panel-head"><span className="step">List</span><h2>Services</h2></div>
        {services.length === 0 && <p className="empty">No services yet.</p>}
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>Name</th><th>Duration</th><th>Buffers</th><th>Price</th><th>Status</th><th>Branches</th><th></th></tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}<br /><span className="muted">{s.description}</span></td>
                  <td>{s.durationMinutes} min</td>
                  <td>{s.preBufferMinutes}/{s.postBufferMinutes}</td>
                  <td>{s.priceAmount} {s.currency}</td>
                  <td><span className={`badge ${s.isActive ? "" : "cancelled"}`}>{s.isActive ? "active" : "inactive"}</span></td>
                  <td>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      {branches.map((b) => {
                        const assigned = (branchAssign[s.id] || []).includes(b.id);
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
                    <div className="actions">
                      <button className="btn ghost small" onClick={() => setEditing({ ...s })}>Edit</button>
                      <button className="btn ghost small" onClick={() => toggle(s)}>{s.isActive ? "Deactivate" : "Activate"}</button>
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
          <div className="panel-head"><span className="step">Edit</span><h2>Edit service</h2></div>
          <div className="fields">
            <div className="field"><label>Name</label><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div className="field"><label>Description</label><input value={editing.description || ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></div>
            <div className="field"><label>Duration (min)</label><input type="number" value={editing.durationMinutes} onChange={(e) => setEditing({ ...editing, durationMinutes: e.target.value })} /></div>
            <div className="field"><label>Pre buffer</label><input type="number" value={editing.preBufferMinutes} onChange={(e) => setEditing({ ...editing, preBufferMinutes: e.target.value })} /></div>
            <div className="field"><label>Post buffer</label><input type="number" value={editing.postBufferMinutes} onChange={(e) => setEditing({ ...editing, postBufferMinutes: e.target.value })} /></div>
            <div className="field"><label>Price (cents)</label><input type="number" value={editing.priceAmount} onChange={(e) => setEditing({ ...editing, priceAmount: e.target.value })} /></div>
            <div className="field"><label>Currency</label><input value={editing.currency} onChange={(e) => setEditing({ ...editing, currency: e.target.value })} /></div>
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
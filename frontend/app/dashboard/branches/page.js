"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";

export default function BranchesPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [branches, setBranches] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ name: "", address: "", timezone: "UTC" });
  const [editing, setEditing] = useState(null);
  const [hoursBranch, setHoursBranch] = useState(null);
  const [hours, setHours] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [newHour, setNewHour] = useState({ dayOfWeek: 1, opensAt: "09:00", closesAt: "17:00" });
  const [newHoliday, setNewHoliday] = useState({ date: "", name: "" });

  async function load() {
    if (!businessId) return;
    setLoading(true);
    try {
      const r = await api.get(`/businesses/${businessId}/branches`);
      setBranches(r.branches || []);
      setError("");
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [businessId]);

  async function create(e) {
    e.preventDefault();
    try {
      await api.post(`/businesses/${businessId}/branches`, form);
      setForm({ name: "", address: "", timezone: "UTC" });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function saveEdit() {
    if (!editing) return;
    try {
      await api.patch(`/businesses/${businessId}/branches/${editing.id}`, {
        name: editing.name,
        address: editing.address,
        timezone: editing.timezone,
      });
      setEditing(null);
      await load();
    } catch (e) { setError(e.message); }
  }

  async function toggle(b, active) {
    try {
      if (active) await api.post(`/businesses/${businessId}/branches/${b.id}/activate`, {});
      else await api.post(`/businesses/${businessId}/branches/${b.id}/deactivate`, {});
      await load();
    } catch (e) { setError(e.message); }
  }

  async function openHours(branch) {
    setHoursBranch(branch);
    try {
      const r = await api.get(`/businesses/${businessId}/branches/${branch.id}/opening-hours`);
      setHours(r.openingHours || r.intervals || []);
      const h = await api.get(`/businesses/${businessId}/branches/${branch.id}/holidays`);
      setHolidays(h.holidays || []);
    } catch (e) { setError(e.message); }
  }

  async function saveHours() {
    if (!hoursBranch) return;
    try {
      const intervals = hours.map((h) => ({ dayOfWeek: h.dayOfWeek, opensAt: h.opensAt, closesAt: h.closesAt }));
      // include newHour? We'll add via button instead
      await api.put(`/businesses/${businessId}/branches/${hoursBranch.id}/opening-hours`, { intervals });
      await openHours(hoursBranch);
    } catch (e) { setError(e.message); }
  }

  function addHour() {
    setHours([...hours, { ...newHour }]);
  }

  async function removeHour(idx) {
    const next = hours.filter((_, i) => i !== idx);
    setHours(next);
  }

  async function addHoliday() {
    if (!hoursBranch || !newHoliday.date) return;
    try {
      await api.post(`/businesses/${businessId}/branches/${hoursBranch.id}/holidays`, { date: newHoliday.date, name: newHoliday.name || null });
      setNewHoliday({ date: "", name: "" });
      await openHours(hoursBranch);
    } catch (e) { setError(e.message); }
  }

  async function removeHoliday(id) {
    if (!hoursBranch) return;
    try {
      await api.delete(`/businesses/${businessId}/branches/${hoursBranch.id}/holidays/${id}`);
      await openHours(hoursBranch);
    } catch (e) { setError(e.message); }
  }

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <h1>Branches</h1>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="panel">
        <div className="panel-head"><span className="step">Create</span><h2>New branch</h2></div>
        <form onSubmit={create} className="fields">
          <div className="field"><label>Name</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field"><label>Address</label><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div className="field"><label>Timezone</label><input required value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></div>
          <div className="actions" style={{ gridColumn: "1 / -1" }}>
            <button className="btn" type="submit">Create branch</button>
          </div>
        </form>
      </section>

      {loading && <p className="muted">Loading...</p>}

      <section className="panel">
        <div className="panel-head"><span className="step">List</span><h2>Branches</h2></div>
        {branches.length === 0 && <p className="empty">No branches yet.</p>}
        <div className="table-scroll">
          <table>
            <thead><tr><th>Name</th><th>Address</th><th>Timezone</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {branches.map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td>{b.address}</td>
                  <td>{b.timezone}</td>
                  <td><span className={`badge ${b.isActive ? "" : "cancelled"}`}>{b.isActive ? "active" : "inactive"}</span></td>
                  <td>
                    <div className="actions">
                      <button className="btn ghost small" onClick={() => setEditing({ ...b })}>Edit</button>
                      <button className="btn ghost small" onClick={() => toggle(b, !b.isActive)}>{b.isActive ? "Deactivate" : "Activate"}</button>
                      <button className="btn ghost small" onClick={() => openHours(b)}>Hours</button>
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
          <div className="panel-head"><span className="step">Edit</span><h2>Edit branch</h2></div>
          <div className="fields">
            <div className="field"><label>Name</label><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div className="field"><label>Address</label><input value={editing.address || ""} onChange={(e) => setEditing({ ...editing, address: e.target.value })} /></div>
            <div className="field"><label>Timezone</label><input value={editing.timezone} onChange={(e) => setEditing({ ...editing, timezone: e.target.value })} /></div>
          </div>
          <p className="muted" style={{ fontSize: 12 }}>Changing timezone does not silently reinterpret existing schedules. Review schedules after changing.</p>
          <div className="actions">
            <button className="btn" onClick={saveEdit}>Save</button>
            <button className="btn ghost" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </section>
      )}

      {hoursBranch && (
        <section className="panel">
          <div className="panel-head"><span className="step">Hours</span><h2>Opening hours — {hoursBranch.name} ({hoursBranch.timezone})</h2></div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Day</th><th>Start</th><th>End</th><th></th></tr></thead>
              <tbody>
                {hours.map((h, idx) => (
                  <tr key={idx}>
                    <td>
                      <select value={h.dayOfWeek} onChange={(e) => { const n = [...hours]; n[idx].dayOfWeek = Number(e.target.value); setHours(n); }}>
                        {[1,2,3,4,5,6,7].map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </td>
                    <td><input type="time" value={h.opensAt} onChange={(e) => { const n = [...hours]; n[idx].opensAt = e.target.value; setHours(n); }} /></td>
                    <td><input type="time" value={h.closesAt} onChange={(e) => { const n = [...hours]; n[idx].closesAt = e.target.value; setHours(n); }} /></td>
                    <td><button className="btn ghost small" onClick={() => removeHour(idx)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="fields" style={{ marginTop: 8 }}>
            <div className="field">
              <label>Day</label>
              <select value={newHour.dayOfWeek} onChange={(e) => setNewHour({ ...newHour, dayOfWeek: Number(e.target.value) })}>
                {[1,2,3,4,5,6,7].map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div className="field"><label>Start</label><input type="time" value={newHour.opensAt} onChange={(e) => setNewHour({ ...newHour, opensAt: e.target.value })} /></div>
            <div className="field"><label>End</label><input type="time" value={newHour.closesAt} onChange={(e) => setNewHour({ ...newHour, closesAt: e.target.value })} /></div>
            <div className="actions"><button className="btn ghost small" onClick={addHour}>Add interval</button></div>
          </div>
          <div className="actions" style={{ marginTop: 8 }}>
            <button className="btn" onClick={saveHours}>Save hours</button>
            <button className="btn ghost" onClick={() => setHoursBranch(null)}>Close</button>
          </div>

          <div style={{ marginTop: 16 }}>
            <h3>Holidays</h3>
            <div className="fields">
              <div className="field"><label>Date</label><input type="date" value={newHoliday.date} onChange={(e) => setNewHoliday({ ...newHoliday, date: e.target.value })} /></div>
              <div className="field"><label>Name</label><input value={newHoliday.name} onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })} /></div>
              <div className="actions"><button className="btn ghost small" onClick={addHoliday}>Add holiday</button></div>
            </div>
            <ul style={{ paddingLeft: 20 }}>
              {holidays.map((h) => (
                <li key={h.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span>{h.date || h.holidayDate} {h.name ? `— ${h.name}` : ""}</span>
                  <button className="btn ghost small" onClick={() => removeHoliday(h.id)}>Remove</button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
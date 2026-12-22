"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";

export default function SchedulesPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const params = useSearchParams();
  const [staffList, setStaffList] = useState([]);
  const [staffId, setStaffId] = useState(params.get("staffId") || "");
  const [branchId, setBranchId] = useState("");
  const [branches, setBranches] = useState([]);
  const [working, setWorking] = useState([]);
  const [breaks, setBreaks] = useState([]);
  const [timeOff, setTimeOff] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [newWh, setNewWh] = useState({ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" });
  const [newBreak, setNewBreak] = useState({ dayOfWeek: 1, startTime: "12:00", endTime: "12:30", name: "" });
  const [newTo, setNewTo] = useState({ startsAt: "", endsAt: "", reason: "" });

  useEffect(() => {
    if (!businessId) return;
    api.get(`/businesses/${businessId}/staff`).then((r) => {
      const list = r.staff || [];
      setStaffList(list);
      if (list.length > 0) setStaffId((cur) => cur || list[0].id);
    }).catch(() => {});
    api.get(`/businesses/${businessId}/branches`).then((r) => {
      const list = r.branches || [];
      setBranches(list);
      const active = list.find((b) => b.isActive) || list[0];
      if (active) setBranchId((cur) => cur || active.id);
    }).catch(() => {});
  }, [businessId]);

  async function load() {
    if (!businessId || !staffId) return;
    setLoading(true);
    setError("");
    try {
      const q = branchId ? `?branchId=${branchId}` : "";
      const w = await api.get(`/businesses/${businessId}/staff/${staffId}/working-hours${q}`);
      setWorking(w.workingHours || []);
      const b = await api.get(`/businesses/${businessId}/staff/${staffId}/breaks${q}`);
      setBreaks(b.breaks || []);
      const t = await api.get(`/businesses/${businessId}/staff/${staffId}/time-off${q}`);
      setTimeOff(t.timeOff || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [businessId, staffId, branchId]);

  async function addWorking() {
    if (!staffId || !branchId) { setError("Select staff and branch."); return; }
    try {
      await api.post(`/businesses/${businessId}/staff/${staffId}/working-hours`, {
        branchId, dayOfWeek: Number(newWh.dayOfWeek), startTime: newWh.startTime, endTime: newWh.endTime,
      });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function deleteWorking(id) {
    try {
      await api.delete(`/businesses/${businessId}/staff/${staffId}/working-hours/${id}`);
      await load();
    } catch (e) { setError(e.message); }
  }

  async function addBreak() {
    if (!staffId || !branchId) { setError("Select staff and branch."); return; }
    try {
      await api.post(`/businesses/${businessId}/staff/${staffId}/breaks`, {
        branchId, dayOfWeek: Number(newBreak.dayOfWeek), startTime: newBreak.startTime, endTime: newBreak.endTime, name: newBreak.name || null,
      });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function deleteBreak(id) {
    try {
      await api.delete(`/businesses/${businessId}/staff/${staffId}/breaks/${id}`);
      await load();
    } catch (e) { setError(e.message); }
  }

  async function addTimeOff() {
    if (!staffId || !branchId) { setError("Select staff and branch."); return; }
    try {
      await api.post(`/businesses/${businessId}/staff/${staffId}/time-off`, {
        branchId, startsAt: new Date(newTo.startsAt).toISOString(), endsAt: new Date(newTo.endsAt).toISOString(), reason: newTo.reason || null,
      });
      await load();
    } catch (e) { setError(e.message); }
  }

  async function deleteTimeOff(id) {
    try {
      await api.delete(`/businesses/${businessId}/staff/${staffId}/time-off/${id}`);
      await load();
    } catch (e) { setError(e.message); }
  }

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <h1>Working hours</h1>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="panel">
        <div className="fields">
          <div className="field">
            <label>Staff</label>
            <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
              <option value="">Select staff</option>
              {staffList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Branch</label>
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">Select branch</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        </div>
      </section>

      {loading && <p className="muted">Loading...</p>}

      {staffId && (
        <>
          <section className="panel">
            <div className="panel-head"><span className="step">Working hours</span><h2>Weekly working intervals</h2></div>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Day</th><th>Start</th><th>End</th><th></th></tr></thead>
                <tbody>
                  {working.map((w) => (
                    <tr key={w.id}>
                      <td>{w.dayOfWeek}</td>
                      <td>{w.startTime}</td>
                      <td>{w.endTime}</td>
                      <td><button className="btn ghost small" onClick={() => deleteWorking(w.id)}>Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="fields" style={{ marginTop: 8 }}>
              <div className="field">
                <label>Day</label>
                <select value={newWh.dayOfWeek} onChange={(e) => setNewWh({ ...newWh, dayOfWeek: Number(e.target.value) })}>
                  {[1,2,3,4,5,6,7].map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div className="field"><label>Start</label><input type="time" value={newWh.startTime} onChange={(e) => setNewWh({ ...newWh, startTime: e.target.value })} /></div>
              <div className="field"><label>End</label><input type="time" value={newWh.endTime} onChange={(e) => setNewWh({ ...newWh, endTime: e.target.value })} /></div>
              <div className="actions"><button className="btn ghost small" onClick={addWorking}>Add</button></div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><span className="step">Breaks</span><h2>Recurring breaks</h2></div>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Day</th><th>Start</th><th>End</th><th>Name</th><th></th></tr></thead>
                <tbody>
                  {breaks.map((b) => (
                    <tr key={b.id}>
                      <td>{b.dayOfWeek}</td>
                      <td>{b.startTime}</td>
                      <td>{b.endTime}</td>
                      <td>{b.name}</td>
                      <td><button className="btn ghost small" onClick={() => deleteBreak(b.id)}>Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="fields" style={{ marginTop: 8 }}>
              <div className="field">
                <label>Day</label>
                <select value={newBreak.dayOfWeek} onChange={(e) => setNewBreak({ ...newBreak, dayOfWeek: Number(e.target.value) })}>
                  {[1,2,3,4,5,6,7].map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div className="field"><label>Start</label><input type="time" value={newBreak.startTime} onChange={(e) => setNewBreak({ ...newBreak, startTime: e.target.value })} /></div>
              <div className="field"><label>End</label><input type="time" value={newBreak.endTime} onChange={(e) => setNewBreak({ ...newBreak, endTime: e.target.value })} /></div>
              <div className="field"><label>Name</label><input value={newBreak.name} onChange={(e) => setNewBreak({ ...newBreak, name: e.target.value })} /></div>
              <div className="actions"><button className="btn ghost small" onClick={addBreak}>Add break</button></div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><span className="step">Time off</span><h2>Leave periods</h2></div>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Start</th><th>End</th><th>Reason</th><th></th></tr></thead>
                <tbody>
                  {timeOff.map((t) => (
                    <tr key={t.id}>
                      <td>{t.startsAt}</td>
                      <td>{t.endsAt}</td>
                      <td>{t.reason}</td>
                      <td><button className="btn ghost small" onClick={() => deleteTimeOff(t.id)}>Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="fields" style={{ marginTop: 8 }}>
              <div className="field"><label>Starts at</label><input type="datetime-local" value={newTo.startsAt} onChange={(e) => setNewTo({ ...newTo, startsAt: e.target.value })} /></div>
              <div className="field"><label>Ends at</label><input type="datetime-local" value={newTo.endsAt} onChange={(e) => setNewTo({ ...newTo, endsAt: e.target.value })} /></div>
              <div className="field"><label>Reason</label><input value={newTo.reason} onChange={(e) => setNewTo({ ...newTo, reason: e.target.value })} /></div>
              <div className="actions"><button className="btn ghost small" onClick={addTimeOff}>Add time off</button></div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
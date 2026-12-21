"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";
import { formatDateLong, formatTime } from "../../../lib/api";

export default function AppointmentsPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [branches, setBranches] = useState([]);
  const [services, setServices] = useState([]);
  const [staff, setStaff] = useState([]);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [branchId, setBranchId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    if (!businessId) return;
    api.get(`/businesses/${businessId}/branches`).then((r) => setBranches(r.branches || [])).catch(() => {});
    api.get(`/businesses/${businessId}/services`).then((r) => setServices(r.services || [])).catch(() => {});
    api.get(`/businesses/${businessId}/staff`).then((r) => setStaff(r.staff || [])).catch(() => {});
  }, [businessId]);

  async function load(p = page) {
    if (!businessId) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      params.set("page", String(p));
      params.set("limit", String(limit));
      if (from) params.set("from", new Date(from).toISOString());
      if (to) params.set("to", new Date(to + "T23:59:59").toISOString());
      if (status) params.set("status", status);
      if (branchId) params.set("branchId", branchId);
      if (staffId) params.set("staffId", staffId);
      if (serviceId) params.set("serviceId", serviceId);
      const data = await api.get(`/businesses/${businessId}/appointments?${params.toString()}`);
      let list = data.appointments || [];
      if (search.trim()) {
        const q = search.toLowerCase();
        list = list.filter((r) =>
          (r.bookingReference || "").toLowerCase().includes(q) ||
          (r.customer?.name || "").toLowerCase().includes(q) ||
          (r.customer?.email || "").toLowerCase().includes(q) ||
          (r.service?.name || "").toLowerCase().includes(q)
        );
      }
      setRows(list);
      setPage(data.page || p);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 0);
    } catch (e) {
      setError(e.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (businessId) load(1);
    // eslint-disable-next-line
  }, [businessId, from, to, status, branchId, staffId, serviceId]);

  async function openDetail(r) {
    setSelected(r);
    setHistory([]);
    try {
      const h = await api.get(`/businesses/${businessId}/appointments/${r.id}/history`);
      setHistory(h.history || []);
    } catch {}
  }

  async function updateStatus(id, newStatus) {
    try {
      await api.patch(`/businesses/${businessId}/appointments/${id}/status`, { status: newStatus });
      await load(page);
      if (selected?.id === id) {
        const d = await api.get(`/businesses/${businessId}/appointments/${id}`);
        setSelected(d.appointment);
      }
    } catch (e) {
      setError(e.message);
    }
  }

  async function cancel(id) {
    if (!confirm("Cancel this appointment?")) return;
    try {
      await api.post(`/businesses/${businessId}/appointments/${id}/cancel`, { reason: null });
      await load(page);
      setSelected(null);
    } catch (e) {
      setError(e.message);
    }
  }

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div>
        <h1>Appointments</h1>
        <p className="lede">Manage appointments for your business.</p>
      </div>

      <section className="panel">
        <div className="fields">
          <div className="field">
            <label>Search</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Code, client, service" />
          </div>
          <div className="field">
            <label>From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field">
            <label>To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="field">
            <label>Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="NO_SHOW">No show</option>
            </select>
          </div>
          <div className="field">
            <label>Branch</label>
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">All</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Staff</label>
            <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
              <option value="">All</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Service</label>
            <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
              <option value="">All</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
        <div className="actions">
          <button className="btn small" onClick={() => load(1)}>Apply</button>
          <button className="btn ghost small" onClick={() => { setFrom(""); setTo(""); setStatus(""); setBranchId(""); setStaffId(""); setServiceId(""); setSearch(""); load(1); }}>Reset</button>
        </div>
      </section>

      {error && <p className="error" role="alert">{error}</p>}
      {loading && <p className="muted">Loading...</p>}

      <section className="panel">
        {rows.length === 0 && !loading && <p className="empty">No appointments for this view.</p>}
        {rows.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Client</th>
                  <th>Service</th>
                  <th>Branch</th>
                  <th>Status</th>
                  <th>Code</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.localStartDate}<br />
                      <span className="muted">{formatTime(r.localStartTime)}–{formatTime(r.localEndTime)}</span>
                    </td>
                    <td>
                      {r.customer?.name}<br />
                      <span className="muted">{r.customer?.email}</span>
                    </td>
                    <td>{r.service?.name}</td>
                    <td>{r.branch?.name}</td>
                    <td><span className={`badge ${r.status.toLowerCase()}`}>{r.status.toLowerCase()}</span></td>
                    <td>{r.bookingReference}</td>
                    <td>
                      <div className="actions">
                        <button className="btn ghost small" onClick={() => openDetail(r)}>Details</button>
                        {r.status === "CONFIRMED" && (
                          <>
                            <button className="btn ghost small" onClick={() => updateStatus(r.id, "COMPLETED")}>Complete</button>
                            <button className="btn ghost small" onClick={() => updateStatus(r.id, "NO_SHOW")}>No show</button>
                            <button className="btn ghost small" onClick={() => cancel(r.id)}>Cancel</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <div className="actions" style={{ justifyContent: "center", marginTop: 12 }}>
            <button className="btn ghost small" disabled={page <= 1} onClick={() => load(page - 1)}>Prev</button>
            <span className="muted">Page {page} of {totalPages} ({total} total)</span>
            <button className="btn ghost small" disabled={page >= totalPages} onClick={() => load(page + 1)}>Next</button>
          </div>
        )}
      </section>

      {selected && (
        <section className="panel">
          <div className="panel-head">
            <span className="step">Details</span>
            <h2>Appointment details</h2>
          </div>
          <div className="fields">
            <div><strong>Code:</strong> {selected.bookingReference}</div>
            <div><strong>Status:</strong> {selected.status}</div>
            <div><strong>When:</strong> {selected.localStartDate} {formatTime(selected.localStartTime)}–{formatTime(selected.localEndTime)}</div>
            <div><strong>Client:</strong> {selected.customer?.name} ({selected.customer?.email})</div>
            <div><strong>Service:</strong> {selected.service?.name}</div>
            <div><strong>Staff:</strong> {selected.staff?.name}</div>
            <div><strong>Branch:</strong> {selected.branch?.name}</div>
            <div><strong>Party size:</strong> {selected.partySize || 1}</div>
            {selected.customerNotes && <div><strong>Notes:</strong> {selected.customerNotes}</div>}
          </div>
          {history.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <h3>History</h3>
              <ul style={{ paddingLeft: 20 }}>
                {history.map((h) => (
                  <li key={h.id} className="muted" style={{ fontSize: 13 }}>
                    {h.createdAt} — {h.event} {h.fromStatus ? `${h.fromStatus} → ` : ""}{h.toStatus}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="btn ghost small" onClick={() => setSelected(null)}>Close</button>
          </div>
        </section>
      )}
    </div>
  );
}
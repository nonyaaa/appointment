"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api, formatPrice, formatTime } from "../../../lib/api";

const TABS = [
  { label: "All", value: "" },
  { label: "Confirmed", value: "CONFIRMED" },
  { label: "Completed", value: "COMPLETED" },
  { label: "Cancelled", value: "CANCELLED" },
  { label: "No-show", value: "NO_SHOW" },
];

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

  function resetFilters() {
    setFrom("");
    setTo("");
    setStatus("");
    setBranchId("");
    setStaffId("");
    setServiceId("");
    setSearch("");
    load(1);
  }

  if (!businessId) return <p className="muted">Loading workspace...</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div className="page-title-row">
        <div>
          <h1>Bookings</h1>
          <p className="lede">Manage appointments for {ctx?.business?.name || "your business"}.</p>
        </div>
        <a className="btn small" href="/">+ Add booking</a>
      </div>

      <section className="panel" style={{ gap: 12 }}>
        <div className="appt-toolbar">
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customers, staff, codes or services..." />
          </div>
          <button className="btn small" onClick={() => load(1)}>Search</button>
        </div>
        <div className="tab-row" role="group" aria-label="Status">
          {TABS.map((t) => (
            <button
              key={t.label}
              type="button"
              className={`chip${status === t.value ? " active" : ""}`}
              aria-pressed={status === t.value}
              onClick={() => setStatus(t.value)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <details className="filter-details">
          <summary>More filters</summary>
          <div className="fields" style={{ marginTop: 10 }}>
            <div className="field"><label>From</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="field"><label>To</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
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
            <div className="actions" style={{ alignItems: "end" }}>
              <button className="btn ghost small" onClick={resetFilters}>Reset filters</button>
            </div>
          </div>
        </details>
      </section>

      {error && <p className="error" role="alert">{error}</p>}
      {loading && <p className="muted">Loading...</p>}

      {!loading && rows.length === 0 && (
        <section className="panel"><p className="empty">No appointments for this view.</p></section>
      )}

      {rows.length > 0 && (
        <div className="booking-card-grid">
          {rows.map((r) => (
            <article key={r.id} className="booking-card">
              <div className="booking-card-top">
                <div className="booking-customer">
                  <span className="avatar" aria-hidden="true">{(r.customer?.name || "G")[0].toUpperCase()}</span>
                  <div style={{ minWidth: 0 }}>
                    <strong>{r.customer?.name || "Guest"}</strong>
                    <div className="muted" style={{ fontSize: 12 }}>{r.customer?.email || r.customer?.phone || "No contact"}</div>
                  </div>
                </div>
                <div className="booking-price">
                  {typeof r.service?.priceAmount === "number" ? formatPrice(r.service.priceAmount) : "—"}
                  <div className="booking-badges">
                    <span className={`badge ${String(r.status).toLowerCase()}`}>{String(r.status).toLowerCase()}</span>
                  </div>
                </div>
              </div>

              <div className="booking-meta">
                <div><span className="meta-label">Date & time</span><span>{r.localStartDate} · {formatTime(r.localStartTime)} – {formatTime(r.localEndTime)}</span></div>
                <div><span className="meta-label">Service</span><span>{r.service?.name}</span></div>
                <div><span className="meta-label">Staff</span><span>{r.staff?.name || "—"}</span></div>
                <div><span className="meta-label">Branch</span><span>{r.branch?.name || "—"}</span></div>
                <div><span className="meta-label">Code</span><span>{r.bookingReference}</span></div>
                <div><span className="meta-label">Notes</span><span>{r.customer?.notes || r.customerNotes || "No note provided"}</span></div>
              </div>

              <div className="booking-actions">
                <button className="btn ghost small" onClick={() => openDetail(r)}>Details</button>
                {r.status === "CONFIRMED" && (
                  <>
                    <button className="btn ghost small" onClick={() => updateStatus(r.id, "COMPLETED")}>Complete</button>
                    <button className="btn ghost small" onClick={() => updateStatus(r.id, "NO_SHOW")}>No show</button>
                    <button className="btn small dark" onClick={() => cancel(r.id)}>Cancel booking</button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="actions" style={{ justifyContent: "center" }}>
          <button className="btn ghost small" disabled={page <= 1} onClick={() => load(page - 1)}>Prev</button>
          <span className="muted">Page {page} of {totalPages} ({total} total)</span>
          <button className="btn ghost small" disabled={page >= totalPages} onClick={() => load(page + 1)}>Next</button>
        </div>
      )}

      {selected && (
        <section className="panel">
          <div className="panel-head">
            <span className="step">Details</span>
            <h2>Appointment {selected.bookingReference}</h2>
          </div>
          <div className="fields">
            <div><strong>Status:</strong> <span className={`badge ${String(selected.status).toLowerCase()}`}>{String(selected.status).toLowerCase()}</span></div>
            <div><strong>When:</strong> {selected.localStartDate} {formatTime(selected.localStartTime)}–{formatTime(selected.localEndTime)}</div>
            <div><strong>Client:</strong> {selected.customer?.name} ({selected.customer?.email})</div>
            <div><strong>Service:</strong> {selected.service?.name}</div>
            <div><strong>Staff:</strong> {selected.staff?.name}</div>
            <div><strong>Branch:</strong> {selected.branch?.name}</div>
            {selected.customerNotes && <div><strong>Notes:</strong> {selected.customerNotes}</div>}
          </div>
          {history.length > 0 && (
            <div>
              <h3>History</h3>
              <ul style={{ paddingLeft: 20 }}>
                {history.map((h) => (
                  <li key={h.id} className="muted" style={{ fontSize: 13 }}>
                    {new Date(h.createdAt).toLocaleString()} — {h.event} {h.fromStatus ? `${h.fromStatus} → ` : ""}{h.toStatus}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="actions">
            <button className="btn ghost small" onClick={() => setSelected(null)}>Close</button>
          </div>
        </section>
      )}
    </div>
  );
}

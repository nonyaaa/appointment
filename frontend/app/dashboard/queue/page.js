"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";

const STATUS_COLORS = {
  WAITING: "waiting",
  CALLED: "called",
  SERVING: "serving",
  COMPLETED: "completed",
  SKIPPED: "skipped",
  CANCELLED: "cancelled",
};

export default function QueuePage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [branches, setBranches] = useState([]);
  const [services, setServices] = useState([]);
  const [staff, setStaff] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [overview, setOverview] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ branchId: "", serviceId: "", staffId: "", customerName: "", customerEmail: "", customerPhone: "", notes: "" });
  const [selected, setSelected] = useState(null);
  const [lastCreated, setLastCreated] = useState(null);

  useEffect(() => {
    if (!businessId) return;
    api.get(`/businesses/${businessId}/branches`).then((r) => {
      const list = r.branches || [];
      setBranches(list);
      const active = list.find((b) => b.isActive) || list[0];
      if (active) setBranchId((cur) => cur || active.id);
    }).catch(() => {});
    api.get(`/businesses/${businessId}/services`).then((r) => setServices(r.services || [])).catch(() => {});
    api.get(`/businesses/${businessId}/staff`).then((r) => setStaff(r.staff || [])).catch(() => {});
  }, [businessId]);

  async function loadOverview(bid) {
    const b = bid || branchId;
    if (!businessId || !b) return;
    setLoading(true);
    setError("");
    try {
      const ov = await api.get(`/businesses/${businessId}/queue/overview?branchId=${b}`);
      setOverview(ov);
      const list = await api.get(`/businesses/${businessId}/queue/tickets?branchId=${b}&limit=100`);
      setTickets(list.tickets || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (branchId && businessId) loadOverview(branchId);
    // eslint-disable-next-line
  }, [branchId, businessId]);

  async function createTicket(e) {
    e.preventDefault();
    if (!businessId) return;
    setError("");
    try {
      const data = await api.post(`/businesses/${businessId}/queue/tickets`, {
        branchId: form.branchId,
        serviceId: form.serviceId || undefined,
        staffId: form.staffId || undefined,
        customerName: form.customerName || undefined,
        customerEmail: form.customerEmail || undefined,
        customerPhone: form.customerPhone || undefined,
        notes: form.notes || undefined,
      });
      setLastCreated(data);
      setShowCreate(false);
      setForm({ branchId: branchId || "", serviceId: "", staffId: "", customerName: "", customerEmail: "", customerPhone: "", notes: "" });
      if (branchId) loadOverview(branchId);
    } catch (e) {
      setError(e.message);
    }
  }

  async function callNext() {
    if (!businessId || !branchId) return;
    setError("");
    try {
      await api.post(`/businesses/${businessId}/queue/call-next?branchId=${branchId}`, {});
      loadOverview(branchId);
    } catch (e) {
      setError(e.message);
    }
  }

  async function action(id, kind) {
    if (!businessId) return;
    setError("");
    try {
      if (kind === "start") await api.post(`/businesses/${businessId}/queue/tickets/${id}/start`, {});
      else if (kind === "complete") await api.post(`/businesses/${businessId}/queue/tickets/${id}/complete`, {});
      else if (kind === "skip") await api.post(`/businesses/${businessId}/queue/tickets/${id}/skip`, {});
      else if (kind === "reopen") await api.post(`/businesses/${businessId}/queue/tickets/${id}/reopen`, {});
      else if (kind === "cancel") {
        if (!confirm("Cancel this ticket?")) return;
        await api.post(`/businesses/${businessId}/queue/tickets/${id}/cancel`, { reason: null });
      }
      loadOverview(branchId);
      if (selected?.id === id) {
        const d = await api.get(`/businesses/${businessId}/queue/tickets/${id}`);
        setSelected(d.ticket);
      }
    } catch (e) {
      setError(e.message);
    }
  }

  if (!businessId) return <p className="muted">Select a business.</p>;

  const waiting = overview?.waiting || [];
  const serving = overview?.serving || [];
  const current = serving.find((t) => t.status === "SERVING") || serving[0];

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <img src="/pics/patient-queue.jpg" alt="Queue" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 8 }} />
          <div>
            <h1>Queue management</h1>
            <p className="lede">Manage walk-in queue tickets for your branch.</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">Select branch</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button className="btn small" onClick={() => { setForm((f) => ({ ...f, branchId: branchId || "" })); setShowCreate(true); }} disabled={!branchId}>
            New ticket
          </button>
          <button className="btn small" onClick={callNext} disabled={!branchId || waiting.length === 0}>
            Call next
          </button>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      {lastCreated && (
        <section className="panel" style={{ background: "var(--accent-soft)" }}>
          <div className="panel-head"><span className="step">Created</span><h2>Ticket #{lastCreated.ticket.ticketNumber}</h2></div>
          <p className="muted">Management token (share with customer for remote status):</p>
          <code style={{ wordBreak: "break-all", fontSize: 12 }}>{lastCreated.managementToken}</code>
          <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>Expires {new Date(lastCreated.managementTokenExpiresAt).toLocaleString()}.</p>
          <div className="actions" style={{ marginTop: 8 }}>
            <button className="btn ghost small" onClick={() => setLastCreated(null)}>Dismiss</button>
          </div>
        </section>
      )}

      {showCreate && (
        <section className="panel">
          <div className="panel-head"><span className="step">New</span><h2>Create walk-in ticket</h2></div>
          <form onSubmit={createTicket} className="fields">
            <div className="field">
              <label>Branch</label>
              <select required value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
                <option value="">Select</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Service</label>
              <select value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })}>
                <option value="">None</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Staff</label>
              <select value={form.staffId} onChange={(e) => setForm({ ...form, staffId: e.target.value })}>
                <option value="">None</option>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Customer name</label>
              <input value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
            </div>
            <div className="field">
              <label>Email</label>
              <input type="email" value={form.customerEmail} onChange={(e) => setForm({ ...form, customerEmail: e.target.value })} />
            </div>
            <div className="field">
              <label>Phone</label>
              <input value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} />
            </div>
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label>Notes</label>
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="actions" style={{ gridColumn: "1 / -1" }}>
              <button className="btn" type="submit">Create</button>
              <button className="btn ghost" type="button" onClick={() => setShowCreate(false)}>Cancel</button>
            </div>
          </form>
        </section>
      )}

      {branchId && (
        <>
          <section className="panel queue-display-panel">
            <div className="queue-display queue-display-large" style={{ backgroundImage: "url(/pics/hospital-china.jpg)" }}>
              <div className="queue-display-inner">
                <span className="queue-display-label">Now serving</span>
                <span className="queue-display-number">
                  {current ? `#${current.ticketNumber}` : "—"}
                </span>
                <span className="queue-display-sub">
                  {current
                    ? `${current.customerName || "Walk-in"}${current.service?.name ? ` · ${current.service.name}` : ""}`
                    : "No one currently being served"}
                </span>
              </div>
              <div className="queue-upcoming">
                <span className="queue-display-label">Up next</span>
                <div className="queue-upcoming-list">
                  {waiting.slice(0, 4).map((t) => (
                    <span key={t.id} className="queue-chip">#{t.ticketNumber}</span>
                  ))}
                  {waiting.length === 0 && <span className="queue-chip">—</span>}
                </div>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><span className="step">Overview</span><h2>Now serving</h2></div>
            {serving.length === 0 ? (
              <p className="empty">No one currently being served.</p>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                {serving.map((t) => (
                  <div key={t.id} className="card-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 12, border: "1px solid var(--line)", borderRadius: 8 }}>
                    <div>
                      <strong>#{t.ticketNumber}</strong> {t.customerName || "Walk-in"} · {t.service?.name || "—"}
                      <div className="muted" style={{ fontSize: 12 }}>{t.status}</div>
                    </div>
                    <div className="actions">
                      <button className="btn small" onClick={() => action(t.id, "complete")}>Complete</button>
                      <button className="btn ghost small" onClick={() => action(t.id, "skip")}>Skip</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head"><span className="step">Waiting</span><h2>Waiting queue ({waiting.length})</h2></div>
            {waiting.length === 0 ? (
              <p className="empty">No waiting customers.</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>#</th><th>Customer</th><th>Service</th><th>Staff</th><th>Est. wait</th><th>Status</th><th></th></tr>
                  </thead>
                  <tbody>
                    {waiting.map((t, i) => (
                      <tr key={t.id}>
                        <td><strong>{t.ticketNumber}</strong></td>
                        <td>{t.customerName || "Walk-in"}<br /><span className="muted" style={{ fontSize: 12 }}>{t.customerPhone || t.customerEmail || ""}</span></td>
                        <td>{t.service?.name || "—"}</td>
                        <td>{t.staff?.name || "—"}</td>
                        <td>{t.estimatedWaitMinutes != null ? `~${t.estimatedWaitMinutes} min` : `~${(i + 1) * 15} min (est.)`}</td>
                        <td><span className={`badge ${String(t.status).toLowerCase()}`}>{String(t.status).toLowerCase()}</span></td>
                        <td>
                          <div className="actions">
                            <button className="btn ghost small" onClick={() => action(t.id, "start")}>Start</button>
                            <button className="btn ghost small" onClick={() => action(t.id, "skip")}>Skip</button>
                            <button className="btn ghost small" onClick={() => action(t.id, "cancel")}>Cancel</button>
                            <button className="btn ghost small" onClick={() => setSelected(t)}>Details</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head"><span className="step">All</span><h2>All tickets</h2></div>
            {tickets.length === 0 ? (
              <p className="empty">No tickets for this branch.</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>#</th><th>Customer</th><th>Service</th><th>Status</th><th>Created</th><th></th></tr>
                  </thead>
                  <tbody>
                    {tickets.map((t) => (
                      <tr key={t.id}>
                        <td>{t.ticketNumber}</td>
                        <td>{t.customerName || "Walk-in"}</td>
                        <td>{t.service?.name || "—"}</td>
                        <td><span className={`badge ${String(t.status).toLowerCase()}`}>{String(t.status).toLowerCase()}</span></td>
                        <td className="muted" style={{ fontSize: 12 }}>{new Date(t.createdAt).toLocaleTimeString()}</td>
                        <td>
                          <div className="actions">
                            {t.status === "SKIPPED" && <button className="btn ghost small" onClick={() => action(t.id, "reopen")}>Reopen</button>}
                            {t.status !== "COMPLETED" && t.status !== "CANCELLED" && t.status !== "SKIPPED" && (
                              <button className="btn ghost small" onClick={() => action(t.id, "cancel")}>Cancel</button>
                            )}
                            <button className="btn ghost small" onClick={() => setSelected(t)}>Details</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {selected && (
        <section className="panel">
          <div className="panel-head"><span className="step">Details</span><h2>Ticket #{selected.ticketNumber}</h2></div>
          <div className="fields">
            <div><strong>Status:</strong> {selected.status}</div>
            <div><strong>Customer:</strong> {selected.customerName || "Walk-in"}</div>
            <div><strong>Service:</strong> {selected.service?.name || "—"}</div>
            <div><strong>Staff:</strong> {selected.staff?.name || "—"}</div>
            <div><strong>Branch:</strong> {selected.branch?.name || "—"}</div>
            <div><strong>Created:</strong> {new Date(selected.createdAt).toLocaleString()}</div>
            {selected.notes && <div><strong>Notes:</strong> {selected.notes}</div>}
          </div>
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="btn ghost small" onClick={() => setSelected(null)}>Close</button>
          </div>
        </section>
      )}
    </div>
  );
}

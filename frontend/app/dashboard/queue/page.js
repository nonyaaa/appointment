"use client";

import { useCallback, useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";
import { IMAGES } from "../../../lib/images";

const POLL_MS = 20000;

function statusLabel(status) {
  return String(status || "").toLowerCase().replace(/_/g, " ");
}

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
  const [form, setForm] = useState({
    branchId: "",
    serviceId: "",
    staffId: "",
    customerName: "",
    customerEmail: "",
    customerPhone: "",
    notes: "",
  });
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState([]);
  const [lastCreated, setLastCreated] = useState(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!businessId) return;
    api
      .get(`/businesses/${businessId}/branches`)
      .then((r) => {
        const list = r.branches || [];
        setBranches(list);
        const active = list.find((b) => b.isActive) || list[0];
        if (active) setBranchId((cur) => cur || active.id);
      })
      .catch(() => {});
    api.get(`/businesses/${businessId}/services`).then((r) => setServices(r.services || [])).catch(() => {});
    api.get(`/businesses/${businessId}/staff`).then((r) => setStaff(r.staff || [])).catch(() => {});
  }, [businessId]);

  const loadOverview = useCallback(
    async (bid, silent = false) => {
      const b = bid || branchId;
      if (!businessId || !b) return;
      if (!silent) setLoading(true);
      try {
        const ov = await api.get(`/businesses/${businessId}/queue/overview?branchId=${b}`);
        setOverview(ov);
        const list = await api.get(`/businesses/${businessId}/queue/tickets?branchId=${b}&limit=100`);
        setTickets(list.tickets || []);
        if (!silent) setError("");
      } catch (e) {
        if (!silent) setError(e.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [businessId, branchId],
  );

  useEffect(() => {
    if (branchId && businessId) loadOverview(branchId);
    // eslint-disable-next-line
  }, [branchId, businessId]);

  useEffect(() => {
    if (!branchId || !businessId) return undefined;
    const timer = setInterval(() => loadOverview(branchId, true), POLL_MS);
    return () => clearInterval(timer);
  }, [branchId, businessId, loadOverview]);

  async function createTicket(e) {
    e.preventDefault();
    if (!businessId) return;
    setError("");
    setCreating(true);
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
      setCopied(false);
      setShowCreate(false);
      setForm({
        branchId: branchId || "",
        serviceId: "",
        staffId: "",
        customerName: "",
        customerEmail: "",
        customerPhone: "",
        notes: "",
      });
      if (branchId) loadOverview(branchId);
      if (form.branchId && form.branchId !== branchId) {
        setBranchId(form.branchId);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setCreating(false);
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
      await loadOverview(branchId);
      if (selected?.id === id) {
        const d = await api.get(`/businesses/${businessId}/queue/tickets/${id}`);
        setSelected(d.ticket);
        const h = await api.get(`/businesses/${businessId}/queue/tickets/${id}/history`);
        setHistory(h.history || []);
      }
    } catch (e) {
      setError(e.message);
    }
  }

  async function openDetail(ticket) {
    setSelected(ticket);
    setHistory([]);
    if (!businessId) return;
    try {
      const h = await api.get(`/businesses/${businessId}/queue/tickets/${ticket.id}/history`);
      setHistory(h.history || []);
    } catch {
      setHistory([]);
    }
  }

  if (!businessId) return <p className="muted">Loading workspace...</p>;

  const waiting = overview?.waiting || [];
  const serving = overview?.serving || [];
  const current = serving.find((t) => t.status === "SERVING") || serving[0];
  const businessName = ctx?.business?.name || lastCreated?.ticket?.business?.name || "your business";
  const customerUrl =
    lastCreated && origin
      ? `${origin}/queue/T-${lastCreated.ticket.ticketNumber}?token=${encodeURIComponent(lastCreated.managementToken)}`
      : "";

  async function copyCustomerLink() {
    if (!customerUrl) return;
    try {
      await navigator.clipboard.writeText(customerUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div className="page-title-row">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <img src={IMAGES.patientQueue} alt="" className="title-thumb" />
          <div>
            <h1>Queue management</h1>
            <p className="lede">Manage walk-in queue tickets for {ctx?.business?.name || "your business"}. The queue works independently of appointments.</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            aria-label="Branch"
            style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 10px", background: "var(--surface-solid)" }}
          >
            <option value="">Select branch</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <button className="btn ghost small" onClick={() => loadOverview(branchId)} disabled={!branchId || loading}>
            Refresh
          </button>
          <button
            className="btn small"
            onClick={() => { setForm((f) => ({ ...f, branchId: branchId || "" })); setShowCreate(true); }}
            disabled={!branchId}
          >
            + New ticket
          </button>
          <button className="btn small dark" onClick={callNext} disabled={!branchId || waiting.length === 0}>
            Call next
          </button>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      {lastCreated && (
        <section className="panel ticket-confirm">
          <div className="panel-head">
            <span className="step">Queue ticket created</span>
            <h2>Customer confirmation</h2>
          </div>
          <div className="ticket-confirm-grid">
            <div className="ticket-stub">
              <span className="ticket-stub-label">Queue number</span>
              <span className="ticket-stub-number">#{lastCreated.ticket.ticketNumber}</span>
              <span className={`badge ${statusLabel(lastCreated.ticket.status)}`}>{statusLabel(lastCreated.ticket.status)}</span>
            </div>
            <div className="ticket-confirm-info">
              <div className="ticket-confirm-row"><span className="muted">Business</span><strong>{businessName}</strong></div>
              <div className="ticket-confirm-row"><span className="muted">Branch</span><strong>{lastCreated.ticket.branch?.name || "—"}</strong></div>
              <div className="ticket-confirm-row"><span className="muted">Service</span><strong>{lastCreated.ticket.service?.name || "Walk-in (no service selected)"}</strong></div>
              {lastCreated.ticket.staff?.name && (
                <div className="ticket-confirm-row"><span className="muted">Staff</span><strong>{lastCreated.ticket.staff.name}</strong></div>
              )}
              <div className="ticket-confirm-row">
                <span className="muted">Position in queue</span>
                <strong>{lastCreated.position ? `#${lastCreated.position}` : "Now serving"}</strong>
              </div>
              <div className="ticket-confirm-row">
                <span className="muted">Estimated waiting time</span>
                <strong>~{lastCreated.estimatedWaitMinutes} min (estimate)</strong>
              </div>
              <p className="muted estimate-note">
                {lastCreated.estimateNote ||
                  "This is an estimate only, not a guarantee. It uses the customers ahead and service durations."}
                {lastCreated.estimateBasis
                  ? ` (${lastCreated.estimateBasis.customersAhead} ahead; average service time here about ${lastCreated.estimateBasis.averageServiceMinutes} min.)`
                  : ""}
              </p>
            </div>
          </div>
          <div className="ticket-confirm-link">
            <label htmlFor="customer-link">Customer tracking link (private token included)</label>
            <div className="actions">
              <input id="customer-link" readOnly value={customerUrl || "Preparing link..."} onFocus={(e) => e.target.select()} />
              <button className="btn ghost small" type="button" onClick={copyCustomerLink} disabled={!customerUrl}>
                {copied ? "Copied ✓" : "Copy link"}
              </button>
              {customerUrl && (
                <a className="btn small" href={customerUrl} target="_blank" rel="noreferrer">
                  Open customer view ↗
                </a>
              )}
            </div>
            <p className="muted" style={{ fontSize: 12 }}>
              Share this private link with the customer. It expires {new Date(lastCreated.managementTokenExpiresAt).toLocaleString()}.
              The customer sees only this ticket — never other customers&apos; details.
            </p>
            <details className="token-details">
              <summary>Show management token</summary>
              <code style={{ wordBreak: "break-all", fontSize: 12 }}>{lastCreated.managementToken}</code>
            </details>
          </div>
          <div className="actions">
            <button className="btn ghost small" type="button" onClick={() => setLastCreated(null)}>Dismiss</button>
          </div>
        </section>
      )}

      {showCreate && (
        <section className="panel">
          <div className="panel-head"><span className="step">New</span><h2>Create walk-in ticket</h2></div>
          <form onSubmit={createTicket} className="fields">
            <div className="field">
              <label htmlFor="t-branch">Branch</label>
              <select id="t-branch" required value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
                <option value="">Select</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="t-service">Service</label>
              <select id="t-service" value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })}>
                <option value="">None (walk-in)</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.durationMinutes} min)</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="t-staff">Staff</label>
              <select id="t-staff" value={form.staffId} onChange={(e) => setForm({ ...form, staffId: e.target.value })}>
                <option value="">None</option>
                {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="t-name">Customer name</label>
              <input id="t-name" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="t-email">Email</label>
              <input id="t-email" type="email" value={form.customerEmail} onChange={(e) => setForm({ ...form, customerEmail: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="t-phone">Phone</label>
              <input id="t-phone" value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} />
            </div>
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="t-notes">Notes</label>
              <input id="t-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="actions" style={{ gridColumn: "1 / -1" }}>
              <button className="btn" type="submit" disabled={creating}>{creating ? "Creating..." : "Create ticket"}</button>
              <button className="btn ghost" type="button" onClick={() => setShowCreate(false)}>Cancel</button>
            </div>
          </form>
        </section>
      )}

      {branchId && (
        <>
          <section className="panel queue-display-panel">
            <div className="queue-display queue-display-large" style={{ backgroundImage: `url(${IMAGES.hospitalChina})` }}>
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
            <div className="panel-head"><span className="step">Now serving</span><h2>Customers being served ({serving.length})</h2></div>
            {serving.length === 0 ? (
              <p className="empty">No one currently being served.</p>
            ) : (
              <div className="queue-serving-list">
                {serving.map((t) => (
                  <div key={t.id} className="queue-serving-card">
                    <div>
                      <strong className="queue-ticket-no">#{t.ticketNumber}</strong> {t.customerName || "Walk-in"}
                      <div className="muted" style={{ fontSize: 12 }}>
                        {t.service?.name || "Walk-in"} · {t.staff?.name || "Any staff"} · <span className={`badge ${statusLabel(t.status)}`}>{statusLabel(t.status)}</span>
                      </div>
                    </div>
                    <div className="actions">
                      {t.status === "CALLED" && (
                        <button className="btn small" onClick={() => action(t.id, "start")}>Start serving</button>
                      )}
                      {t.status === "CALLED" && (
                        <button className="btn ghost small" onClick={() => action(t.id, "skip")}>Skip</button>
                      )}
                      {t.status === "SERVING" && (
                        <button className="btn small" onClick={() => action(t.id, "complete")}>Complete service</button>
                      )}
                      <button className="btn ghost small" onClick={() => action(t.id, "cancel")}>Cancel</button>
                      <button className="btn ghost small" onClick={() => openDetail(t)}>Details</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <span className="step">Waiting</span>
              <h2>Waiting queue ({waiting.length})</h2>
            </div>
            {waiting.length === 0 ? (
              <p className="empty">No waiting customers.</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>Place</th><th>#</th><th>Customer</th><th>Service</th><th>Staff</th><th>Est. wait</th><th>Status</th><th></th></tr>
                  </thead>
                  <tbody>
                    {waiting.map((t) => (
                      <tr key={t.id}>
                        <td><strong>{t.position ?? "—"}</strong></td>
                        <td><strong>{t.ticketNumber}</strong></td>
                        <td>{t.customerName || "Walk-in"}<br /><span className="muted" style={{ fontSize: 12 }}>{t.customerPhone || t.customerEmail || ""}</span></td>
                        <td>{t.service?.name || "Walk-in"}</td>
                        <td>{t.staff?.name || "—"}</td>
                        <td>
                          {t.estimatedWaitMinutes != null ? `~${t.estimatedWaitMinutes} min (estimate)` : "—"}
                        </td>
                        <td><span className={`badge ${statusLabel(t.status)}`}>{statusLabel(t.status)}</span></td>
                        <td>
                          <div className="actions">
                            <button className="btn small" onClick={() => action(t.id, "start")}>Start</button>
                            <button className="btn ghost small" onClick={() => action(t.id, "skip")}>Skip</button>
                            <button className="btn ghost small" onClick={() => action(t.id, "cancel")}>Cancel</button>
                            <button className="btn ghost small" onClick={() => openDetail(t)}>Details</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="muted estimate-note">
              {overview?.estimateNote ||
                "Estimated wait is an estimate only, not a guarantee. It uses the customers ahead and service durations."}
              {overview?.averageServiceMinutes ? ` Average service time here: about ${overview.averageServiceMinutes} min.` : ""}
            </p>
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
                        <td>{t.service?.name || "Walk-in"}</td>
                        <td><span className={`badge ${statusLabel(t.status)}`}>{statusLabel(t.status)}</span></td>
                        <td className="muted" style={{ fontSize: 12 }}>{new Date(t.createdAt).toLocaleTimeString()}</td>
                        <td>
                          <div className="actions">
                            {t.status === "SKIPPED" && <button className="btn ghost small" onClick={() => action(t.id, "reopen")}>Reopen</button>}
                            {t.status === "CALLED" && <button className="btn ghost small" onClick={() => action(t.id, "start")}>Start</button>}
                            {t.status === "SERVING" && <button className="btn ghost small" onClick={() => action(t.id, "complete")}>Complete</button>}
                            {(t.status === "WAITING" || t.status === "CALLED" || t.status === "SERVING" || t.status === "SKIPPED") && (
                              <button className="btn ghost small" onClick={() => action(t.id, "cancel")}>Cancel</button>
                            )}
                            <button className="btn ghost small" onClick={() => openDetail(t)}>Details</button>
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

      {!branchId && !loading && (
        <section className="panel"><p className="empty">Add a branch first to open a queue.</p></section>
      )}

      {selected && (
        <section className="panel">
          <div className="panel-head"><span className="step">Details</span><h2>Ticket #{selected.ticketNumber}</h2></div>
          <div className="fields">
            <div><strong>Status:</strong> <span className={`badge ${statusLabel(selected.status)}`}>{statusLabel(selected.status)}</span></div>
            <div><strong>Customer:</strong> {selected.customerName || "Walk-in"}</div>
            <div><strong>Contact:</strong> {selected.customerPhone || selected.customerEmail || "—"}</div>
            <div><strong>Service:</strong> {selected.service?.name || "Walk-in"}</div>
            <div><strong>Staff:</strong> {selected.staff?.name || "—"}</div>
            <div><strong>Branch:</strong> {selected.branch?.name || "—"}</div>
            <div><strong>Created:</strong> {new Date(selected.createdAt).toLocaleString()}</div>
            {selected.cancellationReason && <div><strong>Cancellation reason:</strong> {selected.cancellationReason}</div>}
            {selected.notes && <div><strong>Notes:</strong> {selected.notes}</div>}
          </div>
          <div>
            <h3 style={{ fontSize: 15, marginBottom: 8 }}>History</h3>
            {history.length === 0 && <p className="muted" style={{ fontSize: 13 }}>Loading history...</p>}
            {history.length > 0 && (
              <ol className="timeline">
                {history.map((h) => (
                  <li key={h.id}>
                    <span className="timeline-dot" aria-hidden="true" />
                    <div>
                      <strong>{String(h.event).toLowerCase().replace(/_/g, " ")}</strong>
                      <span className="muted"> · {new Date(h.createdAt).toLocaleString()}</span>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {h.fromStatus ? `${statusLabel(h.fromStatus)} → ` : ""}{statusLabel(h.toStatus)} · by {String(h.actorType || "").toLowerCase().replace(/_/g, " ")}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="actions">
            <button className="btn ghost small" onClick={() => setSelected(null)}>Close</button>
          </div>
        </section>
      )}
    </div>
  );
}

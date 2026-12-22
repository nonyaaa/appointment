"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "../../../lib/api";

export default function QueueTicketPage({ params }) {
  const searchParams = useSearchParams();
  const reference = params?.reference;
  const [token, setToken] = useState(searchParams.get("token") || "");
  const [ticket, setTicket] = useState(null);
  const [position, setPosition] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    if (!reference || !token) {
      setError("Management token required.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1"}/queue-tickets/guest/${reference}`,
        { headers: { "X-Management-Token": token }, cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || data?.message || "Unable to load ticket.");
      setTicket(data.ticket);
      setPosition(data.position);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (token) load();
    // eslint-disable-next-line
  }, [token, reference]);

  return (
    <main className="wrap" style={{ maxWidth: 560, margin: "0 auto", padding: 24 }}>
      <div style={{ textAlign: "center", marginBottom: 12 }}>
        <img src="/pics/tickets.jpg" alt="Ticket" style={{ width: "100%", maxHeight: 160, objectFit: "cover", borderRadius: 12 }} />
      </div>
      <h1>Your queue ticket</h1>
      <p className="lede">Track your position and estimated wait time.</p>

      {!token && (
        <div className="panel">
          <div className="field">
            <label>Management token</label>
            <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste token" />
          </div>
          <div className="actions">
            <button className="btn" onClick={load}>Load ticket</button>
          </div>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {loading && <p className="muted">Loading...</p>}

      {ticket && (
        <section className="panel" style={{ textAlign: "center" }}>
          <div style={{ fontSize: 48, fontWeight: 800, color: "var(--accent)" }}>#{ticket.ticketNumber}</div>
          <h2 style={{ margin: "8px 0" }}>{ticket.status}</h2>
          <div style={{ display: "grid", gap: 8, textAlign: "left", marginTop: 16 }}>
            <div><strong>Service:</strong> {ticket.service?.name || "—"}</div>
            <div><strong>Branch:</strong> {ticket.branch?.name || "—"}</div>
            <div><strong>Position in queue:</strong> {position ?? "—"}</div>
            <div><strong>Estimated wait:</strong> {ticket.estimatedWaitMinutes != null ? `~${ticket.estimatedWaitMinutes} min (estimate)` : "— (estimate)"}</div>
            <div><strong>Created:</strong> {new Date(ticket.createdAt).toLocaleString()}</div>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
            Estimates are not guarantees. Your personal information is not shared with other customers.
          </p>
        </section>
      )}
    </main>
  );
}

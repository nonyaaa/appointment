"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { IMAGES } from "../../../lib/images";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";
const ACTIVE_STATUSES = ["WAITING", "CALLED", "SERVING"];
const POLL_MS = 15000;

function statusLabel(status) {
  return String(status || "").toLowerCase().replace(/_/g, " ");
}

export default function QueueTicketPage({ params }) {
  const searchParams = useSearchParams();
  const reference = params?.reference;
  const [token, setToken] = useState(searchParams.get("token") || "");
  const [inputToken, setInputToken] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const timerRef = useRef(null);

  const load = useCallback(
    async (silent = false) => {
      if (!reference || !token) {
        setError("Management token required.");
        return;
      }
      if (!silent) setLoading(true);
      try {
        const res = await fetch(`${BASE}/queue-tickets/guest/${encodeURIComponent(reference)}`, {
          headers: { "X-Management-Token": token },
          cache: "no-store",
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error?.message || body?.message || "Unable to load ticket.");
        setData(body);
        setUpdatedAt(new Date());
        setError("");
      } catch (e) {
        if (!silent) setError(e.message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [reference, token],
  );

  useEffect(() => {
    if (token) load();
  }, [token, load]);

  useEffect(() => {
    if (!token || !data) return undefined;
    if (!ACTIVE_STATUSES.includes(data.ticket?.status)) return undefined;
    timerRef.current = setInterval(() => load(true), POLL_MS);
    return () => clearInterval(timerRef.current);
  }, [token, data, load]);

  const ticket = data?.ticket;
  const position = data?.position;
  const isWaiting = ticket?.status === "WAITING";
  const isTurn = ticket?.status === "CALLED" || ticket?.status === "SERVING";

  let positionText = "Closed";
  if (isWaiting) positionText = position ? `Position ${position} in the queue` : "In the queue";
  else if (isTurn) positionText = ticket.status === "SERVING" ? "You are being served now" : "It is your turn — please go to the desk";
  else if (ticket?.status === "COMPLETED") positionText = "Service completed";
  else if (ticket?.status === "SKIPPED") positionText = "You were skipped — please speak to staff";
  else if (ticket?.status === "CANCELLED") positionText = "This ticket was cancelled";

  return (
    <main className="wrap" style={{ maxWidth: 720 }}>
      <div className="ticket-hero" style={{ backgroundImage: `url(${IMAGES.patientQueue})` }}>
        <div className="ticket-hero-content">
          <span className="badge">Queue ticket</span>
          <h1>Your place in line</h1>
          <p>Follow your queue number, status and estimated waiting time. This page updates by itself.</p>
        </div>
      </div>

      {!token && (
        <section className="panel">
          <div className="panel-head"><span className="step">Private access</span><h2>Enter your management token</h2></div>
          <div className="field">
            <label htmlFor="queue-token">Management token</label>
            <input
              id="queue-token"
              value={inputToken}
              onChange={(e) => setInputToken(e.target.value)}
              placeholder="Paste the token from your confirmation"
            />
          </div>
          <div className="actions">
            <button className="btn" type="button" onClick={() => setToken(inputToken.trim())} disabled={!inputToken.trim()}>
              Show my ticket
            </button>
          </div>
        </section>
      )}

      {error && (
        <div className="alert error" role="alert">
          <span>{error}{error === "Unable to load ticket." ? " Check your link or token and try again." : ""}</span>
          {token && (
            <button className="btn ghost small" type="button" onClick={() => load()} disabled={loading}>Try again</button>
          )}
        </div>
      )}
      {loading && !ticket && (
        <section className="ticket-card" aria-busy="true">
          <div className="ticket-card-main">
            <div style={{ display: "grid", gap: 8 }}>
              <span className="skeleton" style={{ width: 90, height: 12 }} />
              <span className="skeleton" style={{ width: 150, height: 58 }} />
            </div>
            <div style={{ display: "grid", gap: 8, justifyItems: "end" }}>
              <span className="skeleton" style={{ width: 80, height: 12 }} />
              <span className="skeleton" style={{ width: 170, height: 22 }} />
            </div>
          </div>
          <span className="skeleton" style={{ width: "100%", height: 66, borderRadius: 12 }} />
          <span className="skeleton" style={{ width: "100%", height: 110, borderRadius: 12 }} />
        </section>
      )}

      {ticket && (
        <section className="ticket-card">
          <div className="ticket-card-main">
            <div className="ticket-number-block">
              <span className="ticket-card-label">Queue number</span>
              <span className="ticket-number">#{ticket.ticketNumber}</span>
              <span className={`badge ${statusLabel(ticket.status)}`}>{statusLabel(ticket.status)}</span>
            </div>
            <div className="ticket-card-business">
              <span className="ticket-card-label">Business</span>
              <strong>{ticket.business?.name || "—"}</strong>
              <span className="muted">{ticket.branch?.name || "—"}</span>
            </div>
          </div>

          <div className="ticket-card-position">
            <strong>{positionText}</strong>
            {isWaiting && (
              <span className="muted">
                {data.estimateBasis?.customersAhead ?? 0} customer{(data.estimateBasis?.customersAhead ?? 0) === 1 ? "" : "s"} ahead of you
              </span>
            )}
          </div>

          <div className="ticket-detail-grid">
            <div>
              <span className="ticket-card-label">Service</span>
              <strong>{ticket.service?.name || "Walk-in (no service selected)"}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Staff</span>
              <strong>{ticket.staff?.name || "Any available staff"}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Estimated waiting time</span>
              <strong>
                {isWaiting && data.estimatedWaitMinutes != null
                  ? `~${data.estimatedWaitMinutes} min (estimate)`
                  : isTurn
                    ? "It's your turn now"
                    : "Not applicable"}
              </strong>
            </div>
            <div>
              <span className="ticket-card-label">Ticket status</span>
              <strong style={{ textTransform: "capitalize" }}>{statusLabel(ticket.status)}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Ticket created</span>
              <strong>{new Date(ticket.createdAt).toLocaleString()}</strong>
            </div>
            {ticket.calledAt && (
              <div>
                <span className="ticket-card-label">Called at</span>
                <strong>{new Date(ticket.calledAt).toLocaleString()}</strong>
              </div>
            )}
          </div>

          <p className="estimate-note">
            {data.estimateNote ||
              "This is an estimate only, not a guarantee. It uses the customers ahead of you and the duration of their services."}
            {isWaiting && data.estimateBasis
              ? ` Average service time here: about ${data.estimateBasis.averageServiceMinutes} min.`
              : ""}
          </p>

          <div className="ticket-card-footer">
            <span className="muted" style={{ fontSize: 12 }}>
              {updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : ""}
            </span>
            <button className="btn ghost small" type="button" onClick={() => load()} disabled={loading}>
              {loading ? "Refreshing..." : "Refresh now"}
            </button>
          </div>

          <p className="muted privacy-note">
            This page shows only your ticket. Other customers&apos; names and contact details are never shown.
            Keep your private link safe.
          </p>
        </section>
      )}

      <div className="actions" style={{ justifyContent: "center", marginTop: 16 }}>
        <a className="btn ghost small" href="/">Browse companies</a>
        <a className="btn ghost small" href="/account">My account</a>
        <a className="btn ghost small" href="/manage">Manage a booking</a>
      </div>
    </main>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, getSession } from "../../../lib/api";
import { IMAGES } from "../../../lib/images";

const ACTIVE_STATUSES = ["WAITING", "CALLED", "SERVING"];
const POLL_MS = 15000;

function statusLabel(status) {
  return String(status || "").toLowerCase().replace(/_/g, " ");
}

function referenceMatches(reference, ticket) {
  const wanted = String(reference || "").trim().toLowerCase();
  if (!wanted) return false;
  const number = String(ticket.ticketNumber);
  return (
    wanted === `t-${number}` ||
    wanted === `ticket-${number}` ||
    wanted === number ||
    wanted === String(ticket.id || "").toLowerCase()
  );
}

export default function QueueTicketPage({ params }) {
  const reference = params?.reference || "";
  const [ticket, setTicket] = useState(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [nextPath, setNextPath] = useState("");
  const timerRef = useRef(null);

  useEffect(() => {
    try {
      if (window.location.pathname.startsWith("/")) setNextPath(window.location.pathname);
    } catch {}
  }, []);

  const load = useCallback(
    async (silent = false) => {
      if (!getSession().accessToken) {
        setNeedsSignIn(true);
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const res = await api.get("/queue-tickets/mine");
        const match = (res.tickets || []).find((item) => referenceMatches(reference, item));
        if (match) {
          setTicket(match);
          setNeedsSignIn(false);
          setError("");
          setUpdatedAt(new Date());
        } else {
          setTicket(null);
          setError("No queue ticket matches this link for your account. Sign in with the email you gave the business.");
        }
      } catch (e) {
        if (e.status === 401) {
          setTicket(null);
          setNeedsSignIn(true);
        } else if (!silent) {
          setError(e.message || "Unable to load ticket.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [reference],
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!ticket || !ACTIVE_STATUSES.includes(ticket.status)) return undefined;
    timerRef.current = setInterval(() => load(true), POLL_MS);
    return () => clearInterval(timerRef.current);
  }, [ticket, load]);

  const signInHref = nextPath ? `/account?next=${encodeURIComponent(nextPath)}` : "/account";
  const registerHref = nextPath ? `/register?next=${encodeURIComponent(nextPath)}` : "/register";

  const position = ticket?.position;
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

      {needsSignIn && (
        <section className="panel signin-gate">
          <div className="panel-head">
            <span className="step">Account required</span>
            <h2>Sign in to track your queue ticket</h2>
          </div>
          <p className="lede">
            Queue tickets are linked to your account. Sign in or create an account with the email you gave the business.
          </p>
          <div className="actions">
            <a className="btn" href={signInHref}>Sign in</a>
            <a className="btn ghost" href={registerHref}>Create account</a>
          </div>
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>
            After you sign in, you come back to this ticket page. You can also see all your tickets in My account.
          </p>
        </section>
      )}

      {!needsSignIn && error && (
        <div className="alert error" role="alert">
          <span>{error}</span>
          <button className="btn ghost small" type="button" onClick={() => load()} disabled={loading}>Try again</button>
        </div>
      )}
      {loading && !ticket && !needsSignIn && (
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
                {ticket.estimateBasis?.customersAhead ?? 0} customer{(ticket.estimateBasis?.customersAhead ?? 0) === 1 ? "" : "s"} ahead of you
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
                {isWaiting && ticket.estimatedWaitMinutes != null
                  ? `~${ticket.estimatedWaitMinutes} min (estimate)`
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
            {ticket.estimateNote ||
              "This is an estimate only, not a guarantee. It uses the customers ahead of you and the duration of their services."}
            {isWaiting && ticket.estimateBasis
              ? ` Average service time here: about ${ticket.estimateBasis.averageServiceMinutes} min.`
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
          </p>
        </section>
      )}

      <div className="actions" style={{ justifyContent: "center", marginTop: 16 }}>
        <a className="btn ghost small" href="/">Browse companies</a>
        <a className="btn ghost small" href="/account">My account</a>
      </div>
    </main>
  );
}

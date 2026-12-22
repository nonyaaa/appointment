"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";

export default function OnboardingPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [readiness, setReadiness] = useState(null);
  const [business, setBusiness] = useState(ctx?.business || null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    if (!businessId) return;
    try {
      const r = await api.get(`/businesses/${businessId}/readiness`);
      setReadiness(r);
      const b = await api.get(`/businesses/${businessId}`);
      setBusiness(b.business || b);
    } catch (e) { setError(e.message); }
  }

  useEffect(() => { load(); }, [businessId]);

  async function publish() {
    setLoading(true);
    setError("");
    try {
      const r = await api.post(`/businesses/${businessId}/publish`, {});
      setBusiness(r.business || r);
      await load();
    } catch (e) {
      setError(e.message);
      try {
        const data = JSON.parse(e.message);
        // ignore
      } catch {}
    } finally { setLoading(false); }
  }

  async function unpublish() {
    setLoading(true);
    setError("");
    try {
      const r = await api.post(`/businesses/${businessId}/unpublish`, {});
      setBusiness(r.business || r);
      await load();
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <h1>Onboarding & publishing</h1>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="panel">
        <div className="panel-head"><span className="step">Status</span><h2>Publishing status</h2></div>
        <div>{business?.isPublished ? "Published" : "Draft"}</div>
        {business?.rejectedReason && <p className="error" role="alert">Publishing rejected: {business.rejectedReason}</p>}
        <div className="actions" style={{ marginTop: 8 }}>
          <button className="btn" onClick={publish} disabled={loading || readiness?.ready === false}>
            {loading ? "Working..." : "Publish"}
          </button>
          <button className="btn ghost" onClick={unpublish} disabled={loading || !business?.isPublished}>Unpublish</button>
        </div>
      </section>

      {readiness && (
        <section className="panel">
          <div className="panel-head"><span className="step">Readiness</span><h2>Readiness checklist</h2></div>
          <div>Ready: {readiness.ready ? "Yes" : "No"}</div>
          {readiness.missing?.length > 0 && (
            <div>
              <strong>Missing:</strong>
              <ul style={{ paddingLeft: 20 }}>
                {readiness.missing.map((m) => <li key={m}>{m}</li>)}
              </ul>
            </div>
          )}
          {readiness.branches?.length > 0 && (
            <div>
              <h3>Branches</h3>
              <ul style={{ paddingLeft: 20 }}>
                {readiness.branches.map((b) => (
                  <li key={b.branchId}>
                    {b.name} ({b.timezone}) — {b.ready ? "ready" : "missing: " + (b.missing || []).join(", ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {readiness.checks?.length > 0 && (
            <div>
              <h3>Checks</h3>
              <ul style={{ paddingLeft: 20 }}>
                {readiness.checks.map((c) => (
                  <li key={c.code}>{c.code}: {c.ready ? "OK" : c.message}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
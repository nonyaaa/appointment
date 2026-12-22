"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";

export default function BusinessPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [business, setBusiness] = useState(ctx?.business || null);
  const [categories, setCategories] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ name: "", categoryId: "", timezone: "", slotStepMinutes: 15, minNoticeMinutes: 0, maxAdvanceDays: 30, cancelCutoffMinutes: 0, rescheduleCutoffMinutes: 0 });

  useEffect(() => {
    if (!businessId) return;
    (async () => {
      try {
        const b = await api.get(`/businesses/${businessId}`);
        const biz = b.business || b;
        setBusiness(biz);
        setForm({
          name: biz.name || "",
          categoryId: biz.categoryId || "",
          timezone: biz.timezone || "",
          slotStepMinutes: biz.slotStepMinutes ?? 15,
          minNoticeMinutes: biz.minNoticeMinutes ?? 0,
          maxAdvanceDays: biz.maxAdvanceDays ?? 30,
          cancelCutoffMinutes: biz.cancelCutoffMinutes ?? 0,
          rescheduleCutoffMinutes: biz.rescheduleCutoffMinutes ?? 0,
        });
        const c = await api.get("/categories");
        setCategories(c.categories || []);
      } catch (e) { setError(e.message); }
    })();
  }, [businessId]);

  async function save(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const payload = { ...form };
      const numericFields = ["slotStepMinutes", "minNoticeMinutes", "maxAdvanceDays", "cancelCutoffMinutes", "rescheduleCutoffMinutes"];
      for (const k of numericFields) {
        if (payload[k] !== "" && payload[k] !== null && payload[k] !== undefined) {
          payload[k] = Number(payload[k]);
        }
      }
      if (payload.categoryId === "") payload.categoryId = null;
      Object.keys(payload).forEach((k) => { if (payload[k] === "" || payload[k] === undefined) delete payload[k]; });
      const r = await api.patch(`/businesses/${businessId}`, payload);
      setBusiness(r.business || r);
      setError("");
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div className="page-hero" style={{ backgroundImage: "url(/pics/choosing-pad.jpg)" }}>
        <div>
          <span className="badge">{business?.isPublished ? "Published" : "Draft"}</span>
          <h1>{business?.name || "Business profile"}</h1>
          <p>Update how your business appears and how bookings behave.</p>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <section className="panel">
        <form onSubmit={save} className="fields">
          <div className="field"><label>Name</label><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field">
            <label>Category</label>
            <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              <option value="">None</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="field"><label>Timezone</label><input required value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></div>
          <div className="field"><label>Slot step (min)</label><input type="number" value={form.slotStepMinutes} onChange={(e) => setForm({ ...form, slotStepMinutes: e.target.value })} /></div>
          <div className="field"><label>Min notice (min)</label><input type="number" value={form.minNoticeMinutes} onChange={(e) => setForm({ ...form, minNoticeMinutes: e.target.value })} /></div>
          <div className="field"><label>Max advance (days)</label><input type="number" value={form.maxAdvanceDays} onChange={(e) => setForm({ ...form, maxAdvanceDays: e.target.value })} /></div>
          <div className="field"><label>Cancel cutoff (min)</label><input type="number" value={form.cancelCutoffMinutes} onChange={(e) => setForm({ ...form, cancelCutoffMinutes: e.target.value })} /></div>
          <div className="field"><label>Reschedule cutoff (min)</label><input type="number" value={form.rescheduleCutoffMinutes} onChange={(e) => setForm({ ...form, rescheduleCutoffMinutes: e.target.value })} /></div>
          <div className="actions" style={{ gridColumn: "1 / -1" }}>
            <button className="btn" type="submit" disabled={loading}>{loading ? "Saving..." : "Save"}</button>
          </div>
        </form>
      </section>

      {business && (
        <section className="panel">
          <div className="panel-head"><span className="step">Info</span><h2>Current</h2></div>
          <div>Slug: {business.slug}</div>
          <div>Published: {business.isPublished ? "Yes" : "No"}</div>
          {business?.rejectedReason && <div>Rejection reason: {business.rejectedReason}</div>}
          <div>Role: {business.role}</div>
        </section>
      )}
    </div>
  );
}
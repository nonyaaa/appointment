"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api, fetchMe } from "../../../lib/api";

export default function SettingsPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [me, setMe] = useState(null);
  const [business, setBusiness] = useState(null);
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState(true);
  const [appointmentReminderMinutes, setAppointmentReminderMinutes] = useState(1440);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => { fetchMe().then(setMe).catch(() => {}); }, []);

  useEffect(() => {
    if (!businessId) return;
    api.get(`/businesses/${businessId}`).then((b) => {
      setBusiness(b.business || b);
      const bb = b.business || b;
      setEmailNotificationsEnabled(bb.emailNotificationsEnabled ?? true);
      setAppointmentReminderMinutes(bb.appointmentReminderMinutes ?? 1440);
    }).catch(() => {});
  }, [businessId]);

  async function savePrefs(e) {
    e.preventDefault();
    if (!businessId) return;
    setSaving(true);
    setMsg("");
    setErr("");
    try {
      const updated = await api.patch(`/businesses/${businessId}`, {
        emailNotificationsEnabled,
        appointmentReminderMinutes: Number(appointmentReminderMinutes),
      });
      setBusiness(updated.business || updated);
      setMsg("Saved.");
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <h1>Settings</h1>
      <section className="panel">
        <div className="panel-head"><span className="step">Account</span><h2>Your account</h2></div>
        {me && (
          <div>
            <div>Name: {me.name}</div>
            <div>Email: {me.email}</div>
            <div>Verified: {me.emailVerifiedAt ? "Yes" : "No"}</div>
          </div>
        )}
      </section>
      <section className="panel">
        <div className="panel-head"><span className="step">Business</span><h2>Business settings</h2></div>
        <p className="muted">Manage business profile, branches, services, staff and schedules from their dedicated pages.</p>
      </section>
      <section className="panel">
        <div className="panel-head"><span className="step">Notifications</span><h2>Notification preferences</h2></div>
        {!businessId && <p className="muted">Select a business to configure notifications.</p>}
        {businessId && (
          <form onSubmit={savePrefs} style={{ display: "grid", gap: 12, maxWidth: 420 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={emailNotificationsEnabled}
                onChange={(e) => setEmailNotificationsEnabled(e.target.checked)}
              />
              Enable email notifications
            </label>
            <div className="field">
              <label htmlFor="reminder">Reminder timing (minutes before appointment)</label>
              <input
                id="reminder"
                type="number"
                min={0}
                max={10080}
                value={appointmentReminderMinutes}
                onChange={(e) => setAppointmentReminderMinutes(e.target.value)}
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save preferences"}
            </button>
            {msg && <p className="muted">{msg}</p>}
            {err && <p className="error" role="alert">{err}</p>}
          </form>
        )}
      </section>
    </div>
  );
}

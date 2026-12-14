"use client";

import { useEffect, useState } from "react";
import { api, formatDateLong, formatTime } from "../../lib/api";

export default function ManagePage() {
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [services, setServices] = useState([]);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);

  useEffect(() => {
    api.get("/api/services").then(setServices).catch(() => {});
  }, []);

  async function lookup(e) {
    e && e.preventDefault();
    setError(""); setMessage(""); setBooking(null);
    if (!code || !email) { setError("Enter code and email."); return; }
    setLoading(true);
    try {
      const b = await api.get(`/api/appointments/${code}?email=${encodeURIComponent(email)}`);
      setBooking(b);
      setNewDate(b.date);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadSlots(d) {
    if (!d || !booking) return;
    setSlotsLoading(true);
    try {
      const res = await api.get(`/api/availability?date=${d}&serviceId=${booking.serviceId || services.find(s=>s.name===booking.service)?.id}`);
      setSlots(res.slots);
    } catch (e) {
      setSlots([]);
      setError(e.message);
    } finally {
      setSlotsLoading(false);
    }
  }

  useEffect(() => {
    if (newDate && booking) loadSlots(newDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newDate, booking]);

  async function cancel() {
    setError(""); setMessage("");
    setLoading(true);
    try {
      await api.patch(`/api/appointments/${code}/cancel`, { email });
      setMessage("Appointment cancelled.");
      setBooking((b) => (b ? { ...b, status: "cancelled" } : b));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function reschedule() {
    setError(""); setMessage("");
    if (!newDate || !newTime) { setError("Pick a new date and time."); return; }
    setLoading(true);
    try {
      const b = await api.patch(`/api/appointments/${code}/reschedule`, { email, date: newDate, time: newTime });
      setBooking(b);
      setMessage(`Rescheduled to ${formatDateLong(b.date)} ${formatTime(b.startTime)}.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <h1>Manage your booking</h1>
      <p className="lede">Enter your booking code and the email you used to cancel or reschedule.</p>

      <form className="panel" onSubmit={lookup}>
        <div className="fields">
          <div className="field">
            <label htmlFor="code">Booking code</label>
            <input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p style={{ color: "var(--ok)" }}>{message}</p>}
        <div className="actions">
          <button className="btn" type="submit" disabled={loading}>Look up</button>
        </div>
      </form>

      {booking && (
        <section className="panel">
          <h2>Your appointment</h2>
          <p>
            <strong>{booking.service}</strong> — {formatDateLong(booking.date)}, {formatTime(booking.startTime)} to {formatTime(booking.endTime)}.
          </p>
          <p className="muted">Status: {booking.status} · Party size: {booking.partySize}</p>
          {booking.status === "confirmed" && (
            <>
              <div className="actions" style={{ marginTop: 8 }}>
                <button className="btn ghost" onClick={cancel} disabled={loading}>Cancel appointment</button>
              </div>
              <div className="fields" style={{ marginTop: 12 }}>
                <div className="field">
                  <label htmlFor="nd">New date</label>
                  <input id="nd" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="nt">New time</label>
                  <select id="nt" value={newTime} onChange={(e) => setNewTime(e.target.value)}>
                    <option value="">Select a slot</option>
                    {slots.map((t) => <option key={t} value={t}>{formatTime(t)}</option>)}
                  </select>
                </div>
              </div>
              {slotsLoading && <p className="muted">Loading slots...</p>}
              <div className="actions" style={{ marginTop: 8 }}>
                <button className="btn" onClick={reschedule} disabled={loading || !newDate || !newTime}>Reschedule</button>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}

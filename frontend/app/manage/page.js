"use client";

import { useEffect, useState } from "react";
import { api, formatDateLong, formatTime } from "../../lib/api";

export default function ManagePage() {
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [newDate, setNewDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [slotStarts, setSlotStarts] = useState({});
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [newTime, setNewTime] = useState("");

  useEffect(() => {
    try {
      const savedCode = sessionStorage.getItem("slotwise-last-booking-code");
      if (savedCode) setCode(savedCode);
      const savedToken = sessionStorage.getItem("slotwise-management-token-" + savedCode);
      if (savedToken) setToken(savedToken);
    } catch {}
  }, []);

  async function lookup(e) {
    e && e.preventDefault();
    setError("");
    setMessage("");
    setBooking(null);
    if (!code || !token) {
      setError("Enter booking code and management token.");
      return;
    }
    setLoading(true);
    try {
      const b = await api.get(`/appointments/guest/${code}`, {
        "X-Management-Token": token,
      });
      const appointment = b.appointment || b;
      setBooking(appointment);
      setNewDate(appointment.localStartDate);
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
      const res = await api.get(
        `/public/businesses/${booking.businessId}/availability?branchId=${booking.branchId}&serviceId=${booking.serviceId}&from=${d}&to=${d}`
      );
      const day = (res.days || []).find((item) => item.date === d) || (res.days || [])[0];
      const nextSlots = (day?.slots || []).map((slot) => slot.localStart);
      const map = {};
      (day?.slots || []).forEach((slot) => {
        map[slot.localStart] = slot.start;
      });
      setSlots(nextSlots);
      setSlotStarts(map);
    } catch (e) {
      setSlots([]);
      setSlotStarts({});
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
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const b = await api.post(
        `/appointments/guest/${code}/cancel`,
        {},
        { "X-Management-Token": token }
      );
      const appointment = b.appointment || b;
      setBooking(appointment);
      setMessage("Appointment cancelled.");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function reschedule() {
    setError("");
    setMessage("");
    if (!newDate || !newTime) {
      setError("Pick a new date and time.");
      return;
    }
    const startsAt = slotStarts[newTime];
    if (!startsAt) {
      setError("Selected slot is no longer available.");
      return;
    }
    setLoading(true);
    try {
      const b = await api.post(
        `/appointments/guest/${code}/reschedule`,
        { startsAt },
        { "X-Management-Token": token }
      );
      const appointment = b.appointment || b;
      setBooking(appointment);
      setMessage(`Rescheduled to ${formatDateLong(appointment.localStartDate)} ${formatTime(appointment.localStartTime)}.`);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) loadSlots(newDate);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <div className="page-hero" style={{ backgroundImage: "url(/pics/choosing-pad.jpg)" }}>
        <div>
          <span className="badge">Manage booking</span>
          <h1>Manage your booking</h1>
          <p>Enter your booking code and management token to cancel or reschedule.</p>
        </div>
      </div>

      <form className="panel" onSubmit={lookup}>
        <div className="fields">
          <div className="field">
            <label htmlFor="code">Booking code</label>
            <input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </div>
          <div className="field">
            <label htmlFor="token">Management token</label>
            <input id="token" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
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
            <strong>{booking.service?.name || booking.service}</strong> — {formatDateLong(booking.localStartDate)}, {formatTime(booking.localStartTime)} to {formatTime(booking.localEndTime)}.
          </p>
          <p className="muted">Status: {booking.status} · Party size: {booking.partySize || 1}</p>
          {booking.status === "CONFIRMED" && (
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

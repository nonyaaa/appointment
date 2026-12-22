"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Calendar from "../../components/Calendar";
import { api, formatDateLong, formatPrice, formatTime, toISODate } from "../../lib/api";

function statusLabel(status) {
  return String(status || "").toLowerCase().replace(/_/g, " ");
}

function todayInTz(timeZone) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return toISODate(new Date());
  }
}

export default function ManagePage() {
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [booking, setBooking] = useState(null);
  const [businessInfo, setBusinessInfo] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);

  const [availability, setAvailability] = useState({});
  const [newDate, setNewDate] = useState(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [newSlot, setNewSlot] = useState(null);
  const [staffId, setStaffId] = useState("");
  const [rescheduleError, setRescheduleError] = useState("");
  const availReqRef = useRef(0);

  const lookup = useCallback(async (lookupCode = code, lookupToken = token, silent = false) => {
    setError("");
    setMessage("");
    if (!lookupCode || !lookupToken) {
      setError("Enter your booking code and management token.");
      return;
    }
    if (!silent) {
      setLoading(true);
      setBooking(null);
    }
    try {
      const b = await api.get(`/appointments/guest/${lookupCode.trim()}`, {
        "X-Management-Token": lookupToken.trim(),
      });
      const appointment = b.appointment || b;
      setBooking(appointment);
      setNewDate(null);
      setNewSlot(null);
      setStaffId("");
      setRescheduleError("");
      setConfirmCancel(false);
      try {
        sessionStorage.setItem("slotwise-management-token-" + appointment.bookingReference, lookupToken.trim());
        sessionStorage.setItem("slotwise-last-booking-code", appointment.bookingReference);
      } catch {}
    } catch (e) {
      setError(e.message);
      setBooking(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [code, token]);

  useEffect(() => {
    let initialCode = "";
    let initialToken = "";
    try {
      const params = new URLSearchParams(window.location.search);
      initialCode = params.get("code") || "";
      initialToken = params.get("token") || "";
      if (!initialCode) {
        const savedCode = sessionStorage.getItem("slotwise-last-booking-code") || "";
        initialCode = savedCode;
        if (!initialToken && savedCode) {
          initialToken = sessionStorage.getItem("slotwise-management-token-" + savedCode) || "";
        }
      }
    } catch {}
    if (initialCode) setCode(initialCode.toUpperCase());
    if (initialToken) setToken(initialToken);
    if (initialCode && initialToken) lookup(initialCode.toUpperCase(), initialToken, true);
  }, [lookup]);

  useEffect(() => {
    if (!booking?.businessId) return;
    api
      .get(`/public/businesses/${booking.businessId}`)
      .then((res) => {
        const branch = (res.branches || []).find((b) => b.id === booking.branchId);
        setBusinessInfo({
          name: res.business?.name || "",
          branchAddress: branch?.address || "",
          branchName: branch?.name || booking.branch?.name || "",
        });
      })
      .catch(() => setBusinessInfo(null));
  }, [booking]);

  const loadAvailability = useCallback(async (appointment, restoreDate = null) => {
    const reqId = ++availReqRef.current;
    setSlotsLoading(true);
    setRescheduleError("");
    const from = todayInTz(appointment.timezone);
    const [fy, fm, fd] = from.split("-").map(Number);
    const to = toISODate(new Date(fy, fm - 1, fd + 30));
    try {
      const res = await api.get(
        `/public/businesses/${appointment.businessId}/availability?branchId=${appointment.branchId}&serviceId=${appointment.serviceId}&from=${from}&to=${to}`,
      );
      if (reqId !== availReqRef.current) return;
      const map = {};
      (res.days || []).forEach((d) => {
        map[d.date] = d;
      });
      setAvailability(map);
      setSlotsLoading(false);
      const firstOpen = Object.keys(map).sort().find((d) => (map[d].slots || []).length > 0) || null;
      const wanted = restoreDate && map[restoreDate]?.slots?.length ? restoreDate : firstOpen;
      setNewDate(wanted);
      setNewSlot(null);
      setStaffId("");
    } catch (e) {
      if (reqId !== availReqRef.current) return;
      setAvailability({});
      setSlotsLoading(false);
      setRescheduleError(e.message);
    }
  }, []);

  useEffect(() => {
    if (booking?.status === "CONFIRMED") loadAvailability(booking);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booking?.id, booking?.status]);

  async function cancel() {
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const b = await api.post(`/appointments/guest/${booking.bookingReference}/cancel`, {}, { "X-Management-Token": token.trim() });
      const appointment = b.appointment || b;
      setBooking(appointment);
      setConfirmCancel(false);
      setMessage("Appointment cancelled.");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function reschedule() {
    setRescheduleError("");
    setMessage("");
    if (!newDate || !newSlot) {
      setRescheduleError("Pick a new date and time.");
      return;
    }
    const staffForSlot =
      newSlot.staff.find((m) => m.id === staffId)?.id ||
      newSlot.staff.find((m) => m.id === booking.staffId)?.id ||
      newSlot.staff[0]?.id;
    setLoading(true);
    try {
      const b = await api.post(
        `/appointments/guest/${booking.bookingReference}/reschedule`,
        { startsAt: newSlot.start, staffId: staffForSlot },
        { "X-Management-Token": token.trim() },
      );
      const appointment = b.appointment || b;
      setBooking(appointment);
      setMessage(`Rescheduled to ${formatDateLong(appointment.localStartDate)} at ${formatTime(appointment.localStartTime)}.`);
      setNewSlot(null);
    } catch (e) {
      if (e.status === 409) {
        setRescheduleError("That time is no longer available. We refreshed the open times — please pick another.");
        setNewSlot(null);
        loadAvailability(booking, newDate);
      } else {
        setRescheduleError(e.message);
      }
    } finally {
      setLoading(false);
    }
  }

  const day = newDate ? availability[newDate] : null;
  const slots = (day?.slots || []).map((slot) => ({
    start: slot.start,
    time: slot.localStart,
    staff: slot.staff || [],
  }));

  return (
    <main className="wrap">
      <div className="page-hero" style={{ backgroundImage: "url(/pics/choosing-pad.jpg)" }}>
        <div>
          <span className="badge">Manage booking</span>
          <h1>Manage your booking</h1>
          <p>Enter your booking code and management token to see details, cancel or reschedule.</p>
        </div>
      </div>

      <form
        className="panel"
        onSubmit={(e) => { e.preventDefault(); lookup(); }}
        noValidate
      >
        <div className="fields">
          <div className="field">
            <label htmlFor="code">Booking code</label>
            <input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoComplete="off"
              placeholder="APT-XXXX-XXXX"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="token">Management token</label>
            <input
              id="token"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
              placeholder="Token from your confirmation"
              required
            />
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p className="alert success" role="status">{message}</p>}
        <div className="actions">
          <button className="btn" type="submit" disabled={loading}>
            {loading ? "Looking up..." : "Look up booking"}
          </button>
          <a className="btn ghost" href="/account">Sign in instead</a>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: 0 }}>
          Guest bookings are protected by the management token shown at booking. Keep it private.
        </p>
      </form>

      {loading && !booking && (
        <section className="panel" aria-busy="true">
          <div style={{ display: "grid", gap: 10 }}>
            <span className="skeleton" style={{ width: "45%", height: 24 }} />
            <span className="skeleton" style={{ width: "70%", height: 16 }} />
            <span className="skeleton" style={{ width: "100%", height: 90, borderRadius: 12 }} />
          </div>
        </section>
      )}

      {booking && (
        <section className="panel">
          <div className="panel-head">
            <span className="step">Your appointment</span>
            <h2>{booking.service?.name || booking.serviceName || "Appointment"}</h2>
            <span className={`badge ${statusLabel(booking.status).replace(" ", "_")}`}>{statusLabel(booking.status)}</span>
          </div>
          <div className="ticket-detail-grid">
            <div>
              <span className="ticket-card-label">When</span>
              <strong>{formatDateLong(booking.localStartDate)}, {formatTime(booking.localStartTime)}–{formatTime(booking.localEndTime)}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Business</span>
              <strong>{businessInfo?.name || "—"}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Branch</span>
              <strong>{businessInfo?.branchName || booking.branch?.name}{businessInfo?.branchAddress ? ` · ${businessInfo.branchAddress}` : ""}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Staff</span>
              <strong>{booking.staff?.name || booking.staffName || "Any available staff"}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Duration</span>
              <strong>{booking.service?.durationMinutes ? `${booking.service.durationMinutes} min` : "—"}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Price</span>
              <strong>{formatPrice(booking.service?.priceAmount)}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Booking code</span>
              <strong>{booking.bookingReference}</strong>
            </div>
            <div>
              <span className="ticket-card-label">Booked for</span>
              <strong>{booking.customer?.name || "—"}{booking.customer?.email ? ` · ${booking.customer.email}` : ""}</strong>
            </div>
            {booking.customer?.phone && (
              <div><span className="ticket-card-label">Phone</span><strong>{booking.customer.phone}</strong></div>
            )}
            {booking.customer?.notes && (
              <div><span className="ticket-card-label">Notes</span><strong>{booking.customer.notes}</strong></div>
            )}
            {booking.cancellationReason && (
              <div><span className="ticket-card-label">Cancellation reason</span><strong>{booking.cancellationReason}</strong></div>
            )}
          </div>

          {booking.status === "CONFIRMED" && (
            <>
              <div className="actions">
                {!confirmCancel ? (
                  <button className="btn ghost small" type="button" onClick={() => setConfirmCancel(true)} disabled={loading}>
                    Cancel appointment
                  </button>
                ) : (
                  <span className="inline-confirm">
                    <span>Cancel this appointment?</span>
                    <button className="btn small" type="button" onClick={cancel} disabled={loading}>
                      {loading ? "Cancelling..." : "Yes, cancel"}
                    </button>
                    <button className="btn ghost small" type="button" onClick={() => setConfirmCancel(false)}>Keep it</button>
                  </span>
                )}
              </div>

              <div className="reschedule-box">
                <h3 style={{ fontSize: 16 }}>Need another time? Reschedule</h3>
                <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                  Some businesses do not allow changes close to the start time.
                </p>
                {rescheduleError && <p className="error" role="alert">{rescheduleError}</p>}
                <div className="booking-calendar-row">
                  <Calendar
                    selected={newDate}
                    onSelect={(iso) => { setNewDate(iso); setNewSlot(null); setStaffId(""); setRescheduleError(""); }}
                    availableDays={
                      slotsLoading
                        ? null
                        : Object.fromEntries(Object.values(availability).map((d) => [d.date, (d.slots || []).length]))
                    }
                    loading={slotsLoading}
                  />
                  <div className="booking-times">
                    {slotsLoading && (
                      <div className="slots" aria-label="Checking availability">
                        {[1, 2, 3, 4].map((i) => (
                          <span key={i} className="skeleton" style={{ height: 40, borderRadius: 10 }} />
                        ))}
                      </div>
                    )}
                    {!slotsLoading && !newDate && <p className="empty">No open days in the next 30 days. Please contact the business.</p>}
                    {!slotsLoading && newDate && (
                      <>
                        <div className="times-head">
                          <strong>{formatDateLong(newDate)}</strong>
                          <span className="muted" style={{ fontSize: 13 }}>{slots.length ? `${slots.length} open times` : ""}</span>
                        </div>
                        {slots.length === 0 && (
                          <p className="empty">
                            {day?.holidayName ? `Closed for ${day.holidayName}.` : "No open times on this day. Pick another day."}
                          </p>
                        )}
                        {slots.length > 0 && (
                          <div className="slots" role="group" aria-label="New time">
                            {slots.map((slot) => (
                              <button
                                key={slot.start}
                                type="button"
                                className="slot"
                                aria-pressed={newSlot?.start === slot.start}
                                onClick={() => {
                                  setNewSlot(slot);
                                  setRescheduleError("");
                                  const preferred = slot.staff.find((m) => m.id === booking.staffId) || slot.staff[0];
                                  setStaffId(preferred?.id || "");
                                }}
                              >
                                {formatTime(slot.time)}
                              </button>
                            ))}
                          </div>
                        )}
                        {newSlot && newSlot.staff.length > 1 && (
                          <div className="field" style={{ marginTop: 12 }}>
                            <label htmlFor="manage-staff">Staff member</label>
                            <select id="manage-staff" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                              {newSlot.staff.map((m) => (
                                <option key={m.id} value={m.id}>{m.name}</option>
                              ))}
                            </select>
                          </div>
                        )}
                        {newSlot && newSlot.staff.length === 1 && (
                          <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>With {newSlot.staff[0].name}</p>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <div className="actions">
                  <button className="btn" type="button" onClick={reschedule} disabled={loading || !newDate || !newSlot}>
                    {loading ? "Rescheduling..." : "Confirm new time"}
                  </button>
                  <a className="btn ghost" href="/">Back to homepage</a>
                </div>
              </div>
            </>
          )}

          {booking.status !== "CONFIRMED" && (
            <div className="actions">
              <a className="btn" href="/">Book a new appointment</a>
              <a className="btn ghost" href="/account">My account</a>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

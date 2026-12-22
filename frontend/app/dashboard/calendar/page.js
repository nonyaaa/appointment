"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api, formatTime } from "../../../lib/api";
import { IMAGES } from "../../../lib/images";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function CalendarPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [month, setMonth] = useState(() => new Date());
  const [appointments, setAppointments] = useState([]);
  const [selectedDate, setSelectedDate] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!businessId) return;
    const from = new Date(month.getFullYear(), month.getMonth(), 1).toISOString();
    const to = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59).toISOString();
    const params = new URLSearchParams();
    params.set("from", from);
    params.set("to", to);
    params.set("limit", "100");
    api.get(`/businesses/${businessId}/appointments?${params.toString()}`)
      .then((r) => setAppointments(r.appointments || []))
      .catch((e) => setError(e.message));
  }, [businessId, month]);

  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const today = new Date();
  const isToday = (d) =>
    d &&
    today.getFullYear() === month.getFullYear() &&
    today.getMonth() === month.getMonth() &&
    today.getDate() === d;

  function dateStrFor(d) {
    return `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  function apptsForDay(d) {
    const dateStr = dateStrFor(d);
    return appointments.filter((a) => a.localStartDate === dateStr);
  }

  const selectedStr = selectedDate ? dateStrFor(selectedDate) : null;
  const selectedAppts = selectedDate ? apptsForDay(selectedDate) : [];

  if (!businessId) return <p className="muted">Loading workspace...</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div className="page-title-row">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <img src={IMAGES.choosingPad} alt="" className="title-thumb" />
          <div>
            <h1>Calendar</h1>
            <p className="lede">See all appointments for {ctx?.business?.name || "your business"} by day.</p>
          </div>
        </div>
        <div className="actions">
          <button className="btn ghost small" onClick={() => { setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1)); setSelectedDate(null); }}>‹ Prev</button>
          <strong>{month.toLocaleString("default", { month: "long", year: "numeric" })}</strong>
          <button className="btn ghost small" onClick={() => { setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1)); setSelectedDate(null); }}>Next ›</button>
          <button className="btn small" onClick={() => { setMonth(new Date()); setSelectedDate(new Date().getDate()); }}>Today</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="panel cal-panel">
        <div className="cal-month-grid">
          {WEEKDAYS.map((d) => (
            <div key={d} className="cal-month-head">{d}</div>
          ))}
          {cells.map((d, i) => {
            const list = d ? apptsForDay(d) : [];
            return (
              <button
                key={i}
                type="button"
                disabled={!d}
                onClick={() => d && setSelectedDate(d)}
                className={`cal-month-cell${selectedDate === d ? " selected" : ""}${isToday(d) ? " today" : ""}`}
              >
                {d && (
                  <>
                    <span className="cal-day-num">{d}</span>
                    {list.length > 0 && (
                      <span className="cal-pills">
                        {list.slice(0, 2).map((a) => (
                          <span key={a.id} className={`cal-pill status-${String(a.status).toLowerCase()}`}>
                            {a.localStartTime} {a.customer?.name || "Guest"}
                          </span>
                        ))}
                        {list.length > 2 && <span className="cal-more">+{list.length - 2} more</span>}
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </div>
        <div className="cal-legend">
          <span><i className="dot dot-accent" /> Day with appointments</span>
          <span><i className="dot dot-selected" /> Selected day</span>
          <span className="muted">{appointments.length} appointment{appointments.length === 1 ? "" : "s"} this month</span>
        </div>
      </section>

      {selectedDate && (
        <section className="panel">
          <div className="panel-head">
            <span className="step">Day</span>
            <h2>{selectedStr}</h2>
          </div>
          {selectedAppts.length === 0 && <p className="empty">No appointments on this day.</p>}
          {selectedAppts.length > 0 && (
            <div className="schedule-list">
              {selectedAppts
                .slice()
                .sort((a, z) => String(a.localStartTime).localeCompare(String(z.localStartTime)))
                .map((a) => (
                  <div key={a.id} className="schedule-row">
                    <div className="schedule-time">{formatTime(a.localStartTime)}</div>
                    <div className={`schedule-bar status-${String(a.status).toLowerCase()}`}>
                      <div>
                        <strong>{a.customer?.name || "Guest"} · {a.service?.name}</strong>
                        <div className="muted">{a.staff?.name || "Any staff"} · {formatTime(a.localStartTime)}–{formatTime(a.localEndTime)}</div>
                      </div>
                      <span className={`badge ${String(a.status).toLowerCase()}`}>{String(a.status).toLowerCase()}</span>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

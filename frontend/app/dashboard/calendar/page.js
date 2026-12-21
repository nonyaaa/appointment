"use client";

import { useEffect, useState } from "react";
import { useBusiness } from "../layout";
import { api } from "../../../lib/api";

export default function CalendarPage() {
  const ctx = useBusiness();
  const businessId = ctx?.businessId;
  const [month, setMonth] = useState(new Date());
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

  function countForDay(d) {
    const dateStr = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return appointments.filter((a) => a.localStartDate === dateStr).length;
  }

  const selectedStr = selectedDate
    ? `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(selectedDate).padStart(2, "0")}`
    : null;
  const selectedAppts = selectedStr ? appointments.filter((a) => a.localStartDate === selectedStr) : [];

  if (!businessId) return <p className="muted">Select a business.</p>;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <h1>Calendar</h1>
        <button className="btn ghost small" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>Prev</button>
        <span className="muted">{month.toLocaleString("default", { month: "long", year: "numeric" })}</span>
        <button className="btn ghost small" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>Next</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="panel">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
          {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((d) => (
            <div key={d} className="muted" style={{ textAlign: "center", fontSize: 12 }}>{d}</div>
          ))}
          {cells.map((d, i) => (
            <button
              key={i}
              disabled={!d}
              onClick={() => d && setSelectedDate(d)}
              style={{
                minHeight: 60,
                border: "1px solid var(--line)",
                borderRadius: 8,
                background: selectedDate === d ? "var(--accent-soft)" : "var(--surface-solid)",
                cursor: d ? "pointer" : "default",
                padding: 4,
                textAlign: "left",
              }}
            >
              {d && (
                <>
                  <div style={{ fontWeight: 600 }}>{d}</div>
                  {countForDay(d) > 0 && <div className="badge" style={{ fontSize: 10 }}>{countForDay(d)}</div>}
                </>
              )}
            </button>
          ))}
        </div>
      </section>

      {selectedDate && (
        <section className="panel">
          <div className="panel-head"><span className="step">Day</span><h2>{selectedStr}</h2></div>
          {selectedAppts.length === 0 && <p className="empty">No appointments.</p>}
          <ul style={{ paddingLeft: 20 }}>
            {selectedAppts.map((a) => (
              <li key={a.id}>
                {a.localStartTime}–{a.localEndTime} · {a.customer?.name} · {a.service?.name} · {a.status}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
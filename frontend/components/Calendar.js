"use client";

import { useState } from "react";
import { toISODate } from "../lib/api";

const DAYS_AHEAD = 60;
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function parseIso(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/**
 * Month calendar. Pass `availableDays` (map of YYYY-MM-DD to slot count) to
 * mark open days with a dot and disable closed / fully booked days.
 */
export default function Calendar({ selected, onSelect, availableDays = null, loading = false }) {
  const [view, setView] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + DAYS_AHEAD);

  const knownDates = availableDays ? Object.keys(availableDays).sort() : null;
  const knownLastIso = knownDates && knownDates.length ? knownDates[knownDates.length - 1] : null;
  const maxAllowed = knownLastIso ? parseIso(knownLastIso) : maxDate;

  const year = view.getFullYear();
  const month = view.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));

  function isDisabled(d) {
    if (!d) return true;
    const dd = new Date(d);
    dd.setHours(0, 0, 0, 0);
    if (dd < today || dd > maxAllowed) return true;
    if (availableDays) {
      const iso = toISODate(d);
      return !(availableDays[iso] > 0);
    }
    return false;
  }

  const canPrev = new Date(year, month - 1, 1) >= new Date(today.getFullYear(), today.getMonth(), 1);
  const canNext = new Date(year, month + 1, 1) <= new Date(maxAllowed.getFullYear(), maxAllowed.getMonth(), 1);

  return (
    <div className="calendar-wrap">
      <div className="calendar">
        <div className="cal-head">
          <button type="button" className="cal-nav" disabled={!canPrev} onClick={() => setView(new Date(year, month - 1, 1))} aria-label="Previous month">‹</button>
          <strong>{view.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</strong>
          <button type="button" className="cal-nav" disabled={!canNext} onClick={() => setView(new Date(year, month + 1, 1))} aria-label="Next month">›</button>
        </div>
        <div className="cal-grid cal-weekdays" aria-hidden="true">
          {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
        </div>
        <div className="cal-grid" role="group" aria-label="Choose a date" aria-busy={loading}>
          {cells.map((d, i) => {
            if (!d) return <span key={`e${i}`} className="cal-cell empty" />;
            const iso = toISODate(d);
            const disabled = isDisabled(d);
            const isSelected = selected === iso;
            const isToday = toISODate(today) === iso;
            const count = availableDays && availableDays[iso] > 0 ? availableDays[iso] : 0;
            const label = availableDays
              ? `${d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}${count ? `, ${count} times available` : ", no times available"}`
              : d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
            return (
              <button
                key={iso}
                type="button"
                disabled={disabled}
                className={`cal-cell${isSelected ? " selected" : ""}${isToday ? " today" : ""}${count ? " has-slots" : ""}`}
                onClick={() => !disabled && onSelect(iso)}
                aria-label={label}
                aria-pressed={isSelected}
                title={availableDays ? (count ? `${count} available times` : "No available times") : undefined}
              >
                {d.getDate()}
                {count > 0 && <span className="cal-slot-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {availableDays && (
          <div className="cal-legend" style={{ marginTop: 10 }}>
            <span><span className="dot dot-accent" /> Open days with times</span>
            {loading && <span>Checking availability…</span>}
          </div>
        )}
      </div>
    </div>
  );
}

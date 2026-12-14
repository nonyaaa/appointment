"use client";

import { useEffect, useState } from "react";
import { toISODate } from "../lib/api";

const DAYS_AHEAD = 60;
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export default function Calendar({ selected, onSelect }) {
  const [view, setView] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + DAYS_AHEAD);

  const year = view.getFullYear();
  const month = view.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));

  function isDisabled(d) {
    if (!d) return true;
    const dd = new Date(d); dd.setHours(0,0,0,0);
    return dd < today || dd > maxDate;
  }

  const canPrev = new Date(year, month - 1, 1) >= new Date(today.getFullYear(), today.getMonth(), 1);
  const canNext = new Date(year, month + 1, 1) <= new Date(maxDate.getFullYear(), maxDate.getMonth(), 1);

  return (
    <div className="calendar">
      <div className="cal-head">
        <button type="button" className="cal-nav" disabled={!canPrev} onClick={() => setView(new Date(year, month - 1, 1))} aria-label="Previous month">‹</button>
        <strong>{view.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</strong>
        <button type="button" className="cal-nav" disabled={!canNext} onClick={() => setView(new Date(year, month + 1, 1))} aria-label="Next month">›</button>
      </div>
      <div className="cal-grid cal-weekdays">
        {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
      </div>
      <div className="cal-grid">
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} className="cal-cell empty" />;
          const iso = toISODate(d);
          const disabled = isDisabled(d);
          const isSelected = selected === iso;
          const isToday = toISODate(today) === iso;
          return (
            <button
              key={iso}
              type="button"
              disabled={disabled}
              className={`cal-cell${isSelected ? " selected" : ""}${isToday ? " today" : ""}`}
              onClick={() => !disabled && onSelect(iso)}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

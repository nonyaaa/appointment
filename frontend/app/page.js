"use client";

import { useEffect, useMemo, useState } from "react";
import Calendar from "../components/Calendar";
import { api, formatDateLong, formatPrice, formatTime, toISODate } from "../lib/api";

const DAYS_AHEAD = 14;

export default function BookingPage() {
  const [facilities, setFacilities] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [selectedFacility, setSelectedFacility] = useState(null);
  const [selectedOrg, setSelectedOrg] = useState(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [search, setSearch] = useState("");

  const [services, setServices] = useState([]);
  const [days, setDays] = useState([]);
  const [serviceId, setServiceId] = useState(null);
  const [date, setDate] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [time, setTime] = useState(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "", notes: "" });
  const [partySize, setPartySize] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(null);
  const [orgsLoading, setOrgsLoading] = useState(false);

  useEffect(() => {
    const now = new Date();
    setDays(
      Array.from(
        { length: DAYS_AHEAD },
        (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)
      )
    );
    api
      .get("/api/facilities")
      .then(setFacilities)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!selectedFacility) {
      setOrganizations([]);
      return;
    }
    setOrgsLoading(true);
    api
      .get(`/api/organizations?facilityId=${selectedFacility.id}`)
      .then(setOrganizations)
      .catch((e) => setError(e.message))
      .finally(() => setOrgsLoading(false));
  }, [selectedFacility]);

  useEffect(() => {
    if (!selectedOrg) {
      setServices([]);
      return;
    }
    api
      .get(`/api/services?organizationId=${selectedOrg.id}`)
      .then(setServices)
      .catch((e) => setError(e.message));
  }, [selectedOrg]);

  async function loadSlots(d = date, sid = serviceId) {
    if (!d || !sid) return;
    setSlotsLoading(true);
    setTime(null);
    try {
      const res = await api.get(`/api/availability?date=${d}&serviceId=${sid}`);
      setSlots(res.slots);
      setError("");
    } catch (e) {
      setSlots([]);
      setError(e.message);
    } finally {
      setSlotsLoading(false);
    }
  }

  useEffect(() => {
    loadSlots();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, serviceId]);

  const service = services.find((s) => s.id === serviceId);
  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const booking = await api.post("/api/appointments", { serviceId, date, time, partySize, ...form });
      setConfirmed(booking);
    } catch (err) {
      setError(err.message);
      if (err.status === 409) loadSlots();
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setConfirmed(null);
    setServiceId(null);
    setDate(null);
    setTime(null);
    setSlots([]);
    setForm({ name: "", email: "", phone: "", notes: "" });
    setPartySize(1);
  }

  function backToCompanies() {
    setSelectedOrg(null);
    reset();
  }

  function chooseFacility(f) {
    setSelectedFacility(f);
    setSelectedOrg(null);
    reset();
    setSearch("");
    setCategoriesOpen(false);
  }

  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return organizations;
    return organizations.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        (o.description || "").toLowerCase().includes(q) ||
        (o.location || "").toLowerCase().includes(q)
    );
  }, [organizations, search]);

  if (confirmed) {
    return (
      <main className="wrap">
        <section className="panel confirm" aria-live="polite">
          <span className="badge">Confirmed</span>
          <h1>You are booked, {confirmed.name.split(" ")[0]}.</h1>
          <p className="lede">
            {confirmed.service} on {formatDateLong(confirmed.date)}, {formatTime(confirmed.startTime)} to{" "}
            {formatTime(confirmed.endTime)}.
          </p>
          <div className="summary">
            Your booking code
            <div className="code">{confirmed.code}</div>
            Keep it to cancel or change this appointment.
          </div>
          <div className="actions">
            <button className="btn" onClick={reset}>
              Book another
            </button>
          </div>
        </section>
      </main>
    );
  }

  // Booking flow after selecting an organization
  if (selectedOrg) {
    return (
      <main className="wrap">
        <div>
          <h1>Book an appointment</h1>
          <p className="lede">
            {selectedFacility?.name} → {selectedOrg.name}
          </p>
        </div>
        <div className="actions" style={{ marginBottom: 12 }}>
          <button className="btn ghost small" onClick={backToCompanies}>
            Back to companies
          </button>
        </div>

        <section className="panel">
          <div className="panel-head">
            <span className="step">Step 1</span>
            <h2>Choose a service</h2>
          </div>
          <div className="svc-list">
            {services.map((s) => (
              <button
                key={s.id}
                type="button"
                className="svc"
                aria-pressed={serviceId === s.id}
                onClick={() => setServiceId(s.id)}
              >
                <span className="svc-name">{s.name}</span>
                <span className="muted">{s.description}</span>
                <span className="svc-meta">
                  {s.durationMin} min · {formatPrice(s.priceCents)}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="panel" data-locked={!serviceId}>
          <div className="panel-head">
            <span className="step">Step 2</span>
            <h2>Pick a day and time</h2>
          </div>
          <Calendar selected={date} onSelect={setDate} />
          {date && (
            <div className="slots" role="group" aria-label="Time">
              {slots.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="slot"
                  aria-pressed={time === t}
                  onClick={() => setTime(t)}
                >
                  {formatTime(t)}
                </button>
              ))}
            </div>
          )}
          {date && !slotsLoading && slots.length === 0 && (
            <p className="empty">No times left on this day. Try another date.</p>
          )}
        </section>

        <form className="panel" data-locked={!time} onSubmit={submit}>
          <div className="panel-head">
            <span className="step">Step 3</span>
            <h2>Your details</h2>
          </div>
          <div className="fields">
            <div className="field">
              <label htmlFor="name">Full name</label>
              <input id="name" required value={form.name} onChange={update("name")} autoComplete="name" />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" required value={form.email} onChange={update("email")} autoComplete="email" />
            </div>
            <div className="field">
              <label htmlFor="phone">Phone (optional)</label>
              <input id="phone" type="tel" value={form.phone} onChange={update("phone")} autoComplete="tel" />
            </div>
            <div className="field full">
              <label htmlFor="notes">Notes (optional)</label>
              <textarea id="notes" value={form.notes} onChange={update("notes")} />
            </div>
            <div className="field">
              <label htmlFor="party">Party size</label>
              <select id="party" value={partySize} onChange={(e) => setPartySize(Number(e.target.value))}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? "person" : "people"}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {service && date && time && (
            <div className="summary">
              {service.name}, {formatDateLong(date)} at {formatTime(time)} ({service.durationMin} min)
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions">
            <button className="btn" type="submit" disabled={saving || !time}>
              {saving ? "Booking..." : "Confirm appointment"}
            </button>
          </div>
        </form>
      </main>
    );
  }

  // Category sidebar + companies
  return (
    <>
      <section className="hero">
        <h1>Book an appointment in minutes</h1>
        <p>Discover top companies across facilities. Pick a category, search, and book instantly.</p>
        <div className="badge-row">
          <span className="pill">⚡ Instant booking</span>
          <span className="pill">📅 Live availability</span>
          <span className="pill">✉️ Email confirmations</span>
        </div>
      </section>
      <div className="browse">
      <aside className="sidebar">
        <button
          type="button"
          className="sidebar-toggle"
          onClick={() => setCategoriesOpen((o) => !o)}
          aria-expanded={categoriesOpen}
        >
          Choose a category
        </button>
        {categoriesOpen && (
          <div className="sidebar-list">
            {facilities.map((f) => (
              <button
                key={f.id}
                type="button"
                className="sidebar-item"
                aria-pressed={selectedFacility?.id === f.id}
                onClick={() => chooseFacility(f)}
              >
                {f.name}
              </button>
            ))}
          </div>
        )}
      </aside>

      <main className="wrap" style={{ flex: 1, minWidth: 0 }}>
        <div>
          <h2 style={{ fontSize: 22 }}>Browse companies</h2>
          <p className="lede">
            {selectedFacility
              ? `${selectedFacility.name} — choose a company.`
              : "Choose a category on the left to see companies."}
          </p>
        </div>

        <section className="panel">
          <div className="panel-head">
            <span className="step">Search</span>
            <h2>Find a company</h2>
          </div>
          <div className="field">
            <input
              type="search"
              placeholder="Search by name, service or location"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              disabled={!selectedFacility}
            />
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <span className="step">Companies</span>
            <h2>{selectedFacility ? selectedFacility.name : "Select a category"}</h2>
          </div>
          {orgsLoading && <p className="muted">Loading companies...</p>}
          {!selectedFacility && <p className="empty">Choose a category on the left.</p>}
          {selectedFacility && !orgsLoading && filteredOrgs.length === 0 && (
            <p className="empty">No companies match your search.</p>
          )}
          <div className="org-grid">
            {filteredOrgs.map((o) => (
              <button
                key={o.id}
                type="button"
                className="org-card"
                onClick={() => setSelectedOrg(o)}
              >
                <span className="org-name">{o.name}</span>
                <span className="muted">{o.description}</span>
                <span className="svc-meta">
                  {o.location} · {o.rating ? `${o.rating}★` : ""}
                </span>
              </button>
            ))}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </main>
    </div>
    </>
  );
}
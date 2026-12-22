"use client";

import { useEffect, useMemo, useState } from "react";
import Calendar from "../components/Calendar";
import {
  api,
  formatDateLong,
  formatPrice,
  formatTime,
  getSession,
  toISODate,
} from "../lib/api";
import { IMAGES } from "../lib/images";

const DAYS_AHEAD = 14;

const FEATURES = [
  {
    title: "Book in a few taps",
    text: "Pick a company, branch and service, then choose a live time slot that fits your day.",
    image: IMAGES.choosingPad,
  },
  {
    title: "Join the walk-in queue",
    text: "Get a ticket number and follow your position and estimated wait from your phone.",
    image: IMAGES.patientQueue,
  },
  {
    title: "Clear status screens",
    text: "Reception screens show who is being served next, without sharing personal details.",
    image: IMAGES.hospitalChina,
  },
  {
    title: "Reminders and updates",
    text: "Get booking confirmations, changes and reminders by email before your visit.",
    image: IMAGES.tickets,
  },
];

export default function BookingPage() {
  const [categories, setCategories] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedBusiness, setSelectedBusiness] = useState(null);
  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState(null);
  const [search, setSearch] = useState("");

  const [services, setServices] = useState([]);
  const [days, setDays] = useState([]);
  const [serviceId, setServiceId] = useState(null);
  const [date, setDate] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [staffId, setStaffId] = useState(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(null);
  const [businessesLoading, setBusinessesLoading] = useState(false);
  const [branchesLoading, setBranchesLoading] = useState(false);

  useEffect(() => {
    const now = new Date();
    setDays(
      Array.from(
        { length: DAYS_AHEAD },
        (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)
      )
    );
    api
      .get("/categories")
      .then((res) => setCategories(res.categories || []))
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setBusinessesLoading(true);
    const params = new URLSearchParams();
    if (selectedCategory) params.set("categoryId", selectedCategory.id);
    if (search.trim()) params.set("q", search.trim());
    const qs = params.toString();
    api
      .get(`/public/businesses${qs ? `?${qs}` : ""}`)
      .then((res) => setBusinesses(res.businesses || []))
      .catch((e) => setError(e.message))
      .finally(() => setBusinessesLoading(false));
  }, [selectedCategory, search]);

  useEffect(() => {
    if (!selectedBusiness) {
      setBranches([]);
      return;
    }
    setBranchesLoading(true);
    api
      .get(`/public/businesses/${selectedBusiness.id}`)
      .then((res) => {
        const activeBranches = (res.branches || []).filter((b) => b.isActive);
        setBranches(activeBranches);
        if (activeBranches.length === 1) setSelectedBranch(activeBranches[0]);
      })
      .catch((e) => setError(e.message))
      .finally(() => setBranchesLoading(false));
  }, [selectedBusiness]);

  useEffect(() => {
    if (!selectedBusiness || !selectedBranch) {
      setServices([]);
      return;
    }
    api
      .get(`/public/businesses/${selectedBusiness.id}/branches/${selectedBranch.id}/services`)
      .then((res) => setServices((res.services || []).filter((s) => s.isActive)))
      .catch((e) => setError(e.message));
  }, [selectedBusiness, selectedBranch]);

  async function loadSlots(d = date, sid = serviceId, branch = selectedBranch, business = selectedBusiness) {
    if (!d || !sid || !branch || !business) return;
    setSlotsLoading(true);
    setSelectedSlot(null);
    setStaffId(null);
    try {
      const res = await api.get(
        `/public/businesses/${business.id}/availability?branchId=${branch.id}&serviceId=${sid}&from=${d}&to=${d}`
      );
      const day = (res.days || []).find((item) => item.date === d) || (res.days || [])[0];
      const nextSlots = (day?.slots || []).map((slot) => ({
        time: slot.localStart,
        start: slot.start,
        staff: slot.staff || [],
      }));
      setSlots(nextSlots);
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
  }, [date, serviceId, selectedBranch, selectedBusiness]);

  const service = services.find((s) => s.id === serviceId);
  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const session = getSession();
      const payload = {
        businessId: selectedBusiness.id,
        branchId: selectedBranch.id,
        serviceId,
        startsAt: selectedSlot.start,
        staffId: staffId || undefined,
        customerNotes: form.notes || null,
      };
      if (!session.accessToken) {
        payload.guestName = form.name;
        payload.guestEmail = form.email;
        payload.guestPhone = form.phone || null;
      }
      const booking = await api.post("/appointments", payload);
      const appointment = booking.appointment || booking;
      setConfirmed({
        name: appointment.customer?.name || form.name,
        service: appointment.service?.name || service?.name,
        date: appointment.localStartDate || date,
        startTime: appointment.localStartTime || selectedSlot.time,
        endTime: appointment.localEndTime || "",
        code: appointment.bookingReference,
      });
      if (booking.managementToken) {
        try {
          sessionStorage.setItem("slotwise-management-token-" + appointment.bookingReference, booking.managementToken);
          sessionStorage.setItem("slotwise-last-booking-code", appointment.bookingReference);
        } catch {}
      }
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
    setSelectedSlot(null);
    setSlots([]);
    setStaffId(null);
    setForm({ name: "", email: "", phone: "", notes: "" });
  }

  function backToCompanies() {
    setSelectedBusiness(null);
    setSelectedBranch(null);
    reset();
  }

  function chooseCategory(c) {
    setSelectedCategory(c);
    setSelectedBusiness(null);
    setSelectedBranch(null);
    reset();
  }

  const filteredBusinesses = useMemo(() => businesses, [businesses]);

  const steps = [
    { label: "Branch", done: Boolean(selectedBranch) },
    { label: "Service", done: Boolean(serviceId) },
    { label: "Date & time", done: Boolean(selectedSlot) },
    { label: "Details", done: false },
  ];
  const activeStep = !selectedBranch ? 0 : !serviceId ? 1 : !selectedSlot ? 2 : 3;

  if (confirmed) {
    return (
      <main className="wrap">
        <section className="panel confirm" aria-live="polite">
          <div className="confirm-banner" style={{ backgroundImage: `url(${IMAGES.tickets})` }}>
            <span className="badge">Confirmed</span>
          </div>
          <h1>You are booked, {confirmed.name.split(" ")[0]}.</h1>
          <p className="lede">
            {confirmed.service} on {formatDateLong(confirmed.date)}, {formatTime(confirmed.startTime)} to{" "}
            {confirmed.endTime ? formatTime(confirmed.endTime) : ""}.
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
            <a className="btn ghost" href="/manage">Manage booking</a>
          </div>
        </section>
      </main>
    );
  }

  if (selectedBusiness) {
    return (
      <main className="wrap">
        <div className="biz-banner biz-banner-plain">
          <button className="btn ghost small banner-back" onClick={backToCompanies}>← Back to companies</button>
          <div className="biz-banner-text">
            <span className="badge">{selectedCategory?.name || selectedBusiness.categoryName || "Company"}</span>
            <h1>{selectedBusiness.name}</h1>
            <p>{selectedBranch ? selectedBranch.name : "Choose a branch to start"}</p>
          </div>
        </div>

        <ol className="stepper" aria-label="Booking steps">
          {steps.map((s, i) => (
            <li key={s.label} className={`stepper-item${i === activeStep ? " current" : ""}${s.done ? " done" : ""}`}>
              <span className="stepper-dot">{s.done ? "✓" : i + 1}</span>
              <span>{s.label}</span>
            </li>
          ))}
        </ol>

        {!selectedBranch && (
          <section className="panel">
            <div className="panel-head">
              <span className="step">Step 1</span>
              <h2>Choose a branch</h2>
            </div>
            {branchesLoading && <p className="muted">Loading branches...</p>}
            <div className="org-grid">
              {branches.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className="org-card"
                  onClick={() => setSelectedBranch(b)}
                >
                  <span className="org-name">{b.name}</span>
                  <span className="muted">{b.address}</span>
                  <span className="svc-meta">{b.timezone}</span>
                </button>
              ))}
            </div>
            {!branchesLoading && branches.length === 0 && (
              <p className="empty">No active branches available.</p>
            )}
          </section>
        )}

        {selectedBranch && (
          <>
            <section className="panel">
              <div className="panel-head">
                <span className="step">Step 2</span>
                <h2>Choose a service</h2>
              </div>
              <div className="svc-list">
                {services.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="svc"
                    aria-pressed={serviceId === s.id}
                    onClick={() => {
                      setServiceId(s.id);
                      setSelectedSlot(null);
                      setDate(null);
                    }}
                  >
                    <span className="svc-name">{s.name}</span>
                    <span className="muted">{s.description}</span>
                    <span className="svc-meta">
                      {s.durationMinutes} min · {formatPrice(s.priceAmount)}
                    </span>
                  </button>
                ))}
              </div>
              {services.length === 0 && <p className="empty">No services available at this branch.</p>}
            </section>

            <section className="panel" data-locked={!serviceId}>
              <div className="panel-head">
                <span className="step">Step 3</span>
                <h2>Pick a day and time</h2>
              </div>
              <Calendar selected={date} onSelect={setDate} />
              {date && (
                <div className="slots" role="group" aria-label="Time">
                  {slotsLoading && <p className="muted">Checking availability...</p>}
                  {slots.map((slot) => (
                    <button
                      key={slot.start}
                      type="button"
                      className="slot"
                      aria-pressed={selectedSlot?.start === slot.start}
                      onClick={() => {
                        setSelectedSlot(slot);
                        setStaffId(slot.staff?.[0]?.id || null);
                      }}
                    >
                      {formatTime(slot.time)}
                    </button>
                  ))}
                </div>
              )}
              {date && !slotsLoading && slots.length === 0 && (
                <p className="empty">No times left on this day. Try another date.</p>
              )}
              {selectedSlot && selectedSlot.staff && selectedSlot.staff.length > 1 && (
                <div className="field" style={{ marginTop: 12 }}>
                  <label htmlFor="staff">Staff member</label>
                  <select
                    id="staff"
                    value={staffId || ""}
                    onChange={(e) => setStaffId(e.target.value)}
                  >
                    {selectedSlot.staff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </section>

            <div className="booking-two-col">
              <form className="panel" data-locked={!selectedSlot} onSubmit={submit}>
                <div className="panel-head">
                  <span className="step">Step 4</span>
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
                </div>
                {error && <p className="error" role="alert">{error}</p>}
                <div className="actions">
                  <button className="btn" type="submit" disabled={saving || !selectedSlot}>
                    {saving ? "Booking..." : "Confirm appointment"}
                  </button>
                </div>
              </form>

              <aside className="panel summary-card">
                <div className="panel-head">
                  <span className="step">Summary</span>
                  <h2>Booking summary</h2>
                </div>
                <div className="summary-row">
                  <span className="muted">Business</span>
                  <strong>{selectedBusiness.name}</strong>
                </div>
                <div className="summary-row">
                  <span className="muted">Branch</span>
                  <strong>{selectedBranch.name}</strong>
                </div>
                <div className="summary-row">
                  <span className="muted">Service</span>
                  <strong>{service ? service.name : "Not chosen"}</strong>
                </div>
                <div className="summary-row">
                  <span className="muted">When</span>
                  <strong>{date ? `${formatDateLong(date)}${selectedSlot ? `, ${formatTime(selectedSlot.time)}` : ""}` : "Not chosen"}</strong>
                </div>
                <div className="summary-row">
                  <span className="muted">Duration</span>
                  <strong>{service ? `${service.durationMinutes} min` : "—"}</strong>
                </div>
                <div className="summary-total">
                  <span>Total</span>
                  <strong>{service ? formatPrice(service.priceAmount) : "—"}</strong>
                </div>
                <p className="muted" style={{ fontSize: 12 }}>You can cancel or reschedule with your booking code.</p>
              </aside>
            </div>
          </>
        )}
      </main>
    );
  }

  return (
    <main>
      <section className="hero hero-photo" style={{ backgroundImage: `url(${IMAGES.aurora})` }}>
        <div className="hero-content">
          <span className="pill">Slotwise · Booking made simple</span>
          <h1>Book an appointment in minutes</h1>
          <p>Discover top companies, pick a service and time that suits you, and get instant email confirmation.</p>
          <div className="badge-row">
            <span className="pill">⚡ Instant booking</span>
            <span className="pill">📅 Live availability</span>
            <span className="pill">🎟️ Walk-in queue tickets</span>
            <span className="pill">✉️ Email reminders</span>
          </div>
          <div className="actions" style={{ marginTop: 18 }}>
            <a className="btn light" href="#browse">Browse companies</a>
            <a className="btn ghost-light" href="/dashboard">Staff dashboard</a>
          </div>
        </div>
      </section>

      <section className="wrap" style={{ paddingBlock: "8px 0" }}>
        <div className="feature-grid">
          {FEATURES.map((f) => (
            <article key={f.title} className="feature-card">
              <div className="feature-img" style={{ backgroundImage: `url(${f.image})` }} />
              <div className="feature-body">
                <h3>{f.title}</h3>
                <p className="muted">{f.text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="wrap" id="browse">
        <div>
          <h2 style={{ fontSize: 26 }}>Browse companies</h2>
          <p className="lede">Choose a category, then pick a company to see live appointment times.</p>
        </div>

        <div className="chip-row" role="group" aria-label="Categories">
          <button
            type="button"
            className="chip"
            aria-pressed={!selectedCategory}
            onClick={() => chooseCategory(null)}
          >
            All companies
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              className="chip"
              aria-pressed={selectedCategory?.id === c.id}
              onClick={() => chooseCategory(c)}
            >
              {c.name}
            </button>
          ))}
        </div>

        <section className="panel">
          <div className="field">
            <input
              type="search"
              placeholder="Search by name, service or location"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </section>

        <section>
          <div className="section-head">
            <span className="step">Companies</span>
            <h2>{selectedCategory ? selectedCategory.name : "All published companies"}</h2>
          </div>
          {businessesLoading && (
            <div className="org-grid">
              {[1, 2, 3].map((i) => (
                <div key={i} className="org-card" aria-hidden="true">
                  <span className="skeleton" style={{ width: "100%", height: 130 }} />
                  <span className="skeleton" style={{ width: "60%", height: 18 }} />
                  <span className="skeleton" style={{ width: "40%", height: 12 }} />
                </div>
              ))}
            </div>
          )}
          {!businessesLoading && filteredBusinesses.length === 0 && (
            <p className="empty">No companies match your search.</p>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="org-grid">
            {filteredBusinesses.map((o) => (
              <button
                key={o.id}
                type="button"
                className={`org-card org-card-design cat-${(o.categoryName || "other").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                onClick={() => { setSelectedBusiness(o); setSelectedBranch(null); setServiceId(null); setDate(null); reset(); }}
              >
                <span className="org-cover-design">
                  <span className="org-monogram" aria-hidden="true">{o.name.trim().charAt(0).toUpperCase()}</span>
                  <span className="org-design-pill">{o.categoryName || "Service business"}</span>
                </span>
                <span className="org-body">
                  <span className="org-name">{o.name}</span>
                  <span className="muted">{o.categoryName || "Company"}</span>
                  <span className="svc-meta">{o.timezone}</span>
                  <span className="org-cta">Book now →</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <div className="section-head">
            <span className="step">Made for every service business</span>
            <h2>One booking flow, many kinds of visits</h2>
          </div>
          <div className="gallery-strip">
            <div className="gallery-item">
              <div className="gallery-img" style={{ backgroundImage: `url(${IMAGES.barber})` }} />
              <div className="gallery-caption"><strong>Barbershops &amp; salons</strong><span className="muted">Cuts, colour, grooming and styling</span></div>
            </div>
            <div className="gallery-item">
              <div className="gallery-img" style={{ backgroundImage: `url(${IMAGES.hospital})` }} />
              <div className="gallery-caption"><strong>Clinics &amp; practices</strong><span className="muted">Consultations, check-ups and therapy</span></div>
            </div>
            <div className="gallery-item">
              <div className="gallery-img" style={{ backgroundImage: `url(${IMAGES.aurora})` }} />
              <div className="gallery-caption"><strong>Spas &amp; wellness</strong><span className="muted">Massage, nails and self-care visits</span></div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

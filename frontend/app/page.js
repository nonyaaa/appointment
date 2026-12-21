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

const DAYS_AHEAD = 14;

export default function BookingPage() {
  const [categories, setCategories] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedBusiness, setSelectedBusiness] = useState(null);
  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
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
  const [partySize, setPartySize] = useState(1);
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
    if (!selectedCategory) {
      setBusinesses([]);
      return;
    }
    setBusinessesLoading(true);
    const params = new URLSearchParams();
    params.set("categoryId", selectedCategory.id);
    if (search.trim()) params.set("q", search.trim());
    api
      .get(`/public/businesses?${params.toString()}`)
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
    setPartySize(1);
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
    setSearch("");
    setCategoriesOpen(false);
  }

  const filteredBusinesses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return businesses;
    return businesses.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        (o.categoryName || "").toLowerCase().includes(q)
    );
  }, [businesses, search]);

  if (confirmed) {
    return (
      <main className="wrap">
        <section className="panel confirm" aria-live="polite">
          <span className="badge">Confirmed</span>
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
          </div>
        </section>
      </main>
    );
  }

  if (selectedBusiness) {
    return (
      <main className="wrap">
        <div>
          <h1>Book an appointment</h1>
          <p className="lede">
            {selectedCategory?.name} → {selectedBusiness.name}
            {selectedBranch ? ` → ${selectedBranch.name}` : ""}
          </p>
        </div>
        <div className="actions" style={{ marginBottom: 12 }}>
          <button className="btn ghost small" onClick={backToCompanies}>
            Back to companies
          </button>
        </div>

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
                      {s.durationMinutes} min · {formatPrice(s.priceAmount)}
                    </span>
                  </button>
                ))}
              </div>
              {services.length === 0 && <p className="empty">No services available at this branch.</p>}
            </section>

            <section className="panel" data-locked={!serviceId}>
              <div className="panel-head">
                <span className="step">Step 2</span>
                <h2>Pick a day and time</h2>
              </div>
              <Calendar selected={date} onSelect={setDate} />
              {date && (
                <div className="slots" role="group" aria-label="Time">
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

            <form className="panel" data-locked={!selectedSlot} onSubmit={submit}>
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
              </div>
              {service && date && selectedSlot && (
                <div className="summary">
                  {service.name}, {formatDateLong(date)} at {formatTime(selectedSlot.time)} ({service.durationMinutes} min)
                </div>
              )}
              {error && <p className="error" role="alert">{error}</p>}
              <div className="actions">
                <button className="btn" type="submit" disabled={saving || !selectedSlot}>
                  {saving ? "Booking..." : "Confirm appointment"}
                </button>
              </div>
            </form>
          </>
        )}
      </main>
    );
  }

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
              {categories.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="sidebar-item"
                  aria-pressed={selectedCategory?.id === f.id}
                  onClick={() => chooseCategory(f)}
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
              {selectedCategory
                ? `${selectedCategory.name} — choose a company.`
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
                disabled={!selectedCategory}
              />
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <span className="step">Companies</span>
              <h2>{selectedCategory ? selectedCategory.name : "Select a category"}</h2>
            </div>
            {businessesLoading && (
              <div className="org-grid">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="org-card" aria-hidden="true">
                    <span className="skeleton" style={{ width: "60%", height: 18 }} />
                    <span className="skeleton" style={{ width: "40%", height: 12 }} />
                    <span className="skeleton" style={{ width: "30%", height: 12 }} />
                  </div>
                ))}
              </div>
            )}
            {!selectedCategory && <p className="empty">Choose a category on the left.</p>}
            {selectedCategory && !businessesLoading && filteredBusinesses.length === 0 && (
              <p className="empty">No companies match your search.</p>
            )}
            <div className="org-grid">
              {filteredBusinesses.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className="org-card"
                  onClick={() => setSelectedBusiness(o)}
                >
                  <span className="org-name">{o.name}</span>
                  <span className="muted">{o.categoryName}</span>
                  <span className="svc-meta">{o.timezone}</span>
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

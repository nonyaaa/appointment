"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Calendar from "../components/Calendar";
import {
  api,
  fetchMe,
  formatDateLong,
  formatPrice,
  formatTime,
  getSession,
  toISODate,
} from "../lib/api";
import Link from "next/link";
import { CalendarArt, ClinicArt, QueueArt, ReminderArt, SalonArt, SpaArt } from "../components/LandingArt";

const DRAFT_KEY = "slotwise-booking-draft";
const MARQUEE = [
  "Barbershops",
  "Beauty studios",
  "Clinics",
  "Dental care",
  "Spas & wellness",
  "Fitness",
  "Auto care",
  "Professional services",
  "Tutoring",
  "Walk-in queues",
];
const HOW_STEPS = [
  {
    no: "01",
    icon: "search",
    title: "Find your place",
    text: "Search by name, service or area. Compare branches and see today's hours at a glance.",
  },
  {
    no: "02",
    icon: "calendar",
    title: "Tap an open time",
    text: "Pick a service, then a day and time. Open slots come straight from the branch schedule.",
  },
  {
    no: "03",
    icon: "check",
    title: "Arrive and relax",
    text: "Get your booking code and an email reminder before the visit. Change plans any time from your account.",
  },
];

function StepIcon({ name }) {
  const props = {
    width: 22,
    height: 22,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
  };
  if (name === "search") {
    return (
      <svg {...props}>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.4-3.4" />
      </svg>
    );
  }
  if (name === "calendar") {
    return (
      <svg {...props}>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M8 3v4M16 3v4M3 10h18" />
        <path d="m9 15 2 2 4-4" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Backend opening hours use ISO weekdays: 1 = Monday ... 7 = Sunday. */
function branchToday(branch) {
  try {
    const name = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: branch.timezone || "UTC" }).format(new Date());
    const idx = WEEKDAY_NAMES.indexOf(name);
    return idx === 0 ? 7 : idx >= 1 ? idx : 1;
  } catch {
    const js = new Date().getDay();
    return js === 0 ? 7 : js;
  }
}

function weekdayName(isoDay) {
  return WEEKDAY_NAMES[isoDay === 7 ? 0 : isoDay] || "";
}

function dayHours(branch, dayOfWeek) {
  const entries = (branch.openingHours || [])
    .filter((h) => h.dayOfWeek === dayOfWeek)
    .sort((a, b) => a.opensAt.localeCompare(b.opensAt));
  if (entries.length === 0) return "Closed";
  return entries.map((h) => `${formatTime(h.opensAt)} – ${formatTime(h.closesAt)}`).join(", ");
}

function todayIsoFor(branch) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: branch.timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return toISODate(new Date());
  }
}

function upcomingHolidays(branch) {
  const start = todayIsoFor(branch);
  const endDate = new Date();
  endDate.setDate(endDate.getDate() + 14);
  const end = toISODate(endDate);
  return (branch.holidays || [])
    .filter((h) => h.date >= start && h.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function shortDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export default function BookingPage() {
  const [categories, setCategories] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedBusiness, setSelectedBusiness] = useState(null);
  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [businessesLoading, setBusinessesLoading] = useState(true);
  const [discoveryError, setDiscoveryError] = useState("");
  const [discoveryReload, setDiscoveryReload] = useState(0);
  const [branchesLoading, setBranchesLoading] = useState(false);

  const [services, setServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [serviceId, setServiceId] = useState(null);
  const [date, setDate] = useState(null);
  const [availability, setAvailability] = useState({});
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [staffId, setStaffId] = useState("");
  const [form, setForm] = useState({ notes: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(null);
  const [user, setUser] = useState(null);
  const [copied, setCopied] = useState("");

  const [hydrated, setHydrated] = useState(false);
  const draftRef = useRef(null);
  const restoredRef = useRef({ business: false, branch: false, service: false, slot: false });
  const availReqRef = useRef(0);
  const serviceIdRef = useRef(serviceId);

  useEffect(() => {
    serviceIdRef.current = serviceId;
  }, [serviceId]);

  // Restore an in-progress booking draft after mount (never during SSR).
  useEffect(() => {
    let draft = null;
    try {
      draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
    } catch {}
    if (draft) {
      draftRef.current = draft;
      if (draft.form?.notes) {
        setForm((f) => ({ ...f, notes: draft.form.notes }));
      }
      if (draft.date) setDate(draft.date);
      if (draft.staffId) setStaffId(draft.staffId);
    }
    setHydrated(true);

    api
      .get("/categories")
      .then((res) => setCategories(res.categories || []))
      .catch(() => {});
    if (getSession().accessToken) {
      fetchMe()
        .then((me) => setUser(me))
        .catch(() => {});
    }
  }, []);

  // Debounce search so we do not call the API on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setBusinessesLoading(true);
    setDiscoveryError("");
    const params = new URLSearchParams();
    if (selectedCategory) params.set("categoryId", selectedCategory.id);
    if (query) params.set("q", query);
    const qs = params.toString();
    let cancelled = false;
    api
      .get(`/public/businesses${qs ? `?${qs}` : ""}`)
      .then((res) => {
        if (!cancelled) setBusinesses(res.businesses || []);
      })
      .catch((e) => {
        if (!cancelled) {
          setDiscoveryError(e.message);
          setBusinesses([]);
        }
      })
      .finally(() => {
        if (!cancelled) setBusinessesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCategory, query, discoveryReload]);

  // Restore the business from the draft once the public list has loaded.
  useEffect(() => {
    if (!hydrated || restoredRef.current.business || businesses.length === 0) return;
    restoredRef.current.business = true;
    const wanted = draftRef.current?.businessId
      ? businesses.find((b) => b.id === draftRef.current.businessId)
      : null;
    if (wanted) {
      setSelectedBusiness(wanted);
    }
  }, [hydrated, businesses]);

  function chooseBusiness(o) {
    restoredRef.current.branch = false;
    restoredRef.current.service = false;
    restoredRef.current.slot = false;
    draftRef.current = null;
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {}
    setSelectedBusiness(o);
    setSelectedBranch(null);
    setBranches([]);
    setServices([]);
    setServiceId(null);
    setDate(null);
    setSelectedSlot(null);
    setStaffId("");
    setAvailability({});
    setError("");
    setConfirmed(null);
  }

  // Load branches when a business is selected.
  useEffect(() => {
    if (!selectedBusiness) {
      setBranches([]);
      return undefined;
    }
    setBranchesLoading(true);
    let cancelled = false;
    api
      .get(`/public/businesses/${selectedBusiness.id}`)
      .then((res) => {
        if (cancelled) return;
        const active = (res.branches || []).filter((b) => b.isActive);
        setBranches(active);
        setSelectedBranch((cur) => {
          if (cur && active.some((b) => b.id === cur.id)) return active.find((b) => b.id === cur.id);
          if (!restoredRef.current.branch) {
            restoredRef.current.branch = true;
            const wanted = draftRef.current?.branchId
              ? active.find((b) => b.id === draftRef.current.branchId)
              : null;
            if (wanted) return wanted;
          }
          if (active.length === 1) return active[0];
          return null;
        });
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setBranchesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBusiness]);

  // Load services for the selected branch.
  useEffect(() => {
    if (!selectedBusiness || !selectedBranch) {
      setServices([]);
      return undefined;
    }
    setServicesLoading(true);
    let cancelled = false;
    api
      .get(`/public/businesses/${selectedBusiness.id}/branches/${selectedBranch.id}/services`)
      .then((res) => {
        if (cancelled) return;
        const active = (res.services || []).filter((s) => s.isActive);
        setServices(active);
        const current = serviceIdRef.current;
        if (current && active.some((s) => s.id === current)) return;
        let wanted = null;
        if (!restoredRef.current.service) {
          restoredRef.current.service = true;
          wanted = draftRef.current?.serviceId
            ? active.find((s) => s.id === draftRef.current.serviceId)
            : null;
        }
        if (wanted) {
          setServiceId(wanted.id);
        } else {
          setServiceId(null);
          setDate(null);
          setSelectedSlot(null);
          setStaffId("");
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setServicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBusiness, selectedBranch]);

  const loadAvailability = useCallback(async (business, branch, svc, restore) => {
    const reqId = ++availReqRef.current;
    setAvailabilityLoading(true);
    setAvailabilityError("");
    const from = todayIsoFor(branch);
    const [fy, fm, fd] = from.split("-").map(Number);
    const to = toISODate(new Date(fy, fm - 1, fd + 30));
    try {
      const res = await api.get(
        `/public/businesses/${business.id}/availability?branchId=${branch.id}&serviceId=${svc}&from=${from}&to=${to}`,
      );
      if (reqId !== availReqRef.current) return;
      const map = {};
      (res.days || []).forEach((d) => {
        map[d.date] = d;
      });
      setAvailability(map);
      setAvailabilityLoading(false);
      if (restore && !restoredRef.current.slot) {
        restoredRef.current.slot = true;
        const draft = draftRef.current;
        if (draft?.date && map[draft.date]?.slots?.length) {
          setDate(draft.date);
          if (draft.selectedStart) {
            const slot = map[draft.date].slots.find(
              (s) => s.start === draft.selectedStart || s.localStart === draft.selectedStart,
            );
            if (slot) {
              setSelectedSlot({
                time: slot.localStart,
                endTime: slot.localEnd,
                start: slot.start,
                staff: slot.staff || [],
              });
              if (draft.staffId) setStaffId(draft.staffId);
            }
          }
        }
      }
    } catch (e) {
      if (reqId !== availReqRef.current) return;
      setAvailability({});
      setAvailabilityLoading(false);
      setAvailabilityError(e.message);
    }
  }, []);

  useEffect(() => {
    if (!selectedBusiness || !selectedBranch || !serviceId) {
      availReqRef.current += 1;
      setAvailability({});
      setAvailabilityLoading(false);
      setAvailabilityError("");
      return;
    }
    loadAvailability(selectedBusiness, selectedBranch, serviceId, true);
  }, [selectedBusiness, selectedBranch, serviceId, loadAvailability]);

  // Persist the booking draft in sessionStorage so leaving the page and
  // coming back keeps the chosen business, branch, service, day and form.
  useEffect(() => {
    if (!hydrated) return;
    try {
      if (confirmed || !selectedBusiness) {
        sessionStorage.removeItem(DRAFT_KEY);
        return;
      }
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          businessId: selectedBusiness.id,
          branchId: selectedBranch?.id || null,
          serviceId,
          date,
          selectedStart: selectedSlot?.start || null,
          staffId: staffId || null,
          form,
        }),
      );
    } catch {}
  }, [hydrated, confirmed, selectedBusiness, selectedBranch, serviceId, date, selectedSlot, staffId, form]);

  useEffect(() => {
    if (!confirmed) setCopied("");
  }, [confirmed]);

  const service = services.find((s) => s.id === serviceId);
  const update = (key) => (e) => {
    const value = e.target.value;
    setForm((f) => ({ ...f, [key]: value }));
  };

  const availableDays = useMemo(() => {
    const map = {};
    Object.values(availability).forEach((d) => {
      map[d.date] = (d.slots || []).length;
    });
    return map;
  }, [availability]);

  const nextAvailableDate = useMemo(
    () => Object.keys(availableDays).sort().find((d) => availableDays[d] > 0) || null,
    [availableDays],
  );

  const dayInfo = date ? availability[date] : null;
  const slots = (dayInfo?.slots || []).map((slot) => ({
    time: slot.localStart,
    endTime: slot.localEnd,
    start: slot.start,
    staff: slot.staff || [],
  }));

  function selectBranch(b) {
    if (selectedBranch?.id === b.id) return;
    setSelectedBranch(b);
    setDate(null);
    setSelectedSlot(null);
    setStaffId("");
    setError("");
  }

  function selectService(id) {
    if (serviceId === id) return;
    setServiceId(id);
    setDate(null);
    setSelectedSlot(null);
    setStaffId("");
    setError("");
  }

  function selectDate(iso) {
    setDate(iso);
    setSelectedSlot(null);
    setStaffId("");
    setError("");
  }

  async function refreshAfterConflict() {
    if (!selectedBusiness || !selectedBranch || !serviceId) return;
    await loadAvailability(selectedBusiness, selectedBranch, serviceId, false);
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (!selectedSlot) {
      setError("Choose a day and time before confirming.");
      return;
    }
    if (!user || !getSession().accessToken) {
      setError("Sign in to book an appointment. Your selection is saved.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        businessId: selectedBusiness.id,
        branchId: selectedBranch.id,
        serviceId,
        startsAt: selectedSlot.start,
        staffId: staffId || undefined,
        customerNotes: form.notes.trim() || null,
      };
      const booking = await api.post("/appointments", payload);
      const appointment = booking.appointment || booking;
      setConfirmed({
        name: appointment.customer?.name || user.name || "there",
        email: appointment.customer?.email || user.email || "",
        businessName: selectedBusiness.name,
        branchName: selectedBranch.name,
        branchAddress: selectedBranch.address || "",
        serviceName: appointment.service?.name || service?.name,
        staffName: appointment.staff?.name || selectedSlot.staff.find((m) => m.id === staffId)?.name || "",
        durationMinutes: appointment.service?.durationMinutes || service?.durationMinutes,
        priceAmount: appointment.service?.priceAmount ?? service?.priceAmount,
        currency: appointment.service?.currency || service?.currency || "USD",
        date: appointment.localStartDate || date,
        startTime: appointment.localStartTime || selectedSlot.time,
        endTime: appointment.localEndTime || selectedSlot.endTime || "",
        timezone: appointment.timezone || selectedBranch.timezone || "",
        notes: form.notes.trim(),
        code: appointment.bookingReference,
      });
      sessionStorage.setItem("slotwise-last-booking-code", appointment.bookingReference);
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {}
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err.status === 401) {
        setUser(null);
        setError("Your session ended. Sign in again to finish your booking. Your selection is saved.");
      } else if (err.status === 409) {
        setError("That time was just taken by another booking. We refreshed the open times — please pick another time.");
        setSelectedSlot(null);
        setStaffId("");
        refreshAfterConflict();
      } else if (err.status === 422) {
        setError(err.message || "This time can no longer be booked. Please pick another time.");
      } else {
        setError(err.message || "Could not complete the booking. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    restoredRef.current = { business: false, branch: false, service: false, slot: false };
    setConfirmed(null);
    setSelectedBusiness(null);
    setSelectedBranch(null);
    setBranches([]);
    setServices([]);
    setServiceId(null);
    setDate(null);
    setAvailability({});
    setSelectedSlot(null);
    setStaffId("");
    setForm({ notes: "" });
    setError("");
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {}
  }

  function backToCompanies() {
    setConfirmed(null);
    chooseBusinessClean(null);
  }

  function chooseBusinessClean(o) {
    restoredRef.current = { business: false, branch: false, service: false, slot: false };
    draftRef.current = null;
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {}
    setSelectedBusiness(o);
    setSelectedBranch(null);
    setBranches([]);
    setServices([]);
    setServiceId(null);
    setDate(null);
    setAvailability({});
    setSelectedSlot(null);
    setStaffId("");
    setError("");
  }

  function chooseCategory(c) {
    setSelectedCategory(c);
    chooseBusinessClean(null);
  }

  async function copyValue(text, key) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopied("");
    }
  }

  const steps = [
    { label: "Branch", done: Boolean(selectedBranch) },
    { label: "Service", done: Boolean(serviceId) },
    { label: "Date & time", done: Boolean(selectedSlot) },
    { label: "Details", done: false },
  ];
  const activeStep = !selectedBranch ? 0 : !serviceId ? 1 : !selectedSlot ? 2 : 3;
  const hasFilters = Boolean(selectedCategory || search.trim());

  if (confirmed) {
    return (
      <main className="wrap">
        <section className="panel confirm booking-confirm" aria-live="polite">
          <div className="confirm-banner ld-confirm-banner">
            <span className="badge confirmed">Confirmed</span>
          </div>
          <h1>You are booked, {String(confirmed.name || "there").split(" ")[0]}.</h1>
          <p className="lede">
            {confirmed.serviceName} at {confirmed.businessName} ({confirmed.branchName}) on{" "}
            {formatDateLong(confirmed.date)}, {formatTime(confirmed.startTime)}
            {confirmed.endTime ? ` to ${formatTime(confirmed.endTime)}` : ""}.
          </p>

          <div className="booking-confirm-grid">
            <div className="ticket-stub">
              <span className="ticket-stub-label">Booking code</span>
              <span className="code">{confirmed.code}</span>
              <button className="btn ghost small" type="button" onClick={() => copyValue(confirmed.code, "code")}>
                {copied === "code" ? "Copied ✓" : "Copy code"}
              </button>
            </div>
            <div className="ticket-confirm-info">
              <div className="ticket-confirm-row"><span className="muted">Business</span><strong>{confirmed.businessName}</strong></div>
              <div className="ticket-confirm-row"><span className="muted">Branch</span><strong>{confirmed.branchName}{confirmed.branchAddress ? ` · ${confirmed.branchAddress}` : ""}</strong></div>
              <div className="ticket-confirm-row"><span className="muted">Service</span><strong>{confirmed.serviceName}{confirmed.durationMinutes ? ` · ${confirmed.durationMinutes} min` : ""}</strong></div>
              {confirmed.staffName && (
                <div className="ticket-confirm-row"><span className="muted">Staff</span><strong>{confirmed.staffName}</strong></div>
              )}
              <div className="ticket-confirm-row"><span className="muted">When</span><strong>{formatDateLong(confirmed.date)}, {formatTime(confirmed.startTime)}{confirmed.endTime ? `–${formatTime(confirmed.endTime)}` : ""}</strong></div>
              <div className="ticket-confirm-row"><span className="muted">Price</span><strong>{formatPrice(confirmed.priceAmount)}</strong></div>
              <div className="ticket-confirm-row"><span className="muted">Booked for</span><strong>{confirmed.name}{confirmed.email ? ` · ${confirmed.email}` : ""}</strong></div>
              {confirmed.notes && (
                <div className="ticket-confirm-row"><span className="muted">Notes</span><strong>{confirmed.notes}</strong></div>
              )}
            </div>
          </div>

          <p className="muted" style={{ fontSize: 13 }}>
            This booking is linked to your account. You can cancel or reschedule it from{" "}
            <a href="/account">My account</a>.
          </p>

          <div className="actions">
            <button className="btn" onClick={reset} type="button">
              Book another
            </button>
            <a className="btn ghost" href="/account">
              View my appointments
            </a>
          </div>
        </section>
      </main>
    );
  }

  if (selectedBusiness) {
    const today = branchToday(selectedBranch || { timezone: selectedBusiness.timezone });
    const info = selectedBranch ? dayInfo : null;
    return (
      <main className="wrap">
        <div className="biz-banner biz-banner-plain">
          <button className="btn ghost small banner-back" type="button" onClick={backToCompanies}>← Back to companies</button>
          <div className="biz-banner-text">
            <span className="badge">{selectedCategory?.name || selectedBusiness.categoryName || "Company"}</span>
            <h1>{selectedBusiness.name}</h1>
            <p>
              {selectedBranch
                ? `${selectedBranch.name}${selectedBranch.address ? ` · ${selectedBranch.address}` : ""}`
                : `${branches.length || "No"} branch${branches.length === 1 ? "" : "es"} · choose a branch to start`}
            </p>
          </div>
        </div>

        <ol className="stepper" aria-label="Booking steps">
          {steps.map((s, i) => (
            <li
              key={s.label}
              className={`stepper-item${i === activeStep ? " current" : ""}${s.done ? " done" : ""}`}
              aria-current={i === activeStep ? "step" : undefined}
            >
              <span className="stepper-dot" aria-hidden="true">{s.done ? "✓" : i + 1}</span>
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
            {branchesLoading && (
              <div className="branch-list" aria-hidden="true">
                {[1, 2].map((i) => (
                  <div key={i} className="branch-card">
                    <span className="skeleton" style={{ width: "45%", height: 20 }} />
                    <span className="skeleton" style={{ width: "65%", height: 14 }} />
                    <span className="skeleton" style={{ width: "35%", height: 14 }} />
                  </div>
                ))}
              </div>
            )}
            {!branchesLoading && branches.length === 0 && (
              <p className="empty">No active branches are available for online booking yet.</p>
            )}
            <div className="branch-list">
              {!branchesLoading && branches.map((b) => {
                const d = branchToday(b);
                const holidays = upcomingHolidays(b);
                return (
                  <article key={b.id} className="branch-card">
                    <div className="branch-card-head">
                      <div>
                        <h3>{b.name}</h3>
                        <p className="muted" style={{ margin: "2px 0 0" }}>{b.address || "Address not listed"}</p>
                      </div>
                      <button type="button" className="btn small" onClick={() => selectBranch(b)}>
                        Choose branch
                      </button>
                    </div>
                    <p className="branch-today">
                      <span className="badge">Today</span>{" "}
                      <strong>{weekdayName(d)}:</strong> {dayHours(b, d)}
                    </p>
                    {holidays.length > 0 && (
                      <p className="muted holiday-note">
                        Upcoming closure{holidays.length > 1 ? "s" : ""}:{" "}
                        {holidays.map((h) => `${shortDate(h.date)}${h.name ? ` (${h.name})` : ""}`).join(", ")}
                      </p>
                    )}
                    <details className="hours-details">
                      <summary>View all opening hours</summary>
                      <ul className="hours-list">
                        {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                          <li key={day} className={day === d ? "today" : ""}>
                            <span>{weekdayName(day)}</span>
                            <span>{dayHours(b, day)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {selectedBranch && (
          <>
            <section className="panel">
              <div className="panel-head">
                <span className="step">Step 1 · Branch</span>
                <h2>{selectedBranch.name}</h2>
                <button className="btn ghost small panel-link" type="button" onClick={() => { setSelectedBranch(null); setSelectedSlot(null); setStaffId(""); }}>
                  Change branch
                </button>
              </div>
              <div className="branch-summary">
                <p className="muted" style={{ margin: 0 }}>{selectedBranch.address || "Address not listed"}</p>
                <p className="branch-today" style={{ margin: 0 }}>
                  <span className="badge">Today</span>{" "}
                  <strong>{weekdayName(today)}:</strong> {dayHours(selectedBranch, today)}
                </p>
                <details className="hours-details">
                  <summary>View all opening hours</summary>
                  <ul className="hours-list">
                    {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                      <li key={day} className={day === today ? "today" : ""}>
                        <span>{weekdayName(day)}</span>
                        <span>{dayHours(selectedBranch, day)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
                {upcomingHolidays(selectedBranch).length > 0 && (
                  <p className="muted holiday-note">
                    Upcoming closure:{" "}
                    {upcomingHolidays(selectedBranch).map((h) => `${shortDate(h.date)}${h.name ? ` (${h.name})` : ""}`).join(", ")}
                  </p>
                )}
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <span className="step">Step 2</span>
                <h2>Choose a service</h2>
              </div>
              {servicesLoading && (
                <div className="svc-list" aria-hidden="true">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="svc">
                      <span className="skeleton" style={{ width: "60%", height: 18 }} />
                      <span className="skeleton" style={{ width: "90%", height: 12 }} />
                      <span className="skeleton" style={{ width: "45%", height: 12 }} />
                    </div>
                  ))}
                </div>
              )}
              <div className="svc-list">
                {!servicesLoading && services.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="svc"
                    aria-pressed={serviceId === s.id}
                    onClick={() => selectService(s.id)}
                  >
                    <span className="svc-name">{s.name}</span>
                    {s.description && <span className="muted">{s.description}</span>}
                    <span className="svc-meta">
                      {s.durationMinutes} min · {formatPrice(s.priceAmount)}
                    </span>
                  </button>
                ))}
              </div>
              {!servicesLoading && services.length === 0 && (
                <p className="empty">No services are offered at this branch yet. Try another branch.</p>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <span className="step">Step 3</span>
                <h2>Pick a day and time</h2>
              </div>
              {!serviceId ? (
                <p className="empty">Choose a service first to see open days and times.</p>
              ) : (
                <>
                  {availabilityError && (
                    <div className="alert error" role="alert">
                      <span>Could not load availability: {availabilityError}</span>
                      <button className="btn ghost small" type="button" onClick={refreshAfterConflict}>Try again</button>
                    </div>
                  )}
                  <div className="booking-calendar-row">
                    <Calendar
                      selected={date}
                      onSelect={selectDate}
                      availableDays={availabilityLoading ? null : availableDays}
                      loading={availabilityLoading}
                    />
                    <div className="booking-times">
                      {availabilityLoading && (
                        <div className="slots" aria-label="Checking availability">
                          {[1, 2, 3, 4, 5, 6].map((i) => (
                            <span key={i} className="skeleton" style={{ height: 40, borderRadius: 10 }} />
                          ))}
                        </div>
                      )}
                      {!availabilityLoading && !date && (
                        <div className="empty-state">
                          <strong>Select a day</strong>
                          <p className="muted">
                            Days with a dot have open times.
                            {nextAvailableDate ? ` Next open day: ${shortDate(nextAvailableDate)}.` : " No open days in the next 30 days."}
                          </p>
                          {nextAvailableDate && (
                            <button type="button" className="btn small" onClick={() => selectDate(nextAvailableDate)}>
                              Jump to {shortDate(nextAvailableDate)}
                            </button>
                          )}
                        </div>
                      )}
                      {!availabilityLoading && date && (
                        <>
                          <div className="times-head">
                            <strong>{formatDateLong(date)}</strong>
                            <span className="muted" style={{ fontSize: 13 }}>
                              {slots.length > 0 ? `${slots.length} time${slots.length === 1 ? "" : "s"} available` : ""}
                            </span>
                          </div>
                          {slots.length === 0 && (
                            <div className="empty-state">
                              <strong>{dayInfo?.closed ? "Closed on this day" : "No times left on this day"}</strong>
                              <p className="muted">
                                {dayInfo?.holidayName
                                  ? `Closed for ${dayInfo.holidayName}.`
                                  : dayInfo?.closed
                                    ? "The branch is not open on this day."
                                    : "All times are booked or outside working hours."}
                                {nextAvailableDate ? " Try the next open day." : " Try another date."}
                              </p>
                              {nextAvailableDate && nextAvailableDate !== date && (
                                <button type="button" className="btn small" onClick={() => selectDate(nextAvailableDate)}>
                                  Go to {shortDate(nextAvailableDate)}
                                </button>
                              )}
                            </div>
                          )}
                          {slots.length > 0 && (
                            <div className="slots" role="group" aria-label="Available times">
                              {slots.map((slot) => (
                                <button
                                  key={slot.start}
                                  type="button"
                                  className="slot"
                                  aria-pressed={selectedSlot?.start === slot.start}
                                  onClick={() => {
                                    setSelectedSlot(slot);
                                    setStaffId("");
                                    setError("");
                                  }}
                                >
                                  {formatTime(slot.time)}
                                </button>
                              ))}
                            </div>
                          )}
                          {selectedSlot && selectedSlot.staff && selectedSlot.staff.length > 1 && (
                            <div className="field" style={{ marginTop: 12 }}>
                              <label htmlFor="staff">Staff member</label>
                              <select id="staff" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                                <option value="">Any available staff</option>
                                {selectedSlot.staff.map((member) => (
                                  <option key={member.id} value={member.id}>{member.name}</option>
                                ))}
                              </select>
                            </div>
                          )}
                          {selectedSlot && selectedSlot.staff && selectedSlot.staff.length === 1 && (
                            <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>
                              With {selectedSlot.staff[0].name}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>

            {selectedSlot && (
              <div className="booking-two-col">
                {user ? (
                  <form className="panel" onSubmit={submit} noValidate>
                    <div className="panel-head">
                      <span className="step">Step 4</span>
                      <h2>Your details</h2>
                    </div>
                    <div className="signed-in-box">
                      <div>
                        <strong>Booking as {user.name || user.email}</strong>
                        <p className="muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
                          This appointment will appear in <a href="/account">My account</a>.
                        </p>
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="notes">Notes for the business (optional)</label>
                      <textarea id="notes" value={form.notes} onChange={update("notes")} placeholder="Anything the team should know before your visit?" />
                    </div>
                    {error && <p className="error" role="alert">{error}</p>}
                    <div className="actions">
                      <button className="btn" type="submit" disabled={saving}>
                        {saving ? "Booking..." : "Confirm appointment"}
                      </button>
                      <span className="muted" style={{ fontSize: 12 }}>You can cancel or reschedule later.</span>
                    </div>
                  </form>
                ) : (
                  <section className="panel signin-gate">
                    <div className="panel-head">
                      <span className="step">Step 4</span>
                      <h2>Sign in to book</h2>
                    </div>
                    <p className="lede">
                      You need an account to book an appointment. Sign in or create one to continue.
                      Your chosen branch, service, day and time stay saved while you sign in.
                    </p>
                    <div className="actions">
                      <a className="btn" href="/account?next=/">Sign in</a>
                      <a className="btn ghost" href="/register?next=/">Create account</a>
                    </div>
                    <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                      After you sign in, you come back here to finish your booking.
                    </p>
                  </section>
                )}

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
                    <strong>
                      {formatDateLong(date)}, {formatTime(selectedSlot.time)}
                      {selectedSlot.endTime ? `–${formatTime(selectedSlot.endTime)}` : ""}
                    </strong>
                  </div>
                  {staffId && selectedSlot.staff.some((m) => m.id === staffId) && (
                    <div className="summary-row">
                      <span className="muted">Staff</span>
                      <strong>{selectedSlot.staff.find((m) => m.id === staffId)?.name}</strong>
                    </div>
                  )}
                  <div className="summary-row">
                    <span className="muted">Duration</span>
                    <strong>{service ? `${service.durationMinutes} min` : "—"}</strong>
                  </div>
                  <div className="summary-total">
                    <span>Total</span>
                    <strong>{service ? formatPrice(service.priceAmount) : "—"}</strong>
                  </div>
                  <p className="muted" style={{ fontSize: 12 }}>
                    {user
                      ? "Your selection is saved while you browse."
                      : "Sign in to finish this booking. Your selection is saved."} Times are shown in the branch time zone
                    {selectedBranch.timezone ? ` (${selectedBranch.timezone.replace("_", " ")})` : ""}.
                  </p>
                </aside>
              </div>
            )}
            {!selectedSlot && error && <p className="error" role="alert">{error}</p>}
          </>
        )}
        {selectedBranch && !selectedSlot && availabilityError && (
          <span aria-live="polite" />
        )}
      </main>
    );
  }

  return (
    <main className="landing">
      <section className="ld-hero">
        <div className="ld-aurora" aria-hidden="true">
          <span className="ld-blob ld-blob-a" />
          <span className="ld-blob ld-blob-b" />
          <span className="ld-blob ld-blob-c" />
          <span className="ld-grid" />
        </div>
        <div className="ld-hero-inner">
          <div className="ld-hero-copy">
            <span className="ld-eyebrow"><span className="ld-pulse" aria-hidden="true" />QfromHome · Booking made simple</span>
            <h1 className="ld-title">
              Your time,
              <br />
              <em>beautifully</em> booked.
            </h1>
            <p className="ld-lede">
              Find a great place near you, choose a live time that fits your day, and get confirmed in seconds. Walk-in queue tickets are built in too.
            </p>
            <div className="ld-hero-cta">
              <a className="ld-btn ld-btn-primary" href="#browse">Find a time <span aria-hidden="true">→</span></a>
              <a className="ld-btn ld-btn-ghost" href="/dashboard">Staff dashboard</a>
            </div>
            <ul className="ld-hero-points">
              <li>Live availability</li>
              <li>Email reminders</li>
              <li>Walk-in queue tickets</li>
            </ul>
          </div>

          <div className="ld-demo" aria-hidden="true">
            <span className="ld-demo-ring ld-demo-ring-1" />
            <span className="ld-demo-ring ld-demo-ring-2" />
            <div className="ld-demo-card">
              <div className="ld-demo-top">
                <span className="ld-demo-brand"><span className="ld-demo-dot" />QfromHome</span>
                <span className="ld-demo-step">Step 3 of 4</span>
              </div>
              <div className="ld-demo-service">
                <span className="ld-demo-thumb">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                </span>
                <div>
                  <strong>Fade Cut</strong>
                  <span>30 min · $12 · Any available staff</span>
                </div>
              </div>
              <div className="ld-demo-label">Pick a day</div>
              <div className="ld-demo-days">
                {[["Mo", "22", true], ["Tu", "23", false], ["We", "24", true], ["Th", "25", false], ["Fr", "26", true], ["Sa", "27", true], ["Su", "28", false]].map(([d, n, open], i) => (
                  <span key={d} className={`ld-demo-day${i === 2 ? " is-on" : ""}${open ? " is-open" : ""}`}>
                    <small>{d}</small>
                    <b>{n}</b>
                    {open && <i />}
                  </span>
                ))}
              </div>
              <div className="ld-demo-label">Open times</div>
              <div className="ld-demo-slots">
                {["9:00 AM", "9:30 AM", "10:15 AM", "11:00 AM", "11:30 AM", "1:00 PM"].map((t) => (
                  <span key={t} className={`ld-demo-slot${t === "10:15 AM" ? " is-on" : ""}`}>{t}</span>
                ))}
              </div>
              <div className="ld-demo-confirm">Confirm appointment <span aria-hidden="true">→</span></div>
            </div>
            <div className="ld-float ld-float-a">
              <span className="ld-float-ico">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </span>
              <div>
                <strong>Booking confirmed</strong>
                <span>Wednesday · 10:15 AM</span>
              </div>
            </div>
            <div className="ld-float ld-float-b">
              <span className="ld-float-label">Walk-in queue</span>
              <strong>Ticket #12</strong>
              <span>3 ahead · about 15 min</span>
            </div>
          </div>
        </div>
      </section>

      <div className="ld-marquee" aria-hidden="true">
        <div className="ld-marquee-track">
          {[0, 1].map((dup) => (
            <div className="ld-marquee-group" key={dup}>
              {MARQUEE.map((item) => (
                <span key={`${dup}-${item}`}>{item}<i /></span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="wrap ld-browse" id="browse">
        <aside className="sidebar ld-side" aria-label="Browse options">
          <div className="ld-side-head">
            <span className="ld-side-kicker">Browse</span>
            <strong>Choose a category</strong>
          </div>
          <div className="sidebar-list ld-side-list" role="group" aria-label="Categories">
            <button
              type="button"
              className="sidebar-item ld-side-item"
              aria-pressed={!selectedCategory}
              onClick={() => chooseCategory(null)}
            >
              All companies
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                className="sidebar-item ld-side-item"
                aria-pressed={selectedCategory?.id === c.id}
                onClick={() => chooseCategory(c)}
              >
                {c.name}
              </button>
            ))}
          </div>
          <p className="ld-side-note">Browse freely. Sign in when you are ready to book.</p>
        </aside>

        <div className="ld-browse-main">
          <div className="ld-browse-head">
            <span className="ld-kicker">Browse</span>
            <h2 className="ld-h2">Find your next <em>appointment.</em></h2>
            <p className="lede">Choose a category or search by company, service or area, then pick a company to see live appointment times.</p>
            <p className="ld-small">Browse without an account. Sign in or create an account when you are ready to book.</p>
          </div>

        <section className="panel discovery-search ld-search">
          <div className="field">
            <label htmlFor="business-search">Search companies</label>
            <div className="search-row">
              <input
                id="business-search"
                type="search"
                placeholder="Search by company, service or location (e.g. haircut, Bole)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button type="button" className="btn ghost small" onClick={() => setSearch("")}>
                  Clear
                </button>
              )}
            </div>
          </div>
        </section>

        <section aria-live="polite">
          <div className="section-head">
            <span className="step">Companies</span>
            <h2>
              {selectedCategory ? selectedCategory.name : "All published companies"}
              {!businessesLoading && !discoveryError ? ` · ${businesses.length}` : ""}
            </h2>
          </div>
          {businessesLoading && (
            <div className="org-grid" aria-hidden="true">
              {[1, 2, 3].map((i) => (
                <div key={i} className="org-card">
                  <span className="skeleton" style={{ width: "100%", height: 120, borderRadius: 10 }} />
                  <span className="skeleton" style={{ width: "60%", height: 18 }} />
                  <span className="skeleton" style={{ width: "40%", height: 12 }} />
                </div>
              ))}
            </div>
          )}
          {discoveryError && !businessesLoading && (
            <div className="alert error" role="alert">
              <span>Could not load companies: {discoveryError}</span>
              <button type="button" className="btn ghost small" onClick={() => setDiscoveryReload((n) => n + 1)}>
                Try again
              </button>
            </div>
          )}
          {!businessesLoading && !discoveryError && businesses.length === 0 && (
            <div className="empty-state panel">
              <strong>No companies match your search</strong>
              <p className="muted">
                {hasFilters ? "Try a different word or clear the filters to see all companies." : "No companies are published yet."}
              </p>
              {hasFilters && (
                <button type="button" className="btn small" onClick={() => { setSelectedCategory(null); setSearch(""); }}>
                  Clear filters
                </button>
              )}
            </div>
          )}
          {!businessesLoading && (
            <div className="org-grid">
              {businesses.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={`org-card org-card-design cat-${(o.categoryName || "other").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                  onClick={() => chooseBusiness(o)}
                >
                  <span className="org-cover-design">
                    <span className="org-monogram" aria-hidden="true">{o.name.trim().charAt(0).toUpperCase()}</span>
                    <span className="org-design-pill">{o.categoryName || "Service business"}</span>
                  </span>
                  <span className="org-body">
                    <span className="org-name">{o.name}</span>
                    <span className="muted">{o.categoryName || "Company"}</span>
                    <span className="svc-meta">
                      {o.branches?.length
                        ? `${o.branches.length} branch${o.branches.length === 1 ? "" : "es"}${o.branches[0].address ? ` · ${o.branches[0].address}` : ""}`
                        : o.timezone}
                    </span>
                    <span className="org-cta">Book now →</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
        </div>
      </div>

      <section className="ld-section ld-how" id="how-it-works">
        <div className="ld-section-head">
          <span className="ld-kicker">How it works</span>
          <h2 className="ld-h2">From <em>“maybe later”</em> to <em>“booked”</em> in three steps.</h2>
        </div>
        <ol className="ld-steps">
          {HOW_STEPS.map((s) => (
            <li key={s.no} className="ld-step">
              <div className="ld-step-top">
                <span className="ld-step-icon"><StepIcon name={s.icon} /></span>
                <span className="ld-step-no" aria-hidden="true">{s.no}</span>
              </div>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="ld-section ld-bento-wrap" id="features">
        <div className="ld-section-head">
          <span className="ld-kicker">Everything in one place</span>
          <h2 className="ld-h2">Built for the way visits <em>really</em> happen.</h2>
        </div>
        <div className="ld-bento">
          <article className="ld-bento-card ld-bento-wide">
            <div className="ld-bento-copy">
              <span className="ld-tag">Live availability</span>
              <h3>Open times that are actually open</h3>
              <p>Slots come straight from each branch schedule, so what you see is what you can book.</p>
            </div>
            <div className="ld-bento-art"><CalendarArt /></div>
          </article>
          <article className="ld-bento-card">
            <div className="ld-bento-copy">
              <span className="ld-tag">Walk-in queue</span>
              <h3>Wait without standing in line</h3>
              <p>Take a ticket, then follow your place and wait time from your phone.</p>
            </div>
            <div className="ld-bento-art"><QueueArt /></div>
          </article>
          <article className="ld-bento-card">
            <div className="ld-bento-copy">
              <span className="ld-tag">Reminders</span>
              <h3>Never miss a visit</h3>
              <p>Booking confirmations, changes and reminders arrive by email before you go.</p>
            </div>
            <div className="ld-bento-art"><ReminderArt /></div>
          </article>
          <article className="ld-bento-card ld-bento-accent">
            <span className="ld-tag ld-tag-on-dark">Your account</span>
            <h3>Every booking and queue ticket in <em>one tidy list.</em></h3>
            <p>Reschedule, cancel or check your place in line from any device.</p>
            <Link className="ld-textlink" href="/account">Open my account <span aria-hidden="true">→</span></Link>
          </article>
        </div>
      </section>

      <section className="ld-section ld-visits" id="visit-types">
        <div className="ld-section-head">
          <span className="ld-kicker">Made for every service business</span>
          <h2 className="ld-h2">One booking flow, <em>many kinds</em> of visits.</h2>
        </div>
        <div className="ld-visit-grid">
          <article className="ld-visit-card">
            <div className="ld-visit-art"><SalonArt /></div>
            <div className="ld-visit-body">
              <span className="ld-visit-no" aria-hidden="true">01</span>
              <h3>Barbershops &amp; salons</h3>
              <p>Cuts, colour, grooming and styling.</p>
            </div>
          </article>
          <article className="ld-visit-card">
            <div className="ld-visit-art"><ClinicArt /></div>
            <div className="ld-visit-body">
              <span className="ld-visit-no" aria-hidden="true">02</span>
              <h3>Clinics &amp; practices</h3>
              <p>Consultations, check-ups and therapy.</p>
            </div>
          </article>
          <article className="ld-visit-card">
            <div className="ld-visit-art"><SpaArt /></div>
            <div className="ld-visit-body">
              <span className="ld-visit-no" aria-hidden="true">03</span>
              <h3>Spas &amp; wellness</h3>
              <p>Massage, nails and self-care visits.</p>
            </div>
          </article>
        </div>
      </section>

      <section className="ld-cta">
        <h2>Your next appointment is <em>waiting.</em></h2>
        <p>Browse without an account. Sign in when you are ready to book.</p>
        <div className="ld-hero-cta ld-cta-actions">
          <a className="ld-btn ld-btn-primary" href="#browse">Browse companies <span aria-hidden="true">→</span></a>
          <Link className="ld-btn ld-btn-ghost" href="/register">Create an account</Link>
        </div>
      </section>

      <footer className="ld-footer">
        <div className="ld-footer-inner">
          <Link href="/" className="ld-footer-brand"><span className="brand-mark" aria-hidden="true" />QfromHome</Link>
          <p>One calm place for appointments, queues and reminders.</p>
          <nav className="ld-footer-links" aria-label="Footer">
            <a href="#browse">Browse</a>
            <a href="#how-it-works">How it works</a>
            <a href="#features">Features</a>
            <a href="#visit-types">Visit types</a>
            <Link href="/staff">Staff sign in</Link>
          </nav>
          <div className="ld-footer-contact">
            <span className="ld-footer-contact-label">Talk to us</span>
            <a className="ld-contact-link" href="tel:+2519-10-20-30-40" aria-label="Call QfromHome at +2519-10-20-30-40">
              <span className="ld-contact-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.62 2.63a2 2 0 0 1-.45 2.11L8 9.73a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.85.29 1.73.5 2.63.62A2 2 0 0 1 22 16.92z" />
                </svg>
              </span>
              <span>
                <small>Call us</small>
                <strong>+2519-10-20-30-40</strong>
              </span>
            </a>
            <a className="ld-contact-link" href="mailto:support@qfromhome.com" aria-label="Email QfromHome at support@qfromhome.com">
              <span className="ld-contact-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="5" width="18" height="14" rx="3" />
                  <path d="m4 7 8 6 8-6" />
                </svg>
              </span>
              <span>
                <small>Email us</small>
                <strong>support@qfromhome.com</strong>
              </span>
            </a>
          </div>
          <span className="ld-footer-note">QfromHome · Book your time, beautifully.</span>
        </div>
      </footer>
    </main>
  );
}

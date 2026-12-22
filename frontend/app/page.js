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
import { IMAGES } from "../lib/images";

const DRAFT_KEY = "slotwise-booking-draft";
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
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+\d][\d\s()\-]{5,30}$/;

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
  const [form, setForm] = useState({ name: "", email: "", phone: "", notes: "" });
  const [fieldErrors, setFieldErrors] = useState({});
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
      if (draft.form) {
        setForm((f) => ({
          name: draft.form.name || f.name,
          email: draft.form.email || f.email,
          phone: draft.form.phone || f.phone,
          notes: draft.form.notes || f.notes,
        }));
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
        .then((me) => {
          setUser(me);
          setForm((f) => ({
            ...f,
            name: f.name || me.name || "",
            email: f.email || me.email || "",
          }));
        })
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
    setFieldErrors({});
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
    if (fieldErrors[key]) setFieldErrors((fe) => ({ ...fe, [key]: undefined }));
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
    const errs = {};
    if (!user) {
      if (form.name.trim().length < 2) errs.name = "Enter your full name.";
      if (!EMAIL_RE.test(form.email.trim())) errs.email = "Enter a valid email address.";
      if (form.phone.trim() && !PHONE_RE.test(form.phone.trim())) errs.phone = "Enter a valid phone number.";
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const session = getSession();
      const payload = {
        businessId: selectedBusiness.id,
        branchId: selectedBranch.id,
        serviceId,
        startsAt: selectedSlot.start,
        staffId: staffId || undefined,
        customerNotes: form.notes.trim() || null,
      };
      if (!session.accessToken) {
        payload.guestName = form.name.trim();
        payload.guestEmail = form.email.trim();
        payload.guestPhone = form.phone.trim() || null;
      }
      const booking = await api.post("/appointments", payload);
      const appointment = booking.appointment || booking;
      setConfirmed({
        name: appointment.customer?.name || form.name || user?.name || "there",
        email: appointment.customer?.email || form.email || user?.email || "",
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
        token: booking.managementToken || null,
        isGuest: !session.accessToken,
      });
      sessionStorage.setItem("slotwise-last-booking-code", appointment.bookingReference);
      if (booking.managementToken) {
        try {
          sessionStorage.setItem("slotwise-management-token-" + appointment.bookingReference, booking.managementToken);
        } catch {}
      }
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {}
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err.status === 409) {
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
    setForm((f) => ({
      name: user?.name || "",
      email: user?.email || "",
      phone: "",
      notes: "",
    }));
    setFieldErrors({});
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
    setFieldErrors({});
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
  const tokenSaved = confirmed?.token;

  if (confirmed) {
    return (
      <main className="wrap">
        <section className="panel confirm booking-confirm" aria-live="polite">
          <div className="confirm-banner" style={{ backgroundImage: `url(${IMAGES.tickets})` }}>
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

          {tokenSaved ? (
            <div className="ticket-confirm-link">
              <label htmlFor="booking-token">Your management token</label>
              <div className="actions">
                <input id="booking-token" readOnly value={confirmed.token} onFocus={(e) => e.target.select()} />
                <button className="btn ghost small" type="button" onClick={() => copyValue(confirmed.token, "token")}>
                  {copied === "token" ? "Copied ✓" : "Copy token"}
                </button>
              </div>
              <p className="muted" style={{ fontSize: 12 }}>
                Keep the booking code and this token to <strong>cancel or reschedule</strong> without signing in.
                We saved them in this browser, so <a href="/manage">Manage booking</a> can open this appointment for you.
              </p>
            </div>
          ) : (
            <p className="muted" style={{ fontSize: 13 }}>
              This booking is linked to your account. You can cancel or reschedule it from{" "}
              <a href="/account">My account</a>.
            </p>
          )}

          <div className="actions">
            <button className="btn" onClick={reset} type="button">
              Book another
            </button>
            <a className="btn ghost" href={confirmed.isGuest ? "/manage" : "/account"}>
              {confirmed.isGuest ? "Manage booking" : "View my appointments"}
            </a>
            {confirmed.isGuest && (
              <a className="btn ghost" href="/account">
                Sign in to save bookings
              </a>
            )}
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
                <form className="panel" onSubmit={submit} noValidate>
                  <div className="panel-head">
                    <span className="step">Step 4</span>
                    <h2>Your details</h2>
                  </div>
                  {user ? (
                    <div className="signed-in-box">
                      <div>
                        <strong>Booking as {user.name || user.email}</strong>
                        <p className="muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
                          This appointment will appear in <a href="/account">My account</a>.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="fields">
                        <div className="field">
                          <label htmlFor="name">Full name</label>
                          <input
                            id="name"
                            required
                            value={form.name}
                            onChange={update("name")}
                            autoComplete="name"
                            aria-invalid={Boolean(fieldErrors.name)}
                            aria-describedby={fieldErrors.name ? "name-error" : undefined}
                          />
                          {fieldErrors.name && <span id="name-error" className="field-error">{fieldErrors.name}</span>}
                        </div>
                        <div className="field">
                          <label htmlFor="email">Email</label>
                          <input
                            id="email"
                            type="email"
                            required
                            value={form.email}
                            onChange={update("email")}
                            autoComplete="email"
                            aria-invalid={Boolean(fieldErrors.email)}
                            aria-describedby={fieldErrors.email ? "email-error" : undefined}
                          />
                          {fieldErrors.email && <span id="email-error" className="field-error">{fieldErrors.email}</span>}
                        </div>
                        <div className="field">
                          <label htmlFor="phone">Phone (optional)</label>
                          <input
                            id="phone"
                            type="tel"
                            value={form.phone}
                            onChange={update("phone")}
                            autoComplete="tel"
                            aria-invalid={Boolean(fieldErrors.phone)}
                            aria-describedby={fieldErrors.phone ? "phone-error" : undefined}
                          />
                          {fieldErrors.phone && <span id="phone-error" className="field-error">{fieldErrors.phone}</span>}
                        </div>
                      </div>
                      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                        Already have an account? <a href="/account">Sign in</a> to keep all your bookings together.
                      </p>
                    </>
                  )}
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
                    Your selection is saved while you browse. Times are shown in the branch time zone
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
          <p className="lede">Choose a category or search by company, service or area, then pick a company to see live appointment times.</p>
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

        <section className="panel discovery-search">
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

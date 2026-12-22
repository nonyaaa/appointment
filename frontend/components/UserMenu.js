"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, clearSession, fetchMe, getSession, logoutUser } from "../lib/api";

function initialsFor(nameOrEmail) {
  return (nameOrEmail || "")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("") || "U";
}

export default function UserMenu({ hideAuthLinks = false } = {}) {
  const [user, setUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  async function load() {
    if (!getSession().accessToken) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await fetchMe();
      setUser(me);
      try {
        await api.get("/platform/me");
        setIsAdmin(true);
      } catch {
        setIsAdmin(false);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    function onChange() {
      setLoading(true);
      load();
    }
    window.addEventListener("slotwise-auth-changed", onChange);
    return () => window.removeEventListener("slotwise-auth-changed", onChange);
  }, []);

  useEffect(() => {
    if (!open) return;
    function handler(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  if (loading) {
    return <span className="user-menu-placeholder" aria-hidden="true" />;
  }

  if (!user) {
    if (hideAuthLinks) return null;
    return (
      <div className="user-menu auth-links">
        <Link href="/register" className="nav-signup">Sign up</Link>
        <Link href="/account" className="nav-login">Log in</Link>
      </div>
    );
  }

  const fullName = user.name || user.email || "";

  async function handleLogout() {
    try {
      await logoutUser();
    } catch {}
    clearSession();
    setUser(null);
    setOpen(false);
    try {
      window.dispatchEvent(new Event("slotwise-auth-changed"));
    } catch {}
    window.location.href = window.location.pathname.startsWith("/admin") ? "/admin" : "/";
  }

  return (
    <div className="user-menu" ref={wrapRef}>
      <button
        type="button"
        className="user-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
      >
        <span className="avatar user-avatar" aria-hidden="true">{initialsFor(fullName)}</span>
        <span className="user-name">{fullName}</span>
        <span className="user-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="user-dropdown" role="menu">
          <Link
            href={isAdmin ? "/account?tab=profile" : "/account"}
            role="menuitem"
            onClick={() => {
              setOpen(false);
              try { window.dispatchEvent(new Event(isAdmin ? "slotwise-open-profile" : "slotwise-open-account")); } catch {}
            }}
          >
            My account
          </Link>
          <Link
            href="/account?tab=profile"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              try { window.dispatchEvent(new Event("slotwise-open-profile")); } catch {}
            }}
          >
            Edit profile
          </Link>
          <button type="button" role="menuitem" onClick={handleLogout}>Log out</button>
        </div>
      )}
    </div>
  );
}
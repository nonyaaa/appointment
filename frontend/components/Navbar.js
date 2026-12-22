"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getSession } from "../lib/api";
import ThemeToggle from "./ThemeToggle";
import BackButton from "./BackButton";
import UserMenu from "./UserMenu";
import NotificationIcon from "./NotificationIcon";

export default function Navbar() {
  const pathname = usePathname() || "/";
  const isAdmin = pathname.startsWith("/admin");
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    function update() {
      setLoggedIn(!!getSession().accessToken);
    }
    update();
    window.addEventListener("slotwise-auth-changed", update);
    return () => window.removeEventListener("slotwise-auth-changed", update);
  }, []);

  if (isAdmin) {
    return (
      <header className="top">
        <div className="top-inner">
          <div className="top-left">
            <Link href="/admin" className="brand" aria-label="QfromHome platform admin">
              <span className="brand-mark qmark" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="32" height="32" fill="none">
                  <circle cx="15" cy="15" r="8.5" stroke="currentColor" strokeWidth="3" />
                  <path d="M19.5 19.5 25 25" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  <circle cx="24.5" cy="8" r="2.2" fill="#ffcb7d" />
                </svg>
              </span>
              <span className="brand-name">
                Qfrom<em>Home</em>
              </span>
            </Link>
            <span style={{ marginLeft: 20, color: "#f6fbf8", fontWeight: 600, fontSize: 15, whiteSpace: "nowrap" }}>Platform Administrator</span>
          </div>
          <div className="top-right">
            <ThemeToggle />
            {loggedIn && <NotificationIcon />}
            <UserMenu hideAuthLinks />
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="top">
      <div className="top-inner">
        <div className="top-left">
          <BackButton />
          <Link href="/" className="brand" aria-label="QfromHome home">
            <span className="brand-mark qmark" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="32" height="32" fill="none">
                <circle cx="15" cy="15" r="8.5" stroke="currentColor" strokeWidth="3" />
                <path d="M19.5 19.5 25 25" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                <circle cx="24.5" cy="8" r="2.2" fill="#ffcb7d" />
              </svg>
            </span>
            <span className="brand-name">
              Qfrom<em>Home</em>
            </span>
          </Link>
        </div>
        <nav className="nav" aria-label="Main navigation">
          <Link href="/">Home</Link>
          <Link href="/#browse">Book it</Link>
          <Link href="/staff">Staff</Link>
          <Link href="/dashboard">Dashboard</Link>
        </nav>
        <div className="top-right">
          <ThemeToggle />
          <NotificationIcon />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}

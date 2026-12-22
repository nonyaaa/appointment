"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { registerUser } from "../../lib/api";
import { IMAGES } from "../../lib/images";

export default function RegisterPage() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [nextPath, setNextPath] = useState("");

  useEffect(() => {
    try {
      const n = new URLSearchParams(window.location.search).get("next");
      if (n && n.startsWith("/") && !n.startsWith("//")) setNextPath(n);
    } catch {}
  }, []);

  const signInHref = nextPath ? `/account?next=${encodeURIComponent(nextPath)}` : "/account";

  async function submit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await registerUser({ name: name || undefined, email, password, phone: phone.trim() });
      setDone(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap auth-wrap">
      <div className="auth-grid">
        <div className="auth-art" style={{ backgroundImage: `url(${IMAGES.choosingPad})` }}>
          <div className="auth-art-text">
            <span className="badge">Join QfromHome</span>
            <h1>Book and manage your visits.</h1>
            <p>Create an account to book appointments, reschedule visits and follow walk-in queue tickets.</p>
          </div>
        </div>
        <div>
          <h1>Create an account</h1>
          <p className="lede">Sign up with your email. You need an account to book appointments.</p>
          <form className="panel" onSubmit={submit}>
            <div className="field">
              <label htmlFor="name">Name (optional)</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
            <div className="field">
              <label htmlFor="phone">Phone number</label>
              <input
                id="phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
                minLength={5}
                maxLength={32}
              />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </div>
            <div className="field">
              <label htmlFor="password">Password (at least 10 characters)</label>
              <input
                id="password"
                type="password"
                required
                minLength={10}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(""); }}
                autoComplete="new-password"
                aria-describedby="password-hint"
              />
              <span id="password-hint" className="muted" style={{ fontSize: 12 }}>
                {password.length > 0 && password.length < 10
                  ? `${10 - password.length} more character${10 - password.length === 1 ? "" : "s"} needed.`
                  : "Use at least 10 characters."}
              </span>
            </div>
            {error && <p className="alert error" role="alert">{error}</p>}
            {done && <p className="alert success" role="status">Account created. Check your email to verify your account, then sign in.</p>}
            <div className="actions">
              <button className="btn btn-primary" type="submit" disabled={loading || password.length < 10 || phone.trim().length < 5}>
                {loading ? "Creating..." : "Create account"}
              </button>
              {done && (
                <a className="btn" href={signInHref}>Sign in</a>
              )}
            </div>
            <p className="muted" style={{ marginTop: 12 }}>
              Already have an account? <a href={signInHref}>Sign in</a>
            </p>
          </form>
        </div>
      </div>
    </main>
  );
}

import "./globals.css";
import Link from "next/link";
import ThemeToggle from "../components/ThemeToggle";
import BackButton from "../components/BackButton";
import UserMenu from "../components/UserMenu";
import NotificationIcon from "../components/NotificationIcon";

export const metadata = {
  title: "QfromHome",
  description: "Book an appointment online in under a minute.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('slotwise-theme');if(!t){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);}catch(e){}})();",
          }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Instrument+Serif:ital@0;1&family=Space+Grotesk:wght@500;600;700&display=swap"
        />
      </head>
      <body>
        <a className="skip-link" href="#main-content">Skip to main content</a>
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
              <Link href="/admin">Staff</Link>
              <Link href="/dashboard" className="nav-cta">Dashboard</Link>
              <ThemeToggle />
            </nav>
            <div className="top-right">
              <NotificationIcon />
              <UserMenu />
            </div>
          </div>
        </header>
        <div id="main-content" tabIndex={-1}>
          {children}
        </div>
      </body>
    </html>
  );
}

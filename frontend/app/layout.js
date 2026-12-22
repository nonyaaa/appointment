import "./globals.css";
import Link from "next/link";
import ThemeToggle from "../components/ThemeToggle";
import BackButton from "../components/BackButton";

export const metadata = {
  title: "Slotwise",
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
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;700&display=swap"
        />
      </head>
      <body>
        <a className="skip-link" href="#main-content">Skip to main content</a>
        <header className="top">
          <div className="top-inner">
            <Link href="/" className="brand" aria-label="Slotwise home">
              <span className="brand-mark" aria-hidden="true" />
              Slotwise
            </Link>
            <nav className="nav" aria-label="Main navigation">
              <BackButton />
              <Link href="/manage">Manage booking</Link>
              <Link href="/account">My account</Link>
              <Link href="/admin">Staff</Link>
              <Link href="/dashboard">Dashboard</Link>
              <ThemeToggle />
            </nav>
          </div>
        </header>
        <div id="main-content" tabIndex={-1}>
          {children}
        </div>
      </body>
    </html>
  );
}

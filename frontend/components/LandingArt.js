/**
 * Custom Slotwise landing artwork.
 * Vector illustrations only — no stock photos. They are decorative product art,
 * not photos of any listed business.
 */

const FONT = "'Space Grotesk', 'Inter', system-ui, sans-serif";

function Spark({ x, y, scale = 1, fill = "#ffcb7d", opacity = 0.85 }) {
  return (
    <path
      d="M0 -10 L2.6 -2.6 L10 0 L2.6 2.6 L0 10 L-2.6 2.6 L-10 0 L-2.6 -2.6 Z"
      transform={`translate(${x} ${y}) scale(${scale})`}
      fill={fill}
      opacity={opacity}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Live availability — calendar and time slots                         */
/* ------------------------------------------------------------------ */
export function CalendarArt() {
  const days = [
    14, 15, 16, 17, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 27,
    28, 29, 30, 31, 1, 2, 3,
    4, 5, 6, 7, 8, 9, 10,
  ];
  const openDays = new Set([15, 17, 18, 22, 23, 24, 29, 30, 2, 3, 7, 8]);
  const selected = 23;
  const weekdays = ["M", "T", "W", "T", "F", "S", "S"];
  return (
    <svg viewBox="0 0 600 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className="ld-art-svg">
      <defs>
        <linearGradient id="cal-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#04222b" />
          <stop offset="1" stopColor="#0a4d55" />
        </linearGradient>
        <linearGradient id="cal-card" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fffaf0" />
          <stop offset="1" stopColor="#eef9f5" />
        </linearGradient>
        <linearGradient id="cal-mint" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5ff2d4" />
          <stop offset="1" stopColor="#1fb3a2" />
        </linearGradient>
        <radialGradient id="cal-glow" cx="0.85" cy="0.1" r="0.75">
          <stop offset="0" stopColor="#5ff2d4" stopOpacity="0.45" />
          <stop offset="1" stopColor="#5ff2d4" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="cal-gold" cx="0.15" cy="0.95" r="0.6">
          <stop offset="0" stopColor="#ffcb7d" stopOpacity="0.28" />
          <stop offset="1" stopColor="#ffcb7d" stopOpacity="0" />
        </radialGradient>
        <pattern id="cal-dots" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill="#bffcf0" />
        </pattern>
        <filter id="cal-shadow" x="-25%" y="-25%" width="150%" height="160%">
          <feDropShadow dx="0" dy="16" stdDeviation="16" floodColor="#00131a" floodOpacity="0.45" />
        </filter>
      </defs>
      <rect width="600" height="420" fill="url(#cal-bg)" />
      <rect width="600" height="420" fill="url(#cal-dots)" opacity="0.28" />
      <rect width="600" height="420" fill="url(#cal-glow)" />
      <rect width="600" height="420" fill="url(#cal-gold)" />

      {/* Calendar card */}
      <g filter="url(#cal-shadow)">
        <rect x="44" y="40" width="356" height="340" rx="30" fill="url(#cal-card)" />
      </g>
      <text x="72" y="90" fontFamily={FONT} fontSize="24" fontWeight="700" fill="#082a30">December</text>
      <rect x="308" y="68" width="66" height="28" rx="14" fill="#e2f6ef" />
      <text x="341" y="87" textAnchor="middle" fontFamily={FONT} fontSize="12" fontWeight="600" fill="#0e6b73">2026</text>
      {weekdays.map((d, i) => (
        <text key={`wd-${i}`} x={90 + i * 46} y="118" textAnchor="middle" fontFamily={FONT} fontSize="11" fontWeight="600" fill="#8aa3a8">
          {d}
        </text>
      ))}
      {days.map((d, i) => {
        const col = i % 7;
        const row = Math.floor(i / 7);
        const x = 72 + col * 46;
        const y = 128 + row * 46;
        const isSelected = d === selected;
        const isOpen = openDays.has(d) && !isSelected;
        return (
          <g key={`day-${i}`}>
            <rect
              x={x}
              y={y}
              width="36"
              height="36"
              rx="11"
              fill={isSelected ? "url(#cal-mint)" : isOpen ? "#ffffff" : "#edf3f0"}
              stroke={isOpen ? "#c4efe3" : "none"}
              strokeWidth="1"
            />
            <text
              x={x + 18}
              y={y + 23}
              textAnchor="middle"
              fontFamily={FONT}
              fontSize="13"
              fontWeight={isSelected ? "700" : "600"}
              fill={isSelected ? "#04262b" : isOpen ? "#0c3b41" : "#8ba1a6"}
            >
              {d}
            </text>
            {(isSelected || isOpen) && (
              <circle cx={x + 18} cy={y + 44} r="2.6" fill={isSelected ? "#ffcb7d" : "#2cc9b6"} />
            )}
          </g>
        );
      })}
      <circle cx="72" cy="352" r="4" fill="#2cc9b6" />
      <text x="84" y="356" fontFamily={FONT} fontSize="11" fontWeight="600" fill="#5b7178">Live open days</text>
      <text x="376" y="356" textAnchor="end" fontFamily={FONT} fontSize="11" fontWeight="600" fill="#9ab0b4">Next 30 days</text>

      {/* Time pills */}
      <rect x="430" y="84" width="132" height="48" rx="16" fill="#ffffff" fillOpacity="0.08" stroke="#ffffff" strokeOpacity="0.2" />
      <text x="496" y="114" textAnchor="middle" fontFamily={FONT} fontSize="15" fontWeight="600" fill="#e9fffa">9:30 AM</text>

      <g filter="url(#cal-shadow)">
        <rect x="416" y="150" width="152" height="58" rx="19" fill="url(#cal-mint)" />
      </g>
      <circle cx="442" cy="179" r="10" fill="#04262b" fillOpacity="0.14" />
      <path d="M438 179 l3 3 l5 -6" fill="none" stroke="#04262b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <text x="498" y="185" textAnchor="middle" fontFamily={FONT} fontSize="16" fontWeight="700" fill="#04262b">10:15</text>

      <rect x="438" y="228" width="124" height="48" rx="16" fill="#ffffff" fillOpacity="0.08" stroke="#ffffff" strokeOpacity="0.2" />
      <text x="500" y="258" textAnchor="middle" fontFamily={FONT} fontSize="15" fontWeight="600" fill="#e9fffa">1:00 PM</text>

      <rect x="422" y="308" width="140" height="44" rx="15" fill="#ffcb7d" fillOpacity="0.14" stroke="#ffcb7d" strokeOpacity="0.4" />
      <text x="492" y="335" textAnchor="middle" fontFamily={FONT} fontSize="13" fontWeight="600" fill="#ffd79b">41 open times</text>

      {/* Cursor ring */}
      <circle cx="548" cy="292" r="22" fill="none" stroke="#ffcb7d" strokeOpacity="0.35" strokeDasharray="3 5" />
      <circle cx="548" cy="292" r="13" fill="none" stroke="#ffcb7d" strokeWidth="2" />
      <circle cx="548" cy="292" r="4" fill="#ffcb7d" />

      <Spark x={418} y={52} scale={1.1} />
      <Spark x={566} y={156} scale={0.8} fill="#5ff2d4" />
      <Spark x={64} y={400} scale={0.7} fill="#5ff2d4" opacity={0.6} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Reminders — phone with a friendly notification                      */
/* ------------------------------------------------------------------ */
export function ReminderArt() {
  return (
    <svg viewBox="0 0 600 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className="ld-art-svg">
      <defs>
        <linearGradient id="rem-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#031c26" />
          <stop offset="1" stopColor="#0a4550" />
        </linearGradient>
        <linearGradient id="rem-screen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fffaf0" />
          <stop offset="1" stopColor="#edf9f4" />
        </linearGradient>
        <linearGradient id="rem-mint" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5ff2d4" />
          <stop offset="1" stopColor="#1fb3a2" />
        </linearGradient>
        <radialGradient id="rem-glow" cx="0.82" cy="0.16" r="0.7">
          <stop offset="0" stopColor="#ffcb7d" stopOpacity="0.34" />
          <stop offset="1" stopColor="#ffcb7d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="rem-glow2" cx="0.12" cy="0.9" r="0.6">
          <stop offset="0" stopColor="#5ff2d4" stopOpacity="0.3" />
          <stop offset="1" stopColor="#5ff2d4" stopOpacity="0" />
        </radialGradient>
        <pattern id="rem-dots" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill="#bffcf0" />
        </pattern>
        <filter id="rem-shadow" x="-30%" y="-30%" width="160%" height="170%">
          <feDropShadow dx="0" dy="18" stdDeviation="18" floodColor="#00131a" floodOpacity="0.5" />
        </filter>
      </defs>
      <rect width="600" height="420" fill="url(#rem-bg)" />
      <rect width="600" height="420" fill="url(#rem-dots)" opacity="0.22" />
      <rect width="600" height="420" fill="url(#rem-glow)" />
      <rect width="600" height="420" fill="url(#rem-glow2)" />

      <circle cx="486" cy="108" r="108" fill="none" stroke="#5ff2d4" strokeOpacity="0.2" />
      <circle cx="486" cy="108" r="158" fill="none" stroke="#5ff2d4" strokeOpacity="0.12" strokeDasharray="4 9" />

      {/* Phone */}
      <g transform="translate(28 4) rotate(-7 300 214)" filter="url(#rem-shadow)">
        <rect x="196" y="46" width="208" height="336" rx="42" fill="#0a2c33" stroke="#2f7075" strokeWidth="2" />
        <rect x="208" y="60" width="184" height="308" rx="32" fill="url(#rem-screen)" />
        <rect x="266" y="72" width="68" height="12" rx="6" fill="#0a2c33" fillOpacity="0.85" />
        <text x="230" y="120" fontFamily={FONT} fontSize="15" fontWeight="700" fill="#0a2c33">Notifications</text>

        <rect x="224" y="138" width="152" height="108" rx="18" fill="#ffffff" stroke="#cdeee5" />
        <circle cx="250" cy="166" r="14" fill="url(#rem-mint)" />
        <path d="M250 158 c-4 0 -7 3 -7 7 v4 l-2 3 h18 l-2 -3 v-4 c0 -4 -3 -7 -7 -7 z" fill="#052a2e" />
        <circle cx="250" cy="178" r="1.8" fill="#052a2e" />
        <text x="272" y="164" fontFamily={FONT} fontSize="12.5" fontWeight="700" fill="#082a30">Visit reminder</text>
        <text x="272" y="180" fontFamily={FONT} fontSize="11" fontWeight="500" fill="#7c9199">Tomorrow</text>
        <text x="240" y="206" fontFamily={FONT} fontSize="12" fontWeight="600" fill="#0e6b73">10:00 AM · Haircut</text>
        <text x="240" y="226" fontFamily={FONT} fontSize="10.5" fontWeight="500" fill="#93a6ad">Tap to view your booking</text>

        <rect x="224" y="258" width="152" height="56" rx="16" fill="#e7f6f0" />
        <rect x="238" y="272" width="82" height="8" rx="4" fill="#b9dcd3" />
        <rect x="238" y="288" width="54" height="8" rx="4" fill="#cfe8e0" />

        <rect x="228" y="328" width="144" height="30" rx="15" fill="url(#rem-mint)" />
        <text x="300" y="348" textAnchor="middle" fontFamily={FONT} fontSize="12" fontWeight="700" fill="#04262b">View booking</text>
      </g>

      {/* Floating chips */}
      <rect x="44" y="82" width="174" height="60" rx="18" fill="#ffffff" fillOpacity="0.08" stroke="#ffffff" strokeOpacity="0.22" />
      <circle cx="74" cy="112" r="14" fill="url(#rem-mint)" />
      <path d="M68 112 l4 4 l8 -8" fill="none" stroke="#04262b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <text x="98" y="109" fontFamily={FONT} fontSize="13" fontWeight="700" fill="#f2fffb">Reminder sent</text>
      <text x="98" y="126" fontFamily={FONT} fontSize="11.5" fontWeight="500" fill="#b7e9e0">By email, before your visit</text>

      <rect x="428" y="300" width="136" height="60" rx="18" fill="#ffcb7d" fillOpacity="0.14" stroke="#ffcb7d" strokeOpacity="0.4" />
      <text x="448" y="325" fontFamily={FONT} fontSize="12" fontWeight="700" fill="#ffd79b">24h before</text>
      <text x="448" y="343" fontFamily={FONT} fontSize="11" fontWeight="500" fill="#e9fffa">One less thing to forget</text>

      <Spark x={430} y={60} scale={1} />
      <Spark x={556} y={214} scale={0.75} fill="#5ff2d4" />
      <Spark x={72} y={336} scale={0.8} fill="#5ff2d4" opacity={0.7} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Walk-in queue — ticket and live place in line                       */
/* ------------------------------------------------------------------ */
export function QueueArt() {
  return (
    <svg viewBox="0 0 600 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className="ld-art-svg">
      <defs>
        <linearGradient id="q-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#04202a" />
          <stop offset="1" stopColor="#0b4650" />
        </linearGradient>
        <linearGradient id="q-ticket" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fffaf0" />
          <stop offset="1" stopColor="#f0faf5" />
        </linearGradient>
        <linearGradient id="q-mint" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5ff2d4" />
          <stop offset="1" stopColor="#1fb3a2" />
        </linearGradient>
        <radialGradient id="q-glow" cx="0.1" cy="0.95" r="0.75">
          <stop offset="0" stopColor="#5ff2d4" stopOpacity="0.36" />
          <stop offset="1" stopColor="#5ff2d4" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="q-gold" cx="0.92" cy="0.1" r="0.6">
          <stop offset="0" stopColor="#ffcb7d" stopOpacity="0.3" />
          <stop offset="1" stopColor="#ffcb7d" stopOpacity="0" />
        </radialGradient>
        <pattern id="q-dots" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill="#bffcf0" />
        </pattern>
        <filter id="q-shadow" x="-25%" y="-25%" width="150%" height="160%">
          <feDropShadow dx="0" dy="16" stdDeviation="16" floodColor="#00131a" floodOpacity="0.48" />
        </filter>
      </defs>
      <rect width="600" height="420" fill="url(#q-bg)" />
      <rect width="600" height="420" fill="url(#q-dots)" opacity="0.24" />
      <rect width="600" height="420" fill="url(#q-glow)" />
      <rect width="600" height="420" fill="url(#q-gold)" />

      {/* Ticket */}
      <g transform="rotate(-4 220 200)" filter="url(#q-shadow)">
        <rect x="52" y="76" width="316" height="248" rx="26" fill="url(#q-ticket)" />
      </g>
      <g transform="rotate(-4 220 200)">
        <line x1="208" y1="94" x2="208" y2="306" stroke="#b7d8d0" strokeWidth="2" strokeDasharray="4 7" />
        <circle cx="208" cy="76" r="12" fill="#08333c" />
        <circle cx="208" cy="324" r="12" fill="#08333c" />
        <text x="80" y="128" fontFamily={FONT} fontSize="11" fontWeight="700" fill="#0e6b73" letterSpacing="2.4">NOW WAITING</text>
        <text x="76" y="236" fontFamily={FONT} fontSize="94" fontWeight="700" fill="#052a2e" letterSpacing="-4">#12</text>
        <text x="80" y="274" fontFamily={FONT} fontSize="13" fontWeight="600" fill="#5b6b78">Walk-in queue ticket</text>

        <rect x="224" y="104" width="120" height="36" rx="18" fill="url(#q-mint)" />
        <text x="284" y="127" textAnchor="middle" fontFamily={FONT} fontSize="12" fontWeight="700" fill="#04262b">Waiting</text>
        <rect x="224" y="152" width="120" height="36" rx="18" fill="none" stroke="#cfe8e0" strokeWidth="1.5" />
        <text x="284" y="175" textAnchor="middle" fontFamily={FONT} fontSize="12" fontWeight="600" fill="#6f858c">Called</text>
        <rect x="224" y="200" width="120" height="36" rx="18" fill="none" stroke="#cfe8e0" strokeWidth="1.5" />
        <text x="284" y="223" textAnchor="middle" fontFamily={FONT} fontSize="12" fontWeight="600" fill="#6f858c">Serving</text>
        <rect x="224" y="264" width="124" height="7" rx="3.5" fill="#e1efe9" />
        <rect x="224" y="264" width="46" height="7" rx="3.5" fill="#2cc9b6" />
      </g>

      {/* Place in line card */}
      <rect x="398" y="88" width="164" height="110" rx="20" fill="#ffffff" fillOpacity="0.08" stroke="#ffffff" strokeOpacity="0.22" />
      <text x="418" y="118" fontFamily={FONT} fontSize="11" fontWeight="700" fill="#ffcb7d" letterSpacing="2.2">YOUR PLACE</text>
      <text x="418" y="150" fontFamily={FONT} fontSize="26" fontWeight="700" fill="#f2fffb">3 ahead</text>
      <text x="418" y="174" fontFamily={FONT} fontSize="12" fontWeight="500" fill="#b7e9e0">About 15 min wait</text>

      {/* Mini queue strip */}
      <rect x="398" y="220" width="52" height="56" rx="14" fill="#ffcb7d" fillOpacity="0.16" stroke="#ffcb7d" strokeOpacity="0.4" />
      <text x="424" y="253" textAnchor="middle" fontFamily={FONT} fontSize="15" fontWeight="700" fill="#ffd79b">#13</text>
      <rect x="460" y="220" width="52" height="56" rx="14" fill="#ffffff" fillOpacity="0.07" stroke="#ffffff" strokeOpacity="0.18" />
      <text x="486" y="253" textAnchor="middle" fontFamily={FONT} fontSize="15" fontWeight="700" fill="#d9f7f1">#14</text>
      <rect x="522" y="220" width="52" height="56" rx="14" fill="#ffffff" fillOpacity="0.07" stroke="#ffffff" strokeOpacity="0.18" />
      <text x="548" y="253" textAnchor="middle" fontFamily={FONT} fontSize="15" fontWeight="700" fill="#d9f7f1">#15</text>

      {/* Small call chip */}
      <rect x="398" y="298" width="164" height="46" rx="16" fill="#5ff2d4" fillOpacity="0.13" stroke="#5ff2d4" strokeOpacity="0.35" />
      <circle cx="424" cy="321" r="8" fill="#5ff2d4" />
      <path d="M420 321 l3 3 l5 -6" fill="none" stroke="#04262b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <text x="442" y="326" fontFamily={FONT} fontSize="12" fontWeight="600" fill="#d9fffa">Updates by itself</text>

      <Spark x={392} y={58} scale={0.9} fill="#5ff2d4" />
      <Spark x={548} y={170} scale={0.7} />
      <Spark x={112} y={378} scale={0.8} fill="#5ff2d4" opacity={0.65} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Visit types — bespoke scene illustrations                           */
/* ------------------------------------------------------------------ */
export function SalonArt() {
  return (
    <svg viewBox="0 0 600 380" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className="ld-art-svg">
      <defs>
        <linearGradient id="sal-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0b505b" />
          <stop offset="1" stopColor="#04212a" />
        </linearGradient>
        <linearGradient id="sal-mirror" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c9f8ec" />
          <stop offset="0.5" stopColor="#5fbcb6" />
          <stop offset="1" stopColor="#155a64" />
        </linearGradient>
        <linearGradient id="sal-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe0ad" />
          <stop offset="1" stopColor="#e5a24e" />
        </linearGradient>
        <radialGradient id="sal-glow" cx="0.82" cy="0.18" r="0.65">
          <stop offset="0" stopColor="#ffcb7d" stopOpacity="0.4" />
          <stop offset="1" stopColor="#ffcb7d" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="380" fill="url(#sal-bg)" />
      <rect width="600" height="380" fill="url(#sal-glow)" />
      <rect x="0" y="318" width="600" height="62" fill="#03161c" opacity="0.75" />

      {/* Arch mirror */}
      <path d="M104 318 V158 a86 86 0 0 1 172 0 V318 Z" fill="url(#sal-mirror)" stroke="url(#sal-gold)" strokeWidth="9" />
      <path d="M124 300 V160 a66 66 0 0 1 132 0 V300 Z" fill="none" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="2" />
      <path d="M140 292 L228 132" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="10" strokeLinecap="round" />
      <path d="M186 292 L270 140" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="18" strokeLinecap="round" />

      {/* Console */}
      <rect x="84" y="300" width="212" height="14" rx="7" fill="#0d3d45" />
      <rect x="106" y="314" width="10" height="30" rx="4" fill="#0b343c" />
      <rect x="264" y="314" width="10" height="30" rx="4" fill="#0b343c" />

      {/* Pendant lamps */}
      <line x1="342" y1="0" x2="342" y2="86" stroke="#9fd8d0" strokeOpacity="0.5" strokeWidth="2" />
      <path d="M322 86 h40 l-9 24 h-22 z" fill="url(#sal-gold)" />
      <circle cx="342" cy="118" r="14" fill="#ffcb7d" opacity="0.28" />
      <line x1="392" y1="0" x2="392" y2="120" stroke="#9fd8d0" strokeOpacity="0.4" strokeWidth="2" />
      <path d="M376 120 h32 l-7 19 h-18 z" fill="#ffd79b" />
      <circle cx="392" cy="146" r="10" fill="#ffcb7d" opacity="0.22" />

      {/* Styling chair */}
      <rect x="128" y="238" width="20" height="62" rx="10" fill="url(#sal-gold)" />
      <rect x="138" y="200" width="70" height="14" rx="7" fill="url(#sal-gold)" />
      <rect x="128" y="252" width="108" height="20" rx="10" fill="#ffcb7d" />
      <rect x="214" y="240" width="14" height="16" rx="6" fill="#e5a24e" />
      <rect x="178" y="272" width="8" height="46" rx="4" fill="#e5a24e" />
      <rect x="154" y="314" width="56" height="8" rx="4" fill="#e5a24e" />

      {/* Plant */}
      <path d="M462 320 h56 l-8 -52 h-40 z" fill="#0c3d44" />
      <path d="M490 268 C 470 236 458 214 450 186" fill="none" stroke="#3f9c88" strokeWidth="4" strokeLinecap="round" />
      <path d="M490 268 C 496 232 508 208 520 186" fill="none" stroke="#3f9c88" strokeWidth="4" strokeLinecap="round" />
      <ellipse cx="448" cy="176" rx="22" ry="9" transform="rotate(-50 448 176)" fill="#63c2aa" />
      <ellipse cx="472" cy="208" rx="20" ry="8" transform="rotate(-40 472 208)" fill="#4fae97" />
      <ellipse cx="520" cy="178" rx="22" ry="9" transform="rotate(48 520 178)" fill="#7bd6be" />
      <ellipse cx="504" cy="210" rx="18" ry="8" transform="rotate(36 504 210)" fill="#4fae97" />

      {/* Scissors badge */}
      <circle cx="494" cy="84" r="28" fill="url(#sal-gold)" />
      <g stroke="#062a30" strokeWidth="3" strokeLinecap="round" fill="none">
        <path d="M482 72 L506 96 M506 72 L482 96" />
        <circle cx="479" cy="99" r="5" />
        <circle cx="509" cy="99" r="5" />
      </g>

      <Spark x={240} y={68} scale={1} />
      <Spark x={572} y={190} scale={0.7} fill="#5ff2d4" />
    </svg>
  );
}

export function ClinicArt() {
  return (
    <svg viewBox="0 0 600 380" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className="ld-art-svg">
      <defs>
        <linearGradient id="cl-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0f666f" />
          <stop offset="1" stopColor="#052833" />
        </linearGradient>
        <linearGradient id="cl-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d8fbf3" />
          <stop offset="1" stopColor="#7fd6d3" />
        </linearGradient>
        <linearGradient id="cl-mint" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5ff2d4" />
          <stop offset="1" stopColor="#1fb3a2" />
        </linearGradient>
        <radialGradient id="cl-glow" cx="0.2" cy="0.15" r="0.65">
          <stop offset="0" stopColor="#5ff2d4" stopOpacity="0.34" />
          <stop offset="1" stopColor="#5ff2d4" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="380" fill="url(#cl-bg)" />
      <rect width="600" height="380" fill="url(#cl-glow)" />
      <rect x="0" y="322" width="600" height="58" fill="#03161c" opacity="0.7" />

      {/* Window view */}
      <rect x="330" y="48" width="190" height="212" rx="30" fill="url(#cl-sky)" stroke="#e8fbf6" strokeOpacity="0.45" strokeWidth="4" />
      <circle cx="466" cy="106" r="28" fill="#ffcb7d" />
      <path d="M330 230 C 376 186 420 214 456 190 C 494 166 522 186 520 200 V 260 H 330 Z" fill="#4fb6ae" opacity="0.85" />
      <path d="M330 252 C 380 224 430 244 520 218 V 260 H 330 Z" fill="#2c8f8e" />
      <line x1="425" y1="48" x2="425" y2="260" stroke="#e8fbf6" strokeOpacity="0.5" strokeWidth="4" />
      <line x1="330" y1="158" x2="520" y2="158" stroke="#e8fbf6" strokeOpacity="0.5" strokeWidth="4" />

      {/* Clipboard */}
      <rect x="66" y="70" width="204" height="244" rx="22" fill="#fffaf0" />
      <rect x="66" y="70" width="204" height="244" rx="22" fill="none" stroke="#d8ebe5" />
      <rect x="138" y="54" width="60" height="26" rx="12" fill="#0e6b73" />
      <rect x="150" y="62" width="36" height="8" rx="4" fill="#7fd6d3" />
      <rect x="146" y="118" width="44" height="14" rx="7" fill="url(#cl-mint)" />
      <rect x="162" y="102" width="12" height="46" rx="6" fill="url(#cl-mint)" />
      <rect x="96" y="180" width="144" height="10" rx="5" fill="#cfe6df" />
      <rect x="96" y="204" width="108" height="10" rx="5" fill="#dcefe9" />
      <rect x="96" y="228" width="128" height="10" rx="5" fill="#dcefe9" />
      <rect x="96" y="258" width="72" height="26" rx="13" fill="#e5f5ef" />
      <path d="M108 271 l5 5 l10 -11" fill="none" stroke="#0e6b73" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />

      {/* Heartbeat line */}
      <polyline points="300,318 344,318 360,286 378,334 396,302 412,318 452,318" fill="none" stroke="#ffcb7d" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" opacity="0.9" />

      {/* Capsule */}
      <g transform="rotate(-24 486 254)">
        <rect x="446" y="238" width="80" height="32" rx="16" fill="url(#cl-mint)" />
        <path d="M486 238 h24 a16 16 0 0 1 0 32 h-24 z" fill="#fffaf0" opacity="0.9" />
      </g>

      {/* Plant */}
      <path d="M540 318 h44 l-6 -40 h-32 z" fill="#083740" />
      <ellipse cx="548" cy="258" rx="18" ry="8" transform="rotate(-44 548 258)" fill="#63c2aa" />
      <ellipse cx="574" cy="258" rx="18" ry="8" transform="rotate(44 574 258)" fill="#4fae97" />
      <line x1="562" y1="280" x2="562" y2="250" stroke="#3f9c88" strokeWidth="4" strokeLinecap="round" />

      <Spark x={300} y={74} scale={0.9} />
      <Spark x={46} y={300} scale={0.75} fill="#5ff2d4" />
    </svg>
  );
}

export function SpaArt() {
  return (
    <svg viewBox="0 0 600 380" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className="ld-art-svg">
      <defs>
        <linearGradient id="spa-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0a4641" />
          <stop offset="1" stopColor="#031b22" />
        </linearGradient>
        <radialGradient id="spa-glow" cx="0.68" cy="0.28" r="0.65">
          <stop offset="0" stopColor="#ffcb7d" stopOpacity="0.4" />
          <stop offset="1" stopColor="#ffcb7d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="spa-flame" cx="0.5" cy="0.75" r="0.6">
          <stop offset="0" stopColor="#fff3c4" />
          <stop offset="0.6" stopColor="#ffcb7d" />
          <stop offset="1" stopColor="#f08a3e" />
        </radialGradient>
        <linearGradient id="spa-stone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6c8187" />
          <stop offset="1" stopColor="#2f4248" />
        </linearGradient>
      </defs>
      <rect width="600" height="380" fill="url(#spa-bg)" />
      <rect width="600" height="380" fill="url(#spa-glow)" />

      {/* Ripples */}
      <ellipse cx="300" cy="330" rx="240" ry="34" fill="none" stroke="#5ff2d4" strokeOpacity="0.16" />
      <ellipse cx="300" cy="330" rx="160" ry="22" fill="none" stroke="#5ff2d4" strokeOpacity="0.2" />

      {/* Candle */}
      <circle cx="338" cy="196" r="56" fill="#ffcb7d" opacity="0.16" />
      <rect x="308" y="232" width="60" height="90" rx="14" fill="#fff1d9" />
      <ellipse cx="338" cy="234" rx="30" ry="9" fill="#ffe4bc" />
      <ellipse cx="338" cy="318" rx="34" ry="8" fill="#0a2d30" opacity="0.55" />
      <line x1="338" y1="230" x2="338" y2="218" stroke="#3a2a1a" strokeWidth="3" strokeLinecap="round" />
      <path d="M338 214 C 324 196 332 180 338 166 C 346 180 354 196 338 214 Z" fill="url(#spa-flame)" />
      <circle cx="338" cy="196" r="26" fill="#ffd79b" opacity="0.28" />

      {/* Stones */}
      <ellipse cx="164" cy="316" rx="82" ry="28" fill="url(#spa-stone)" />
      <ellipse cx="164" cy="306" rx="70" ry="22" fill="#5a6f75" />
      <ellipse cx="172" cy="276" rx="58" ry="22" fill="url(#spa-stone)" />
      <ellipse cx="172" cy="268" rx="48" ry="17" fill="#6c8187" />
      <ellipse cx="180" cy="242" rx="38" ry="17" fill="#d9a86c" />
      <ellipse cx="180" cy="236" rx="30" ry="12" fill="#f0c184" />

      {/* Eucalyptus */}
      <path d="M430 322 C 444 260 466 190 498 90" fill="none" stroke="#3f9c88" strokeWidth="5" strokeLinecap="round" />
      {[
        [444, 282, -46], [486, 270, 48], [462, 232, -42], [508, 220, 52],
        [480, 182, -38], [524, 172, 56], [500, 134, -34], [540, 124, 60],
      ].map(([cx, cy, rot], i) => (
        <ellipse key={i} cx={cx} cy={cy} rx="26" ry="10" transform={`rotate(${rot} ${cx} ${cy})`} fill={i % 2 ? "#63c2aa" : "#86d4bd"} />
      ))}

      {/* Towels */}
      <rect x="60" y="250" width="112" height="26" rx="13" fill="#fff7ea" />
      <rect x="60" y="280" width="112" height="26" rx="13" fill="#f0e4d0" />
      <ellipse cx="172" cy="263" rx="10" ry="13" fill="#e9dcc6" />

      <Spark x={230} y={120} scale={0.95} />
      <Spark x={440} y={62} scale={0.75} fill="#5ff2d4" />
      <Spark x={90} y={120} scale={0.8} fill="#5ff2d4" opacity={0.7} />
    </svg>
  );
}

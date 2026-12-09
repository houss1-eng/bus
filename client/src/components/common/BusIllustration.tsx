import { cn } from '@/lib/utils';

/** Decorative school-bus scene for the sign-in page. */
export function BusIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 520 380" className={cn('w-full', className)} role="img" aria-label="A yellow school bus driving along its route">
      <defs>
        <linearGradient id="bi-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3B82F6" stopOpacity="0.25" />
          <stop offset="1" stopColor="#3B82F6" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="bi-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFD766" />
          <stop offset="1" stopColor="#F5B81F" />
        </linearGradient>
      </defs>

      {/* Sky glow + sun */}
      <ellipse cx="260" cy="190" rx="250" ry="170" fill="url(#bi-sky)" />
      <circle cx="420" cy="78" r="34" fill="#FFC83D" opacity="0.9" />
      <circle cx="420" cy="78" r="50" fill="#FFC83D" opacity="0.15" />

      {/* Clouds */}
      <g fill="#fff" opacity="0.85" style={{ animation: 'float 6s ease-in-out infinite' }}>
        <ellipse cx="110" cy="80" rx="38" ry="14" />
        <ellipse cx="135" cy="70" rx="26" ry="16" />
        <ellipse cx="300" cy="52" rx="30" ry="11" />
        <ellipse cx="318" cy="45" rx="18" ry="11" />
      </g>

      {/* City silhouette */}
      <g fill="#ffffff" opacity="0.08">
        <rect x="40" y="150" width="46" height="110" rx="4" />
        <rect x="92" y="120" width="38" height="140" rx="4" />
        <rect x="136" y="170" width="52" height="90" rx="4" />
        <rect x="350" y="140" width="44" height="120" rx="4" />
        <rect x="400" y="165" width="58" height="95" rx="4" />
        <rect x="464" y="130" width="30" height="130" rx="4" />
      </g>

      {/* School */}
      <g transform="translate(372 150)">
        <rect x="0" y="40" width="110" height="72" rx="6" fill="#ffffff" opacity="0.95" />
        <path d="M-8 44 L55 8 L118 44 Z" fill="#E2554F" />
        <rect x="45" y="72" width="20" height="40" rx="3" fill="#142D4E" />
        <rect x="12" y="56" width="20" height="16" rx="3" fill="#3B82F6" opacity="0.8" />
        <rect x="78" y="56" width="20" height="16" rx="3" fill="#3B82F6" opacity="0.8" />
        <circle cx="55" cy="30" r="7" fill="#fff" />
        <line x1="55" y1="-14" x2="55" y2="8" stroke="#fff" strokeWidth="2" />
        <path d="M55 -14 L72 -9 L55 -4 Z" fill="#FFC83D" />
      </g>

      {/* Road */}
      <path d="M0 296 Q 260 262 520 296 L520 380 L0 380 Z" fill="#0b1a2e" opacity="0.55" />
      <path d="M0 322 Q 260 290 520 322" stroke="#FFC83D" strokeWidth="4" strokeDasharray="22 18" fill="none" opacity="0.8" />

      {/* Route line with stops */}
      <path d="M40 250 C 120 200, 180 260, 250 220 S 360 190, 400 205" stroke="#3B82F6" strokeWidth="4" fill="none" strokeLinecap="round" strokeDasharray="2 10" />
      <circle cx="40" cy="250" r="7" fill="#fff" stroke="#3B82F6" strokeWidth="4" />
      <circle cx="160" cy="232" r="7" fill="#fff" stroke="#3B82F6" strokeWidth="4" />

      {/* Map pin */}
      <g transform="translate(236 150)" style={{ animation: 'float 3.5s ease-in-out infinite' }}>
        <path d="M18 0 C 8 0 0 8 0 18 C 0 31 18 48 18 48 C 18 48 36 31 36 18 C 36 8 28 0 18 0 Z" fill="#E2554F" />
        <circle cx="18" cy="18" r="7" fill="#fff" />
      </g>

      {/* Bus */}
      <g transform="translate(92 214)">
        <ellipse cx="128" cy="98" rx="132" ry="9" fill="#000" opacity="0.25" />
        <rect x="0" y="0" width="250" height="88" rx="16" fill="url(#bi-body)" />
        <path d="M220 0 h14 a16 16 0 0 1 16 16 v40 h-30 Z" fill="#F5B81F" />
        {/* Windows */}
        {[14, 62, 110, 158].map((x) => (
          <rect key={x} x={x} y="12" width="40" height="30" rx="6" fill="#142D4E" opacity="0.92" />
        ))}
        <rect x="206" y="12" width="36" height="34" rx="6" fill="#bfe0ff" />
        <rect x="18" y="16" width="12" height="22" rx="3" fill="#fff" opacity="0.14" />
        {/* Stripe & text */}
        <rect x="0" y="52" width="250" height="7" fill="#142D4E" />
        <text x="22" y="78" fontSize="13" fontWeight="800" fill="#142D4E" letterSpacing="2.5" fontFamily="inherit">
          SCHOOL BUS
        </text>
        {/* Door */}
        <rect x="176" y="20" width="24" height="60" rx="4" fill="#142D4E" opacity="0.85" />
        <line x1="188" y1="22" x2="188" y2="78" stroke="#FFC83D" strokeWidth="1.5" />
        {/* Lights & stop sign */}
        <circle cx="244" cy="66" r="5" fill="#FFF4C2" />
        <rect x="-8" y="30" width="10" height="20" rx="3" fill="#142D4E" />
        <g transform="translate(-30 26)">
          <polygon points="8,0 20,0 28,8 28,20 20,28 8,28 0,20 0,8" fill="#E2554F" />
          <text x="14" y="18" fontSize="7" fontWeight="800" fill="#fff" textAnchor="middle" fontFamily="inherit">
            STOP
          </text>
        </g>
        {/* Wheels */}
        {[52, 196].map((cx) => (
          <g key={cx} transform={`translate(${cx} 90)`}>
            <circle r="19" fill="#142D4E" />
            <circle r="9" fill="#cbd5e1" />
            <g style={{ animation: 'wheel-spin 1.6s linear infinite', transformOrigin: '0 0' }}>
              <rect x="-1.5" y="-8" width="3" height="16" rx="1.5" fill="#64748b" />
              <rect x="-8" y="-1.5" width="16" height="3" rx="1.5" fill="#64748b" />
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}

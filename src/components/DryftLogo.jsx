export default function DryftLogo({ className = 'h-8 w-8' }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" fill="none" className={className} aria-label="Dryft">
      <defs>
        <linearGradient id="dryft-route" x1="7" y1="7" x2="33" y2="28" gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor="#00E5FF" /><stop offset="100%" stopColor="#10F5A0" /></linearGradient>
        <linearGradient id="dryft-wave" x1="14" y1="31" x2="34" y2="31" gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor="#FFB020" /><stop offset="100%" stopColor="#FF5A36" /></linearGradient>
      </defs>
      <rect x="7" y="7" width="4.5" height="26" rx="2.25" fill="url(#dryft-route)" />
      <path d="M15 9.5H20.5C28 9.5 33 14 33 20C33 23.6 30.4 26.2 26 26.8" stroke="url(#dryft-route)" strokeWidth="4.2" strokeLinecap="round" />
      <path d="M27.8 23.6L24.6 26.9L28.4 29.4" stroke="#10F5A0" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.8 32.2C17.8 30.2 20.8 30.2 23.8 32.2C26.8 34.2 29.8 34.2 33.2 32.2" stroke="url(#dryft-wave)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

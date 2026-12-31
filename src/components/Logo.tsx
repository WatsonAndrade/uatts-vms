/** O mesmo desenho de build/icon.png. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <defs>
        <linearGradient id="uvms-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4f8cff" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#uvms-logo)" />
      <circle cx="12" cy="12" r="6.2" fill="none" stroke="#fff" strokeWidth="2.1" />
      <circle cx="12" cy="12" r="2.4" fill="#fff" />
    </svg>
  )
}

import type { ReactNode } from 'react'

const SPEAKER = <path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z" />

const ICONS = {
  camera: (
    <>
      <path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.25" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  download: <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />,
  folder: <path d="M3 6a1 1 0 0 1 1-1h5l2 2.5h9a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />,
  fullscreen: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  more: <path d="M12 5.5v.01M12 12v.01M12 18.5v.01" strokeWidth="3" />,
  mute: (
    <>
      {SPEAKER}
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    </>
  ),
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth="3" />,
  pencil: <path d="M4 20l1-4L16 5l3 3L8 19z" />,
  photos: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="8.5" cy="10" r="1.5" />
      <path d="M4 17.5l5-4.5 3.5 3L16 12.5l4.5 4" />
    </>
  ),
  play: <path d="M8 5.5l10.5 6.5L8 18.5z" fill="currentColor" />,
  plug: <path d="M9 7V3.5M15 7V3.5M6 7.5h12V11a6 6 0 0 1-12 0zM12 17v3.5" />,
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M19.5 19.5l-4.2-4.2" />
    </>
  ),
  sidebar: (
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M9 4.5v15" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20" />
      <circle cx="15" cy="7.5" r="2.25" />
      <circle cx="9" cy="16.5" r="2.25" />
    </>
  ),
  trash: <path d="M4.5 7h15M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7" />,
  volume: (
    <>
      {SPEAKER}
      <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" />
    </>
  ),
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof ICONS

interface Props {
  name: IconName
}

export function Icon({ name }: Props) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  )
}

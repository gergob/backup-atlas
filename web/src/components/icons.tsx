import type { SVGProps } from 'react'

// Backup Atlas's own icons, for the things only this app has. Drawn on Lucide's 24 px grid with
// the same round 1.75 stroke, so they sit next to the Lucide icons used everywhere else and
// take the same props (className, strokeWidth). The brand guide is docs/brand/README.md.

type IconProps = SVGProps<SVGSVGElement>

function Icon({ children, strokeWidth = 1.75, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

// A Blu-ray disc source.
export function BlurayDiscIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 6.5a5.5 5.5 0 0 1 5.5 5.5" />
    </Icon>
  )
}

// A folder source: a NAS share or a hard drive.
export function NasFolderIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6" />
    </Icon>
  )
}

// A ZIP archive whose contents are in the catalog.
export function ZipArchiveIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M11 5h1M11 8h1M11 11h1" />
      <rect x="10" y="13.5" width="3" height="4" rx="1" />
    </Icon>
  )
}

// A music album.
export function AlbumIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="14" cy="13" r="4" />
      <circle cx="14" cy="13" r="1" />
      <path d="M7 7v10" />
    </Icon>
  )
}

// Backup copies: the same file on two or more discs.
export function BackupCopiesIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="9" cy="12" r="6" />
      <circle cx="9" cy="12" r="1.5" />
      <path d="M15 7a6 6 0 0 1 0 10M18 5a8.5 8.5 0 0 1 0 14" />
    </Icon>
  )
}

// Search the catalog: a magnifier with a disc hub.
export function FindOnDiscIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <circle cx="10.5" cy="10.5" r="1.5" />
      <path d="M15.5 15.5 20 20" />
    </Icon>
  )
}

// Add a disc or folder to the catalog.
export function AddDiscIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10" cy="13" r="7.5" />
      <circle cx="10" cy="13" r="2" />
      <path d="M19.5 2.5v5M17 5h5" />
    </Icon>
  )
}

// A backup of the whole catalog.
export function CatalogBackupIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" />
    </Icon>
  )
}

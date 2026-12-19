// Details read from a file's own bytes during a scan. Every field is optional: files often
// lack some of them, and older discs have none.
export type FileMeta = {
  taken?: number // when the photo or video was taken, ms since epoch
  width?: number // pixels
  height?: number
  duration?: number // seconds (video and audio)
  make?: string // camera maker, e.g. "Apple"
  model?: string // camera model, e.g. "iPhone 15 Pro"
  lens?: string // lens model as the camera reports it
  exposure?: number // shutter time in seconds, e.g. 1/1200 = 0.000833
  fnumber?: number // aperture, e.g. 1.78
  iso?: number
  focal?: number // focal length in mm
  focal35?: number // 35 mm equivalent focal length
  artist?: string // audio tags
  album?: string
  title?: string
  track?: number
}

// One file or folder listed in a ZIP's central directory.
export type ZipEntry = {
  path: string // "/" separated, no leading "/", folders without a trailing "/"
  is_dir: boolean
  size: number // uncompressed size in bytes
  modified: number | null // ms since epoch
  method: number // 0 = stored (uncompressed), 8 = deflate, ...
  encrypted: boolean
  compressedSize: number
  localHeaderOffset: number
}

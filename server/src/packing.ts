// Packs what isn't backed up yet onto as few discs as the rules allow. No database in here.
//
// 1. A set to keep whole that fits on a disc is never split: the biggest first, each on the first
//    disc it fits on. One bigger than a disc is cut into as few parts as possible, between folders
//    where that takes no more discs; its last part is placed like any other set.
// 2. Discs with more free than the threshold (`slack`) are topped up from the sets that may split.
// 3. What's left of those goes whole on a disc with room for it, or else gets discs of its own.

export type PackFile = { id: number; size: number }
export type PackFolder = { id: number; files: number; bytes: number } // the files directly in it
export type PackSet = { path: string; name: string; split: 'whole' | 'may_split'; folders: PackFolder[] } // in path order
export type Part = {
  path: string
  name: string
  files: number
  bytes: number
  whole: boolean // all of the set
  continues: boolean // on a later disc
  folders: (PackFolder & { ids?: number[] })[] // ids: only these files of the folder
}
export type Packed = {
  files: number
  bytes: number
  parts: Part[]
  left_for: string | null // more is left free than the threshold, so this set isn't split
}

type Folder = Part['folders'][number]
type Disc = { free: number; parts: { set: PackSet; folders: Folder[] }[] }

// Folders that don't fit are looked past while filling a gap, up to this many for each disc.
const MAX_MISSES = 1000

const sum = (list: { files: number; bytes: number }[]) =>
  list.reduce((t, x) => ({ files: t.files + x.files, bytes: t.bytes + x.bytes }), { files: 0, bytes: 0 })
const some = (id: number, files: PackFile[]): Folder => ({
  id, files: files.length, bytes: files.reduce((t, f) => t + f.size, 0), ids: files.map((f) => f.id),
})

// `filesIn` lists a folder's files in order; it's asked only for folders that may have to be cut.
export function pack(sets: PackSet[], capacity: number, slack: number, filesIn: (folder: number) => PackFile[]): { discs: Packed[]; tooBig: PackFile[] } {
  const tooBig: PackFile[] = []
  const cut = new Map<number, PackFile[]>() // the files of folders that lost some, because they're too big or on a disc
  const filesOf = (f: Folder) => cut.get(f.id) ?? filesIn(f.id)

  const fitting = sets.map((set) => ({
    ...set,
    folders: set.folders.flatMap((folder): Folder[] => {
      if (folder.bytes <= capacity) return [folder]
      const files = filesIn(folder.id)
      const ok = files.filter((f) => f.size <= capacity)
      if (ok.length === files.length) return [folder]
      for (const f of files) if (f.size > capacity) tooBig.push(f)
      cut.set(folder.id, ok)
      return ok.length ? [some(folder.id, ok)] : []
    }),
  })).filter((set) => set.folders.length)

  const put = (disc: Disc, set: PackSet, folders: Folder[]) => {
    const part = disc.parts.find((p) => p.set === set)
    if (part) part.folders = [...part.folders, ...folders]
    else disc.parts.push({ set, folders })
    disc.free -= sum(folders).bytes
  }

  // 1. Sets to keep whole.
  const split: Disc[] = [] // the full parts of big sets
  const blocks: { set: PackSet; folders: Folder[]; bytes: number }[] = []
  for (const set of fitting) {
    if (set.split === 'may_split') continue
    const parts = sum(set.folders).bytes <= capacity ? [set.folders] : cutUp(set.folders, capacity, filesOf)
    const last = parts.pop()!
    for (const folders of parts) {
      const disc = { free: capacity, parts: [] }
      put(disc, set, folders)
      split.push(disc)
    }
    blocks.push({ set, folders: last, bytes: sum(last).bytes })
  }
  blocks.sort((a, b) => b.bytes - a.bytes)
  const mixed: Disc[] = []
  for (const { set, folders, bytes } of blocks) {
    const fits = (d: Disc) => d.free >= bytes
    let disc = mixed.find(fits) ?? split.find(fits)
    if (!disc) mixed.push((disc = { free: capacity, parts: [] }))
    put(disc, set, folders)
  }
  const discs = [...split, ...mixed]

  // 2 and 3. Sets that may split.
  const rest = fitting.filter((s) => s.split === 'may_split').map((set) => ({ set, folders: set.folders }))
  const fill = (disc: Disc) => {
    let misses = 0
    let taken = disc.parts.length > 0
    for (const item of rest) {
      const here: Folder[] = []
      const left: Folder[] = []
      let i = 0
      for (; i < item.folders.length; i++) {
        const folder = item.folders[i]
        if (folder.bytes <= disc.free) {
          here.push(folder)
          disc.free -= folder.bytes
          taken = true
          continue
        }
        if ((taken && disc.free <= slack) || misses > MAX_MISSES) break
        const [yes, no]: PackFile[][] = [[], []]
        for (const f of filesOf(folder)) {
          if (f.size <= disc.free) {
            yes.push(f)
            disc.free -= f.size
          } else no.push(f)
        }
        if (yes.length) {
          here.push(some(folder.id, yes))
          cut.set(folder.id, no)
          taken = true
        } else misses++
        left.push(yes.length ? some(folder.id, no) : folder)
      }
      item.folders = [...left, ...item.folders.slice(i)]
      if (here.length) disc.parts.push({ set: item.set, folders: here })
      if ((taken && disc.free <= slack) || misses > MAX_MISSES) break
    }
  }
  // Before a set gets a disc of its own, what's left of it may fit whole somewhere.
  const placeWhole = () => {
    for (const item of rest) {
      const { files, bytes } = sum(item.folders)
      const disc = files ? discs.find((d) => d.free >= bytes) : undefined
      if (!disc) continue
      put(disc, item.set, item.folders)
      item.folders = []
    }
  }
  for (const disc of discs) if (disc.free > slack) fill(disc)
  placeWhole()
  while (rest.some((r) => r.folders.length)) {
    const disc = { free: capacity, parts: [] }
    fill(disc)
    discs.push(disc)
    placeWhole()
  }

  return { discs: describe(discs, slack), tooBig }
}

function describe(discs: Disc[], slack: number): Packed[] {
  const totals = new Map<PackSet, number>() // files on all discs
  const last = new Map<PackSet, number>()
  discs.forEach((d, i) => {
    for (const { set, folders } of d.parts) {
      totals.set(set, (totals.get(set) ?? 0) + sum(folders).files)
      last.set(set, i)
    }
  })
  const result: Packed[] = []
  const later: { name: string; bytes: number }[] = [] // sets on later discs that were kept whole, the nearest last
  for (let i = discs.length - 1; i >= 0; i--) {
    const parts = discs[i].parts.map(({ set, folders }): Part => {
      const { files, bytes } = sum(folders)
      return { path: set.path, name: set.name, files, bytes, whole: files === totals.get(set), continues: last.get(set)! > i, folders }
    })
    const { free } = discs[i]
    result.push({ ...sum(parts), parts, left_for: (free > slack && later.findLast((s) => s.bytes > free)?.name) || null })
    for (let j = parts.length - 1; j >= 0; j--) if (parts[j].whole && discs[i].parts[j].set.split === 'whole') later.push(parts[j])
  }
  return result.reverse()
}

// Cuts folders, in order, into as few parts as possible. Going back from the end gives the earliest
// place from where the rest fits in 1, 2, 3... parts; then each part ends after the last folder that
// doesn't cost an extra disc, or inside a folder when there is none.
function cutUp(folders: Folder[], capacity: number, filesOf: (f: Folder) => PackFile[]): Folder[][] {
  type Place = [folder: number, file: number]
  const starts: Place[] = []
  let free = capacity
  for (let i = folders.length - 1; i >= 0; i--) {
    if (folders[i].bytes <= free) {
      free -= folders[i].bytes
      continue
    }
    const files = filesOf(folders[i])
    for (let j = files.length - 1; j >= 0; j--) {
      if (files[j].size > free) {
        starts.push(j + 1 < files.length ? [i, j + 1] : [i + 1, 0])
        free = capacity
      }
      free -= files[j].size
    }
  }

  const parts: Folder[][] = []
  let [at, from]: Place = [0, 0]
  for (let left = starts.length; left >= 0; left--) {
    const must = left ? starts[left - 1] : [folders.length, 0] // this part has to come at least this far
    const part: Folder[] = []
    free = capacity
    for (; at < folders.length; at++, from = 0) {
      const files = from ? filesOf(folders[at]).slice(from) : null
      const folder = files ? some(folders[at].id, files) : folders[at]
      if (folder.bytes > free) break
      part.push(folder)
      free -= folder.bytes
    }
    if (at < folders.length && (at < must[0] || (at === must[0] && from < must[1]))) {
      const files = filesOf(folders[at])
      const start = from
      while (files[from].size <= free) free -= files[from++].size
      part.push(some(folders[at].id, files.slice(start, from)))
    }
    parts.push(part)
  }
  return parts
}

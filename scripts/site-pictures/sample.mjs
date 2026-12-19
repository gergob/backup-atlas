// A made-up catalog for the website's pictures: nothing here comes from a real one. The same numbers every time.

let seed = 7
const random = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const between = (a, b) => a + random() * (b - a)
const MB = 1024 ** 2
const local = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime()

// ---------------------------------------------------------------- photos and videos

const PHONE = { make: 'Apple', model: 'iPhone 15 Pro' }
const CAMERA = { make: 'SONY', model: 'ILCE-6400' }

const photo = (path, mb, taken, camera, size) => ({
  path, size: Math.round(mb * MB), modified: taken, taken,
  meta: { ...camera, width: size[0], height: size[1], exposure: 1 / [125, 250, 500, 1200][Math.floor(random() * 4)], fnumber: 1.8, iso: [64, 100, 200, 400][Math.floor(random() * 4)] },
})
const video = (path, mbPerSecond, seconds, taken, camera = PHONE) => ({
  path, size: Math.round(seconds * mbPerSecond * MB), modified: taken, taken,
  meta: { ...camera, width: 3840, height: 2160, duration: seconds },
})

// Days of phone photos with a video now and then.
function phone(folder, first, count, [y, m, d], perDay) {
  return Array.from({ length: count }, (_, i) => {
    const at = local(y, m, d + Math.floor(i / perDay), 8 + Math.floor(((i % perDay) / perDay) * 12), Math.floor(random() * 60))
    const name = `${folder}/IMG_${first + i}`
    return i % 9 === 1 ? video(`${name}.MOV`, 5.4, Math.round(between(12, 160)), at) : photo(`${name}.HEIC`, between(2.4, 4.9), at, PHONE, [4032, 3024])
  })
}
// A camera's RAW files with their JPGs.
function camera(folder, first, count, [y, m, d]) {
  return Array.from({ length: count }, (_, i) => {
    const at = local(y, m, d, 9 + Math.floor((i / count) * 9), i % 60)
    const name = `${folder}/DSC0${first + i}`
    return [photo(`${name}.ARW`, between(23.8, 24.9), at, CAMERA, [6000, 4000]), photo(`${name}.JPG`, between(8, 12), at, CAMERA, [6000, 4000])]
  }).flat()
}

const photos2022 = [
  ...camera('Camera/2022-05 Lake district', 1010, 240, [2022, 5, 14]),
  ...camera('Camera/2022-09 Vineyards', 2010, 270, [2022, 9, 3]),
  ...phone('Phone/2022-summer', 1200, 480, [2022, 6, 20], 9),
]
const photos2023 = [
  ...camera('Camera/2023-04 Spring walk', 3010, 160, [2023, 4, 22]),
  ...camera('Camera/2023-10 Autumn hills', 4010, 210, [2023, 10, 14]),
  ...phone('Phone/2023-winter', 2410, 230, [2023, 12, 2], 8),
]
const photos2024 = [
  ...camera('Camera/2024-07-15 Coast', 7700, 420, [2024, 7, 15]),
  ...camera('Camera/2024-09 Old town', 8300, 260, [2024, 9, 7]),
  ...phone('Phone/2024-summer', 4102, 412, [2024, 7, 14], 7),
  { path: 'Phone/2024-summer/notes.txt', size: 2048, modified: local(2024, 8, 30), taken: null, meta: null },
]
const photos2025 = [...camera('Camera/2025-06 Islands', 9100, 370, [2025, 6, 8]), ...phone('Phone/2025-summer', 6020, 520, [2025, 6, 28], 9)]
const videos = [
  ['1998 Birthday (VHS)', 21], ['2004 Garden party', 34], ['2011 First day of school', 18], ['2016 Wedding', 96], ['2019 Sailing week', 74], ['2022 Grandma at 80', 52],
].flatMap(([name, minutes], i) => [
  video(`${name}/${name}.mp4`, 2.35, minutes * 60, local(Number(name.slice(0, 4)), 6, 12 + i), {}),
  { path: `${name}/notes.txt`, size: 1400 + i * 90, modified: local(2022, 11, 2), taken: null, meta: null },
])

// ---------------------------------------------------------------- music: artists, albums and tracks that don't exist

const ALBUMS = [
  ['Marta Kovacs Trio', 'Night Ferry', 9], ['Marta Kovacs Trio', 'Small Hours', 11],
  ['Öböl', 'Parti sáv', 10], ['Öböl', 'Köd', 8], ['Öböl', 'Hullámtörő', 12],
  ['Paper Lantern Club', 'Glasshouse', 10], ['Paper Lantern Club', 'Field Notes', 13], ['Paper Lantern Club', 'Second Winter', 9], ['Paper Lantern Club', 'Live at the Boathouse', 14],
  ['Tin Harbour', 'Low Bridge', 10], ['Tin Harbour', 'Signal Fires', 12],
  ['Vera Lindqvist', 'Letters to the North', 11], ['Vera Lindqvist', 'Snowblind', 9],
]
const WORDS = ['Harbor Lights', 'Slow Tide', 'Paper Boats', 'The Long Way Round', 'Salt', 'Blue Hour', 'Low Water', 'Home by Morning', 'Lanterns', 'First Frost', 'Undertow', 'Glass', 'Northbound', 'Quiet Streets']
const music = ALBUMS.flatMap(([artist, album, tracks], a) =>
  Array.from({ length: tracks }, (_, i) => {
    const title = i ? WORDS[(a * 3 + i) % WORDS.length] : album
    const duration = Math.round(between(170, 420))
    return {
      path: `${artist}/${album}/${String(i + 1).padStart(2, '0')} - ${title}.flac`, size: Math.round(duration * 0.112 * MB), modified: local(2021, 3, 1 + a), taken: null,
      meta: { artist, album, title, track: i + 1, duration },
    }
  }),
)
// The disc is fuller than the shelf shows: recordings without tags.
const recordings = Array.from({ length: 46 }, (_, i) => ({
  path: `_Live recordings/Session ${String(i + 1).padStart(2, '0')}.wav`, size: Math.round(between(560, 700) * MB), modified: local(2020, 1 + (i % 12), 5), taken: null, meta: { duration: Math.round(between(3300, 4000)) },
}))

// ---------------------------------------------------------------- the NAS: all of that, and what only it has

const inside = (folder, files) => files.map((f) => ({ ...f, path: `${folder}/${f.path}` }))
const documents = (folder, count, [from, to], names) =>
  Array.from({ length: count }, (_, i) => ({
    path: `${folder}/${names[i % names.length].replace('#', String(Math.floor(i / names.length) + 1).padStart(2, '0'))}`, size: Math.round(between(from, to) * MB),
    modified: local(2026, 1 + (i % 11), 1 + (i % 27)), taken: null, meta: null,
  }))
const nas = [
  ...inside('Photos/2022', photos2022), ...inside('Photos/2023', photos2023), ...inside('Photos/2024', photos2024), ...inside('Photos/2025', photos2025),
  ...documents('Photos/2024/Edits', 14, [80, 140], ['Coast #.tif']),
  ...inside('Family videos', videos), ...inside('Music', [...music, ...recordings]),
  ...documents('Projects/Harbor House', 420, [20, 160], ['Drawings/Floor plan #.dwg', 'Renders/Exterior #.tif', 'Site visits/Visit #.mov']),
  ...documents('Projects/Lakeside Cabin', 240, [15, 120], ['Drawings/Cabin #.dwg', 'Renders/Porch #.tif']),
  ...documents('People/Anna', 900, [4, 22], ['Thesis/Chapter #.pdf', 'Illustrations/Sketch #.psd', 'Recipes/Recipe #.pdf']),
  ...documents('People/Ben', 600, [6, 24], ['Sheet music/Piece #.pdf', 'Workshop/Plan #.pdf']),
  ...documents('Ebooks', 1100, [1, 12], ['Novels/Novel #.epub', 'Travel/Guide #.pdf', 'Cooking/Cookbook #.pdf']),
]
// Some of one folder went into a ZIP on another disc, so a few files have three copies.
const zip = 'Family videos extras/phone-summer.zip'
const zipped = photos2024.filter((f) => f.path.endsWith('.HEIC')).slice(0, 60).map((f) => ({ ...f, path: f.path.replace('Phone', zip) }))

export const SOURCES = [
  { name: 'Photos 2022', kind: 'disc', notes: 'Blue case, shelf 1', entries: photos2022 },
  { name: 'Photos 2023', kind: 'disc', notes: 'Blue case, shelf 1', entries: photos2023 },
  { name: 'Photos 2024', kind: 'disc', notes: 'Blue case, shelf 2', entries: photos2024 },
  { name: 'Family videos', kind: 'disc', notes: 'Shelf 2', entries: [...videos, { path: zip, size: 214 * MB, modified: local(2024, 9, 1), is_archive: true, taken: null, meta: null }, ...zipped] },
  { name: 'Music FLAC', kind: 'disc', notes: 'Shelf 3', entries: [...music, ...recordings] },
  { name: 'Home NAS', kind: 'folder', notes: '', entries: nas },
]

export const SEARCHES = [
  { name: 'Videos over 1 GB', query: '', filters: { kind: ['video'], size_min: 1024 ** 3 } },
  { name: 'Sony RAW files', query: '.arw', filters: { camera: ['ILCE-6400'] } },
  { name: 'Recipes', query: 'recipe', filters: { kind: ['document'] } },
]

const one = (path, name = '') => ({ path, mode: 'one', name })
export const PLAN = {
  name: 'Offsite copy', margin_pct: 2, split_slack_bytes: 3e9,
  rules: [...[2022, 2023, 2024, 2025].map((y) => one(`Photos/${y}`, `Photos ${y}`)), one('Family videos'), one('Music'), one('Ebooks'), { path: 'Projects', mode: 'each' }, { path: 'People', mode: 'each' }],
}
export const OFFSITE = ['Photos 2022', 'Photos 2023', 'Photos 2024', 'Family videos'] // the music disc is still here

// Draws the previews, in the browser: landscapes for photos and videos, shapes for album covers.
export function drawPreviews(scenes, covers) {
  let s = 11
  const rnd = (a = 0, b = 1) => ((s = (s * 48271) % 2147483647), a + (s / 2147483647) * (b - a))
  const canvas = document.createElement('canvas')
  const c = canvas.getContext('2d')
  const data = () => canvas.toDataURL('image/webp', 0.86).split(',')[1]
  // sky top, sky bottom, sun, far hills, near hills
  const LIGHT = [
    ['#5aa9d6', '#d8eef5', '#fff7d6', [112, 150, 170], [44, 94, 72]], ['#f08a5d', '#fbe3c0', '#fff1c9', [176, 112, 108], [70, 42, 58]],
    ['#8ec5e8', '#eef6ee', '#ffffff', [140, 170, 150], [64, 112, 62]], ['#3b4a7a', '#e79a8b', '#ffe0b0', [104, 92, 136], [32, 34, 62]],
    ['#101a38', '#33507e', '#f4efd8', [42, 62, 104], [12, 20, 40]], ['#9bb9c9', '#eef0ec', '#ffffff', [148, 168, 176], [74, 96, 104]],
  ]
  const out = { scenes: [], covers: [] }
  canvas.width = 320
  canvas.height = 240
  for (let n = 0; n < scenes; n++) {
    const [top, bottom, sun, far, near] = LIGHT[n % LIGHT.length]
    const horizon = rnd(105, 150)
    const sky = c.createLinearGradient(0, 0, 0, horizon + 20)
    sky.addColorStop(0, top)
    sky.addColorStop(1, bottom)
    c.fillStyle = sky
    c.fillRect(0, 0, 320, 240)
    const [x, y] = [rnd(50, 270), rnd(30, horizon - 25)]
    const glow = c.createRadialGradient(x, y, 4, x, y, 90)
    glow.addColorStop(0, sun)
    glow.addColorStop(0.14, sun + 'aa')
    glow.addColorStop(1, sun + '00')
    c.fillStyle = glow
    c.fillRect(0, 0, 320, 240)
    const layers = 5
    const water = n % 3 === 1
    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1)
      c.fillStyle = `rgb(${far.map((v, i) => Math.round(v + (near[i] - v) * t)).join()})`
      const base = horizon + t * 70 - 8
      const [a, b, p, q] = [rnd(10, 26) * (1.1 - t * 0.5), rnd(3, 8), rnd(0, 6), rnd(0, 6)]
      const ridge = (px) => base - a * Math.sin(px / 62 + p) - b * Math.sin(px / 17 + q) - 2 * Math.sin(px / 5 + p)
      c.beginPath()
      c.moveTo(0, 240)
      for (let px = 0; px <= 320; px += 2) c.lineTo(px, ridge(px))
      c.lineTo(320, 240)
      c.fill()
      if (l === layers - 1 && !water) {
        for (let k = 0; k < 16; k++) { // trees
          const tx = rnd(0, 320)
          const h = rnd(14, 34)
          const ty = ridge(tx) + 4
          c.beginPath()
          c.moveTo(tx - h * 0.28, ty)
          c.lineTo(tx, ty - h)
          c.lineTo(tx + h * 0.28, ty)
          c.fill()
        }
      }
    }
    if (water) {
      const sea = c.createLinearGradient(0, horizon + 35, 0, 240)
      sea.addColorStop(0, bottom)
      sea.addColorStop(1, top)
      c.fillStyle = sea
      c.fillRect(0, horizon + 35, 320, 240)
      c.fillStyle = sun + '99'
      for (let k = 0; k < 26; k++) {
        const wy = rnd(horizon + 38, 238)
        const w = rnd(6, 34)
        c.fillRect(x - w / 2 + rnd(-14, 14), wy, w, 1.4)
      }
    }
    out.scenes.push(data())
  }
  canvas.width = canvas.height = 320
  const INK = [['#23445e', '#e8b04a', '#f3ead7'], ['#7a3b2e', '#f0c9a0', '#2b1d1a'], ['#2f5d50', '#dfe8c8', '#e2725b'], ['#4b3f72', '#f2a7a0', '#f7efe2'], ['#c9a227', '#2d2a26', '#f6f1e3'], ['#e6ded0', '#1f4e5f', '#d1495b'], ['#14213d', '#8fb8de', '#fca311']]
  for (let n = 0; n < covers; n++) {
    const [bg, a, b] = INK[n % INK.length]
    c.fillStyle = bg
    c.fillRect(0, 0, 320, 320)
    const kind = n % 4
    for (let k = 0; k < 7; k++) {
      c.fillStyle = c.strokeStyle = k % 2 ? a : b
      c.beginPath()
      if (kind === 0) c.arc(160, 350 - k * 8, 250 - k * 36, 0, 7)
      else if (kind === 1) c.rect(34 + k * 37, 290 - rnd(60, 240), 22, 320)
      else if (kind === 2) c.arc(rnd(40, 280), rnd(40, 280), rnd(14, 62), 0, 7)
      else {
        c.lineWidth = 9
        for (let px = -10; px < 340; px += 6) c.lineTo(px, 60 + k * 36 + 16 * Math.sin(px / 42 + k * 0.7 + n))
        c.stroke()
        continue
      }
      c.fill()
    }
    out.covers.push(data())
  }
  return out
}

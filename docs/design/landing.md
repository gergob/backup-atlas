# Landing page

The public website for Backup Atlas (December 2026, brought up to date after backup planning,
the phone layout and security hardening): a home page, an install guide, a privacy page and a
roadmap, on desktop and phone. The look is the app's own: see [README.md](README.md) and [the brand guide](../brand/README.md).

`source/landing*.dc.html` is the mockup source (design canvas format): the exact copy, spacing
and colors, not code to copy. Images in it point at the files listed under Assets. Copy that is
repeated (cards, steps, FAQ, the settings table) is in the `renderVals()` lists at the bottom of
each file; everything else is in the markup. Where this spec and a source differ, the source's
copy wins and this spec's structure wins.

The site is in [`site/`](../../site/README.md): its skeleton (header, footer, fonts) and its pages are built. All pages
share one header and one footer, those of the home page.

Nothing here is published yet. Don't deploy the site, push a Docker image or register a domain
until the owner decides to launch.

## Building it

| Page | From |
| --- | --- |
| `site/index.html`: all eleven home page sections below, desktop and phone | `landing.dc.html`, `landing-phone.dc.html`; the Roadmap section from `landing-roadmap-home.dc.html`, `landing-roadmap-home-phone.dc.html` |
| `site/install.html` | `landing-install-guide.dc.html` |
| `site/privacy.html`, `site/roadmap.html` | `landing-privacy.dc.html`, `landing-roadmap.dc.html` |
| the pictures in `site/img/` | Assets, below |

- **One header everywhere.** The other pages' mockups show a short menu (Install guide, Roadmap,
  Home); ignore it. Every page uses the home page's header and footer, as `site/` already does,
  with links to the home page written `index.html#…`. `site/site.test.mjs` checks this.
- **The menu** has six items, on all four pages: let it wrap rather than shrink the text; on the phone the
  menu is hidden as before.
- **The page title and description** in `site/index.html` follow the new headline: "Backup Atlas:
  search your backups and plan the next one", and a description naming discs, drives and NAS
  folders, single copies and planning the next backup.
- **The FAQ** is `<details>`/`<summary>`: it opens with no script (`site.js` only counts the opens).
- **Colors and type** are the variables at the top of `site/style.css` (from the brand guide). The
  mockups' hex values map onto them; add one only for a color the mockup uses and the sheet
  doesn't have.
- **Pictures** (as built: see Assets) go in `site/img/`, named as in the Assets table (`feature-backup-plan.png` and so
  on), with `width` and `height` set and `loading="lazy"` below the hero.
- **Phone crops**: where the phone design crops a wide screenshot (the planning section shows the
  top left of Backup status, zoomed to about 190 % in a 260 px high box), do it with a class in
  `style.css`, never an inline style.
- **Anchors**: `#features`, `#planning`, `#safety`, `#install`, `#built`, `#faq` on the home page; the install
  guide's sections are `#requirements`, `#install`, `#settings`, `#first-disc`, `#https`, `#updating`,
  `#backup` as in its source.
- **Done when** every link in the Links table works, `node --test site/site.test.mjs` passes, the
  pages read well from 360 px to 1440 px, and tap targets are 44 px or more.

## Positioning

Backup Atlas started as a catalog of backup discs; it is now a small **backup management** tool:
it catalogs every copy (discs, drives, NAS shares), shows what has only one copy or isn't offsite,
and plans the next backup. It never copies files itself: the person makes the copy with their own
tool (burning a Blu-ray is one option, filling a flash drive another) and Backup Atlas keeps
track. The copy says so: "plan the next backup" and "disc or drive", not "burn"; burning appears
only as one example. The headline is "Search your backups. **Plan the next one.**"

## Rules

- **A plain static site** in `site/`: hand-written HTML, one CSS file and one small script, no framework, no build
  step beyond copying files. One page per HTML file.
- **Fluid layout**: the desktop design is drawn at 1440 px, the phone design at 390 px. Below
  about 640 px the phone layout takes over (stacked sections, full-width buttons, the phone
  screenshot as the hero). Touch targets 44 px or more.
- **Counting visits, not tracking people**: self-hosted Umami only (see Analytics, decided December
  2026), no cookies, no other analytics and nothing from anyone else's servers. Self-host Inter and
  JetBrains Mono (the mockup loads them from Google Fonts; the site must not), so the privacy
  page stays true.
- **No "MVP" or "Early release"** (December 2026): Backup Atlas is a full app now. The install
  section and guide still say to back up `./data` before each update, as plain advice.
- **Docker only**: the only way to get it is the compose file. No pricing, no sign-up.
- **Placeholders** are written in brackets, `[LIKE THIS]`, in the source. Each one is listed below;
  none may ship.

## Home page

| Desktop | Phone |
| --- | --- |
| `source/landing.dc.html` | `source/landing-phone.dc.html` |

From the top:

1. **Header**: mark and "Backup Atlas" (links to the top), menu: Features, Backup planning,
   Install guide, Data safety, FAQ, Roadmap, and the teal "Install with Docker" button (to the install section). On
   the phone: mark, name and an "Install" button only.
2. **Hero**: the pill "Self-hosted with Docker · your catalog stays on your server"; the headline "Search your
   backups. **Plan the next one.**" (second half on the amber highlight); the line
   "Blu-rays, flash drives, external drives, NAS folders: scan each one once, then search them all
   without plugging them in. See which files have only one copy, and plan what goes on your next
   backup."; buttons "Install with Docker" and
   "How it keeps your data safe". Under them the photo grid in a browser frame with the same
   folder on a phone overlapping its bottom right (phone: the phone shot alone).
3. **How it works**: "Scan once. Search and plan from there." Three numbered cards: Scan a disc,
   drive or share; Search everything at once; Plan the next backup.
4. **Features** (`#features`): three cards with screenshots, backup copies first, then finding
   photos by date and camera, then music as albums; then eight small cards, four a row on desktop
   and two on the phone (ZIP files, NAS folders, rescan in place, saved searches, capacity, export
   and backup, on your phone, light and dark).
5. **Backup planning** (`#planning`): its own section, for the people with a NAS to copy offsite.
   "Plan your offsite copy, one disc or drive at a time.", a line on why (it already knows the NAS and
   every disc), then four numbered steps beside the Backup status screenshot (phone: the
   screenshot, cropped to its top left, above the steps): Make a plan, Compare media, Fill the
   suggested disc or drive, Scan it and see what is safe. Under them, highlighted in a teal callout with a shield icon: "**Backup Atlas never copies, zips or
   burns your files.** You make the copy with your own tool, and the plan follows what you really did."
6. **Data safety** (`#safety`): dark band, "Built for the 3-2-1 rule.", a line on three copies, two
   kinds of media, one offsite, and six points, three a row: read-only (and it never copies or
   writes your files), count every copy, know what is offsite, any media you like, stays on your
   network, back up the map too.
7. **Install** (`#install`): three steps, the "back up `./data` before each update" note, the compose file and
   `docker compose up -d`, and "Read the full install guide".
8. **Roadmap** (`#roadmap`, added December 2026): what's coming next, on the home page so visitors find it.
   Eyebrow "Roadmap", "What's coming next", a line asking which step they'd use. Three columns on a tinted
   panel each: Now (being built), Next (planned next), Later (later, or if asked for). Every step is a card that
   is already open: title, a label where needed ("New" in teal, "If asked for" outlined), its description and an
   "I want this" button centred at the bottom, which turns into "Counted, thanks" (press again to undo). The steps
   and their order are those of the roadmap page; the descriptions are in the mockup's `ITEMS` list.
   Under the columns a dark "Missing something?" block with two buttons that open a new GitHub issue,
   "Suggest a feature" (amber) and "Report a bug" (outlined), then "The whole roadmap, and what's done →" to the
   roadmap page. Phone: Now / Next / Later tabs (no counts), opening on Next, the cards stacked, the GitHub block
   with full-width buttons. The vote buttons are shown only once Umami has loaded (see Analytics): without it they
   would say "Counted" and count nothing; the cards read the same without them, and without scripts the tabs
   show all three groups one after the other.
   Pictures: `screens/landing-roadmap-home.png`, `screens/landing-roadmap-home-phone.png` and
   `screens/landing-roadmap-home-phone-later.png` (the Later tab, one step marked).
9. **How it's built** (`#built`, added December 2026): the honest note that most of Backup Atlas was written by AI
   coding agents (Claude Code) and that one person owns it. Eyebrow "How it's built", "Written by AI coding agents,
   owned by one person.", a line on what the owner does (decides what gets built and how it works, reviews every
   change, decides releases), then three cards, three a row (one column below 960 px): designs come first, every
   change is reviewed, open to check (MIT, tests, commits and pull requests that say so). Plain cards, no icons and no
   picture. Not in the menu and not counted. The tone: matter-of-fact, neither an apology nor a selling point, and
   no claim the repository can't back (no "audited", no "bug-free"). The same story, longer, is in
   [AI_DISCLOSURE.md](../../AI_DISCLOSURE.md); keep them in step.
10. **FAQ** (`#faq`): seven questions that expand on click, starting with "Is Backup Atlas
   ready to use?", including "Does Backup Atlas copy my files?" (no: it catalogs and plans, you copy),
   "Do I have to use Blu-rays?" (no: drives and shares too, plans for discs or flash drives) and
   "Can it handle a big NAS share?" (scans go in parts; rescan in place), and last "Was Backup Atlas written by AI?"
   (mostly yes, what the owner does, back up before updates, a link to How it's built); under them a line linking the install guide, the roadmap and where to ask (GitHub).
11. **Footer**: mark and name, Install guide, Roadmap, Privacy, "Built with AI coding agents" (to How it's built), Source code.

## Other pages

Same header and footer as the home page; the current page's menu item in teal.

- **Install guide** (`source/landing-install-guide.dc.html`): a sticky "On this page" list beside
  the text (above it on the phone): What you need, Install, Settings (the env var table from the
  README), Scan your first disc, Use it away from home (HTTPS via a reverse proxy), Updating,
  Back up the catalog. Content follows the README's home-server section; keep them in step. The
  settings table has `HTTPS_ONLY`, `BIND` and `PROXY_ADDRESS` too, "Scan your first disc" ends with
  Rescan, and "Use it away from home" follows the README's "HTTPS and access from outside" (VPN
  safest, `HTTPS_ONLY` with `BIND` or `PROXY_ADDRESS`, a 16-character password, the security log).
  As built: the compose file has the repository's hardening (non-root `user`, `read_only`, `cap_drop`) and was
  run as it stands, with a local image. Scanning starts with Choose folder, then disc or folder, as in the app.
  The test compares the settings table with the README's and the hardening with `docker-compose.yml`.
- **Privacy** (`source/landing-privacy.dc.html`): the app (catalog stays on your server, scanning
  in the browser, no outside calls), this website, downloads, contact. The lead and "This website" now
  say how visits are counted: the copy is under Analytics and replaces the source's.
- **Roadmap** (`source/landing-roadmap.dc.html`): Coming up first, then Done (the finished steps from
  [PLAN.md](../PLAN.md), through backup planning, the phone layout and "Ready for the internet"),
  Coming up (Next: ready-made Docker image; Planned, in a teal pill: several teams on one server,
  single sign-on, Google Drive and OneDrive, email and webhook alerts, verify a disc, a command-line
  scanner), and a "Send an idea" box. When
  cloud drives ship, the privacy page (no outside calls) and Data safety ("no cloud") must change too.

As built: "Send an idea" is a button and the privacy page's Questions a link, both to the public repository's issues
(`github.com/gergob/backup-atlas`). The privacy page says that previews go to your
server too, and that questions on GitHub are public. The privacy page says nothing about hosting (decided December 2026): the site is on the owner's server, which keeps no access log for it (`docs/site-hosting.md`).

## Links

| From | Goes to |
| --- | --- |
| Features, Backup planning, Data safety, FAQ (menu) | home `#features`, `#planning`, `#safety`, `#faq` |
| Install with Docker, Install (phone) | home `#install` |
| How it keeps your data safe | home `#safety` |
| Install guide, Read the full install guide | install guide |
| Roadmap (menu) | home `#roadmap` |
| "What's coming next" (install guide), Roadmap (FAQ, footer), "The whole roadmap" | roadmap |
| Privacy | privacy |
| Built with AI coding agents (footer), How it's built (FAQ) | home `#built` |
| Source code (footer) | the public repository, `https://github.com/gergob/backup-atlas` |
| Contact (FAQ, privacy), Send an idea | the repository's issues on GitHub, `https://github.com/gergob/backup-atlas/issues` (decided December 2026: no email address) |

## Analytics

Decided December 2026: the site counts visits with [Umami](https://umami.is), open source and run by the
owner, so it needs no cookies and no consent banner, and no analytics company sees a visit. Google
Analytics and anything else that sets cookies or sends visits to someone else's servers are out. The goal is
to learn where visitors come from and whether they get as far as installing, not to follow anyone.

**Where it runs** (decided December 2026): Umami on a subdomain of the owner's own server, `stats.backup-atlas.com`,
in Docker like the app. The owner adds it to that server's compose
file; its database and its login are the owner's, and none of it is in this repository. It serves its script as `backup-atlas.js` (`TRACKER_SCRIPT_NAME=backup-atlas.js`), not Umami's usual `script.js`, which blockers know by name.

### The script

- Our own `site.js` first (deferred, in `site/`, no library): the copy button, scroll depth and FAQ opens below. It
  goes before Umami so that a slow Umami doesn't hold up the copy button; what happens meanwhile is counted once
  Umami has loaded, and a blocked or missing Umami changes nothing on the page.
- Then one tag, the same on all four pages (the test compares it, like the header):
  `<script defer src="https://stats.backup-atlas.com/backup-atlas.js" data-website-id="a0780560-c1c9-4461-8b53-7a240bfe6100" data-domains="backup-atlas.com"
  data-do-not-track="true" data-before-send="cleanVisit"></script>`. `data-domains` keeps `npm run dev:site` and
  previews from being counted; `data-do-not-track` counts nothing when the browser asks not to be tracked.
- **Less than Umami would keep**: `cleanVisit` in `site.js` removes the browser's language and, from addresses,
  everything but the page and its `utm_` tags. Umami otherwise stores the click ids of ads and social networks
  (`fbclid`, `gclid`), which can point at a person. Checked against Umami 3.5.1.
- **CSP**: `script-src 'self' https://stats.backup-atlas.com; connect-src 'self' https://stats.backup-atlas.com`, everything
  else as now. Still no inline scripts, inline styles or anything from another site; the test checks
  that the only scripts are these two.
- Everything works without scripts: the FAQ is still `<details>`, the compose file can still be selected
  and copied by hand.

### What is counted

Page views, referrers, place (to the city), browser, operating system, device and screen size come with Umami's page view. On top of that,
these events (Umami's names, with `data-umami-event` on links and buttons, the rest from `site.js`):

| Event | When | Data |
| --- | --- | --- |
| `install-docker` | the "Install with Docker" or "Install" buttons | `where`: `header`, `hero` |
| `install-guide` | any link to the install guide | `where`: `menu`, `install`, `faq`, `footer` |
| `roadmap` | any link to the roadmap | `where`: `menu`, `faq`, `footer`, `install` (the end of the install guide) |
| `github` | a link to the repository or its issues, once the repository is public | `where`: `faq`, `footer`, `privacy`, `roadmap`, `roadmap-home` (with `kind`: `idea`, `bug`) |
| `roadmap-want` | "I want this" on a home page roadmap card (not when it is undone), once per step per page view; from `site.js` | `item`: `docker-image`, `verify-disc`, `alerts`, `restore-map`, `scheduled-scans`, `cloud-drives`, `teams-sso` |
| `copy-compose` | the compose file is copied, with the button or by hand (the `copy` event on the block) | `page`: `home`, `install`; `how`: `button`, `keys` |
| `reach` | a section's heading is in view for a second (so not those a menu click scrolls past), once per page view | `section`: `planning`, `safety`, `install`, `roadmap`, `faq` |
| `faq-open` | an FAQ question is opened (`toggle` to open, not closing) | `question`: a short slug, as `copy-files` |

`copy-compose` is the real conversion: someone who copies the compose file is about to install. `reach`
answers whether people get as far as Backup planning and the 3-2-1 section. `roadmap-want` is a hint of
what visitors want, not a vote: blockers and Do Not Track hide part of a technical audience, and nothing stops
someone from pressing again after a reload (the site keeps nothing in the browser). Send it with `count()` in
`site.js`, not `data-umami-event`: Umami's docs say other click handlers inside such an element stop firing. On the
roadmap page itself nothing expands, so a visit there is its page view.

### The copy button

New, on the compose file on the home page and in the install guide (`#install`): a small plain "Copy"
button in the block's top right corner, 44 px tap target, that copies the file (without the `$` command
lines on the home page) and reads "Copied" for two seconds (`aria-live="polite"`). `site.js` adds it, so it
isn't there without scripts or without the Clipboard API. The other code blocks get none.

### Links we post

Links to the site posted elsewhere carry UTM tags, so Umami's UTM report shows which post brought whom.
Nothing on the site itself has them.

| Where | Tags |
| --- | --- |
| A Reddit post | `?utm_source=reddit&utm_medium=social&utm_campaign=launch&utm_content=selfhosted` (the subreddit) |
| Hacker News | `?utm_source=hackernews&utm_medium=social&utm_campaign=launch` |
| The repository's README | `?utm_source=github&utm_medium=readme` |
| Another forum | `?utm_source=<forum>&utm_medium=forum&utm_campaign=launch` |

Outside the site, GitHub's own numbers do the rest: stars and the repository's traffic page, release
downloads and, once the image is published, its pulls. Nothing to build for those.

### The privacy page

The lead becomes: "Short version: your catalog never leaves your server, and this website counts visits
without cookies or anything that identifies you."

The app's third point gets "(The visit counting below is for this website only.)" at its end.

"This website" becomes:

> This site counts visits with Umami, an open-source analytics tool that we run
> ourselves at stats.backup-atlas.com, so no analytics company sees your visit. It sets no cookies and stores
> nothing in your browser. For each visit it keeps the page, the site that sent you (and any `utm_` tags
> in the link), your country, region and city, your browser, operating system, device type and screen
> size, and a few actions: pressing Install with Docker, opening the install guide, the roadmap or GitHub,
> copying the compose file, opening an FAQ question, which roadmap steps you say you'd use and how far down the home page you read. Your IP
> address is used to work out the place and isn't stored. If your browser sends Do Not Track, nothing is
> counted, and the site works the same if you block the script.

Before launch, check that sentence against the Umami version that runs (what it stores, Do Not Track), and
keep it in step with the events table: an event added there is a line changed here.

## Placeholders to decide before launch

| Placeholder | Where |
| --- | --- |
| `[YEAR] [YOUR NAME]` (footer) | other pages' footer |
| `[CHOOSE A PASSWORD]`, `[A LONG RANDOM STRING]` | compose file examples: keep as instructions, not real values |

## Assets

Pictures of the real app with a made-up catalog, in `site/img/`, WebP at 2×. `npm run site:pictures`
takes them again; the catalog is in `scripts/site-pictures/sample.mjs`. **Nothing in them comes from a real
catalog.** The mockups' phone screens were only for the design.

| File in `site/img/` | Use |
| --- | --- |
| `hero-desktop`, `phone-grid` | hero (phone: the phone alone) |
| `feature-backup-copies`, `phone-copies` | backup copies card |
| `feature-photo-search`, `phone-photo-search` | photo search card: the photos found, not the date popup |
| `feature-albums`, `phone-shelf` | albums card |
| `feature-backup-plan`, `phone-plan` | backup planning: Backup status, and the plan's page on a phone |

The mark in the header, footer and favicon is `../brand/backup-atlas-mark.svg`.

As built: on a phone every picture is the phone's own screen, in a phone frame, also in the planning section
(the mockup cropped the wide one). The text is the desktop's at every width, so the page has each text once. The install
steps also create the `data` folder and set `user:`: the container isn't root, and on Linux it can't write to a folder
Docker made.

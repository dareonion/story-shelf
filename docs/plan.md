# Story Shelf: a calm, offline story player for an iPad (plan, draft 3: after Codex's critique and recheck)

## Request and decisions

Asked for on 2026-11-29: a digital version of a Yoto-style player, with picture tiles that young
children tap to hear the story they want, ideally fed by Chinese story podcasts.

Decided by the owner:
- **Source:** a parent adds audio files on the iPad (MP3/M4A, e.g. a podcast episode saved from the
  podcast's own site or feed). No YouTube or Spotify (YouTube's terms forbid downloads outside its app;
  Spotify audio is DRM-locked; linking out brings ads, autoplay and network use). No feed import in v1.
- **Leaving a story's screen stops it.** Tapping its tile again resumes where it stopped.
- **Each tile shows a photo the parent picks** (cover screenshot, episode art).
- **A separate app**, named **Story Shelf**, in a new public repo `dareonion/story-shelf` with GitHub
  Pages (`https://dareonion.github.io/story-shelf/`). Created only after the owner approves this plan.
- **A tile tap starts the story at once** (like putting a card in a Yoto).

The audio and pictures stay on the iPad that added them: never uploaded, never in the repo or the
public site. The app works for any family that installs it from the public address.

## Calm rules (adapted from Quiet Lines; go into CLAUDE.md)

1. Muted, warm palette on an off-white paper background (Quiet Lines' tokens). No neon, no flashing.
2. Motion only in direct response to touch, at most 300 ms. No idle animation; no moving progress bar.
3. Sound only after the child's tap: a story plays only from its tile tap or the play button. One
   story at a time. The app makes no sounds of its own. A finished story stops; nothing plays next.
4. No rewards, scores, streaks, timers or unlocks. Session length is Guided Access's job.
5. At most 12 story tiles a screen, big ‹ › arrows for more. Targets at least 88 pt. Nothing for the
   child to read. The child can always get back to the shelf.
6. No network use after install except checking for app updates. No ads, external links, accounts
   or analytics.
7. The parent area sits behind a 3-second hold on a small corner icon.

## Phase 1: a device pilot before the full build

Headless Chromium can't settle the riskiest parts, so the first release is a small pilot on the public
address, tested on the iPad (as Quiet Lines did): plain buttons, one persistent player, file inputs,
IndexedDB and a minimal offline shell; no photo tiles, parent area or update hand-over yet. A test
control seeds a bookmark near the end of a story. The pilot checks, from a cold offline launch:
- one tap gives audible playback from a large stored file (a 30-minute variable-bitrate MP3 and an AAC
  M4A), including resuming near the end;
- resume lands at the saved passage; switching between stories repeatedly works, with 12 Blob
  URLs prepared at once and URLs for stories off the page revoked; memory holds up;
- screen lock, app switching and forced termination, inside and outside Guided Access: sound stops
  (or iPadOS's behaviour is learned) and the bookmark survives; coming back is silent until a tap;
- what the audio picker offers (Files filtering is uncertain; an unrestricted picker is the fallback);
- a forced failed write: after reopening, the existing stories play and no partial story appears;
- a library of representative size (about 0.3 GB) survives reopening.
The full build follows only once the pilot passes; what fails changes the design first.

## The child's screens

- **Shelf:** up to 12 square photo tiles a page (4×3 landscape, 3×4 portrait), ‹ › when there are
  more. With no stories yet, the shelf is empty paper and the parent corner.
- **Story:** a tile tap opens it and plays at once (one persistent `<audio>` element; the shelf
  prepares the visible tiles' Blob URLs and saved positions in advance, so the tap handler itself
  calls `play()`, before any screen change or storage read, keeping Safari's user-gesture rule), from the saved position (or the start if the
  story was finished or never played). It shows the tile's photo large, a big pause/play button, a
  "from the start" button (Quiet Lines' Start over icon) in a fixed place, enabled once the story has
  advanced, which keeps a paused story paused, and Home (back to the shelf). No progress bar (rule 2).
  At the end the completion is saved first (so an older checkpoint can't overwrite it), the button
  shows play again, and one tap replays from the beginning.
- **Stopping and resuming:** every way off the story screen (Home, the browser's Back),
  `visibilitychange` to hidden, or `pagehide` pauses the story at once and saves the position (also every 5 s while playing and on every pause, since a suspended
  app may not finish a last save: up to 5 s may be lost). Writes for a story are serialized, and
  completion cancels any pending checkpoint, so a stale position never overwrites "finished". Coming
  back to the app is silent until a tap. If iPadOS keeps a Home Screen app playing while locked,
  that fails the "leaving stops it" decision and the pilot must find a way to pause it. Whether
  iPadOS lets a Home Screen web app keep playing when locked is unknown; either way the next tile
  tap resumes from the saved position.

## The parent area

- **Add a story:** pick one audio file (`accept="audio/*"`, which on iPadOS opens Files) and one
  picture (Photos or Files), and an optional title (the parent list and the tile's accessible label;
  the child never needs it).
  - The picker asks for `.mp3,.m4a,audio/*`; whether Files honours that is uncertain, so the
    pilot also tries an unrestricted picker.
    The audio is checked by loading it in an `<audio>` element until it can play (metadata alone
    doesn't prove playability). A file that won't play (an unsupported format, DRM-protected `.m4p`)
    is refused with a plain message.
  - Audio, picture and metadata are saved in one transaction: a failed write (quota, eviction)
    leaves no tile behind. Whether to store Blobs or ArrayBuffers (Quiet Lines' `photos.js` stores
    ArrayBuffers for older WebKit bugs and aborts transactions after 4 s) is measured in the pilot
    with large files, not copied.
  - The picture is stored twice: a small thumbnail for the shelf and a larger copy for the story
    screen, each centre-cropped square, scaled (thumbnail about 256 px, large 1024 px) and re-encoded as JPEG (drops EXIF and
    location), reusing Quiet Lines' photo pipeline (`app/js/photos.js`, which handles HEIC on Safari).
- **Manage:** change a picture, rename, remove (an in-page confirm, no browser dialogs). Stories
  keep the order they were added. Up to 48 stories (4 pages). Reordering waits until asked for.
- **Install first:** the parent page says stories must be added in the Home Screen app, not a
  Safari tab (they keep separate storage).
- **Storage:** shows the space used and the browser's estimate; asks for persistent storage
  (`navigator.storage.persist()`), not relied on. The page says the stories live only on this iPad
  and iPadOS may clear them when the iPad is short of space, so keep the original files.
- **Where stories come from:** a short parent-facing note: podcast episodes saved from the
  podcast's site or feed, or audio you own; streaming services can't be added.

## Storage and playback

- IndexedDB `story-shelf:<scope path>`: `stories` (id, title, order, duration, size, type, added),
  `audio` (the original file as a Blob), `pictures` (JPEG Blob), `positions` (id → seconds, finished).
- Play with one `HTMLAudioElement` on `URL.createObjectURL(blob)`. Never Web Audio decoding: a
  20-minute story decodes to hundreds of MB. Revoke the URL on leaving.
- Expected size: a 10-minute story is about 5–10 MB; 48 stories about 0.25–0.5 GB on the iPad.

## Offline app shell (same origin as Quiet Lines)

Both apps live on `dareonion.github.io`, so they share an origin: workers are separated by path, but
Cache Storage and IndexedDB names share one namespace per storage partition. Story Shelf uses
`/story-shelf/` for the manifest's id, start URL and the worker's scope; its cache names start
`story-shelf:/story-shelf:` and its cleanup touches only those; its database is
`story-shelf:/story-shelf/`. Both installed apps are tested offline after updating one, including an
update arriving mid-story.


The Quiet Lines service-worker design, simplified for a static site: the build stamps `sw.js` with
the release manifest (every app file and its SHA-256); the new worker installs the whole release or
nothing, waits, and takes over only from the Shelf (never mid-story), then the Shelf reloads. Audio
and pictures never go through the worker (IndexedDB and `blob:` URLs).

## Repo

- Local `~/gitrepo/story_shelf`, GitHub `dareonion/story-shelf` (public), MIT. Code adapted from
  Quiet Lines keeps "Copyright (c) 2026 The Quiet Lines Authors" in the license file, which also
  ships in the offline app.
- `app/` (static, ES modules, no build step), `scripts/build_site.py` (writes `_site/` with the
  stamped worker), `scripts/privacy_check.*` (no unexpected binaries at all, by extension or first bytes, so
  renamed audio and archives holding media are caught too; no images except the app icons, pinned by hash; no private patterns;
  runs before every push on the index and on every reachable commit, and on the built `_site` before
  upload).
- Tests: `node --test` for the pure modules (paging, positions, picture crop maths, the release
  manifest); Playwright e2e under `uv run pytest` with generated audio (ffmpeg tones as MP3 and M4A)
  and generated pictures.
- `.github/workflows/pages.yml` adapted from Quiet Lines (pinned action versions), running the tests
  and the build.
- `CLAUDE.md` (+ `AGENTS.md` symlink) with the calm rules; `README.md` for families: install, add
  stories, where audio can come from. A gitignored `PRIVATE.md` for anything personal (the friend is
  never named in the repo).

## Who does what

Codex drafts self-contained parts in its own worktree (the build script and worker, the storage
module and its tests, the e2e tests). Claude owns the screens, the look, the icon and the calm-rule
checks on screenshots in both orientations. Codex reviews each non-mechanical diff.

## Verification

- Add a story (a generated 30-second MP3 and a picture): its tile appears. A tap plays it
  (`currentTime` advances). Home stops it and saves the position; another tap resumes within 1 s of
  it. The end stops it and nothing else plays. "From the start" works. 13 stories make two pages.
  Remove works. An unplayable file is refused with a message. After the worker installs,
  an offline reload shows the shelf and plays a story.
- On an iPad (the owner or the friend): add an MP3 from Files, play offline, lock the screen,
  Guided Access, a 30-minute story's resume.

## Size and backup

Repo under 1 MB; `.venv` about 0.1 GB (excluded from backup); Playwright's Chromium is already in
`~/.cache`. Nothing irreplaceable is local (the code is on GitHub; stories live on iPads), so nothing
needs adding to the backup.

## Not in v1

Reordering; podcast feed import; a tile holding several episodes; sleep timer (Guided Access covers it);
volume limit (the iPad's own).

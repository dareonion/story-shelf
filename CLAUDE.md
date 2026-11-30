# Story Shelf: a calm, offline story player for an iPad

`AGENTS.md` is a symlink to this file; edit here. If `PRIVATE.md` exists (it's gitignored), read it
too: it holds the owner's status notes and anything personal, which stay out of the public repo.

Story Shelf is a home-screen web app (PWA) for an iPad: a shelf of picture tiles, and a tap on a
tile plays that story, like a Yoto player without the cards. A parent adds the stories (audio files
and a picture for each) on the iPad itself. They stay on that iPad: never uploaded, never in this
repo or on the public site. The plan, with the owner's decisions and the reasons for them, is
`docs/plan.md`.

Code adapted from Quiet Lines (the owner's calm learning app, `dareonion/quiet-lines`) keeps its MIT
copyright line in `LICENSE`, which also ships in the offline app.

## Status

The child’s picture shelf, story screen and parent library are implemented ahead of the real-iPad
trial (the owner asked for them on 2026-11-29, before the pilot had run). The device pilot is
available at `pilot.html`, opened only from the parent area. It shares the library and sets the
playback method (initially seek). Large-file resume, lock and background behaviour, the Files
pickers and storage survival still need the device checks in README.md.

Known gap until the pilot settles it: a tile tapped before its audio is ready (just after a page
turn) opens the story and starts it once ready; Safari may refuse a play() that late, and then the
child taps the big play button.

## Calm rules (every screen the child sees is checked against these)

1. Muted, warm palette on an off-white paper background. No neon, no flashing.
2. Motion only in direct response to touch, at most 300 ms. No idle animation, no moving progress bar.
3. Sound only after the child's tap: a story plays only from its tile tap or the play button. One
   story at a time. The app makes no sounds of its own. A finished story stops; nothing plays next.
4. No rewards, scores, streaks, timers or unlocks. Session length is Guided Access's job.
5. At most 12 story tiles a screen, big ‹ › arrows for more. Targets at least 88 pt. Nothing for the
   child to read. The child can always get back to the shelf.
6. No network use after install except checking for app updates. No ads, external links, accounts
   or analytics.
7. The parent area sits behind a 3-second hold on a small corner icon.

The pilot is a test page for adults, so it may show text and plain buttons; rules 2, 3 and 6 still
hold.

## Privacy

- No audio, pictures (other than the app icons), archives or other unexpected binaries are ever
  committed. `scripts/privacy_check.sh` checks the index, every reachable commit and the built site,
  and runs before every push.
- The friend who asked for the app, and the owner's family, are never named in the repo.
- Outside AI reviewers (Codex) work in a clean clone: never `PRIVATE.md` or `.privacy-patterns`.

## How Claude and Codex share the work

Claude orchestrates and owns anything that needs looking: screenshots, interaction feel and checks
against the calm rules. Codex drafts self-contained parts and reviews every non-mechanical diff, in
its own `git worktree` (one writer per tree; its sandbox has no network, so its copy gets `uv sync`
beforehand and it runs `uv run --frozen --offline …`).

## Layout

- `app/index.html`, `app/shelf.css` and `app/js/main.js` provide the picture shelf and story screen. `app/js/parent.js` manages the parent library. The adult pilot uses `app/pilot.html` and `app/js/pilot.js`.
- Both pages share the scoped version 2 database, player, preferences and offline release. Picture processing and page/route helpers live in `app/js/pictures.js` and `app/js/shelf.js`. Node tests live in `app/js/tests/`.
- `scripts/build_site.py` packages the public files and stamps `scripts/sw_template.js`. Serve the resulting `_site/` directory to try the offline app.
- `scripts/privacy_check.*` scan publication inputs. The owner’s ignored `.privacy-patterns` supplies private regexes. The public Pages site check still verifies binaries, icon hashes and credentials when that file is absent.
- `tests/` contains the release, privacy and Chromium tests. Test audio and browser profiles live in temporary directories.
- `README.md` has the installation and iPad trial steps. `.github/workflows/pages.yml` tests, builds and deploys the public artifact.

## Commands

- Install dependencies with `uv sync --frozen` and `uv run playwright install chromium`. Browser and privacy tests also use ffmpeg and ripgrep.
- Run `node --test 'app/js/**/*.test.js'` for the pure modules and `uv run --frozen --offline pytest` for release, privacy, shelf and pilot tests. The browser tests serve both pages under `/story-shelf/` and need loopback. Run only the non-browser checks with `uv run --frozen --offline pytest tests/test_release.py tests/test_privacy.py`.
- Build with `uv run --frozen --offline python scripts/build_site.py`. To try locally, run `python3 -m http.server --directory _site` and open localhost.
- In the owner's publishing clone, enable the pre-push hook with `git config core.hooksPath .githooks`. Run `scripts/privacy_check.sh` for the index and working tree, `scripts/privacy_check.sh HEAD` for reachable history, and `scripts/privacy_check.sh --site _site` for the built site.

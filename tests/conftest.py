from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import shutil
import subprocess
import threading

from playwright.sync_api import sync_playwright
import pytest

from scripts.build_site import build, ROOT


def pytest_xdist_auto_num_workers(config):
    return min(4, os.cpu_count() or 1)


@pytest.fixture(scope="session")
def tones(tmp_path_factory):
    folder = tmp_path_factory.mktemp("generated-audio")
    for name, seconds, codec in [("long.mp3", 30, "libmp3lame"), ("episode.m4a", 30, "aac"),
                                 ("short.mp3", 2, "libmp3lame")]:
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                        f"sine=frequency=440:duration={seconds}", "-c:a", codec, str(folder / name)],
                       check=True, timeout=30)
    (folder / "broken.mp3").write_text("This is plain text.")
    return folder


@pytest.fixture
def server(tmp_path):
    app = tmp_path / "app"
    shutil.copytree(ROOT / "app", app)
    root = tmp_path / "www"
    site = root / "story-shelf"
    build(site, app)

    class StaticHandler(SimpleHTTPRequestHandler):
        def do_GET(self):
            # The update test publishes twice within HTTP-date's one-second resolution.
            if "If-Modified-Since" in self.headers:
                del self.headers["If-Modified-Since"]
            super().do_GET()

        def log_message(self, *_):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticHandler, directory=root)) as http:
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        try:
            yield {"url": f"http://127.0.0.1:{http.server_port}/story-shelf/", "app": app, "site": site}
        finally:
            http.shutdown()
            thread.join()


@pytest.fixture
def browser_page(tmp_path):
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            str(tmp_path / "profile"), viewport={"width": 1180, "height": 820}, has_touch=True,
            args=["--autoplay-policy=user-gesture-required"],
        )
        # Observe the element actually asked to play. Keep the browser's native promise and policy.
        ctx.add_init_script("""{
          const play = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function() {
            window.lastAudio = this;
            window.playFromShelf = !!document.querySelector('.shelf');
            window.playEvent = window.event?.type;
            window.firstPlayingTime = null;
            this.addEventListener('playing', () => { window.firstPlayingTime = this.currentTime; }, {once:true});
            return play.call(this);
          };
        }""")
        pg = ctx.pages[0]
        errors = []
        pg.on("pageerror", lambda error: errors.append(str(error)))
        try:
            yield pg
        finally:
            ctx.close()
            assert not errors, errors

@pytest.fixture
def page(browser_page, server):
    browser_page.add_init_script("try { sessionStorage.setItem('story-shelf:pilot', '1'); } catch {}")
    browser_page.goto(server["url"] + "pilot.html")
    browser_page.locator("#filtered:enabled").wait_for()
    return browser_page


@pytest.fixture
def shelf(browser_page, server):
    browser_page.goto(server["url"])
    browser_page.locator(".shelf").wait_for()
    return browser_page

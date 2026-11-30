from pathlib import Path
import shutil

import pytest
from playwright.sync_api import expect

from bookmarks import SNAPSHOT, wait_mark
from scripts.build_site import build


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def hold(page, ms):
    gear = page.get_by_role("button", name="Parents: press and hold")
    gear.scroll_into_view_if_needed()
    bounds = gear.bounding_box()
    page.mouse.move(bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2)
    page.mouse.down()
    page.wait_for_timeout(ms)
    page.mouse.up()


def open_parent(page):
    hold(page, 3100)
    expect(page.locator("#filtered")).to_be_enabled(timeout=10000)


def add_files(page, *files, picker="#filtered"):
    page.locator(picker).set_input_files(list(files))
    expect(page.get_by_role("status")).not_to_have_text("Reading files…", timeout=25000)
    expect(button(page, "Done")).to_be_enabled(timeout=25000)


def done(page):
    button(page, "Done").click()
    page.locator(".shelf").wait_for()


def image_file(page, name, color="#886644"):
    pixels = page.evaluate("""color => {
      const c = document.createElement('canvas');
      c.width = 90; c.height = 30;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'blue'; ctx.fillRect(0, 0, 90, 30);
      ctx.fillStyle = color; ctx.fillRect(30, 0, 30, 30);
      return new Promise(resolve => c.toBlob(async blob =>
        resolve(Array.from(new Uint8Array(await blob.arrayBuffer()))), 'image/png'));
    }""", color)
    return {"name": name, "mimeType": "image/png", "buffer": bytes(pixels)}


def audio_file(path, name=None):
    return {"name": name or path.name, "mimeType": "audio/mpeg", "buffer": path.read_bytes()}


def playing(page):
    page.wait_for_function("window.firstPlayingTime != null && !lastAudio.paused && "
                           "lastAudio.currentTime > firstPlayingTime + .05")
    assert page.evaluate("playEvent") == "click"


def tap_tile(page, name):
    button(page, name).click()
    playing(page)
    assert page.evaluate("playFromShelf")


def check_child_controls(page):
    assert not page.locator("main").inner_text().strip()
    assert page.locator("main button").evaluate_all("""buttons => buttons.every(b => {
      const {width, height} = b.getBoundingClientRect();
      return width >= 88 && height >= 88 && !!b.getAttribute('aria-label');
    })""")


def test_hold_gate_pairing_management_and_refusals(shelf, tones):
    p = shelf
    expect(p.locator(".icon.empty-shelf")).to_be_visible()
    check_child_controls(p)
    hold(p, 2750)
    expect(p.locator(".shelf")).to_be_visible()
    p.evaluate("location.hash = '#/parent'")
    p.wait_for_url("**/#/")
    expect(p.get_by_role("heading", name="Add stories")).to_have_count(0)
    open_parent(p)
    expect(p.locator("#filtered")).to_have_attribute("accept", ".mp3,.m4a,audio/*,image/*")
    assert p.locator("#any-file").get_attribute("accept") is None
    title = "EP225 三隻小豬"
    add_files(p, audio_file(tones / "long.mp3", title + ".MP3"), audio_file(tones / "short.mp3"),
              image_file(p, "ep225 三隻小豬.PNG"), image_file(p, "orphan.png"),
              {"name": "short.jpg", "mimeType": "image/jpeg", "buffer": b"unreadable"},
              audio_file(tones / "broken.mp3"), picker="#any-file")
    expect(p.get_by_role("status")).to_contain_text("orphan.png: unpaired picture skipped")
    expect(p.get_by_role("status")).to_contain_text("short.jpg: This picture could not be read")
    expect(p.get_by_role("status")).to_contain_text("broken.mp3: This file could not be played")
    rows = p.locator(".library li")
    expect(rows).to_have_count(2)
    expect(rows.first.locator("small")).to_have_text("0:30")
    expect(rows.first.locator("img")).to_be_visible()
    done(p)
    expect(p.locator(".tile")).to_have_count(2)
    expect(button(p, "short").locator(".book")).to_be_visible()
    tap_tile(p, title)
    p.wait_for_function("document.querySelector('.cover img')?.naturalWidth === 1024")
    # The blue ends of the input photo lie entirely outside the square crop.
    assert p.evaluate("""() => {
      const c = document.createElement('canvas'), ctx = c.getContext('2d');
      ctx.drawImage(document.querySelector('.cover img'), 0, 0, 4, 4);
      return ctx.getImageData(0, 0, 1, 1).data[2] < 100;
    }""")
    button(p, "Home").click()
    open_parent(p)
    row = rows.first
    row.get_by_text("Rename").click()
    row.get_by_role("textbox").fill("Evening story")
    row.get_by_text("Save").click()
    expect(row.locator("strong")).to_have_text("Evening story")
    with p.expect_file_chooser() as chooser:
        rows.last.get_by_text("Change picture").click()
    chooser.value.set_files(image_file(p, "replacement.png"))
    expect(rows.last.locator("img")).to_be_visible()
    row.get_by_text("Remove", exact=True).click()
    row.get_by_text("Cancel").click()
    row.get_by_text("Remove", exact=True).click()
    row.get_by_text("Confirm remove").click()
    expect(rows).to_have_count(1)
    assert p.evaluate("lastAudio.paused")
    snap = p.evaluate(SNAPSHOT)
    assert [s["title"] for s in snap["stories"]] == ["short"]
    assert snap["marks"] == [] and len(snap["audio"]) == 1
    done(p)
    p.wait_for_function("document.querySelector('.tile img')?.naturalWidth === 256")


def test_thirteen_stories_layout_and_resume_from_same_page(shelf, tones, tmp_path):
    p = shelf
    paths = []
    for i in range(13):
        path = tmp_path / f"Episode {i:02d}.mp3"
        shutil.copyfile(tones / "long.mp3", path)
        paths.append(path)
    open_parent(p)
    add_files(p, *paths[:12])
    done(p)
    expect(p.locator(".tile")).to_have_count(12)
    expect(button(p, "Next page")).to_have_count(0)
    expect(button(p, "Previous page")).to_have_count(0)
    for width, height, columns in [(1024, 768, 4), (768, 1024, 3)]:
        p.set_viewport_size({"width": width, "height": height})
        check_child_controls(p)
        boxes = p.locator(".tile").evaluate_all("""tiles => tiles.map(tile => {
          const {x, y, width, height} = tile.getBoundingClientRect(); return {x, y, width, height};
        })""")
        assert len({r["x"] for r in boxes}) == columns
        assert len({r["y"] for r in boxes}) == 12 // columns
        assert all(160 <= r["width"] == r["height"] and r["x"] >= 0 and r["y"] >= 0 and
                   r["x"] + r["width"] <= width and r["y"] + r["height"] <= height for r in boxes)
    open_parent(p)
    add_files(p, paths[-1])
    done(p)
    button(p, "Next page").click()
    expect(p.locator(".tile")).to_have_count(1)
    expect(button(p, "Previous page")).to_be_visible()
    tap_tile(p, "Episode 12")
    check_child_controls(p)
    toggle = button(p, "Pause")
    bounds = toggle.bounding_box()
    assert min(bounds["width"], bounds["height"]) >= 120
    wait_mark(p, "m.seconds >= 4 && !m.finished")
    p.evaluate("lastAudio.currentTime = 7")
    p.wait_for_function("lastAudio.currentTime > 7.1")
    button(p, "Home").click()
    p.wait_for_url("**/#/page/1")
    assert p.evaluate("lastAudio.paused")
    mark = wait_mark(p, "m.seconds >= 7 && !m.finished")
    tap_tile(p, "Episode 12")
    assert abs(p.evaluate("firstPlayingTime") - mark["seconds"]) < 1
    button(p, "Pause").click()
    button(p, "From the start").click()
    assert p.evaluate("lastAudio.paused && lastAudio.currentTime === 0")
    expect(button(p, "From the start")).to_be_disabled()
    wait_mark(p, "m.seconds === 0 && !m.finished")
    button(p, "Play").click()
    playing(p)
    p.go_back()
    p.wait_for_url("**/#/page/1")
    assert p.evaluate("lastAudio.paused")
    p.go_forward()
    expect(button(p, "Play")).to_be_enabled()
    assert p.evaluate("lastAudio.paused")
    p.reload()
    expect(button(p, "Play")).to_be_enabled()
    assert p.evaluate("window.lastAudio === undefined")
    button(p, "Play").click()
    playing(p)


def test_finished_replay_hidden_and_offline(shelf, tones):
    p = shelf
    open_parent(p)
    add_files(p, tones / "short.mp3", tones / "long.mp3")
    expect(p.locator("[data-info=offline]")).to_have_text("Ready offline")
    done(p)
    p.context.set_offline(True)
    p.reload()
    tap_tile(p, "short")
    wait_mark(p, "m.finished")
    expect(button(p, "Play")).to_be_enabled()
    assert p.evaluate("lastAudio.ended && lastAudio.paused")
    button(p, "Play").click()
    playing(p)
    assert p.evaluate("firstPlayingTime") < .5
    p.evaluate("""() => {
      Object.defineProperty(document, 'hidden', {value:true, configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    }""")
    assert p.evaluate("lastAudio.paused")
    wait_mark(p, "m.seconds > 0 && !m.finished")
    p.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))")
    expect(button(p, "Play")).to_be_enabled()
    assert p.evaluate("lastAudio.paused")
    button(p, "Play").click()
    playing(p)
    p.evaluate("window.dispatchEvent(new Event('pagehide'))")
    assert p.evaluate("lastAudio.paused")


@pytest.mark.parametrize("screen", ["story", "parent"])
def test_updated_release_reloads_only_on_shelf(shelf, server, tones, screen):
    p = shelf
    open_parent(p)
    add_files(p, tones / "long.mp3")
    expect(p.locator("[data-info=offline]")).to_have_text("Ready offline")
    if screen == "story":
        done(p)
        tap_tile(p, "long")
    with (server["app"] / "shelf.css").open("a") as css:
        css.write("\n/* second shelf release */\n")
    new = build(server["site"], server["app"])["id"]
    p.evaluate("""async () => {
      const reg = await navigator.serviceWorker.ready;
      window.heldRegistration = reg;
      await reg.update();
    }""")
    p.wait_for_function("!!heldRegistration.waiting")
    if screen == "story":
        assert p.evaluate("!lastAudio.paused")
        button(p, "Pause").click()
        assert p.evaluate("!!heldRegistration.waiting")
        button(p, "Home").click()
    else:
        expect(p.locator("[data-info=release]")).not_to_have_text("Release " + new)
        button(p, "Done").click()
    p.wait_for_function("window.heldRegistration === undefined")
    open_parent(p)
    expect(p.locator("[data-info=release]")).to_have_text("Release " + new)
    done(p)
    tap_tile(p, "long")


@pytest.mark.parametrize("variant", ["fragment", "prepared"])
def test_v1_pilot_library_upgrades_in_place(browser_page, server, tones, variant):
    # Exercise the real v1 writer before installing the new shell. The saved module is an
    # exact copy from the device pilot, so a later schema change cannot change this fixture.
    p = browser_page
    p.add_init_script("""if (location.pathname.endsWith('/pilot.html')) {
      Object.defineProperty(navigator, 'serviceWorker', {value: undefined});
    }""")
    p.add_init_script("try { sessionStorage.setItem('story-shelf:pilot', '1'); } catch {}")
    old_storage = Path(__file__).with_name("fixtures") / "pilot-v1-storage.js"
    p.route("**/js/storage.js", lambda route: route.fulfill(path=old_storage, content_type="text/javascript",
                                                         headers={"cache-control": "no-store"}))
    p.goto(server["url"] + "pilot.html")
    expect(p.locator("#filtered")).to_be_enabled()
    p.locator("#variant").select_option(variant)
    p.locator("#filtered").set_input_files(tones / "long.mp3")
    expect(p.locator(".story")).to_have_count(1)
    expect(p.locator("#filtered")).to_be_enabled()
    p.locator("#format").select_option("ArrayBuffer")
    p.locator("#filtered").set_input_files(tones / "episode.m4a")
    expect(p.locator(".story")).to_have_count(2)
    p.locator(".story").filter(has_text="episode.m4a").click()
    playing(p)
    p.evaluate("lastAudio.currentTime = 9")
    p.wait_for_function("lastAudio.currentTime > 9.05")
    p.locator("#toggle").click()
    wait_mark(p, "m.seconds >= 9")
    old = p.evaluate(SNAPSHOT)
    p.unroute("**/js/storage.js")
    p.goto(server["url"])
    expect(p.locator(".tile")).to_have_count(2)
    assert p.evaluate(SNAPSHOT) == old
    assert p.evaluate("""() => new Promise(resolve => {
      const req = indexedDB.open('story-shelf:/story-shelf/');
      req.onsuccess = () => {
        const db = req.result; resolve([db.version, ...db.objectStoreNames]); db.close();
      };
    })""") == [2, "audio", "pictures", "positions", "stories"]
    tap_tile(p, "episode.m4a")
    assert abs(p.evaluate("firstPlayingTime") - old["marks"][0]["seconds"]) < 1
    assert p.evaluate("lastAudio.src.includes('#t=')") == (variant == "fragment")
    button(p, "Home").click()
    tap_tile(p, "long.mp3")


def test_parent_limit_and_picture_transaction_rollback(shelf, tones):
    p = shelf
    open_parent(p)
    # Fail the transaction after the picture's write succeeds; no part of this story may survive.
    p.evaluate("""() => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function(...args) {
        const req = add.apply(this, args);
        if (this.name === 'pictures') {
          req.addEventListener('success', () => this.transaction.abort());
          IDBObjectStore.prototype.add = add;
        }
        return req;
      };
    }""")
    add_files(p, audio_file(tones / "short.mp3"), image_file(p, "short.png"))
    assert p.evaluate(SNAPSHOT) == {"stories": [], "marks": [], "audio": []}
    assert p.evaluate("""() => new Promise(resolve => {
      const open = indexedDB.open('story-shelf:/story-shelf/');
      open.onsuccess = () => {
        const db = open.result, read = db.transaction('pictures').objectStore('pictures').count();
        read.onsuccess = () => { db.close(); resolve(read.result); };
      };
    })""") == 0
    add_files(p, *[audio_file(tones / "short.mp3", f"Tale {i}.mp3") for i in range(49)])
    expect(p.get_by_role("status")).to_contain_text("48 stories")
    expect(p.locator(".library li")).to_have_count(48)
    snap = p.evaluate(SNAPSHOT)
    assert len(snap["stories"]) == len(snap["audio"]) == 48
    assert "Tale 48" not in {story["title"] for story in snap["stories"]}


def test_removal_stops_audio_in_open_pilot(shelf, server, tones):
    open_parent(shelf)
    add_files(shelf, tones / "long.mp3")
    pilot = shelf.context.new_page()
    pilot.add_init_script("try { sessionStorage.setItem('story-shelf:pilot', '1'); } catch {}")
    try:
        pilot.goto(server["url"] + "pilot.html")
        pilot.locator(".story").click()
        playing(pilot)
        shelf.get_by_role("button", name="Remove", exact=True).click()
        button(shelf, "Confirm remove").click()
        expect(shelf.locator(".library li")).to_have_count(0)
        expect(pilot.locator(".story")).to_have_count(0)
        assert pilot.evaluate("lastAudio.paused")
        assert shelf.evaluate(SNAPSHOT) == {"stories": [], "marks": [], "audio": []}
    finally:
        pilot.close()


def test_a_tap_before_the_audio_is_ready_still_starts_the_story(shelf, tones):
    open_parent(shelf)
    add_files(shelf, tones / "long.mp3")
    shelf.evaluate("window.__testPrepareDelay = 1500")
    done(shelf)
    box = shelf.locator(".tile").first.bounding_box()
    # A raw tap at once (click() would wait for the button): its audio is still being read.
    shelf.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    expect(shelf.locator(".story-screen")).to_be_visible()
    # It starts once ready (Chromium keeps the tap's activation; on an iPad the play button may be needed).
    shelf.wait_for_function("window.lastAudio && !lastAudio.paused && lastAudio.currentTime > .2", timeout=10000)


def test_the_pilot_opens_only_from_the_parent_area(shelf, server, tones):
    shelf.goto(server["url"] + "pilot.html")       # a saved address or a history visit
    shelf.wait_for_url("**/story-shelf/#/")
    expect(shelf.locator(".tile, .child")).not_to_have_count(0)
    open_parent(shelf)
    shelf.get_by_role("link", name="Open the iPad pilot test page").click()
    shelf.wait_for_url("**/pilot.html")
    expect(shelf.locator("#filtered")).to_be_enabled()
    shelf.get_by_role("link", name="Return to the shelf").click()
    shelf.wait_for_url("**/story-shelf/#/")
    shelf.go_back()                                 # Back never reopens the pilot or the parent area
    shelf.wait_for_timeout(500)
    assert not shelf.url.endswith("pilot.html")
    expect(shelf.locator(".parent")).to_have_count(0)


def test_a_story_still_loading_never_starts_after_the_app_is_hidden(shelf, tones):
    open_parent(shelf)
    add_files(shelf, tones / "long.mp3")
    shelf.evaluate("window.__testPrepareDelay = 1500")
    done(shelf)
    box = shelf.locator(".tile").first.bounding_box()
    shelf.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    expect(shelf.locator(".story-screen")).to_be_visible()
    shelf.evaluate("""() => {
      Object.defineProperty(document, 'hidden', {configurable: true, value: true});
      Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'hidden'});
      document.dispatchEvent(new Event('visibilitychange'));
    }""")
    shelf.wait_for_timeout(2500)                   # the audio became ready meanwhile
    assert shelf.evaluate("!window.lastAudio || lastAudio.paused")
    shelf.evaluate("""() => {
      delete document.hidden; delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    }""")
    shelf.wait_for_timeout(500)
    assert shelf.evaluate("!window.lastAudio || lastAudio.paused")   # back again: silent until a tap


def test_back_then_forward_does_not_reopen_the_pilot(shelf, server):
    shelf.goto(server["url"] + "#/")                 # an earlier shelf entry in history
    open_parent(shelf)
    shelf.get_by_role("link", name="Open the iPad pilot test page").click()
    shelf.wait_for_url("**/pilot.html")
    expect(shelf.locator("#filtered")).to_be_enabled()
    shelf.reload()                                   # the pilot's own reload keeps it open
    expect(shelf.locator("#filtered")).to_be_enabled()
    shelf.go_back()
    shelf.wait_for_function("!location.pathname.endsWith('pilot.html')")
    shelf.wait_for_timeout(300)
    shelf.go_forward()
    shelf.wait_for_timeout(800)
    assert not shelf.url.endswith("pilot.html")

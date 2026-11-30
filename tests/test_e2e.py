import re
import time
from shutil import copyfile

import pytest
from playwright.sync_api import expect

from scripts.build_site import build


def row(page, filename):
    return page.locator("#stories li").filter(has=page.locator(".story", has_text=filename))


def add(page, picker, *paths):
    page.locator(picker).set_input_files(list(paths))
    for path in paths:
        expect(row(page, path.name)).to_have_count(1)
    expect(page.locator("#filtered")).to_be_enabled()


def tap(page, name):
    row(page, name).locator(".story").click()
    page.wait_for_function("window.firstPlayingTime != null && !lastAudio.paused && "
                           "lastAudio.currentTime > firstPlayingTime + .05")
    assert page.evaluate("window.playEvent") == "click"


# Inspect committed records in the scoped database, independent of application state and its report.
SNAPSHOT = """() => new Promise((resolve, reject) => {
  const req = indexedDB.open('story-shelf:/story-shelf/');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const tx = db.transaction(['stories', 'positions', 'audio']);
    const rows = tx.objectStore('stories').getAll();
    const marks = tx.objectStore('positions').getAll();
    const audio = tx.objectStore('audio').getAllKeys();
    tx.oncomplete = () => { db.close(); resolve({stories: rows.result, marks: marks.result, audio: audio.result}); };
  };
})"""


def wait_mark(page, predicate, timeout=10):
    """Poll the committed positions until one matches. (wait_for_function doesn't await an async
    predicate: the returned Promise counts as truthy at once.)"""
    deadline = time.monotonic() + timeout
    while True:
        found = page.evaluate(f"async () => {{const s = await ({SNAPSHOT})(); "
                              f"return s.marks.find(m => {predicate}) ?? null;}}")
        if found:
            return found
        assert time.monotonic() < deadline, f"no saved position with {predicate}"
        page.wait_for_timeout(100)


def test_import_formats_refusal_atomic_abort_and_delete(page, tones):
    expect(page.locator("#filtered")).to_have_attribute("accept", ".mp3,.m4a,audio/*")
    assert page.locator("#any-file").get_attribute("accept") is None
    add(page, "#filtered", tones / "long.mp3", tones / "short.mp3")
    page.locator("#format").select_option("ArrayBuffer")
    add(page, "#any-file", tones / "episode.m4a")
    expect(row(page, "episode.m4a")).to_contain_text("ArrayBuffer")
    expect(row(page, "long.mp3")).to_contain_text("Blob")
    assert page.evaluate("""async () => {
      const req = indexedDB.open('story-shelf:/story-shelf/');
      return new Promise(resolve => { req.onsuccess = () => {
        const db = req.result, read = db.transaction('audio').objectStore('audio').getAll();
        read.onsuccess = () => { db.close(); resolve(read.result.map(x => x.constructor.name).sort()); };
      }; });
    }""") == ["ArrayBuffer", "Blob", "Blob"]
    page.locator("#any-file").set_input_files(tones / "broken.mp3")
    expect(page.locator("#result")).to_contain_text("broken.mp3: This file could not be played", timeout=18000)
    before = page.evaluate(SNAPSHOT)
    with page.expect_file_chooser() as chooser:
        page.locator("#failed").click()
    chooser.value.set_files(tones / "episode.m4a")
    expect(page.locator("#result")).to_contain_text("abort injected=true, story records=0, audio records=0")
    page.reload()
    expect(page.locator(".story")).to_have_count(3)
    assert page.evaluate(SNAPSHOT) == before
    tap(page, "episode.m4a")
    item = row(page, "episode.m4a")
    item.get_by_role("button", name="Delete", exact=True).click()
    item.get_by_text("Cancel").click()
    expect(item).to_be_visible()
    item.get_by_role("button", name="Delete", exact=True).click()
    item.get_by_text("Confirm delete").click()
    expect(item).to_have_count(0)
    snapshot = page.evaluate(SNAPSHOT)
    assert len(snapshot["stories"]) == len(snapshot["audio"]) == 2
    assert snapshot["marks"] == []


@pytest.mark.parametrize("variant", ["fragment", "seek", "prepared"])
def test_tap_checkpoint_pause_reload_resume_and_restart(page, tones, variant):
    page.locator("#variant").select_option(variant)
    add(page, "#filtered", tones / "long.mp3")
    tap(page, "long.mp3")
    checkpoint = wait_mark(page, "m.seconds > 3 && !m.finished")
    page.wait_for_function("sec => lastAudio.currentTime > sec + .4", arg=checkpoint["seconds"])
    page.locator("#toggle").click()
    assert page.evaluate("lastAudio.paused")
    mark = wait_mark(page, f"m.seconds > {checkpoint['seconds']} + .3")
    page.reload()
    expect(page.locator("#variant")).to_have_value(variant)
    tap(page, "long.mp3")
    assert abs(page.evaluate("firstPlayingTime") - mark["seconds"]) < 1
    page.locator("#where").click()
    expect(page.locator("#report")).to_have_value(re.compile(r"long\.mp3 currentTime="))
    page.locator("#toggle").click()
    page.locator("#restart").click()
    wait_mark(page, "m.seconds === 0 && !m.finished")
    assert page.evaluate("lastAudio.paused && lastAudio.currentTime === 0")
    page.locator("#toggle").click()
    page.wait_for_function("!lastAudio.paused && lastAudio.currentTime > .1")
    assert page.evaluate("lastAudio.currentTime") < 2


def test_finish_then_replay(page, tones):
    add(page, "#filtered", tones / "short.mp3", tones / "long.mp3")
    row(page, "short.mp3").get_by_text("Seed near end").click()
    wait_mark(page, "m.seconds === 0 && !m.finished")
    tap(page, "short.mp3")
    wait_mark(page, "m.finished")
    page.evaluate("""() => {
      Object.defineProperty(document, 'hidden', {configurable:true, value:true});
      Object.defineProperty(document, 'visibilityState', {configurable:true, value:'hidden'});
      document.dispatchEvent(new Event('visibilitychange'));
    }""")
    page.wait_for_timeout(300)                     # leaving saves: it must not overwrite "finished"
    assert page.evaluate("lastAudio.paused && lastAudio.ended")
    assert page.evaluate(SNAPSHOT)["marks"][0]["finished"]
    page.reload()
    expect(page.locator(".story")).to_have_count(2)
    assert page.evaluate(SNAPSHOT)["marks"][0]["finished"]
    tap(page, "short.mp3")
    assert page.evaluate("lastAudio.currentTime") < 1


@pytest.mark.parametrize("pause", [True, False])
def test_hidden_saves_and_obeys_setting(page, tones, pause):
    add(page, "#filtered", tones / "long.mp3")
    page.locator("#hidden-pause").set_checked(pause)
    tap(page, "long.mp3")
    page.wait_for_function("lastAudio.currentTime > .3")
    page.evaluate("""() => {
      Object.defineProperty(document, 'hidden', {configurable:true, value:true});
      Object.defineProperty(document, 'visibilityState', {configurable:true, value:'hidden'});
      document.dispatchEvent(new Event('visibilitychange'));
    }""")
    wait_mark(page, "m.seconds >= .3")
    assert page.evaluate("lastAudio.paused") == pause
    page.evaluate("""() => {
      delete document.hidden;
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    }""")
    assert page.evaluate("lastAudio.paused")


def test_offline_reload_plays_stored_audio(page, tones):
    add(page, "#any-file", tones / "episode.m4a")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    expect(page.locator("#release")).to_have_text(re.compile(r"Release [0-9a-f]{16}"))
    page.context.set_offline(True)
    page.reload()
    expect(row(page, "episode.m4a")).to_be_visible()
    expect(page.locator("#release")).to_have_text(re.compile(r"Release [0-9a-f]{16}"))
    tap(page, "episode.m4a")
    page.wait_for_function("lastAudio.currentTime > .4")


def test_update_waits_for_pause_and_explicit_tap(page, server, tones):
    page.wait_for_function("!!navigator.serviceWorker.controller")
    page.evaluate("async () => {await caches.open('toddler:/quiet-lines/:release-test');}")
    add(page, "#filtered", tones / "long.mp3")
    tap(page, "long.mp3")
    old = page.locator("#release").inner_text()
    with (server["app"] / "app.css").open("a") as css:
        css.write("\n/* A second test release */\n")
    new = build(server["site"], server["app"])["id"]
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    expect(page.locator("#update")).to_be_visible(timeout=15000)
    expect(page.locator("#apply")).to_be_disabled()
    expect(page.locator("#release")).to_have_text(old)
    assert page.evaluate("!lastAudio.paused")
    page.locator("#toggle").click()
    page.locator("#apply").click()
    expect(page.locator("#release")).to_have_text("Release " + new, timeout=15000)
    expect(row(page, "long.mp3")).to_be_visible()
    assert page.evaluate("caches.has('toddler:/quiet-lines/:release-test')")
    assert page.evaluate("window.lastAudio === undefined")


def test_bad_download_rejects_whole_update(page, server):
    page.wait_for_function("!!navigator.serviceWorker.controller")
    old = page.locator("#release").inner_text()
    with (server["app"] / "app.css").open("a") as css:
        css.write("\n/* A different release */\n")
    candidate = build(server["site"], server["app"])["id"]
    (server["site"] / "app.css").write_text("mid-install change")
    # Observe the candidate before update() starts, even on a fast loopback connection.
    page.evaluate("""async () => {
      const reg = await navigator.serviceWorker.ready;
      reg.addEventListener('updatefound', () => {
        const candidate = reg.installing;
        candidate.addEventListener('statechange', () => { window.updateState = candidate.state; });
      }, {once:true});
      await reg.update();
    }""")
    page.wait_for_function("['installed', 'redundant'].includes(window.updateState)")
    assert page.evaluate("updateState") == "redundant"
    assert not page.evaluate("id => caches.has('story-shelf:/story-shelf/:release-' + id)", candidate)
    page.context.set_offline(True)
    page.reload()
    expect(page.locator("#release")).to_have_text(old)
    expect(page.locator("#apply")).to_be_hidden()


def test_thirteenth_story_is_prepared_on_demand(page, tones, tmp_path):
    paths = []
    for i in range(13):
        path = tmp_path / f"story-{i:02}.mp3"
        copyfile(tones / "short.mp3", path)
        paths.append(path)
    page.locator("#variant").select_option("prepared")
    add(page, "#filtered", *paths)
    extra = row(page, "story-12.mp3").locator(".story")
    expect(extra).to_contain_text("Prepare")
    before = set(page.evaluate("window.__pilot.preparedUrls()"))
    extra.click()
    expect(extra).not_to_contain_text("Prepare")
    evicted = before - set(page.evaluate("window.__pilot.preparedUrls()"))
    assert len(evicted) == 1                       # one story made room, and its URL was revoked
    assert page.evaluate("url => fetch(url).then(() => 'open', () => 'revoked')", evicted.pop()) == "revoked"
    assert page.evaluate("window.lastAudio === undefined")
    expect(page.locator(".story", has_text="Prepare")).to_have_count(1)
    tap(page, "story-12.mp3")
    expect(page.locator("#report")).to_have_value(re.compile(r"Preparing on tap: story-12.mp3"))

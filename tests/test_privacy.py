import shutil
import subprocess

import pytest

from scripts.build_site import ROOT

MARKER = "fixture-private-pattern"


@pytest.fixture
def repo(tmp_path):
    git(tmp_path, "init", "-q")
    git(tmp_path, "config", "user.name", "Fixture")
    git(tmp_path, "config", "user.email", "fixture@users.noreply.github.com")
    git(tmp_path, "config", "commit.gpgsign", "false")
    scripts = tmp_path / "scripts"
    scripts.mkdir()
    for name in ("privacy_check.sh", "privacy_check.py"):
        shutil.copy(ROOT / "scripts" / name, scripts)
    (tmp_path / ".gitignore").write_text("/.privacy-patterns\n/scripts/\n/site/\n")
    (tmp_path / ".privacy-patterns").write_text(MARKER + "\n")
    return tmp_path


def git(repo, *args):
    subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True)


def check(repo, *args, clean):
    result = subprocess.run(["scripts/privacy_check.sh", *args], cwd=repo, capture_output=True, text=True)
    assert MARKER not in result.stdout + result.stderr
    assert (result.returncode == 0) == clean, result
    if not clean:
        assert "privacy check FAILED (" not in result.stderr, result
    return result.stdout


def test_disguised_audio_is_refused_in_index_worktree_and_history(repo, tones):
    file = repo / "notes.txt"
    shutil.copyfile(tones / "long.mp3", file)
    assert "worktree/notes.txt" in check(repo, clean=False)
    git(repo, "add", ".")
    file.write_text("clean")
    assert "index/notes.txt" in check(repo, clean=False)
    git(repo, "commit", "-qm", "fixture")
    git(repo, "commit", "-qam", "replace")
    check(repo, clean=True)
    assert "notes.txt" in check(repo, "HEAD", clean=False)


def test_site_without_private_patterns_still_checks_icons_and_media(repo):
    (repo / ".privacy-patterns").unlink()
    folder = repo / "site/icons"
    folder.mkdir(parents=True)
    icon = folder / "icon-192.png"
    shutil.copyfile(ROOT / "app/icons/icon-192.png", icon)
    check(repo, "--site", "site", clean=True)
    with icon.open("ab") as file:
        file.write(b"extra")
    assert "site/icons/icon-192.png" in check(repo, "--site", "site", clean=False)


@pytest.mark.parametrize("name,data", [
    ("notes.txt", b"ID3payload"), ("notes.txt", b"%PDF-1.5"), ("notes.txt", b"PK\x03\x04archive"),
    ("draft.zip", b"plain"), ("draft.JPEG", b"plain"), ("notes.txt", b"x\xffy"),
    ("notes.txt", b"P3\n2 1\n255\n0 0 0 255 255 255\n"),
    ("app.css", b"body { background: url(data:" b"image/jpeg;base64,/9j/4AAQ) }"),   # split: this file is scanned too
    ("notes.txt", b"Authorization: Bearer github_pat_" + b"A1" * 30),
])
def test_signatures_and_extensions(repo, name, data):
    (repo / name).write_bytes(data)
    assert name in check(repo, clean=False)


def test_pattern_in_filename_and_body_is_never_disclosed(repo):
    (repo / (MARKER + ".txt")).write_text(MARKER)
    assert "published-paths" in check(repo, clean=False)

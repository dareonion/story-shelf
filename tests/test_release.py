import hashlib
import json
import shutil

import pytest

from scripts.build_site import build, ROOT


def test_release_covers_exact_payload_and_is_reproducible(tmp_path):
    out = tmp_path / "site"
    release = build(out)
    assert build(out) == release
    contents = {k: v for k, v in release.items() if k != "id"}
    identity = json.dumps(contents, sort_keys=True, separators=(",", ":")).encode()
    assert hashlib.sha256(identity).hexdigest()[:16] == release["id"]
    actual = {p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file()}
    assert actual == {*release["files"], "sw.js"}
    assert set(release["hashes"]) == actual - {"sw.js", "release.json"}
    assert release == json.loads((out / "release.json").read_bytes())
    for name, sha in release["hashes"].items():
        assert hashlib.sha256((out / name).read_bytes()).hexdigest() == sha
    worker = (out / "sw.js").read_text()
    assert release["id"] in worker and "__RELEASE__" not in worker
    assert hashlib.sha256((out / "release.json").read_bytes()).hexdigest() in worker
    assert (out / "LICENSE.txt").read_bytes() == (ROOT / "LICENSE").read_bytes()


@pytest.mark.parametrize("name", [".hidden", "js/extra.js", "icons/other.png"])
def test_unexpected_input_is_refused_before_replacing_site(tmp_path, name):
    app, out = tmp_path / "app", tmp_path / "site"
    shutil.copytree(ROOT / "app", app)
    previous = build(out, app)
    (app / name).write_text("unexpected")
    with pytest.raises(ValueError, match="Unexpected"):
        build(out, app)
    assert json.loads((out / "release.json").read_bytes()) == previous

"""Build the scope-relative, hash-verified Story Shelf release."""
import argparse
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = Path(__file__).with_name("sw_template.js")
PUBLIC = {
    "index.html", "pilot.html", "app.css", "shelf.css", "manifest.webmanifest",
    "js/pilot.js", "js/main.js", "js/shelf.js", "js/preferences.js", "js/icons.js", "js/pictures.js", "js/parent.js",
    "js/player.js", "js/storage.js", "js/positions.js", "js/report.js", "js/updates.js",
    "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png",
}
TESTS = {"js/tests/positions.test.js", "js/tests/shelf.test.js"}
OUTPUT = PUBLIC | {"LICENSE.txt", ".nojekyll", "sw.js", "release.json"}


def files(root):
    names = set()
    for path in root.rglob("*"):
        if path.is_symlink():
            raise ValueError(f"Unexpected symlink: {path}")
        if not path.is_dir():
            if not path.is_file():
                raise ValueError(f"Unexpected file type: {path}")
            names.add(path.relative_to(root).as_posix())
    return names


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build(out, app=ROOT / "app"):
    actual = files(app)
    if actual - PUBLIC - TESTS or PUBLIC - actual:
        raise ValueError(f"Unexpected or missing app files: {(actual - PUBLIC - TESTS) | (PUBLIC - actual)}")
    if out.is_symlink() or app.resolve().is_relative_to(out.resolve()) or out.resolve().is_relative_to(app.resolve()):
        raise ValueError("Output overlaps an input or is a symlink")
    if out.exists() and (not out.is_dir() or files(out) - OUTPUT):
        raise ValueError("Output contains unexpected files")
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as temp:
        stage = Path(temp)
        payload = {key: (app / key).read_bytes() for key in PUBLIC}
        payload.update({"LICENSE.txt": (ROOT / "LICENSE").read_bytes(), ".nojekyll": b""})
        hashes = {key: digest(data) for key, data in sorted(payload.items())}
        template = TEMPLATE.read_bytes()
        contents = {"hashes": hashes, "files": sorted([*hashes, "release.json"]),
                    "workerTemplateHash": digest(template)}
        identity = json.dumps(contents, sort_keys=True, separators=(",", ":")).encode()
        release = {"id": digest(identity)[:16], **contents}
        manifest = (json.dumps(release, indent=2) + "\n").encode()
        stamp = json.dumps({**release, "manifestHash": digest(manifest)})
        payload.update({"release.json": manifest, "sw.js": template.decode().replace("__RELEASE__", stamp).encode()})
        for key, data in payload.items():
            dest = stage / key
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        out.mkdir(exist_ok=True)
        for key in payload:  # publish the worker last, after its inputs exist
            dest = out / key
            dest.parent.mkdir(parents=True, exist_ok=True)
            (stage / key).replace(dest)
    return release


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("_site"))
    try:
        print("Built release", build(parser.parse_args().out)["id"])
    except (OSError, ValueError) as error:
        parser.exit(1, f"Build failed: {error}\n")

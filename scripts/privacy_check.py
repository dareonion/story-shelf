"""Pre-publication checks for Git snapshots, working files and an optional Pages artifact."""
import argparse
import hashlib
import os
import re
import stat
import subprocess
import sys
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

MEDIA = set("""
    .aac .ac3 .aif .aiff .alac .amr .ape .au .caf .flac .m4a .m4b .m4p .mid .midi .mp2 .mp3
    .oga .ogg .opus .wav .wave .wma .3gp .3g2 .avi .flv .m2ts .m4v .mkv .mov .mp4 .mpeg .mpg
    .ogv .ts .webm .wmv .zip .7z .bz2 .gz .gzip .rar .tar .tgz .xz .zst .jar .apk .iso .dmg
    .epub .docx .xlsx .pptx .pdf .bin .exe .dll .so .dylib .a .o .class .wasm .pyc .svgz
    .ttf .otf .woff .woff2 .lz .lz4 .lzma .lzh .cab .deb .rpm .ar .cpio .z .img .ipa .whl
    .mka .alac .ape .ac4 .dts .dsf .spx .mpc .voc .vob .mts .asf .f4v .mxf .heics .avifs
""".split())
IMAGES = {".jpg", ".jpeg", ".jpe", ".jfif", ".png", ".heic", ".heif", ".hif", ".webp", ".gif", ".avif",
          ".tif", ".tiff", ".bmp", ".jxl", ".jp2", ".j2k", ".jpf", ".jpx", ".psd", ".ico", ".icns",
          # camera raw files
          ".dng", ".cr2", ".cr3", ".crw", ".nef", ".nrw", ".arw", ".srf", ".sr2", ".orf", ".rw2", ".raf",
          ".pef", ".srw", ".x3f", ".3fr", ".erf", ".kdc", ".mrw", ".raw"}
ICONS = {
    "apple-touch-icon.png": "8d77b9c3e395d2ceffb15b7178b60da78f2f828ccf658c3e6604c1695ad1ba08",
    "icon-192.png": "3911b23f5f2a279a42ce370aecbe90effc1bd2fd547c9d9a33d4a727215e151c",
    "icon-512.png": "f5555d6c119e31d0f5493283762e623703e535b522bc616c3557705f346ef736",
}
NOREPLY = re.compile(rb"[^@\s]+@users\.noreply\.github\.com", re.I)
# Check the whole domain, including any further labels after an apparent public suffix.
LABEL = r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
PUBLIC_DOMAIN = rf"(?:users\.noreply\.github\.com|example\.(?:com|org|net)|(?:{LABEL}\.)+example)"
# One public address, only in its commit-trailer form "Co-Authored-By: Claude <noreply@anthropic.com>":
# right after "<", exact case, closed by ">". The lookbehind makes a match start where the address
# starts, so the exception can't be dodged by starting later (a leftmost match always starts there).
PUBLIC_ADDRESS = r"(?<=<)(?-i:noreply@anthropic\.com>)"
EMAIL = (rf"(?<![a-z0-9_.%+'-])(?!{PUBLIC_ADDRESS})[a-z0-9_.%+'-]+@(?!{PUBLIC_DOMAIN}(?![a-z0-9-]|\.[a-z0-9-]))"
         rf"(?:{LABEL}\.)+[a-z]{{2,}}\b")
CREDENTIALS = [
    r"AKIA[0-9A-Z]{16}", r"-----BEGIN [A-Z ]*PRIVATE KEY", r"gh[pousr]_[a-z0-9]{30,}", r"github_pat_[a-z0-9_]{40,}",
    r"sk-[a-z0-9]{20,}", r"AZURE_SPEECH_KEY\s*[=:]\s*\S{16,}",
    r"""(?:key|token|secret|password)["']?\s*[=:]\s*["']?[a-z0-9+/=_-]{24,}""", EMAIL,
]


class CheckError(Exception):
    """A diagnostic safe to display without revealing scanned data."""


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], stderr=subprocess.DEVNULL)


@dataclass(frozen=True)
class Entry:
    link: bool
    blob: str | None = None   # None reads the work tree or built file directly


def git_entries(commit=None):
    raw = git("ls-tree", "-rz", commit) if commit else git("ls-files", "--stage", "-z")
    entries = {}
    for row in raw.split(b"\0")[:-1]:
        meta, name = row.split(b"\t", 1)
        mode, middle, last = meta.split()
        if mode not in (b"100644", b"100755", b"120000") or (not commit and last != b"0"):
            raise ValueError("Unsupported Git entry or unresolved index")
        entries[Path(os.fsdecode(name))] = Entry(mode == b"120000", (last if commit else middle).decode())
    return entries


def disk_entries(root, paths):
    entries = {}
    for path in paths:
        full = root / path
        if any((root / part).is_symlink() for part in path.parents):
            raise ValueError("Symlink ancestor in publish set")
        try:
            mode = full.lstat().st_mode
        except FileNotFoundError:
            continue  # a tracked file deleted on disk still gets scanned in the index
        if stat.S_ISDIR(mode):
            continue
        if not (stat.S_ISREG(mode) or stat.S_ISLNK(mode)):
            raise ValueError("Unexpected file type")
        entries[path] = Entry(stat.S_ISLNK(mode))
    return entries


def site_paths(root) -> Iterator[Path]:
    def raise_error(error):
        raise error

    for base, dirs, files in os.walk(root, onerror=raise_error):
        for name in [*dirs, *files]:
            yield (Path(base) / name).relative_to(root)


def contents(root, path, entry):
    if entry.blob:
        return git("cat-file", "blob", entry.blob)
    full = root / path
    return os.fsencode(os.readlink(full)) if entry.link else full.read_bytes()


def forbidden(path):
    name = path.name.lower()
    return ("data" in (part.lower() for part in path.parts[:-1])
            or "recordings" in path.as_posix().lower()
            or name in {"private.md", ".privacy-patterns", ".env"}
            or name.endswith((".db", "-wal", ".env")) or ".sqlite" in name or name.startswith(".env."))


def unexpected_binary(path, data, site):
    folder = "icons" if site else "app/icons"
    if path.parent.as_posix() == folder and path.name in ICONS:
        return hashlib.sha256(data).hexdigest() != ICONS[path.name]
    if path.suffix.lower() in MEDIA | IMAGES:
        return True
    # Printable magic matters too: ID3, PDFs and some archive headers pass a text decoder.
    if (data.startswith((b"ID3", b"fLaC", b"OggS", b"RIFF", b"FORM", b"MThd", b"caff",
                         b"GIF87a", b"GIF89a", b"%PDF-", b"PK\x03\x04", b"PK\x05\x06", b"Rar!",
                         b"BZh", b"7z\xbc\xaf", b"!<arch>\n", b"070701", b"070702", b"070707"))
            or data[4:8] == b"ftyp" or data[257:262] == b"ustar"
            or re.match(rb"P[1-7]\s", data)):          # Netpbm pictures, plain-text ones included
        return True
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return True
    if re.search(r"data:(?:image|audio|video)/", text, re.I):   # a picture or sound inside a text file
        return True
    if path.suffix.lower() == ".svg" or re.search(r"<svg(?:\s|>)", text, re.I):
        # The editable vector source of the app icon is kept in Git only.
        if site or path.as_posix() != "icon-src/icon.svg":
            return True
    return any(ord(ch) < 32 and ch not in "\t\r\n" or ord(ch) == 127 for ch in text)


def scan_files(directory, patterns):
    # -a includes binary blobs. Omit rg diagnostics: malformed private regexes can appear in them.
    flags = ["rg", "--no-config", "-uu", "-a", "-i", "-n", "-H", "--no-heading", "--color=never",
             "--only-matching", "--replace", ""]
    hits = set()
    credential_args = ["--pcre2"]
    for pattern in CREDENTIALS:
        credential_args.extend(("-e", pattern))
    for args in ([["-f", str(patterns)]] if patterns else []) + [credential_args]:
        try:
            scan = subprocess.run([*flags, *args, "."], cwd=directory, capture_output=True)
        except FileNotFoundError:
            raise CheckError("ripgrep (rg) is needed to scan") from None
        if scan.returncode == 1:
            continue
        if scan.returncode != 0:
            raise CheckError("ripgrep could not complete the scan")
        if not scan.stdout:
            raise ValueError("Match without a reportable location")
        for hit in scan.stdout.splitlines():
            file, line, _ = hit.rsplit(b":", 2)
            hits.add((Path(os.fsdecode(file)).name, int(line)))
    return hits


def scan_snapshot(work, patterns, scope, entries, *, root=Path("."), metadata=None, site=False):
    labels, path_lines, hits = {}, [], set()
    with TemporaryDirectory(dir=work) as directory:
        stage = Path(directory)
        with (stage / "paths").open("wb") as listing:
            for index, (path, entry) in enumerate(entries.items()):
                number = str(index)
                encoded = os.fsencode(path)
                listing.write(encoded + b"\n")
                path_lines.extend([number] * (encoded.count(b"\n") + 1))
                labels[number] = str(path).encode("unicode_escape").decode("ascii")
                data = contents(root, path, entry)
                (stage / number).write_bytes(data)
                if (forbidden(path) or unexpected_binary(path, data, site)
                        or entry.link and (site or path != Path("AGENTS.md") or data != b"CLAUDE.md")):
                    hits.add((number, 1))
        if metadata is not None:
            (stage / "metadata").write_bytes(metadata)
        hits.update(scan_files(stage, patterns))

    # A filename can itself contain a credential. In that case report its location in the path list.
    sensitive_paths = {path_lines[line - 1] for file, line in hits if file == "paths"}
    labels.update(paths="published-paths", metadata="commit-metadata")
    for file, line in sorted(hits):
        if file not in sensitive_paths:
            print(f"{scope}/{labels[file]}:{line}")
    return not hits


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("revision", nargs="?")
    parser.add_argument("--site", type=Path)
    args = parser.parse_args()
    clean = True
    with TemporaryDirectory() as work:   # mode 0700, pattern file outside every scanned directory
        patterns = Path(work) / "patterns"
        source = Path(".privacy-patterns")
        if args.site and not args.revision and not source.exists():
            patterns = None
            print("Checking site with public rules only (.privacy-patterns absent)")
        else:
            lines = [line for line in source.read_bytes().splitlines()
                     if line.strip() and not line.lstrip().startswith(b"#")]
            if not lines:
                raise CheckError("private pattern list is empty")
            patterns.write_bytes(b"\n".join(lines) + b"\n")
        if args.revision:
            tip = git("rev-parse", "--verify", "--end-of-options", args.revision + "^{commit}").strip().decode()
            if git("rev-parse", "--is-shallow-repository").strip() == b"true":
                raise CheckError("complete history is required for a revision check")
            for oid in git("rev-list", tip).decode().splitlines():
                meta = git("show", "-s", "--no-show-signature", "--format=%an%x00%ae%x00%cn%x00%ce%x00%B", oid)
                author, email, committer, cemail, message = meta.split(b"\0", 4)
                if not all(NOREPLY.fullmatch(value) for value in (email, cemail)):
                    print(f"{oid}/commit-identities:1")
                    clean = False
                entries = git_entries(oid)
                clean &= scan_snapshot(work, patterns, oid, entries,
                                       metadata=b"\n".join((author, email, committer, cemail, message)))
        elif not args.site:
            clean &= scan_snapshot(work, patterns, "index", git_entries())
            paths = git("ls-files", "-co", "--exclude-standard", "-z").split(b"\0")[:-1]
            entries = disk_entries(Path("."), (Path(os.fsdecode(p)) for p in paths))
            clean &= scan_snapshot(work, patterns, "worktree", entries)
        if args.site:
            if not args.site.is_dir() or args.site.is_symlink():
                raise ValueError("Expected a built site directory")
            clean &= scan_snapshot(work, patterns, "site", disk_entries(args.site, site_paths(args.site)),
                                   root=args.site, site=True)
    return clean


if __name__ == "__main__":
    try:
        ok = main()
    except CheckError as exc:
        sys.exit(f"privacy check FAILED ({exc})")
    except (ValueError, OSError, AttributeError, subprocess.SubprocessError):
        # Parsing and tool errors can include private inputs. Fail closed without echoing them.
        sys.exit("privacy check FAILED (missing input, invalid configuration or scan error)")
    print("privacy check passed" if ok else "privacy check FAILED")
    sys.exit(0 if ok else 1)

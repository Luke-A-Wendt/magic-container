#!/usr/bin/env python3
"""Export the editable static site as a GitHub Pages ZIP, with index.html at root.

Python standard library only. Run tools/build.py and tools/check.py first.
The same command works from an extracted export: no Git checkout or hosting
account is required. Source files are selected explicitly, never by archiving
the working directory wholesale.
"""
from __future__ import annotations

import argparse
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
from urllib.parse import unquote, urljoin, urlsplit
import zipfile


ROOT = Path(__file__).resolve().parents[1]
ROOT_FILES = (
    "index.html", "serial-reference.html", "README.md", "LICENSE", ".nojekyll",
    ".gitignore", "package.json", "serve.py", "start.bat",
)
LAB_FILES = (
    "index.html", "player.html", "styles.css", "README.md", "package.json",
    "build.py", "serve.py",
)
PUBLIC_DOCS = (
    "CPP_GUIDE.md", "SOURCES.md", "PROVENANCE.md", "GITHUB_PAGES.md",
    "packaging-validation.json",
)
# Only source extensions in named source directories are eligible. Images,
# captured logs, archives, credentials, build trees and platform state cannot
# enter the bundle through these patterns.
SOURCE_RULES = {
    "assets": {".js", ".css", ".svg"},
    "implementations": {
        ".c", ".hpp", ".cpp", ".py", ".js", ".ts", ".rs", ".go",
        ".java", ".cs", ".csproj", ".kt", ".swift", ".nim", ".hs",
        ".rb", ".php", ".lua", ".jl", ".r", ".dart", ".ml", ".md",
    },
    "lab/src": {".js"},
    "lab/tests": {".js", ".mjs"},
    "lab/tools": {".py"},
    "lab/docs": {".md"},
    "tests": {".py", ".js", ".mjs", ".cpp"},
    "tools": {".py"},
}
FORBIDDEN_PARTS = {
    ".git", ".openai", ".sites-runtime", "dist", "node_modules", "__pycache__",
}


def read_source(relative: str) -> bytes:
    path = ROOT / relative
    if path.is_symlink() or not path.resolve().is_relative_to(ROOT):
        raise ValueError(f"Source must be a regular project file: {relative}")
    if not path.is_file():
        raise ValueError(f"Required file is missing: {relative}")
    return path.read_bytes()


def collect_sources() -> dict[str, bytes]:
    names = set(ROOT_FILES)
    names.update(f"lab/{name}" for name in LAB_FILES)
    names.update(f"docs/{name}" for name in PUBLIC_DOCS)
    names.update(f"metadata/{name}.json" for name in ("ports", "recipes", "api"))
    names.update(p.relative_to(ROOT).as_posix() for p in (ROOT / "docs").glob("algorithm-*.md"))
    for folder, extensions in SOURCE_RULES.items():
        for path in (ROOT / folder).rglob("*"):
            relative = path.relative_to(ROOT)
            if any(part.startswith(".") or part in FORBIDDEN_PARTS for part in relative.parts):
                continue
            if path.is_file() and path.suffix.lower() in extensions:
                names.add(relative.as_posix())
    files = {name: read_source(name) for name in sorted(names)}
    # The full repository retains historical private-host records. The public
    # export carries the current release's validation statement and the compact
    # packaging result, without distributing captured logs or screenshots.
    current_validation = read_source("docs/VALIDATION.md").decode("utf-8").split("\n---\n", 1)[0].rstrip()
    marker = "\n\n## GitHub Pages archive checks\n"
    # Re-exporting an extracted bundle must not append this section repeatedly.
    current_validation = current_validation.split(marker, 1)[0].rstrip()
    files["docs/VALIDATION.md"] = (
        current_validation + marker
        + "The export script checks root placement, relative HTML/CSS/module/document links, "
          "all 20 serial sources and 60 integration recipes, and the generated player's "
          "embedded source parity. It verifies ZIP integrity and regenerates "
          "`FILES.sha256.json` for the files actually included.\n\n"
          "These checks establish package completeness; they do not measure a physical "
          "GPU's particle throughput or establish a maximum frame rate. Historical "
          "browser captures and local execution logs are not part of this distribution.\n"
    ).encode("utf-8")
    files["GITHUB_PAGES.md"] = files["docs/GITHUB_PAGES.md"]
    return files


class HTMLReferences(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.references: list[str] = []
        self.ids: set[str] = set()
        self.duplicates: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if values.get("id"):
            identity = values["id"]
            if identity in self.ids:
                self.duplicates.append(identity)
            self.ids.add(identity)
        for key in ("href", "src", "action"):
            if values.get(key):
                self.references.append(values[key])


def local_target(source: str, reference: str) -> str | None:
    parsed = urlsplit(reference)
    if parsed.scheme or parsed.netloc or not parsed.path:
        return None
    if parsed.path.startswith("/"):
        raise ValueError(f"Root-relative link breaks project Pages: {source}: {reference}")
    path = posixpath.normpath(posixpath.join(posixpath.dirname(source), unquote(parsed.path)))
    if path == ".." or path.startswith("../"):
        raise ValueError(f"Link leaves the project: {source}: {reference}")
    # An explicit project prefix catches URLs which would silently drop the
    # repository subpath when hosted at /magic-container/.
    prefix = "https://example.invalid/magic-container/"
    if not urljoin(prefix + source, reference).startswith(prefix):
        raise ValueError(f"Link drops the repository subpath: {source}: {reference}")
    return path


def validate_sources(files: dict[str, bytes]) -> dict[str, int | bool]:
    errors: list[str] = []
    link_count = 0
    documents: dict[str, HTMLReferences] = {}
    for name, data in files.items():
        parts = PurePosixPath(name).parts
        if name.startswith("/") or ".." in parts or any(part in FORBIDDEN_PARTS for part in parts):
            errors.append(f"Excluded path entered export: {name}")
        if name.endswith((".zip", ".tar", ".gz", ".png", ".jpg", ".webp", ".log", ".txt")):
            errors.append(f"Captured output or archive entered export: {name}")
        text = data.decode("utf-8")
        # These patterns identify deployment identities, not ordinary references
        # to a hosting platform in the historical engineering notes.
        if re.search(r"https?://[^\s\"'<>]*\.chatgpt\.site(?:[/\s\"'<>]|$)|(?:appgprj|appgdep|appgver)_[0-9a-f]{12,}", text):
            errors.append(f"Private deployment identity in {name}")
        if "-----BEGIN PRIVATE KEY-----" in text or "-----BEGIN OPENSSH PRIVATE KEY-----" in text:
            # Do not match the detector itself when checking this source file.
            if name != "tools/export-pages.py":
                errors.append(f"Private key material in {name}")
        if name.endswith(".html"):
            document = HTMLReferences()
            document.feed(text)
            documents[name] = document
            if document.duplicates:
                errors.append(f"Duplicate HTML IDs in {name}: {document.duplicates}")

    def check_link(name: str, reference: str) -> None:
        nonlocal link_count
        target = local_target(name, reference)
        if target is not None:
            link_count += 1
            if target not in files:
                errors.append(f"Missing bundled link: {name}: {reference}")
        parsed = urlsplit(reference)
        if not parsed.scheme and not parsed.netloc and parsed.fragment:
            target_name = target or name
            if target_name in documents and unquote(parsed.fragment) not in documents[target_name].ids:
                errors.append(f"Missing bundled anchor: {name}: {reference}")

    for name, document in documents.items():
        for reference in document.references:
            check_link(name, reference)
    for name, data in files.items():
        text = data.decode("utf-8")
        if name.endswith(".md"):
            prose = re.sub(r"^```.*?^```\s*$", "", text, flags=re.MULTILINE | re.DOTALL)
            for reference in re.findall(r"!?\[[^\]]*\]\(([^)\s]+)\)", prose):
                check_link(name, reference)
        elif name.endswith(".css"):
            for reference in re.findall(r"url\(\s*[\"']?([^\"')]+)[\"']?\s*\)", text):
                check_link(name, reference)
        elif name.endswith((".js", ".mjs")) and name.startswith(("lab/src/", "assets/")) and name != "assets/sources.js":
            # sources.js is serialized Rosetta source data. A Worker URL inside
            # its displayed code belongs to the original module, whose actual
            # path is validated below, not to the assets directory. Executable
            # module and Worker references in all other runtime JS still count.
            for reference in re.findall(r"^import[^\n]*from\s*['\"]([^'\"]+)['\"]", text, re.MULTILINE):
                check_link(name, reference)
            for reference in re.findall(r"new URL\(['\"]([^'\"]+)['\"],\s*import\.meta\.url\)", text):
                check_link(name, reference)

    ports = json.loads(files["metadata/ports.json"])
    recipes = json.loads(files["metadata/recipes.json"])
    sources = files["assets/sources.js"].decode("utf-8")
    embedded_ports = json.JSONDecoder().raw_decode(sources.split("window.MAGIC_SOURCES=", 1)[1])[0]
    embedded_recipes = json.JSONDecoder().raw_decode(sources.split("window.MAGIC_RECIPES=", 1)[1])[0]
    if len(ports) != 20 or sum(len(modes) for modes in recipes.values()) != 60:
        errors.append("Expected 20 serial ports and 60 acceleration recipes")
    if len(embedded_ports) != len(ports) or {port["language"] for port in embedded_ports} != {port["language"] for port in ports}:
        errors.append("Source browser does not contain every language from metadata")
    if {language: set(modes) for language, modes in embedded_recipes.items()} != {language: set(modes) for language, modes in recipes.items()}:
        errors.append("Source browser does not contain every recipe from metadata")
    for port in embedded_ports:
        if files.get(port["file"], b"").decode("utf-8") != port["code"]:
            errors.append(f"Missing or stale embedded serial source: {port['language']}")
    for language, modes in embedded_recipes.items():
        for mode, recipe in modes.items():
            if files.get(recipe["file"], b"").decode("utf-8") != recipe["code"]:
                errors.append(f"Missing or stale embedded recipe: {language}/{mode}")
            if recipe.get("implementationFile") and files.get(recipe["implementationFile"], b"").decode("utf-8") != recipe["implementationCode"]:
                errors.append(f"Missing or stale actual implementation: {language}/{mode}")
    player = files["lab/player.html"].decode("utf-8")
    player_sources = json.JSONDecoder().raw_decode(player.split("globalThis.CASCADE_SOURCES=", 1)[1])[0]
    for name, data in files.items():
        if name.startswith("lab/src/") and player_sources.get(name[len("lab/"):]) != data.decode("utf-8"):
            errors.append(f"Player source is stale; rebuild before exporting: {name}")
    if errors:
        raise ValueError("Export validation failed:\n" + "\n".join(errors))
    return {"ok": True, "relative_links": link_count, "serial_ports": len(ports),
            "acceleration_recipes": sum(len(modes) for modes in recipes.values()),
            "html_documents": len(documents)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT.parent / "magic-container-github-pages.zip")
    parser.add_argument("--check-only", action="store_true", help="Validate the export payload without writing an archive.")
    args = parser.parse_args()
    files = collect_sources()
    result = validate_sources(files)
    if args.check_only:
        print(json.dumps({**result, "files": len(files), "archive_written": False}, indent=2))
        return
    output = args.output.resolve()
    if output.suffix.lower() != ".zip":
        parser.error("--output must name a .zip file")
    hashes = {name: hashlib.sha256(data).hexdigest() for name, data in sorted(files.items())}
    files["FILES.sha256.json"] = (json.dumps(hashes, indent=2) + "\n").encode("utf-8")
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compresslevel=9)
    with zipfile.ZipFile(output) as archive:
        if set(archive.namelist()) != set(files) or "index.html" not in archive.namelist():
            raise ValueError("ZIP root/file inventory does not match the validated payload")
        bad = archive.testzip()
        if bad:
            raise ValueError(f"ZIP integrity check failed: {bad}")
        for name, expected in hashes.items():
            if hashlib.sha256(archive.read(name)).hexdigest() != expected:
                raise ValueError(f"ZIP bytes do not match the payload: {name}")
    print(json.dumps({**result, "archive": str(output), "files": len(files),
                     "size_bytes": output.stat().st_size,
                     "sha256": hashlib.sha256(output.read_bytes()).hexdigest(),
                     "index_at_root": True, "archive_written": True}, indent=2))


if __name__ == "__main__":
    main()

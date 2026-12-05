"""Rebuild the local stylesheet bundles for the home page and service pages."""

import hashlib
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
LANDING_BASE = "main cookie-notice service-page"
LANDING_END = (
    "packages studio-intro home-details landing-pages home-mascot "
    "site-refresh home-alignment home-refinement client-reviews"
)
BUNDLES = {
    "home": (
        ("",),
        "main home-details home-mascot cookie-notice promotion packages studio-intro "
        "site-refresh home-additions home-alignment home-refinement client-reviews",
    ),
    "business": (
        ("dlya-biznesa-uslug", "dlya-tovarnogo-biznesa", "seo-audit"),
        f"{LANDING_BASE} home-additions promotion information-details details {LANDING_END}",
    ),
    "service": (
        ("podderzhka-sajtov", "redizajn-sajta"),
        f"{LANDING_BASE} home-additions details promotion {LANDING_END}",
    ),
    "service-detail": (
        (
            "prodvizhenie-sajtov",
            "sozdanie-sajtov/internet-magazin",
            "sozdanie-sajtov/korporativnyj-sajt",
            "sozdanie-sajtov/lending",
        ),
        f"{LANDING_BASE} promotion information-details details {LANDING_END}",
    ),
    "site-creation": (
        ("sozdanie-sajtov",),
        f"{LANDING_BASE} details promotion {LANDING_END}",
    ),
}

CSS_TOKENS = re.compile(
    r"""("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\\[^\r\n])|"""
    r"(/\*[\s\S]*?\*/)|([ \t\r\n\f]+)"
)
LOCAL_CSS = re.compile(
    r'(?m)^([ \t]*)<link rel="stylesheet" href="(/[^"?]+)(?:\?[^"]*)?">\r?\n'
)


def minify(css):
    def replace(match):
        literal, comment, whitespace = match.groups()
        if literal is not None:
            return literal
        start, end = match.span()
        before, after = css[start - 1:start], css[end:end + 1]
        if comment is not None:
            # A comment can separate tokens without adding selector whitespace.
            return "/**/" if before.strip() and after.strip() else ""
        if whitespace and (before in ("{", "}", ";") or after in ("{", "}", ";")):
            return ""
        return " "

    return CSS_TOKENS.sub(replace, css).strip()


def build():
    for name, (pages, sources) in BUNDLES.items():
        paths = [
            "sozdanie-sajtov/details.css" if source == "details" else f"style/{source}.css"
            for source in sources.split()
        ]
        css = minify("\n".join((ROOT / path).read_text(encoding="utf-8-sig") for path in paths))
        content = (css + "\n").encode("utf-8")
        version = hashlib.sha256(content).hexdigest()[:12]
        bundle = f"style/{name}.min.css"
        (ROOT / bundle).write_bytes(content)
        for directory in pages:
            page = ROOT / directory / "index.html"
            html = page.read_bytes().decode("utf-8")
            links = LOCAL_CSS.findall(html)
            if [path[1:] for _, path in links] not in (paths, [bundle]):
                raise ValueError(f"Unexpected stylesheet order in {page}")
            line_end = "\r\n" if "\r\n" in html else "\n"
            # Keep the bundle at the first stylesheet's position.
            first = LOCAL_CSS.search(html)
            start, end = first.span()
            link = f'{first[1]}<link rel="stylesheet" href="/{bundle}?v={version}">'
            html = html[:start] + link + line_end + LOCAL_CSS.sub("", html[end:])
            page.write_bytes(html.encode("utf-8"))


if __name__ == "__main__":
    build()

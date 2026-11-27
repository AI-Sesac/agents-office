#!/usr/bin/env python3
"""Build the single-file app.

Merges:
  src/shell.html   (markup + CSS, has __OFFICE_IMG__ and //__APP_JS__ placeholders)
  src/app.js       (application logic)
  src/office.webp  (isometric clay office illustration -> base64 data URI)

Outputs:
  index.html                    (repo root, GitHub Pages entry)
  ../documents/agents-office.html  (deliverable copy)
"""
import base64
import pathlib
import re
import shutil

ROOT = pathlib.Path(__file__).resolve().parent
SHELL = ROOT / "src" / "shell.html"
APP = ROOT / "src" / "app.js"
IMG = ROOT / "src" / "office.webp"
OUT = ROOT / "index.html"
DOC = ROOT.parent.parent / "documents" / "agents-office.html"


def main() -> None:
    shell = SHELL.read_text(encoding="utf-8")
    app = APP.read_text(encoding="utf-8")
    img_b64 = base64.b64encode(IMG.read_bytes()).decode("ascii")
    data_uri = "data:image/webp;base64," + img_b64

    if "__OFFICE_IMG__" not in shell or "//__APP_JS__" not in shell:
        raise SystemExit("placeholders missing in src/shell.html")

    html = shell.replace("__OFFICE_IMG__", data_uri).replace("//__APP_JS__", app)
    # safety: no stray placeholders / unresolved template tokens
    for token in ("__OFFICE_IMG__", "__APP_JS__"):
        if token in html:
            raise SystemExit("unresolved placeholder: " + token)

    OUT.write_text(html, encoding="utf-8")
    DOC.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(OUT, DOC)
    kb = len(html.encode("utf-8")) / 1024
    print(f"built {OUT} ({kb:.1f} KB)")
    print(f"copied -> {DOC}")


if __name__ == "__main__":
    main()

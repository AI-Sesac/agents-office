---
name: openpencil
description: Use when creating, editing, inspecting, or exporting UI designs / design mockups or .fig/.pen files headlessly (render JSX to a design, edit via Figma Plugin API, export PNG/SVG/JSX/HTML, design-to-code). Runs the OpenPencil CLI through the `op-openpencil` font wrapper (Korean-safe). Prefer this over the OpenPencil app / `open-pencil` MCP, which needs the app window.
---

# OpenPencil (headless, via `op-openpencil`)

## Rules
- **Always run `op-openpencil …`** (wrapper `~/.local/share/openpencil-fonts/op.sh` → `openpencil` CLI v0.16 with macOS system fonts preloaded, incl. Apple SD Gothic Neo `.ttc`, so Korean renders headless). Same args as `openpencil`.
- **Always pass a FILE argument.** Omitting it makes the CLI connect to the running app. Never open the OpenPencil app window; don't use the `open-pencil` MCP (it only bridges to the running app).
- **Editable native format = `.fig`.** `.pen` and `.html` are read-only inputs → `op-openpencil convert in.pen -o out.fig`. `.pen→.fig` is **lossy** (font weights, strokes, images, icons): inspect + export PNG and fix after converting.
- **Korean text: always set a Korean font explicitly** (`Apple SD Gothic Neo`, `AppleGothic`, `AppleMyungjo`). There is no Korean fallback: Korean in `Inter` (the default) renders **blank**. Apple SD Gothic Neo weights 100–900 all work (Regular/Medium/SemiBold/Bold/ExtraBold/Heavy…). Other fonts (Pretendard, Noto Sans KR) are only faithful if installed/loadable. Check with `fonts` (`status: substituted` = not faithful).
- **Always export a PNG and look at it** before reporting done.

## Workflow
```sh
# 1. new blank document (no "new" command; import an empty HTML)
echo '<body></body>' > /tmp/blank.html && op-openpencil import /tmp/blank.html -o design.fig
# 2. render JSX into it (tool args as JSON file; -w writes back, -o writes elsewhere)
cat > card.json <<'J'
{"jsx":"<Frame name=\"Card\" w={360} h=\"hug\" flex=\"col\" gap={8} p={20} bg=\"#FFFFFF\" rounded={12}><Text size={20} font=\"Apple SD Gothic Neo\" weight={700} color=\"#111111\">안녕하세요</Text><Text size={16} font=\"Apple SD Gothic Neo\" color=\"#333333\">본문 텍스트</Text></Frame>","x":0,"y":0}
J
op-openpencil tool call render design.fig --args-file card.json -w
# 3. check fonts, then export and view
op-openpencil fonts design.fig
op-openpencil export design.fig -o design.png -s 2
```

## Commands (verified `openpencil --help`, v0.16.0)
- `tool list` / `tool describe <name>` (JSON schema) / `tool call <name> FILE (--args '<json>' | --args-file x.json | --args-file -) [-w | -o out.fig] [--json]`. 122 tools, e.g. `render` (JSX→nodes; `parent_id`, `replace_id`, `x`, `y`), `update_node`, `set_layout`, `set_fill`, `set_text`, `batch_update`, `get_jsx`, `get_page_tree`, `find_nodes`, `get_font_status`, `list_available_fonts`, `search_icons`.
- `eval FILE (-c '<js>' | --stdin) [-w | -o out.fig] [--json] [-q]`: Figma Plugin API (`figma.currentPage`, `findOne`, `createFrame`…); `return` a value to print it.
  `op-openpencil eval design.fig -c 'return figma.currentPage.findAll(n=>n.type==="TEXT").map(t=>[t.id,t.characters])'`
- `export FILE -o out.ext [-f png|jpg|webp|svg|pdf|pptx|jsx|tailwind-jsx|html|storybook|fig] [-s 2] [--page NAME | --node ID] [--html standalone] [--css inline|tailwind] [--font-policy warn|strict|allow]`. JSX export needs `--node`.
- `convert FILE -o out.fig` (only writable format is fig). `import page.html -o out.fig [--css f.css | --tailwind "..."]`.
- Inspect: `info`, `tree`, `pages`, `find`, `query '<xpath>'`, `node <id>`, `fonts`, `lint`, `analyze`, `diff`. `formats` lists support.
- JSX basics: `<Frame w h flex="row|col" gap p bg rounded>`, `h="hug"`, `<Text size font weight color>`, inline `<svg viewBox size><path d stroke fill/></svg>`.

## Known limits
- No headless prototype links / interactions.
- PDF export is broken (jsPDF bug); use PNG/SVG.
- HTML/React(JSX) export drops gradients; check output.
- `.pen→.fig` is lossy (see above).
- The wrapper hooks the core's internal `fontManager` (resolved from the installed `@open-pencil/cli`). After an OpenPencil/node upgrade, if Korean goes blank run `OP_FONT_DEBUG=1 op-openpencil fonts design.fig`: it should print `core: …` and the registered faces. Override with `OP_CORE_TEXT=/path/to/@open-pencil/core/dist/text/index.js` or extra fonts via `OP_FONT_FILES=a.ttc:b.otf`.

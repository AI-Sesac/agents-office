// Preload for headless openpencil: register macOS system fonts, splitting .ttc collections IN MEMORY (no files written).
// OP_FONT_FILES = colon-separated list of .ttf/.otf/.ttc paths. Every face is indexed by its name-table family|subfamily.
// The @open-pencil/core text module is resolved dynamically from the running openpencil CLI (works across node/fnm versions).
import { readFileSync, existsSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
const dbg = (...a) => { if (process.env.OP_FONT_DEBUG) console.error("[ttcfaces]", ...a) }
function findCore() {
  if (process.env.OP_CORE_TEXT) return process.env.OP_CORE_TEXT
  const main = process.argv[1] && realpathSync(process.argv[1])
  if (!main || !/@open-pencil[\\/]cli[\\/]/.test(main)) return null // not the openpencil CLI: do nothing
  // Node resolution order from the CLI package dir: nested node_modules first, then parents.
  for (let d = dirname(main); ; d = dirname(d)) {
    const p = join(d, "node_modules", "@open-pencil", "core", "dist", "text", "index.js")
    if (existsSync(p)) return p
    if (dirname(d) === d) return null
  }
}
const CORE = findCore()
if (!CORE) { dbg("skip: core text module not found / not openpencil") }
else {
  dbg("core:", CORE)
  const { fontManager } = await import(pathToFileURL(CORE).href)
  const u32 = (b, o) => b.readUInt32BE(o), u16 = (b, o) => b.readUInt16BE(o)
  const tables = (b, off) => { const n = u16(b, off + 4), t = []; for (let i = 0; i < n; i++) { const r = off + 12 + 16 * i; t.push({ tag: b.toString("latin1", r, r + 4), sum: u32(b, r + 4), off: u32(b, r + 8), len: u32(b, r + 12) }) } return t }
  function names(b, t) { const nm = t.find(x => x.tag === "name"); if (!nm) return {}; const o = nm.off, cnt = u16(b, o + 2), so = u16(b, o + 4), out = {}, mac = {}
    for (let i = 0; i < cnt; i++) { const r = o + 6 + 12 * i, pid = u16(b, r), lid = u16(b, r + 4), nid = u16(b, r + 6), len = u16(b, r + 8), so2 = u16(b, r + 10)
      const raw = b.subarray(o + so + so2, o + so + so2 + len)
      if (pid === 3 && lid === 0x409) { let s = ""; for (let k = 0; k + 1 < raw.length; k += 2) s += String.fromCharCode(raw.readUInt16BE(k)); out[nid] ??= s }
      else if (pid === 1 && lid === 0) mac[nid] ??= raw.toString("latin1") }
    return { ...mac, ...out } }
  function rebuild(b, off, t) { const head = 12 + 16 * t.length; let size = head; for (const x of t) size += (x.len + 3) & ~3
    const o = Buffer.alloc(size); b.copy(o, 0, off, off + 12); let p = head
    t.forEach((x, i) => { const r = 12 + 16 * i; o.write(x.tag, r, "latin1"); o.writeUInt32BE(x.sum, r + 4); o.writeUInt32BE(p, r + 8); o.writeUInt32BE(x.len, r + 12); b.copy(o, p, x.off, x.off + x.len); p += (x.len + 3) & ~3 })
    return o }
  const faces = new Map()
  for (const path of (process.env.OP_FONT_FILES || "").split(":").filter(Boolean)) {
    if (!existsSync(path)) { dbg("missing font file", path); continue }
    const b = readFileSync(path)
    const offs = b.toString("latin1", 0, 4) === "ttcf" ? Array.from({ length: u32(b, 8) }, (_, i) => u32(b, 12 + 4 * i)) : [0]
    for (const off of offs) { const t = tables(b, off), n = names(b, t), fam = n[16] || n[1], sty = n[17] || n[2]
      if (!fam || fam.startsWith(".")) continue
      const key = fam + "|" + sty; if (!faces.has(key)) faces.set(key, () => { const f = offs.length > 1 ? rebuild(b, off, t) : b; return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) }) }
  }
  const cat = {}; for (const k of faces.keys()) { const [f, s] = k.split("|"); (cat[f] ??= []).push(s) }
  fontManager.setHostFontCatalog(Object.entries(cat).map(([family, styles]) => ({ family, styles })))
  fontManager.setHostFontLoader(async (family, style) => faces.get(family + "|" + style)?.() ?? null)
  // Preload so text is measured with real glyphs (render/hug layout).
  for (const k of faces.keys()) { const [f, s] = k.split("|"); await fontManager.loadFont(f, s) }
  dbg([...faces.keys()].join(", "))
}

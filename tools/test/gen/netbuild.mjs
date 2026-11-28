// Sentetik, ZARARSIZ .NET assembly uretici (test icin): gercek bir derleyici gerekmez.
// PE32 + CLR basligi + ECMA-335 meta veri (Module, TypeRef, TypeDef, MethodDef, MemberRef) + IL govdeleri + #US dizeleri.
// Kullanim: buildNet({ methods: [{ name, il: (t) => number[] , fat?: bool }] , padUs?: number })
//   t.us('dize') -> ldstr jetonu, t.mr('Ad.Uzayi.Tur', 'Uye') -> MemberRef jetonu, t.md(n) -> MethodDef jetonu
export function buildNet(opts) {
  const methods = opts.methods; const strH = [0]; const strMap = new Map(); const S = (s) => { if (s === '') return 0; if (strMap.has(s)) return strMap.get(s); const o = strH.length; strMap.set(s, o); for (const b of Buffer.from(s, 'utf8')) strH.push(b); strH.push(0); return o; };
  const usH = [0]; const usMap = new Map(); const US = (s) => { if (usMap.has(s)) return usMap.get(s); const o = usH.length; usMap.set(s, o); const len = s.length * 2 + 1; if (len < 0x80) usH.push(len); else { usH.push(0x80 | (len >> 8), len & 255); } for (let i = 0; i < s.length; i++) { usH.push(s.charCodeAt(i) & 255, s.charCodeAt(i) >> 8); } usH.push(0); return o; };
  if (opts.padUs) US('x'.repeat(opts.padUs));
  const typeRefs = []; const trIdx = new Map(); const TR = (full) => { if (trIdx.has(full)) return trIdx.get(full); const i = full.lastIndexOf('.'); typeRefs.push({ ns: i < 0 ? '' : full.slice(0, i), nm: i < 0 ? full : full.slice(i + 1) }); trIdx.set(full, typeRefs.length); return typeRefs.length; };
  const memberRefs = []; const mrIdx = new Map(); const MR = (type, name) => { const k = type + '::' + name; if (mrIdx.has(k)) return mrIdx.get(k); memberRefs.push({ tr: TR(type), name }); mrIdx.set(k, memberRefs.length); return memberRefs.length; };
  const tok = { us: (s) => (0x70000000 | US(s)) >>> 0, mr: (t, m) => (0x0a000000 | MR(t, m)) >>> 0, md: (i) => (0x06000000 | i) >>> 0 };
  const le32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  const bodies = methods.map((m) => { const il = m.il(tok); if (!m.fat && il.length < 64) return [(il.length << 2) | 2, ...il]; const hdr = [0x13, 0x30, 8, 0, ...le32(il.length), 0, 0, 0, 0]; return [...hdr, ...il]; });
  for (const m of methods) S(m.name); S('<Module>'); S('Program'); S('test.dll');
  for (const t of typeRefs) { S(t.ns); S(t.nm); } for (const m of memberRefs) S(m.name);
  // ---- .text yerlesimi ----
  const BASE = 0x1000; let text = []; const pad = (n) => { while (text.length % n) text.push(0); };
  text.push(...new Array(0x80).fill(0)); const rvas = [];
  bodies.forEach((b) => { pad(4); rvas.push(BASE + text.length); text.push(...b); });
  pad(4); const mdOff = text.length;
  // ---- tablolar ----
  const w16 = (a, v) => a.push(v & 255, (v >> 8) & 255); const w32 = (a, v) => a.push(...le32(v));
  const tab = { 0: [], 1: [], 2: [], 6: [], 10: [] }; w16(tab[0], 0); w16(tab[0], S('test.dll')); w16(tab[0], 0); w16(tab[0], 0); w16(tab[0], 0);
  for (const t of typeRefs) { w16(tab[1], 0); w16(tab[1], S(t.nm)); w16(tab[1], S(t.ns)); }
  const td = (name, ml) => { w32(tab[2], 0); w16(tab[2], S(name)); w16(tab[2], 0); w16(tab[2], 0); w16(tab[2], 1); w16(tab[2], ml); }; td('<Module>', 1); td('Program', 1);
  methods.forEach((m, i) => { w32(tab[6], rvas[i]); w16(tab[6], m.impl || 0); w16(tab[6], 0x96); w16(tab[6], S(m.name)); w16(tab[6], 0); w16(tab[6], 1); });
  for (const m of memberRefs) { w16(tab[10], (m.tr << 3) | 1); w16(tab[10], S(m.name)); w16(tab[10], 0); }
  const rows = { 0: 1, 1: typeRefs.length, 2: 2, 6: methods.length, 10: memberRefs.length }; let valid = 0n; const order = [0, 1, 2, 6, 10];
  const hdr = []; w32(hdr, 0); hdr.push(2, 0, 0, 1); let vb = 0n; for (const t of order) if (rows[t]) vb |= 1n << BigInt(t); for (let i = 0; i < 8; i++) hdr.push(Number((vb >> BigInt(8 * i)) & 255n)); for (let i = 0; i < 8; i++) hdr.push(0);
  for (const t of order) if (rows[t]) w32(hdr, rows[t]); const tilde = [...hdr]; for (const t of order) if (rows[t]) tilde.push(...tab[t]); while (tilde.length % 4) tilde.push(0);
  const padTo4 = (a) => { const b = a.slice(); while (b.length % 4) b.push(0); return b; }; const strS = padTo4(strH), usS = padTo4(usH), guid = new Array(16).fill(1), blob = padTo4([0]);
  const ver = Buffer.from('v4.0.30319\0\0', 'latin1'); const names = ['#~', '#Strings', '#US', '#GUID', '#Blob']; const hdrLen = (n) => (8 + ((n.length + 1 + 3) & ~3));
  let rootLen = 16 + ver.length + 4 + names.reduce((a, n) => a + hdrLen(n), 0); const streams = [tilde, strS, usS, guid, blob]; let off = rootLen; const offs = streams.map((s) => { const o = off; off += s.length; return o; });
  const root = []; w32(root, 0x424a5342); w16(root, 1); w16(root, 1); w32(root, 0); w32(root, ver.length); root.push(...ver); w16(root, 0); w16(root, 5);
  names.forEach((n, i) => { w32(root, offs[i]); w32(root, streams[i].length); const nb = [...Buffer.from(n, 'latin1'), 0]; while (nb.length % 4) nb.push(0); root.push(...nb); });
  for (const s of streams) root.push(...s); text.push(...root); const mdRva = BASE + mdOff; const mdSize = root.length;
  // CLR basligi
  const dvT = new DataView(new ArrayBuffer(72)); dvT.setUint32(0, 72, true); dvT.setUint16(4, 2, true); dvT.setUint16(6, 5, true); dvT.setUint32(8, mdRva, true); dvT.setUint32(12, mdSize, true); dvT.setUint32(16, 1, true);
  for (let i = 0; i < 72; i++) text[i] = dvT.getUint8(i);
  const rawSize = (text.length + 0x1ff) & ~0x1ff; while (text.length < rawSize) text.push(0);
  // ---- PE ----
  const out = new Uint8Array(0x200 + rawSize); const dv = new DataView(out.buffer); out[0] = 0x4d; out[1] = 0x5a; dv.setUint32(0x3c, 0x40, true); out.set([0x50, 0x45, 0, 0], 0x40);
  dv.setUint16(0x44, 0x14c, true); dv.setUint16(0x46, 1, true); dv.setUint32(0x48, 0x5f000000, true); dv.setUint16(0x54, 224, true); dv.setUint16(0x56, 0x2102, true);
  const o = 0x58; dv.setUint16(o, 0x10b, true); dv.setUint32(o + 4, rawSize, true); dv.setUint32(o + 20, BASE, true); dv.setUint32(o + 28, 0x400000, true); dv.setUint32(o + 32, 0x1000, true); dv.setUint32(o + 36, 0x200, true); dv.setUint16(o + 48, 4, true);
  dv.setUint32(o + 56, BASE + ((text.length + 0xfff) & ~0xfff), true); dv.setUint32(o + 60, 0x200, true); dv.setUint16(o + 68, 3, true); dv.setUint32(o + 92, 16, true); dv.setUint32(o + 208, BASE, true); dv.setUint32(o + 212, 72, true);
  const sh = 0x138; out.set(Buffer.from('.text\0\0\0', 'latin1'), sh); dv.setUint32(sh + 8, text.length, true); dv.setUint32(sh + 12, BASE, true); dv.setUint32(sh + 16, rawSize, true); dv.setUint32(sh + 20, 0x200, true); dv.setUint32(sh + 36, 0x60000020, true);
  out.set(text, 0x200); return { bytes: out, usOffset: (s) => { const q = usMap.get(s); return q === undefined ? -1 : 0x200 + mdOff + offs[2] + q; } };
}
// IL kisaltmalari
export const IL = { ldstr: (t) => [0x72, ...le(t)], call: (t) => [0x28, ...le(t)], callvirt: (t) => [0x6f, ...le(t)], newobj: (t) => [0x73, ...le(t)], pop: [0x26], ret: [0x2a], nop: [0x00] };
function le(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }

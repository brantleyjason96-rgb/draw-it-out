// A tiny PDF writer for the Gradebook's drawing export: Letter pages, each with a few lines of text and one JPEG picture.
// Text uses the built-in Helvetica font (Western European letters only); anything else is printed as "?".
// Nothing leaves this browser: the file is built here and saved from here.
const PDFK = (() => {
  const enc = s => { const o = []; for (const ch of String(s == null ? '' : s)) { const c = ch.codePointAt(0); o.push(c >= 32 && c < 256 && c !== 127 ? c : c === 8217 || c === 8216 ? 39 : c === 8220 || c === 8221 ? 34 : c === 8211 || c === 8212 ? 45 : 63); } return o; };
  const esc = s => enc(s).map(c => (c === 40 || c === 41 || c === 92) ? [92, c] : [c]).flat();
  const str = s => Array.from(String(s), c => c.charCodeAt(0) & 255);
  const bytesOf = dataUrl => { const b = atob(String(dataUrl).split(',')[1] || ''), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  // Width, height and colour components from the JPEG's frame header (SOF), or null when it is not a usable JPEG.
  // n is 1 (grey), 3 (colour) or 4 (CMYK); adobe is true when an Adobe APP14 marker is present (Adobe writes CMYK inverted).
  function jpegSize(u) {
    if (!u || u.length < 4 || u[0] !== 0xFF || u[1] !== 0xD8) return null; // no start-of-image marker
    let adobe = false;
    for (let i = 2; i + 9 < u.length;) {
      if (u[i] !== 0xFF) { i++; continue; }
      const m = u[i + 1]; if (m === 0xFF) { i++; continue; }
      if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; } // markers with no length
      if (m === 0xD9 || m === 0xDA) return null; // end of image or start of scan before any frame header
      const segLen = (u[i + 2] << 8) | u[i + 3];
      if (segLen < 2) return null;
      if (m === 0xEE && segLen >= 7 && i + 8 < u.length && String.fromCharCode(u[i + 4], u[i + 5], u[i + 6], u[i + 7], u[i + 8]) === 'Adobe') adobe = true;
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        const h = (u[i + 5] << 8) | u[i + 6], w = (u[i + 7] << 8) | u[i + 8], n = u[i + 9];
        if (!w || !h || (n !== 1 && n !== 3 && n !== 4)) return null;
        if (!adobe) for (let j = i + 2 + segLen; j + 8 < u.length;) { // an APP14 marker can come after the frame header too
          if (u[j] !== 0xFF) { j++; continue; }
          const mm = u[j + 1]; if (mm === 0xFF) { j++; continue; }
          if (mm === 0xDA || mm === 0xD9) break;
          if (mm === 0xD8 || mm === 0x01 || (mm >= 0xD0 && mm <= 0xD7)) { j += 2; continue; }
          const l = (u[j + 2] << 8) | u[j + 3]; if (l < 2) break;
          if (mm === 0xEE && String.fromCharCode(u[j + 4], u[j + 5], u[j + 6], u[j + 7], u[j + 8]) === 'Adobe') { adobe = true; break; }
          j += 2 + l;
        }
        return { w, h, n, adobe };
      }
      i += 2 + segLen;
    }
    return null;
  }
  const colorSpace = sz => sz.n === 1 ? '/DeviceGray' : sz.n === 4 ? '/DeviceCMYK' + (sz.adobe ? ' /Decode [1 0 1 0 1 0 1 0]' : '') : '/DeviceRGB';
  const wrap = (t, max) => { const out = []; let line = ''; String(t || '').split(/\s+/).filter(Boolean).forEach(w => { if ((line + ' ' + w).trim().length > max) { if (line) out.push(line); line = w; } else line = (line + ' ' + w).trim(); }); if (line) out.push(line); return out; };
  // pages: [{ title, lines: [text], img: 'data:image/jpeg;base64,...' | null, foot }]
  function build(pages) {
    const parts = [], offs = []; let len = 0;
    const put = a => { const u = a instanceof Uint8Array ? a : Uint8Array.from(a); parts.push(u); len += u.length; };
    const obj = (n, head, stream) => { offs[n] = len; put(str(n + ' 0 obj\n' + head + (stream ? '\nstream\n' : '\n'))); if (stream) { put(stream); put(str('\nendstream\n')); } put(str('endobj\n')); };
    put(str('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
    const kids = []; let n = 5; // 1 catalog, 2 pages, 3 font, 4 bold font
    pages.forEach(pg => {
      const W = 612, H = 792, M = 54; let y = H - M, c = '';
      const text = (t, size, bold) => { c += 'BT /F' + (bold ? 2 : 1) + ' ' + size + ' Tf ' + M + ' ' + y.toFixed(1) + ' Td (' + String.fromCharCode(...esc(t)) + ') Tj ET\n'; y -= size * 1.35; };
      wrap(pg.title, 70).slice(0, 2).forEach(l => text(l, 16, true));
      (pg.lines || []).forEach(l => wrap(l, 95).slice(0, 4).forEach(x => text(x, 11, false)));
      y -= 6;
      let img = null, sz = null;
      if (pg.img) { try { img = bytesOf(pg.img); } catch (e) { img = null; } sz = img && img.length ? jpegSize(img) : null; if (!sz) img = null; } // skip an empty or broken picture rather than write a broken page
      const imgN = img && sz ? n + 2 : 0;
      if (img && sz) { const aw = W - 2 * M, ah = y - M - 30, s = Math.min(aw / sz.w, ah / sz.h), dw = sz.w * s, dh = sz.h * s; c += 'q ' + dw.toFixed(1) + ' 0 0 ' + dh.toFixed(1) + ' ' + M + ' ' + (y - dh).toFixed(1) + ' cm /Im1 Do Q\n0.75 G ' + M + ' ' + (y - dh).toFixed(1) + ' ' + dw.toFixed(1) + ' ' + dh.toFixed(1) + ' re S\n'; y -= dh + 8; }
      else text(pg.img ? '(this drawing could not be added)' : '(no drawing)', 11, false);
      if (pg.foot) { y = M - 20; c += 'BT /F1 9 Tf ' + M + ' ' + y + ' Td 0.4 g (' + String.fromCharCode(...esc(pg.foot)) + ') Tj ET\n'; }
      const page = n, cont = n + 1; kids.push(page);
      obj(page, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + (imgN ? ' /XObject << /Im1 ' + imgN + ' 0 R >>' : '') + ' >> /Contents ' + cont + ' 0 R >>');
      const cb = Uint8Array.from(str(c)); obj(cont, '<< /Length ' + cb.length + ' >>', cb);
      n += 2;
      if (imgN) { obj(imgN, '<< /Type /XObject /Subtype /Image /Width ' + sz.w + ' /Height ' + sz.h + ' /ColorSpace ' + colorSpace(sz) + ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + img.length + ' >>', img); n++; }
    });
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [' + kids.map(k => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>'); obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const xr = len; let t = 'xref\n0 ' + n + '\n0000000000 65535 f \n'; for (let i = 1; i < n; i++) t += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    put(str(t + 'trailer\n<< /Size ' + n + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF\n'));
    return new Blob(parts, { type: 'application/pdf' });
  }
  return { build, jpegSize, bytesOf };
})();

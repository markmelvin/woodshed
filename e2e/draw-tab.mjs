// Draws made-up tab the way tab sites show it, so that reading it back can be checked against what was drawn. Runs inside the page.
/** @param song { strings, names, bars: [{ beats: [{ len (16ths), notes: { row: fret }, held, bend }], title, opens, closes, ending, words: [[beat, text]] }], first, scrollbar } */
export function drawTab(song, { dark = true, gap = 18, font = 'Arial', numbers = true, perLine = 4 } = {}) {
  const ink = dark ? { back: '#1d1e20', line: '#6b6b6b', note: '#ececec', stem: '#b0b0b0', word: '#7b7b7b' } : { back: '#ffffff', line: '#b4b4b4', note: '#111111', stem: '#444444', word: '#666666' };
  const u = gap, rows = song.strings, lineHeight = u * (rows + 9), lines = Math.ceil(song.bars.length / perLine), left = u * 4;
  // Short notes get more room than their length asks for, as in print.
  const room = b => u * ({ 1: 2.2, 2: 3.1, 3: 3.6, 4: 4.1, 6: 5, 8: 6 }[b.len] ?? 8), widths = song.bars.map(b => Math.round(b.beats.reduce((a, q) => a + room(q), u * 3))), starts = widths.map((_, i) => left + widths.slice(i - i % perLine, i).reduce((a, w) => a + w, 0));
  const c = document.createElement('canvas'); c.width = Math.max(...starts.map((x, i) => x + widths[i])) + left; c.height = Math.round(lineHeight * lines + u * 3);
  const g = c.getContext('2d'), rect = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); };
  const write = (s, x, y, style, color, align = 'left') => { g.font = style; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); };
  rect(0, 0, c.width, c.height, ink.back);
  song.bars.forEach((bar, i) => {
    const line = Math.floor(i / perLine), k = i % perLine, top = Math.round(u * 5 + line * lineHeight), barWidth = widths[i], x0 = starts[i], x1 = x0 + barWidth, y = r => top + Math.round(r * u), bottom = y(rows - 1), thin = Math.max(1, Math.round(u / 18));
    for (let r = 0; r < rows; r++) { rect(x0, y(r), barWidth, thin, ink.line); if (i === 0 && song.names) write(song.names[r], x0 - u * 1.5, y(r) + u * 0.35, `${u * 0.95}px ${font}`, ink.word); }
    rect(x0, top, thin, bottom - top + thin, ink.line); if (k === perLine - 1 || i === song.bars.length - 1) rect(x1, top, thin, bottom - top + thin, ink.line);
    const dots = x => { for (const at of [(rows - 1) / 2 - 1, (rows - 1) / 2 + 1]) { g.beginPath(); g.arc(x, top + at * u, u * 0.17, 0, 7); g.fillStyle = ink.stem; g.fill(); } };
    if (bar.opens) { rect(x0, top, u * 0.4, bottom - top, ink.stem); rect(x0 + u * 0.65, top, thin, bottom - top, ink.stem); dots(x0 + u * 1.05); }
    if (bar.closes) { rect(x1 - u * 0.4, top, u * 0.4, bottom - top, ink.stem); rect(x1 - u * 0.75, top, thin, bottom - top, ink.stem); dots(x1 - u * 1.15); }
    if (bar.ending) { rect(x0, top - u * 3.5, thin, u, ink.stem); rect(x0, top - u * 3.5, barWidth - u * 0.4, thin, ink.stem); write(`${bar.ending}.`, x0 + u * 0.4, top - u * 2.6, `bold ${u * 0.8}px ${font}`, ink.stem); }
    if (numbers) write(String((song.first ?? 1) + i), x0 + u * 0.4, top - u * 0.9, `bold ${u * 0.8}px ${font}`, ink.word);
    if (bar.title) write(bar.title, x0 + (bar.ending ? u * 3 : 0), top - u * 2.2, `italic ${u * 1.25}px Georgia`, ink.note);
    // A long slur that lies almost flat on the top string.
    if (bar.slur) { g.beginPath(); g.strokeStyle = ink.note; g.lineWidth = Math.max(1, u * 0.12); g.moveTo(x0 + u * 2.4, top + u * 0.45); g.bezierCurveTo(x0 + u * 6, top - u * 0.15, x1 - u * 6, top - u * 0.15, x1 - u * 2, top + u * 0.45); g.stroke(); }
    const foot = bottom + u * 2.6, spots = [];
    let at = 0, x = x0 + u * 2.4;
    for (const b of bar.beats) { spots.push({ x: Math.round(x), at, b }); at += b.len; x += room(b); }
    spots.forEach(({ x, b, at }, n) => {
      for (const [r, fret] of Object.entries(b.notes ?? {})) {
        const cy = y(+r), text = String(fret), style = `bold ${u * 1.02}px ${font}`; g.font = style;
        const w = g.measureText(text).width, side = b.held ? u * 0.55 : u * 0.3;
        rect(x - w / 2 - side, cy - u * 0.3, w + side * 2, u * 0.6, ink.back); write(text, x, cy + u * 0.37, style, ink.note, 'center');
        if (b.held) for (const s of [-1, 1]) { g.beginPath(); g.strokeStyle = ink.note; g.lineWidth = Math.max(1, u * 0.09); g.ellipse(x + s * (w / 2 - u * 0.02), cy, u * 0.3, u * 0.55, 0, s > 0 ? -1.1 : Math.PI - 1.1, s > 0 ? 1.1 : Math.PI + 1.1); g.stroke(); }
      }
      if (!b.notes) { if (b.len === 4) rect(x - u * 0.3, (top + bottom) / 2 - u * 0.8, u * 0.45, u * 1.6, ink.note); else if (b.len >= 8) rect(x - u * 0.5, (top + bottom) / 2 - u * 0.4, u, u * 0.4, ink.note); return; }
      if (b.len >= 16) return;
      const dotted = [3, 6, 12].includes(b.len), base = dotted ? b.len / 1.5 : b.len, tall = base === 8 ? u * 0.85 : u * 1.55, beams = { 2: 1, 1: 2 }[base] ?? 0;
      rect(x, foot - tall, thin, tall, ink.stem);
      if (dotted) rect(x + u * 0.35, foot - u * (beams ? 0.75 : 0.27), u * 0.27, u * 0.27, ink.stem);
      const flags = m => { const s = spots[m], q = s && s.b.notes && s.b.len < 4 && Math.floor(s.at / 4) === Math.floor(at / 4) ? s.b.len === 3 ? 2 : s.b.len : 0; return { 2: 1, 1: 2 }[q] ?? 0; };
      for (let f = 0; f < beams; f++) {
        const by = foot - u * 0.27 - f * u * 0.45, next = flags(n + 1), before = flags(n - 1);
        if (next > f) rect(x, by, spots[n + 1].x - x + thin, u * 0.27, ink.stem);
        else if (before > f) { /* drawn from the other side */ }
        else if (next || before) rect(next ? x : x - u * 0.7, by, u * 0.7, u * 0.27, ink.stem);
        else { g.beginPath(); g.strokeStyle = ink.stem; g.lineWidth = thin * 1.3; const fy = foot - f * u * 0.4; g.moveTo(x, fy); g.quadraticCurveTo(x + u * 0.45, fy - u * 0.4, x + u * 0.4, fy - u * 0.85); g.stroke(); }
      }
    });
    // A bracket with a number: `three: [from, to]`, and the notes in it say so by `len` as written.
    if (bar.three) { const [a, b] = bar.three.map(n => spots[n].x), by = foot + u * 0.85, mid = (a + b) / 2; for (const x of [a, b]) rect(x, by - u * 0.45, thin, u * 0.45 + thin, ink.stem); rect(a, by, mid - a - u * 0.5, thin, ink.stem); rect(mid + u * 0.5, by, b - mid - u * 0.5 + thin, thin, ink.stem); write('3', mid, by + u * 0.25, `${u * 0.7}px ${font}`, ink.stem, 'center'); }
    for (const [n, text] of bar.words ?? []) write(text, spots[n].x, bottom + u * 4.1, `${u}px ${font}`, ink.word, 'center');
  });
  // The edges of a window: icons on the left, some level with a string, and a scroll bar level with every staff.
  if (song.scrollbar) { for (let y = u; y < c.height; y += u * 3.7) rect(u * 0.2, y, u * 1.2, u * 1.2, '#c03040'); rect(c.width - u * 1.6, 0, u * 1.6, c.height, '#424242'); rect(c.width - u * 1.1, 0, u * 0.6, c.height, '#686868'); }
  return c;
}

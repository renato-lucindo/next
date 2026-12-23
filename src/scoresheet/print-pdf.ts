import {
  PDFDocument,
  StandardFonts,
  LineCapStyle,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import type {
  Ink,
  PrintMark,
  PrintModel,
  PrintTeam,
  PrintTimeout,
  RunningMark,
} from "./print-model";

// A4 portrait in points. Layout follows the federation's paper scoresheet:
// header on top, team A and team B on the left, running score on the right,
// partials and officials at the bottom. Filled data is printed in blue (or the
// period colour) like a digitally completed scoresheet.
const W = 595.28,
  H = 841.89,
  M = 20;
const BLACK = rgb(0, 0, 0),
  GRID = rgb(0.25, 0.25, 0.25),
  FILL = rgb(0.12, 0.3, 0.75),
  RED = rgb(0.85, 0.1, 0.1),
  BLUE = rgb(0.1, 0.25, 0.8);
const color = (ink: Ink): RGB => (ink === "red" ? RED : BLUE);

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
}
class Canvas {
  constructor(
    readonly page: PDFPage,
    readonly f: Fonts,
  ) {}
  /** y is measured from the top of the page. */
  text(
    value: string,
    x: number,
    y: number,
    size: number,
    o: {
      bold?: boolean;
      color?: RGB;
      align?: "left" | "center" | "right";
      maxWidth?: number;
      /** Counter-clockwise rotation in degrees around (x, y). */
      rotate?: number;
    } = {},
  ) {
    const font = o.bold ? this.f.bold : this.f.regular;
    let s = safe(value, font);
    if (o.maxWidth)
      while (s.length > 1 && font.widthOfTextAtSize(s, size) > o.maxWidth)
        s = s.slice(0, -1);
    const width = font.widthOfTextAtSize(s, size);
    const dx =
      o.align === "center" ? -width / 2 : o.align === "right" ? -width : 0;
    if (o.rotate) {
      // Rotated text is centred on (x, y).
      const a = (o.rotate * Math.PI) / 180;
      const ox = -width / 2,
        oy = -size * 0.35;
      this.page.drawText(s, {
        x: x + ox * Math.cos(a) - oy * Math.sin(a),
        y: H - y + ox * Math.sin(a) + oy * Math.cos(a),
        size,
        font,
        color: o.color ?? BLACK,
        rotate: degrees(o.rotate),
      });
      return;
    }
    this.page.drawText(s, {
      x: x + dx,
      y: H - y - size * 0.35,
      size,
      font,
      color: o.color ?? BLACK,
    });
  }
  /** Connected segments through the given points (y from the top). */
  path(points: [number, number][], thickness: number, c: RGB) {
    for (let i = 1; i < points.length; i++) {
      const [x1, y1] = points[i - 1],
        [x2, y2] = points[i];
      if (x1 !== x2 || y1 !== y2) this.line(x1, y1, x2, y2, thickness, c, true);
    }
  }
  image(img: PDFImage, x: number, y: number, height: number) {
    const width = (img.width / img.height) * height;
    this.page.drawImage(img, { x, y: H - y - height, width, height });
    return width;
  }
  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    thickness = 0.5,
    c: RGB = GRID,
    square = false,
  ) {
    this.page.drawLine({
      start: { x: x1, y: H - y1 },
      end: { x: x2, y: H - y2 },
      thickness,
      color: c,
      ...(square ? { lineCap: LineCapStyle.Projecting } : {}),
    });
  }
  rect(x: number, y: number, w: number, h: number, thickness = 0.5) {
    this.page.drawRectangle({
      x,
      y: H - y - h,
      width: w,
      height: h,
      borderWidth: thickness,
      borderColor: GRID,
    });
  }
  circle(x: number, y: number, r: number, c: RGB, filled = false) {
    this.page.drawEllipse({
      x,
      y: H - y,
      xScale: r,
      yScale: r,
      ...(filled
        ? { color: c }
        : { borderColor: c, borderWidth: 0.7, opacity: 0 }),
      borderOpacity: 1,
    });
  }
}

/** Standard fonts are WinAnsi: drop characters they cannot encode. */
function safe(value: string, font: PDFFont): string {
  let out = "";
  for (const ch of value.normalize("NFC")) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      const base = ch.normalize("NFD").replace(/\p{M}/gu, "");
      try {
        font.encodeText(base);
        out += base;
      } catch {
        out += "?";
      }
    }
  }
  return out;
}

/** Greedy word wrap for the observations field, whose first line is shorter. */
function wrap(
  font: PDFFont,
  text: string,
  size: number,
  firstMax: number,
  max: number,
) {
  const lines: string[] = [];
  let line = "";
  for (const word of safe(text, font).split(/\s+/u).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    const limit = lines.length ? max : firstMax;
    if (line && font.widthOfTextAtSize(next, size) > limit) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Shortens the base text so the suffix (e.g. " (CAP)") always fits. */
function fit(
  font: PDFFont,
  base: string,
  suffix: string,
  size: number,
  max: number,
): string {
  const full = safe(base, font),
    tail = safe(suffix, font);
  if (font.widthOfTextAtSize(full + tail, size) <= max) return full + tail;
  let b = full;
  while (
    b.length > 1 &&
    font.widthOfTextAtSize(`${b.trimEnd()}.${tail}`, size) > max
  )
    b = b.slice(0, -1);
  return `${b.trimEnd()}.${tail}`;
}

/** Space taken by the longest label, so stacked fields start together. */
function labelWidth(c: Canvas, labels: string[], size: number) {
  return (
    Math.max(...labels.map((l) => c.f.regular.widthOfTextAtSize(l, size))) + 3
  );
}

function labelled(
  c: Canvas,
  label: string,
  value: string,
  x: number,
  y: number,
  width: number,
  size = 7,
  close = false,
  lw = labelWidth(c, [label], size),
) {
  c.text(label, x, y, size);
  c.line(x + lw, y + 4, x + width, y + 4, 0.4);
  if (!value && close) {
    // Closed field: a dark line through the empty space.
    c.line(x + lw + 2, y + 0.5, x + width - 2, y + 0.5, 0.9, BLUE);
    return;
  }
  c.text(value, x + lw + 1, y, size + 0.5, {
    color: FILL,
    bold: true,
    maxWidth: width - lw - 2,
  });
}

function header(
  c: Canvas,
  m: PrintModel,
  logo?: PDFImage,
  subtitle = "SÚMULA",
  endTime = false,
) {
  if (logo) c.image(logo, M + 4, 17, 38);
  c.text(m.title, W / 2, 30, 16, { bold: true, align: "center" });
  c.text(subtitle, W / 2, 46, 8, { bold: true, align: "center" });
  labelled(c, "Equipe A:", m.teams.home.name, M, 64, 262, 9);
  labelled(c, "Equipe B:", m.teams.away.name, 296, 64, W - M - 296, 9);
  c.line(M, 72, W - M, 72, 0.8, BLACK);
  const h = m.header,
    o = m.officials;
  const competitionW = 300;
  labelled(c, "Competição:", h.competition, M, 82, competitionW);
  labelled(c, "Data:", h.date, 330, 82, 90);
  const refereeW = labelWidth(c, ["Árbitro:", "Fiscal 1:", "Fiscal 2:"], 7);
  const referee = (label: string, name: string, y: number, close: boolean) =>
    labelled(c, label, name, 425, y, W - M - 425, 7, close, refereeW);
  referee("Árbitro:", o.referee, 82, false);
  if (endTime && h.time && h.endTime) {
    // The scout shows start and end together: "15:00 / 16:45".
    labelled(c, "Horário:", "", M, 96, 100);
    const x0 = M + c.f.regular.widthOfTextAtSize("Horário:", 7) + 4,
      opts = { color: FILL, bold: true };
    const w1 = c.f.bold.widthOfTextAtSize(h.time, 7.5);
    c.text(h.time, x0, 96, 7.5, opts);
    c.text("/", x0 + w1 + 3, 96, 7.5);
    c.text(h.endTime, x0 + w1 + 9, 96, 7.5, opts);
  } else labelled(c, "Horário:", h.time, M, 96, 100);
  labelled(c, "Categoria:", h.category, 125, 96, 120);
  // Ends where the competition line above it ends.
  labelled(c, "Sexo:", h.gender, 250, 96, M + competitionW - 250);
  labelled(c, "Jogo:", h.number, 330, 96, 90);
  referee("Fiscal 1:", o.umpire1, 96, true);
  labelled(c, "Local:", h.venue, M, 110, 400);
  referee("Fiscal 2:", o.umpire2, 110, true);
  c.line(M, 118, W - M, 118, 0.8, BLACK);
}

const LEFT = M,
  LEFT_W = 282;
const ROW = 12.4;
/** Free width between the foul boxes and the running score. */
const OVERFLOW = 7.4;
const THICK = 1.3;

/** Two parallel horizontal lines: how FIBA rules out unused boxes. */
function ruleOut(
  c: Canvas,
  x1: number,
  x2: number,
  y: number,
  h: number,
  ink: RGB,
) {
  c.line(x1 + 1, y + h * 0.4, x2 - 1, y + h * 0.4, 0.8, ink);
  c.line(x1 + 1, y + h * 0.6, x2 - 1, y + h * 0.6, 0.8, ink);
}

function timeoutBoxes(
  c: Canvas,
  x: number,
  y: number,
  size: number,
  slots: (PrintTimeout | "closed" | null)[],
) {
  slots.forEach((slot, i) => {
    const bx = x + i * size;
    c.rect(bx, y, size, size);
    if (slot === "closed") ruleOut(c, bx, bx + size, y, size, BLUE);
    else if (slot)
      c.text(slot.minute, bx + size / 2, y + size / 2, 7, {
        bold: true,
        align: "center",
        color: color(slot.ink),
      });
  });
}

type Slot = PrintTimeout | "closed" | null;

/** Unused time-outs are ruled out only once their half has finished. */
function timeoutSlots(t: PrintTeam, partial: boolean, completed: number) {
  const unused = (done: boolean): Slot => (!partial || done ? "closed" : null);
  const first: Slot[] = [0, 1].map(
    (i) => t.timeouts.first[i] ?? unused(completed >= 2),
  );
  const second: Slot[] = [];
  if (t.timeouts.lateSecondHalf && (!partial || completed >= 4))
    second.push("closed");
  for (const mark of t.timeouts.second)
    if (second.length < 3) second.push(mark);
  while (second.length < 3) second.push(unused(completed >= 4));
  const extra: Slot[] = [0, 1, 2].map(
    (i) => t.timeouts.extra[i] ?? unused(completed >= 5 + i),
  );
  return { first, second, extra };
}

function teamBlock(
  c: Canvas,
  t: PrintTeam,
  top: number,
  played: boolean,
  partial = false,
  completed = t.periods.length,
) {
  // A partial sheet leaves open what can still be filled in.
  // In a W.O., the present team's unused foul boxes (starters and coaches)
  // are closed, while the absent team stays open under "AUSENTE".
  const closing = !partial && !t.absent;
  c.text(`Equipe ${t.label}:`, LEFT + 3, top + 6, 9, { bold: true });
  c.text(t.name, LEFT + 53, top + 6, 9, {
    bold: true,
    color: FILL,
    maxWidth: LEFT_W - 56,
  });
  // Time-outs and team fouls.
  const ty = top + 14;
  c.text("Tempos Debitados", LEFT + 62, ty + 2, 6.5, {
    bold: true,
    align: "center",
  });
  const tb = 11;
  const slots = timeoutSlots(t, partial, completed);
  const rows: [string, Slot[]][] = [
    ["1º Tempo", slots.first],
    ["2º Tempo", slots.second],
    ["P.E.", slots.extra],
  ];
  rows.forEach(([label, marks], i) => {
    const y = ty + 7 + i * 14;
    c.text(label, LEFT + 4, y + tb / 2, 6.5, { bold: true });
    timeoutBoxes(c, LEFT + 40, y, tb, marks);
  });
  c.text("Faltas da Equipe", LEFT + 200, ty + 2, 6.5, {
    bold: true,
    align: "center",
  });
  // After a forfeit nothing was played: every space is ruled out.
  const quarters = played ? Math.min(completed, 4) : 4;
  t.teamFouls.forEach((count, q) => {
    const col = q % 2,
      row = Math.floor(q / 2);
    const x = LEFT + 128 + col * 78,
      y = ty + 7 + row * 14;
    const ink = color(q % 2 === 0 ? "red" : "blue");
    c.text(String(q + 1), x, y + tb / 2, 7, { bold: true });
    for (let i = 0; i < 4; i++) {
      const bx = x + 8 + i * tb;
      c.rect(bx, y, tb, tb);
      c.text(String(i + 1), bx + tb / 2, y + tb / 2, 5.5, { align: "center" });
      if (i < count) {
        c.line(bx + 1, y + 1, bx + tb - 1, y + tb - 1, 1, ink);
        c.line(bx + tb - 1, y + 1, bx + 1, y + tb - 1, 1, ink);
      }
    }
    // Unmarked spaces of a played quarter are ruled out with two lines.
    if (q < quarters && count < 4)
      ruleOut(c, x + 8 + count * tb, x + 8 + 4 * tb, y, tb, ink);
  });
  const hy = ty + 7 + 2 * 14;
  c.text("DESAFIO TÉCNICO", LEFT + 150, hy + tb / 2, 7, { bold: true });
  // Head coach challenge: not used in these competitions, closed at the end.
  timeoutBoxes(
    c,
    LEFT + 222,
    hy,
    tb,
    partial ? [null, null] : ["closed", "closed"],
  );

  // Player table.
  const gy = ty + 50;
  const cols = { reg: 38, name: 150, no: 18, e: 14 };
  const xs = {
    reg: LEFT,
    name: LEFT + cols.reg,
    no: LEFT + cols.reg + cols.name,
    e: LEFT + cols.reg + cols.name + cols.no,
    fouls: LEFT + cols.reg + cols.name + cols.no + cols.e,
  };
  const right = LEFT + LEFT_W;
  const foulW = (right - xs.fouls) / 5;
  // Staff rows only have three foul boxes, aligned with players' boxes 3-5.
  const staffX = xs.fouls + foulW * 2;
  c.rect(LEFT, gy, LEFT_W, ROW);
  c.text("Nº Reg.", xs.reg + 2, gy + ROW / 2, 6.5);
  c.text("Nome", xs.name + cols.name / 2, gy + ROW / 2, 6.5, {
    align: "center",
  });
  c.text("Nº", xs.no + cols.no / 2, gy + ROW / 2, 6.5, { align: "center" });
  c.text("E", xs.e + cols.e / 2, gy + ROW / 2, 6.5, { align: "center" });
  c.text("Faltas", xs.fouls + foulW * 2.5, gy + 3.5, 5.5, { align: "center" });
  c.line(xs.fouls, gy + 6.4, right, gy + 6.4, 0.4);
  for (let i = 0; i < 5; i++)
    c.text(String(i + 1), xs.fouls + foulW * i + foulW / 2, gy + 9.6, 5.5, {
      align: "center",
    });
  for (let i = 1; i < 5; i++)
    c.line(xs.fouls + foulW * i, gy + 6.4, xs.fouls + foulW * i, gy + ROW);
  for (const x of [xs.name, xs.no, xs.e, xs.fouls])
    c.line(x, gy, x, gy + ROW, 0.9, BLACK);
  const lines = 12;
  const absent = t.absent;
  for (let r = 0; r < lines; r++) {
    const y = gy + ROW * (r + 1);
    c.rect(LEFT, y, LEFT_W, ROW);
    for (const x of [xs.name, xs.no, xs.e, xs.fouls])
      c.line(x, y, x, y + ROW, 0.9, BLACK);
    for (let i = 1; i < 5; i++)
      c.line(xs.fouls + foulW * i, y, xs.fouls + foulW * i, y + ROW);
    const p = t.players[r];
    if (!p) continue;
    const mid = y + ROW / 2;
    if (p.registration)
      c.text(p.registration, xs.reg + 2, mid, 6.5, {
        color: FILL,
        maxWidth: cols.reg - 3,
      });
    // An empty registration field is closed with a stroke.
    else c.line(xs.reg + 3, mid, xs.name - 3, mid, 0.9, BLUE);
    c.text(
      fit(c.f.bold, p.name, p.captain ? " (CAP)" : "", 6.5, cols.name - 4),
      xs.name + 2,
      mid,
      6.5,
      { color: FILL, bold: true },
    );
    c.text(p.jersey, xs.no + cols.no / 2, mid, 7, {
      color: FILL,
      bold: true,
      align: "center",
    });
    // A substitute who never entered may still have a D for fighting.
    if (p.played || p.fouls.length) {
      const cx = xs.e + cols.e / 2;
      if (p.played) {
        c.line(cx - 2.6, mid - 2.6, cx + 2.6, mid + 2.6, 0.9, BLUE);
        c.line(cx + 2.6, mid - 2.6, cx - 2.6, mid + 2.6, 0.9, BLUE);
      }
      // Starting five: the scorer circles the x in red.
      if (p.starter) c.circle(cx, mid, 4.6, RED);
      foulCells(c, p.fouls, 5, xs.fouls, y, foulW);
      if (closing)
        closeFouls(c, Math.min(p.fouls.length, 5), 5, xs.fouls, y, foulW);
    } else if (!partial) {
      // Did not enter the court: line through the unused boxes.
      c.line(xs.e + 2, mid, right - 2, mid, 0.9, BLUE);
    }
  }
  // Fewer than twelve players: line through the blank entries, horizontal up
  // to the first foul box and then diagonal to the last box.
  const blank = lines - t.players.length;
  if (absent) {
    // Game lost by forfeit (FIBA 4.4.4): "AUSENTE" across the players' boxes.
    const h = ROW * lines,
      w = LEFT_W;
    c.text("AUSENTE", LEFT + w / 2, gy + ROW + h / 2, 34, {
      bold: true,
      color: BLUE,
      rotate: (Math.atan2(h, w) * 180) / Math.PI,
    });
  } else if (blank > 0) {
    const y1 = gy + ROW * (t.players.length + 1),
      y2 = gy + ROW * (lines + 1);
    if (blank === 1)
      c.line(LEFT + 2, y1 + ROW / 2, right - 2, y1 + ROW / 2, 0.9, BLUE);
    else {
      c.line(LEFT + 2, y1 + ROW / 2, xs.fouls, y1 + ROW / 2, 0.9, BLUE);
      c.line(xs.fouls, y1 + ROW / 2, right - 2, y2 - 2, 0.9, BLUE);
    }
  }
  const sy = gy + ROW * (lines + 1);
  staffRow(c, "Técnico", t.coach, sy, staffX, foulW, right, closing, absent);
  staffRow(
    c,
    "Ass. Técnico",
    t.assistant,
    sy + ROW,
    staffX,
    foulW,
    right,
    closing,
    absent,
  );
  const bottom = sy + ROW * 2;
  // Section contours, as on the paper form: the foul boxes are framed, and
  // the staff boxes hang below players' boxes 3 to 5.
  c.rect(LEFT, top, LEFT_W, bottom - top, THICK);
  c.rect(LEFT, gy, LEFT_W, ROW * (lines + 1), THICK);
  c.rect(xs.fouls, gy, right - xs.fouls, ROW * (lines + 1), THICK);
  c.rect(LEFT, sy, LEFT_W, ROW * 2, THICK);
  // Half-time (FIBA): a thick line separating the boxes used in the first
  // half from the unused ones, running as a staircase through every row.
  if (played && completed >= 2) {
    const stops: [number, number][] = [];
    for (let r = 0; r < lines; r++) {
      const p = t.players[r];
      const half = p?.halfFouls ?? 0;
      const x = xs.fouls + foulW * half,
        y = gy + ROW * (r + 1);
      stops.push([x, y], [x, y + ROW]);
    }
    [t.coach, t.assistant].forEach((row, i) => {
      const x = staffX + foulW * row.halfFouls,
        y = sy + ROW * i;
      stops.push([x, y], [x, y + ROW]);
    });
    c.path(stops, 1.6, BLUE);
  }
  return bottom;
}

function foulCells(
  c: Canvas,
  marks: PrintMark[],
  boxes: number,
  x: number,
  y: number,
  w: number,
) {
  marks.forEach((m, i) => {
    if (i >= boxes) {
      // Full row: written right after the last box (e.g. GD, DF), shrunk to
      // the margin before the running score when needed (D2F).
      const size = Math.min(
        5,
        (OVERFLOW / c.f.bold.widthOfTextAtSize(m.code, 5)) * 5,
      );
      c.text(m.code, x + w * boxes + 1.2, y + ROW / 2, size, {
        bold: true,
        color: color(m.ink),
      });
      return;
    }
    const cx = x + w * i + w / 2,
      cy = y + ROW / 2;
    // Free throws are written small beside the letter, as on paper (P₂).
    const [, letters = m.code, sub = ""] =
      /^([A-Z]+)([123C]?)$/u.exec(m.code) ?? [];
    const big = 6.5,
      small = 4.6;
    const lw = c.f.bold.widthOfTextAtSize(letters, big),
      sw = sub ? c.f.bold.widthOfTextAtSize(sub, small) + 0.3 : 0;
    const x0 = cx - (lw + sw) / 2;
    c.text(letters, x0, cy, big, { bold: true, color: color(m.ink) });
    if (sub)
      c.text(sub, x0 + lw + 0.3, cy + 1.6, small, {
        bold: true,
        color: color(m.ink),
      });
    // FIBA 2026: fouls counting towards a disqualification are circled.
    if (m.circled) c.circle(cx, cy, ROW / 2 - 0.8, color(m.ink));
  });
}

/** End of game: line through the unused foul boxes. */
function closeFouls(
  c: Canvas,
  used: number,
  boxes: number,
  x: number,
  y: number,
  w: number,
) {
  if (used < boxes)
    c.line(
      x + w * used + 2,
      y + ROW / 2,
      x + w * boxes - 2,
      y + ROW / 2,
      0.9,
      BLUE,
    );
}

function staffRow(
  c: Canvas,
  label: string,
  row: PrintTeam["coach"],
  y: number,
  foulsX: number,
  foulW: number,
  right: number,
  closing: boolean,
  absent: boolean,
) {
  c.rect(LEFT, y, LEFT_W, ROW);
  c.line(foulsX, y, foulsX, y + ROW);
  for (let i = 1; i < 3; i++)
    c.line(foulsX + foulW * i, y, foulsX + foulW * i, y + ROW);
  c.text(label, LEFT + 2, y + ROW / 2, 6.5);
  const mid = y + ROW / 2;
  const nameX = LEFT + 46;
  if (!row.name) {
    if (!absent) c.line(nameX + 2, mid, right - 2, mid, 0.9, BLUE);
    return;
  }
  c.text(row.name, nameX, mid, 6.5, {
    color: FILL,
    bold: true,
    maxWidth: foulsX - nameX - 3,
  });
  foulCells(c, row.fouls, 3, foulsX, y, foulW);
  if (closing)
    closeFouls(c, Math.min(row.fouls.length, 3), 3, foulsX, y, foulW);
}

// Running score: 4 groups of 40 rows, each group [A jersey | A | B | B jersey].
const RS_X = 312,
  RS_W = W - M - RS_X,
  RS_TOP = 124,
  RS_ROW = 12.6;
function runningScore(
  c: Canvas,
  running: { home: RunningMark[]; away: RunningMark[] },
  offset: number,
  scorelessStart: PrintModel["scorelessStart"],
  partial = false,
) {
  c.text("CONTAGEM DE PONTOS", RS_X + RS_W / 2, RS_TOP + 5, 8, {
    bold: true,
    align: "center",
  });
  const groupW = RS_W / 4,
    cell = groupW / 4,
    top = RS_TOP + 12,
    bottom = top + RS_ROW * 41;
  for (let g = 0; g < 4; g++) {
    const gx = RS_X + g * groupW;
    c.rect(gx, top, groupW / 2, RS_ROW);
    c.rect(gx + groupW / 2, top, groupW / 2, RS_ROW);
    c.text("A", gx + groupW / 4, top + RS_ROW / 2, 7, {
      bold: true,
      align: "center",
    });
    c.text("B", gx + (3 * groupW) / 4, top + RS_ROW / 2, 7, {
      bold: true,
      align: "center",
    });
    for (let r = 0; r < 40; r++) {
      const y = top + RS_ROW * (r + 1),
        n = offset + g * 40 + r + 1;
      for (let k = 0; k < 4; k++) c.rect(gx + k * cell, y, cell, RS_ROW, 0.4);
      c.text(String(n), gx + cell * 1.5, y + RS_ROW / 2, 6, {
        align: "center",
      });
      c.text(String(n), gx + cell * 2.5, y + RS_ROW / 2, 6, {
        align: "center",
      });
    }
    c.line(gx + groupW / 2, top, gx + groupW / 2, bottom, THICK, BLACK);
    c.rect(gx, top, groupW, bottom - top, THICK);
  }
  const place = (score: number) => {
    const i = score - offset - 1;
    if (i < 0 || i >= 160) return null;
    const g = Math.floor(i / 40),
      r = i % 40;
    return { g, r, gx: RS_X + g * groupW, y: top + RS_ROW * (r + 1) };
  };
  for (const side of ["home", "away"] as const) {
    const half = (gx: number) => (side === "home" ? gx : gx + groupW / 2);
    for (const m of running[side]) {
      const at = place(m.score);
      if (!at) continue;
      const ink = color(m.ink);
      const numX = at.gx + cell * (side === "home" ? 1 : 2);
      const jerX = at.gx + cell * (side === "home" ? 0 : 3);
      const midY = at.y + RS_ROW / 2;
      // One point: filled circle. Field goal: diagonal corner to corner.
      if (m.points === 1) c.circle(numX + cell / 2, midY, 2.2, ink, true);
      else
        c.line(
          numX + 0.6,
          at.y + RS_ROW - 0.6,
          numX + cell - 0.6,
          at.y + 0.6,
          1,
          ink,
        );
      c.text(m.jersey, jerX + cell / 2, midY, 6.5, {
        bold: true,
        align: "center",
        color: ink,
      });
      if (m.points === 3) c.circle(jerX + cell / 2, midY, 4.8, ink);
      if (m.periodEnd || m.gameEnd) {
        // Closure: thick circle on the score and thick lines under the
        // score and the player's number, one per period closed here (a
        // scoreless period gets its own line right under the previous one).
        // On the last row of a column the lines stack upwards, inside it.
        c.circle(numX + cell / 2, midY, 5.2, ink);
        c.circle(numX + cell / 2, midY, 5.6, ink);
        const x1 = half(at.gx),
          base = at.y + RS_ROW,
          dir = at.r === 39 ? -1 : 1;
        const inks: RGB[] = [ink, ...m.scoreless.map(color)];
        // End of game: a second line in the colour of the last period.
        if (m.gameEnd) inks.push(inks[inks.length - 1]);
        inks.forEach((lineInk, k) => {
          const y = base + dir * k * 1.9;
          c.line(x1, y, x1 + groupW / 2, y, 1.6, lineInk);
        });
        // ...and a diagonal closing the rest of this column only.
        if (m.gameEnd && at.r < 39)
          c.line(
            x1 + 1,
            base + (inks.length - 1) * 1.9 + 1.4,
            x1 + groupW / 2 - 1,
            bottom - 1,
            1.2,
            BLUE,
          );
      }
    }
    if (offset === 0)
      scorelessStart[side].forEach((lineInk, k) => {
        const x1 = half(RS_X),
          y = top + RS_ROW + 0.8 + k * 1.9;
        c.line(x1, y, x1 + groupW / 2, y, 1.6, color(lineInk));
      });
    // A team that never scored closes its first column with two horizontal
    // closing strokes at the top before the diagonal.
    if (running[side].length === 0 && offset === 0 && !partial) {
      const gx = half(RS_X);
      const existing = scorelessStart[side];
      const base = top + RS_ROW + 0.8;
      let lastY: number;
      if (existing.length > 0) {
        const endInk = color(existing[existing.length - 1]);
        lastY = base + existing.length * 1.9;
        c.line(gx, lastY, gx + groupW / 2, lastY, 1.6, endInk);
      } else {
        const firstY = top + RS_ROW;
        c.line(gx, firstY, gx + groupW / 2, firstY, 1.4, BLUE);
        lastY = firstY + 2.4;
        c.line(gx, lastY, gx + groupW / 2, lastY, 1.4, BLUE);
      }
      c.line(gx + 1, lastY + 1.2, gx + groupW / 2 - 1, bottom - 1, 1.2, BLUE);
    }
  }
  return bottom;
}

function footer(c: Canvas, m: PrintModel, y: number) {
  const py = y + 10;
  c.text("Pontuação", M + 4, py, 7.5, { bold: true });
  const parts = m.partials;
  const cell = (
    label: string,
    a: number | null,
    b: number | null,
    x: number,
    yy: number,
    ink: RGB,
  ) => {
    c.text(label, x + 10, yy, 7, { bold: true, align: "right" });
    c.text("A", x + 14, yy, 6.5);
    c.line(x + 21, yy + 4, x + 41, yy + 4, 0.4);
    c.text("x", x + 45, yy, 6.5);
    c.line(x + 51, yy + 4, x + 71, yy + 4, 0.4);
    c.text("B", x + 74, yy, 6.5);
    if ((a === null || b === null) && m.partial) return;
    if (a === null || b === null) {
      // Not played (e.g. no overtime): a diagonal stroke in each field.
      c.line(x + 22, yy + 3.5, x + 40, yy - 4, 0.9, BLUE);
      c.line(x + 52, yy + 3.5, x + 70, yy - 4, 0.9, BLUE);
      return;
    }
    c.text(String(a), x + 31, yy, 8, {
      bold: true,
      color: ink,
      align: "center",
    });
    c.text(String(b), x + 61, yy, 8, {
      bold: true,
      color: ink,
      align: "center",
    });
  };
  cell(parts[0].label, parts[0].home, parts[0].away, M + 50, py, RED);
  cell(parts[1].label, parts[1].home, parts[1].away, M + 150, py, BLUE);
  cell(parts[2].label, parts[2].home, parts[2].away, M + 50, py + 14, RED);
  cell(parts[3].label, parts[3].home, parts[3].away, M + 150, py + 14, BLUE);
  cell(parts[4].label, parts[4].home, parts[4].away, M + 128, py + 28, BLUE);
  const t = m.teams;
  c.text("Pontuação Final", RS_X, py + 4, 7.5, { bold: true });
  c.text("A", RS_X + 80, py + 4, 7);
  c.line(RS_X + 88, py + 8, RS_X + 130, py + 8, 0.4);
  if (!m.partial)
    c.text(String(t.home.total), RS_X + 109, py + 4, 10, {
      bold: true,
      color: FILL,
      align: "center",
    });
  c.text("x", RS_X + 136, py + 4, 7);
  c.line(RS_X + 144, py + 8, RS_X + 186, py + 8, 0.4);
  if (!m.partial)
    c.text(String(t.away.total), RS_X + 165, py + 4, 10, {
      bold: true,
      color: FILL,
      align: "center",
    });
  c.text("B", RS_X + 190, py + 4, 7);
  labelled(
    c,
    "Equipe Vencedora:",
    m.winner,
    RS_X,
    py + 22,
    W - M - RS_X,
    7.5,
    !m.partial,
  );
  labelled(
    c,
    "Hora final:",
    m.header.endTime,
    RS_X,
    py + 36,
    110,
    7.5,
    !m.partial,
  );
  c.rect(M, y, RS_X - M - 8, 52, THICK);
  c.rect(RS_X - 4, y, W - M - RS_X + 4, 52, THICK);

  const oy = y + 58;
  const o = m.officials;
  // A partial sheet only closes what is missing for good: officials who
  // were not appointed. An absent representative and the protest stay open.
  const left: [string, string, boolean][] = [
    ["Apontador:", o.scorer, true],
    ["Cronometrista:", o.timer, true],
    ['Operador 24":', o.shotClock, true],
    ["Representante:", o.commissioner, !m.partial],
  ];
  // Referees only sign here (their names are in the header); the field of
  // an official who was not appointed is closed.
  const right: [string, boolean][] = [
    ["Árbitro:", !o.referee],
    ["Fiscal 1:", !o.umpire1],
    ["Fiscal 2:", !o.umpire2],
    ["Ass. do Capitão em Caso de Protesto:", !m.partial],
  ];
  // Fields of the same kind start together, after the longest label. The
  // notes sit right below the table officials and follow their alignment;
  // the captain's signature label is too long to set the referees' start.
  const notesLabel = "Observações:";
  const leftW = labelWidth(c, [...left.map(([l]) => l), notesLabel], 7.5);
  const refereeW = labelWidth(
    c,
    right.slice(0, 3).map(([l]) => l),
    7.5,
  );
  left.forEach(([label, value, close], i) =>
    labelled(c, label, value, M + 4, oy + 12 + i * 15, 246, 7.5, close, leftW),
  );
  right.forEach(([label, close], i) =>
    labelled(
      c,
      label,
      "",
      296,
      oy + 12 + i * 15,
      W - M - 300,
      7.5,
      close,
      i < 3 ? refereeW : undefined,
    ),
  );
  const ob = oy + 12 + 4 * 15;
  labelled(c, notesLabel, "", M + 4, ob, W - 2 * M - 8, 7.5, false, leftW);
  // The second line sits under its text, not through it.
  c.line(M + 4, ob + 17, W - M - 4, ob + 17, 0.4);
  // The text starts after the label and continues at the start of line two.
  const notesX = [M + 4 + leftW + 1, M + 5];
  const notesEnd = W - M - 6;
  wrap(c.f.bold, m.notes, 7, notesEnd - notesX[0], notesEnd - notesX[1])
    .slice(0, 2)
    .forEach((text, i) =>
      c.text(text, notesX[i], ob + i * 13, 7, { bold: true, color: FILL }),
    );
  c.rect(M, oy, W - 2 * M, ob + 20 - oy, THICK);
}

/** Second page: technical summary per team (no playing time). */
function scoutPage(c: Canvas, m: PrintModel, logo?: PDFImage) {
  header(c, m, logo, m.partial ? "SCOUT PARCIAL" : "SCOUT", true);

  const periods = Math.max(
    m.teams.home.periods.length,
    m.teams.away.periods.length,
    4,
  );
  const labels = Array.from({ length: periods }, (_, i) =>
    i < 4 ? `${i + 1}ºQ` : `${i - 3}ªPE`,
  );
  const X = 60,
    TW = W - 2 * X,
    R = 16;
  // Column order: Nº, Jogadores, Faltas, parciais por período, Pontos.
  const lead = [
    { label: "Nº", w: 32 },
    { label: "Jogadores", w: 170 },
    { label: "Faltas", w: 42 },
  ];
  const tail = { label: "Pontos", w: 44 };
  const pw = (TW - lead.reduce((a, f) => a + f.w, 0) - tail.w) / periods;
  const widths = [...lead.map((f) => f.w), ...labels.map(() => pw), tail.w];
  const xs = widths.reduce<number[]>(
    (out, w) => [...out, out[out.length - 1] + w],
    [X],
  );
  const COL = { no: 0, name: 1, fouls: 2, period: 3, points: 3 + periods };
  const centre = (i: number) => (xs[i] + xs[i + 1]) / 2;
  // Partial sheet: periods not started yet show a dash instead of 0.
  const started = (q: number) => !m.partial || q <= m.completedPeriods;
  const table = (t: PrintTeam, top: number) => {
    const players = t.players.filter((p) => p.played);
    c.rect(X, top, TW, R + 2, THICK);
    c.text(`${t.name} - Resumo Técnico`, X + TW / 2, top + (R + 2) / 2, 10, {
      bold: true,
      align: "center",
      maxWidth: TW - 8,
    });
    const hy = top + R + 2;
    const rows = players.length + 2;
    [...lead.map((f) => f.label), ...labels, tail.label].forEach((label, i) =>
      c.text(label, centre(i), hy + R / 2, 8.5, {
        bold: true,
        align: "center",
      }),
    );
    for (let r = 0; r < rows; r++) c.rect(X, hy + r * R, TW, R, 0.6);
    for (const x of xs.slice(1, -1))
      c.line(x, hy, x, hy + rows * R, 0.6, BLACK);
    const sum = Array<number>(periods).fill(0);
    let fouls = 0,
      points = 0;
    players.forEach((p, r) => {
      const y = hy + (r + 1) * R + R / 2;
      const total = p.points.reduce((a, b) => a + b, 0);
      fouls += p.foulCount;
      points += total;
      c.text(p.name, centre(COL.name), y, 7.5, {
        bold: true,
        align: "center",
        maxWidth: lead[1].w - 6,
      });
      c.text(p.jersey, centre(COL.no), y, 9, { bold: true, align: "center" });
      c.text(String(p.foulCount), centre(COL.fouls), y, 9, {
        bold: true,
        align: "center",
      });
      c.text(String(total), centre(COL.points), y, 9, {
        bold: true,
        align: "center",
      });
      for (let q = 0; q < periods; q++) {
        const v = p.points[q] ?? 0;
        sum[q] += v;
        c.text(started(q) ? String(v) : "-", centre(COL.period + q), y, 9, {
          bold: true,
          align: "center",
          color: color(q === 0 || q === 2 ? "red" : "blue"),
        });
      }
    });
    const ty = hy + (players.length + 1) * R;
    c.text("TOTAL", centre(COL.name), ty + R / 2, 10, {
      bold: true,
      align: "center",
    });
    c.text(String(fouls), centre(COL.fouls), ty + R / 2, 9.5, {
      bold: true,
      align: "center",
    });
    c.text(
      String(t.absent || m.forfeit ? t.total : points),
      centre(COL.points),
      ty + R / 2,
      9.5,
      {
        bold: true,
        align: "center",
      },
    );
    sum.forEach((v, q) =>
      c.text(
        started(q) ? String(v) : "-",
        centre(COL.period + q),
        ty + R / 2,
        9.5,
        {
          bold: true,
          align: "center",
          color: color(q === 0 || q === 2 ? "red" : "blue"),
        },
      ),
    );
    c.rect(X, top, TW, R + 2 + rows * R, THICK);
    c.line(X, ty, X + TW, ty, THICK, BLACK);
    return hy + rows * R;
  };
  const end = table(m.teams.home, 132);
  table(m.teams.away, end + 16);
}

export interface RenderOptions {
  /** Organizer logo (PNG or JPEG) for the header. */
  logo?: Uint8Array | null;
}

export async function renderScoresheetPdf(
  m: PrintModel,
  options: RenderOptions = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Súmula ${m.teams.home.name} x ${m.teams.away.name}`);
  pdf.setCreator("Base do Basquete");
  pdf.setProducer("Base do Basquete");
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const logo = await embedLogo(pdf, options.logo);
  const c = new Canvas(pdf.addPage([W, H]), fonts);
  header(c, m, logo, m.partial ? "SÚMULA PARCIAL" : "SÚMULA");
  const played = m.forfeit === null;
  const block = (t: PrintTeam, top: number) =>
    teamBlock(c, t, top, played, m.partial, m.completedPeriods);
  const aEnd = block(m.teams.home, 122);
  const bEnd = block(m.teams.away, aEnd + 6);
  const rsEnd = runningScore(c, m.running, 0, m.scorelessStart, m.partial);
  footer(c, m, Math.max(bEnd, rsEnd) + 6);
  c.rect(M - 4, 14, W - 2 * M + 8, H - 28, THICK);
  // Scores above 160 continue on another sheet with only the running score.
  const max = Math.max(m.teams.home.total, m.teams.away.total);
  for (let offset = 160; played && offset < max; offset += 160) {
    const extra = new Canvas(pdf.addPage([W, H]), fonts);
    header(extra, m, logo, m.partial ? "SÚMULA PARCIAL" : "SÚMULA");
    runningScore(extra, m.running, offset, m.scorelessStart, m.partial);
    extra.rect(M - 4, 14, W - 2 * M + 8, H - 28, THICK);
  }
  if (played) scoutPage(new Canvas(pdf.addPage([W, H]), fonts), m, logo);
  return pdf.save();
}

async function embedLogo(
  pdf: PDFDocument,
  bytes: Uint8Array | null | undefined,
): Promise<PDFImage | undefined> {
  if (!bytes || bytes.length < 4) return undefined;
  try {
    if (bytes[0] === 0x89 && bytes[1] === 0x50)
      return await pdf.embedPng(bytes);
    if (bytes[0] === 0xff && bytes[1] === 0xd8)
      return await pdf.embedJpg(bytes);
  } catch {
    // A broken logo must not prevent the scoresheet from being generated.
  }
  return undefined;
}

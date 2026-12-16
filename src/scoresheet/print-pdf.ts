import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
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
    this.page.drawText(s, {
      x: x + dx,
      y: H - y - size * 0.35,
      size,
      font,
      color: o.color ?? BLACK,
    });
  }
  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    thickness = 0.5,
    c: RGB = GRID,
  ) {
    this.page.drawLine({
      start: { x: x1, y: H - y1 },
      end: { x: x2, y: H - y2 },
      thickness,
      color: c,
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

function labelled(
  c: Canvas,
  label: string,
  value: string,
  x: number,
  y: number,
  width: number,
  size = 7,
) {
  c.text(label, x, y, size);
  const lw = c.f.regular.widthOfTextAtSize(label, size) + 3;
  c.line(x + lw, y + 4, x + width, y + 4, 0.4);
  c.text(value, x + lw + 1, y, size + 0.5, {
    color: FILL,
    bold: true,
    maxWidth: width - lw - 2,
  });
}

function header(c: Canvas, m: PrintModel) {
  c.text(m.title, W / 2, 30, 16, { bold: true, align: "center" });
  c.text("SÚMULA", W / 2, 46, 8, { bold: true, align: "center" });
  labelled(c, "Equipe A:", m.teams.home.name, M, 64, 262, 9);
  labelled(c, "Equipe B:", m.teams.away.name, 296, 64, W - M - 296, 9);
  c.line(M, 72, W - M, 72, 0.8, BLACK);
  const h = m.header,
    o = m.officials;
  labelled(c, "Competição:", h.competition, M, 82, 300);
  labelled(c, "Data:", h.date, 330, 82, 90);
  labelled(c, "Árbitro:", o.referee, 425, 82, W - M - 425);
  labelled(c, "Horário:", h.time, M, 96, 100);
  labelled(c, "Categoria:", h.category, 125, 96, 120);
  labelled(c, "Sexo:", h.gender, 250, 96, 75);
  labelled(c, "Jogo:", h.number, 330, 96, 90);
  labelled(c, "Fiscal 1:", o.umpire1, 425, 96, W - M - 425);
  labelled(c, "Local:", h.venue, M, 110, 400);
  labelled(c, "Fiscal 2:", o.umpire2, 425, 110, W - M - 425);
  c.line(M, 118, W - M, 118, 0.8, BLACK);
}

const LEFT = M,
  LEFT_W = 282;
const ROW = 12.4;

function boxes(
  c: Canvas,
  x: number,
  y: number,
  n: number,
  size: number,
  marks: (PrintTimeout | null)[],
) {
  for (let i = 0; i < n; i++) {
    c.rect(x + i * size, y, size, size);
    const mark = marks[i];
    if (mark)
      c.text(mark.minute, x + i * size + size / 2, y + size / 2, 7, {
        bold: true,
        align: "center",
        color: color(mark.ink),
      });
  }
}

function teamBlock(c: Canvas, t: PrintTeam, top: number) {
  c.text(`Equipe ${t.label}:`, LEFT, top + 5, 9, { bold: true });
  c.text(t.name, LEFT + 50, top + 5, 9, {
    bold: true,
    color: FILL,
    maxWidth: LEFT_W - 52,
  });
  // Timeouts and team fouls.
  const ty = top + 13;
  c.text("Tempos Debitados", LEFT + 62, ty + 2, 6.5, {
    bold: true,
    align: "center",
  });
  const tb = 11;
  const rows: [string, number, PrintTimeout[]][] = [
    ["1º Tempo", 2, t.timeouts.first],
    ["2º Tempo", 3, t.timeouts.second],
    ["P.E.", 3, t.timeouts.extra],
  ];
  rows.forEach(([label, n, marks], i) => {
    const y = ty + 7 + i * 14;
    c.text(label, LEFT + 4, y + tb / 2, 6.5, { bold: true });
    boxes(c, LEFT + 40, y, n, tb, marks);
  });
  c.text("Faltas da Equipe", LEFT + 200, ty + 2, 6.5, {
    bold: true,
    align: "center",
  });
  t.teamFouls.forEach((count, q) => {
    const col = q % 2,
      row = Math.floor(q / 2);
    const x = LEFT + 128 + col * 78,
      y = ty + 7 + row * 14;
    c.text(String(q + 1), x, y + tb / 2, 7, { bold: true });
    for (let i = 0; i < 4; i++) {
      const bx = x + 8 + i * tb;
      c.rect(bx, y, tb, tb);
      c.text(String(i + 1), bx + tb / 2, y + tb / 2, 5.5, { align: "center" });
      if (i < count) {
        const ink = q % 2 === 0 ? RED : BLUE;
        c.line(bx + 1, y + 1, bx + tb - 1, y + tb - 1, 0.9, ink);
        c.line(bx + tb - 1, y + 1, bx + 1, y + tb - 1, 0.9, ink);
      }
    }
  });
  c.text("DESAFIO TÉCNICO", LEFT + 150, ty + 7 + 2 * 14 + tb / 2, 7, {
    bold: true,
  });
  boxes(c, LEFT + 222, ty + 7 + 2 * 14, 2, tb, []);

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
  const foulW = (LEFT + LEFT_W - xs.fouls) / 5;
  c.rect(LEFT, gy, LEFT_W, ROW);
  c.text("Nº Reg.", xs.reg + 2, gy + ROW / 2, 6.5);
  c.text("Nome", xs.name + cols.name / 2, gy + ROW / 2, 6.5, {
    align: "center",
  });
  c.text("Nº", xs.no + cols.no / 2, gy + ROW / 2, 6.5, { align: "center" });
  c.text("E", xs.e + cols.e / 2, gy + ROW / 2, 6.5, { align: "center" });
  c.text("Faltas", xs.fouls + foulW * 2.5, gy + 3.5, 5.5, { align: "center" });
  for (let i = 0; i < 5; i++)
    c.text(String(i + 1), xs.fouls + foulW * i + foulW / 2, gy + 9, 5.5, {
      align: "center",
    });
  const lines = 12;
  for (let r = 0; r < lines; r++) {
    const y = gy + ROW * (r + 1);
    c.rect(LEFT, y, LEFT_W, ROW);
    for (const x of [xs.name, xs.no, xs.e, xs.fouls]) c.line(x, y, x, y + ROW);
    for (let i = 1; i < 5; i++)
      c.line(xs.fouls + foulW * i, y, xs.fouls + foulW * i, y + ROW);
    const p = t.players[r];
    if (!p) continue;
    const mid = y + ROW / 2;
    c.text(p.registration, xs.reg + 2, mid, 6.5, {
      color: FILL,
      maxWidth: cols.reg - 3,
    });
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
    if (p.played) {
      const cx = xs.e + cols.e / 2;
      c.line(cx - 2.6, mid - 2.6, cx + 2.6, mid + 2.6, 0.9, FILL);
      c.line(cx + 2.6, mid - 2.6, cx - 2.6, mid + 2.6, 0.9, FILL);
      if (p.starter) c.circle(cx, mid, 4.6, FILL);
    }
    foulCells(c, p.fouls, xs.fouls, y, foulW);
  }
  const sy = gy + ROW * (lines + 1);
  staffRow(c, "Técnico", t.coach.name, t.coach.fouls, sy, xs.fouls, foulW);
  staffRow(
    c,
    "Ass. Técnico",
    t.assistant.name,
    t.assistant.fouls,
    sy + ROW,
    xs.fouls,
    foulW,
  );
  return sy + ROW * 2;
}

function foulCells(
  c: Canvas,
  marks: PrintMark[],
  x: number,
  y: number,
  w: number,
) {
  marks.forEach((m, i) =>
    c.text(m.code, x + w * i + w / 2, y + ROW / 2, 6.5, {
      bold: true,
      align: "center",
      color: color(m.ink),
      maxWidth: w - 1,
    }),
  );
}

function staffRow(
  c: Canvas,
  label: string,
  name: string,
  marks: PrintMark[],
  y: number,
  foulsX: number,
  foulW: number,
) {
  c.rect(LEFT, y, LEFT_W, ROW);
  c.line(foulsX, y, foulsX, y + ROW);
  for (let i = 1; i < 3; i++)
    c.line(foulsX + foulW * i, y, foulsX + foulW * i, y + ROW);
  c.text(label, LEFT + 2, y + ROW / 2, 6.5);
  c.text(name, LEFT + 46, y + ROW / 2, 6.5, {
    color: FILL,
    bold: true,
    maxWidth: foulsX - LEFT - 48,
  });
  foulCells(c, marks, foulsX, y, foulW);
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
) {
  c.text("CONTAGEM DE PONTOS", RS_X + RS_W / 2, RS_TOP + 5, 8, {
    bold: true,
    align: "center",
  });
  const groupW = RS_W / 4,
    cell = groupW / 4,
    top = RS_TOP + 12;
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
    c.line(gx + groupW / 2, top, gx + groupW / 2, top + RS_ROW * 41, 1, BLACK);
  }
  const place = (score: number) => {
    const i = score - offset - 1;
    if (i < 0 || i >= 160) return null;
    const g = Math.floor(i / 40),
      r = i % 40;
    return { gx: RS_X + g * groupW, y: top + RS_ROW * (r + 1) };
  };
  for (const side of ["home", "away"] as const)
    for (const m of running[side]) {
      const at = place(m.score);
      if (!at) continue;
      const ink = color(m.ink);
      const numX = at.gx + cell * (side === "home" ? 1 : 2);
      const jerX = at.gx + cell * (side === "home" ? 0 : 3);
      const midY = at.y + RS_ROW / 2;
      if (m.points === 1) c.circle(numX + cell / 2, midY, 2.1, ink, true);
      else
        c.line(numX + 2, at.y + RS_ROW - 2, numX + cell - 2, at.y + 2, 1, ink);
      c.text(m.jersey, jerX + cell / 2, midY, 6.5, {
        bold: true,
        align: "center",
        color: ink,
      });
      if (m.points === 3) c.circle(jerX + cell / 2, midY, 4.8, ink);
      if (m.periodEnd) {
        c.circle(numX + cell / 2, midY, 5, ink);
        const x1 = side === "home" ? at.gx : at.gx + groupW / 2;
        c.line(x1, at.y + RS_ROW, x1 + groupW / 2, at.y + RS_ROW, 1.4, ink);
      }
    }
  return top + RS_ROW * 41;
}

function footer(c: Canvas, m: PrintModel, y: number) {
  c.line(M, y, W - M, y, 0.8, BLACK);
  const py = y + 10;
  c.text("Pontuação", M + 4, py, 7.5, { bold: true });
  const parts = m.partials;
  const cell = (
    label: string,
    a: number | null,
    b: number | null,
    x: number,
    yy: number,
  ) => {
    c.text(label, x + 10, yy, 7, { bold: true, align: "right" });
    const v = (n: number | null) => (n === null ? "" : String(n));
    c.text("A", x + 14, yy, 6.5);
    c.line(x + 21, yy + 4, x + 41, yy + 4, 0.4);
    c.text(v(a), x + 31, yy, 8, { bold: true, color: FILL, align: "center" });
    c.text("x", x + 45, yy, 6.5);
    c.line(x + 51, yy + 4, x + 71, yy + 4, 0.4);
    c.text(v(b), x + 61, yy, 8, { bold: true, color: FILL, align: "center" });
    c.text("B", x + 74, yy, 6.5);
  };
  cell(parts[0].label, parts[0].home, parts[0].away, M + 50, py);
  cell(parts[1].label, parts[1].home, parts[1].away, M + 150, py);
  cell(parts[2].label, parts[2].home, parts[2].away, M + 50, py + 14);
  cell(parts[3].label, parts[3].home, parts[3].away, M + 150, py + 14);
  cell(parts[4].label, parts[4].home, parts[4].away, M + 128, py + 28);
  const t = m.teams;
  c.text("Pontuação Final", RS_X, py + 4, 7.5, { bold: true });
  c.text("A", RS_X + 80, py + 4, 7);
  c.line(RS_X + 88, py + 8, RS_X + 130, py + 8, 0.4);
  c.text(String(t.home.total), RS_X + 109, py + 4, 10, {
    bold: true,
    color: FILL,
    align: "center",
  });
  c.text("x", RS_X + 136, py + 4, 7);
  c.line(RS_X + 144, py + 8, RS_X + 186, py + 8, 0.4);
  c.text(String(t.away.total), RS_X + 165, py + 4, 10, {
    bold: true,
    color: FILL,
    align: "center",
  });
  c.text("B", RS_X + 190, py + 4, 7);
  labelled(c, "Equipe Vencedora:", m.winner, RS_X, py + 22, W - M - RS_X, 7.5);
  labelled(c, "Hora final:", m.header.endTime, RS_X, py + 36, 110, 7.5);

  const oy = y + 52;
  c.line(M, oy, W - M, oy, 0.8, BLACK);
  const o = m.officials;
  const left: [string, string][] = [
    ["Apontador:", o.scorer],
    ["Cronometrista:", o.timer],
    ['Operador 24":', o.shotClock],
    ["Representante:", ""],
  ];
  const right: [string, string][] = [
    ["Árbitro:", o.referee],
    ["Fiscal 1:", o.umpire1],
    ["Fiscal 2:", o.umpire2],
    ["Ass. do Capitão em Caso de Protesto:", ""],
  ];
  left.forEach(([label, value], i) =>
    labelled(c, label, value, M, oy + 12 + i * 15, 250, 7.5),
  );
  right.forEach(([label, value], i) =>
    labelled(c, label, value, 296, oy + 12 + i * 15, W - M - 296, 7.5),
  );
  const ob = oy + 12 + 4 * 15;
  labelled(c, "Observações:", "", M, ob, W - 2 * M, 7.5);
  c.line(M, ob + 14, W - M, ob + 14, 0.4);
}

export async function renderScoresheetPdf(m: PrintModel): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Súmula ${m.teams.home.name} x ${m.teams.away.name}`);
  pdf.setCreator("Base do Basquete");
  pdf.setProducer("Base do Basquete");
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const c = new Canvas(pdf.addPage([W, H]), fonts);
  header(c, m);
  const aEnd = teamBlock(c, m.teams.home, 122);
  const bEnd = teamBlock(c, m.teams.away, aEnd + 6);
  const rsEnd = runningScore(c, m.running, 0);
  footer(c, m, Math.max(bEnd, rsEnd) + 6);
  c.rect(M - 4, 14, W - 2 * M + 8, H - 28, 0.8);
  // Scores above 160 continue on a second sheet with only the running score.
  const max = Math.max(m.teams.home.total, m.teams.away.total);
  for (let offset = 160; offset < max; offset += 160) {
    const extra = new Canvas(pdf.addPage([W, H]), fonts);
    header(extra, m);
    runningScore(extra, m.running, offset);
  }
  return pdf.save();
}

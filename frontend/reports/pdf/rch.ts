/**
 * RCH4 antenatal card renderer — a realistic, form-style Swahili/English
 * "KADI YA KLINIKI YA WAJA WAZITO — RCH 4" (Wizara ya Afya, Zanzibar) whose
 * fields are auto-filled from the MCH Clinic RCH record (sections A–I) and
 * ANC 1–6+ visits.
 *
 * The document deliberately looks like the printed RCH4 booklet page rather
 * than a generic MediBook report: official masthead, RCH 4 / Toleo 2015 box,
 * labelled form cells, checkbox risk/danger lists and the ANC visit grid.
 */
import { fontFamily, page } from "../design/tokens";
import type { RchCardData, RchCardVisit, RchReportData } from "../data/rch";
import { formatDateTime } from "../data/format";
import { ReportDoc, type ReportChrome } from "./doc";

export const RCH4_CARD_TITLE = "KADI YA KLINIKI YA WAJA WAZITO — RCH 4";

const INK = "#132b3a";
const NAVY = "#0b3c5d";
const TEAL = "#087f79";
const MUTED = "#526b7a";
const RULE = "#7f97a6";
const SOFT = "#f1f6f8";
const SOFT_ALT = "#f8fbfc";
const WHITE = "#ffffff";
const LIGHT_TEXT = "#d7e8ef";

const LEFT = page.marginX;
const WIDTH = page.width - page.marginX * 2;
const BODY_TOP = page.headerHeight;
const BODY_BOTTOM = page.height - page.footerHeight;

type FieldSpec = { label: string; value: string; span?: number };
type Cols = 2 | 3 | 4;

interface DrawContext {
  d: ReportDoc;
}

/* ------------------------------ text helpers ------------------------------ */

function text(
  d: ReportDoc,
  x: number,
  y: number,
  value: string,
  options: {
    size?: number;
    font?: keyof typeof fontFamily;
    color?: string;
    width?: number;
    align?: "left" | "center" | "right";
    height?: number;
    ellipsis?: boolean;
    characterSpacing?: number;
    lineGap?: number;
    lineBreak?: boolean;
  } = {}
): void {
  const {
    size = 6,
    font = "regular",
    color = INK,
    width,
    align = "left",
    height,
    ellipsis = false,
    characterSpacing,
    lineGap = 0,
    lineBreak = true,
  } = options;
  const doc = d.doc;
  doc.font(fontFamily[font]).fontSize(size).fillColor(color);
  doc.text(String(value ?? ""), x, y, {
    ...(width !== undefined ? { width } : {}),
    align,
    lineGap,
    ...(height !== undefined ? { height } : {}),
    ...(ellipsis ? { ellipsis: true } : {}),
    ...(lineBreak ? {} : { lineBreak: false }),
    ...(characterSpacing !== undefined ? { characterSpacing } : {}),
  });
}

function rule(d: ReportDoc, x1: number, y: number, x2: number, color = RULE, lineWidth = 0.5): void {
  d.doc.save().moveTo(x1, y).lineTo(x2, y).lineWidth(lineWidth).stroke(color).restore();
}

function box(
  d: ReportDoc,
  x: number,
  y: number,
  w: number,
  h: number,
  options: { fill?: string; stroke?: string; lineWidth?: number } = {}
): void {
  const doc = d.doc;
  doc.save();
  if (options.fill) doc.rect(x, y, w, h).fill(options.fill);
  if (options.stroke !== null) {
    doc.rect(x, y, w, h).lineWidth(options.lineWidth ?? 0.5).stroke(options.stroke ?? RULE);
  }
  doc.restore();
}

function checkMark(d: ReportDoc, x: number, y: number, size: number): void {
  const doc = d.doc;
  doc.save();
  doc
    .moveTo(x + size * 0.18, y + size * 0.52)
    .lineTo(x + size * 0.42, y + size * 0.78)
    .lineTo(x + size * 0.86, y + size * 0.16)
    .lineWidth(1.3)
    .lineCap("round")
    .lineJoin("round")
    .stroke(TEAL)
    .restore();
}

/* ------------------------------ official chrome --------------------------- */

function drawEmblem(d: ReportDoc, x: number, y: number): void {
  const doc = d.doc;
  const size = 36;
  doc.save();
  doc.roundedRect(x, y, size, size, 4).fill(NAVY);
  doc.circle(x + size / 2, y + size / 2, 12.5).lineWidth(1).stroke(LIGHT_TEXT);
  doc.circle(x + size / 2, y + size / 2, 9.5).lineWidth(0.5).stroke(LIGHT_TEXT);
  // Simple medical cross inside the seal.
  doc.rect(x + size / 2 - 1.5, y + size / 2 - 6.5, 3, 13).fill(WHITE);
  doc.rect(x + size / 2 - 6.5, y + size / 2 - 1.5, 13, 3).fill(WHITE);
  doc.font(fontFamily.bold).fontSize(4.2).fillColor(LIGHT_TEXT);
  doc.text("AFYA", x, y + size - 8.2, { width: size, align: "center" });
  doc.restore();
}

function drawOfficialHeader(d: ReportDoc, data: RchReportData): void {
  const clinic = data.card.a.clinicFacility || data.request.preferredClinic || "MCH Clinic";
  const anc = data.card.a.ancNumber || data.request.reference;
  drawEmblem(d, LEFT, 12);

  const boxW = 60;
  const boxX = LEFT + WIDTH - boxW;
  box(d, boxX, 12, boxW, 38, { fill: NAVY, stroke: NAVY, lineWidth: 0.8 });
  text(d, boxX, 17, "RCH 4", { size: 13.5, font: "bold", color: WHITE, width: boxW, align: "center" });
  text(d, boxX, 33, "Toleo 2015", { size: 5.6, font: "semibold", color: LIGHT_TEXT, width: boxW, align: "center" });
  text(d, boxX, 40.5, "KADI HAIUZWI", { size: 4.7, font: "semibold", color: LIGHT_TEXT, width: boxW, align: "center" });

  const centerX = LEFT + 42;
  const centerW = boxX - centerX - 8;
  text(d, centerX, 11.5, "JAMHURI YA MUUNGANO WA TANZANIA · SERIKALI YA MAPINDUZI YA ZANZIBAR", {
    size: 5.5,
    font: "semibold",
    color: MUTED,
    width: centerW,
    align: "center",
    characterSpacing: 0.25,
  });
  text(d, centerX, 19.5, "WIZARA YA AFYA NA USTAWI WA JAMII — ZANZIBAR", {
    size: 6.4,
    font: "bold",
    color: NAVY,
    width: centerW,
    align: "center",
    characterSpacing: 0.35,
  });
  text(d, centerX, 29, "KADI YA KLINIKI YA WAJA WAZITO", {
    size: 13,
    font: "bold",
    color: NAVY,
    width: centerW,
    align: "center",
    characterSpacing: 0.35,
  });
  text(d, centerX, 45.5, "RCH 4 · ANTENATAL CARE RECORD · KADI YA UCHUNGU WA MIMBA", {
    size: 5.9,
    font: "semibold",
    color: TEAL,
    width: centerW,
    align: "center",
  });
  text(d, centerX, 54, `Kliniki / Clinic: ${clinic}  ·  ANC No: ${anc}`, {
    size: 5.7,
    font: "medium",
    color: MUTED,
    width: centerW,
    align: "center",
    ellipsis: true,
    height: 8,
  });

  rule(d, LEFT, 65.5, LEFT + WIDTH, NAVY, 1.3);
  rule(d, LEFT, 68.4, LEFT + WIDTH, TEAL, 0.45);
}

function drawOfficialFooter(d: ReportDoc, data: RchReportData, pageIndex: number, pageCount: number): void {
  const top = BODY_BOTTOM + 8;
  rule(d, LEFT, top, LEFT + WIDTH, NAVY, 0.7);
  text(d, LEFT, top + 5, "MediBook Zanzibar · Maternal and Child Health (MCH) Clinic · RCH4 electronic card", {
    size: 5.6,
    font: "semibold",
    color: NAVY,
  });
  text(d, LEFT, top + 13, "Kadi hii haiuzwi · Nakala ya kielektroniki iliyojazwa kiotomatiki kutoka rekodi ya MCH Clinic", {
    size: 5.3,
    font: "regular",
    color: MUTED,
  });
  text(d, LEFT, top + 5, `Imeprintiwa / Printed: ${formatDateTime(d.generatedAt)}`, {
    size: 5.3,
    font: "regular",
    color: MUTED,
    width: WIDTH,
    align: "right",
  });
  text(d, LEFT, top + 13, `${data.request.reference} · Ukurasa / Page ${pageIndex + 1} of ${pageCount}`, {
    size: 5.3,
    font: "semibold",
    color: MUTED,
    width: WIDTH,
    align: "right",
  });
}

/* ------------------------------- form pieces ------------------------------ */

function sectionBar(d: ReportDoc, y: number, code: string, titleSw: string, titleEn: string): number {
  const h = 17;
  box(d, LEFT, y, WIDTH, h, { fill: NAVY, stroke: NAVY, lineWidth: 0.5 });
  box(d, LEFT, y, 20, h, { fill: TEAL, stroke: TEAL, lineWidth: 0.5 });
  text(d, LEFT, y + 4.2, code, { size: 8.5, font: "bold", color: WHITE, width: 20, align: "center" });
  text(d, LEFT + 26, y + 4.4, titleSw, { size: 6.7, font: "bold", color: WHITE });
  text(d, LEFT, y + 5, titleEn, {
    size: 5.4,
    font: "semibold",
    color: LIGHT_TEXT,
    width: WIDTH - 8,
    align: "right",
    characterSpacing: 0.2,
  });
  return y + h;
}

function packRows(fields: FieldSpec[], cols: number): Array<Array<FieldSpec & { span: number; start: number }>> {
  const rows: Array<Array<FieldSpec & { span: number; start: number }>> = [];
  let row: Array<FieldSpec & { span: number; start: number }> = [];
  let used = 0;
  for (const field of fields) {
    const span = Math.max(1, Math.min(cols, field.span ?? 1));
    if (used + span > cols) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push({ ...field, span, start: used });
    used += span;
    if (used === cols) {
      rows.push(row);
      row = [];
      used = 0;
    }
  }
  if (row.length) rows.push(row);
  return rows;
}

function drawFieldGrid(
  d: ReportDoc,
  y: number,
  fields: FieldSpec[],
  cols: Cols,
  options: { rowHeight?: number; labelSize?: number; valueSize?: number; label?: string } = {}
): number {
  const { rowHeight = 26, labelSize = 4.65, valueSize = 6.8 } = options;
  const rows = packRows(fields, cols);
  const colW = WIDTH / cols;
  const totalH = rows.length * rowHeight;
  box(d, LEFT, y, WIDTH, totalH, { stroke: RULE, lineWidth: 0.5 });
  rows.forEach((row, rowIndex) => {
    const rowY = y + rowIndex * rowHeight;
    if (rowIndex > 0) rule(d, LEFT, rowY, LEFT + WIDTH, RULE, 0.45);
    for (const field of row) {
      const x = LEFT + field.start * colW;
      const w = field.span * colW;
      if (field.start > 0) {
        d.doc.save().moveTo(x, rowY).lineTo(x, rowY + rowHeight).lineWidth(0.45).stroke(RULE).restore();
      }
      const labelH = Math.min(9, rowHeight * 0.38);
      box(d, x + 0.25, rowY + 0.25, w - 0.5, labelH, { fill: SOFT, stroke: null as any });
      text(d, x + 3, rowY + 2, field.label.toUpperCase(), {
        size: labelSize,
        font: "semibold",
        color: MUTED,
        width: w - 6,
        height: labelH - 1,
        ellipsis: true,
        lineBreak: false,
        characterSpacing: 0.12,
      });
      if (field.value) {
        text(d, x + 3, rowY + labelH + 2.2, field.value, {
          size: valueSize,
          font: "semibold",
          color: INK,
          width: w - 6,
          height: rowHeight - labelH - 4,
          ellipsis: true,
          lineGap: 0.4,
        });
      }
    }
  });
  return y + totalH;
}

function drawParagraphField(
  d: ReportDoc,
  y: number,
  label: string,
  value: string,
  options: { height?: number; valueSize?: number } = {}
): number {
  const h = options.height ?? 24;
  const labelH = 9;
  box(d, LEFT, y, WIDTH, h, { stroke: RULE, lineWidth: 0.5 });
  box(d, LEFT + 0.25, y + 0.25, WIDTH - 0.5, labelH, { fill: SOFT, stroke: null as any });
  text(d, LEFT + 3, y + 2, label.toUpperCase(), {
    size: 4.65,
    font: "semibold",
    color: MUTED,
    width: WIDTH - 6,
    lineBreak: false,
    characterSpacing: 0.12,
  });
  if (value) {
    text(d, LEFT + 3, y + labelH + 2.2, value, {
      size: options.valueSize ?? 6.4,
      font: "medium",
      color: INK,
      width: WIDTH - 6,
      height: h - labelH - 4,
      ellipsis: true,
      lineGap: 0.5,
    });
  }
  return y + h;
}

function field(label: string, value: string, span?: number): FieldSpec {
  return { label, value, span };
}

/** Combine a result with its tracking status ("Negative · Result recorded"). */
function joined(...parts: string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" · ");
}

/* ---------------------------------- pages --------------------------------- */

function drawPageOne(d: ReportDoc, data: RchReportData): void {
  const { a, b, c, e, f } = data.card;
  let y = BODY_TOP + 2;

  y = sectionBar(d, y, "A", "TAARIFA BINAFSI ZA MAMA", "MOTHER'S PERSONAL INFORMATION");
  y = drawFieldGrid(
    d,
    y,
    [
      field("Namba ya uandikishaji / ANC No.", a.ancNumber, 1),
      field("Jina la mama / Full name", a.fullName, 2),
      field("Tarehe ya kuzaliwa / Date of birth", a.dateOfBirth),
      field("Umri / Age", a.age),
      field("Simu / Phone", a.phone),
      field("Mkoa / Region", a.region),
      field("Wilaya / District", a.district),
      field("Kata / Ward", a.ward),
      field("Kijiji / Mtaa / Village", a.village),
      field("Anuani ya makazi / Residential address", a.residentialAddress),
      field("Elimu / Education", a.education),
      field("Kazi / Occupation", a.occupation),
      field("Hali ya ndoa / Marital status", a.maritalStatus),
      field("Jina la mume/mwenzi / Partner", a.partnerName),
      field("Simu ya mwenzi / Partner phone", a.partnerPhone),
      field("Kliniki / Facility", a.clinicFacility, 3),
    ],
    3,
    { rowHeight: 26, valueSize: 6.7 }
  );
  y += 6;

  y = sectionBar(d, y, "B", "HABARI KUHUSU UZAZI ULIOTANGULIA", "PREGNANCY HISTORY");
  y = drawFieldGrid(
    d,
    y,
    [
      field("Mimba ya ngapi / Gravida (G)", b.gravida),
      field("Amezaa mara ngapi / Para (P)", b.para),
      field("Mimba zilizoharibika / Abortions (A)", b.abortions),
      field("Watoto walio hai / Living children", b.livingChildren),
      field("Historia ya kuzaliwa mtoto mfu / Stillbirth", b.stillbirthHistory),
      field("Upasuaji wa awali / Previous C-section", b.previousCSection),
      field("Tarehe ya kujifungua / Last delivery", b.lastDeliveryDate),
      field("Hedhi ya mwisho / LMP", b.lmp),
      field("Matatizo ya awali / Previous complications", b.previousComplications, 2),
      field("Tarehe ya kujifungua / EDD", b.edd, 2),
    ],
    4,
    { rowHeight: 26, valueSize: 6.5 }
  );
  y += 6;

  y = sectionBar(d, y, "C", "MIMBA YA SASA", "CURRENT PREGNANCY INFORMATION");
  y = drawFieldGrid(
    d,
    y,
    [
      field("Uthibitisho wa mimba / Confirmation", c.pregnancyConfirmation),
      field("Umri wa mimba (wiki) / Gestational age", c.gestationalAgeWeeks),
      field("Trimester / Trimester", c.trimester),
      field("EDD / Expected delivery date", c.edd),
      field("Aina ya mimba / Pregnancy type", c.pregnancyType),
      field("Kimo cha mimba / Fundal height", c.fundalHeight),
      field("Mapigo ya moyo wa mtoto / Fetal heartbeat", c.fetalHeartbeat),
      field("Mtoto anacheza / Fetal movement", c.fetalMovement),
      field("Ultrasound / Scan findings", c.ultrasound, 3),
    ],
    3,
    { rowHeight: 25, valueSize: 6.6 }
  );
  y += 6;

  y = sectionBar(d, y, "E", "VIPIMO VYA MAABARA NA UCHUNGUZI", "LABORATORY TESTS & SCREENING");
  y = drawFieldGrid(
    d,
    y,
    [
      field("VVU / HIV (ushauri, idhini, matokeo)", joined(e.hiv, e.hivStatus)),
      field("Kaswende / Syphilis", joined(e.syphilis, e.syphilisStatus)),
      field("Hepatitis B / Hepatitis B", joined(e.hepatitisB, e.hepatitisBStatus)),
      field("Kundi la damu / Blood group (ABO)", joined(e.bloodGroup, e.bloodGroupStatus)),
      field("Rh factor / Rhesus factor", e.rhesusFactor),
      field("Damu / Haemoglobin (Hb)", joined(e.haemoglobin, e.haemoglobinStatus)),
      field("Malaria RDT / Malaria RDT", joined(e.malariaRdt, e.malariaStatus)),
      field("Mkojo / Urinalysis", joined(e.urinalysis, e.urineStatus)),
      field("Sukari damu / Blood glucose", joined(e.bloodGlucose, e.bloodGlucoseStatus)),
      field("Ultrasound / Findings & GA", e.ultrasound),
    ],
    2,
    { rowHeight: 25, valueSize: 6.5 }
  );
  y += 6;

  y = sectionBar(d, y, "F", "DAWA NA HUDUMA ZA KINGA", "MEDICATION & PREVENTIVE SERVICES");
  y = drawFieldGrid(
    d,
    y,
    [
      field("Ferrous Sulphate / Iron", f.ironSupplements),
      field("Folic Acid / Folic acid", f.folicAcid),
      field("IPTp-SP / Malaria prevention", f.iptpSp),
      field("Chanjo ya Pepopunda / TT vaccination", f.ttVaccination),
      field("Chandarua / LLIN", f.llin),
      field("Calcium / Calcium", f.calcium),
      field("Dawa nyingine / Other medication", f.otherMedication),
    ],
    3,
    { rowHeight: 25, valueSize: 6.5 }
  );

  // Small authenticity note beneath the page-1 sections.
  const noteY = Math.min(y + 7, BODY_BOTTOM - 14);
  text(
    d,
    LEFT,
    noteY,
    "Vidokezo: Jaza au weka ( √ ) panapohusika. Kadi hii ni mali ya mama na inapaswa kuletwa kila mahudhurio ya kliniki.  ·  Note: Fill in or tick ( √ ) where applicable; bring this card to every ANC visit.",
    { size: 5.2, font: "medium", color: MUTED, width: WIDTH, lineGap: 0.3 }
  );
}

function visitColumnLabel(visit: RchCardVisit | undefined, slotNumber: number): string {
  if (!visit) return slotNumber === 6 ? "ANC 6+" : `ANC ${slotNumber}`;
  if (visit.number === 6) return "ANC 6+";
  if (visit.number > 6) return `ANC 6+ (${visit.number})`;
  return `ANC ${visit.number}`;
}

function drawAncGrid(d: ReportDoc, y: number, visits: RchCardVisit[], startIndex: number): number {
  const slots = 6;
  const labelW = 132;
  const colW = (WIDTH - labelW) / slots;
  const headerH = 24;
  const rows: Array<{ sw: string; en: string; key: keyof RchCardVisit; height: number }> = [
    { sw: "TAREHE YA MAHUDHURIO", en: "Visit date", key: "visitDate", height: 22 },
    { sw: "UMRI WA MIMBA (WIKI)", en: "Gestational age", key: "gestationalAgeWeeks", height: 20 },
    { sw: "UZITO (Kilo)", en: "Weight", key: "weightKg", height: 20 },
    { sw: "SHINIKIZO LA DAMU (mmHg)", en: "Blood pressure", key: "bloodPressure", height: 22 },
    { sw: "KIMO CHA MIMBA", en: "Fundal height", key: "fundalHeight", height: 20 },
    { sw: "MAPIGO YA MOYO WA MTOTO", en: "Fetal heartbeat", key: "fetalHeartbeat", height: 22 },
    { sw: "VIPIMO VYA MAABARA", en: "Laboratory results", key: "labResults", height: 28 },
    { sw: "DAWA / TIBA ILIYOTOLewa", en: "Medication given", key: "medicationGiven", height: 28 },
    { sw: "MAONI YA KLINIKI", en: "Clinical observations", key: "clinicalObservations", height: 32 },
    { sw: "JINA LA MHUDUMU", en: "Healthcare worker", key: "healthcareWorkerName", height: 22 },
    { sw: "SAINI YA MHUDUMU", en: "Signature", key: "healthcareWorkerSignature", height: 24 },
    { sw: "TAREHE YA KURUDI", en: "Next appointment", key: "nextAppointmentDate", height: 22 },
  ];
  const gridH = headerH + rows.reduce((sum, row) => sum + row.height, 0);

  // Outer frame and header.
  box(d, LEFT, y, WIDTH, headerH, { fill: NAVY, stroke: NAVY, lineWidth: 0.5 });
  text(d, LEFT + 4, y + 8, "KIPIMO / PARAMETER", {
    size: 5.6,
    font: "bold",
    color: WHITE,
    width: labelW - 8,
    align: "center",
    characterSpacing: 0.25,
  });
  for (let slot = 0; slot < slots; slot += 1) {
    const visit = visits[startIndex + slot];
    const x = LEFT + labelW + slot * colW;
    const active = Boolean(visit);
    box(d, x, y, colW, headerH, { fill: active ? TEAL : "#e8eff3", stroke: NAVY, lineWidth: 0.45 });
    text(d, x + 1.5, y + 5, visitColumnLabel(visit, startIndex + slot + 1), {
      size: 6.6,
      font: "bold",
      color: active ? WHITE : INK,
      width: colW - 3,
      align: "center",
      lineBreak: false,
    });
    text(d, x + 1.5, y + 14, active ? "IMEJAZWA / FILLED" : "Wazi / Blank", {
      size: 4.4,
      font: "semibold",
      color: active ? LIGHT_TEXT : MUTED,
      width: colW - 3,
      align: "center",
      lineBreak: false,
    });
  }

  // Data rows.
  let rowY = y + headerH;
  rows.forEach((row, rowIndex) => {
    const rowH = row.height;
    if (rowIndex % 2 === 1) {
      box(d, LEFT, rowY, WIDTH, rowH, { fill: SOFT_ALT, stroke: null as any });
    }
    box(d, LEFT, rowY, WIDTH, rowH, { stroke: RULE, lineWidth: 0.45 });
    box(d, LEFT, rowY, labelW, rowH, { fill: SOFT, stroke: RULE, lineWidth: 0.45 });
    text(d, LEFT + 4, rowY + 4, row.sw, {
      size: 5.05,
      font: "bold",
      color: NAVY,
      width: labelW - 8,
      lineBreak: false,
    });
    text(d, LEFT + 4, rowY + 11.5, row.en, {
      size: 4.65,
      font: "medium",
      color: MUTED,
      width: labelW - 8,
      lineBreak: false,
    });
    for (let slot = 0; slot < slots; slot += 1) {
      const visit = visits[startIndex + slot];
      const x = LEFT + labelW + slot * colW;
      d.doc.save().moveTo(x, rowY).lineTo(x, rowY + rowH).lineWidth(0.45).stroke(RULE).restore();
      const raw = visit ? visit[row.key] : "";
      const value = raw === undefined || raw === null ? "" : String(raw);
      if (value) {
        text(d, x + 2, rowY + 3.2, value, {
          size: row.key === "labResults" || row.key === "medicationGiven" || row.key === "clinicalObservations" ? 5.1 : 6.1,
          font: row.key === "healthcareWorkerSignature" ? "semibold" : "medium",
          color: INK,
          width: colW - 4,
          height: rowH - 5,
          ellipsis: true,
          lineGap: 0.2,
        });
      }
    }
    rowY += rowH;
  });

  box(d, LEFT, y, WIDTH, gridH, { stroke: NAVY, lineWidth: 0.7 });
  return y + gridH;
}

function drawDangerSigns(d: ReportDoc, y: number, i: RchCardData["i"]): number {
  const items: Array<{ sw: string; en: string; checked: boolean }> = [
    { sw: "Kutoka damu ukeni", en: "Vaginal bleeding", checked: i.vaginalBleeding },
    { sw: "Kichwa kuuma sana / kuona vibaya", en: "Severe headache / blurred vision", checked: i.headacheVision },
    { sw: "Kufunga (convulsions)", en: "Convulsions", checked: i.convulsions },
    { sw: "Maumivu makali ya tumbo", en: "Severe abdominal pain", checked: i.abdominalPain },
    { sw: "Homa", en: "Fever", checked: i.fever },
    { sw: "Kushindwa kupumua vizuri", en: "Difficulty breathing", checked: i.breathing },
    { sw: "Mtoto kuchangamka kidogo au kutokuchangamka", en: "Reduced / absent fetal movement", checked: i.fetalMovement },
    { sw: "Maji kuvuja kabla ya uchungu", en: "Fluid leaking before labour", checked: i.fluidLeak },
  ];
  const colW = WIDTH / 2;
  const rowH = 18;
  const rows = Math.ceil(items.length / 2);
  const gridH = rows * rowH;
  box(d, LEFT, y, WIDTH, gridH, { stroke: RULE, lineWidth: 0.5 });
  items.forEach((item, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = LEFT + col * colW;
    const itemY = y + row * rowH;
    if (col === 1) {
      d.doc.save().moveTo(x, itemY).lineTo(x, itemY + rowH).lineWidth(0.45).stroke(RULE).restore();
    }
    if (row > 0) rule(d, x, itemY, x + colW, RULE, 0.45);
    const cb = 8;
    box(d, x + 4, itemY + 4.5, cb, cb, { fill: WHITE, stroke: NAVY, lineWidth: 0.6 });
    if (item.checked) checkMark(d, x + 4, itemY + 4.5, cb);
    text(d, x + 16, itemY + 2.8, item.sw, {
      size: 5.7,
      font: "semibold",
      color: INK,
      width: colW - 20,
      lineBreak: false,
      ellipsis: true,
    });
    text(d, x + 16, itemY + 9.8, item.en, {
      size: 4.8,
      font: "medium",
      color: MUTED,
      width: colW - 20,
      lineBreak: false,
      ellipsis: true,
    });
  });
  let cursor = y + gridH + 3;
  cursor = drawParagraphField(d, cursor, "Maelezo ya elimu ya afya / Health education notes", i.notes, { height: 24 });
  return cursor;
}

function drawPageTwo(d: ReportDoc, data: RchReportData): void {
  const { d: exam, h, i } = data.card;
  let y = BODY_TOP + 2;

  y = sectionBar(d, y, "D", "UCHUNGU WA MWILI", "MEDICAL EXAMINATION");
  y = drawFieldGrid(
    d,
    y,
    [
      field("Shinikizo la damu / Blood pressure", exam.bloodPressure),
      field("Uzito (kg) / Weight", exam.weightKg),
      field("Kimo (cm) / Height", exam.heightCm),
      field("BMI / Body mass index", exam.bmi),
      field("Joto la mwili (°C) / Temperature", exam.temperature),
      field("Mapigo ya moyo (bpm) / Pulse", exam.pulse),
      field("MUAC (cm) / MUAC", exam.muac),
      field("Haemoglobin (Hb) / Haemoglobin", exam.haemoglobin),
      field("Mkojo / Urine examination", exam.urineExam),
      field("Kuvimba / Oedema", exam.oedema),
      field("Tumbo / Abdominal examination", exam.abdominalExam, 3),
    ],
    3,
    { rowHeight: 25, valueSize: 6.6 }
  );
  y = drawParagraphField(
    d,
    y,
    "Matokeo ya jumla ya uchunguzi / General clinical findings",
    exam.generalFindings,
    { height: 26 }
  );
  y += 6;

  y = sectionBar(d, y, "G", "MAHUDHURIO YA KLINIKI YA WAJA WAZITO (ANC 1–6+)", "ANTENATAL VISIT ATTENDANCE RECORD");
  y = drawAncGrid(d, y, data.visits, 0);
  y += 6;

  y = sectionBar(d, y, "H", "MAANDALIZI YA KUJIFUNGUA NA MPANGO WA KUJIFUNGUA", "BIRTH PREPAREDNESS & DELIVERY PLANNING");
  y = drawFieldGrid(
    d,
    y,
    [
      field("Tarehe ya kujifungua / EDD", h.edd),
      field("Kituo kinachopendelewa / Preferred delivery facility", h.preferredDeliveryFacility),
      field("Usafiri uliopangwa / Planned transport", h.plannedTransport),
      field("Mawasiliano ya dharura / Emergency contact", h.emergencyContact),
      field("Mtu atakayeandamana na mama / Accompanying person", h.accompanyingPerson),
      field("Kituo cha rufaa / Referral facility", h.referralFacility),
      field("Vifaa muhimu vya kujifungua / Essential delivery supplies", h.essentialDeliverySupplies, 3),
    ],
    3,
    { rowHeight: 25, valueSize: 6.5 }
  );
  y += 6;

  y = sectionBar(d, y, "I", "ELIMU YA AFYA NA DALILI ZA HATARI", "HEALTH EDUCATION & DANGER SIGNS");
  drawDangerSigns(d, y, i);
}

function drawPageThree(d: ReportDoc, data: RchReportData): void {
  const { j, k } = data.card;
  let y = BODY_TOP + 2;

  y = sectionBar(d, y, "J", "TATHMINI YA KLINIKI NA MPANGO", "CLINICAL ASSESSMENT & PLAN");
  y = drawFieldGrid(
    d,
    y,
    [
      field("Tathmini ya daktari / Doctor's assessment", j.assessment, 3),
      field("Ushauri na elimu ya afya / Advice & health education", j.advice, 3),
      field("Rufaa inahitajika? / Referral required", j.referralRequired),
      field("Tarehe ya ANC ijayo / Next ANC visit", j.nextAncDate),
      field("Maelezo ya rufaa / Referral details", j.referralDetails, 3),
    ],
    3,
    { rowHeight: 36, valueSize: 6.6 }
  );
  y += 8;

  y = sectionBar(d, y, "K", "UTHIBITISHO WA MHUDUMU WA AFYA", "HEALTHCARE WORKER CONFIRMATION");
  y = drawFieldGrid(
    d,
    y,
    [
      field("Daktari / mkunga / Doctor / midwife", k.workerName),
      field("Namba ya usajili / Registration number", k.registrationNumber),
    ],
    2,
    { rowHeight: 28, valueSize: 6.6 }
  );
  y += 6;
  drawParagraphField(d, y, "Maelezo ya kliniki / Clinical notes", k.clinicalNotes, { height: 60 });
}

function drawContinuationPage(d: ReportDoc, data: RchReportData, batchIndex: number, startIndex: number): void {
  let y = BODY_TOP + 2;
  y = sectionBar(
    d,
    y,
    "G",
    `MAHUDHURIO YA KLINIKI (ENDELEA ${batchIndex}) — ANC 6+`,
    "ANTENATAL VISIT RECORD — CONTINUED"
  );
  y = drawAncGrid(d, y, data.visits, startIndex);
  y += 10;

  // Facility stamp / provider sign-off area.
  const stampW = (WIDTH - 10) / 2;
  const stampH = 74;
  box(d, LEFT, y, stampW, stampH, { stroke: RULE, lineWidth: 0.5 });
  text(d, LEFT + 4, y + 4, "MUHURI WA KLINIKI / FACILITY STAMP", {
    size: 5.4,
    font: "bold",
    color: NAVY,
  });
  box(d, LEFT + stampW + 10, y, stampW, stampH, { stroke: RULE, lineWidth: 0.5 });
  text(d, LEFT + stampW + 14, y + 4, "SAINI NA CHEO CHA MHUDUMU / PROVIDER SIGNATURE & DESIGNATION", {
    size: 5.4,
    font: "bold",
    color: NAVY,
  });
  y += stampH + 8;
  drawParagraphField(
    d,
    y,
    "Maelezo ya ziada / Additional clinical notes",
    data.request.notes || "",
    { height: 42 }
  );
}

/* --------------------------------- exports -------------------------------- */

export function rch4Chrome(data: RchReportData): ReportChrome {
  return {
    title: RCH4_CARD_TITLE,
    subtitle: `Wizara ya Afya — Zanzibar · ${data.card.a.fullName || data.patient.name}`,
    periodLine: `ANC No: ${data.card.a.ancNumber || "—"} · ${data.request.reference}`,
    rightLine: data.card.a.clinicFacility || data.request.preferredClinic || "MCH Clinic",
    footerNote: "Kadi hii haiuzwi · Auto-filled from the MediBook Zanzibar MCH Clinic record",
  };
}

export async function renderRch4Card(data: RchReportData, generatedAt: Date = new Date()): Promise<Buffer> {
  const chrome = rch4Chrome(data);
  const doc = new ReportDoc(chrome, generatedAt);
  doc.doc.info.Title = `${RCH4_CARD_TITLE} — ${data.card.a.fullName || data.patient.name}`;
  doc.doc.info.Author = "Wizara ya Afya — Zanzibar · MediBook Zanzibar";
  doc.doc.info.Subject = `RCH4 antenatal card · ${data.request.reference}`;
  doc.doc.info.Creator = "MediBook Zanzibar MCH Clinic";

  drawPageOne(doc, data);
  doc.addPage();
  drawPageTwo(doc, data);
  doc.addPage();
  drawPageThree(doc, data);

  const totalVisits = data.visits.length;
  let startIndex = 6;
  let batchIndex = 1;
  while (startIndex < totalVisits) {
    doc.addPage();
    drawContinuationPage(doc, data, batchIndex, startIndex);
    startIndex += 6;
    batchIndex += 1;
  }

  return await doc.finish((target, pageIndex, pageCount) => {
    const original = target.doc.page.margins;
    // Replace margins while stamping so header/footer text may sit inside the
    // reserved bands without PDFKit inserting a page.
    target.doc.page.margins = { top: 0, bottom: 0, left: original.left, right: original.right };
    drawOfficialHeader(target, data);
    drawOfficialFooter(target, data, pageIndex, pageCount);
    target.doc.page.margins = original;
  });
}

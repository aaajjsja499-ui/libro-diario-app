const enc = new TextEncoder();
const xml = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export function letraColumna(i) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
  return s;
}
export function fechaSerial(f) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f ?? ""));
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(ms)) return null;
  return Math.round((ms - Date.UTC(1899, 11, 30)) / 864e5);
}
const nombreHoja = (t) => String(t).replace(/[:\\/?*[\]]/g, " ").slice(0, 31) || "Hoja";
const ESTILO = { texto: 0, numero: 2, fecha: 3, entero: 6 };
const ESTILO_TOTAL = { numero: 5, entero: 7 };
function celda(ref, valor, tipo) {
  if (valor === null || valor === void 0 || valor === "") return "";
  if (tipo === "fecha") {
    const n = fechaSerial(valor);
    return n === null ? `<c r="${ref}" t="inlineStr"><is><t>${xml(valor)}</t></is></c>` : `<c r="${ref}" s="3"><v>${n}</v></c>`;
  }
  if (tipo === "numero" || tipo === "entero") {
    const n = Number(valor);
    if (!Number.isFinite(n)) return `<c r="${ref}" t="inlineStr"><is><t>${xml(valor)}</t></is></c>`;
    return `<c r="${ref}" s="${ESTILO[tipo]}"><v>${n}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(valor)}</t></is></c>`;
}
export function calcularTotal(hoja, t) {
  const n = hoja.filas.length;
  const L = letraColumna(t.col);
  const rango = `${L}2:${L}${n + 1}`;
  const num = (v) => v === null || v === void 0 || v === "" || !Number.isFinite(Number(v)) ? 0 : Number(v);
  if (t.tipo === "sumasi") {
    const C = letraColumna(t.colCriterio);
    const valor = hoja.filas.reduce((s, f) => s + (String(f[t.colCriterio] ?? "") !== t.distintoDe ? num(f[t.col]) : 0), 0);
    const crit = String(t.distintoDe).replace(/"/g, '""');
    return { formula: `SUMIFS(${rango},${C}2:${C}${n + 1},"<>${crit}")`, valor };
  }
  return { formula: `SUM(${rango})`, valor: hoja.filas.reduce((s, f) => s + num(f[t.col]), 0) };
}
function hojaXml(hoja) {
  const cols = hoja.columnas;
  const ultima = letraColumna(cols.length - 1);
  const n = hoja.filas.length;
  const filas = [];
  filas.push(`<row r="1">${cols.map((c, i) => `<c r="${letraColumna(i)}1" s="1" t="inlineStr"><is><t>${xml(c.titulo)}</t></is></c>`).join("")}</row>`);
  hoja.filas.forEach((f, k) => {
    const r = k + 2;
    filas.push(`<row r="${r}">${cols.map((c, i) => celda(`${letraColumna(i)}${r}`, f[i], c.tipo)).join("")}</row>`);
  });
  if (n && hoja.totales?.length) {
    const r = n + 3;
    const porCol = new Map(hoja.totales.map((t) => [t.col, t]));
    const celdas = cols.map((c, i) => {
      const ref = `${letraColumna(i)}${r}`;
      const t = porCol.get(i);
      if (t) {
        const { formula, valor } = calcularTotal(hoja, t);
        return `<c r="${ref}" s="${ESTILO_TOTAL[c.tipo] ?? 5}"><f>${xml(formula)}</f><v>${valor}</v></c>`;
      }
      if (i === 0) return `<c r="${ref}" s="4" t="inlineStr"><is><t>${xml(hoja.textoTotal ?? "Total")}</t></is></c>`;
      return "";
    }).join("");
    filas.push(`<row r="${r}">${celdas}</row>`);
  }
  const anchos = cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho ?? 14}" customWidth="1"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${anchos}</cols><sheetData>${filas.join("")}</sheetData><autoFilter ref="A1:${ultima}${Math.max(n + 1, 1)}"/></worksheet>`;
}
const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7ECEF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="1" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
let TABLA_CRC = null;
export function crc32(bytes) {
  if (!TABLA_CRC) {
    TABLA_CRC = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c2 = i;
      for (let k = 0; k < 8; k++) c2 = c2 & 1 ? 3988292384 ^ c2 >>> 1 : c2 >>> 1;
      TABLA_CRC[i] = c2 >>> 0;
    }
  }
  let c = 4294967295;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
}
export function zipSinComprimir(archivos, fecha = /* @__PURE__ */ new Date()) {
  const dosHora = fecha.getHours() << 11 | fecha.getMinutes() << 5 | Math.floor(fecha.getSeconds() / 2);
  const dosFecha = Math.max(fecha.getFullYear(), 1980) - 1980 << 9 | fecha.getMonth() + 1 << 5 | fecha.getDate();
  const partes = [];
  const central = [];
  let offset = 0;
  for (const { nombre, datos } of archivos) {
    const nom = enc.encode(nombre);
    const d = typeof datos === "string" ? enc.encode(datos) : datos;
    const crc = crc32(d);
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 67324752, true);
    loc.setUint16(4, 20, true);
    loc.setUint16(6, 2048, true);
    loc.setUint16(8, 0, true);
    loc.setUint16(10, dosHora, true);
    loc.setUint16(12, dosFecha, true);
    loc.setUint32(14, crc, true);
    loc.setUint32(18, d.length, true);
    loc.setUint32(22, d.length, true);
    loc.setUint16(26, nom.length, true);
    loc.setUint16(28, 0, true);
    partes.push(new Uint8Array(loc.buffer), nom, d);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 33639248, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 2048, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosHora, true);
    cen.setUint16(14, dosFecha, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, d.length, true);
    cen.setUint32(24, d.length, true);
    cen.setUint16(28, nom.length, true);
    cen.setUint16(30, 0, true);
    cen.setUint16(32, 0, true);
    cen.setUint16(34, 0, true);
    cen.setUint16(36, 0, true);
    cen.setUint32(38, 0, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nom);
    offset += 30 + nom.length + d.length;
  }
  const tamCentral = central.reduce((s, p2) => s + p2.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 101010256, true);
  fin.setUint16(4, 0, true);
  fin.setUint16(6, 0, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true);
  fin.setUint32(16, offset, true);
  fin.setUint16(20, 0, true);
  const todo = [...partes, ...central, new Uint8Array(fin.buffer)];
  const out = new Uint8Array(todo.reduce((s, p2) => s + p2.length, 0));
  let p = 0;
  for (const t of todo) {
    out.set(t, p);
    p += t.length;
  }
  return out;
}
export function libroXlsx(hojas, { titulo = "", autor = "", fecha = /* @__PURE__ */ new Date() } = {}) {
  if (!hojas.length) throw new Error("Un libro de Excel necesita al menos una hoja.");
  const nombres = [];
  for (const h of hojas) {
    let nom = nombreHoja(h.nombre), k = 2;
    while (nombres.includes(nom)) nom = `${nombreHoja(h.nombre).slice(0, 28)} ${k++}`;
    nombres.push(nom);
  }
  const iso = fecha.toISOString().replace(/\.\d{3}Z$/, "Z");
  const filtros = hojas.map((h, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xml(nombres[i].replace(/'/g, "''"))}'!$A$1:$${letraColumna(h.columnas.length - 1)}$${Math.max(h.filas.length + 1, 1)}</definedName>`).join("");
  const archivos = [
    { nombre: "[Content_Types].xml", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { nombre: "_rels/.rels", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { nombre: "docProps/core.xml", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(titulo)}</dc:title><dc:creator>${xml(autor)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created></cp:coreProperties>` },
    { nombre: "xl/workbook.xml", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${nombres.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><definedNames>${filtros}</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { nombre: "xl/_rels/workbook.xml.rels", datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { nombre: "xl/styles.xml", datos: ESTILOS },
    ...hojas.map((h, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, datos: hojaXml(h) }))
  ];
  return zipSinComprimir(archivos, fecha);
}

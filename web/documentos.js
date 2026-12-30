const FORMAS = { efectivo: "Efectivo", transferencia: "Transferencia", deposito: "Depósito", giro: "Giro" };
const FRECUENCIAS = { mensual: "mensual", quincenal: "quincenal", semanal: "semanal", diaria: "diaria" };
export const gs = (n) => `Gs. ${Number(n ?? 0).toLocaleString("es-PY", { maximumFractionDigits: 0 })}`;
export const fechaDoc = (f) => f ? String(f).slice(0, 10).split("-").reverse().join("/") : "-";
const pctDoc = (x, dec = 2) => x === null || x === void 0 ? "-" : `${(Number(x) * 100).toLocaleString("es-PY", { minimumFractionDigits: 0, maximumFractionDigits: dec })}%`;
const textoDomicilio = (c) => [c?.direccion, c?.barrio, c?.ciudad].filter((x) => x && String(x).trim()).join(", ") || "-";
export const nombreArchivo = (base, persona) => `${base}-${String(persona ?? "cliente").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "cliente"}.pdf`;
export function lineasRecibo(d) {
  const filas = [];
  filas.push(["titulo", d.negocio || "FinPrest"]);
  filas.push(["subtitulo", "RECIBO DE PAGO"]);
  if (d.anulado) filas.push(["anulado", "ANULADO: este pago se devolvió"]);
  filas.push(["par", "Recibo N°", d.numero]);
  filas.push(["par", "Fecha del pago", fechaDoc(d.fecha_pago)]);
  if (d.registrado_en) filas.push(["par", "Registrado", `${fechaDoc(d.registrado_en)} ${String(d.registrado_en).slice(11, 16)}`]);
  filas.push(["raya"]);
  filas.push(["par", "Cliente", d.cliente?.nombre ?? "-"]);
  if (d.cliente?.carpeta) filas.push(["par", "Carpeta", d.cliente.carpeta]);
  filas.push(["par", "Préstamo", `${d.prestamo?.referencia ?? "-"}, ${gs(d.prestamo?.monto)}`]);
  if (d.prestamo?.entregado_el) filas.push(["par", "Entregado el", fechaDoc(d.prestamo.entregado_el)]);
  filas.push(["raya"]);
  if (Number(d.descuento) > 0) {
    filas.push(["par", "Se debía", gs(Number(d.total) + Number(d.descuento))]);
    filas.push(["par", "Descuento por cancelación", `- ${gs(d.descuento)}`]);
  }
  filas.push(["grande", "Recibimos", gs(d.total)]);
  filas.push(["par", "Forma de pago", FORMAS[d.forma] ?? "Sin dato"]);
  for (const c of d.cubre ?? []) {
    filas.push(["par", `Cuota ${c.cuota} de ${c.de}`, c.completa ? "pagada" : `pago parcial`]);
  }
  if (d.modo === "frances" && d.pagado_hasta) filas.push(["par", "Pagado hasta", fechaDoc(d.pagado_hasta)]);
  filas.push(["raya"]);
  if (d.anulado) {
    filas.push(["nota", "Este recibo quedó sin efecto porque el pago se devolvió."]);
  } else if (d.cerrado) {
    filas.push(["destacado", "Préstamo pagado por completo."]);
  } else {
    filas.push(["par", d.saldo_es === "capital" ? "Saldo de capital" : "Queda por pagar", gs(d.saldo)]);
    if (Number(d.mora_pendiente) > 0) filas.push(["par", "Incluye mora pendiente", gs(d.mora_pendiente)]);
    if (d.proxima) {
      filas.push(["par", "Próxima cuota", `${fechaDoc(d.proxima.vence)}, ${gs(d.proxima.monto)}`]);
    }
  }
  filas.push(["raya"]);
  if (d.registro) filas.push(["par", "Registró", d.registro]);
  filas.push(["pie", "No es factura. Comprobante interno del pago."]);
  return filas;
}
export function pdfRecibo(JsPDF, d) {
  return pdfTicket80(JsPDF, lineasRecibo(d), `Recibo ${d.numero ?? ""}`);
}
const T80 = { W: 80, M: 5 };
function pasoT80(f, doc) {
  const ANCHO = T80.W - 2 * T80.M;
  const [tipo] = f;
  if (tipo === "titulo") {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    return 6 * doc.splitTextToSize(f[1], ANCHO).length;
  }
  if (tipo === "subtitulo") return 6;
  if (tipo === "anulado") return 8;
  if (tipo === "raya") return 4;
  if (tipo === "grande") return 9;
  if (tipo === "destacado") return 6;
  if (tipo === "cuota") return f[3] ? 8 : 4.6;
  if (tipo === "nota" || tipo === "pie") {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    return 4 * doc.splitTextToSize(f[1], ANCHO).length + 1;
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  return 4.6 * Math.max(1, doc.splitTextToSize(String(f[2] ?? ""), ANCHO * 0.55).length);
}
function altoT80(medir, filas) {
  let alto = T80.M + 4;
  for (const f of filas) alto += pasoT80(f, medir);
  return Math.max(alto + T80.M, 90);
}
function dibujarT80(doc, filas) {
  const { W, M } = T80, ANCHO = W - 2 * M;
  let y = M + 4;
  for (const f of filas) {
    const [tipo, a, b] = f;
    const h = pasoT80(f, doc);
    if (tipo === "titulo") {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(doc.splitTextToSize(a, ANCHO), W / 2, y, { align: "center" });
    } else if (tipo === "subtitulo") {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(a, W / 2, y, { align: "center" });
    } else if (tipo === "anulado") {
      doc.setTextColor(180, 0, 0);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(a, W / 2, y + 1, { align: "center" });
      doc.setTextColor(0, 0, 0);
    } else if (tipo === "raya") {
      doc.setDrawColor(150);
      doc.setLineDashPattern([1, 1], 0);
      doc.line(M, y - 1.5, W - M, y - 1.5);
      doc.setLineDashPattern([], 0);
    } else if (tipo === "grande") {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(a, M, y + 1);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text(b, W - M, y + 2, { align: "right" });
    } else if (tipo === "cuota") {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(String(a), M, y);
      doc.setFont("helvetica", "bold");
      doc.text(String(b), W - M, y, { align: "right" });
      if (f[3]) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8);
        doc.text(String(f[3]), M + 2, y + 3.6);
      }
    } else if (tipo === "destacado") {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(a, W / 2, y, { align: "center" });
    } else if (tipo === "nota" || tipo === "pie") {
      doc.setFont("helvetica", tipo === "pie" ? "italic" : "normal");
      doc.setFontSize(8);
      doc.text(doc.splitTextToSize(a, ANCHO), W / 2, y, { align: "center" });
    } else {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(String(a), M, y);
      doc.setFont("helvetica", "bold");
      doc.text(doc.splitTextToSize(String(b ?? ""), ANCHO * 0.55), W - M, y, { align: "right" });
    }
    y += h;
  }
  return doc;
}
function pdfTicket80(JsPDF, filas, tituloDoc) {
  const alto = altoT80(new JsPDF({ unit: "mm", format: [T80.W, 400] }), filas);
  const doc = new JsPDF({ unit: "mm", format: [T80.W, alto] });
  doc.setProperties({ title: tituloDoc, creator: "FinPrest" });
  return dibujarT80(doc, filas);
}
const PX_MM = 8;
function lienzoT80(ctx) {
  let estilo = "normal", tam = 9, color = "#000";
  const fuente = () => {
    ctx.font = `${estilo === "normal" ? "" : `${estilo} `}${(tam * 0.3528 * PX_MM).toFixed(2)}px Helvetica, Arial, sans-serif`;
  };
  const ancho = (t) => {
    fuente();
    return ctx.measureText(t).width / PX_MM;
  };
  const l = {
    setFont: (_f, st) => {
      estilo = st || "normal";
    },
    setFontSize: (n) => {
      tam = n;
    },
    setTextColor: (r, g, b) => {
      color = g === void 0 ? `rgb(${r},${r},${r})` : `rgb(${r},${g},${b})`;
    },
    setDrawColor: () => {
    },
    setLineDashPattern: (d) => {
      ctx.setLineDash((d ?? []).map((x) => x * PX_MM));
    },
    line: (x1, y1, x2, y2) => {
      ctx.strokeStyle = "#969696";
      ctx.lineWidth = 0.2 * PX_MM;
      ctx.beginPath();
      ctx.moveTo(x1 * PX_MM, y1 * PX_MM);
      ctx.lineTo(x2 * PX_MM, y2 * PX_MM);
      ctx.stroke();
    },
    splitTextToSize: (t, w) => {
      const lineas = [];
      let actual = "";
      for (const palabra of String(t).split(/\s+/).filter(Boolean)) {
        const prueba = actual ? `${actual} ${palabra}` : palabra;
        if (actual && ancho(prueba) > w) {
          lineas.push(actual);
          actual = palabra;
        } else actual = prueba;
      }
      lineas.push(actual);
      return lineas;
    },
    text: (t, x, y, o) => {
      fuente();
      ctx.fillStyle = color;
      ctx.textAlign = o?.align ?? "left";
      ctx.textBaseline = "alphabetic";
      const lineas = Array.isArray(t) ? t : [t];
      lineas.forEach((s, i) => ctx.fillText(String(s), x * PX_MM, (y + i * tam * 0.3528 * 1.15) * PX_MM));
    }
  };
  return l;
}
export function imagenT80(crearCanvas, filas) {
  const canvas = crearCanvas();
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return Promise.reject(new Error("Este teléfono no pudo armar la imagen."));
  const alto = altoT80(lienzoT80(ctx), filas);
  canvas.width = T80.W * PX_MM;
  canvas.height = Math.ceil(alto * PX_MM);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  dibujarT80(lienzoT80(ctx), filas);
  return new Promise((ok, mal) => canvas.toBlob((b) => b ? ok(b) : mal(new Error("Este teléfono no pudo armar la imagen.")), "image/jpeg", 0.92));
}
const PLURAL_FREC = { mensual: "mensuales", quincenal: "quincenales", semanal: "semanales", diaria: "diarias" };
export function textoPlan(d) {
  const n = Number(d.cuotas);
  if (n === 1) return "Un solo pago";
  if (!n) return "-";
  const f = PLURAL_FREC[d.frecuencia];
  return f ? `${n} cuotas ${f}` : `${n} cuotas`;
}
export function lineasTicket(d) {
  const filas = [];
  const unSolo = Number(d.cuotas) === 1;
  filas.push(["titulo", d.negocio || "FinPrest"]);
  filas.push(["subtitulo", "Ticket de operaciones"]);
  filas.push(["par", "Operación", d.referencia ?? "-"]);
  if (d.emitido) filas.push(["par", "Emitido", `${fechaDoc(d.emitido)} ${String(d.emitido).slice(11, 16)}`]);
  filas.push(["raya"]);
  filas.push(["par", "Cliente", d.cliente?.nombre ?? "-"]);
  filas.push(["raya"]);
  filas.push(["grande", "Monto prestado", gs(d.monto)]);
  if (d.entregado_el) filas.push(["par", "Entregado el", fechaDoc(d.entregado_el)]);
  if (d.forma_entrega) filas.push(["par", "Forma de entrega", FORMAS[d.forma_entrega] ?? d.forma_entrega]);
  filas.push(["par", "Forma de pago", textoPlan(d)]);
  filas.push(["raya"]);
  if (d.cerrado) {
    filas.push(["destacado", "Préstamo pagado por completo."]);
  } else if (d.frances_con_pagos) {
    filas.push(["par", "Saldo de capital", gs(d.saldo_capital)]);
    if (d.proxima) filas.push(["par", "Próxima cuota", `${fechaDoc(d.proxima.vence)}, ${gs(d.proxima.monto)}`]);
    const resto = (d.fechas_restantes ?? []).filter((c) => !d.proxima || c.vence !== String(d.proxima.vence).slice(0, 10));
    if (resto.length) {
      filas.push(["nota", "Las cuotas siguientes se calculan según el día en que se pague. Vencen:"]);
      for (const c of resto) filas.push(["par", `Cuota ${c.cuota}`, fechaDoc(c.vence)]);
    }
  } else {
    const pend = d.pendientes ?? [];
    filas.push(["destacado", unSolo ? "A PAGAR" : pend.length === 1 ? "CUOTA QUE FALTA" : "CUOTAS A PAGAR"]);
    for (const c of pend) {
      const marca = c.vencida ? c.parcial ? "vencida, falta esta parte" : "vencida" : c.parcial ? "falta esta parte" : "";
      filas.push(["cuota", unSolo ? `Hasta el ${fechaDoc(c.vence)}` : `Cuota ${c.cuota}, ${fechaDoc(c.vence)}`, gs(c.monto), marca]);
    }
    if (Number(d.mora_pendiente) > 0) filas.push(["par", "Mora pendiente", gs(d.mora_pendiente)]);
    if (pend.length > 1 || Number(d.mora_pendiente) > 0) filas.push(["grande", "Total a pagar", gs(d.total_pendiente)]);
  }
  filas.push(["raya"]);
  filas.push(["pie", "No es una factura, solo detalles de su operación"]);
  return filas;
}
export function pdfTicketPrestamo(JsPDF, d) {
  return pdfTicket80(JsPDF, lineasTicket(d), `Ticket ${d.referencia ?? ""}`);
}
export function imagenTicketPrestamo(crearCanvas, d) {
  return imagenT80(crearCanvas, lineasTicket(d));
}
export function textosContrato(d) {
  const c = d.cliente ?? {};
  const frec = FRECUENCIAS[d.frecuencia] ?? d.frecuencia ?? "";
  const mora = d.mora ?? {};
  const textoMora = mora.cobra && mora.tasa_mensual != null ? `Si una cuota no se paga en su fecha, pasados ${mora.dias_gracia ?? 0} días de gracia se aplica un recargo por mora de ${pctDoc(mora.tasa_mensual)} mensual sobre lo vencido` + (Number(mora.punitorio_pct) > 0 ? `, más un interés punitorio del ${Number(mora.punitorio_pct).toLocaleString("es-PY")}% de ese recargo` : "") + ", según las reglas de mora vigentes del negocio." : "Hoy el negocio no cobra recargo por mora.";
  return {
    titulo: "CONTRATO DE PRÉSTAMO",
    aviso: "BORRADOR: modelo armado por la app con los datos del préstamo. El texto legal no es definitivo: revisalo con tu abogado antes de usarlo.",
    partes: [
      ["Negocio", d.negocio ?? "-"],
      ["Prestamista (nombre)", "______________________________________"],
      ["Prestamista (CI N°)", "____________________"],
      ["Prestatario", c.nombre ?? "-"],
      ["CI N° (completar a mano)", "____________________"],
      ["Carpeta N°", c.carpeta ?? "-"],
      ["Domicilio", textoDomicilio(c)]
    ],
    prestamo: [
      ["Préstamo", d.referencia ?? "-"],
      ["Monto entregado", gs(d.monto)],
      ["Fecha de entrega", fechaDoc(d.entregado_el)],
      ["Forma de entrega", FORMAS[d.forma_entrega] ?? (d.forma_entrega ?? "-")],
      ["Cuotas", `${d.cuotas ?? "-"}${frec ? `, ${frec}` : ""}`],
      ["Total a devolver", gs(d.total)],
      [d.modo === "manual" ? "Tasa mensual resultante" : "Tasa mensual", pctDoc(d.tasa_mensual)]
    ],
    compromiso: `${c.nombre ?? "El prestatario"} recibe ${gs(d.monto)} y se compromete a devolver ${gs(d.total)} en ${d.cuotas ?? "-"} cuota${Number(d.cuotas) === 1 ? "" : "s"}, en las fechas y montos del cronograma.`,
    mora: textoMora,
    datos: "El consentimiento para el uso de los datos personales del prestatario se firma en una hoja aparte, que queda en su carpeta.",
    pendientes: [
      "[Pagaré o documento de respaldo: a definir con el abogado]",
      "[Pago anticipado, gastos de cobranza, domicilio para avisos y jurisdicción: a definir con el abogado]"
    ]
  };
}
export function pdfContrato(JsPDF, d, generadoEl) {
  const t = textosContrato(d);
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  doc.setProperties({ title: `Contrato ${d.referencia ?? ""} (borrador)`, creator: "FinPrest" });
  const W = 210, M = 18, ANCHO = W - 2 * M, ALTO = 297;
  let y = 16;
  const espacio = (h) => {
    if (y + h > ALTO - 18) {
      doc.addPage();
      y = 20;
    }
  };
  const parrafo = (texto, { tam = 10, estilo = "normal", color = [0, 0, 0], antes = 0, despues = 3 } = {}) => {
    doc.setFont("helvetica", estilo);
    doc.setFontSize(tam);
    doc.setTextColor(...color);
    const l = doc.splitTextToSize(texto, ANCHO);
    y += antes;
    espacio(l.length * tam * 0.45);
    doc.text(l, M, y);
    y += l.length * tam * 0.45 + despues;
    doc.setTextColor(0, 0, 0);
  };
  const tabla = (filas) => {
    doc.setFontSize(10);
    for (const [k, v] of filas) {
      const lv = doc.splitTextToSize(String(v), ANCHO - 62);
      espacio(lv.length * 4.6 + 1);
      doc.setFont("helvetica", "normal");
      doc.text(String(k), M, y);
      doc.setFont("helvetica", "bold");
      doc.text(lv, M + 62, y);
      y += lv.length * 4.6 + 0.8;
    }
    y += 2;
  };
  const subtitulo = (s) => {
    espacio(10);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(s, M, y);
    y += 5.5;
  };
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(t.titulo, W / 2, y, { align: "center" });
  y += 7;
  doc.setDrawColor(180, 0, 0);
  doc.setFillColor(253, 236, 236);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  const la = doc.splitTextToSize(t.aviso, ANCHO - 6);
  doc.rect(M, y - 4, ANCHO, la.length * 4.5 + 4, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(150, 0, 0);
  doc.text(la, M + 3, y + 0.5);
  doc.setTextColor(0, 0, 0);
  y += la.length * 4.5 + 6;
  subtitulo("1. Partes");
  tabla(t.partes);
  subtitulo("2. El préstamo");
  tabla(t.prestamo);
  parrafo(t.compromiso, { despues: 4 });
  subtitulo("3. Cronograma de cuotas");
  const cols = [M, M + 25, M + 75];
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Cuota", cols[0], y);
  doc.text("Vence", cols[1], y);
  doc.text("Monto", cols[2] + 40, y, { align: "right" });
  y += 2;
  doc.setDrawColor(120);
  doc.line(M, y, M + 120, y);
  y += 4.5;
  doc.setFont("helvetica", "normal");
  for (const q of d.cronograma ?? []) {
    espacio(6);
    doc.text(String(q.cuota), cols[0], y);
    doc.text(fechaDoc(q.vence), cols[1], y);
    doc.text(gs(q.monto), cols[2] + 40, y, { align: "right" });
    y += 5.2;
  }
  doc.line(M, y - 3, M + 120, y - 3);
  doc.setFont("helvetica", "bold");
  doc.text("Total", cols[0], y + 1.5);
  doc.text(gs(d.total), cols[2] + 40, y + 1.5, { align: "right" });
  y += 9;
  subtitulo("4. Atraso");
  parrafo(t.mora);
  subtitulo("5. Datos personales");
  parrafo(t.datos);
  subtitulo("6. Otras cláusulas");
  for (const p of t.pendientes) parrafo(p, { estilo: "italic", color: [110, 110, 110], despues: 2 });
  espacio(44);
  y += 3;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Lugar y fecha: ______________________________________", M, y);
  y += 18;
  const firma = (x, quien) => {
    doc.line(x, y, x + 70, y);
    doc.text(quien, x, y + 5);
    doc.text("Aclaración: ____________________________", x, y + 11);
    doc.text("CI N°: ________________", x, y + 17);
  };
  firma(M, "Firma del prestatario");
  firma(M + 90, "Firma del prestamista");
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Borrador generado por la app el ${fechaDoc(generadoEl)} · ${d.referencia ?? ""} · Página ${i} de ${paginas}`, W / 2, ALTO - 10, { align: "center" });
    doc.setTextColor(0);
  }
  return doc;
}

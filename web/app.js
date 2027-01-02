import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { SUPABASE_CLAVE_PUBLICABLE, SUPABASE_URL } from "./config.js";
import { libroXlsx } from "./xlsx.js";
const VIENE_DE_INVITACION = /(^|[#&?])type=(invite|recovery)(&|$)/.test(globalThis.location?.hash ?? "");
const sb = createClient(SUPABASE_URL, SUPABASE_CLAVE_PUBLICABLE);
const $ = (s, r = document) => r.querySelector(s);
const contenido = $("#contenido");
let ROL = null;
const NIVEL_ROL = { super_admin: 0, administrador: 1, supervisor: 2, operador_creditos: 3, cajero: 4, cobrador: 4, solo_lectura: 5 };
const puede = (n) => ROL === null || (NIVEL_ROL[ROL] ?? 5) <= n;
function aplicarMenuRol() {
  const ver = (sel, n) => document.querySelectorAll(sel).forEach((b) => {
    b.hidden = !puede(n);
  });
  ver('#menu button[data-vista="clientes"], .cajon-grupos [data-ir="clientes"]', 3);
  ver('.cajon-grupos [data-ir="solicitud"], .cajon-grupos [data-ir="alta"], #i-visitas', 3);
  ver("#i-cobrado, #i-resumen, #i-arqueo", 2);
  ver('#menu button[data-vista="copia"], .cajon-grupos [data-ir="copia"]', 2);
  const ced = document.querySelector("#i-cedulas");
  if (ced) ced.hidden = ROL === null || !puede(1);
}
const fmt = (n) => n === null || n === void 0 ? "-" : Number(n).toLocaleString("es-PY");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function aviso(texto, tipo = "ok") {
  const a = $("#aviso");
  a.textContent = texto;
  a.className = tipo;
  a.hidden = !texto;
  if (texto) a.scrollIntoView({ block: "nearest" });
}
async function comando(operacion, command_id, datos, opciones = {}) {
  const { data: s } = await sb.auth.getSession();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/comando`, {
    method: "POST",
    keepalive: opciones.keepalive === true,
    // v0.17: la gestion sigue aunque WhatsApp tape la pagina
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_CLAVE_PUBLICABLE,
      Authorization: `Bearer ${s.session?.access_token ?? ""}`
    },
    body: JSON.stringify({ operacion, command_id, datos })
  });
  let cuerpo = {};
  try {
    cuerpo = await r.json();
  } catch {
  }
  if (!r.ok || !cuerpo.ok) {
    const det = cuerpo.detalle ? ` (${cuerpo.detalle})` : "";
    const err = new Error(`${cuerpo.mensaje ?? "No se pudo completar la operacion."}${det}`);
    err.status = r.status;
    err.codigo = cuerpo.codigo;
    throw err;
  }
  return cuerpo.resultado;
}
async function usuarios(operacion, command_id, datos) {
  const { data: s } = await sb.auth.getSession();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/usuarios`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_CLAVE_PUBLICABLE, Authorization: `Bearer ${s.session?.access_token ?? ""}` },
    body: JSON.stringify({ operacion, command_id, datos })
  });
  let cuerpo = {};
  try {
    cuerpo = await r.json();
  } catch {
  }
  if (!r.ok || !cuerpo.ok) {
    const det = cuerpo.detalle ? ` (${cuerpo.detalle})` : "";
    const err = new Error(`${cuerpo.mensaje ?? "No se pudo completar la operacion."}${det}`);
    err.status = r.status;
    err.codigo = cuerpo.codigo;
    throw err;
  }
  return cuerpo.resultado;
}
function formulario(form, operacion, armarDatos, alTerminar, revisar) {
  let cmd = crypto.randomUUID();
  atarFormaCuenta(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const boton = form.querySelector("button[type=submit]");
    boton.disabled = true;
    aviso("");
    try {
      const datos = armarDatos(new FormData(form));
      if (revisar && !await revisar(datos)) return;
      const resultado = await comando(operacion, cmd, datos);
      cmd = crypto.randomUUID();
      aviso("Listo.");
      await alTerminar(resultado);
    } catch (err) {
      aviso(err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });
}
function revisarAntes({ titulo, filas, alertas = [], confirmar }) {
  return new Promise((resolver) => {
    const fondo = document.createElement("div");
    fondo.className = "revision-fondo";
    fondo.innerHTML = `<div class="revision" role="dialog" aria-modal="true" aria-labelledby="rev-titulo">
      <h3 id="rev-titulo">${esc(titulo)}</h3>
      <div class="datos">${filas.map(([t, v, c]) => `<span>${esc(t)}</span><span${c ? ` class="t-${c}"` : ""}>${esc(v)}</span>`).join("")}</div>
      ${alertas.map(([t, c]) => `<p class="alerta a-${c}">${esc(t)}</p>`).join("")}
      <div class="botones"><button type="button" class="secundario" data-r="no">Corregir</button>
        <button type="button" data-r="si"${alertas.some(([, c]) => c === "rojo") ? ' class="peligro"' : ""}>${esc(confirmar)}</button></div></div>`;
    const cerrar = (r) => {
      document.removeEventListener("keydown", tecla);
      fondo.remove();
      resolver(r);
    };
    const tecla = (e) => {
      if (e.key === "Escape") cerrar(false);
    };
    fondo.addEventListener("click", (e) => {
      if (e.target === fondo) return cerrar(false);
      const b = e.target.closest("button[data-r]");
      if (b) cerrar(b.dataset.r === "si");
    });
    document.addEventListener("keydown", tecla);
    document.body.appendChild(fondo);
    fondo.querySelector('button[data-r="no"]').focus();
  });
}
async function margenCliente(cl, excluir, viejo = null) {
  const prs = await leer(sb.rpc("ficha_prestamos_cliente", { p_cliente_id: cl }));
  const calle = prs.filter((x) => x.en_la_calle && x.prestamo_id !== viejo);
  const aprob = prs.filter((x) => x.estado === "aprobado" && x.prestamo_id !== excluir);
  const capital = calle.reduce((s, x) => s + Number(x.saldo_capital ?? 0), 0);
  const aprobado = aprob.reduce((s, x) => s + Number(x.monto ?? 0), 0);
  const activos = calle.length + aprob.length;
  return { capital, aprobado, activos, maximo: Math.max(0, PARAM.tope_cliente - capital - aprobado), libres: PARAM.max_prestamos - activos };
}
let PARAM = {
  primer_max: 2e5,
  primer_excepcion_max: 5e5,
  tope_cliente: 1e6,
  max_prestamos: 3,
  max_cuotas: 6,
  dias_aprobacion: 30,
  dias_evaluacion: 15,
  meses_revision: 6,
  edad_minima: 18,
  antig_dependiente_meses: 3,
  antig_independiente_meses: 6
};
const TIPOS_CLIENTE = {
  DEPENDIENTE: "Dependiente (trabaja para otro)",
  INDEPENDIENTE_FORMAL: "Independiente formal (con RUC)",
  INDEPENDIENTE_INFORMAL: "Independiente informal"
};
const RESULTADOS_VISITA = { CONFIRMADO: "Coincide con lo declarado", INCONSISTENTE: "No coincide con lo declarado", NO_REALIZADA: "No se pudo hacer" };
const POR_DOMICILIO = {
  ALTA: "el primer crédito",
  ACTUALIZACION: "la actualización de datos",
  CAMBIO_DIRECCION: "el cambio de dirección",
  MIGRACION: "la carga del libro anterior"
};
const ORIGEN_DOMICILIO = {
  VISITA: "visita",
  SOLICITUD_EN_CASA: "solicitud tomada en la casa",
  SOLICITUD_EN_CASA_ANTERIOR: "solicitud tomada en la casa, sin constancia propia (anterior al 24/12/2026)",
  MIGRACION: "cliente del libro anterior"
};
function textoPorDomicilio(d) {
  const t = POR_DOMICILIO[d?.por] ?? "el alta del cliente";
  return d?.por === "ACTUALIZACION" || d?.por === "CAMBIO_DIRECCION" ? `${t} del ${fecha(d.desde)}` : t;
}
function lineaDomicilio(d) {
  if (!d) return ["No se pudo leer el domicilio del cliente.", "ambar"];
  if (d.estado === "VERIFICADO") {
    const quien2 = d.responsable && d.origen === "VISITA" ? `, ${d.responsable}` : "";
    return [d.origen === "MIGRACION" ? "Verificado: cliente del libro anterior, hasta su próxima actualización de datos." : `Verificado el ${fecha(d.fecha)} (${ORIGEN_DOMICILIO[d.origen] ?? "visita"}${quien2}).`, "verde"];
  }
  if (d.estado === "NO_COINCIDE") {
    return [`No coincide con lo declarado (${ORIGEN_DOMICILIO[d.origen] ?? "visita"} del ${fecha(d.fecha)}${d.nota ? `: ${d.nota}` : ""}). Así no se entrega.`, "rojo"];
  }
  return [`Falta la visita al domicilio por ${textoPorDomicilio(d)}. Sin ella no se entrega.`, "ambar"];
}
function htmlDomicilio(d, { boton = true } = {}) {
  const [t, color] = lineaDomicilio(d);
  return `<p class="alerta a-${color === "verde" ? "verde" : color}" data-domicilio>${esc(t)}</p>
    ${boton && d && d.estado !== "VERIFICADO" ? `<p><button type="button" class="secundario" data-cargar-visita>Cargar la visita al domicilio</button></p>` : ""}`;
}
const leerDomicilio = (cl) => leer(sb.rpc("domicilio_cliente", { p_cliente_id: cl })).catch(() => null);
const RAZONES_CIERRE = { NO_SE_PRESTA: "No se presta (lo decide el negocio)", CLIENTE_DESISTIO: "El cliente desistió" };
const REGLAS = {
  PRIMER_PRESTAMO: "Primer préstamo",
  PRIMER_PRESTAMO_MAYOR: "Primer préstamo, excepción mayor",
  CUOTAS: "Más cuotas",
  TOPE_CLIENTE: "Tope del cliente",
  CI_VENCIDA: "CI vencida",
  ANTIGUEDAD: "Antigüedad",
  REVISION_VENCIDA: "Ficha sin revisar",
  CAMBIO_CONDICIONES: "Cambio de tasa o frecuencia",
  SIN_VISITA: "Entrega sin visita"
};
document.addEventListener("change", (e) => {
  if (e.target?.name !== "ent_sin_visita") return;
  const l = e.target.closest("#entrega-domicilio, fieldset")?.querySelector("[data-sin-visita]");
  if (l) l.hidden = !e.target.checked;
});
const EXCEPCIONES = ["CI_VENCIDA", "ANTIGUEDAD", "REVISION_VENCIDA"];
const MOTIVO_MIN = 10;
const EXCUSAS_PARCIAL = {
  FALLECIMIENTO_FAMILIAR_DIRECTO: "Falleció un familiar directo (madre, padre, hijos, hermanos)",
  FALLECIMIENTO_FAMILIAR_INDIRECTO: "Falleció otro familiar",
  REPOSO_MEDICO: "Reposo médico",
  ACCIDENTE_LABORAL: "Accidente laboral",
  ACCIDENTE_TRANSITO: "Accidente de tránsito",
  OLVIDO: "Se olvidó",
  NO_PRESENTO_EXCUSA: "No dio ninguna excusa",
  OTRA: "Otra (escribí cuál)"
};
async function estadoOtorgamiento(cl) {
  const e = await leer(sb.rpc("otorgamiento_estado_cliente", { p_cliente_id: cl }));
  if (!e || Array.isArray(e) || typeof e !== "object") return null;
  if (e.parametros) PARAM = { ...PARAM, ...e.parametros };
  return e;
}
function sumarMeses(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const ult = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, ult))).toISOString().slice(0, 10);
}
function situacionCliente(e, hoy) {
  const s = [];
  if (!e) return s;
  if (!e.fecha_nacimiento) s.push({ tipo: "falta", texto: "Falta la fecha de nacimiento en la ficha." });
  if (!e.datos) s.push({ tipo: "falta", texto: "Faltan los datos para prestar en la ficha (tipo de cliente, vencimiento de la CI y antigüedad)." });
  if (e.edad !== null && e.edad !== void 0 && e.edad < PARAM.edad_minima) {
    s.push({ tipo: "falta", texto: `Tiene ${e.edad} años: no se le presta a menores de ${PARAM.edad_minima}.` });
  }
  const d = e.datos;
  if (d) {
    if (String(d.ci_vencimiento).slice(0, 10) < hoy) s.push({ tipo: "excepcion", regla: "CI_VENCIDA", texto: `La CI venció el ${fecha(d.ci_vencimiento)}.` });
    const min = d.tipo_cliente === "DEPENDIENTE" ? PARAM.antig_dependiente_meses : PARAM.antig_independiente_meses;
    if (Number(d.meses_antiguedad) < min) {
      s.push({ tipo: "excepcion", regla: "ANTIGUEDAD", texto: `Tiene ${d.meses_antiguedad} meses de antigüedad y el mínimo es ${min}.` });
    }
    const rev = [d.revisado_identidad, d.revisado_domicilio, d.revisado_actividad].map((x) => String(x).slice(0, 10)).sort()[0];
    if (rev && rev < sumarMeses(hoy, -PARAM.meses_revision)) {
      s.push({ tipo: "excepcion", regla: "REVISION_VENCIDA", texto: `Hay datos de la ficha sin revisar desde el ${fecha(rev)}. Lo mejor es revisarlos con el cliente y actualizarlos en la ficha.` });
    }
  }
  if (e.freno_ci?.texto) {
    const t = String(e.freno_ci.texto);
    s.push({ tipo: "freno", regla: "CI", texto: `${t.charAt(0).toUpperCase()}${t.slice(1)}.` });
  }
  if (Number(e.telefono_repetido) > 0 && !e.repetido_resuelto) {
    s.push({ tipo: "duplicado", texto: "Un teléfono está cargado en otro cliente. Para aprobar hay que dejar escrito por qué no es un problema." });
  }
  if (Number(e.prestamos_activos) >= PARAM.max_prestamos) {
    s.push({ tipo: "freno", texto: `Ya tiene ${e.prestamos_activos} préstamos activos o aprobados; el máximo es ${PARAM.max_prestamos}.` });
  } else if (Number(e.prestamos_atrasados) > 0) {
    s.push({ tipo: "freno", texto: "Tiene un préstamo que no está al día: el siguiente se da solo con los anteriores al día." });
  }
  return s;
}
const COLOR_SITUACION = { falta: "rojo", freno: "rojo", excepcion: "ambar", duplicado: "ambar" };
function htmlSituacion(e, s) {
  if (!e) return `<p class="alerta a-ambar">No se pudo leer lo que pide la base para este cliente. Si falta algo, te lo dice al mandar.</p>`;
  return `${e.primer_prestamo ? `<p class="pista">Es su primer préstamo: hasta ${fmt(PARAM.primer_max)} sin autorización, hasta ${fmt(PARAM.primer_excepcion_max)} con autorización del Administrador, y más como excepción mayor.</p>` : ""}
    ${s.map((x) => `<p class="alerta a-${COLOR_SITUACION[x.tipo]}">${esc(x.texto)}</p>`).join("")}
    ${s.some((x) => x.tipo === "falta" || x.regla === "REVISION_VENCIDA") ? `<p><button type="button" class="secundario" data-ir-ficha>Ir a la ficha</button></p>` : ""}`;
}
function htmlControles({ entrega = true } = {}) {
  const motivo = (n) => `<input name="${n}" maxlength="300" autocomplete="off">`;
  return `<div id="c-aprobar" class="controles">
    <label><span><input type="checkbox" name="evaluacion"> Evalué hoy al cliente y su capacidad de pago</span></label>
    <label data-c="primer" hidden><span data-texto-primer></span> ${motivo("aut_primer")}</label>
    <label data-c="cuotas" hidden><span data-texto-cuotas></span> ${motivo("aut_cuotas")}</label>
    ${EXCEPCIONES.map((r) => `<label data-c="exc_${r}" hidden>Excepción por ${esc(REGLAS[r].toLowerCase())} (${r === "REVISION_VENCIDA" ? "solo el Administrador" : "Administrador o Supervisor"}). Motivo ${motivo(`exc_${r}`)}</label>`).join("")}
    <label data-c="duplicado" hidden>Por qué el teléfono repetido no es un problema ${motivo("resolucion")}</label>
    ${entrega ? `<label data-c="tope" hidden><span data-texto-tope></span> ${motivo("aut_tope")}</label>` : ""}
    <p class="pista" data-c="admin" hidden>Las autorizaciones las da solo un Administrador y quedan con su nombre en el préstamo.</p>
  </div>`;
}
function condiciones(e, s, { monto, cuotas, enDomicilio, entrega }) {
  const primer = Boolean(e?.primer_prestamo) && Number(monto) > PARAM.primer_max;
  return {
    primer,
    mayor: primer && Number(monto) > PARAM.primer_excepcion_max,
    cuotas: Number(cuotas) > PARAM.max_cuotas,
    excepciones: s.filter((x) => x.tipo === "excepcion").map((x) => x.regla),
    duplicado: s.some((x) => x.tipo === "duplicado"),
    tope: Boolean(entrega) && Boolean(e) && Number(e.capital_activo ?? 0) + Number(monto) > PARAM.tope_cliente
  };
}
function ajustarControles(caja, c) {
  if (!caja) return;
  const ver = (k, si) => {
    const el = caja.querySelector(`[data-c="${k}"]`);
    if (el) el.hidden = !si;
  };
  ver("primer", c.primer);
  ver("cuotas", c.cuotas);
  for (const r of EXCEPCIONES) ver(`exc_${r}`, c.excepciones.includes(r));
  ver("duplicado", c.duplicado);
  ver("tope", c.tope);
  ver("admin", c.primer || c.cuotas || c.tope);
  const t = (k, v) => {
    const el = caja.querySelector(`[data-texto-${k}]`);
    if (el) el.textContent = v;
  };
  t("primer", c.mayor ? `Excepción mayor: primer préstamo de más de ${fmt(PARAM.primer_excepcion_max)}. Motivo de la autorización del Administrador` : `Primer préstamo de más de ${fmt(PARAM.primer_max)}. Motivo de la autorización del Administrador (confianza o recomendado)`);
  t("cuotas", `Más de ${PARAM.max_cuotas} cuotas. Motivo de la autorización del Administrador`);
  t("tope", `Pasa el tope de ${fmt(PARAM.tope_cliente)} por cliente. Motivo de la autorización del Administrador`);
}
function leerControles(fd, c, { aprobar = true, entrega = false } = {}) {
  const txt = (k) => String(fd.get(k) ?? "").trim();
  const motivo = (k, que) => {
    const m = txt(k);
    if (m.length < MOTIVO_MIN) throw new Error(`Escribí el motivo de ${que} (al menos ${MOTIVO_MIN} letras).`);
    return m;
  };
  const out = { aprobar: {}, entregar: {}, filas: [], alertas: [] };
  if (aprobar) {
    if (fd.get("evaluacion") !== "on") throw new Error("Falta marcar que evaluaste hoy al cliente y su capacidad de pago.");
    out.aprobar.evaluacion = true;
    out.filas.push(["Evaluación del cliente", "Hecha hoy"]);
    const aut = [];
    if (c.primer) {
      const regla = c.mayor ? "PRIMER_PRESTAMO_MAYOR" : "PRIMER_PRESTAMO";
      aut.push({ regla, motivo: motivo("aut_primer", c.mayor ? "la excepción mayor" : "la autorización del primer préstamo") });
      out.filas.push([REGLAS[regla], aut[aut.length - 1].motivo, c.mayor ? "ambar" : void 0]);
      if (c.mayor) out.alertas.push([`Excepción mayor: el primer préstamo pasa de ${fmt(PARAM.primer_excepcion_max)}. Queda marcada en el informe de auditoría.`, "ambar"]);
    }
    if (c.cuotas) {
      aut.push({ regla: "CUOTAS", motivo: motivo("aut_cuotas", "la autorización de las cuotas") });
      out.filas.push([REGLAS.CUOTAS, aut[aut.length - 1].motivo]);
    }
    if (aut.length && !puede(1)) throw new Error("Esta aprobación necesita la autorización del Administrador: la tiene que aprobar un Administrador.");
    if (aut.length) out.aprobar.autorizaciones = aut;
    if (c.excepciones.includes("REVISION_VENCIDA") && !puede(1)) {
      throw new Error("La excepción por revisión vencida la da solo el Administrador. Actualizá la revisión en la ficha o pedí que la apruebe un Administrador.");
    }
    const exc = c.excepciones.map((r) => ({ regla: r, motivo: motivo(`exc_${r}`, `la excepción por ${REGLAS[r].toLowerCase()}`) }));
    if (exc.length) {
      out.aprobar.excepciones = exc;
      exc.forEach((x) => out.filas.push([`Excepción: ${REGLAS[x.regla]}`, x.motivo, "ambar"]));
    }
    if (c.duplicado) {
      out.aprobar.resolucion_duplicado = { motivo: motivo("resolucion", "el teléfono repetido") };
      out.filas.push(["Teléfono repetido", out.aprobar.resolucion_duplicado.motivo]);
    }
  }
  if (entrega && c.tope) {
    if (!puede(1)) throw new Error("Pasa el tope por cliente: la entrega la tiene que hacer un Administrador, con su autorización.");
    out.entregar.autorizaciones = [{ regla: "TOPE_CLIENTE", motivo: motivo("aut_tope", "la autorización del tope") }];
    out.filas.push([REGLAS.TOPE_CLIENTE, out.entregar.autorizaciones[0].motivo, "ambar"]);
  }
  return out;
}
const TIPOS_CONSTANCIA = {
  VERIFICACION_CI_FOTO: "Verificó en persona que la foto de la CI es del cliente",
  VERIFICACION_CI_NOMBRE: "Verificó en persona que el nombre de la CI coincide",
  VISITA_DOMICILIO: "Visita al domicilio",
  EVALUACION_MANUAL: "Evaluación del cliente",
  AUTORIZACION: "Autorización",
  EXCEPCION: "Excepción",
  RESOLUCION_DUPLICADO: "Resolución de CI o teléfono repetido",
  CIERRE_SIN_ENTREGA: "Cerrado sin entregar"
};
const PASOS_CONSTANCIA = { solicitud: "solicitud", aprobacion: "aprobación", entrega: "entrega" };
async function cargarConstancias(pr) {
  const lugar = $("#constancias");
  let filas;
  try {
    filas = await leer(sb.rpc("constancias_prestamo", { p_prestamo_id: pr }));
  } catch {
    if (lugar) lugar.innerHTML = `<p class="alerta a-ambar">No se pudieron leer las constancias de este préstamo.</p>`;
    return;
  }
  if (!lugar || !lugar.isConnected) return;
  if (!Array.isArray(filas) || !filas.length) {
    lugar.innerHTML = '<p class="pista">Sin constancias.</p>';
    return;
  }
  lugar.innerHTML = `<ul class="historial">${filas.map((c) => {
    const mayor = c.regla === "PRIMER_PRESTAMO_MAYOR";
    return `<li><strong>${esc(TIPOS_CONSTANCIA[c.tipo] ?? c.tipo)}${c.regla ? `: ${esc(REGLAS[c.regla] ?? c.regla)}` : ""}</strong>
      ${mayor ? ` <span class="estado e-vencido">excepción mayor</span>` : ""}
      ${c.resultado ? ` ${esc(RESULTADOS_VISITA[c.resultado] ?? RAZONES_CIERRE[c.resultado] ?? c.resultado)}` : ""}
      <span class="pista">${esc(fecha(c.fecha_hecho))} · ${esc(c.responsable ?? "-")} · en la ${esc(PASOS_CONSTANCIA[c.paso] ?? c.paso)}${c.autoautorizado ? " · autorizó quien hizo el paso" : ""}</span>
      ${c.motivo ? `<span class="pista">Motivo: ${esc(c.motivo)}</span>` : ""}</li>`;
  }).join("")}</ul>`;
}
const JSPDF_URL = "./vendor/jspdf-2.5.2.min.js";
let claseJsPDF = null;
async function cargarJsPDF() {
  if (!claseJsPDF) {
    const m = await import(JSPDF_URL);
    claseJsPDF = m.jsPDF ?? m.default?.jsPDF ?? m.default;
  }
  return claseJsPDF;
}
const DOCUMENTOS_URL = "./documentos.js";
let modDocumentos = null;
const documentos = async () => modDocumentos ??= await import(DOCUMENTOS_URL);
async function prepararDocumento(boton, armar) {
  const lugar = boton.parentElement.querySelector(".doc-listo") ?? boton.insertAdjacentElement("afterend", Object.assign(document.createElement("span"), { className: "doc-listo" }));
  boton.disabled = true;
  lugar.innerHTML = ' <span class="pista">Armando el PDF…</span>';
  try {
    const { doc, archivo, titulo, compartir } = await armar(await cargarJsPDF());
    const blob = doc.output("blob");
    const file = new File([blob], archivo, { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const aCompartir = compartir ?? file;
    const esImagen = aCompartir.type?.startsWith("image/");
    const puedeCompartir = typeof navigator.canShare === "function" && navigator.canShare({ files: [aCompartir] });
    lugar.innerHTML = ` ${puedeCompartir ? `<button type="button" class="secundario" data-compartir>${esImagen ? "Compartir imagen" : "Compartir"}</button>` : ""}
      <a class="boton secundario" href="${url}" download="${esc(archivo)}">${esImagen ? "Bajar PDF" : "Bajar"}</a>`;
    lugar.querySelector("[data-compartir]")?.addEventListener("click", () => {
      navigator.share({ files: [aCompartir], title: titulo }).catch((err) => {
        if (err?.name !== "AbortError") aviso(`No se pudo compartir: ${err.message}`, "error");
      });
    });
  } catch (err) {
    lugar.innerHTML = "";
    aviso(err.message, "error");
  } finally {
    boton.disabled = false;
  }
}
async function renovacionDelNuevo(pr) {
  try {
    const [r] = await leer(sb.rpc("renovacion_del_nuevo", { p_prestamo_id: pr }));
    if (!r?.es_renovacion) return null;
    let viejo = null;
    try {
      [viejo] = await leer(sb.from("proyecciones_prestamo").select("prestamo_id,estado,saldo_capital").eq("prestamo_id", r.prestamo_viejo));
    } catch {
      viejo = null;
    }
    return { ...r, capital_viejo: Number(viejo?.saldo_capital ?? 0), estado_viejo: viejo?.estado ?? null };
  } catch {
    return null;
  }
}
function sinElViejo(e, ren) {
  if (!e || !ren?.abierto) return e;
  const atrasado = ren.estado_viejo === "vencido" || Number(ren.mora) > 0;
  return {
    ...e,
    prestamos_activos: Math.max(0, Number(e.prestamos_activos ?? 0) - 1),
    prestamos_atrasados: Math.max(0, Number(e.prestamos_atrasados ?? 0) - (atrasado ? 1 : 0)),
    capital_activo: Math.max(0, Number(e.capital_activo ?? 0) - ren.capital_viejo)
  };
}
function refPrestamo(id) {
  return `P-${String(id ?? "").replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}
function botonRecibo(evento_id) {
  return `<button type="button" class="secundario chico" data-recibo="${esc(evento_id)}">Recibo</button>`;
}
function atarRecibos(raiz) {
  raiz.querySelectorAll("[data-recibo]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    prepararDocumento(b, async (J) => {
      const [d, D] = await Promise.all([leer(sb.rpc("documento_recibo", { p_evento_id: b.dataset.recibo })), documentos()]);
      return { doc: D.pdfRecibo(J, d), archivo: D.nombreArchivo(`recibo-${d.numero}`, d.cliente?.nombre), titulo: `Recibo ${d.numero}` };
    });
  }));
}
const TICKET_ESTADOS = ["vigente", "vencido", "en_negociacion", "cerrado", "cancelado_anticipado"];
function atarTicket(boton, prestamo_id) {
  boton?.addEventListener("click", (e) => prepararDocumento(e.currentTarget, async (J) => {
    const [d, D] = await Promise.all([leer(sb.rpc("documento_ticket_prestamo", { p_prestamo_id: prestamo_id })), documentos()]);
    const archivo = D.nombreArchivo(`ticket-${d.referencia}`, d.cliente?.nombre);
    let compartir;
    try {
      const img = await D.imagenTicketPrestamo(() => document.createElement("canvas"), d);
      compartir = new File([img], archivo.replace(/\.pdf$/, ".jpg"), { type: "image/jpeg" });
    } catch {
      compartir = void 0;
    }
    return { doc: D.pdfTicketPrestamo(J, d), archivo, titulo: `Ticket ${d.referencia}`, compartir };
  }));
}
async function cargarDocumentos(p, conContrato) {
  const lugar = $("#documentos");
  if (!lugar) return;
  let pagos = [];
  try {
    pagos = (await leer(sb.rpc("ficha_pagos_cliente", { p_cliente_id: p.cliente_id }))).filter((x) => x.prestamo_id === p.prestamo_id);
  } catch {
  }
  if (!lugar.isConnected) return;
  const conTicket = TICKET_ESTADOS.includes(p.estado);
  lugar.innerHTML = `
    ${conTicket ? `<p><button type="button" class="secundario" id="b-ticket">Ticket del préstamo</button></p>
      <p class="pista">Datos del préstamo y las cuotas que faltan con sus vencimientos, para mandarle al cliente.</p>` : ""}
    ${conContrato ? `<p><button type="button" class="secundario" id="b-contrato">Contrato (borrador)</button></p>
      <p class="pista">Sale con los datos del préstamo y renglones para completar a mano la CI y los datos del prestamista. El texto legal lo revisás con tu abogado.</p>` : ""}
    ${pagos.length === 0 ? '<p class="pista">Sin pagos: los recibos aparecen acá cuando se registra un pago.</p>' : `
    <table><thead><tr><th>Pago</th><th class="n">Importe</th><th></th></tr></thead><tbody>
    ${pagos.slice(0, 12).map((x) => `<tr${x.anulado ? ' class="anulado"' : ""}><td>${fecha(x.fecha_pago)}${x.anulado ? " (anulado)" : ""}</td><td class="n">${x.anulado ? `<s>${fmt(x.importe)}</s>` : fmt(x.importe)}</td><td>${botonRecibo(x.evento_id)}</td></tr>`).join("")}
    </tbody></table>`}`;
  atarRecibos(lugar);
  atarTicket($("#b-ticket"), p.prestamo_id);
  $("#b-contrato")?.addEventListener("click", (e) => prepararDocumento(e.currentTarget, async (J) => {
    const [d, D] = await Promise.all([leer(sb.rpc("documento_contrato", { p_prestamo_id: p.prestamo_id })), documentos()]);
    return { doc: D.pdfContrato(J, d, hoyNegocio()), archivo: D.nombreArchivo(`contrato-${d.referencia}`, d.cliente?.nombre), titulo: `Contrato ${d.referencia}` };
  }));
}
const entero = (v) => {
  const n = Number(String(v).replace(/\./g, "").replace(/,/g, "."));
  if (!Number.isInteger(n)) throw new Error("Ingresa un numero entero, sin decimales.");
  return n;
};
async function copiaDelDia(fecha2, orden_inicial) {
  const { data: s } = await sb.auth.getSession();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/copia_diaria`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_CLAVE_PUBLICABLE,
      Authorization: `Bearer ${s.session?.access_token ?? ""}`
    },
    body: JSON.stringify({ fecha: fecha2, orden_inicial })
  });
  let cuerpo = {};
  try {
    cuerpo = await r.json();
  } catch {
  }
  if (!r.ok || !cuerpo.ok) throw new Error(cuerpo.mensaje ?? "No se pudo armar la copia del dia.");
  return cuerpo.resultado;
}
async function leer(consulta) {
  const { data, error } = await consulta;
  if (error) throw new Error(`No se pudo leer: ${error.message}`);
  return data;
}
async function nombresClientes() {
  const filas = await leer(sb.from("vista_clientes").select("cliente_id,nombre,estado").order("nombre"));
  return new Map(filas.map((f) => [f.cliente_id, f]));
}
const MAX_SUGERENCIAS = 5;
const sinAcentos = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const palabrasDe = (t) => sinAcentos(t).split(/[^a-z0-9]+/).filter(Boolean);
export function sugerirClientes(lista, texto, max = MAX_SUGERENCIAS) {
  const q = palabrasDe(texto).sort((a, b) => b.length - a.length);
  if (!q.length) return [];
  const junto = palabrasDe(texto).join(" ");
  const hallados = [];
  for (const c of lista) {
    const ps = palabrasDe(c.nombre);
    const usadas = /* @__PURE__ */ new Set();
    const ok = q.every((x) => {
      const i = ps.findIndex((p, j) => !usadas.has(j) && p.startsWith(x));
      if (i < 0) return false;
      usadas.add(i);
      return true;
    });
    if (ok) hallados.push({ c, primero: ps.join(" ").startsWith(junto) ? 0 : 1 });
  }
  return hallados.sort((a, b) => a.primero - b.primero || String(a.c.nombre ?? "").localeCompare(String(b.c.nombre ?? ""), "es")).slice(0, max).map((h) => h.c);
}
function buscadorClientes(input, lugar, lista, alElegir, { sinHallados, conEstado = false } = {}) {
  const pintar = () => {
    if (!palabrasDe(input.value).length) {
      lugar.innerHTML = "";
      return;
    }
    const hallados = sugerirClientes(lista, input.value);
    lugar.innerHTML = hallados.length ? `<table class="sugerencias"><tbody>${hallados.map((c) => `<tr class="clic" data-cl="${esc(c.cliente_id)}"><td>${esc(c.nombre ?? "(sin nombre)")}</td>${conEstado && c.estado !== "activo" ? `<td>${est(c.estado)}</td>` : ""}</tr>`).join("")}</tbody></table>` : sinHallados ? sinHallados() : `<p class="pista">No hay ningún cliente con ese nombre.</p>`;
    lugar.querySelectorAll("tr.clic").forEach((tr) => tr.addEventListener("click", () => alElegir(tr.dataset.cl)));
  };
  input.addEventListener("input", pintar);
  return pintar;
}
let CUENTAS = [];
const FORMAS = [["efectivo", "Efectivo"], ["transferencia", "Transferencia"], ["deposito", "Depósito"], ["giro", "Giro"]];
const TIPO_CUENTA = { caja: "Caja", banco: "Banco", billetera: "Billetera" };
async function cajas() {
  const filas = await leer(sb.rpc("cuentas_negocio"));
  CUENTAS = filas.map((f) => ({
    id: f.instrumento_id,
    nombre: f.nombre ?? "Cuenta",
    tipo: f.tipo,
    entidad: f.entidad,
    activa: f.activa,
    saldo: Number(f.saldo ?? 0),
    formas: f.formas ?? []
  }));
  return CUENTAS;
}
const selectForma = (nombre = "forma", valor = "efectivo") => `<select name="${nombre}">${FORMAS.map(([k, t]) => `<option value="${k}"${k === valor ? " selected" : ""}>${t}</option>`).join("")}</select>`;
function atarFormaCuenta(form) {
  const selC = form.querySelector('select[name="caja"]');
  const selF = form.querySelector('select[name="forma"], select[name="metodo"]');
  if (!selC || !selF || !CUENTAS.length) return;
  const conSaldo = selC.dataset.saldo === "si";
  let pista = form.querySelector(".pista-forma");
  if (!pista) {
    selC.closest("label")?.insertAdjacentHTML("afterend", `<p class="pista pista-forma"></p>`);
    pista = form.querySelector(".pista-forma");
  }
  const pintar = () => {
    const antes = selC.value;
    const sirven = CUENTAS.filter((c) => c.activa && c.formas.includes(selF.value));
    selC.innerHTML = sirven.length ? sirven.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}${conSaldo ? ` (hay ${fmt(c.saldo)})` : ""}</option>`).join("") : `<option value="">Ninguna cuenta admite ${esc(FORMAS.find(([k]) => k === selF.value)?.[1].toLowerCase() ?? "esa forma")}</option>`;
    const otras = FORMAS.filter(([k]) => CUENTAS.some((c) => c.activa && c.formas.includes(k))).map(([, t]) => t.toLowerCase());
    selC.dataset.vacia = sirven.length ? "" : "si";
    if (sirven.some((c) => c.id === antes)) selC.value = antes;
    const sinTipo = CUENTAS.filter((c) => c.activa && !c.tipo);
    const textos = [];
    if (!sirven.length && otras.length) textos.push(`Con tus cuentas se puede usar: ${otras.join(", ")}.`);
    if (sinTipo.length) textos.push(`Sin tipo, no se pueden usar: ${sinTipo.map((c) => c.nombre).join(", ")}. El Administrador lo pone en Cuentas.`);
    if (pista) pista.textContent = textos.join(" ");
  };
  selF.addEventListener("change", pintar);
  pintar();
}
const MAX_PARTES = 3;
function htmlReparto(conSaldo = true) {
  const fila = (i) => `<div class="fila parte-reparto" data-parte="${i}">
      <label>Cuenta ${i} <select name="rep_caja_${i}"><option value="">${i === 3 ? "(sin tercera cuenta)" : "Elegí la cuenta"}</option>${CUENTAS.filter((c) => c.activa && c.tipo).map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}${conSaldo ? ` (hay ${fmt(c.saldo)})` : ""}</option>`).join("")}</select></label>
      <label>Forma <select name="rep_forma_${i}"></select></label>
      <label>Monto <input name="rep_monto_${i}" inputmode="numeric" autocomplete="off"></label></div>`;
  return `<label><span><input type="checkbox" name="repartir"> Repartir en 2 o 3 cuentas</span></label>
    <div class="reparto" hidden>${[1, 2, 3].map(fila).join("")}<p class="pista" id="suma-reparto"></p></div>`;
}
function atarReparto(form, total) {
  const casilla = form.elements.repartir;
  const caja = form.querySelector(".reparto");
  const sueltos = () => [
    form.elements.caja?.closest("label"),
    (form.elements.metodo ?? form.elements.forma)?.closest("label"),
    form.querySelector(".pista-forma")
  ].filter(Boolean);
  const formas = (i) => {
    const c = CUENTAS.find((x) => x.id === form.elements[`rep_caja_${i}`].value);
    const sel = form.elements[`rep_forma_${i}`];
    const antes = sel.value;
    sel.innerHTML = (c ? FORMAS.filter(([k]) => c.formas.includes(k)) : []).map(([k, t]) => `<option value="${k}">${t}</option>`).join("");
    if ([...sel.options].some((o) => o.value === antes)) sel.value = antes;
  };
  const suma = () => {
    const t = total();
    const s = [1, 2, 3].reduce((a, i) => a + (Number(String(form.elements[`rep_monto_${i}`].value).replace(/\D/g, "")) || 0), 0);
    const falta = t - s;
    const lugar = form.querySelector("#suma-reparto");
    lugar.textContent = `Suman ${fmt(s)} de ${fmt(t)}${falta > 0 ? `: faltan ${fmt(falta)}` : falta < 0 ? `: sobran ${fmt(-falta)}` : "."}`;
    lugar.className = falta === 0 ? "pista" : "alerta a-ambar";
  };
  casilla.addEventListener("change", () => {
    caja.hidden = !casilla.checked;
    for (const el of sueltos()) el.hidden = casilla.checked;
    if (form.elements.caja) form.elements.caja.required = !casilla.checked;
    suma();
  });
  for (const i of [1, 2, 3]) {
    form.elements[`rep_caja_${i}`].addEventListener("change", () => {
      formas(i);
      suma();
    });
    formas(i);
  }
  form.addEventListener("input", () => {
    if (casilla.checked) suma();
  });
}
function leerReparto(fd, total) {
  if (fd.get("repartir") !== "on") return null;
  const partes = [];
  for (let i = 1; i <= MAX_PARTES; i++) {
    const inst = fd.get(`rep_caja_${i}`);
    const montoTxt = String(fd.get(`rep_monto_${i}`) ?? "").trim();
    if (!inst && !montoTxt) continue;
    if (!inst) throw new Error(`Elegí la cuenta ${i} o borrá su monto.`);
    if (!/^[0-9.]+$/.test(montoTxt)) throw new Error(`Revisá el monto de la cuenta ${i} (solo números, sin decimales).`);
    const monto = entero(montoTxt);
    if (!(monto >= 1)) throw new Error(`El monto de la cuenta ${i} tiene que ser 1 o más.`);
    if (partes.some((x) => x.instrumento_id === inst)) throw new Error("La misma cuenta está dos veces: juntá esas partes.");
    partes.push({ instrumento_id: inst, monto, forma: fd.get(`rep_forma_${i}`) });
  }
  if (partes.length < 2) throw new Error("Para repartir, completá 2 o 3 cuentas con su monto (con una sola, sacá la casilla Repartir).");
  const s = partes.reduce((a, x) => a + x.monto, 0);
  if (s !== total) throw new Error(`Las partes suman ${fmt(s)} y tienen que sumar ${fmt(total)}.`);
  return partes;
}
const filasSaleDe = (d, listaCajas, titulo = "Sale de") => d.reparto ? d.reparto.map((x, i) => [i === 0 ? `${titulo} (repartido)` : "", `${listaCajas.find((c) => c.id === x.instrumento_id)?.nombre ?? "Cuenta"}, ${formaEntrega(x.forma)}: ${fmt(x.monto)}`]) : [[titulo, `${listaCajas.find((c) => c.id === d.instrumento_id)?.nombre ?? "Caja"}, ${formaEntrega(d.metodo_entrega ?? d.forma)}`]];
const ESTADOS = {
  solicitado: "Solicitado",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
  vigente: "Vigente",
  vencido: "Vencido",
  en_negociacion: "En negociación",
  reestructurado: "Reestructurado",
  liquidado: "Liquidado",
  cancelado_anticipado: "Cancelado antes",
  cerrado: "Cerrado",
  incobrable: "Incobrable",
  castigado: "Castigado"
};
const COBRABLES = ["vigente", "vencido", "en_negociacion"];
const est = (e) => `<span class="estado e-${esc(e)}">${esc(ESTADOS[e] ?? e)}</span>`;
const prestamosNoAlDia = (prs, excluir = null) => (prs ?? []).filter((p) => p.en_la_calle && p.prestamo_id !== excluir && (p.estado !== "vigente" || Number(p.dias_atraso) > 0));
function textoNoAlDia(p) {
  const atraso = Number(p.dias_atraso) > 0 ? `con ${fmt(p.dias_atraso)} días de atraso` : "sin días de atraso";
  const porque = p.estado === "en_negociacion" ? " Mientras siga en negociación no cuenta como al día." : p.estado !== "vigente" ? ` Mientras siga ${String(ESTADOS[p.estado] ?? p.estado).toLowerCase()} no cuenta como al día.` : "";
  return `El préstamo de ${fmt(p.monto)} está ${String(ESTADOS[p.estado] ?? p.estado).toLowerCase()}, ${atraso}.${porque}`;
}
const diaHoy = () => new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }).format(/* @__PURE__ */ new Date());
function listaInicio(filas, clientes, monto) {
  return `<table><tbody>${filas.map((p) => `<tr class="clic" data-pr="${p.prestamo_id}">
    <td>${esc(clientes.get(p.cliente_id)?.nombre ?? "-")}</td><td class="n">${fmt(monto(p))}</td></tr>`).join("")}</tbody></table>`;
}
async function vistaInicio() {
  const [prestamos, clientes, lista, vencen, cobros, pArqueo] = await Promise.all([
    leer(sb.from("proyecciones_prestamo").select("prestamo_id,cliente_id,estado,monto_solicitado,monto_aprobado,actualizado_en").order("actualizado_en", { ascending: false })),
    nombresClientes(),
    cajas(),
    leer(sb.rpc("aprobados_por_entregar")).catch(() => []),
    // v0.13: cuantos dias le quedan a cada aprobacion
    leer(sb.rpc("cobros_de_hoy")).catch(() => null),
    // v0.43: si no se puede leer, el inicio sale igual sin esas cifras
    leer(sb.rpc("permisos_arqueo")).catch(() => null)
    // v0.45: ajustes de arqueo que esperan la confirmacion de este usuario
  ]);
  const pu = await leer(sb.rpc("permisos_usuarios")).catch(() => null);
  ROL = pu && "rol" in pu ? pu.rol ?? "sin_rol" : null;
  aplicarMenuRol();
  const pComp = await leerEspacioComp();
  const pDiag = await leer(sb.rpc("diagnostico_aviso")).catch(() => null);
  const diasDe = new Map((Array.isArray(vencen) ? vencen : []).map((v) => [v.prestamo_id, v]));
  const saldos = lista.map((c) => Number(c.saldo ?? 0));
  const totalCaja = saldos.reduce((s, x) => s + Number(x ?? 0), 0);
  const porAprobar = prestamos.filter((p) => p.estado === "solicitado");
  const porEntregar = prestamos.filter((p) => p.estado === "aprobado");
  const activos = prestamos.filter((p) => COBRABLES.includes(p.estado)).length;
  const nClientes = [...clientes.values()].filter((c) => c.estado !== "inactivo").length;
  const filasCobro = Array.isArray(cobros) ? cobros : [];
  const atrasados = filasCobro.filter((c) => Number(c.dias_atraso) > 0);
  const vencenHoy = filasCobro.filter((c) => Number(c.dias_atraso) <= 0 && Number(c.vence_hoy) > 0);
  const aCobrar = [...atrasados, ...vencenHoy];
  const montoHoy = aCobrar.reduce((s, c) => s + aPagarHoy(c), 0);
  const nombre = (p) => esc(clientes.get(p.cliente_id)?.nombre ?? "-");
  const diasTxt = (d) => d === null ? "" : d < 0 ? "vencida" : d === 0 ? "vence hoy" : `quedan ${d} ${d === 1 ? "día" : "días"}`;
  const diasPr = (p) => {
    const v = diasDe.get(p.prestamo_id);
    return v ? Number(v.dias_restantes) : null;
  };
  const masCerca = porEntregar.map(diasPr).filter((d) => d !== null).sort((x, y) => x - y)[0] ?? null;
  const cifra = (t, v, extra = "") => `<div class="cifra${extra}"><span class="titulo-dato">${t}</span><span class="valor">${v}</span></div>`;
  const tarea = (id, titulo, detalle, boton, idBoton, filas = "", ambar = false) => `<section class="tarea" id="${id}">
      <div class="tarea-fila"><div class="tarea-texto"><strong>${titulo}</strong><span class="pista${ambar ? " t-ambar" : ""}">${detalle}</span></div>
        ${boton ? `<button type="button" class="secundario" id="${idBoton}">${boton}</button>` : ""}</div>${filas}</section>`;
  const filasDe = (l, monto, extra = () => "") => `<table class="tarea-lista"><tbody>${l.map((p) => `<tr class="clic" data-pr="${p.prestamo_id}">
      <td>${nombre(p)}</td><td class="n">${fmt(monto(p))}</td>${extra(p)}</tr>`).join("")}</tbody></table>`;
  const cobrosTxt = cobros === null ? "No se pudo leer la lista. Abrila para verla." : aCobrar.length ? `${aCobrar.length} ${aCobrar.length === 1 ? "cuota" : "cuotas"}${atrasados.length ? `, ${atrasados.length} ${atrasados.length === 1 ? "atrasada" : "atrasadas"}` : ""}` : "Nada para cobrar hoy.";
  contenido.innerHTML = `
    <section class="inicio-caja" id="i-caja">
      <p class="hoy">${esc(diaHoy())}</p>
      <p class="titulo-dato">Total en cuentas</p>
      <p class="caja-total">${fmt(totalCaja)}</p>
      <p class="caja-detalle">${lista.map((c, i) => `<span>${esc(c.nombre)} ${fmt(saldos[i])}</span>`).join("")}</p>
    </section>
    <h2 class="solo-lector">Inicio</h2>
    ${avisoDiagnostico(pDiag)}
    <div class="cifras">
      ${cifra("Cobrar hoy", cobros === null ? "-" : fmt(montoHoy))}
      ${cifra("Atrasados", cobros === null ? "-" : String(atrasados.length), atrasados.length ? " c-ambar" : "")}
      ${cifra("Activos", String(activos))}
    </div>
    ${(Array.isArray(pu?.mis_retiros_resueltos) ? pu.mis_retiros_resueltos : []).map((m) => m.estado === "confirmado" ? `<p class="alerta a-verde">Confirmaron tu retiro de capital de ${fmt(m.monto)}: la plata salió (${esc(fechaHora(m.cuando))}).</p>` : `<p class="alerta a-ambar">Venció tu retiro de capital de ${fmt(m.monto)} sin confirmación: la plata no salió.</p>`).join("")}
    <h3>Para hacer</h3>
    <div class="tareas">
      ${Number(pu?.retiros_esperando) > 0 ? tarea(
    "i-retiros-espera",
    Number(pu.retiros_esperando) === 1 ? "Un retiro de capital espera tu confirmación" : `${Number(pu.retiros_esperando)} retiros de capital esperan tu confirmación`,
    `Lo pidió otro Administrador. Si nadie lo confirma en ${PLAZO_RETIRO_HORAS} horas, vence y la plata no sale.`,
    "Ver y confirmar",
    "i-retiros-aviso",
    "",
    true
  ) : ""}
      ${tarea("i-hoy", "Cobros de hoy", cobrosTxt, aCobrar.length || cobros === null ? "Cobrar" : "Ver", "i-cobros", "", atrasados.length > 0)}
      ${porAprobar.length && puede(2) ? tarea(
    "i-aprobar",
    `Esperan tu aprobación (${porAprobar.length})`,
    `${fmt(porAprobar.reduce((s, p) => s + Number(p.monto_solicitado ?? 0), 0))} pedidos`,
    "Revisar",
    "i-revisar",
    filasDe(porAprobar, (p) => p.monto_solicitado)
  ) : ""}
      ${porEntregar.length && puede(2) ? tarea(
    "i-entregar",
    `Aprobados, falta entregar (${porEntregar.length})`,
    `${masCerca === null ? "" : `La más próxima: ${diasTxt(masCerca)}. `}Una aprobación vence a los ${PARAM.dias_aprobacion} días si no se entrega.`,
    "",
    "",
    filasDe(porEntregar, (p) => p.monto_aprobado ?? p.monto_solicitado, (p) => {
      const d = diasPr(p);
      return `<td class="n${d !== null && d <= 5 ? " t-ambar" : ""}">${diasTxt(d)}</td>`;
    }),
    masCerca !== null && masCerca <= 5
  ) : ""}
      ${Number(pArqueo?.ajustes_esperando ?? 0) > 0 ? tarea(
    "i-tarea-arqueo",
    `Ajustes de arqueo por confirmar (${pArqueo.ajustes_esperando})`,
    "Otro usuario contó la plata y encontró una diferencia. Hasta que la confirmes, el libro no cambia.",
    "Revisar",
    "i-ver-arqueo",
    "",
    true
  ) : ""}
      ${pComp?.rol && (Number(pComp.faltan) > 0 || pComp.estado !== "ok") ? tarea(
    "i-tarea-comp",
    Number(pComp.faltan) > 0 ? `Comprobantes que faltan (${pComp.faltan})` : "Espacio para fotos",
    pComp.estado === "lleno" ? "El espacio para fotos está lleno: no se cargan fotos nuevas." : pComp.estado === "aviso" ? `El espacio para fotos está al ${Number(pComp.porcentaje).toLocaleString("es-PY")}%.` : "Entregas y cobros por transferencia, depósito o giro sin la foto del comprobante.",
    Number(pComp.faltan) > 0 ? "Cargar" : "Ver",
    "i-ver-comp",
    "",
    pComp.estado !== "ok"
  ) : ""}
      ${!puede(2) || porAprobar.length || porEntregar.length ? "" : `<p class="pista">No hay solicitudes esperando ni préstamos esperando la entrega.</p>`}
    </div>
    ${puede(3) ? `<h3>Crear</h3>
    <div class="crear"><button type="button" id="i-prestamo">Nueva solicitud</button>
      <button type="button" id="i-cliente" class="secundario">Nuevo cliente</button></div>` : ""}
    <p class="pista pie-inicio"><span id="i-cuentas">${activos} ${activos === 1 ? "préstamo activo" : "préstamos activos"} y ${nClientes} ${nClientes === 1 ? "cliente" : "clientes"}.</span>
      <span class="version">Versión de la app: ${VERSION_APP}</span></p>`;
  $("#i-prestamo")?.addEventListener("click", () => {
    marcarMenu("prestamos");
    vistaSolicitud().catch((err) => aviso(err.message, "error"));
  });
  $("#i-cobros").addEventListener("click", () => mostrar("cobros"));
  $("#i-ver-diag")?.addEventListener("click", () => {
    marcarMenu("inicio");
    vistaDiagnostico().catch((err) => aviso(err.message, "error"));
  });
  $("#i-ver-arqueo")?.addEventListener("click", () => {
    marcarMenu("inicio");
    vistaArqueo().catch((err) => aviso(err.message, "error"));
  });
  $("#i-revisar")?.addEventListener("click", () => {
    marcarMenu("prestamos");
    vistaSolicitudesPorAprobar().catch((err) => aviso(err.message, "error"));
  });
  $("#i-retiros-aviso")?.addEventListener("click", () => {
    marcarMenu("inicio");
    vistaRetiros().catch((err) => aviso(err.message, "error"));
  });
  $("#i-retiros").hidden = !pu?.retiros;
  $("#i-usuarios").hidden = !pu?.usuarios;
  $("#i-excel").hidden = !pu?.usuarios;
  $("#i-comprobantes").hidden = !pComp?.rol;
  $("#i-ver-comp")?.addEventListener("click", () => {
    marcarMenu("inicio");
    vistaComprobantes().catch((err) => aviso(err.message, "error"));
  });
  $("#i-cliente")?.addEventListener("click", () => {
    marcarMenu("clientes");
    vistaAltaCliente().catch((err) => aviso(err.message, "error"));
  });
  avisoPendiente(contenido, vistaInicio);
  contenido.querySelectorAll("tr.clic").forEach((tr) => tr.addEventListener("click", () => {
    marcarMenu("prestamos");
    const ir = tr.closest("#i-aprobar") ? vistaAprobarSolicitud(tr.dataset.pr) : vistaPrestamo(tr.dataset.pr);
    ir.catch((err) => aviso(err.message, "error"));
  }));
}
async function vistaPrestamos() {
  const [prestamos, clientes] = await Promise.all([
    leer(sb.from("proyecciones_prestamo").select("prestamo_id,cliente_id,estado,monto_solicitado,monto_aprobado,saldo_capital,actualizado_en").order("actualizado_en", { ascending: false })),
    nombresClientes()
  ]);
  const activos = [...clientes.values()].filter((c) => c.estado !== "inactivo");
  contenido.innerHTML = `
    <h2>Préstamos</h2>
    <p class="botones">${puede(3) ? `<button id="nuevo">Nueva solicitud</button>` : ""}
      <button id="por-aprobar" class="secundario">Solicitudes por aprobar${prestamos.some((p) => p.estado === "solicitado") ? ` (${prestamos.filter((p) => p.estado === "solicitado").length})` : ""}</button></p>
    ${prestamos.length === 0 ? "<p>Todavía no hay préstamos.</p>" : `
    <table><thead><tr><th>Cliente</th><th>Estado</th><th class="n">Monto</th><th class="n">Saldo capital</th></tr></thead>
    <tbody>${prestamos.map((p) => `<tr class="clic" data-pr="${p.prestamo_id}">
      <td>${esc(clientes.get(p.cliente_id)?.nombre ?? "-")}</td><td>${est(p.estado)}</td>
      <td class="n">${fmt(p.monto_aprobado ?? p.monto_solicitado)}</td><td class="n">${fmt(p.saldo_capital)}</td></tr>`).join("")}
    </tbody></table>`}`;
  $("#nuevo")?.addEventListener("click", () => vistaSolicitud().catch((err) => aviso(err.message, "error")));
  $("#por-aprobar").addEventListener("click", () => vistaSolicitudesPorAprobar().catch((err) => aviso(err.message, "error")));
  avisoPendiente(contenido, vistaPrestamos);
  const estadoDe = new Map(prestamos.map((p) => [p.prestamo_id, p.estado]));
  contenido.querySelectorAll("tr.clic").forEach((tr) => tr.addEventListener("click", () => {
    const ir = estadoDe.get(tr.dataset.pr) === "solicitado" ? vistaAprobarSolicitud(tr.dataset.pr) : vistaPrestamo(tr.dataset.pr);
    ir.catch((err) => aviso(err.message, "error"));
  }));
}
const PASOS_HISTORIAL = {
  credito_solicitado: "Solicitud",
  credito_aprobado: "Aprobación",
  credito_rechazado: "Rechazo",
  credito_desembolsado: "Entrega",
  pago_manual_aplicado: "Pago",
  pago_aplicado: "Pago",
  pago_registrado: "Pago",
  pago_revertido: "Pago anulado",
  credito_cancelado_anticipado: "Cancelación antes de tiempo",
  negociacion_iniciada: "Negociación",
  credito_declarado_incobrable: "Declarado incobrable",
  credito_castigado: "Castigo"
};
const fechaHora = (ts) => ts ? new Intl.DateTimeFormat("es-PY", {
  timeZone: "America/Asuncion",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit"
}).format(new Date(ts)) : "-";
function quienHizo(h) {
  if (h.es_vos) return h.correo ? `Vos (${nombreDe(h.correo)})` : "Vos";
  if (h.correo) return nombreDe(h.correo);
  return h.rol ? `Otro usuario (${h.rol})` : "Sin dato de usuario";
}
async function cargarHistorial(pr) {
  const lugar = $("#historial");
  let filas;
  await cargarNombres();
  try {
    filas = await leer(sb.rpc("historial_prestamo", { p_prestamo_id: pr }));
  } catch {
    if (lugar) lugar.innerHTML = `<p class="alerta a-ambar">No se pudo leer el historial de este préstamo.</p>`;
    return;
  }
  if (!lugar || !lugar.isConnected) return;
  if (!filas?.length) {
    lugar.innerHTML = "<p>Sin movimientos.</p>";
    return;
  }
  lugar.innerHTML = `<ul class="historial">${filas.map((h) => `<li>
    <strong>${esc(PASOS_HISTORIAL[h.tipo] ?? String(h.tipo).replaceAll("_", " "))}</strong>${h.monto != null ? ` ${fmt(h.monto)}` : ""}
    <span class="pista">${esc(fechaHora(h.cuando))} · ${esc(quienHizo(h))}</span>
    ${h.motivo ? `<span class="pista">Motivo: ${esc(h.motivo)}</span>` : ""}</li>`).join("")}</ul>`;
}
async function controlesEntrega(pr, cl, monto, estado = null, capitalViejo = 0) {
  const [lista, e, dom] = await Promise.all([
    leer(sb.rpc("aprobados_por_entregar")).catch(() => []),
    estadoOtorgamiento(cl).catch(() => null),
    leerDomicilio(cl)
  ]);
  void estado;
  const v = (Array.isArray(lista) ? lista : []).find((x) => x.prestamo_id === pr) ?? null;
  const hoy = hoyNegocio();
  const evalVencida = !v?.evaluacion_el || String(v.evaluacion_vence_el).slice(0, 10) < hoy;
  const quedaria = Math.max(0, Number(e?.capital_activo ?? 0) - Number(capitalViejo ?? 0)) + Number(monto ?? 0);
  const tope = Boolean(e) && quedaria > PARAM.tope_cliente;
  const d = v ? Number(v.dias_restantes) : null;
  const faltaVisita = dom?.estado === "FALTA";
  const noCoincide = dom?.estado === "NO_COINCIDE";
  const frenoCi = e?.freno_ci?.texto ? `${String(e.freno_ci.texto).charAt(0).toUpperCase()}${String(e.freno_ci.texto).slice(1)}.` : null;
  const html = `${frenoCi ? `<p class="alerta a-rojo" id="entrega-freno-ci">${esc(frenoCi)} No se puede entregar.</p>` : ""}<div id="entrega-domicilio">${htmlDomicilio(dom, { boton: false })}
      ${faltaVisita ? `<label><span><input type="checkbox" name="ent_sin_visita"> Entregar sin visita (autorización del Administrador)</span></label>
      <label data-sin-visita hidden>Motivo de la entrega sin visita <input name="aut_sin_visita" maxlength="300" autocomplete="off"></label>` : ""}</div>${v ? `<div class="datos" id="entrega-plazos"><span>Aprobado el</span><span>${fecha(v.aprobado_el)}</span>
      <span>La aprobación vence</span><span${d <= 5 ? ' class="t-ambar"' : ""}>${fecha(v.vence_el)} (${d < 0 ? "vencida" : d === 0 ? "vence hoy" : `quedan ${d} ${d === 1 ? "día" : "días"}`})</span>
      <span>Evaluación del cliente</span><span${evalVencida ? ' class="t-ambar"' : ""}>${v.evaluacion_el ? `${fecha(v.evaluacion_el)}, vale hasta el ${fecha(v.evaluacion_vence_el)}` : "Sin evaluación"}</span></div>` : ""}
    ${evalVencida ? `<label><span><input type="checkbox" name="evaluacion"> Evalué hoy al cliente de nuevo (la evaluación vale ${PARAM.dias_evaluacion} días)</span></label>` : ""}
    ${tope ? `<label>Pasa el tope de ${fmt(PARAM.tope_cliente)} por cliente: quedaría con ${fmt(quedaria)}. Motivo de la autorización del Administrador <input name="aut_tope" maxlength="300" autocomplete="off"></label>` : ""}`;
  const leerEntrega = (fd) => {
    const extra = {};
    const filas = [];
    const alertas = [];
    if (frenoCi) throw new Error(`${frenoCi} No se puede entregar.`);
    if (noCoincide) throw new Error(lineaDomicilio(dom)[0] + " Se puede cargar una visita nueva que lo confirme o cerrar sin entregar.");
    if (faltaVisita) {
      if (fd.get("ent_sin_visita") === "on" && !puede(1)) throw new Error("La entrega sin visita la autoriza solo el Administrador: la tiene que hacer él.");
      if (fd.get("ent_sin_visita") !== "on") {
        throw new Error(`Falta la visita al domicilio por ${textoPorDomicilio(dom)}: cargala en Visitas al domicilio, o marcá la entrega sin visita (autorización del Administrador).`);
      }
      const m = String(fd.get("aut_sin_visita") ?? "").trim();
      if (m.length < MOTIVO_MIN) throw new Error(`Escribí el motivo de la entrega sin visita (al menos ${MOTIVO_MIN} letras).`);
      extra.autorizaciones = [...extra.autorizaciones ?? [], { regla: "SIN_VISITA", motivo: m }];
      filas.push([REGLAS.SIN_VISITA, m, "ambar"]);
      alertas.push(["Se entrega sin visita al domicilio: va con la autorización del Administrador y queda con su nombre.", "ambar"]);
    } else if (dom?.estado === "VERIFICADO") {
      filas.push(["Domicilio", lineaDomicilio(dom)[0]]);
    }
    if (evalVencida) {
      if (fd.get("evaluacion") !== "on") throw new Error(`La evaluación del cliente tiene más de ${PARAM.dias_evaluacion} días o no está: marcá que lo evaluaste hoy.`);
      extra.evaluacion = true;
      filas.push(["Evaluación del cliente", "Renovada hoy"]);
    }
    if (tope) {
      if (!puede(1)) throw new Error(`Pasa el tope de ${fmt(PARAM.tope_cliente)} por cliente: la entrega la tiene que hacer un Administrador, con su autorización.`);
      const m = String(fd.get("aut_tope") ?? "").trim();
      if (m.length < MOTIVO_MIN) throw new Error(`Escribí el motivo de la autorización del tope (al menos ${MOTIVO_MIN} letras).`);
      extra.autorizaciones = [...extra.autorizaciones ?? [], { regla: "TOPE_CLIENTE", motivo: m }];
      filas.push([REGLAS.TOPE_CLIENTE, m, "ambar"]);
      alertas.push([`Pasa el tope de ${fmt(PARAM.tope_cliente)} por cliente (quedaría con ${fmt(quedaria)}): va con la autorización del Administrador.`, "ambar"]);
    }
    return { extra, filas, alertas };
  };
  return { html, leerEntrega };
}
async function vistaPrestamo(pr, opciones = {}) {
  const [p] = await leer(sb.from("proyecciones_prestamo").select("*").eq("prestamo_id", pr));
  const [ag] = await leer(sb.from("aggregates").select("estado_json").eq("aggregate_id", pr));
  const clientes = await nombresClientes();
  if (!p) {
    aviso("No se encontró el préstamo.", "error");
    return vistaPrestamos();
  }
  const par = ag?.estado_json?.dinero?.parametros;
  const din = ag?.estado_json?.dinero?.estado;
  const listaCajas = ["aprobado", ...COBRABLES].includes(p.estado) ? await cajas() : [];
  const opcionesCaja = listaCajas.map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join("");
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Préstamos</button></p>
    <h2>${esc(clientes.get(p.cliente_id)?.nombre ?? "Préstamo")} ${est(p.estado)}</h2>
    ${p.cliente_id && puede(3) ? `<p><button class="secundario" id="ir-ficha">Ficha del cliente</button></p>` : ""}
    <div class="datos">
      <span>Monto solicitado</span><span>${fmt(p.monto_solicitado)}</span>
      <span>Monto aprobado</span><span>${fmt(p.monto_aprobado)}</span>
      <span>Saldo de capital</span><span>${fmt(p.saldo_capital)}</span>
      ${par ? `<span>Cuota</span><span>${fmt(par.cuota_red ?? par.cuota)} (${esc(par.n_cuotas)} cuotas, ${esc(par.frecuencia)})</span>
      <span>${par.modo === "manual" ? "Tasa mensual resultante" : "Tasa mensual"}</span><span>${pct(par.modo === "manual" ? par.tasa_implicita_mensual : par.tasa_aplicada, 2)}</span>
      <span>Desembolso</span><span>${fecha(par.fecha_desembolso)}</span>
      ${par.modo === "manual" ? `<span>Primer pago</span><span>${fecha(par.primer_pago)}</span>` : ""}` : ""}
      ${din ? `<span>Pagado hasta</span><span>${esc(din.fecha_corte)}</span>` : ""}
    </div>
    ${opciones.ticket && TICKET_ESTADOS.includes(p.estado) ? `<div class="alerta a-verde" id="ticket-entrega"><p><strong>Préstamo entregado.</strong> Podés mandarle al cliente el ticket con los datos del préstamo y sus cuotas.</p>
      <p><button type="button" id="b-ticket-entrega">Ticket para el cliente</button></p></div>` : ""}
    <div id="acciones"></div>
    <h3>Historial</h3>
    <div id="historial"><p class="pista">Leyendo…</p></div>
    <h3>Constancias</h3>
    <div id="constancias"><p class="pista">Leyendo…</p></div>
    ${din || par ? `<h3>Documentos</h3><div id="documentos"><p class="pista">Leyendo…</p></div>` : ""}
    <section><h3>Comprobantes</h3>
    <div id="comprobantes-prestamo"><p class="pista">Leyendo…</p></div></section>`;
  cargarHistorial(pr);
  cargarConstancias(pr);
  if (din || par) cargarDocumentos(p, !!par);
  atarTicket($("#b-ticket-entrega"), pr);
  cargarComprobantesPrestamo(pr);
  $("#volver").addEventListener("click", () => vistaPrestamos().catch((err) => aviso(err.message, "error")));
  $("#ir-ficha")?.addEventListener("click", () => vistaFicha(p.cliente_id).catch((err) => aviso(err.message, "error")));
  const acc = $("#acciones");
  const recargar = () => vistaPrestamo(pr);
  if (p.estado === "solicitado") {
    acc.innerHTML = puede(2) ? `<p class="pista">Esta solicitud se aprueba o se rechaza en su pantalla.</p><p><button type="button" id="ir-aprobar">Aprobar o rechazar la solicitud</button></p>` : `<p class="pista">Esta solicitud la aprueba o la rechaza un Supervisor o el Administrador.</p>`;
    $("#ir-aprobar")?.addEventListener("click", () => vistaAprobarSolicitud(pr).catch((err) => aviso(err.message, "error")));
  } else if (p.estado === "aprobado" && !puede(2)) {
    acc.innerHTML = `<p class="pista">Aprobado, falta la entrega. La entrega la hace un Supervisor o el Administrador.</p>`;
  } else if (p.estado === "aprobado" && (await leer(sb.rpc("modo_prestamo_app", { p_prestamo_id: pr })))[0]?.modo === "manual") {
    const [md] = await leer(sb.rpc("modo_prestamo_app", { p_prestamo_id: pr }));
    const n = Number(ag?.estado_json?.numero_cuotas);
    const hoy = hoyNegocio();
    const ren = await renovacionDelNuevo(pr);
    const renueva = Boolean(ren?.abierto);
    if (renueva && ren.razon) {
      acc.innerHTML = `<p class="alerta a-ambar">Este préstamo renueva a ${esc(refPrestamo(ren.prestamo_viejo))}: ${esc(ren.razon)}</p>`;
      return;
    }
    const ce = await controlesEntrega(pr, p.cliente_id, p.monto_aprobado, ag?.estado_json, renueva ? ren.capital_viejo : 0);
    let ultEntrega = { extra: {}, filas: [], alertas: [] };
    const mora = renueva ? Number(ren.mora) : 0;
    const totalViejo = renueva ? Number(ren.cuotas_pendiente) + mora : 0;
    acc.innerHTML = `
      <form id="f-entrega-manual"><strong>${renueva ? "Renovar y entregar" : "Entregar"}</strong>
        ${ce.html}
        <div class="datos"><span>Cuotas</span><span>${cuotaN(n)} de ${fmt(md.cuota)}, ${esc(FRECUENCIA[md.frecuencia]?.toLowerCase() ?? md.frecuencia)}</span></div>
        <div class="fila">
          ${md.frecuencia === "mensual" ? `<label>Día fijo de pago (opcional) <input name="dia" type="number" min="1" max="31" inputmode="numeric"></label>` : ""}
          <label>Primer pago <input name="primer" type="date" value="${primerPagoSugerido(hoy, md.frecuencia, null)}" required></label>
        </div>
        <div class="fila">
          <label>Sale de <select name="caja" required>${opcionesCaja}</select></label>
          <label>Entrega <select name="metodo"><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="deposito">Depósito</option><option value="giro">Giro</option></select></label>
        </div>
        ${renueva ? "" : htmlReparto()}
        ${renueva ? `<fieldset id="renovacion"><legend>Préstamo anterior ${esc(refPrestamo(ren.prestamo_viejo))}: se cobra entero</legend>
          <div class="datos"><span>Cuotas que faltan</span><span>${fmt(ren.cuotas_pendiente)}</span>
            <span>Mora</span><span>${fmt(mora)}</span></div>
          ${mora > 0 ? `<label><span><input type="checkbox" name="perdonar"${ren.es_admin ? "" : " disabled"}> Perdonar la mora (${fmt(mora)})</span></label>
            ${ren.es_admin ? `<label data-perdonar hidden>Por qué se perdona <input name="motivo_mora" maxlength="500" autocomplete="off"></label>` : `<p class="pista">La mora se cobra entera. Perdonarla lo hace solo el Administrador.</p>`}` : ""}
          ${ren.con_descuento ? `<label>Descuento por cancelación (opcional, hasta ${fmt(ren.tope_descuento)}${ren.es_admin ? "" : `, el ${esc(String(ren.pct_sin_admin))}% del interés que falta`}) <input name="descuento" inputmode="numeric" autocomplete="off"></label>
            <label data-desc hidden>Motivo del descuento <input name="motivo_descuento" maxlength="500" autocomplete="off"></label>
            <p class="pista">El descuento sale solo del interés de las cuotas que no vencieron, nunca del capital ni del seguro.</p>` : ""}
          <p id="ren-neto" class="pista"></p></fieldset>` : ""}
        <div id="resumen-entrega"></div>
        <div><button type="submit">${renueva ? "Renovar y entregar" : `Entregar ${fmt(p.monto_aprobado)}`}</button></div></form>`;
    const f = $("#f-entrega-manual");
    if (!renueva) atarReparto(f, () => Number(p.monto_aprobado));
    const renCobro = () => {
      if (!renueva) return { cobro: 0, desc: 0, perdona: false };
      const perdona = Boolean(f.elements.perdonar?.checked);
      let desc = 0;
      try {
        desc = f.elements.descuento?.value ? entero(f.elements.descuento.value) : 0;
      } catch {
        desc = 0;
      }
      return { cobro: totalViejo - (perdona ? mora : 0) - desc, desc, perdona };
    };
    const renPintar = () => {
      if (!renueva) return;
      const { cobro, desc, perdona } = renCobro();
      const dif = Number(p.monto_aprobado) - cobro;
      f.querySelector("[data-perdonar]")?.toggleAttribute("hidden", !perdona);
      f.querySelector("[data-desc]")?.toggleAttribute("hidden", !(desc > 0));
      $("#ren-neto").innerHTML = `Se cobra del anterior: <strong>${fmt(cobro)}</strong>. Se entrega el nuevo: <strong>${fmt(p.monto_aprobado)}</strong>. ${dif >= 0 ? `Sale de la cuenta: <strong>${fmt(dif)}</strong>.` : `El cliente pone la diferencia: <strong>${fmt(-dif)}</strong>.`}`;
    };
    if (renueva) {
      f.addEventListener("input", renPintar);
      f.addEventListener("change", renPintar);
      renPintar();
    }
    let tocado = false;
    const sim = async () => {
      const dia = f.elements.dia?.value ? Number(f.elements.dia.value) : null;
      const s = await leer(sb.rpc("simular_prestamo_nuevo", {
        p_modo: "manual",
        p_monto: Number(p.monto_aprobado),
        p_cuotas: n,
        p_frecuencia: md.frecuencia,
        p_cuota: Number(md.cuota),
        p_tasa_mensual: null,
        p_primer_pago: f.elements.primer.value || null,
        p_dia_fijo: dia
      }));
      $("#resumen-entrega").innerHTML = htmlResumen(s, "manual");
      return s;
    };
    f.addEventListener("input", (e) => {
      if (e.target.name === "primer") tocado = true;
      if (e.target.name === "dia" && !tocado) f.elements.primer.value = primerPagoSugerido(hoy, md.frecuencia, f.elements.dia.value ? Number(f.elements.dia.value) : null);
      sim().catch((err) => aviso(err.message, "error"));
    });
    sim().catch(() => {
    });
    formulario(f, renueva ? "credito_renovar_entregar" : "credito_desembolsar_manual", (fd) => {
      ultEntrega = ce.leerEntrega(fd);
      if (renueva) {
        const { cobro, desc, perdona } = renCobro();
        if (desc < 0) throw new Error("El descuento no puede ser negativo.");
        if (desc > Number(ren.tope_descuento)) throw new Error(`El descuento llega hasta ${fmt(ren.tope_descuento)}.${ren.es_admin ? "" : " Para más, lo hace el Administrador."}`);
        const md2 = String(fd.get("motivo_descuento") ?? "").trim();
        if (desc > 0 && md2.length < MOTIVO_MIN) throw new Error(`Escribí el motivo del descuento (al menos ${MOTIVO_MIN} letras).`);
        const mm = String(fd.get("motivo_mora") ?? "").trim();
        if (perdona && mm.length < MOTIVO_MIN) throw new Error(`Escribí por qué se perdona la mora (al menos ${MOTIVO_MIN} letras).`);
        if (!(cobro > 0)) throw new Error("No queda nada para cobrar del préstamo anterior: revisá el descuento.");
        return {
          prestamo_id: pr,
          instrumento_id: fd.get("caja"),
          forma: fd.get("metodo"),
          importe_cobro: cobro,
          ...desc > 0 ? { descuento: desc, motivo_descuento: md2 } : {},
          ...perdona ? { perdonar_mora: true, motivo_mora: mm } : {},
          entrega: { modo: "manual", primer_pago: String(fd.get("primer")), dia_fijo: fd.get("dia") ? entero(fd.get("dia")) : null },
          ...ultEntrega.extra
        };
      }
      const reparto = leerReparto(fd, Number(p.monto_aprobado));
      return {
        prestamo_id: pr,
        ...reparto ? { reparto } : { instrumento_id: fd.get("caja"), metodo_entrega: fd.get("metodo") },
        primer_pago: String(fd.get("primer")),
        dia_fijo: fd.get("dia") ? entero(fd.get("dia")) : null,
        ...ultEntrega.extra
      };
    }, () => vistaPrestamo(pr, { ticket: true }), async (d) => {
      const s = await sim();
      if (!s?.ok) throw new Error(s?.error ?? "Revisá la fecha del primer pago.");
      const plazo = avisosPlazo(s);
      if (renueva) {
        const ahora = await renovacionDelNuevo(pr);
        if (!ahora?.abierto || ahora.razon || Number(ahora.cuotas_pendiente) !== Number(ren.cuotas_pendiente) || Number(ahora.mora) !== mora || Number(ahora.tope_descuento) !== Number(ren.tope_descuento)) {
          await vistaPrestamo(pr);
          aviso("La deuda del préstamo anterior cambió. Revisá los nuevos importes antes de confirmar.", "error");
          return false;
        }
      }
      const perdona = Boolean(d.perdonar_mora);
      const descV = Number(d.descuento ?? 0);
      const difV = Number(p.monto_aprobado) - Number(d.importe_cobro ?? 0);
      return revisarAntes({
        titulo: "Revisá antes de entregar",
        alertas: [...ultEntrega.alertas, ...plazo.alertas, ...renueva ? [["El préstamo anterior queda cancelado y se entrega el nuevo, en una sola operación. No se puede anular directamente. Cualquier corrección requiere el procedimiento autorizado.", "ambar"]] : []],
        filas: [
          ["Cliente", clientes.get(p.cliente_id)?.nombre ?? "-"],
          ["Monto a entregar", fmt(s.monto)],
          ["Cuotas", `${cuotaN(s.cuotas)} de ${fmt(s.cuota)}`],
          ["Total a pagar", fmt(s.total)],
          plazo.fila,
          ["Tasa mensual resultante", pct(s.tasa_mensual), plazo.tasaAlta ? "ambar" : void 0],
          ["Primer pago", fecha(s.vencimientos[0]), plazo.pronto ? "ambar" : void 0],
          ["Último pago", fecha(s.vencimientos[s.vencimientos.length - 1])],
          // Renovar v0.1.1 (dictamen A): la ventana muestra siempre todos los importes, aunque sean cero.
          ...renueva ? [
            ["Renueva", refPrestamo(ren.prestamo_viejo), "ambar"],
            ["Total del préstamo anterior", fmt(totalViejo)],
            ["Mora original", fmt(mora)],
            ["Mora cobrada", fmt(perdona ? 0 : mora)],
            ["Mora perdonada", fmt(perdona ? mora : 0), perdona ? "ambar" : void 0],
            ...perdona ? [["Por qué se perdona", d.motivo_mora]] : [],
            ["Descuento", fmt(descV), descV > 0 ? "ambar" : void 0],
            ...descV > 0 ? [["Motivo del descuento", d.motivo_descuento]] : [],
            ["Total cobrado", fmt(d.importe_cobro)],
            ["Capital nuevo", fmt(p.monto_aprobado)],
            [difV >= 0 ? "Diferencia: sale de la cuenta" : "Diferencia: el cliente pone", fmt(Math.abs(difV))],
            ["Entra y sale por", `${listaCajas.find((c) => c.id === d.instrumento_id)?.nombre ?? "Caja"}, ${formaEntrega(d.forma)}`]
          ] : filasSaleDe(d, listaCajas),
          ...ultEntrega.filas
        ],
        confirmar: renueva ? "Renovar y entregar" : "Entregar"
      });
    });
  } else if (p.estado === "aprobado" && (await renovacionDelNuevo(pr))?.abierto) {
    acc.innerHTML = `<p class="alerta a-ambar">Este préstamo renueva a otro que sigue abierto. Por ahora la pantalla renueva entregando un préstamo por valor de cuota; para este, por tasa, va en la próxima versión.</p>`;
  } else if (p.estado === "aprobado") {
    const ce = await controlesEntrega(pr, p.cliente_id, p.monto_aprobado, ag?.estado_json);
    const [cond] = await leer(sb.rpc("condiciones_aprobadas", { p_prestamo_id: pr })).catch(() => []);
    const tasaAprobada = cond ? Number(cond.tasa_mensual) : null;
    const textoTasa = (t) => String(Math.round(t * 1e6) / 1e4).replace(".", ",");
    let ultEntrega = { extra: {}, filas: [], alertas: [] };
    acc.innerHTML = `
      <form id="f-desembolso"><strong>Entregar</strong>
        ${ce.html}
        ${cond ? `<p class="pista" id="cond-aprobadas">Aprobado con ${esc(textoTasa(tasaAprobada))} % mensual, ${esc(FRECUENCIA[cond.frecuencia]?.toLowerCase() ?? cond.frecuencia)}. Cambiarlo pide la autorización del Administrador con motivo.</p>` : `<p class="alerta a-ambar" id="cond-aprobadas">La aprobación no guardó la tasa ni la frecuencia (se aprobó con una versión anterior). Para entregar hace falta la autorización del Administrador con motivo.</p>`}
        <label>Sale de <select name="caja" required>${opcionesCaja}</select></label>
        <div class="fila">
          <label>Tasa mensual (%) <input name="tasa" inputmode="decimal" required value="${cond ? esc(textoTasa(tasaAprobada)) : ""}"></label>
          <label>Frecuencia <select name="frecuencia">${["mensual", "quincenal", "semanal"].map((f) => `<option${cond?.frecuencia === f ? " selected" : ""}>${f}</option>`).join("")}</select></label>
          <label>Entrega <select name="metodo"><option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="deposito">Depósito</option><option value="giro">Giro</option></select></label>
          <label>Comisión de envío <input name="comision" inputmode="numeric" value="0"></label>
        </div>
        <label data-cambio${cond ? " hidden" : ""}>Motivo del cambio (autorización del Administrador) <input name="aut_cambio" maxlength="300" autocomplete="off"></label>
        ${htmlReparto()}
        <div><button type="submit">Entregar ${fmt(p.monto_aprobado)}</button></div></form>`;
    const fDes = $("#f-desembolso");
    const totalSale = () => {
      try {
        return Number(p.monto_aprobado) + (entero(fDes.elements.comision.value || 0) || 0);
      } catch {
        return Number(p.monto_aprobado);
      }
    };
    atarReparto(fDes, totalSale);
    const leerTasa = (fd) => Number(String(fd.get("tasa")).replace(",", ".")) / 100;
    const hayCambio = (fd) => !cond || Math.round(leerTasa(fd) * 1e6) !== Math.round(tasaAprobada * 1e6) || fd.get("frecuencia") !== cond.frecuencia;
    fDes.addEventListener("input", () => {
      fDes.querySelector("[data-cambio]").hidden = !hayCambio(new FormData(fDes));
    });
    formulario(fDes, "credito_desembolsar", (fd) => {
      const leida = leerTasa(fd);
      if (!Number.isFinite(leida) || leida < 0) throw new Error("Revisa la tasa.");
      const cambio = hayCambio(fd);
      const tasa = cambio ? leida : tasaAprobada;
      ultEntrega = ce.leerEntrega(fd);
      if (cambio) {
        if (!puede(1)) throw new Error("Cambiar la tasa o la frecuencia aprobadas lo autoriza solo el Administrador: dejalas como se aprobaron o pedí que entregue un Administrador.");
        const m = String(fd.get("aut_cambio") ?? "").trim();
        if (m.length < MOTIVO_MIN) throw new Error(`Escribí el motivo del cambio de tasa o frecuencia (al menos ${MOTIVO_MIN} letras).`);
        const antes = cond ? `${textoTasa(tasaAprobada)} % ${cond.frecuencia}` : "sin guardar";
        ultEntrega = {
          extra: { ...ultEntrega.extra, autorizaciones: [...ultEntrega.extra.autorizaciones ?? [], { regla: "CAMBIO_CONDICIONES", motivo: m }] },
          filas: [...ultEntrega.filas, ["Aprobado con", antes, "ambar"], [REGLAS.CAMBIO_CONDICIONES, m, "ambar"]],
          alertas: [...ultEntrega.alertas, [cond ? "La tasa o la frecuencia no son las aprobadas: va con la autorización del Administrador." : "La aprobación no guardó la tasa ni la frecuencia: va con la autorización del Administrador.", "ambar"]]
        };
      }
      const comision = entero(fd.get("comision") || 0);
      const reparto = leerReparto(fd, Number(p.monto_aprobado) + comision);
      return {
        prestamo_id: pr,
        ...reparto ? { reparto } : { instrumento_id: fd.get("caja"), metodo_entrega: fd.get("metodo") },
        tasa,
        frecuencia: fd.get("frecuencia"),
        comision_envio: comision,
        ...ultEntrega.extra
      };
    }, () => vistaPrestamo(pr, { ticket: true }), async (d) => {
      const n = Number(ag?.estado_json?.numero_cuotas);
      let s = null;
      if (Number.isInteger(n) && n >= 1) {
        s = await leer(sb.rpc("simular_prestamo_nuevo", {
          p_modo: "frances",
          p_monto: Number(p.monto_aprobado),
          p_cuotas: n,
          p_frecuencia: d.frecuencia,
          p_cuota: null,
          p_tasa_mensual: d.tasa,
          p_primer_pago: null,
          p_dia_fijo: null
        }));
        if (!s?.ok) throw new Error(s?.error ?? "Revisá la tasa y la frecuencia.");
      }
      const plazo = s ? avisosPlazo(s) : { fila: null, alertas: [], tasaAlta: d.tasa > TASA_ALTA, pronto: false };
      const alertas = [...ultEntrega.alertas, ...plazo.alertas];
      if (!s) {
        alertas.push(["No se pudo calcular el resumen de las cuotas. Revisá la tasa con cuidado.", "ambar"]);
        if (plazo.tasaAlta) alertas.push([`La tasa mensual es ${pct(d.tasa)}, más de ${pct(TASA_ALTA, 0)}.`, "ambar"]);
      }
      return revisarAntes({
        titulo: "Revisá antes de entregar",
        filas: [
          ["Cliente", clientes.get(p.cliente_id)?.nombre ?? "-"],
          ["Monto a entregar", fmt(p.monto_aprobado)],
          ["Tasa mensual", pct(d.tasa), plazo.tasaAlta ? "ambar" : void 0],
          ...s ? [
            ["Cuotas", `${cuotaN(s.cuotas)} de ${fmt(s.cuota)}, ${FRECUENCIA[s.frecuencia].toLowerCase()}`],
            ["Total a pagar", fmt(s.total)],
            ["Interés", `${fmt(s.interes)} (${pct(s.interes / s.monto)})`],
            plazo.fila,
            ["Primer pago", fecha(s.vencimientos[0]), plazo.pronto ? "ambar" : void 0],
            ["Último pago", fecha(s.vencimientos[s.vencimientos.length - 1])]
          ] : [["Frecuencia", FRECUENCIA[d.frecuencia] ?? d.frecuencia]],
          ...d.comision_envio ? [["Comisión de envío", fmt(d.comision_envio)]] : [],
          ...filasSaleDe(d, listaCajas),
          ...ultEntrega.filas
        ],
        alertas,
        confirmar: "Entregar"
      });
    });
  } else if (COBRABLES.includes(p.estado) && !puede(4)) {
    acc.innerHTML = `<p class="pista">Los pagos los registran el Cajero, el Operador, el Supervisor o el Administrador.</p>`;
  } else if (COBRABLES.includes(p.estado)) {
    const c = await cobroDe(pr);
    const atraso = c && Number(c.dias_atraso) > 0;
    let cierre = null;
    try {
      [cierre] = await leer(sb.rpc("para_cerrar_prestamo", { p_prestamo_id: pr }));
    } catch {
      cierre = null;
    }
    const paraCerrar = cierre && Number(cierre.total) > 0 ? Number(cierre.total) : null;
    const sugeridoBase = c ? aPagarHoy(c) : Number(par?.cuota_red ?? par?.cuota ?? 0);
    const menosQueCuota = paraCerrar !== null && (!(sugeridoBase > 0) || sugeridoBase > paraCerrar);
    const sugerido = menosQueCuota ? paraCerrar : sugeridoBase;
    acc.innerHTML = `
      <form id="f-pago"><strong>Registrar pago de hoy</strong>
        ${c ? `<div class="datos">
          ${atraso ? `<span>Días de atraso</span><span class="t-rojo">${c.dias_atraso}</span>
          <span>Para quedar al día</span><span>${fmt(c.vencido)}</span>
          <span>Mora de hoy</span><span>${c.en_gracia ? `0 (gracia de ${c.dias_gracia} días)` : fmt(c.mora)}</span>
          <span>Total para quedar al día</span><span><strong>${fmt(aPagarHoy(c))}</strong></span>` : Number(c.vence_hoy) > 0 ? `<span>Vence hoy</span><span>${fmt(c.vence_hoy)}</span>` : c.proximo_venc ? `<span>Próxima cuota</span><span>${fmt(Number(c.vence_manana) > 0 ? c.vence_manana : c.proximo_monto)}, el ${fecha(Number(c.vence_manana) > 0 ? sumarDias(hoyNegocio(), 1) : c.proximo_venc)}</span>` : ""}
        </div>
        ${atraso && c.modo === "frances" && Number(c.mora) > 0 ? `<p class="pista">Con mora, este cobro lo registra un Supervisor o el Administrador. La mora se cobra entera o se exonera una parte con motivo.</p>` : ""}
        ${atraso && c.modo === "manual" && Number(c.mora) > 0 ? `<p class="pista">El pago cubre primero lo vencido, después la mora y después el resto. Lo que falte de mora queda pendiente.</p>` : ""}` : `<p class="alerta a-ambar">No se pudo leer lo que toca pagar hoy. La base controla igual al registrar.</p>`}
        ${paraCerrar !== null ? `<p class="pista" id="para-cerrar">Para cerrar el préstamo hoy: <strong>${fmt(paraCerrar)}</strong>${Number(cierre.mora) > 0 ? ` (con ${fmt(cierre.mora)} de mora)` : ""}. Es lo máximo que se puede cobrar.${menosQueCuota ? " Le queda menos de lo que se cobraría: el importe propuesto cierra el préstamo." : ""}</p>` : ""}
        <label>Forma de pago ${selectForma()}</label>
        <label>Entra a <select name="caja" required>${opcionesCaja}</select></label>
        <label>Importe que entrega el cliente <input name="importe" inputmode="numeric" value="${sugerido || ""}" required></label>
        ${htmlReparto(false)}
        ${c && Number(c.mora) > 0 && puede(2) ? `<details><summary>Exonerar mora (Supervisor hasta la mitad; más, el Administrador)</summary>
          <label>Monto a exonerar <input name="exonerada" inputmode="numeric" autocomplete="off"></label>
          <label>Motivo <input name="motivo" maxlength="500" autocomplete="off"></label>
          <p class="pista">El importe que entrega el cliente baja en lo que se exonera. Queda con tu nombre y el motivo.</p></details>` : ""}
        <fieldset class="excusa"><legend>Excusa del cliente, si es un pago parcial</legend>
          <label>Excusa <select name="excusa"><option value="">${p.estado === "en_negociacion" ? "El pago cancela el préstamo (sin excusa)" : "Paga completo (sin excusa)"}</option>
            ${Object.entries(EXCUSAS_PARCIAL).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join("")}</select></label>
          <label>Detalle <input name="excusa_detalle" maxlength="300" autocomplete="off" placeholder="Opcional; con «Otra», obligatorio"></label>
          <p class="pista">${p.estado === "en_negociacion" ? "Está en negociación: si paga solo una parte, hay que anotar la excusa que dio." : "Si paga menos que la cuota, o quedan cuotas vencidas sin pagar, es un pago parcial: hay que anotar la excusa que dio."} Queda en el pago con tu nombre.</p></fieldset>
        <div><button type="submit">Registrar pago</button></div></form>`;
    const nombre = clientes.get(p.cliente_id)?.nombre ?? "-";
    const importeDe = (v) => {
      try {
        return entero(String(v ?? "").trim() || 0) || 0;
      } catch {
        return 0;
      }
    };
    atarReparto($("#f-pago"), () => importeDe($("#f-pago").elements.importe.value));
    formulario($("#f-pago"), "pago_registrar", (fd) => {
      const exTxt = String(fd.get("exonerada") ?? "").trim();
      const exonerada = exTxt ? entero(exTxt) : 0;
      const motivo = String(fd.get("motivo") ?? "").trim();
      if (exonerada < 0) throw new Error("El monto a exonerar no puede ser negativo.");
      if (exonerada > 0 && motivo.length < MOTIVO_MIN) throw new Error(`Escribí el motivo de la exoneración (al menos ${MOTIVO_MIN} letras).`);
      if (!exonerada && motivo) throw new Error("Escribiste un motivo sin monto a exonerar.");
      const excusa = String(fd.get("excusa") ?? "");
      const detalle = String(fd.get("excusa_detalle") ?? "").trim();
      if (excusa && !EXCUSAS_PARCIAL[excusa]) throw new Error("Esa excusa no está en la lista.");
      if (!excusa && detalle) throw new Error("Escribiste un detalle sin elegir la excusa.");
      if (excusa === "OTRA" && detalle.length < MOTIVO_MIN) throw new Error(`Con «Otra», escribí cuál fue la excusa (al menos ${MOTIVO_MIN} letras).`);
      const importe = entero(fd.get("importe"));
      if (paraCerrar !== null && importe > paraCerrar - exonerada) {
        throw new Error(`El importe pasa lo que falta para cerrar el préstamo: hoy son ${fmt(paraCerrar - exonerada)}.`);
      }
      const reparto = leerReparto(fd, importe);
      return {
        prestamo_id: pr,
        ...reparto ? { reparto } : { instrumento_id: fd.get("caja"), forma: fd.get("forma") },
        importe,
        ...exonerada ? { mora_exonerada: exonerada, motivo_exoneracion: motivo } : {},
        ...excusa ? { excusa, ...detalle ? { excusa_detalle: detalle } : {} } : {}
      };
    }, async (res) => {
      await recargar();
      const partes = ["Pago registrado. El recibo está abajo, en Documentos."];
      if (res?.paso_a_vencido) partes.push("El préstamo pasó a vencido por el atraso.");
      if (Number(res?.mora_cobrada) > 0) partes.push(`Se cobraron ${fmt(res.mora_cobrada)} de mora.`);
      if (Number(res?.mora_exonerada) > 0) partes.push(`Se exoneraron ${fmt(res.mora_exonerada)}.`);
      if (Number(res?.mora_pendiente) > 0) partes.push(`Queda mora pendiente: ${fmt(res.mora_pendiente)}.`);
      if (res?.cerro) partes.push("El préstamo quedó pagado.");
      else if (res?.volvio_a_vigente) partes.push("Quedó al día y volvió a vigente.");
      else if (res?.estado === "vencido") partes.push("Sigue vencido: todavía no está al día.");
      aviso(partes.join(" "), res?.estado === "vencido" || Number(res?.mora_pendiente) > 0 ? "atencion" : "ok");
    }, async (d) => {
      const filas = [["Cliente", nombre], ["Importe", fmt(d.importe)], ...filasSaleDe(d, listaCajas, "Entra a")];
      const alertas = [];
      if (c && atraso) filas.push(["Mora de hoy", c.en_gracia ? "0 (en gracia)" : fmt(c.mora)]);
      if (d.mora_exonerada) {
        filas.push(["Mora exonerada", fmt(d.mora_exonerada), "ambar"], ["Motivo", d.motivo_exoneracion]);
      }
      const entrega = d.importe + (d.mora_exonerada ?? 0);
      const cierra = paraCerrar !== null && entrega >= paraCerrar;
      const meta = c && aPagarHoy(c) > 0 ? paraCerrar !== null ? Math.min(aPagarHoy(c), paraCerrar) : aPagarHoy(c) : null;
      if (cierra) filas.push(["Cierra el préstamo", "Sí, es lo que falta hoy"]);
      const pareceParcial = p.estado === "en_negociacion" ? null : meta !== null ? entrega < meta : null;
      if (d.excusa) {
        filas.push(["Pago parcial, excusa", EXCUSAS_PARCIAL[d.excusa], "ambar"]);
        if (d.excusa_detalle) filas.push(["Detalle", d.excusa_detalle]);
        alertas.push([p.estado === "en_negociacion" ? "Si este pago cancela el préstamo, la base lo frena: en ese caso va sin excusa." : "Si este pago completa la cuota, deja al día o cancela el préstamo, la base lo frena: en ese caso va sin excusa.", "ambar"]);
      } else if (pareceParcial) {
        alertas.push([`Parece un pago parcial (menos de ${fmt(meta)}): sin la excusa del cliente, la base no lo registra. Volvé y elegila.`, "ambar"]);
      }
      if (c && atraso && !cierra && entrega < aPagarHoy(c)) {
        alertas.push([`No alcanza para quedar al día (${fmt(aPagarHoy(c))}): el préstamo sigue atrasado.`, "ambar"]);
      }
      return revisarAntes({ titulo: "Revisá el pago", filas, alertas, confirmar: "Registrar pago" });
    });
    $("#f-pago").insertAdjacentHTML("afterend", `<h3>Gestiones de cobro</h3><div id="gestiones"><p class="pista">Leyendo…</p></div>`);
    cargarGestiones(pr);
    await agregarCancelarConDescuento(
      pr,
      nombre,
      opcionesCaja,
      (id) => listaCajas.find((x) => x.id === id)?.nombre ?? "Caja",
      recargar
    );
    agregarDevolverPago(pr, recargar);
    await agregarRenovar(acc, p);
    if (opciones?.cobrar) $("#f-pago").scrollIntoView({ block: "start" });
  }
  if (p.estado === "aprobado" && puede(1)) agregarCierreSinEntrega(acc, p, clientes.get(p.cliente_id)?.nombre ?? "(sin nombre)", recargar);
}
async function agregarCancelarConDescuento(pr, nombre, opcionesCaja, nombreCaja, recargar) {
  let dp = null;
  try {
    [dp] = await leer(sb.rpc("descuento_posible", { p_prestamo_id: pr }));
  } catch {
    return;
  }
  if (!dp || !dp.puede) return;
  const total = Number(dp.total_sin_descuento), fut = Number(dp.interes_futuro), tope = Number(dp.tope_mi_rol);
  $("#f-pago").insertAdjacentHTML("afterend", `
    <form id="f-descuento"><strong>Cancelar con descuento</strong>
      <div class="datos">
        <span>Para cancelar hoy, sin descuento</span><span id="d-sin">${fmt(total)}</span>
        ${Number(dp.mora) > 0 ? `<span>De eso, mora</span><span>${fmt(dp.mora)}</span>` : ""}
        <span>Interés de las cuotas sin vencer</span><span id="d-fut">${fmt(fut)}</span>
        <span>Tu tope de descuento</span><span id="d-tope">${fmt(tope)}${dp.es_admin ? " (todo ese interés)" : ` (${esc(String(dp.pct_sin_admin))}% de ese interés)`}</span></div>
      <p class="pista">El descuento sale solo del interés de las cuotas que todavía no vencen, nunca del capital ni del seguro.
        El cliente paga el resto y el préstamo queda cancelado.${dp.es_admin ? "" : " Para un descuento mayor, lo hace el Administrador."}</p>
      <label>Descuento <input name="descuento" inputmode="numeric" autocomplete="off" required></label>
      <label>Motivo del descuento <input name="motivo_descuento" minlength="10" maxlength="500" autocomplete="off" required></label>
      <label>Forma de pago ${selectForma()}</label>
      <label>Entra a <select name="caja" required>${opcionesCaja}</select></label>
      <p class="pista" id="d-paga">Paga: ${fmt(total)}</p>
      <div><button type="submit">Cancelar con descuento</button></div></form>`);
  const f = $("#f-descuento");
  f.elements.descuento.addEventListener("input", () => {
    let d = 0;
    try {
      d = entero(f.elements.descuento.value || 0);
    } catch {
      d = 0;
    }
    $("#d-paga").textContent = d > 0 && d <= Math.min(fut, tope) ? `Paga: ${fmt(total - d)}` : `Paga: ${fmt(total)}`;
  });
  formulario(f, "pago_con_descuento", (fd) => {
    const desc = entero(fd.get("descuento"));
    if (!(desc > 0)) throw new Error("Poné el descuento (mayor que cero).");
    if (desc > fut) throw new Error(`El descuento pasa el interés de las cuotas sin vencer (${fmt(fut)}). El capital y el seguro no se descuentan.`);
    if (desc > tope) throw new Error(`Tu rol descuenta hasta ${fmt(tope)}. Para más, lo hace el Administrador.`);
    const motivo = String(fd.get("motivo_descuento") ?? "").trim();
    if (motivo.length < MOTIVO_MIN) throw new Error(`Escribí el motivo del descuento (al menos ${MOTIVO_MIN} letras).`);
    return {
      prestamo_id: pr,
      instrumento_id: fd.get("caja"),
      forma: fd.get("forma"),
      importe: total - desc,
      descuento: desc,
      motivo_descuento: motivo
    };
  }, async (res) => {
    await recargar();
    aviso(`Préstamo cancelado con ${fmt(res?.descuento ?? 0)} de descuento. El recibo está abajo, en Documentos.`, "ok");
  }, (d) => revisarAntes({
    titulo: "Revisá la cancelación con descuento",
    filas: [
      ["Cliente", nombre],
      ["Sin descuento", fmt(total)],
      ["Descuento", fmt(d.descuento), "ambar"],
      ["Motivo", d.motivo_descuento],
      ["Paga", fmt(d.importe)],
      ["Entra a", `${nombreCaja(d.instrumento_id)}, ${formaEntrega(d.forma)}`]
    ],
    alertas: [["El préstamo queda cancelado. El descuento queda con tu nombre y el motivo, y no se puede deshacer.", "ambar"]],
    confirmar: "Cancelar con descuento"
  }));
}
async function agregarRenovar(acc, p) {
  if (!puede(3)) return;
  let r = null;
  try {
    [r] = await leer(sb.rpc("renovacion_posible", { p_prestamo_id: p.prestamo_id }));
  } catch {
    return;
  }
  if (!r || !acc.isConnected) return;
  if (r.en_curso) {
    acc.insertAdjacentHTML("beforeend", `<div id="renovar"><strong>Renovar</strong><p class="pista">Ya tiene una renovación en curso: ${esc(refPrestamo(r.en_curso))}.</p>
      <p><button type="button" class="secundario" id="ir-renovacion">Ver la renovación</button></p></div>`);
    $("#ir-renovacion").addEventListener("click", () => vistaPrestamo(r.en_curso).catch((err) => aviso(err.message, "error")));
    return;
  }
  if (!r.puede) return;
  acc.insertAdjacentHTML("beforeend", `<div id="renovar"><strong>Renovar</strong>
    <p class="pista">Un préstamo nuevo para este cliente que cancela este. Hoy debe ${fmt(Number(r.cuotas_pendiente) + Number(r.mora))}${Number(r.mora) > 0 ? `, con ${fmt(r.mora)} de mora` : ""}.
      El nuevo pasa por solicitud y aprobación; al entregarlo se cobra este entero en la misma operación.</p>
    <p><button type="button" class="secundario" id="b-renovar">Renovar</button></p></div>`);
  $("#b-renovar").addEventListener("click", () => {
    marcarMenu("prestamos");
    vistaSolicitud(p.cliente_id, { prestamo_id: p.prestamo_id, cliente_id: p.cliente_id, debe: Number(r.cuotas_pendiente) + Number(r.mora), mora: Number(r.mora) }).catch((err) => aviso(err.message, "error"));
  });
}
function agregarCierreSinEntrega(acc, p, nombre, recargar) {
  acc.insertAdjacentHTML("beforeend", `
    <form id="f-cierre"><strong>Cerrar sin entregar</strong>
      <p class="pista">Si al final no se entrega. Solo lo puede hacer el Administrador, con el motivo escrito. No se puede deshacer.</p>
      <label>Por qué no se entrega <select name="razon" required><option value="">Elegí…</option>
        ${Object.entries(RAZONES_CIERRE).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join("")}</select></label>
      <label>Motivo <input name="motivo" maxlength="300" required></label>
      <div><button type="submit" class="secundario">Cerrar sin entregar</button></div></form>`);
  formulario($("#f-cierre"), "credito_rechazar", (fd) => {
    const razon = String(fd.get("razon") ?? "");
    if (!RAZONES_CIERRE[razon]) throw new Error("Elegí por qué no se entrega.");
    const motivo = String(fd.get("motivo") ?? "").trim();
    if (motivo.length < MOTIVO_MIN) throw new Error(`Escribí el motivo (${MOTIVO_MIN} letras como mínimo).`);
    return { prestamo_id: p.prestamo_id, razon, motivo };
  }, recargar, (d) => revisarAntes({
    titulo: "¿Cerrar este préstamo sin entregarlo?",
    filas: [
      ["Cliente", nombre],
      ["Monto aprobado", fmt(p.monto_aprobado)],
      ["Por qué", RAZONES_CIERRE[d.razon]],
      ["Motivo", d.motivo]
    ],
    alertas: [["No sale plata y el préstamo queda cerrado. No se puede deshacer: para prestarle después hay que cargar un préstamo nuevo.", "rojo"]],
    confirmar: "Cerrar sin entregar"
  }));
}
const TRAMOS = { "1_90": "1 a 90 días", "91_180": "91 a 180 días", mas_180: "más de 180 días" };
const PROMESA = { PENDIENTE: ["Promesa pendiente", "ambar"], CUMPLIDA: ["Promesa cumplida", "verde"], INCUMPLIDA: ["Promesa incumplida", "rojo"] };
const GESTION = { WHATSAPP: "WhatsApp", LLAMADA: "Llamada", PROMESA: "Promesa de pago", NOTA: "Nota" };
const PLANTILLA = { RECORDATORIO: "recordatorio", VENCE_HOY: "vence hoy", ATRASO: "atraso" };
const aPagarHoy = (c) => Number(c.dias_atraso) > 0 ? Number(c.vencido) + Number(c.mora) : Number(c.vence_hoy) > 0 ? Number(c.vence_hoy) : Number(c.vence_manana) > 0 ? Number(c.vence_manana) : Number(c.proximo_monto ?? c.cuota ?? 0);
function mensajeCobro(c, hoy) {
  const n = c.primer_nombre || "";
  if (Number(c.dias_atraso) > 0) {
    return { plantilla: "ATRASO", texto: `Hola ${n}, tu cuota de FinPrest está atrasada ${c.dias_atraso} ${Number(c.dias_atraso) === 1 ? "día" : "días"}.
- ${fmt(aPagarHoy(c))} Gs.
- para ponerte al día hoy ${fecha(hoy)}` };
  }
  if (Number(c.vence_hoy) > 0) return { plantilla: "VENCE_HOY", texto: `Hola ${n}, hoy vence tu cuota de FinPrest.
- ${fmt(c.vence_hoy)} Gs.
- hasta hoy ${fecha(hoy)}` };
  const f = Number(c.vence_manana) > 0 ? sumarDias(hoy, 1) : c.proximo_venc;
  const m = Number(c.vence_manana) > 0 ? c.vence_manana : c.proximo_monto;
  return { plantilla: "RECORDATORIO", texto: `Hola ${n}, te recuerdo tu próxima cuota de FinPrest.
- ${fmt(m)} Gs.
- hasta el ${fecha(f)}` };
}
function htmlCobro(c, hoy) {
  const wa = linkWhatsApp(c.whatsapp || c.telefono);
  const msg = mensajeCobro(c, hoy);
  const atraso = Number(c.dias_atraso) > 0;
  const prom = c.promesa_estado ? PROMESA[c.promesa_estado] : null;
  const mora = !atraso ? "" : c.en_gracia ? `<span class="pista">Sin mora todavía: la gracia es de ${c.dias_gracia} días. Desde el día ${Number(c.dias_gracia) + 1} de atraso la mora se cuenta desde el vencimiento.</span>` : Number(c.mora) > 0 ? `<span class="t-rojo">Mora de hoy: ${fmt(c.mora)}</span>` : "";
  return `<li class="cobro" data-pr="${c.prestamo_id}">
    <strong class="clic" data-ir="${c.prestamo_id}">${esc(c.nombre ?? "-")}</strong> ${est(c.estado)}
    ${atraso ? ` <span class="estado e-vencido">${c.dias_atraso} ${Number(c.dias_atraso) === 1 ? "día" : "días"} de atraso</span>` : ""}
    <div class="datos">
      ${atraso ? `<span>Para quedar al día</span><span>${fmt(c.vencido)}</span>` : ""}
      ${Number(c.vence_hoy) > 0 ? `<span>Vence hoy</span><span>${fmt(c.vence_hoy)}</span>` : ""}
      ${Number(c.vence_manana) > 0 ? `<span>Vence mañana</span><span>${fmt(c.vence_manana)}</span>` : ""}
      ${!atraso && !Number(c.vence_hoy) && !Number(c.vence_manana) && c.proximo_venc ? `<span>Próxima cuota</span><span>${fmt(c.proximo_monto)}, el ${fecha(c.proximo_venc)}</span>` : ""}
      ${atraso ? `<span>A cobrar hoy</span><span><strong>${fmt(aPagarHoy(c))}</strong></span>` : ""}
    </div>
    ${mora}
    ${prom ? `<p class="alerta a-${prom[1]}">${prom[0]}: ${fmt(c.promesa_monto)} para el ${fecha(c.promesa_fecha)}</p>` : ""}
    ${c.ultima_gestion ? `<span class="pista">Última gestión: ${esc(GESTION[c.ultima_gestion] ?? c.ultima_gestion)}, ${esc(fechaHora(c.ultima_gestion_en))}</span>` : ""}
    <p class="botones">
      ${!puede(4) ? `<button type="button" class="secundario" data-ver>Ver préstamo</button>` : `
      ${wa ? `<a class="boton" data-g="WHATSAPP" data-plantilla="${msg.plantilla}" href="${esc(`${wa}?text=${encodeURIComponent(msg.texto)}`)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
      ${c.telefono ? `<a class="boton" data-g="LLAMADA" href="tel:${esc(c.telefono)}">Llamar</a>` : ""}
      <button type="button" class="secundario" data-ver>Ver préstamo</button>
      <button type="button" data-cobrar="${c.prestamo_id}">Cobrar</button>
      <button type="button" class="secundario" data-promesa="${c.prestamo_id}">Promesa</button>`}
    </p>
    <form class="f-promesa" hidden><strong>Promesa de pago</strong>
      <p class="pista">Solo se anota: la mora corre igual. Se marca cumplida si paga ese monto hasta esa fecha.</p>
      <div class="fila"><label>Fecha <input type="date" name="fecha" min="${hoy}" max="${sumarDias(hoy, 365)}" required></label>
      <label>Monto <input name="monto" inputmode="numeric" value="${aPagarHoy(c) || ""}" required></label></div>
      <label>Nota <input name="nota" maxlength="500" autocomplete="off"></label>
      <div class="botones"><button type="submit">Anotar promesa</button><button type="button" class="secundario" data-cerrar>Cancelar</button></div></form>
  </li>`;
}
const PENDIENTES = "finprest_gestiones_pendientes";
function leerPendientes() {
  try {
    return JSON.parse(localStorage.getItem(PENDIENTES) ?? "[]");
  } catch {
    return [];
  }
}
function guardarPendientes(l) {
  localStorage.setItem(PENDIENTES, JSON.stringify(l));
}
function anotarGestion(pr, tipo, plantilla) {
  const p = { cmd: crypto.randomUUID(), dia: hoyNegocio(), datos: { prestamo_id: pr, tipo, ...plantilla ? { plantilla } : {} } };
  guardarPendientes([...leerPendientes(), p]);
  comando("gestion_guardar", p.cmd, p.datos, { keepalive: true }).then(() => guardarPendientes(leerPendientes().filter((x) => x.cmd !== p.cmd))).catch((err) => aviso(`Se abrió ${GESTION[tipo]}, pero todavía no se anotó (${err.message}). Se intenta de nuevo al volver a Cobros.`, "error"));
}
async function reintentarPendientes() {
  const hoy = hoyNegocio();
  let viejas = 0, quedan = 0;
  for (const p of leerPendientes()) {
    if (p.dia !== hoy) {
      viejas++;
      guardarPendientes(leerPendientes().filter((x) => x.cmd !== p.cmd));
      continue;
    }
    try {
      await comando("gestion_guardar", p.cmd, p.datos);
      guardarPendientes(leerPendientes().filter((x) => x.cmd !== p.cmd));
    } catch {
      quedan++;
    }
  }
  const t = [];
  if (quedan) t.push(`${quedan} gestión(es) de hoy todavía no se anotaron; se intenta de nuevo al volver.`);
  if (viejas) t.push(`${viejas} gestión(es) de días anteriores no se pudieron anotar y se descartaron.`);
  return t.join(" ");
}
async function vistaCobros() {
  contenido.innerHTML = `<h2>Cobros de hoy</h2><p class="pista">Leyendo…</p>`;
  let preparar = null;
  if (puede(4)) {
    try {
      await comando("cobros_preparar", crypto.randomUUID(), {});
    } catch (err) {
      preparar = err.message;
    }
  }
  const pendientes = puede(4) ? await reintentarPendientes() : "";
  const filas = await leer(sb.rpc("cobros_de_hoy"));
  const proximas = await leer(sb.rpc("proximas_cuotas")).catch(() => []);
  const porPr = new Map(proximas.map((p) => [p.prestamo_id, p]));
  for (const c of filas) {
    const p = porPr.get(c.prestamo_id);
    if (!c.proximo_venc && p && Number(c.dias_atraso) <= 0 && !Number(c.vence_hoy) && !Number(c.vence_manana)) {
      c.proximo_venc = p.proximo_venc;
      c.proximo_monto = p.proximo_monto;
    }
  }
  const hoy = hoyNegocio();
  const atrasados = filas.filter((c) => Number(c.dias_atraso) > 0);
  const hoyV = filas.filter((c) => Number(c.dias_atraso) <= 0 && Number(c.vence_hoy) > 0);
  const manana = filas.filter((c) => Number(c.dias_atraso) <= 0 && !Number(c.vence_hoy) && Number(c.vence_manana) > 0);
  const semana = filas.filter((c) => Number(c.dias_atraso) <= 0 && !Number(c.vence_hoy) && !Number(c.vence_manana) && c.proximo_venc && String(c.proximo_venc).slice(0, 10) <= sumarDias(hoy, 7));
  const enLista = /* @__PURE__ */ new Set([...atrasados, ...hoyV, ...manana, ...semana]);
  const alDia = filas.filter((c) => !enLista.has(c)).sort((x, y) => String(x.proximo_venc ?? "9999").localeCompare(String(y.proximo_venc ?? "9999")));
  const promesas = filas.filter((c) => c.promesa_estado === "PENDIENTE" && String(c.promesa_fecha).slice(0, 10) === hoy);
  const total = (l) => l.reduce((s, c) => s + aPagarHoy(c), 0);
  const bloque = (id, titulo, l, vacio) => `<section class="inicio-bloque" id="${id}"><h3>${titulo}${l.length ? ` (${l.length}, ${fmt(total(l))})` : ""}</h3>
    ${l.length ? `<ul class="cobros">${l.map((c) => htmlCobro(c, hoy)).join("")}</ul>` : `<p class="pista">${vacio}</p>`}</section>`;
  const porTramo = Object.keys(TRAMOS).map((t) => [t, atrasados.filter((c) => c.tramo === t)]).filter(([, l]) => l.length);
  contenido.innerHTML = `
    <h2>Cobros de hoy</h2>
    <p class="pista hoy">${esc(diaHoy())}</p>
    ${preparar ? `<p class="alerta a-ambar">No se pudo revisar qué préstamos pasan a vencido: ${esc(preparar)} La lista se ve igual.</p>` : ""}
    ${pendientes ? `<p class="alerta a-ambar">${esc(pendientes)}</p>` : ""}
    ${promesas.length ? `<p class="alerta a-ambar">Hoy vencen ${promesas.length} ${promesas.length === 1 ? "promesa" : "promesas"} de pago: ${esc(promesas.map((c) => c.nombre).join(", "))}.</p>` : ""}
    ${porTramo.length ? porTramo.map(([t, l]) => bloque(`c-${t}`, `Atrasados ${TRAMOS[t]}`, l, "")).join("") : bloque("c-atrasados", "Atrasados", [], "Nadie atrasado.")}
    ${bloque("c-hoy", "Vencen hoy", hoyV, "Nada vence hoy.")}
    ${bloque("c-manana", "Vencen mañana", manana, "Nada vence mañana.")}
    ${bloque("c-semana", "Próximos 7 días", semana, "Nada vence en los próximos 7 días.")}
    ${alDia.length ? `<section class="inicio-bloque" id="c-aldia"><h3>Al día (${alDia.length})</h3>
      <p class="pista">Sin nada que cobrar en los próximos 7 días. Tocá el nombre para ver el préstamo.</p>
      <ul class="cobros">${alDia.map((c) => htmlCobro(c, hoy)).join("")}</ul></section>` : ""}`;
  contenido.querySelectorAll("li.cobro").forEach((li) => {
    const pr = li.dataset.pr;
    li.querySelectorAll("a[data-g]").forEach((a) => a.addEventListener("click", (ev) => {
      if (contactoPermitido(ev)) anotarGestion(pr, a.dataset.g, a.dataset.plantilla);
    }));
    li.querySelectorAll("[data-ir], [data-ver]").forEach((b) => b.addEventListener("click", () => {
      marcarMenu("prestamos");
      vistaPrestamo(pr).catch((err) => aviso(err.message, "error"));
    }));
    if (!puede(4)) return;
    li.querySelector("[data-cobrar]").addEventListener("click", () => {
      marcarMenu("prestamos");
      vistaPrestamo(pr, { cobrar: true }).catch((err) => aviso(err.message, "error"));
    });
    const f = li.querySelector("form.f-promesa");
    li.querySelector("[data-promesa]").addEventListener("click", () => {
      f.hidden = false;
      f.querySelector("input[name=fecha]").focus();
    });
    f.querySelector("[data-cerrar]").addEventListener("click", () => {
      f.hidden = true;
    });
    formulario(f, "gestion_guardar", (fd) => {
      const nota = String(fd.get("nota") ?? "").trim();
      return { prestamo_id: pr, tipo: "PROMESA", fecha_prometida: String(fd.get("fecha")), monto: entero(fd.get("monto")), ...nota ? { nota } : {} };
    }, async () => {
      await vistaCobros();
      aviso("Promesa anotada.");
    });
  });
}
async function cobroDe(pr) {
  try {
    return (await leer(sb.rpc("cobros_de_hoy"))).find((c) => c.prestamo_id === pr) ?? null;
  } catch {
    return null;
  }
}
async function cargarGestiones(pr) {
  const lugar = $("#gestiones");
  let filas;
  try {
    filas = await leer(sb.rpc("gestiones_prestamo", { p_prestamo_id: pr }));
  } catch {
    if (lugar) lugar.innerHTML = `<p class="alerta a-ambar">No se pudieron leer las gestiones de cobro.</p>`;
    return;
  }
  if (!lugar || !lugar.isConnected) return;
  if (!filas?.length) {
    lugar.innerHTML = '<p class="pista">Sin gestiones.</p>';
    return;
  }
  lugar.innerHTML = `<ul class="historial">${filas.map((g) => `<li><strong>${esc(GESTION[g.tipo] ?? g.tipo)}${g.plantilla ? ` (${esc(PLANTILLA[g.plantilla] ?? g.plantilla)})` : ""}</strong>
    ${g.tipo === "PROMESA" ? ` ${fmt(g.monto_prometido)} para el ${esc(fecha(g.fecha_prometida))} <span class="estado ${g.promesa_estado === "CUMPLIDA" ? "e-vigente" : g.promesa_estado === "INCUMPLIDA" ? "e-vencido" : ""}">${esc((PROMESA[g.promesa_estado] ?? [g.promesa_estado])[0])}</span>` : ""}
    <span class="pista">${esc(fechaHora(g.creado_en))} · ${esc(g.quien ?? "-")}</span>
    ${g.nota ? `<span class="pista">${esc(g.nota)}</span>` : ""}</li>`).join("")}</ul>`;
}
export const VERSION_APP = "0.63";
const PLAZO_RETIRO_HORAS = 72;
const MINUTOS_EN_LINEA = 5;
const FORMA_ENTREGA = { efectivo: "efectivo", transferencia: "transferencia", deposito: "depósito", giro: "giro" };
const formaEntrega = (v) => FORMA_ENTREGA[v] ?? String(v ?? "");
const PENDIENTE = "finprest.nuevo_prestamo_pendiente";
const FRECUENCIA = { mensual: "Mensual", quincenal: "Quincenal", semanal: "Semanal" };
const DIAS_PERIODO = { mensual: 30, quincenal: 15, semanal: 7 };
const VENTANA_PRIMER_PAGO = { mensual: 40, quincenal: 20, semanal: 10 };
const hoyNegocio = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(/* @__PURE__ */ new Date());
const isoUtc = (d) => d.toISOString().slice(0, 10);
const sumarDias = (iso, n) => isoUtc(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5));
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const pct = (x, dec = 1) => `${(Number(x) * 100).toLocaleString("es-PY", { maximumFractionDigits: dec })}%`;
const cuotaN = (n) => `${n} ${Number(n) === 1 ? "cuota" : "cuotas"}`;
function primerPagoSugerido(hoy, frecuencia, dia) {
  if (frecuencia !== "mensual") return sumarDias(hoy, DIAS_PERIODO[frecuencia] ?? 30);
  const [y, m, d] = hoy.split("-").map(Number);
  const objetivo = dia || d;
  for (let k = 0; k <= 2; k++) {
    const ultimo = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
    const c = isoUtc(new Date(Date.UTC(y, m - 1 + k, Math.min(objetivo, ultimo))));
    const dist = diasEntre(hoy, c);
    if (dist >= 15 && dist <= VENTANA_PRIMER_PAGO.mensual) return c;
  }
  return sumarDias(hoy, 30);
}
function leerPendiente() {
  try {
    return JSON.parse(localStorage.getItem(PENDIENTE) ?? "null");
  } catch {
    return null;
  }
}
const guardarPendiente = (p) => localStorage.setItem(PENDIENTE, JSON.stringify(p));
const borrarPendiente = () => localStorage.removeItem(PENDIENTE);
function avisoPendiente(lugar, alTerminar) {
  const p = leerPendiente();
  if (!p) return;
  const caja = document.createElement("div");
  caja.className = "alerta a-ambar pendiente";
  caja.innerHTML = `<p>Quedó a medio cargar el préstamo de ${esc(p.nombre)} por ${fmt(p.monto)}. Tocá Reintentar para terminarlo: no se repite nada de lo que ya se hizo.</p>
    <p class="botones"><button type="button" data-p="si">Reintentar</button>
    <button type="button" class="secundario" data-p="ver">Abrir el préstamo</button>
    <button type="button" class="secundario" data-p="no">Descartar</button></p>`;
  caja.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-p]");
    if (!b) return;
    if (b.dataset.p === "no") {
      borrarPendiente();
      aviso("Descartado en este teléfono. Si el préstamo quedó solicitado o aprobado, lo ves en la lista y podés rechazarlo ahí.", "atencion");
      return alTerminar();
    }
    if (b.dataset.p === "ver") return vistaPrestamo(p.prestamo_id).catch((err) => aviso(err.message, "error"));
    b.disabled = true;
    await ejecutarPendiente(p);
    b.disabled = false;
  });
  lugar.prepend(caja);
}
async function ejecutarPendiente(p) {
  const [fila] = await leer(sb.from("proyecciones_prestamo").select("estado").eq("prestamo_id", p.prestamo_id));
  const estado = fila?.estado ?? null;
  if (estado && !["solicitado", "aprobado"].includes(estado)) {
    borrarPendiente();
    if (["vigente", "vencido", "en_negociacion"].includes(estado)) {
      aviso("Este préstamo ya estaba entregado.");
    } else {
      aviso(`El préstamo quedó ${ESTADOS[estado] ?? estado}; no se sigue.`, "atencion");
    }
    await vistaPrestamo(p.prestamo_id);
    return false;
  }
  const pasos = [
    ["solicitar", "Registrando la solicitud", "credito_solicitar", p.solicitar],
    ["aprobar", "Aprobando", "credito_aprobar", p.aprobar],
    ["entregar", "Registrando la entrega", p.modo === "manual" ? "credito_desembolsar_manual" : "credito_desembolsar", p.entregar]
  ];
  const hasta = p.hasta ?? 3;
  const desde = estado === "aprobado" ? 2 : estado === "solicitado" ? 1 : 0;
  if (desde === 0 && typeof p.solicitar?.captacion_in_situ !== "boolean") {
    aviso("Este préstamo a medio cargar se guardó con una versión anterior de la app y no dice si la solicitud se tomó en el domicilio del cliente. No se registró nada. Tocá Descartar y cargalo de nuevo.", "error");
    return false;
  }
  if (desde <= 1 && hasta >= 2 && p.modo !== "manual" && p.aprobar && p.aprobar.tasa === void 0 && p.entregar?.tasa !== void 0) {
    p.aprobar = { ...p.aprobar, tasa: p.entregar.tasa, frecuencia: p.entregar.frecuencia };
    pasos[1][3] = p.aprobar;
    guardarPendiente(p);
  }
  for (let i = desde; i < hasta; i++) {
    const [clave, texto, op, datos] = pasos[i];
    aviso(hasta > 1 ? `Paso ${i + 1} de ${hasta}: ${texto}…` : `${texto}…`, "atencion");
    try {
      await comando(op, p.cmd[clave], datos);
    } catch (err) {
      const quedo = i === 0 ? "No se registró nada todavía." : i === 1 ? "Quedó solicitado, sin aprobar." : "Quedó aprobado, sin entregar: la plata no salió de la caja.";
      aviso(`No se pudo completar ${hasta > 1 ? `el paso ${i + 1} de ${hasta}` : "la solicitud"}. ${quedo} ${err.message}`, "error");
      return false;
    }
  }
  borrarPendiente();
  await vistaPrestamo(p.prestamo_id, { ticket: hasta === 3 });
  aviso(hasta === 1 ? `Solicitud guardada: ${p.nombre} pide ${fmt(p.monto)}. La aprobás o rechazás desde el préstamo.` : hasta === 2 ? `Listo: préstamo de ${fmt(p.monto)} aprobado para ${p.nombre}. Falta la entrega.` : `Listo: préstamo de ${fmt(p.monto)} entregado a ${p.nombre}.`);
  return true;
}
const TASA_ALTA = 0.3;
const DIAS_PRONTO = 20;
function avisosPlazo(s) {
  const venc = s.vencimientos ?? [];
  const alDia = s.fecha_desembolso ?? hoyNegocio();
  const diasTotal = venc.length ? diasEntre(alDia, venc[venc.length - 1]) : 0;
  const diasPrimero = venc.length ? diasEntre(alDia, venc[0]) : 0;
  const interes = Number(s.monto) > 0 ? Number(s.interes) / Number(s.monto) : 0;
  const tasaAlta = Number(s.tasa_mensual) > TASA_ALTA;
  const pronto = s.frecuencia === "mensual" && venc.length > 0 && diasPrimero < DIAS_PRONTO;
  const enPlazo = `${pct(interes)} en ${fmt(diasTotal)} ${diasTotal === 1 ? "día" : "días"}`;
  const alertas = [];
  if (tasaAlta) {
    alertas.push([`La tasa mensual sale ${pct(s.tasa_mensual)}, más de ${pct(TASA_ALTA, 0)}: el interés es ${enPlazo}.`, "ambar"]);
  }
  if (pronto) {
    alertas.push([`El primer pago cae a ${fmt(diasPrimero)} ${diasPrimero === 1 ? "día" : "días"} de la entrega, en un préstamo mensual.`, "ambar"]);
  }
  return { fila: [venc.length > 1 ? "Interés hasta el último pago" : "Interés del plazo", enPlazo], alertas, tasaAlta, pronto };
}
function htmlResumen(s, modo, { estimado = false } = {}) {
  if (!s) return `<p class="pista">Completá monto, cuotas y ${modo === "manual" ? "valor de la cuota" : "tasa"} para ver el resumen.</p>`;
  if (!s.ok) return `<p class="alerta a-rojo">${esc(s.error)}</p>`;
  const venc = s.vencimientos ?? [];
  const plazo = avisosPlazo(s);
  const mora = s.mora?.cobrar ? `Se cobra la de la cartera${s.mora.dias_gracia ? `, con ${s.mora.dias_gracia} días de gracia` : ", desde el día siguiente al vencimiento"}` : "La cartera no cobra mora";
  return `<div class="datos">
    <span>Monto a prestar</span><span>${fmt(s.monto)}</span>
    <span>Interés</span><span>${fmt(s.interes)} (${pct(s.interes / s.monto)})</span>
    <span>${esc(plazo.fila[0])}</span><span>${esc(plazo.fila[1])}</span>
    <span>Total a pagar</span><span>${fmt(s.total)}</span>
    <span>Cuotas</span><span>${cuotaN(s.cuotas)} de ${fmt(s.cuota)}, ${esc(FRECUENCIA[s.frecuencia]?.toLowerCase() ?? s.frecuencia)}</span>
    <span>${modo === "manual" ? "Tasa mensual resultante" : "Tasa mensual"}</span><span${plazo.tasaAlta ? ' class="t-ambar"' : ""}>${pct(s.tasa_mensual)}</span>
    <span>Seguro (10% del interés)</span><span>${fmt(s.seguro)}</span>
    <span>Primer pago${estimado ? " (propuesto)" : ""}</span><span${plazo.pronto ? ' class="t-ambar"' : ""}>${fecha(venc[0])}</span>
    <span>Último pago${estimado ? " (propuesto)" : ""}</span><span>${fecha(venc[venc.length - 1])}</span>
    <span>Mora por atraso</span><span>${esc(mora)}</span>
  </div>${plazo.alertas.map(([t, c]) => `<p class="alerta a-${c}">${esc(t)}</p>`).join("")}`;
}
const FRECUENCIAS_DICHAS = { SEMANAL: "Una vez por semana", QUINCENAL: "Cada quince días", MENSUAL: "Una vez al mes", OTRA: "Otra (escribila en la nota)" };
const RESULTADO_CONDICION = {
  APTO: ["Apto para un crédito nuevo", "verde"],
  APTO_CON_CONDICIONES: ["Apto con condiciones", "ambar"],
  NO_APTO: ["No apto hoy", "rojo"],
  NO_SE_PUEDE_SOLICITAR: ["Todavía no se puede cargar la solicitud", "rojo"],
  ERROR_AL_CALCULAR: ["No se pudo calcular la condición", "ambar"]
};
const ORDINAL = ["", "primer", "segundo", "tercer", "cuarto", "quinto", "sexto", "séptimo", "octavo", "noveno", "décimo"];
const numeroPrestamo = (n) => ORDINAL[n] ? `Sería su ${ORDINAL[n]} préstamo` : `Sería su préstamo número ${n}`;
async function leerCondicion(cl, monto = null, excluir = null) {
  const c = await leer(sb.rpc("condicion_solicitud", { p_cliente_id: cl, p_monto: monto || null, p_prestamo_id: excluir }));
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  if ((c.frenos ?? []).some((x) => x.codigo === "PRESTAMO_NO_AL_DIA")) {
    try {
      c.no_al_dia_detalle = prestamosNoAlDia(await leer(sb.rpc("ficha_prestamos_cliente", { p_cliente_id: cl })), excluir);
    } catch {
      c.no_al_dia_detalle = null;
    }
  }
  return c;
}
async function leerNotasSolicitud(pr) {
  const [n] = await leer(sb.rpc("notas_solicitud", { p_prestamo_id: pr }));
  return n ?? null;
}
function htmlCondicion(c) {
  if (!c) return `<p class="alerta a-ambar">No se pudo leer la condición del cliente. Si falta algo, la base lo dice al guardar.</p>`;
  const [titulo, color] = RESULTADO_CONDICION[c.resultado] ?? [c.resultado, "ambar"];
  const lista = (xs, col) => (xs ?? []).map((x) => `<p class="alerta a-${col}">${esc(x.texto)}</p>${x.codigo === "PRESTAMO_NO_AL_DIA" ? (c.no_al_dia_detalle ?? []).map((p) => `<p class="pista">${esc(textoNoAlDia(p))}</p>`).join("") : ""}`).join("");
  const n = Number(c.numero_prestamo);
  const sePuede = !["NO_APTO", "NO_SE_PUEDE_SOLICITAR"].includes(c.resultado);
  return `<p class="alerta a-${color}"><strong>${esc(titulo)}</strong></p>
    <div class="datos">
      <span>${esc(numeroPrestamo(n))}${n > 1 ? `: ya recibió ${fmt(n - 1)}` : ""}</span><span></span>
      <span>Puede recibir sin autorización</span><span class="${sePuede && Number(c.maximo_sin_autorizacion) > 0 ? "t-verde" : "t-rojo"}">${fmt(c.maximo_sin_autorizacion)}</span>
      ${sePuede && c.maximo_con_autorizacion ? `<span>Con autorización del Administrador</span><span>hasta ${fmt(c.maximo_con_autorizacion)}</span>` : ""}
      <span>Capital en la calle</span><span>${fmt(Number(c.capital_en_la_calle) + Number(c.aprobado_sin_entregar))} de ${fmt(c.tope_cliente)}</span>
      <span>Préstamos activos o aprobados</span><span${Number(c.prestamos_activos) >= Number(c.max_prestamos) ? ' class="t-rojo"' : ""}>${fmt(c.prestamos_activos)} de ${fmt(c.max_prestamos)}</span>
    </div>
    ${lista(c.no_se_puede_solicitar, "rojo")}${lista(c.frenos, "rojo")}${lista(c.condiciones, "ambar")}
    ${(c.avisos ?? []).map((x) => `<p class="pista">${esc(x.texto)}</p>`).join("")}
    ${(c.no_se_puede_solicitar ?? []).some((x) => x.codigo === "FICHA_INCOMPLETA") || (c.condiciones ?? []).some((x) => x.codigo === "REVISION_VENCIDA") ? `<p><button type="button" class="secundario" data-ir-ficha>Ir a la ficha</button></p>` : ""}
    ${(c.no_se_puede_solicitar ?? []).filter((x) => x.codigo === "SOLICITUD_ABIERTA" && x.prestamo_id).map((x) => `<p><button type="button" class="secundario" data-ir-solicitud="${esc(x.prestamo_id)}">Ir a la solicitud abierta</button></p>`).join("")}`;
}
function htmlNotasSolicitud(n, sol = null) {
  const filas = [];
  if (sol?.monto) filas.push(["Pidió", `${fmt(sol.monto)}${sol.cuotas ? ` en ${cuotaN(sol.cuotas)}` : ""}`]);
  if (sol && typeof sol.en_domicilio === "boolean") filas.push(["Tomada en su domicilio", sol.en_domicilio ? "Sí" : "No"]);
  if (sol?.solicitado_el) filas.push(["Cargada el", `${fecha(sol.solicitado_el)}${sol.cargo ? `, por ${sol.cargo}` : ""}`]);
  if (n?.frecuencia_dicha) filas.push(["Dice que puede pagar", FRECUENCIAS_DICHAS[n.frecuencia_dicha]?.replace(" (escribila en la nota)", "") ?? n.frecuencia_dicha]);
  if (n?.monto_dicho) filas.push(["Podría pagar por vez", fmt(n.monto_dicho)]);
  const sinPalabras = !n || !n.frecuencia_dicha && !n.monto_dicho && !n.palabras;
  return `${filas.length ? `<div class="datos">${filas.map(([a, b]) => `<span>${esc(a)}</span><span>${esc(b)}</span>`).join("")}</div>` : ""}
    ${n?.palabras ? `<p class="pista">Lo que dijo: “${esc(n.palabras)}”</p>` : ""}
    ${sinPalabras ? `<p class="pista">No se anotó nada de lo que dijo el cliente.</p>` : ""}`;
}
function htmlPuntaje() {
  return `<p class="pista">Todavía no se calcula. Cuando el departamento de riesgo esté activo, acá va a aparecer el puntaje del cliente y la categoría sugerida para decidir.</p>`;
}
async function vistaSolicitud(clientePre = null, renueva = null) {
  const clientes = await nombresClientes();
  const activos = [...clientes.values()].filter((c) => c.estado !== "inactivo").sort((a, b) => String(a.nombre ?? "").localeCompare(String(b.nombre ?? ""), "es"));
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Préstamos</button></p>
    <h2>Nueva solicitud</h2>
    <label>Nombre del cliente <input id="buscar" autocomplete="off" placeholder="Escribí el nombre o el apellido"></label>
    <div id="encontrados"></div>
    <div id="sol-cuerpo"></div>`;
  $("#volver").addEventListener("click", () => vistaPrestamos().catch((err) => aviso(err.message, "error")));
  avisoPendiente(contenido, () => vistaSolicitud(clientePre));
  const buscar = $("#buscar");
  buscadorClientes(buscar, $("#encontrados"), activos, (cl) => elegir(cl), {
    sinHallados: () => `<p class="pista">No hay ningún cliente con ese nombre.</p><p><button type="button" class="secundario" id="alta">Dar de alta al cliente</button></p>`
  });
  $("#encontrados").addEventListener("click", (e) => {
    if (e.target.closest("#alta")) {
      marcarMenu("clientes");
      vistaAltaCliente().catch((err) => aviso(err.message, "error"));
    }
  });
  const elegir = (cl) => {
    buscar.value = clientes.get(cl)?.nombre ?? "";
    $("#encontrados").innerHTML = "";
    formularioSolicitud(cl, clientes.get(cl)?.nombre ?? "(sin nombre)", renueva && renueva.cliente_id === cl ? renueva : null).catch((err) => aviso(err.message, "error"));
  };
  if (clientePre && clientes.has(clientePre)) elegir(clientePre);
  else buscar.focus();
}
async function formularioSolicitud(cl, nombre, renueva = null) {
  const cuerpo = $("#sol-cuerpo");
  cuerpo.innerHTML = `${renueva ? `<div class="alerta a-ambar" id="sol-renueva"><p><strong>Renueva el préstamo ${esc(refPrestamo(renueva.prestamo_id))}.</strong> Hoy debe ${fmt(renueva.debe)}${Number(renueva.mora) > 0 ? `, con ${fmt(renueva.mora)} de mora` : ""}.</p><p class="pista">El nuevo pasa por aprobación como siempre. Al entregarlo, el anterior se cobra entero en la misma operación (con descuento si corresponde, y la mora se cobra o la perdona el Administrador).</p></div>` : ""}<h3>Condición de ${esc(nombre)}</h3><div id="condicion"><p class="pista">Leyendo…</p></div>
    <form id="f-solicitud" novalidate>
      <h3>Lo que pide</h3>
      <div class="fila">
        <label>Monto que pide <input name="monto" inputmode="numeric" required></label>
        <label>En cuántas cuotas <input name="cuotas" type="number" min="1" max="360" inputmode="numeric" required></label>
      </div>
      <fieldset class="opciones"><legend>¿Tomaste la solicitud en el domicilio del cliente?</legend>
        <label><span><input type="radio" name="domicilio" value="si"> Sí, en su casa</span></label>
        <label><span><input type="radio" name="domicilio" value="no"> No (en otro lugar, por teléfono o por WhatsApp)</span></label></fieldset>
      <fieldset class="opciones" id="sol-coincide" hidden><legend>¿El domicilio coincide con lo declarado en la ficha?</legend>
        <label><span><input type="radio" name="coincide" value="si"> Sí, coincide</span></label>
        <label><span><input type="radio" name="coincide" value="no"> No coincide</span></label>
        <label data-que-no hidden>Qué no coincide <input name="coincide_nota" maxlength="500" autocomplete="off"></label></fieldset>
      <fieldset><legend>Verificación de la CI, en persona</legend>
        <label><span><input type="checkbox" name="verif_foto"> Vi la CI original y la foto es del cliente</span></label>
        <label><span><input type="checkbox" name="verif_nombre"> El nombre de la CI coincide con la ficha</span></label></fieldset>
      <h3>Lo que dijo el cliente</h3>
      <p class="pista">Solo para acordarse: no fija nada del préstamo. Todo es opcional.</p>
      <div class="fila">
        <label>Cada cuánto dice que puede pagar <select name="frecuencia"><option value="">Sin dato</option>
          ${Object.entries(FRECUENCIAS_DICHAS).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join("")}</select></label>
        <label>Cuánto podría pagar por vez <input name="monto_por_vez" inputmode="numeric"></label>
      </div>
      <label>Nota (sus palabras) <textarea name="palabras" maxlength="500" rows="3"></textarea></label>
      <p class="botones"><button type="button" class="secundario" id="cancelar">Cancelar</button>
        <button type="submit">Guardar la solicitud</button></p>
    </form>`;
  const form = $("#f-solicitud");
  $("#cancelar").addEventListener("click", () => vistaPrestamos().catch((err) => aviso(err.message, "error")));
  const numero = (v) => {
    try {
      return v === "" || v == null ? null : entero(v);
    } catch {
      return null;
    }
  };
  let cond = null;
  let turno = 0;
  let espera = null;
  const verCondicion = async () => {
    const mio = ++turno;
    let c = null;
    try {
      c = await leerCondicion(cl, numero(form.elements.monto.value), renueva?.prestamo_id ?? null);
    } catch {
      c = null;
    }
    if (mio !== turno) return;
    cond = c;
    const lugar = $("#condicion");
    lugar.innerHTML = htmlCondicion(c);
    lugar.querySelector("[data-ir-ficha]")?.addEventListener("click", () => {
      marcarMenu("clientes");
      vistaFicha(cl).catch((err) => aviso(err.message, "error"));
    });
    lugar.querySelector("[data-ir-solicitud]")?.addEventListener("click", (e) => vistaAprobarSolicitud(e.currentTarget.dataset.irSolicitud).catch((err) => aviso(err.message, "error")));
  };
  form.elements.monto.addEventListener("input", () => {
    clearTimeout(espera);
    espera = setTimeout(verCondicion, 400);
  });
  form.addEventListener("change", (e) => {
    if (e.target.name === "domicilio") $("#sol-coincide").hidden = e.target.value !== "si";
    if (e.target.name === "coincide") form.querySelector("[data-que-no]").hidden = e.target.value !== "no";
  });
  await verCondicion();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const boton = form.querySelector("button[type=submit]");
    boton.disabled = true;
    aviso("");
    try {
      if (leerPendiente()) throw new Error("Hay un préstamo a medio cargar. Terminalo con Reintentar o descartalo antes de cargar otra solicitud.");
      const fd = new FormData(form);
      const monto = numero(fd.get("monto"));
      const cuotas = numero(fd.get("cuotas"));
      if (!monto) throw new Error("Falta el monto que pide el cliente.");
      if (!cuotas || cuotas > 360) throw new Error(`Falta en cuántas cuotas lo quiere pagar (de 1 a 360). Más de ${PARAM.max_cuotas} pide la autorización del Administrador al aprobar.`);
      const dom = fd.get("domicilio") === "si" ? true : fd.get("domicilio") === "no" ? false : null;
      if (dom === null) throw new Error("Indicá si tomaste la solicitud en el domicilio del cliente.");
      const extraDom = {};
      if (dom) {
        const co = fd.get("coincide");
        if (co !== "si" && co !== "no") throw new Error("Indicá si el domicilio coincide con lo declarado en la ficha.");
        extraDom.domicilio_coincide = co === "si";
        if (co === "no") {
          const nota = String(fd.get("coincide_nota") ?? "").trim();
          if (nota.length < MOTIVO_MIN) throw new Error(`Escribí qué no coincide con lo declarado (al menos ${MOTIVO_MIN} letras).`);
          extraDom.domicilio_nota = nota;
        }
      }
      if (fd.get("verif_foto") !== "on" || fd.get("verif_nombre") !== "on") {
        throw new Error("Falta verificar en persona que la foto de la CI es del cliente y que el nombre coincide con la ficha.");
      }
      const bloqueo = cond?.no_se_puede_solicitar?.[0];
      if (bloqueo) throw new Error(bloqueo.texto);
      const notas = {};
      if (fd.get("frecuencia")) notas.frecuencia = fd.get("frecuencia");
      if (String(fd.get("monto_por_vez") ?? "").trim() !== "") {
        const m = numero(fd.get("monto_por_vez"));
        if (!m) throw new Error("Lo que podría pagar por vez va en guaraníes, sin decimales.");
        notas.monto_por_vez = m;
      }
      const palabras = String(fd.get("palabras") ?? "").trim();
      if (palabras) notas.palabras = palabras;
      if (notas.frecuencia === "OTRA" && !notas.palabras) throw new Error("Con “otra” frecuencia, escribí en la nota cuál dijo el cliente.");
      const filasSol = [
        ["Cliente", nombre],
        ["Monto que pide", fmt(monto)],
        ["Cuotas", String(cuotas)],
        ["Dónde se tomó", dom ? "En el domicilio del cliente" : "En otro lugar, por teléfono o por WhatsApp"]
      ];
      if (dom) filasSol.push(["El domicilio", extraDom.domicilio_coincide ? "Coincide con la ficha" : `No coincide: ${extraDom.domicilio_nota}`, extraDom.domicilio_coincide ? void 0 : "rojo"]);
      filasSol.push(["CI vista en persona", "Foto y nombre verificados"]);
      if (renueva) filasSol.push(["Renueva", `${refPrestamo(renueva.prestamo_id)} (hoy debe ${fmt(renueva.debe)})`, "ambar"]);
      const alertasSol = [];
      if (dom && !extraDom.domicilio_coincide) alertasSol.push(["Con el domicilio que no coincide, la entrega queda frenada y no se exceptúa.", "rojo"]);
      if (!await revisarAntes({ titulo: "Revisá la solicitud", filas: filasSol, alertas: alertasSol, confirmar: "Guardar la solicitud" })) return;
      const pr = crypto.randomUUID();
      const pendiente = {
        prestamo_id: pr,
        cliente_id: cl,
        nombre,
        monto,
        hasta: 1,
        creado: (/* @__PURE__ */ new Date()).toISOString(),
        cmd: { solicitar: crypto.randomUUID(), aprobar: crypto.randomUUID(), entregar: crypto.randomUUID() },
        solicitar: {
          prestamo_id: pr,
          cliente_id: cl,
          monto,
          cuotas,
          captacion_in_situ: dom,
          verif_ci_foto: true,
          verif_ci_nombre: true,
          ...extraDom,
          ...Object.keys(notas).length ? { notas } : {},
          ...renueva ? { renueva_prestamo_id: renueva.prestamo_id } : {}
        }
      };
      guardarPendiente(pendiente);
      const listo = await ejecutarPendiente(pendiente);
      if (!listo) {
        contenido.querySelector(".pendiente")?.remove();
        avisoPendiente(contenido, () => vistaSolicitud(cl));
      }
    } catch (err) {
      aviso(err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });
}
async function vistaSolicitudesPorAprobar() {
  const [lista, clientes] = await Promise.all([leer(sb.rpc("solicitudes_por_aprobar")), nombresClientes()]);
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Préstamos</button></p>
    <h2>Solicitudes por aprobar</h2>
    ${lista.length === 0 ? `<p class="pista">No hay solicitudes esperando.</p>` : `
    <table><thead><tr><th>Cliente</th><th class="n">Pide</th><th class="n">Espera</th></tr></thead>
    <tbody>${lista.map((s) => `<tr class="clic" data-pr="${s.prestamo_id}">
      <td>${esc(clientes.get(s.cliente_id)?.nombre ?? "-")}${s.condicion_al_cargar && s.condicion_al_cargar !== "APTO" ? ` <span class="t-ambar">(${esc(RESULTADO_CONDICION[s.condicion_al_cargar]?.[0].toLowerCase() ?? "")} al cargar)</span>` : ""}</td>
      <td class="n">${fmt(s.monto_solicitado)} en ${esc(s.numero_cuotas)}</td>
      <td class="n">${Number(s.dias_esperando) === 0 ? "hoy" : `${fmt(s.dias_esperando)} ${Number(s.dias_esperando) === 1 ? "día" : "días"}`}</td></tr>`).join("")}
    </tbody></table>`}
    <p class="botones"><button id="nueva" class="secundario">Nueva solicitud</button></p>`;
  $("#volver").addEventListener("click", () => vistaPrestamos().catch((err) => aviso(err.message, "error")));
  $("#nueva").addEventListener("click", () => vistaSolicitud().catch((err) => aviso(err.message, "error")));
  contenido.querySelectorAll("tr.clic").forEach((tr) => tr.addEventListener("click", () => vistaAprobarSolicitud(tr.dataset.pr).catch((err) => aviso(err.message, "error"))));
}
async function vistaAprobarSolicitud(pr) {
  const [[p], [ag]] = await Promise.all([
    leer(sb.from("proyecciones_prestamo").select("*").eq("prestamo_id", pr)),
    leer(sb.from("aggregates").select("estado_json").eq("aggregate_id", pr))
  ]);
  if (!p || p.estado !== "solicitado") return vistaPrestamo(pr);
  let lista = null;
  try {
    lista = await leer(sb.rpc("solicitudes_por_aprobar"));
  } catch {
    lista = null;
  }
  const s = Array.isArray(lista) ? lista.find((x) => x.prestamo_id === pr) : null;
  if (!s) {
    contenido.innerHTML = `
      <p><button class="secundario" id="volver">← Préstamos</button></p>
      <h2>Aprobar la solicitud</h2>
      <p class="alerta a-rojo">No se pudo leer lo que registró la solicitud (lo que dijo el cliente, cuándo y quién la cargó). Para no aprobar sin verlo, probá de nuevo.</p>
      <p class="botones"><button id="reintentar">Reintentar</button>
        <button id="ver-prestamo" class="secundario">Abrir el préstamo</button></p>`;
    $("#volver").addEventListener("click", () => vistaPrestamos().catch((err) => aviso(err.message, "error")));
    $("#reintentar").addEventListener("click", () => vistaAprobarSolicitud(pr).catch((err) => aviso(err.message, "error")));
    $("#ver-prestamo").addEventListener("click", () => vistaPrestamo(pr).catch((err) => aviso(err.message, "error")));
    return;
  }
  return vistaNuevoPrestamo(p.cliente_id, {
    prestamo_id: pr,
    monto: Number(p.monto_solicitado),
    cuotas: ag?.estado_json?.numero_cuotas ?? null,
    en_domicilio: ag?.estado_json?.captacion_in_situ,
    solicitado_el: s.solicitado_el ?? null,
    cargo: s.cargo ?? null,
    notas: { frecuencia_dicha: s.frecuencia_dicha, monto_dicho: s.monto_dicho, palabras: s.palabras }
  });
}
async function vistaNuevoPrestamo(clientePre, sol = null) {
  if (!sol) return vistaSolicitud(clientePre);
  const [clientes, domSol] = await Promise.all([nombresClientes(), leerDomicilio(clientePre)]);
  const activos = [...clientes.values()].filter((c) => c.estado !== "inactivo" || c.cliente_id === clientePre);
  const opcionesCliente = sol ? activos.filter((c) => c.cliente_id === clientePre) : activos;
  const hoy = hoyNegocio();
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">${sol ? "← Solicitudes por aprobar" : "← Préstamos"}</button></p>
    <h2>${sol ? "Aprobar la solicitud" : "Nuevo préstamo"}</h2>
    ${sol ? `<h3>Lo que registró la solicitud</h3><div id="sol-registro">${htmlNotasSolicitud(sol.notas, sol)}</div>
      <h3>Condición del cliente hoy</h3><div id="sol-condicion"><p class="pista">Leyendo…</p></div>
      <h3>Puntaje</h3>${htmlPuntaje()}` : ""}
    <form id="f-nuevo" novalidate>
      <label>Cliente <select name="cliente" required>
        ${sol ? "" : `<option value="">Elegir…</option>`}
        ${opcionesCliente.map((c) => `<option value="${c.cliente_id}"${c.cliente_id === clientePre ? " selected" : ""}>${esc(c.nombre ?? "(sin nombre)")}</option>`).join("")}
      </select></label>
      <div id="margen"></div>
      <div id="situacion"></div>
      <label>Monto a prestar <input name="monto" inputmode="numeric" required${sol?.monto ? ` value="${fmt(sol.monto)}"` : ""}></label>
      ${sol ? `<p class="pista">Pidió ${fmt(sol.monto)}${sol.cuotas ? ` en ${cuotaN(sol.cuotas)}` : ""}.</p>` : ""}
      <fieldset class="opciones"><legend>Calcular por</legend>
        <label><span><input type="radio" name="calculo" value="manual" checked> Valor de la cuota</span></label>
        <label><span><input type="radio" name="calculo" value="frances"> Tasa de interés (sistema francés)</span></label>
      </fieldset>
      <div class="fila">
        <label>Número de cuotas <input name="cuotas" type="number" min="1" max="${sol ? 360 : 60}" inputmode="numeric" required${sol?.cuotas ? ` value="${sol.cuotas}"` : ""}></label>
        <label data-solo="manual">Valor de la cuota <input name="cuota" inputmode="numeric"></label>
        <label data-solo="frances" hidden>Tasa mensual (%) <input name="tasa" inputmode="decimal" value="20"></label>
      </div>
      <label>Frecuencia <select name="frecuencia">${Object.entries(FRECUENCIA).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></label>
      <div class="fila" data-solo="${sol ? "solo-al-entregar" : "manual"}">
        <label data-dia>Día fijo de pago (opcional, 1 a 31) <input name="dia" type="number" min="1" max="31" inputmode="numeric"></label>
        <label>Primer pago <input name="primer" type="date" value="${primerPagoSugerido(hoy, "mensual", null)}"></label>
      </div>
      ${sol ? `<p class="pista" data-solo="manual" id="primer-al-entregar">La fecha del primer pago y el día fijo se eligen al entregar. El resumen usa la fecha que se propone hoy.</p>` : ""}
      <p class="pista" data-solo="frances" hidden>En el sistema francés las cuotas vencen cada 30, 15 o 7 días desde la entrega.</p>
      ${sol ? `<h3>Domicilio</h3><div id="sol-domicilio"><p class="pista">Leyendo…</p></div>` : `<fieldset class="opciones" id="c-solicitud"><legend>¿Tomaste la solicitud en el domicilio del cliente?</legend>
        <label><span><input type="radio" name="domicilio" value="si"> Sí, en su casa</span></label>
        <label><span><input type="radio" name="domicilio" value="no"> No (en otro lugar, por teléfono o por WhatsApp)</span></label></fieldset>
      <fieldset><legend>Verificación de la CI, en persona</legend>
        <label><span><input type="checkbox" name="verif_foto"> Vi la CI original y la foto es del cliente</span></label>
        <label><span><input type="checkbox" name="verif_nombre"> El nombre de la CI coincide con la ficha</span></label></fieldset>`}
      <h3>Para aprobar</h3>
      ${sol ? "" : `<p class="pista">No hace falta si solo guardás la solicitud.</p>`}
      ${htmlControles()}
      <h3>Resumen</h3>
      <div id="resumen">${htmlResumen(null, "manual")}</div>
      ${sol?.cuotas ? `<p class="pista">Las cuotas salen de la solicitud (${cuotaN(sol.cuotas)}); las podés cambiar según tu criterio.</p>` : ""}
      <p class="botones"><button type="button" class="secundario" id="cancelar">Cancelar</button>
        ${sol ? puede(2) ? `<button type="submit" id="solo-aprobar">Aprobar</button>` : "" : `<button type="button" class="secundario" id="solo-solicitud">Guardar solo la solicitud</button>
        <button type="submit">Crear préstamo</button>`}</p>
    </form>
    ${sol && !puede(2) ? `<p class="pista" id="sol-solo-sup">La aprueba o la rechaza un Supervisor o el Administrador.</p>` : ""}
    ${sol && puede(2) ? `<form id="f-rechazar-sol"><h3>Rechazar la solicitud</h3>
      <p class="pista">Si no se le presta, se rechaza con el motivo. Así el cliente puede cargar otra solicitud más adelante.</p>
      <label>Motivo <input name="motivo" maxlength="300" required></label>
      <div><button type="submit" class="secundario">Rechazar</button></div></form>` : ""}`;
  if (sol && $("#f-rechazar-sol")) {
    formulario(
      $("#f-rechazar-sol"),
      "credito_rechazar",
      (fd) => ({ prestamo_id: sol.prestamo_id, motivo: String(fd.get("motivo")) }),
      () => vistaPrestamo(sol.prestamo_id),
      (d) => revisarAntes({
        titulo: "¿Rechazar esta solicitud?",
        filas: [
          ["Cliente", clientes.get(clientePre)?.nombre ?? "(sin nombre)"],
          ["Monto solicitado", fmt(sol.monto)],
          ["Motivo", d.motivo]
        ],
        alertas: [["El rechazo no se puede deshacer. Para prestarle después hay que cargar una solicitud nueva.", "rojo"]],
        confirmar: "Rechazar"
      })
    );
  }
  const form = $("#f-nuevo");
  const volver = () => (sol ? vistaSolicitudesPorAprobar() : vistaPrestamos()).catch((err) => aviso(err.message, "error"));
  $("#volver").addEventListener("click", volver);
  $("#cancelar").addEventListener("click", volver);
  avisoPendiente(contenido, () => vistaNuevoPrestamo(clientePre, sol));
  const campo = (n) => form.elements[n];
  const modo = () => form.querySelector("input[name=calculo]:checked").value;
  let primerTocado = false;
  campo("primer").addEventListener("input", () => {
    primerTocado = true;
  });
  const numero = (v) => {
    try {
      return v === "" || v == null ? null : entero(v);
    } catch {
      return null;
    }
  };
  let margen = null;
  let estadoCl = null;
  let situacion = [];
  const renSol = sol ? await renovacionDelNuevo(sol.prestamo_id) : null;
  const enDomicilio = () => {
    if (sol) return sol.en_domicilio === false ? false : sol.en_domicilio === true ? true : null;
    const v = form.querySelector("input[name=domicilio]:checked")?.value;
    return v === "si" ? true : v === "no" ? false : null;
  };
  const cond = () => condiciones(estadoCl, situacion, {
    monto: numero(campo("monto").value) ?? 0,
    cuotas: numero(campo("cuotas").value) ?? 0,
    enDomicilio: enDomicilio(),
    entrega: true
  });
  const ajustar = () => ajustarControles($("#c-aprobar"), cond());
  const verSituacion = async (cl) => {
    const lugar = $("#situacion");
    estadoCl = null;
    situacion = [];
    if (!cl) {
      lugar.innerHTML = "";
      ajustar();
      return;
    }
    try {
      estadoCl = sinElViejo(await estadoOtorgamiento(cl), renSol);
    } catch {
      estadoCl = null;
    }
    if (campo("cliente").value !== cl) return;
    situacion = situacionCliente(estadoCl, hoy);
    lugar.innerHTML = htmlSituacion(estadoCl, situacion);
    lugar.querySelector("[data-ir-ficha]")?.addEventListener("click", () => {
      marcarMenu("clientes");
      vistaFicha(cl).catch((err) => aviso(err.message, "error"));
    });
    ajustar();
  };
  const verMargen = async () => {
    const cl = campo("cliente").value;
    const caja = $("#margen");
    margen = null;
    await verSituacion(cl);
    if (!cl) {
      caja.innerHTML = "";
      return;
    }
    try {
      margen = await margenCliente(cl, sol?.prestamo_id ?? null, renSol?.abierto ? renSol.prestamo_viejo : null);
    } catch {
      caja.innerHTML = `<p class="alerta a-ambar">No se pudo leer cuánto tiene el cliente en la calle.</p>`;
      return;
    }
    const m = margen;
    caja.innerHTML = `<div class="datos">
      <span>Capital en la calle</span><span>${fmt(m.capital + m.aprobado)} de ${fmt(PARAM.tope_cliente)}</span>
      <span>Préstamos activos</span><span${m.libres <= 0 ? ' class="t-rojo"' : ""}>${fmt(m.activos)} de ${PARAM.max_prestamos}</span>
      <span>Le podés prestar hasta</span><span class="${m.maximo > 0 && m.libres > 0 ? "t-verde" : "t-rojo"}">${fmt(m.maximo)}</span></div>`;
  };
  let ultima = null;
  let turno = 0;
  let espera = null;
  const parametros = () => {
    const md = modo();
    const frecuencia = campo("frecuencia").value;
    const tasa = Number(String(campo("tasa").value).replace(",", ".")) / 100;
    return {
      p_modo: md,
      p_monto: numero(campo("monto").value),
      p_cuotas: numero(campo("cuotas").value),
      p_frecuencia: frecuencia,
      p_cuota: md === "manual" ? numero(campo("cuota").value) : null,
      p_tasa_mensual: md === "frances" && campo("tasa").value !== "" && Number.isFinite(tasa) ? tasa : null,
      p_primer_pago: md === "manual" ? campo("primer").value || null : null,
      p_dia_fijo: md === "manual" && frecuencia === "mensual" ? numero(campo("dia").value) : null
    };
  };
  const simular = async () => {
    const p = parametros();
    const falta = !p.p_monto || !p.p_cuotas || (p.p_modo === "manual" ? !p.p_cuota : p.p_tasa_mensual === null);
    const mio = ++turno;
    if (falta) {
      ultima = null;
      $("#resumen").innerHTML = htmlResumen(null, p.p_modo);
      return null;
    }
    const s = await leer(sb.rpc("simular_prestamo_nuevo", p));
    if (mio !== turno) return null;
    ultima = { p, s };
    $("#resumen").innerHTML = htmlResumen(s, p.p_modo, { estimado: Boolean(sol) });
    return s;
  };
  const programar = () => {
    clearTimeout(espera);
    espera = setTimeout(() => simular().catch((err) => aviso(err.message, "error")), 350);
  };
  const ajustarModo = () => {
    const md = modo();
    form.querySelectorAll("[data-solo]").forEach((el) => {
      el.hidden = el.dataset.solo !== md;
    });
    form.querySelector("[data-dia]").hidden = campo("frecuencia").value !== "mensual";
  };
  const proponerPrimer = () => {
    if (primerTocado) return;
    campo("primer").value = primerPagoSugerido(hoy, campo("frecuencia").value, numero(campo("dia").value));
  };
  form.addEventListener("input", (e) => {
    if (e.target.name === "cliente") verMargen();
    if (["calculo", "frecuencia"].includes(e.target.name)) ajustarModo();
    if (["frecuencia", "dia"].includes(e.target.name)) proponerPrimer();
    if (["monto", "cuotas", "domicilio"].includes(e.target.name)) ajustar();
    programar();
  });
  form.addEventListener("change", (e) => {
    if (e.target.name === "domicilio") ajustar();
  });
  ajustarModo();
  ajustar();
  if (clientePre) verMargen();
  if (sol) programar();
  if (sol) {
    const ld = $("#sol-domicilio");
    if (ld) {
      ld.innerHTML = htmlDomicilio(domSol);
      ld.querySelector("[data-cargar-visita]")?.addEventListener("click", () => vistaCargarVisita(clientePre, () => vistaAprobarSolicitud(sol.prestamo_id)).catch((err) => aviso(err.message, "error")));
    }
    leerCondicion(clientePre, sol.monto, sol.prestamo_id).then((c) => {
      const l = $("#sol-condicion");
      if (l) l.innerHTML = htmlCondicion(c);
    }).catch(() => {
      const l = $("#sol-condicion");
      if (l) l.innerHTML = htmlCondicion(null);
    });
  }
  const seguir = async (hasta, boton) => {
    boton.disabled = true;
    aviso("");
    try {
      const fd = new FormData(form);
      if (leerPendiente()) throw new Error("Hay un préstamo a medio cargar. Terminalo con Reintentar o descartalo antes de crear otro.");
      const cl = fd.get("cliente");
      if (!cl) throw new Error("Elegí el cliente.");
      const nombre = clientes.get(cl)?.nombre ?? "(sin nombre)";
      const falta = situacion.find((x) => x.tipo === "falta");
      if (falta) throw new Error(`${falta.texto} Completalo en la ficha antes de seguir.`);
      let extraSolicitud = {};
      const leerSolicitud = () => {
        if (sol) return;
        const dom = enDomicilio();
        if (dom === null) throw new Error("Indicá si tomaste la solicitud en el domicilio del cliente.");
        if (fd.get("verif_foto") !== "on" || fd.get("verif_nombre") !== "on") {
          throw new Error("Falta verificar en persona que la foto de la CI es del cliente y que el nombre coincide con la ficha.");
        }
        extraSolicitud = { captacion_in_situ: dom, verif_ci_foto: true, verif_ci_nombre: true };
      };
      const pr = sol?.prestamo_id ?? crypto.randomUUID();
      const cmd = { solicitar: crypto.randomUUID(), aprobar: crypto.randomUUID(), entregar: crypto.randomUUID() };
      if (hasta === 1) {
        const monto = numero(fd.get("monto"));
        const cuotas = numero(fd.get("cuotas"));
        if (!monto) throw new Error("Falta el monto que pide el cliente.");
        if (!cuotas || cuotas > 60) throw new Error("Falta el número de cuotas (de 1 a 60).");
        leerSolicitud();
        if (!await revisarAntes({
          titulo: "Revisá la solicitud",
          confirmar: "Guardar la solicitud",
          filas: [
            ["Cliente", nombre],
            ["Monto que pide", fmt(monto)],
            ["Cuotas", String(cuotas)],
            ["Dónde se tomó", extraSolicitud.captacion_in_situ ? "En el domicilio del cliente" : "En otro lugar, por teléfono o por WhatsApp"],
            ["CI vista en persona", "Foto y nombre verificados"]
          ]
        })) return;
        const pendiente2 = {
          prestamo_id: pr,
          cliente_id: cl,
          nombre,
          monto,
          hasta: 1,
          creado: (/* @__PURE__ */ new Date()).toISOString(),
          cmd,
          solicitar: { prestamo_id: pr, cliente_id: cl, monto, cuotas, ...extraSolicitud }
        };
        guardarPendiente(pendiente2);
        const listo2 = await ejecutarPendiente(pendiente2);
        if (!listo2) {
          contenido.querySelector(".pendiente")?.remove();
          avisoPendiente(contenido, () => vistaNuevoPrestamo(clientePre, sol));
        }
        return;
      }
      if (hasta === 3) throw new Error("La aprobación no entrega plata: la entrega se hace desde el préstamo aprobado.");
      clearTimeout(espera);
      const s = await simular();
      if (!s) throw new Error("Completá monto, cuotas y valor de la cuota o tasa.");
      if (!s.ok) throw new Error(s.error);
      leerSolicitud();
      const p = ultima.p;
      const freno = situacion.find((x) => x.tipo === "freno");
      if (freno) throw new Error(`${freno.texto} No se puede aprobar.`);
      const c = condiciones(estadoCl, situacion, { monto: s.monto, cuotas: s.cuotas, enDomicilio: enDomicilio(), entrega: hasta === 3 });
      const ctrl = leerControles(fd, c, { aprobar: true, entrega: hasta === 3 });
      const m = margen ?? await margenCliente(cl, null).catch(() => null);
      const pasaAlAprobar = hasta === 2 && m && s.monto > m.maximo;
      const pasa = c.tope || pasaAlAprobar;
      const sinLugar = m && m.libres <= 0;
      const alertas = [...situacion.filter((x) => x.tipo === "freno").map((x) => [x.texto, "rojo"]), ...ctrl.alertas];
      if (domSol && domSol.estado !== "VERIFICADO") alertas.push([lineaDomicilio(domSol)[0], "ambar"]);
      if (pasaAlAprobar) alertas.push([`Pasa el tope de ${fmt(PARAM.tope_cliente)} del cliente por ${fmt(s.monto - m.maximo)}. Para entregarlo va a hacer falta la autorización del Administrador.`, "ambar"]);
      if (sinLugar && !situacion.some((x) => x.tipo === "freno")) alertas.push([`Quedaría con ${fmt(m.activos + 1)} préstamos; el máximo es ${PARAM.max_prestamos}.`, "rojo"]);
      if (!m) alertas.push(["No se pudo comprobar el máximo del cliente.", "ambar"]);
      if (sol?.monto && s.monto > sol.monto) alertas.push([`Es más de lo que pidió el cliente (${fmt(sol.monto)}).`, "ambar"]);
      const cambioCuotas = Boolean(sol?.cuotas) && Number(s.cuotas) !== Number(sol.cuotas);
      if (cambioCuotas) alertas.push([`Cambiaste las cuotas: pidió ${cuotaN(sol.cuotas)} y se aprueban ${cuotaN(s.cuotas)}. Queda registrado.`, "ambar"]);
      const venc = s.vencimientos;
      const plazo = avisosPlazo(s);
      alertas.push(...plazo.alertas);
      if (sol) alertas.push(["Las fechas son propuestas: el primer pago se fija al entregar.", "ambar"]);
      const ok = await revisarAntes({
        titulo: hasta === 2 ? "Revisá antes de aprobar" : sol ? "Revisá antes de aprobar y entregar" : "Revisá antes de crear el préstamo",
        filas: [
          ["Cliente", nombre],
          ["Cómo se calcula", p.p_modo === "manual" ? "Por valor de la cuota" : "Por tasa (sistema francés)"],
          ...sol?.monto ? [["Monto solicitado", fmt(sol.monto)]] : [],
          [hasta === 2 ? "Monto a aprobar" : "Monto a prestar", fmt(s.monto), pasa ? "ambar" : void 0],
          ...cambioCuotas ? [["Cuotas que pidió", cuotaN(sol.cuotas)]] : [],
          ["Cuotas", `${cuotaN(s.cuotas)} de ${fmt(s.cuota)}, ${FRECUENCIA[s.frecuencia].toLowerCase()}`, cambioCuotas ? "ambar" : void 0],
          ["Total a pagar", fmt(s.total)],
          ["Interés", `${fmt(s.interes)} (${pct(s.interes / s.monto)})`],
          plazo.fila,
          [p.p_modo === "manual" ? "Tasa mensual resultante" : "Tasa mensual", pct(s.tasa_mensual), plazo.tasaAlta ? "ambar" : void 0],
          [sol ? "Primer pago (propuesto)" : "Primer pago", fecha(venc[0]), plazo.pronto ? "ambar" : void 0],
          [sol ? "Último pago (propuesto)" : "Último pago", fecha(venc[venc.length - 1])],
          ["Solicitud tomada en el domicilio", enDomicilio() === null ? "Sin dato" : enDomicilio() ? "Sí" : "No"],
          ["Domicilio", lineaDomicilio(domSol)[0], domSol?.estado === "VERIFICADO" ? void 0 : domSol?.estado === "NO_COINCIDE" ? "rojo" : "ambar"],
          ...ctrl.filas,
          ...m ? [
            ["Quedaría en la calle", `${fmt(m.capital + m.aprobado + s.monto)} de ${fmt(PARAM.tope_cliente)}`, pasa ? "ambar" : void 0],
            ["Préstamos activos", `${fmt(m.activos + 1)} de ${PARAM.max_prestamos}`, sinLugar ? "rojo" : void 0]
          ] : []
        ],
        alertas,
        confirmar: hasta === 2 ? "Aprobar" : sol ? "Aprobar y entregar" : "Crear préstamo"
      });
      if (!ok) return;
      const pendiente = {
        prestamo_id: pr,
        cliente_id: cl,
        nombre,
        monto: s.monto,
        modo: p.p_modo,
        hasta,
        creado: (/* @__PURE__ */ new Date()).toISOString(),
        cmd,
        solicitar: { prestamo_id: pr, cliente_id: cl, monto: s.monto, cuotas: s.cuotas, ...extraSolicitud },
        aprobar: p.p_modo === "manual" ? { prestamo_id: pr, monto_aprobado: s.monto, cuotas: s.cuotas, modo: "manual", cuota: s.cuota, frecuencia: s.frecuencia, ...ctrl.aprobar } : { prestamo_id: pr, monto_aprobado: s.monto, cuotas: s.cuotas, modo: "frances", tasa: p.p_tasa_mensual, frecuencia: s.frecuencia, ...ctrl.aprobar }
      };
      guardarPendiente(pendiente);
      const listo = await ejecutarPendiente(pendiente);
      if (!listo) {
        contenido.querySelector(".pendiente")?.remove();
        avisoPendiente(contenido, () => vistaNuevoPrestamo(clientePre, sol));
      }
    } catch (err) {
      aviso(err.message, "error");
    } finally {
      boton.disabled = false;
    }
  };
  atarFormaCuenta(form);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (sol && !puede(2)) return;
    seguir(sol ? 2 : 3, form.querySelector("button[type=submit]"));
  });
  $("#solo-solicitud")?.addEventListener("click", (e) => seguir(1, e.currentTarget));
}
async function vistaVisitas() {
  const [lista, clientes] = await Promise.all([leer(sb.rpc("visitas_pendientes")), nombresClientes()]);
  const activos = [...clientes.values()].filter((c) => c.estado !== "inactivo").sort((a, b) => String(a.nombre ?? "").localeCompare(String(b.nombre ?? ""), "es"));
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Inicio</button></p>
    <h2>Visitas al domicilio</h2>
    <p class="pista">El domicilio se verifica en el primer crédito, en cada actualización de datos y cuando cambia la dirección. Sin domicilio verificado no se entrega.</p>
    <h3>Para visitar${lista.length ? ` (${lista.length})` : ""}</h3>
    ${lista.length === 0 ? `<p class="pista">No hay clientes esperando una visita.</p>` : `
    <table><thead><tr><th>Cliente</th><th>Por</th><th class="n">Préstamo</th></tr></thead>
    <tbody>${lista.map((v) => `<tr class="clic" data-cl="${esc(v.cliente_id)}">
      <td>${esc(clientes.get(v.cliente_id)?.nombre ?? "-")}${v.estado === "NO_COINCIDE" ? ` <span class="t-rojo">(no coincide)</span>` : ""}</td>
      <td>${esc(textoPorDomicilio({ por: v.por, desde: v.desde_el }))}</td>
      <td class="n">${fmt(v.monto)} ${v.estado_prestamo === "aprobado" ? "aprobado" : "solicitado"}</td></tr>`).join("")}</tbody></table>`}
    <h3>Otro cliente</h3>
    <label>Nombre del cliente <input id="buscar" autocomplete="off" placeholder="Escribí el nombre o el apellido"></label>
    <div id="encontrados"></div>`;
  $("#volver").addEventListener("click", () => mostrar("inicio"));
  contenido.querySelectorAll("tr.clic").forEach((tr) => tr.addEventListener("click", () => vistaCargarVisita(tr.dataset.cl, vistaVisitas).catch((err) => aviso(err.message, "error"))));
  buscadorClientes($("#buscar"), $("#encontrados"), activos, (cl) => vistaCargarVisita(cl, vistaVisitas).catch((err) => aviso(err.message, "error")), {
    sinHallados: () => `<p class="pista">No hay ningún cliente con ese nombre.</p>`
  });
}
async function vistaCargarVisita(cl, volver) {
  const [clientes, d, [ficha]] = await Promise.all([
    nombresClientes(),
    leerDomicilio(cl),
    leer(sb.from("vista_ficha_contacto").select("direccion,barrio,ciudad,referencia").eq("cliente_id", cl)).catch(() => [null])
  ]);
  const nombre = clientes.get(cl)?.nombre ?? "(sin nombre)";
  const f = ficha ?? {};
  const declarado = [f.direccion, f.barrio, f.ciudad].filter(Boolean).join(", ");
  const hoy = hoyNegocio();
  const desde = d?.desde ? String(d.desde).slice(0, 10) : null;
  const minimo = [desde, new Date((/* @__PURE__ */ new Date(`${hoy}T12:00:00`)).getTime() - 30 * 864e5).toISOString().slice(0, 10)].filter(Boolean).sort().pop();
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Volver</button></p>
    <h2>Visita al domicilio</h2>
    <div class="datos"><span>Cliente</span><span>${esc(nombre)}</span>
      <span>Domicilio declarado</span><span>${esc(declarado || "-")}${f.referencia ? `<br><span class="pista">${esc(f.referencia)}</span>` : ""}</span></div>
    ${htmlDomicilio(d, { boton: false })}
    <form id="f-visita" novalidate>
      <div class="fila"><label>Fecha de la visita <input type="date" name="fecha" value="${hoy}" max="${hoy}" min="${minimo}"></label>
        <label>Quién fue <input name="responsable" maxlength="80" autocomplete="off"></label></div>
      <fieldset class="opciones"><legend>¿El domicilio coincide con lo declarado?</legend>
        <label><span><input type="radio" name="resultado" value="CONFIRMADO"> Sí, coincide</span></label>
        <label><span><input type="radio" name="resultado" value="INCONSISTENTE"> No coincide</span></label></fieldset>
      <label data-que-no hidden>Qué no coincide <input name="nota" maxlength="500" autocomplete="off"></label>
      <p class="botones"><button type="button" class="secundario" id="cancelar">Cancelar</button>
        <button type="submit">Guardar la visita</button></p>
    </form>`;
  const ir = () => Promise.resolve(volver()).catch((err) => aviso(err.message, "error"));
  $("#volver").addEventListener("click", ir);
  $("#cancelar").addEventListener("click", ir);
  const form = $("#f-visita");
  form.addEventListener("change", (e) => {
    if (e.target.name === "resultado") form.querySelector("[data-que-no]").hidden = e.target.value !== "INCONSISTENTE";
  });
  formulario(form, "visita_registrar", (fd) => {
    const fechaV = String(fd.get("fecha") ?? "");
    const resp = String(fd.get("responsable") ?? "").trim();
    const res = String(fd.get("resultado") ?? "");
    const nota = String(fd.get("nota") ?? "").trim();
    if (!fechaV) throw new Error("Falta la fecha de la visita.");
    if (fechaV > hoy) throw new Error("La fecha de la visita no puede ser futura.");
    if (resp.length < 3) throw new Error("Escribí quién fue a la visita.");
    if (res !== "CONFIRMADO" && res !== "INCONSISTENTE") throw new Error("Elegí si el domicilio coincide o no con lo declarado.");
    if (res === "INCONSISTENTE" && nota.length < MOTIVO_MIN) throw new Error(`Escribí qué no coincide con lo declarado (al menos ${MOTIVO_MIN} letras).`);
    return { cliente_id: cl, fecha: fechaV, responsable: resp, resultado: res, ...res === "INCONSISTENTE" ? { nota } : {} };
  }, () => ir(), (datos) => revisarAntes({
    titulo: "¿Guardar esta visita?",
    filas: [
      ["Cliente", nombre],
      ["Fecha", fecha(datos.fecha)],
      ["Quién fue", datos.responsable],
      ["Domicilio", RESULTADOS_VISITA[datos.resultado], datos.resultado === "CONFIRMADO" ? void 0 : "rojo"],
      ...datos.nota ? [["Qué no coincide", datos.nota]] : []
    ],
    alertas: [[datos.resultado === "CONFIRMADO" ? "La visita queda registrada con tu nombre y no se puede borrar." : "Con un domicilio que no coincide no se entrega plata a este cliente hasta una visita nueva que lo confirme.", datos.resultado === "CONFIRMADO" ? "ambar" : "rojo"]],
    confirmar: "Guardar"
  }));
}
async function vistaClientes() {
  const [clientes, fichas, carpetas, firmas] = await Promise.all([
    nombresClientes().then((m) => [...m.values()]),
    leer(sb.from("vista_ficha_contacto").select("cliente_id,ficha_completa")),
    leer(sb.from("vista_ficha_carpeta").select("cliente_id,numero_carpeta")),
    // datos-cliente: quien no tiene la firma del consentimiento (aviso sin freno). Si no se puede leer, no se muestra.
    leer(sb.from("vista_clientes_consentimiento").select("cliente_id,nombre,firmado")).catch(() => null)
  ]);
  const sinFirma = firmas ? firmas.filter((x) => !x.firmado) : [];
  const faltaFirma = new Set(sinFirma.map((x) => x.cliente_id));
  const conCarpeta = new Set(carpetas.map((x) => x.cliente_id));
  const sinMes = new Set(carpetas.filter((x) => !esDivisionMes(x.numero_carpeta)).map((x) => x.cliente_id));
  const incompleta = new Set(fichas.filter((x) => !x.ficha_completa).map((x) => x.cliente_id));
  const sinFicha = (id) => incompleta.has(id) || !fichas.some((x) => x.cliente_id === id);
  contenido.innerHTML = `
    <h2>Clientes</h2>
    <p class="botones"><button id="nuevo-cliente">Nuevo cliente</button></p>
    ${sinFirma.length ? `<details id="lista-sin-firma"><summary>Falta la firma del consentimiento: ${sinFirma.length} ${sinFirma.length === 1 ? "cliente" : "clientes"}</summary>
      <p class="pista">No frena nada. Cuando el cliente firme la hoja y la guardes en su carpeta, anotala en su ficha.</p>
      <ul>${sinFirma.map((x) => `<li class="clic" data-cl="${esc(x.cliente_id)}">${esc(x.nombre ?? "(sin nombre)")}</li>`).join("")}</ul></details>` : ""}
    ${clientes.length === 0 ? "<p>Todavía no hay clientes.</p>" : `
    <label>Buscar cliente <input id="buscar-cliente" autocomplete="off" placeholder="Escribí el nombre o el apellido"></label>
    <div id="sugeridos"></div>
    <form id="f-buscar-ci"><label>Buscar por CI <input name="cedula" inputmode="numeric" autocomplete="off" placeholder="CI completa, solo números"></label>
      <button type="submit" class="secundario">Buscar</button></form>
    <div id="hallados-ci"></div>
    <table><thead><tr><th>Nombre</th><th>Estado</th></tr></thead><tbody>
    ${clientes.map((c) => `<tr class="clic" data-cl="${esc(c.cliente_id)}"><td>${esc(c.nombre ?? "(sin nombre)")}${sinFicha(c.cliente_id) ? ` <span class="estado e-solicitado">ficha incompleta</span>` : ""}${conCarpeta.has(c.cliente_id) ? sinMes.has(c.cliente_id) ? ` <span class="estado e-solicitado">falta año y mes</span>` : "" : ` <span class="estado e-solicitado">sin carpeta</span>`}${faltaFirma.has(c.cliente_id) ? ` <span class="estado e-solicitado">falta firma</span>` : ""}</td><td>${est(c.estado)}</td></tr>`).join("")}
    </tbody></table>`}`;
  $("#nuevo-cliente").addEventListener("click", () => vistaAltaCliente().catch((err) => aviso(err.message, "error")));
  contenido.querySelectorAll("tr.clic, #lista-sin-firma li.clic").forEach((tr) => tr.addEventListener("click", () => vistaFicha(tr.dataset.cl).catch((err) => aviso(err.message, "error"))));
  const caja = $("#buscar-cliente");
  if (caja) buscadorClientes(caja, $("#sugeridos"), clientes, (cl) => vistaFicha(cl).catch((err) => aviso(err.message, "error")), { conEstado: true });
  const fci = $("#f-buscar-ci");
  if (fci) fci.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const lugar = $("#hallados-ci");
    const ci = soloDigitos(new FormData(fci).get("cedula"));
    if (!/^\d{3,12}$/.test(ci)) {
      lugar.innerHTML = `<p class="alerta a-ambar">Escribí la CI completa, solo con números.</p>`;
      return;
    }
    lugar.textContent = "Buscando...";
    try {
      const r = await comando("cliente_buscar_cedula", crypto.randomUUID(), { cedula: ci });
      const hs = r?.clientes ?? [];
      lugar.innerHTML = hs.length ? `<ul>${hs.map((h) => `<li class="clic" data-cl="${esc(h.cliente_id)}">${esc(h.nombre ?? "(sin nombre)")}</li>`).join("")}</ul>` : "<p>Ningún cliente tiene esa CI.</p>";
      lugar.querySelectorAll("li.clic").forEach((li) => li.addEventListener("click", () => vistaFicha(li.dataset.cl).catch((err) => aviso(err.message, "error"))));
    } catch (err) {
      lugar.innerHTML = `<p class="alerta a-rojo">${esc(err.message)}</p>`;
    }
  });
}
const CANALES = [
  ["RECOMENDACION_CLIENTE_BUEN_HISTORIAL", "Recomendado por un cliente con buen historial"],
  ["RECOMENDACION_CLIENTE_CON_MORA", "Recomendado por un cliente con mora"],
  ["CAPTACION_CALLE", "Lo captamos en la calle"],
  ["CAPTACION_FERIA", "Lo captamos en una feria"],
  ["OTRO", "Otro (describilo)"]
];
const GRUPOS_FICHA = [
  ["Identidad", [
    ["primer_nombre", "Primer nombre", 40, "", true],
    ["segundo_nombre", "Segundo nombre", 40],
    ["apellido1", "Primer apellido", 60, "", true],
    ["apellido2", "Segundo apellido", 60],
    ["tipo_documento", "Documento", 10, "doc", true],
    ["cedula", "Número de CI (solo números)", 30, "numero", true],
    ["fecha_nacimiento", "Fecha de nacimiento (necesaria para prestar)", 10, "fecha"]
  ]],
  ["Contacto", [
    ["telefono", "Teléfono principal", 30, "tel", true],
    ["telefono2", "Teléfono 2", 30, "tel"],
    ["telefono3", "Teléfono 3", 30, "tel"],
    ["telefono4", "Teléfono 4", 30, "tel"],
    ["telefono5", "Teléfono 5", 30, "tel"],
    ["whatsapp", "WhatsApp (si es otro número)", 30, "tel"]
  ]],
  ["Domicilio", [
    ["direccion", "Calle y número", 200, "", true],
    ["barrio", "Barrio", 80, "barrio", true],
    ["ciudad", "Ciudad", 80, "", true],
    ["referencia", "Referencia", 200],
    ["ubicacion_gps", "Ubicación GPS", 300],
    ["nis", "NIS (ANDE)", 40]
  ]],
  ["Cómo llegó", [["canal_captacion", "Cómo llegó el cliente", 40, "canal", true], ["canal_descripcion", "Descripción (si es Otro)", 200]]],
  ["Trabajo", [
    ["empresa", "Empresa", 120],
    ["sucursal", "Sucursal", 80],
    ["cargo", "Cargo", 80],
    ["ingresos", "Ingresos (Gs)", 20, "numero"]
  ]],
  ["Otros", [["cuenta", "Cuenta", 40], ["notas", "Notas", 1e3, "texto"]]]
];
const CAMPOS_FICHA = GRUPOS_FICHA.flatMap(([, cs]) => cs);
const GRUPOS_VER = GRUPOS_FICHA.map(([g, cs], i) => [g, i === 0 ? [["nombres", "Nombres (dato anterior)"], ...cs] : cs]);
const NUMERICOS = ["cedula", "telefono", "telefono2", "telefono3", "telefono4", "telefono5", "whatsapp"];
const soloDigitos = (t) => String(t ?? "").replace(/\D/g, "");
const HORARIO_COBRANZA = "lunes a viernes de 8:00 a 18:00 y sábados de 8:00 a 12:00";
function enHorarioCobranza(d = /* @__PURE__ */ new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Asuncion",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const min = Number(p.hour) * 60 + Number(p.minute);
  if (p.weekday === "Sun") return false;
  if (p.weekday === "Sat") return min >= 480 && min <= 720;
  return min >= 480 && min <= 1080;
}
function contactoPermitido(ev, d = /* @__PURE__ */ new Date()) {
  if (enHorarioCobranza(d)) return true;
  if (window.confirm(`Estás fuera del horario para contactar a clientes (${HORARIO_COBRANZA}, hora de Paraguay). La Defensa del Consumidor lo considera abusivo. ¿Abrir igual?`)) return true;
  ev.preventDefault();
  return false;
}
function linkWhatsApp(t) {
  let d = soloDigitos(t);
  if (!d) return null;
  if (d.startsWith("0")) d = "595" + d.slice(1);
  else if (!d.startsWith("595")) d = "595" + d;
  return `https://wa.me/${d}`;
}
function linkMapa(t) {
  const m = String(t ?? "").match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return null;
  return `https://www.google.com/maps?q=${m[1]},${m[2]}`;
}
const fecha = (f) => f ? (/* @__PURE__ */ new Date(`${String(f).slice(0, 10)}T12:00:00`)).toLocaleDateString("es-PY") : "-";
async function nombresDe(ids) {
  if (!ids?.length) return [];
  const filas = await leer(sb.from("vista_clientes").select("cliente_id,nombre").in("cliente_id", ids));
  return ids.map((id) => filas.find((c) => c.cliente_id === id)?.nombre ?? "otro cliente");
}
function valorFicha(f, k) {
  const v = f[k];
  if (v === null || v === void 0 || v === "") return "-";
  if (k === "fecha_nacimiento") return `${esc(fecha(v))}${f.edad != null ? ` (${esc(f.edad)} años)` : ""}`;
  if (k === "ingresos") return esc(fmt(v));
  if (k === "cedula") return /^\d{3}$/.test(String(v)) ? `terminada en ${esc(v)}` : esc(v);
  if (k === "canal_captacion") return esc(CANALES.find(([c]) => c === v)?.[1] ?? v);
  if (k === "ubicacion_gps") {
    const m = linkMapa(v);
    return m ? `<a href="${esc(m)}" target="_blank" rel="noopener">Ver en el mapa</a>` : esc(v);
  }
  return esc(v);
}
function campoFicha([k, t, max, tipo, obl], g, fijo) {
  if (k === "cedula" && g.__edicion) {
    const dig = soloDigitos(g.cedula);
    const fin = dig.length >= 3 ? `terminada en ${esc(dig.slice(-3))}` : "sin CI guardada";
    return `<label>${t} <input name="cedula" maxlength="${max}" inputmode="numeric" autocomplete="off" value="" placeholder="Guardada: ${fin}"></label>
      <p class="pista">Dejala vacía si no cambia. Si la escribís, va completa; el sistema guarda solo los 3 últimos dígitos.</p>`;
  }
  if (k === "cedula") {
    return `<label>${t} <span class="obligatorio" title="obligatorio">*</span> <input name="cedula" maxlength="${max}" inputmode="numeric" autocomplete="off" required value="${esc(g.cedula ?? "")}"></label>
      <p class="pista">Escribila completa. El sistema guarda solo los 3 últimos dígitos y una huella para avisar si se repite.</p>`;
  }
  const ast = obl ? ' <span class="obligatorio" title="obligatorio">*</span>' : "";
  const req = obl ? " required" : "";
  const val = esc(k === "ingresos" && g[k] != null && g[k] !== "" ? fmt(g[k]) : g[k] ?? "");
  if (tipo === "texto") return `<label>${t}${ast} <textarea name="${k}" maxlength="${max}">${esc(g[k] ?? "")}</textarea></label>`;
  if (tipo === "fecha") return `<label>${t}${ast} <input name="${k}" type="date" min="1900-01-01" value="${val}"></label>`;
  if (tipo === "doc") return `<label>${t}${ast} <select name="${k}"${req}><option value="CI">Cédula de identidad (CI)</option></select></label>`;
  if (tipo === "canal") {
    if (fijo) return `<label>${t} <input value="${esc(CANALES.find(([c]) => c === g[k])?.[1] ?? g[k])}" disabled></label>
      <p class="pista">Cómo llegó el cliente no se cambia una vez cargado.</p>`;
    return `<label>${t}${ast} <select name="${k}"${req}><option value="">Elegí una opción</option>
      ${CANALES.map(([c, n]) => `<option value="${c}"${g[k] === c ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`;
  }
  if (k === "canal_descripcion" && fijo) return g[k] ? `<label>${t} <input value="${val}" disabled></label>` : "";
  const extra = tipo === "tel" ? ' inputmode="tel"' : tipo === "numero" ? ' inputmode="numeric"' : tipo === "barrio" ? ' list="lista-barrios" autocomplete="off"' : "";
  return `<label>${t}${ast} <input name="${k}" maxlength="${max}"${extra}${req} value="${val}"></label>`;
}
function formularioFicha(g, fijo) {
  return `${GRUPOS_FICHA.map(([t, cs]) => `<fieldset><legend>${t}</legend>${cs.map((c) => campoFicha(c, g, fijo)).join("")}</fieldset>`).join("")}
    <datalist id="lista-barrios"></datalist>
    <p class="pista">Los datos con <span class="obligatorio">*</span> son obligatorios. El nombre del cliente se arma con los nombres y los apellidos.</p>`;
}
async function cargarBarrios(form) {
  try {
    const bs = await leer(sb.from("vista_barrios").select("barrio,clientes").order("clientes", { ascending: false }));
    form.querySelector("#lista-barrios").innerHTML = bs.map((b) => `<option value="${esc(b.barrio)}"></option>`).join("");
  } catch {
  }
}
function datosFicha(fd, fijos = {}, cedulaOpcional = false) {
  const d = Object.fromEntries(CAMPOS_FICHA.map(([k]) => [k, String(fd.get(k) ?? "").trim()]));
  Object.assign(d, fijos);
  for (const k of NUMERICOS) {
    if (/[^\d\s.\-+()]/.test(d[k])) throw new Error(`${CAMPOS_FICHA.find(([c]) => c === k)[1].replace(/ \(.*\)$/, "")}: solo números.`);
    d[k] = soloDigitos(d[k]);
  }
  const falta = CAMPOS_FICHA.filter(([k, , , , obl]) => obl && !d[k] && !(cedulaOpcional && k === "cedula")).map(([, t]) => t.replace(/ \(.*\)$/, "")).map((t) => t[0].toLowerCase() + t.slice(1));
  if (falta.length) throw new Error(`Falta: ${falta.join(", ")}.`);
  if (d.canal_captacion === "OTRO" && !d.canal_descripcion) throw new Error("Falta describir cómo llegó el cliente (Otro).");
  if (d.canal_captacion !== "OTRO") d.canal_descripcion = "";
  if (cedulaOpcional && !d.cedula) delete d.cedula;
  return d;
}
function avisoGuardado(r) {
  const partes = [];
  if (r.cedula_en_otros_clientes > 0) partes.push("la CI ya está en otro cliente");
  if (r.telefono_en_otros_clientes > 0) partes.push("un teléfono ya está en otro cliente");
  if (r.barrio_parecido) partes.push(`el barrio se parece a "${r.barrio_parecido}", que ya está cargado (si es el mismo, corregilo en Editar datos)`);
  aviso(partes.length ? `Guardado, pero ${partes.join("; ")}.` : "Guardado.", partes.length ? "atencion" : "ok");
}
async function vistaAltaCliente() {
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Clientes</button></p>
    <h2>Nuevo cliente</h2>
    <form id="f-cliente">${formularioFicha({ tipo_documento: "CI" }, false)}
      ${camposCarpeta("alta")}
      <div><button type="submit">Registrar cliente</button></div></form>`;
  const form = $("#f-cliente");
  $("#volver").addEventListener("click", () => vistaClientes().catch((err) => aviso(err.message, "error")));
  cargarBarrios(form);
  const nuevoId = crypto.randomUUID();
  formulario(form, "cliente_registrar", (fd) => {
    const d = datosFicha(fd);
    return { cliente_id: nuevoId, ...d, carpeta: datosCarpeta(fd) };
  }, (resultado) => vistaFicha(nuevoId, resultado));
  form.querySelector("[name=primer_nombre]").focus();
}
const MESES_NOMBRE = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const esDivisionMes = (n) => /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(String(n ?? ""));
function textoCarpeta(n) {
  return esDivisionMes(n) ? `Bibliorato ${n.slice(0, 4)}, ${MESES_NOMBRE[Number(n.slice(5, 7)) - 1]}` : `Carpeta ${n} (de antes del bibliorato por mes)`;
}
function camposCarpeta(modo = "alta") {
  const hoy = hoyNegocio();
  const anio = Number(hoy.slice(0, 4)), mes = Number(hoy.slice(5, 7));
  const motivo = { renovar: "Renovación de documentos", pasar: "Paso al bibliorato por año y mes" }[modo] ?? "";
  const conMotivo = ["renovar", "corregir", "pasar"].includes(modo);
  return `<fieldset><legend>Cédula en papel <span class="obligatorio">*</span></legend>
    <div class="fila"><label>Bibliorato del año <input type="number" name="carpeta_anio" min="2000" max="${anio}" step="1" inputmode="numeric" value="${anio}"></label>
    <label>División del mes <select name="carpeta_mes">${MESES_NOMBRE.map((t, k) => `<option value="${k + 1}"${k + 1 === mes ? " selected" : ""}>${t}</option>`).join("")}</select></label></div>
    <label><span><input type="checkbox" name="cedula_vista"> Vi la cédula original en persona y guardé la copia (frente y dorso) en el bibliorato de ese mes</span></label>
    ${conMotivo ? `<label>Motivo <input name="carpeta_motivo" maxlength="300" placeholder="10 caracteres o más" value="${esc(motivo)}"></label>` : ""}
    <p class="pista">${modo === "corregir" ? "Usalo si la copia quedó en otro mes del que figura." : "Va el mes de hoy salvo que la copia esté en otro mes (por ejemplo, un cliente de antes)."} La copia no se sube a la app: queda en el bibliorato, bajo llave.</p></fieldset>`;
}
function datosCarpeta(fd) {
  const anio = Number(String(fd.get("carpeta_anio") ?? "").trim());
  const mes = Number(fd.get("carpeta_mes"));
  if (!Number.isInteger(anio) || String(anio).length !== 4) throw new Error("Falta el año del bibliorato donde guardaste la copia de la cédula (por ejemplo 2026).");
  if (anio < 2e3) throw new Error("El año del bibliorato tiene que ser 2000 o posterior.");
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) throw new Error("Elegí el mes del bibliorato.");
  const numero = `${anio}-${String(mes).padStart(2, "0")}`;
  if (numero > hoyNegocio().slice(0, 7)) throw new Error("El mes del bibliorato no puede ser posterior al mes de hoy.");
  if (fd.get("cedula_vista") !== "on") throw new Error("Falta marcar que viste la cédula original en persona y guardaste la copia en el bibliorato.");
  return { numero, cedula_vista: true };
}
function seccionCarpeta(cl, k) {
  const lugar = $("#carpeta");
  if (!lugar) return;
  const ver = () => {
    if (!k) {
      lugar.innerHTML = `<p class="alerta a-ambar">Falta el bibliorato de la copia de la cédula. Sin él no se puede cargar una solicitud.</p>
         <p><button type="button" class="secundario" data-modo="registrar">Registrar bibliorato</button></p>`;
    } else if (!esDivisionMes(k.numero_carpeta)) {
      lugar.innerHTML = `<div class="datos"><span>Dónde está la copia</span><span>${esc(textoCarpeta(k.numero_carpeta))}</span></div>
         <p class="alerta a-ambar">Falta el año y el mes del bibliorato donde está ahora la copia.</p>
         <p><button type="button" class="secundario" data-modo="pasar">Cargar año y mes</button></p>`;
    } else {
      lugar.innerHTML = `<div class="datos"><span>Dónde está la copia</span><span>${esc(textoCarpeta(k.numero_carpeta))}</span>
           <span>Cédula vista en persona</span><span>${fecha(k.fecha_hecho)}${k.carpeta_version > 1 ? ` (cambio ${k.carpeta_version - 1})` : ""}</span></div>
         <p class="pista">Cada 6 meses: copia nueva en el mes de hoy con "Renovar documentos", y en Datos para prestar marcá lo que revisaste con el cliente (identidad, domicilio, trabajo o negocio).</p>
         <p class="botones"><button type="button" class="secundario" data-modo="renovar">Renovar documentos</button> <button type="button" class="secundario" data-modo="corregir">Corregir el mes</button></p>`;
    }
    lugar.querySelectorAll("button[data-modo]").forEach((b) => b.addEventListener("click", () => editar(b.dataset.modo)));
  };
  const editar = (modo) => {
    lugar.innerHTML = `<form id="f-carpeta">${camposCarpeta(modo)}
      <p class="botones"><button type="submit">Guardar</button> <button type="button" class="secundario" id="carpeta-cancelar">Cancelar</button></p></form>`;
    $("#carpeta-cancelar").addEventListener("click", ver);
    formulario($("#f-carpeta"), "ficha_carpeta_guardar", (fd) => {
      const c = datosCarpeta(fd);
      const motivo = String(fd.get("carpeta_motivo") ?? "").trim();
      if (k && c.numero === k.numero_carpeta) throw new Error(`La copia ya figura en ese mes (${textoCarpeta(c.numero)}).`);
      if (k && motivo.length < 10) throw new Error("El cambio necesita un motivo de 10 caracteres o más.");
      return { cliente_id: cl, numero: c.numero, cedula_vista: true, ...k ? { motivo } : {} };
    }, async (r) => {
      await vistaFicha(cl);
      aviso(r?.cambio === false ? "Ese mes ya estaba registrado." : "Guardado.");
    });
  };
  ver();
}
const GRUPOS_REVISION = [["identidad", "Identidad (CI y su vencimiento)"], ["domicilio", "Domicilio"], ["actividad", "Trabajo o negocio"]];
async function datosParaPrestar(cl) {
  const lugar = $("#otorg");
  let e = null;
  try {
    e = await estadoOtorgamiento(cl);
  } catch {
    e = null;
  }
  if (!lugar || !lugar.isConnected) return;
  if (!e) {
    lugar.innerHTML = `<p class="alerta a-ambar">No se pudieron leer los datos para prestar.</p>`;
    return;
  }
  const d = e.datos;
  const s = situacionCliente(e, hoyNegocio()).filter((x) => x.tipo !== "duplicado" && x.regla !== "CI");
  const mostrarForm = (abierto) => {
    const g = d ?? {};
    const tipo = g.tipo_cliente ?? "";
    lugar.innerHTML = `${resumen()}
      <form id="f-otorg"${abierto ? "" : " hidden"}>
        <label>Tipo de cliente <select name="tipo_cliente" required><option value="">Elegir…</option>
          ${Object.entries(TIPOS_CLIENTE).map(([k, t]) => `<option value="${k}"${k === tipo ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
        <div class="fila"><label>Vencimiento de la CI <input type="date" name="ci_vencimiento" value="${esc(String(g.ci_vencimiento ?? "").slice(0, 10))}" required></label>
        <label><span data-t-inicio>Ingreso al trabajo o inicio del negocio</span> <input type="date" name="fecha_inicio_actividad" max="${hoyNegocio()}" value="${esc(String(g.fecha_inicio_actividad ?? "").slice(0, 10))}" required></label></div>
        <label data-o="ruc">RUC <input name="ruc" maxlength="20" inputmode="numeric" value="${esc(g.ruc ?? "")}"></label>
        <label data-o="dom">Domicilio del negocio <input name="domicilio_negocio" maxlength="200" value="${esc(g.domicilio_negocio ?? "")}"></label>
        ${d ? `<fieldset><legend>Revisé hoy con el cliente</legend>
          ${GRUPOS_REVISION.map(([k, t]) => `<label><span><input type="checkbox" name="rev_${k}"> ${esc(t)}</span></label>`).join("")}
          <p class="pista">Marcá lo que revisaste hoy con el cliente, aunque no haya cambiado. Si cambiás el vencimiento de la CI o un dato del trabajo o negocio, ese grupo queda revisado hoy aunque no lo marques. El domicilio del cliente se cambia en la ficha de contacto: acá cuenta como revisado solo si lo marcás. Guardar sin marcar ni cambiar nada no renueva ninguna revisión.</p></fieldset>` : ""}
        <div><button type="submit">Guardar datos para prestar</button>${d ? ` <button type="button" class="secundario" id="otorg-cancelar">Cancelar</button>` : ""}</div>
      </form>`;
    const form = $("#f-otorg");
    const ajustarTipo = () => {
      const t = form.elements.tipo_cliente.value;
      form.querySelector('[data-o="ruc"]').hidden = t !== "INDEPENDIENTE_FORMAL";
      form.querySelector('[data-o="dom"]').hidden = !t || t === "DEPENDIENTE";
      form.querySelector("[data-t-inicio]").textContent = t === "DEPENDIENTE" ? "Ingreso al trabajo actual" : t ? "Inicio del negocio" : "Ingreso al trabajo o inicio del negocio";
    };
    form.elements.tipo_cliente.addEventListener("change", ajustarTipo);
    ajustarTipo();
    $("#otorg-cancelar")?.addEventListener("click", () => mostrarForm(false));
    $("#otorg-editar")?.addEventListener("click", () => mostrarForm(true));
    formulario(form, "ficha_otorgamiento_guardar", (fd) => {
      const t = String(fd.get("tipo_cliente") ?? "");
      if (!t) throw new Error("Elegí el tipo de cliente.");
      return {
        cliente_id: cl,
        tipo_cliente: t,
        ci_vencimiento: String(fd.get("ci_vencimiento") ?? ""),
        fecha_inicio_actividad: String(fd.get("fecha_inicio_actividad") ?? ""),
        ...t === "INDEPENDIENTE_FORMAL" ? { ruc: String(fd.get("ruc") ?? "").trim() } : {},
        ...t !== "DEPENDIENTE" ? { domicilio_negocio: String(fd.get("domicilio_negocio") ?? "").trim() } : {},
        revisados: GRUPOS_REVISION.map(([k]) => k).filter((k) => fd.get(`rev_${k}`) === "on")
      };
    }, () => datosParaPrestar(cl));
  };
  const resumen = () => {
    if (!d) return `<p class="alerta a-rojo">Faltan los datos para prestar: sin ellos no se le puede cargar una solicitud.</p>`;
    const meses = Number(d.meses_antiguedad);
    return `<div class="datos">
        <span>Tipo de cliente</span><span>${esc(TIPOS_CLIENTE[d.tipo_cliente] ?? d.tipo_cliente)}</span>
        <span>Vencimiento de la CI</span><span>${fecha(d.ci_vencimiento)}</span>
        <span>${d.tipo_cliente === "DEPENDIENTE" ? "En el trabajo desde" : "Negocio desde"}</span><span>${fecha(d.fecha_inicio_actividad)} (${fmt(meses)} ${meses === 1 ? "mes" : "meses"})</span>
        ${d.ruc ? `<span>RUC</span><span>${esc(d.ruc)}</span>` : ""}
        ${d.domicilio_negocio ? `<span>Domicilio del negocio</span><span>${esc(d.domicilio_negocio)}</span>` : ""}
        <span>Revisado</span><span>identidad ${fecha(d.revisado_identidad)}, domicilio ${fecha(d.revisado_domicilio)}, trabajo o negocio ${fecha(d.revisado_actividad)}</span>
      </div>
      ${s.map((x) => `<p class="alerta a-${COLOR_SITUACION[x.tipo]}">${esc(x.texto)}</p>`).join("")}
      ${avisoRenovacion(d)}
      <p><button type="button" class="secundario" id="otorg-editar">Actualizar o revisar</button></p>`;
  };
  mostrarForm(!d);
}
function avisoRenovacion(d) {
  const rev = [d.revisado_identidad, d.revisado_domicilio, d.revisado_actividad].map((x) => String(x).slice(0, 10)).sort()[0];
  if (!rev || !/^\d{4}-\d{2}-\d{2}$/.test(rev)) return "";
  const hoy = hoyNegocio();
  const vence = sumarMeses(rev, PARAM.meses_revision);
  if (vence <= hoy || vence > sumarDias(hoy, 15)) return "";
  return `<p class="alerta a-ambar">Toca renovar los documentos: la revisión vence el ${fecha(vence)} (cada ${PARAM.meses_revision} meses). Guardá la copia nueva de la cédula y revisá con el cliente identidad, domicilio y trabajo o negocio.</p>`;
}
const PEDIDOS_DATOS = { VER: "Ver sus datos", CORREGIR: "Corregir un dato", EXPORTAR: "Llevarse una copia", BAJA: "Darse de baja", OTRO: "Otro pedido" };
const tituloCampo = (k) => (CAMPOS_FICHA.find(([c]) => c === k) ?? [k, k])[1];
const DATOS_TILDE = [["CEDULA", "Cédula"], ["DOMICILIO", "Domicilio"], ["INGRESOS", "Ingresos"], ["TRABAJO", "Trabajo o negocio"]];
const ESTADOS_TILDE = [
  ["DECLARADO", "Declarado por el cliente"],
  ["VISTO_PAPEL", "Visto en el papel"],
  ["VERIFICADO_VISITA", "Verificado en la visita"],
  ["SIN_RESPALDO", "Sin respaldo (retirar la tilde)"]
];
async function seccionTildes(cl) {
  const lugar = $("#tildes-carpeta");
  if (!lugar) return;
  const tildes = await leer(sb.from("vista_tildes_cliente").select("dato,estado,fecha,vence_el,vigente,numero_carpeta").eq("cliente_id", cl));
  if (!lugar.isConnected) return;
  const de = new Map(tildes.map((t) => [t.dato, t]));
  const nombreEstado = (e) => ESTADOS_TILDE.find(([c]) => c === e)?.[1] ?? e;
  lugar.innerHTML = `
    <table id="tabla-tildes"><thead><tr><th>Dato</th><th>Estado</th><th>Vence</th></tr></thead><tbody>
    ${DATOS_TILDE.map(([d, n]) => {
    const t = de.get(d);
    if (!t) return `<tr data-dato="${d}"><td>${n}</td><td>sin tilde</td><td>-</td></tr>`;
    const estado = t.estado === "SIN_RESPALDO" ? "sin respaldo" : `${esc(nombreEstado(t.estado))}${t.vigente ? "" : " (vencida)"}`;
    return `<tr data-dato="${d}"><td>${n}</td><td>${estado}<br><span class="pista">${fecha(t.fecha)}, bibliorato ${esc(t.numero_carpeta)}</span></td><td>${t.estado === "SIN_RESPALDO" ? "-" : fecha(t.vence_el)}</td></tr>`;
  }).join("")}
    </tbody></table>
    <form id="f-tilde" class="f-chica"><strong>Marcar una tilde</strong>
      <div class="fila"><label>Dato <select name="dato">${DATOS_TILDE.map(([c, n]) => `<option value="${c}">${n}</option>`).join("")}</select></label>
      <label>Estado <select name="estado">${ESTADOS_TILDE.map(([c, n]) => `<option value="${c}">${n}</option>`).join("")}</select></label></div>
      <label>Nota (para retirar, por qué) <input name="nota" maxlength="300" autocomplete="off"></label>
      <p class="pista">La tilde queda con tu usuario, la fecha y el bibliorato. Vence a los 6 meses, cuando toca renovar la carpeta.
        "Verificado en la visita" pide una visita al domicilio registrada que confirmó, de los últimos 6 meses, y vence cuando vence esa visita.</p>
      <div class="botones"><button type="submit" class="secundario">Marcar</button></div></form>`;
  formulario(lugar.querySelector("#f-tilde"), "tilde_registrar", (fd) => {
    const d = { cliente_id: cl, dato: String(fd.get("dato")), estado: String(fd.get("estado")) };
    const nota = String(fd.get("nota") ?? "").trim();
    if (d.dato === "CEDULA" && d.estado === "VERIFICADO_VISITA") throw new Error("La cédula no se verifica en la visita: marcala como vista en el papel.");
    if (d.estado === "SIN_RESPALDO" && nota.length < 10) throw new Error("Para retirar una tilde escribí por qué (10 caracteres o más).");
    return nota ? { ...d, nota } : d;
  }, () => seccionTildes(cl));
}
async function seccionDatosCliente(cl, historial) {
  const lugar = $("#datos-cliente");
  const avisoFirma = $("#aviso-firma");
  if (!lugar) return;
  const [[k], cambios, pedidos] = await Promise.all([
    leer(sb.from("vista_consentimiento").select("accion,texto_version,fecha").eq("cliente_id", cl)),
    leer(sb.from("vista_ficha_historial").select("ficha_version,creado_en,motivo,campos,identidad,rol").eq("cliente_id", cl).order("ficha_version", { ascending: false })),
    leer(sb.from("vista_pedidos_datos").select("*").eq("cliente_id", cl).order("creado_en", { ascending: false }))
  ]);
  const firmado = k?.accion === "FIRMADO";
  if (!lugar.isConnected) return;
  if (avisoFirma) avisoFirma.innerHTML = firmado ? "" : `<p class="alerta a-ambar" id="falta-firma">Falta la firma del consentimiento para usar sus datos${k?.accion === "REVOCADO" ? ` (lo retiró el ${fecha(k.fecha)})` : ""}. No frena nada; anotala abajo, en Datos del cliente, cuando la tengas en la carpeta.</p>`;
  const porVersion = new Map(historial.map((h) => [h.ficha_version, h]));
  const hoy = hoyNegocio();
  lugar.innerHTML = `
    <p><strong>Consentimiento:</strong> ${firmado ? `firmado (texto ${esc(k.texto_version)}, ${fecha(k.fecha)}). La hoja está en la carpeta.` : k?.accion === "REVOCADO" ? `lo retiró el ${fecha(k.fecha)}.` : "falta la firma."}</p>
    <form id="f-consentimiento" class="f-chica">
      ${firmado ? `<strong>Anotar que retiró el consentimiento</strong>
        <input type="hidden" name="accion" value="REVOCADO">
        <div class="fila"><label>Fecha <input type="date" name="fecha" max="${hoy}" value="${hoy}" required></label></div>
        <label>Cómo lo pidió <input name="nota" maxlength="300" required autocomplete="off" placeholder="Por ejemplo: lo pidió por WhatsApp"></label>
        <div class="botones"><button type="submit" class="secundario">Anotar el retiro</button></div>` : `<strong>Anotar la hoja firmada</strong>
        <input type="hidden" name="accion" value="FIRMADO">
        <div class="fila"><label>Versión del texto <input name="texto_version" maxlength="20" value="v1" required></label>
        <label>Fecha de la firma <input type="date" name="fecha" max="${hoy}" value="${hoy}" required></label></div>
        <div class="botones"><button type="submit">Anotar la hoja firmada</button></div>`}
    </form>
    <details id="historial-ficha"><summary>Cambios en los datos (${cambios.length} ${cambios.length === 1 ? "versión" : "versiones"})</summary>
      <ul class="historial">${cambios.map((h) => {
    const v = porVersion.get(h.ficha_version) ?? {};
    return `<li><strong>Versión ${h.ficha_version}</strong>, ${esc(fechaHora(h.creado_en))}${h.rol ? ` (${esc(h.rol)})` : ""}
          ${h.ficha_version === 1 ? "<br>Alta del cliente." : h.motivo ? `<br>Motivo: ${esc(h.motivo)}<br>Cambió: ${esc((h.campos ?? []).map(tituloCampo).join(", "))}${h.identidad ? " (identidad)" : ""}` : "<br>Sin motivo (cambio de antes de esta versión)."}
          ${v.anonimizado_en ? "<br>(datos borrados)" : v.telefono || v.direccion ? `<br><span class="pista">Teléfono ${esc(v.telefono ?? "-")}; dirección ${esc(v.direccion ?? "-")}</span>` : ""}</li>`;
  }).join("")}</ul></details>
    <h4>Pedidos del cliente sobre sus datos</h4>
    ${pedidos.length ? `<ul class="historial" id="pedidos-datos">${pedidos.map((p) => `<li data-pedido="${esc(p.pedido_id)}"><strong>${esc(PEDIDOS_DATOS[p.tipo] ?? p.tipo)}</strong>, pedido el ${fecha(p.fecha_pedido)}${p.detalle ? `: ${esc(p.detalle)}` : ""}
      ${p.resultado ? `<br>${p.resultado === "HECHO" ? "Hecho" : "No se hizo"} el ${fecha(p.fecha_respuesta)}: ${esc(p.respuesta)}` : `<br><span class="t-ambar">Sin responder hace ${fmt(p.dias_sin_responder)} ${Number(p.dias_sin_responder) === 1 ? "día" : "días"}.</span>
        <form class="f-respuesta f-chica"><label>Qué se hizo <input name="detalle" maxlength="500" required autocomplete="off"></label>
          <div class="botones"><button type="submit" name="resultado" value="HECHO">Hecho</button>
          <button type="submit" name="resultado" value="RECHAZADO" class="secundario">No se hizo</button></div>
          ${p.tipo === "BAJA" ? `<p class="pista">La baja la responde el Administrador y solo si el cliente no debe nada. Borrar sus datos se hace junto con el borrado por plazo de guarda.</p>` : ""}</form>`}</li>`).join("")}</ul>` : `<p class="pista">Sin pedidos.</p>`}
    <form id="f-pedido" class="f-chica"><strong>Anotar un pedido</strong>
      <div class="fila"><label>Qué pidió <select name="tipo">${Object.entries(PEDIDOS_DATOS).map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>
      <label>Fecha <input type="date" name="fecha" max="${hoy}" min="${sumarDias(hoy, -30)}" value="${hoy}" required></label></div>
      <label>Detalle <input name="detalle" maxlength="500" autocomplete="off" placeholder="Para corregir u otro pedido: qué pidió"></label>
      <div class="botones"><button type="submit" class="secundario">Anotar el pedido</button></div></form>`;
  const recargar = () => vistaFicha(cl);
  formulario(lugar.querySelector("#f-consentimiento"), "consentimiento_registrar", (fd) => {
    const d = { cliente_id: cl, accion: String(fd.get("accion")), fecha: String(fd.get("fecha")) };
    if (d.accion === "FIRMADO") d.texto_version = String(fd.get("texto_version") ?? "").trim();
    else d.nota = String(fd.get("nota") ?? "").trim();
    return d;
  }, recargar);
  formulario(lugar.querySelector("#f-pedido"), "pedido_datos_registrar", (fd) => {
    const det = String(fd.get("detalle") ?? "").trim();
    return { pedido_id: crypto.randomUUID(), cliente_id: cl, tipo: String(fd.get("tipo")), fecha: String(fd.get("fecha")), ...det ? { detalle: det } : {} };
  }, recargar);
  lugar.querySelectorAll("li[data-pedido] form.f-respuesta").forEach((f) => {
    let resultado = "HECHO";
    f.querySelectorAll("button[name=resultado]").forEach((b) => b.addEventListener("click", () => {
      resultado = b.value;
    }));
    formulario(f, "pedido_datos_responder", (fd) => ({ pedido_id: f.closest("li").dataset.pedido, resultado, detalle: String(fd.get("detalle") ?? "").trim() }), recargar);
  });
}
async function seccionCiRepetida(cl, repetidaCon) {
  const lugar = $("#ficha-ci");
  const x = await leer(sb.rpc("ci_repetida_cliente", { p_cliente_id: cl }));
  if (!lugar || !lugar.isConnected || !x) return;
  void repetidaCon;
  const otrosIds = Array.isArray(x.otros) ? x.otros.map((o) => o.cliente_id) : [];
  const nombres = await nombresDe(otrosIds);
  const lista = otrosIds.map((id, i) => {
    const o = Array.isArray(x.otros) ? x.otros[i] : null;
    return `${nombres[i]}${o?.fraude ? ` (marcada como fraude el ${fecha(o.fraude_desde)})` : ""}`;
  }).join(", ");
  let html = "";
  if (x.fraude) {
    html = `<p class="alerta a-rojo">Ficha marcada como fraude el ${esc(fecha(x.fraude.desde))}${x.fraude.quien ? ` por ${esc(x.fraude.quien)}` : ""}: no recibe préstamos.${x.fraude.motivo ? ` Motivo: ${esc(x.fraude.motivo)}` : ""}</p>
      ${lista ? `<p class="pista">La misma CI está cargada en: ${esc(lista)}.</p>` : ""}`;
  } else if (x.freno?.codigo === "CI_REPETIDA") {
    html = `<p class="alerta a-rojo">La misma CI está cargada en ${lista ? esc(lista) : "otro cliente"}. Mientras dos clientes tengan la misma CI, ninguno recibe plata.</p>
      <p class="pista">Si fue un error de datos, el Administrador corrige la CI de la ficha equivocada en Editar datos, con motivo. Si una de las fichas es falsa, el Administrador la marca como fraude: ese cliente no recibe más préstamos y el otro queda libre.</p>`;
  } else if (lista) {
    html = `<p class="alerta a-ambar">La misma CI está cargada en: ${esc(lista)}. No frena a este cliente.</p>`;
  }
  const sinEfecto = Array.isArray(x.sin_efecto) ? x.sin_efecto : [];
  if (sinEfecto.length) {
    html += `<p class="pista">Marcas de fraude que quedaron sin efecto:</p><ul>${sinEfecto.map((m) => `<li>Marcada el ${esc(fecha(m.desde))}${m.quien ? ` por ${esc(m.quien)}` : ""}${m.motivo ? ` (${esc(m.motivo)})` : ""}; sin efecto desde el ${esc(fecha(m.sin_efecto_desde))}${m.sin_efecto_quien ? ` por ${esc(m.sin_efecto_quien)}` : ""}${m.sin_efecto_motivo ? `: ${esc(m.sin_efecto_motivo)}` : ""}${m.respaldo ? `. Respaldo: ${esc(m.respaldo)}` : ""}.</li>`).join("")}</ul>`;
  }
  if (x.puede_marcar) {
    html += `<p><button type="button" class="secundario" id="fraude-abrir">Marcar esta ficha como fraude</button></p>
      <form id="f-fraude" hidden><label>Por qué esta ficha es fraude <input name="motivo" maxlength="500" autocomplete="off" placeholder="Por ejemplo: la cédula es de otra persona, confirmado con la original"></label>
      <p class="pista">Este cliente no va a recibir más préstamos. Los préstamos que ya tiene se siguen cobrando. Si fue un error, solo el Administrador la puede dejar sin efecto, con motivo y respaldo.</p>
      <div><button type="submit" class="peligro">Marcar como fraude</button> <button type="button" class="secundario" id="fraude-cancelar">Cancelar</button></div></form>`;
  }
  if (x.puede_dejar_sin_efecto) {
    html += `<p><button type="button" class="secundario" id="sinefecto-abrir">Dejar sin efecto la marca</button></p>
      <form id="f-sinefecto" hidden>
      <label>Por qué la marca fue un error <input name="motivo" maxlength="500" autocomplete="off" placeholder="Por ejemplo: me equivoqué de ficha, la falsa es la otra"></label>
      <label>Dónde está el respaldo <input name="respaldo" maxlength="200" autocomplete="off" placeholder="Por ejemplo: copia de la CI original en la carpeta 2026-12"></label>
      <p class="pista">La marca no se borra: queda en el historial como sin efecto. Si la CI sigue cargada en otro cliente sin marca de fraude, todos los clientes con esa CI quedan frenados hasta que se corrija la CI o se marque la ficha falsa.</p>
      <div><button type="submit" class="peligro">Dejar sin efecto</button> <button type="button" class="secundario" id="sinefecto-cancelar">Cancelar</button></div></form>`;
  }
  lugar.innerHTML = html;
  const nombre = $("h2")?.textContent?.trim() ?? "este cliente";
  if (x.puede_marcar) {
    const form = $("#f-fraude");
    $("#fraude-abrir").addEventListener("click", () => {
      form.hidden = false;
      $("#fraude-abrir").hidden = true;
    });
    $("#fraude-cancelar").addEventListener("click", () => {
      form.hidden = true;
      $("#fraude-abrir").hidden = false;
    });
    formulario(form, "cliente_marcar_fraude", (fd) => {
      const motivo = String(fd.get("motivo") ?? "").trim();
      if (motivo.length < MOTIVO_MIN) throw new Error(`Escribí por qué esta ficha es fraude (al menos ${MOTIVO_MIN} letras).`);
      return { cliente_id: cl, motivo };
    }, () => vistaFicha(cl), (d) => revisarAntes({
      titulo: "Revisá antes de marcar como fraude",
      filas: [["Cliente", nombre], ["La misma CI está en", lista || "otro cliente"], ["Motivo", d.motivo]],
      alertas: [
        ["Este cliente no va a recibir más préstamos, ni aprobados ni entregas. Solo el Administrador la puede dejar sin efecto después, con motivo y respaldo.", "rojo"],
        ["Los otros clientes con esta CI dejan de estar frenados por ella.", "ambar"]
      ],
      confirmar: "Marcar como fraude"
    }));
  }
  if (x.puede_dejar_sin_efecto) {
    const form = $("#f-sinefecto");
    $("#sinefecto-abrir").addEventListener("click", () => {
      form.hidden = false;
      $("#sinefecto-abrir").hidden = true;
    });
    $("#sinefecto-cancelar").addEventListener("click", () => {
      form.hidden = true;
      $("#sinefecto-abrir").hidden = false;
    });
    const sigueRepetida = Array.isArray(x.otros) && x.otros.some((o) => !o.fraude);
    formulario(form, "cliente_fraude_sin_efecto", (fd) => {
      const motivo = String(fd.get("motivo") ?? "").trim();
      const respaldo = String(fd.get("respaldo") ?? "").trim();
      if (motivo.length < MOTIVO_MIN) throw new Error(`Escribí por qué la marca fue un error (al menos ${MOTIVO_MIN} letras).`);
      if (respaldo.length < 5) throw new Error("Escribí dónde está el respaldo (al menos 5 letras), por ejemplo la carpeta donde quedó la copia de la CI.");
      return { cliente_id: cl, motivo, respaldo };
    }, () => vistaFicha(cl), (d) => revisarAntes({
      titulo: "Revisá antes de dejar sin efecto la marca",
      filas: [["Cliente", nombre], ["Marcada como fraude el", fecha(x.fraude?.desde)], ["Por qué fue un error", d.motivo], ["Respaldo", d.respaldo]],
      alertas: [
        ["La marca no se borra: queda en el historial como sin efecto, con tu motivo y el respaldo.", "ambar"],
        sigueRepetida ? [`La misma CI sigue cargada en ${lista || "otro cliente"}: ningún cliente con esta CI va a recibir plata mientras siga repetida entre fichas sin marca de fraude. Para destrabarlo, el Administrador corrige la CI o marca la ficha falsa.`, "rojo"] : ["Ningún otro cliente sin marca de fraude tiene esta CI: este cliente vuelve a poder recibir préstamos.", "ambar"]
      ],
      confirmar: "Dejar sin efecto"
    }));
  }
}
async function vistaFicha(cl, guardado) {
  const [[cliente], [ficha], [res], prestamos, pagos, historial, [carpeta]] = await Promise.all([
    leer(sb.from("vista_clientes").select("cliente_id,nombre,estado,fecha_alta").eq("cliente_id", cl)),
    leer(sb.from("vista_ficha_contacto").select("*").eq("cliente_id", cl)),
    leer(sb.rpc("ficha_resumen_cliente", { p_cliente_id: cl })),
    leer(sb.rpc("ficha_prestamos_cliente", { p_cliente_id: cl })),
    leer(sb.rpc("ficha_pagos_cliente", { p_cliente_id: cl })),
    leer(sb.from("ficha_contacto").select("ficha_version,telefono,direccion,creado_en,anonimizado_en").eq("cliente_id", cl).order("ficha_version", { ascending: false })),
    leer(sb.from("vista_ficha_carpeta").select("numero_carpeta,carpeta_version,fecha_hecho").eq("cliente_id", cl))
  ]);
  if (!cliente) {
    aviso("No se encontró el cliente.", "error");
    return vistaClientes();
  }
  const f = ficha ?? {};
  const r = res ?? {};
  const atraso = Number(r.dias_atraso_hoy ?? 0);
  const noAlDia = prestamosNoAlDia(prestamos);
  const tel = soloDigitos(f.telefono || f.telefono2);
  const wa = linkWhatsApp(f.whatsapp || f.telefono);
  const [conTelefono] = await Promise.all([nombresDe(f.telefono_repetido_con)]);
  const alertas = [
    conTelefono.length ? `Comparte teléfono con: ${conTelefono.join(", ")}. Si es un familiar, está bien; si no, revisalo antes de prestarle.` : "",
    ...atraso > 0 ? [] : noAlDia.map((p) => `${textoNoAlDia(p)} Hasta que esté al día no se le da otro préstamo.`)
  ].filter(Boolean);
  const falta = f.ficha_version ? f.ficha_falta ?? [] : ["todos los datos obligatorios"];
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Clientes</button></p>
    <h2>${esc(cliente.nombre ?? "(sin nombre)")} ${est(cliente.estado)}</h2>
    <div class="datos">
      <span>Capital en la calle</span><span>${fmt(r.capital_en_la_calle)} de ${fmt(PARAM.tope_cliente)}</span>
      <span>Préstamos activos</span><span>${fmt(r.prestamos_activos)} de ${PARAM.max_prestamos}${r.prestamos_cerrados ? `, ${fmt(r.prestamos_cerrados)} cerrados` : ""}</span>
      <span>Hoy</span><span>${atraso > 0 ? `<span class="estado e-vencido">${atraso} días de atraso</span>` : noAlDia.length ? `${est(noAlDia[0].estado)} No está al día` : r.prestamos_activos ? `<span class="estado e-vigente">Al día</span>` : "Sin préstamos activos"}</span>
      <span>Cómo paga</span><span>${r.pagos ? `${fmt(r.pagos)} pagos, ${fmt(r.pagos_con_atraso)} con atraso${r.pagos_anulados ? `, ${fmt(r.pagos_anulados)} anulados` : ""}. Último: ${fecha(r.ultimo_pago)}` : "Todavía no pagó nada"}</span>
      <span>Cliente desde</span><span>${fecha(cliente.fecha_alta)}</span>
    </div>
    ${falta.length ? `<p class="alerta a-rojo" id="ficha-falta">Ficha incompleta. Falta: ${esc(falta.join(", "))}. Tocá Editar datos para completarla.</p>` : ""}
    <div id="ficha-ci"></div>
    ${alertas.map((t) => `<p class="alerta a-ambar">${esc(t)}</p>`).join("")}
    <div id="aviso-firma"></div>
    <div id="ficha-domicilio"></div>
    <p class="botones">
      ${tel ? `<a class="boton" data-contacto href="tel:${esc(tel)}">Llamar</a>` : ""}
      ${wa ? `<a class="boton" data-contacto href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
      <button class="secundario" id="editar">Editar datos</button>
      ${cliente.estado !== "inactivo" ? `<button class="secundario" id="nuevo-prestamo">Nueva solicitud</button>` : ""}
    </p>
    ${f.ficha_version ? GRUPOS_VER.map(([g, cs]) => {
    const llenos = cs.filter(([k]) => f[k] !== null && f[k] !== void 0 && f[k] !== "");
    return llenos.length ? `<h3>${g}</h3><div class="datos">${llenos.map(([k, t]) => `<span>${t}</span><span>${valorFicha(f, k)}</span>`).join("")}</div>` : "";
  }).join("") : "<p>Todavía no tiene datos cargados. Tocá Editar datos para cargarlos.</p>"}
    <div id="edicion" hidden></div>
    <h3>Datos para prestar</h3>
    <div id="otorg"><p class="pista">Leyendo…</p></div>
    <h3>Cédula en el bibliorato</h3>
    <div id="carpeta"></div>
    <h3>Préstamos</h3>
    ${prestamos.length === 0 ? "<p>Sin préstamos.</p>" : `
    <table><thead><tr><th>Estado</th><th class="n">Monto</th><th class="n">Saldo</th><th class="n">Atraso</th></tr></thead><tbody>
    ${prestamos.map((p) => `<tr class="clic" data-pr="${esc(p.prestamo_id)}"><td>${est(p.estado)}</td><td class="n">${fmt(p.monto)}</td><td class="n">${fmt(p.saldo_capital)}</td><td class="n">${p.en_la_calle ? p.dias_atraso > 0 ? `${p.dias_atraso} días` : "al día" : "-"}</td></tr>`).join("")}
    </tbody></table>`}
    <h3>Pagos</h3>
    ${pagos.length === 0 ? "<p>Sin pagos.</p>" : `
    <table id="pagos-ficha"><thead><tr><th>Fecha</th><th class="n">Importe</th><th></th><th></th></tr></thead><tbody>
    ${pagos.map((p) => `<tr${p.anulado ? ' class="anulado"' : ""}><td>${fecha(p.fecha_pago)}</td><td class="n">${p.anulado ? `<s>${fmt(p.importe)}</s>` : fmt(p.importe)}</td><td>${p.anulado ? "anulado" : p.con_atraso ? "con atraso" : "a tiempo"}</td><td>${botonRecibo(p.evento_id)}</td></tr>`).join("")}
    </tbody></table>`}
    <h3>Datos del cliente</h3>
    <div id="datos-cliente"><p class="pista">Leyendo…</p></div>
    <h3>Datos en la carpeta</h3>
    <div id="tildes-carpeta"><p class="pista">Leyendo…</p></div>`;
  if (guardado) avisoGuardado(guardado);
  $("#volver").addEventListener("click", () => vistaClientes().catch((err) => aviso(err.message, "error")));
  const tablaPagos = $("#pagos-ficha");
  if (tablaPagos) atarRecibos(tablaPagos);
  seccionCarpeta(cl, carpeta);
  seccionDatosCliente(cl, historial).catch((err) => {
    const lugar = $("#datos-cliente");
    if (lugar) lugar.innerHTML = `<p class="alerta a-ambar">No se pudieron mostrar los datos del cliente: ${esc(err.message)}</p>`;
  });
  seccionCiRepetida(cl, f.cedula_repetida_con).catch(() => {
    const lugar = $("#ficha-ci");
    if (lugar && f.cedula_repetida_con?.length) lugar.innerHTML = `<p class="alerta a-rojo">La misma CI está cargada en otro cliente: mientras sea así, ninguno de los dos recibe plata. No se pudo leer el detalle.</p>`;
  });
  seccionTildes(cl).catch((err) => {
    const lugar = $("#tildes-carpeta");
    if (lugar) lugar.innerHTML = `<p class="alerta a-ambar">No se pudieron mostrar las tildes de la carpeta: ${esc(err.message)}</p>`;
  });
  leerDomicilio(cl).then((d) => {
    const l = $("#ficha-domicilio");
    if (!l || !l.isConnected) return;
    l.innerHTML = `<h3>Domicilio</h3>${htmlDomicilio(d)}${d?.estado === "VERIFICADO" ? `<p><button type="button" class="secundario" data-cargar-visita>Cargar una visita al domicilio</button></p>` : ""}`;
    l.querySelector("[data-cargar-visita]")?.addEventListener("click", () => vistaCargarVisita(cl, () => vistaFicha(cl)).catch((err) => aviso(err.message, "error")));
  });
  datosParaPrestar(cl).catch((err) => {
    const lugar = $("#otorg");
    if (lugar) lugar.innerHTML = `<p class="alerta a-ambar">No se pudieron mostrar los datos para prestar: ${esc(err.message)}</p>`;
  });
  contenido.querySelectorAll("tr.clic").forEach((tr) => tr.addEventListener("click", () => vistaPrestamo(tr.dataset.pr).catch((err) => aviso(err.message, "error"))));
  $("#nuevo-prestamo")?.addEventListener("click", () => vistaSolicitud(cl).catch((err) => aviso(err.message, "error")));
  contenido.querySelectorAll("a[data-contacto]").forEach((a) => a.addEventListener("click", (ev) => contactoPermitido(ev)));
  $("#editar").addEventListener("click", () => {
    const ed = $("#edicion");
    ed.hidden = false;
    const g = { ...f, tipo_documento: "CI", __edicion: true };
    if (!g.primer_nombre) {
      const [p1, ...resto] = String(f.nombres || cliente.nombre || "").trim().split(/\s+/);
      g.primer_nombre = p1 ?? "";
      if (f.nombres) g.segundo_nombre = g.segundo_nombre || resto.join(" ");
      else if (!f.apellido1) g.apellido1 = resto.join(" ");
    }
    for (const k of NUMERICOS) if (g[k]) g[k] = soloDigitos(g[k]);
    const fijo = Boolean(f.canal_captacion);
    ed.innerHTML = `<form id="f-ficha"><strong>Editar datos</strong>${formularioFicha(g, fijo)}
      ${f.ficha_version ? `<label>Motivo del cambio <input name="motivo" maxlength="300" autocomplete="off" placeholder="Por ejemplo: el cliente cambió de teléfono"></label>
      <p class="pista">Queda en el historial con tu usuario y la fecha. Nombres, apellidos, cédula y fecha de nacimiento ya cargados los corrige solo el Administrador.</p>` : ""}
      <div><button type="submit">Guardar</button> <button type="button" class="secundario" id="cancelar">Cancelar</button></div></form>`;
    $("#cancelar").addEventListener("click", () => {
      ed.hidden = true;
      ed.innerHTML = "";
    });
    cargarBarrios($("#f-ficha"));
    formulario(
      $("#f-ficha"),
      "ficha_guardar",
      (fd) => ({
        cliente_id: cl,
        ...datosFicha(fd, fijo ? { canal_captacion: f.canal_captacion, canal_descripcion: f.canal_descripcion ?? "" } : {}, true),
        ...String(fd.get("motivo") ?? "").trim() ? { motivo: String(fd.get("motivo")).trim() } : {}
      }),
      (resultado) => vistaFicha(cl, resultado),
      (d) => revisarCambiosFicha(f, d, cliente.nombre)
    );
    ed.scrollIntoView({ block: "nearest" });
  });
}
async function vistaCedulas() {
  contenido.innerHTML = `<h2>Cédulas</h2>

      <div id="ci-estado"><p class="pista">Leyendo el estado de las cédulas...</p></div>
      <p class="pista">Desde la cédula mínima el sistema guarda solo los 3 últimos dígitos y una huella. Las fichas cargadas antes
        pueden tener la CI completa: este botón las pasa a la forma nueva, todas juntas. No se deshace. Mientras quede alguna,
        no se pueden cargar ni buscar cédulas.</p>
      <p class="botones"><button type="button" class="secundario" id="reducir-ci">Reducir cédulas guardadas</button></p>
      <div id="reducir-ci-r"></div>
      <form id="f-buscar-ci-hist"><label>Buscar una CI también en las versiones anteriores de las fichas
        <input name="cedula" inputmode="numeric" autocomplete="off" placeholder="CI completa, solo números"></label>
        <button type="submit" class="secundario">Buscar</button></form>
      <div id="hallados-ci-hist"></div>`;
  const estadoCi = async () => {
    const lugar = $("#ci-estado");
    if (!lugar) return;
    try {
      const e = await comando("cedula_estado", crypto.randomUUID(), {});
      if (!lugar.isConnected) return;
      const pend = Number(e?.pendientes ?? 0);
      lugar.innerHTML = `${pend ? `<p class="alerta a-ambar" id="ci-pendientes">Hay ${pend} ${pend === 1 ? "ficha" : "fichas"} con la CI completa. Hasta reducirlas no se pueden cargar ni buscar cédulas.</p>` : ""}
        <div class="resumen" id="ci-resumen">
        <span>Clientes con cédula</span><span>${esc(String(e?.clientes_con_huella ?? 0))}</span>
        <span>Clientes sin cédula cargada</span><span>${esc(String(e?.clientes_sin_cedula ?? 0))}</span>
        <span>Clientes con la CI repetida</span><span>${esc(String(e?.clientes_con_ci_repetida ?? 0))}</span>
        <span>Clave de la cédula</span><span>${e?.clave_version ? `versión ${esc(String(e.clave_version))}, desde el ${fecha(e.clave_registrada_en)}` : "todavía no registrada"}</span>
        ${Number(e?.huellas_otra_clave ?? 0) ? `<span>Cédulas de otra clave</span><span class="t-ambar">${esc(String(e.huellas_otra_clave))}</span>` : ""}
        </div>
        ${e?.clave_version ? "" : `<p class="alerta a-ambar" id="ci-sin-clave">Antes de cargar, buscar o reducir cédulas hay que registrar la clave del servidor. Hacelo una sola vez, después de guardar la clave fuera de Supabase.</p>
        <p class="botones"><button type="button" id="registrar-clave">Registrar la clave de la cédula</button></p><div id="registrar-clave-r"></div>`}`;
      $("#registrar-clave")?.addEventListener("click", async (ev) => {
        if (!await revisarAntes({
          titulo: "¿Registrar la clave de la cédula?",
          filas: [["Qué hace", "Registra la clave que tiene el servidor"]],
          alertas: [["Se hace una sola vez y no se cambia desde la app.", "ambar"]],
          confirmar: "Registrar la clave"
        })) return;
        ev.target.disabled = true;
        try {
          await comando("cedula_clave_registrar", crypto.randomUUID(), {});
          estadoCi();
        } catch (err) {
          const r = $("#registrar-clave-r");
          if (r) r.innerHTML = `<p class="alerta a-rojo">${esc(err.message)}</p>`;
          ev.target.disabled = false;
        }
      });
    } catch (err) {
      if (lugar.isConnected) lugar.innerHTML = `<p class="alerta a-rojo">${esc(err.message)}</p>`;
    }
  };
  estadoCi();
  const fh = $("#f-buscar-ci-hist");
  if (fh) fh.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const lugar = $("#hallados-ci-hist");
    const ci = soloDigitos(new FormData(fh).get("cedula"));
    if (!/^\d{3,12}$/.test(ci)) {
      lugar.innerHTML = `<p class="alerta a-ambar">Escribí la CI completa, solo con números.</p>`;
      return;
    }
    lugar.textContent = "Buscando...";
    try {
      const r = await comando("cliente_buscar_cedula", crypto.randomUUID(), { cedula: ci, historico: true });
      const hs = r?.clientes ?? [];
      lugar.innerHTML = hs.length ? `<ul>${hs.map((h) => `<li class="clic" data-cl="${esc(h.cliente_id)}">${esc(h.nombre ?? "(sin nombre)")}: versión ${esc(String(h.ficha_version))} de la ficha, ${fecha(h.guardada_en)}${h.vigente ? " (la actual)" : " (anterior)"}</li>`).join("")}</ul>` : "<p>Ninguna versión de ficha tiene esa CI.</p>";
      lugar.querySelectorAll("li.clic").forEach((li) => li.addEventListener("click", () => vistaFicha(li.dataset.cl).catch((err) => aviso(err.message, "error"))));
    } catch (err) {
      lugar.innerHTML = `<p class="alerta a-rojo">${esc(err.message)}</p>`;
    }
  });
  $("#reducir-ci")?.addEventListener("click", async (ev) => {
    const lugar = $("#reducir-ci-r");
    if (!await revisarAntes({
      titulo: "¿Reducir las cédulas guardadas?",
      filas: [["Qué hace", "Pasa todas las CI completas a sus 3 últimos dígitos y su huella"]],
      alertas: [["No se deshace.", "rojo"]],
      confirmar: "Reducir las cédulas"
    })) return;
    ev.target.disabled = true;
    try {
      const r = await comando("cedula_reducir", crypto.randomUUID(), {});
      lugar.innerHTML = `<p class="alerta a-verde">${r?.reducidas ? `Listo: ${esc(String(r.reducidas))} ${r.reducidas === 1 ? "ficha reducida" : "fichas reducidas"}.` : "No quedaba ninguna CI completa."}</p>`;
      estadoCi();
    } catch (err) {
      lugar.innerHTML = `<p class="alerta a-rojo">${esc(err.message)}</p>`;
      ev.target.disabled = false;
    }
  });
}
function revisarCambiosFicha(f, d, nombre) {
  const norm = (k, v) => NUMERICOS.includes(k) || k === "ingresos" ? soloDigitos(String(v ?? "")) : String(v ?? "").trim();
  const dirCambia = (k) => String(f[k] ?? "").trim().toLowerCase() !== String(d[k] ?? "").trim().toLowerCase();
  const nombreCanal = (v) => CANALES.find(([c]) => c === v)?.[1] ?? v;
  const mostrar2 = (k, v) => {
    v = NUMERICOS.includes(k) ? soloDigitos(String(v ?? "")) : v;
    return !v ? "(vacío)" : k === "canal_captacion" ? nombreCanal(v) : k === "fecha_nacimiento" ? fecha(v) : k === "ingresos" ? fmt(soloDigitos(String(v))) : v;
  };
  const cambios = CAMPOS_FICHA.filter(([k]) => k !== "cedula" && k in d && norm(k, f[k]) !== norm(k, d[k]));
  const filas = [["Cliente", nombre ?? "-"]];
  for (const [k, t] of cambios) filas.push([t.replace(/ \(.*\)$/, ""), `${mostrar2(k, f[k])} → ${mostrar2(k, d[k])}`, "ambar"]);
  if (d.cedula) filas.push(["Número de CI", `se cambia (terminada en ${d.cedula.slice(-3)})`, "ambar"]);
  if (d.motivo) filas.push(["Motivo", d.motivo]);
  const alertas = [];
  if (!cambios.length && !d.cedula) alertas.push(["No cambiaste ningún dato.", "ambar"]);
  if (["direccion", "barrio", "ciudad"].some(dirCambia)) {
    alertas.push(["Cambia la dirección: hace falta una visita nueva al domicilio antes de entregarle plata.", "ambar"]);
  }
  return revisarAntes({ titulo: "Revisá los cambios de la ficha", filas, alertas, confirmar: "Guardar los cambios" });
}
const pctMora = (v) => v === null || v === void 0 ? "la del préstamo" : `${String(Number(v)).replace(".", ",")}%`;
function leerPct(texto, campo, min, max, vacio) {
  const t = String(texto ?? "").trim().replace("%", "").trim();
  if (t === "" && vacio) return null;
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(t)) throw new Error(`${campo}: escribí un número con hasta 2 decimales, por ejemplo 2,24.`);
  const n = Number(t.replace(",", "."));
  if (n < min || n > max) throw new Error(`${campo}: va de ${String(min).replace(".", ",")} a ${max}.`);
  return n;
}
async function vistaAjustesMora() {
  const [actual] = await leer(sb.rpc("ajustes_mora"));
  const cambios = await leer(sb.rpc("ajustes_mora_historial")).catch(() => []);
  const a = actual ?? {};
  contenido.innerHTML = `<h2>Ajustes de mora</h2>
    <div class="datos">
      <span>Tasa de mora por mes</span><span id="m-tasa">${esc(pctMora(a.tasa_mensual_pct))}</span>
      <span>Días de gracia</span><span id="m-gracia">${esc(String(a.dias_gracia ?? "-"))}</span>
      <span>Recargo sobre la mora</span><span id="m-recargo">${esc(pctMora(a.punitorio_pct ?? 0))}</span></div>
    <p class="pista">La mora nunca pasa la tasa del préstamo: si el préstamo es al 5% por mes, la mora usa como mucho 5%.
      El recargo se suma encima de la tasa. Un cambio vale desde hoy en adelante; no cambia lo ya cobrado.</p>
    ${a.puede_cambiar ? `<form id="f-mora" class="formulario">
      <label>Tasa de mora por mes (%)<input name="tasa" inputmode="decimal" placeholder="en blanco: la del préstamo"
        value="${a.tasa_mensual_pct === null || a.tasa_mensual_pct === void 0 ? "" : esc(String(Number(a.tasa_mensual_pct)).replace(".", ","))}"></label>
      <label>Días de gracia<input name="gracia" inputmode="numeric" required value="${esc(String(a.dias_gracia ?? 15))}"></label>
      <label>Recargo sobre la mora (%)<input name="recargo" inputmode="decimal" required value="${esc(String(Number(a.punitorio_pct ?? 0)).replace(".", ","))}"></label>
      <label>Motivo del cambio<input name="motivo" required minlength="10" maxlength="300"></label>
      <p class="botones"><button type="submit">Guardar ajustes</button></p></form>` : `<p class="pista" id="m-solo-admin">Solo un Administrador puede cambiar estos valores.</p>`}
    <h3>Cambios</h3>
    ${cambios.length ? `<table id="m-cambios"><thead><tr><th>Fecha</th><th>Tasa</th><th class="n">Gracia</th><th>Recargo</th><th>Quién</th><th>Motivo</th></tr></thead><tbody>
      ${cambios.map((c) => `<tr><td>${esc(fechaCorta(c.creado_en))}</td><td>${esc(pctMora(c.tasa_mensual_pct))}</td><td class="n">${esc(String(c.dias_gracia))}</td>
        <td>${esc(pctMora(c.punitorio_pct))}</td><td>${esc(c.quien ?? "-")}</td><td>${esc(c.motivo ?? "")}</td></tr>`).join("")}</tbody></table>` : `<p class="pista">Todavía no hubo cambios.</p>`}
`;
  await agregarAjusteDescuento(Boolean(a.puede_cambiar)).catch(() => {
  });
  const form = $("#f-mora");
  if (!form) return;
  formulario(form, "mora_ajustar", (fd) => {
    const g = String(fd.get("gracia") ?? "").trim();
    if (!/^\d{1,2}$/.test(g) || Number(g) < 1 || Number(g) > 30) throw new Error("Días de gracia: va de 1 a 30.");
    const motivo = String(fd.get("motivo") ?? "").trim();
    if (motivo.length < 10) throw new Error("Escribí el motivo del cambio (10 letras como mínimo).");
    return {
      tasa_mensual_pct: leerPct(fd.get("tasa"), "Tasa de mora", 0.01, 100, true),
      dias_gracia: Number(g),
      punitorio_pct: leerPct(fd.get("recargo"), "Recargo", 0, 30, false),
      motivo,
      version: Number(a.version ?? 0)
    };
  }, () => vistaAjustesMora(), (d) => revisarAntes({
    titulo: "Revisá los ajustes de mora",
    filas: [
      ["Tasa por mes", `${pctMora(a.tasa_mensual_pct)} → ${pctMora(d.tasa_mensual_pct)}`, d.tasa_mensual_pct !== (a.tasa_mensual_pct === null ? null : Number(a.tasa_mensual_pct)) ? "ambar" : void 0],
      ["Días de gracia", `${a.dias_gracia} → ${d.dias_gracia}`, d.dias_gracia !== Number(a.dias_gracia) ? "ambar" : void 0],
      ["Recargo", `${pctMora(a.punitorio_pct)} → ${pctMora(d.punitorio_pct)}`, d.punitorio_pct !== Number(a.punitorio_pct) ? "ambar" : void 0],
      ["Motivo", d.motivo]
    ],
    alertas: [["Vale desde hoy para todos los préstamos. Lo ya cobrado no cambia.", "ambar"]],
    confirmar: "Cambiar la mora"
  }));
}
async function agregarAjusteDescuento(puedeCambiar) {
  let cambios = [];
  try {
    cambios = await leer(sb.from("parametros_descuento").select("version,pct_sin_admin,desde,motivo").order("version", { ascending: false }).limit(10));
  } catch {
    cambios = [];
  }
  const actual = cambios.length ? Number(cambios[0].pct_sin_admin) : 25;
  contenido.insertAdjacentHTML("beforeend", `<h2>Descuento por cancelación anticipada</h2>
    <div class="datos"><span>Supervisor, Operador y Cajero descuentan hasta</span><span id="d-pct">${actual}% del interés de las cuotas sin vencer</span>
      <span>El Administrador descuenta hasta</span><span>todo ese interés</span></div>
    <p class="pista">Nunca se descuenta capital ni seguro. Un cambio vale para los próximos cobros.</p>
    ${puedeCambiar ? `<form id="f-desc-pct" class="formulario">
      <label>Porcentaje (0 a 100)<input name="pct" inputmode="numeric" required value="${actual}"></label>
      <label>Motivo del cambio<input name="motivo" required minlength="10" maxlength="500"></label>
      <p class="botones"><button type="submit">Guardar porcentaje</button></p></form>` : ""}
    ${cambios.length ? `<table id="d-cambios"><thead><tr><th>Fecha</th><th class="n">Porcentaje</th><th>Motivo</th></tr></thead><tbody>
      ${cambios.map((c) => `<tr><td>${esc(fechaCorta(c.desde))}</td><td class="n">${esc(String(c.pct_sin_admin))}%</td><td>${esc(c.motivo ?? "")}</td></tr>`).join("")}</tbody></table>` : `<p class="pista">Sin cambios: vale el 25%.</p>`}`);
  const form = $("#f-desc-pct");
  if (!form) return;
  formulario(form, "descuento_ajustar", (fd) => {
    const t = String(fd.get("pct") ?? "").trim().replace("%", "").trim();
    if (!/^\d{1,3}$/.test(t) || Number(t) > 100) throw new Error("Porcentaje: un número entero de 0 a 100.");
    const motivo = String(fd.get("motivo") ?? "").trim();
    if (motivo.length < MOTIVO_MIN) throw new Error(`Escribí el motivo del cambio (al menos ${MOTIVO_MIN} letras).`);
    return { pct_sin_admin: Number(t), motivo };
  }, () => vistaAjustesMora(), (d) => revisarAntes({
    titulo: "Revisá el porcentaje de descuento",
    filas: [
      ["Supervisor, Operador y Cajero", `${actual}% → ${d.pct_sin_admin}%`, d.pct_sin_admin !== actual ? "ambar" : void 0],
      ["Motivo", d.motivo]
    ],
    alertas: [["Vale para los próximos cobros. Lo ya cobrado no cambia.", "ambar"]],
    confirmar: "Cambiar el porcentaje"
  }));
}
const SEGURO_JUNTO = true;
const PERIODOS = [["hoy", "Hoy"], ["mes", "Este mes"], ["mes_pasado", "Mes pasado"], ["todo", "Desde el inicio"]];
function rangoPeriodo(clave, hoy = hoyLocal()) {
  const [a, m] = hoy.split("-").map(Number);
  const iso = (y, mm, d) => `${y}-${String(mm).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (clave === "hoy") return { desde: hoy, hasta: hoy };
  if (clave === "mes") return { desde: iso(a, m, 1), hasta: hoy };
  if (clave === "mes_pasado") {
    const y = m === 1 ? a - 1 : a, mm = m === 1 ? 12 : m - 1;
    return { desde: iso(y, mm, 1), hasta: iso(y, mm, new Date(Date.UTC(y, mm, 0)).getUTCDate()) };
  }
  return { desde: null, hasta: hoy };
}
function conceptosCobrado(r) {
  const n = (k) => Number(r[k] ?? 0);
  const seguro = SEGURO_JUNTO ? n("seguro_cuota") + n("seguro_tasa") : n("seguro_cuota");
  const interes = SEGURO_JUNTO ? n("interes") : n("interes") + n("seguro_tasa");
  const filas = [["Capital", n("capital")], ["Interés", interes], ["Seguro", seguro], ["Mora", n("mora")]];
  if (n("comision_envio")) filas.push(["Comisión de envío", n("comision_envio")]);
  if (n("a_favor_cliente")) filas.push(["Quedó a favor del cliente", n("a_favor_cliente")]);
  if (n("recuperado")) filas.push(["Recuperado de préstamos dados de baja", n("recuperado")]);
  if (n("otros")) filas.push(["Otros", n("otros")]);
  return filas;
}
async function vistaLoCobrado(clave = "mes") {
  const { desde, hasta } = rangoPeriodo(clave);
  const r = await leer(sb.rpc("lo_cobrado_periodo", { p_desde: desde, p_hasta: hasta }));
  const filas = conceptosCobrado(r);
  const sc = Number(r.seguro_cuota ?? 0), st = Number(r.seguro_tasa ?? 0);
  const titulo = clave === "todo" ? `Hasta el ${fechaCorta(hasta)}` : desde === hasta ? `El ${fechaCorta(hasta)}` : `Del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`;
  const cobros = Number(r.cobros ?? 0), rev = Number(r.reversiones ?? 0), prs = Number(r.prestamos ?? 0);
  contenido.innerHTML = `<h2>Lo cobrado</h2>
    <p class="botones" id="c-periodos">${PERIODOS.map(([k, t]) => `<button data-p="${k}" class="${k === clave ? "" : "secundario"}">${t}</button>`).join("")}</p>
    <p class="pista" id="c-rango">${esc(titulo)}</p>
    ${r.cuadra === false || r.fondo_cuadra === false ? `<p class="alerta a-rojo" id="c-no-cuadra">Estos números no cuadran con la caja${r.cuadra === false ? ` (diferencia ${fmt(r.diferencia)})` : ""}. No los uses y avisá al Administrador.</p>` : ""}
    <div class="datos" id="c-totales">
      <span>Entró a la caja</span><span id="c-caja">${fmt(r.entro_caja)}</span>
      ${filas.map(([t, v]) => `<span>${esc(t)}</span><span>${fmt(v)}</span>`).join("")}</div>
    ${SEGURO_JUNTO && st ? `<p class="pista" id="c-seguro">El seguro junta ${fmt(sc)} de los préstamos por cuota y ${fmt(st)} que es el 10% del interés de los préstamos por tasa.</p>` : ""}
    <p class="pista" id="c-cuenta">${cobros ? `${cobros} ${cobros === 1 ? "cobro" : "cobros"} en ${prs} ${prs === 1 ? "préstamo" : "préstamos"}.` : "No hubo cobros en este período."}${rev ? ` Incluye ${rev} ${rev === 1 ? "pago anulado, que resta" : "pagos anulados, que restan"} en la fecha en que se anularon.` : ""}</p>
    ${Number(r.de_reconstruidos ?? 0) ? `<p class="pista" id="c-reconstruidos">De lo que entró, ${fmt(r.de_reconstruidos)} vino de préstamos migrados sin el plan de cuotas original.</p>` : ""}
    <p class="pista">Es lo que entró por cobros de préstamos. No es la ganancia: no descuenta gastos ni lo que se prestó.</p>`;
  contenido.querySelectorAll("#c-periodos button").forEach((b) => b.addEventListener("click", () => {
    aviso("");
    vistaLoCobrado(b.dataset.p).catch((err) => aviso(err.message, "error"));
  }));
}
const ORIGEN_EXCEL = { nuevo: "Nuevo", migrado: "Migrado", reconstruido: "Migrado sin plan original" };
const TIPO_COBRO_EXCEL = {
  cobro: "Cobro",
  anulacion: "Anulación de un pago (resta)",
  recuperacion: "Recuperación",
  anulacion_recuperacion: "Anulación de una recuperación (resta)"
};
const NOTA_GASTO_EXCEL = {
  correccion: "Corrección de un gasto anterior",
  corregido: "Se corrigió después",
  reemplazo: "Reemplaza un gasto corregido"
};
const nombreFormaExcel = (f) => f ? FORMAS.find(([k]) => k === f)?.[1] ?? f : "";
export function hojasExcel(r) {
  const lista = (k) => Array.isArray(r?.[k]) ? r[k] : [];
  const sinPlan = ORIGEN_EXCEL.reconstruido;
  const prestamos = {
    nombre: "Préstamos",
    columnas: [
      { titulo: "Código", tipo: "texto", ancho: 11 },
      { titulo: "Cliente", tipo: "texto", ancho: 26 },
      { titulo: "Estado", tipo: "texto", ancho: 15 },
      { titulo: "Cálculo", tipo: "texto", ancho: 10 },
      { titulo: "Fecha de entrega", tipo: "fecha", ancho: 12 },
      { titulo: "Capital entregado", tipo: "numero" },
      { titulo: "Cuotas", tipo: "entero", ancho: 8 },
      { titulo: "Valor de la cuota", tipo: "numero" },
      { titulo: "Saldo de capital", tipo: "numero" },
      { titulo: "Días de atraso", tipo: "entero", ancho: 9 },
      { titulo: "Origen", tipo: "texto", ancho: 24 }
    ],
    filas: lista("prestamos").map((p) => [
      p.codigo,
      p.cliente,
      ESTADOS[p.estado] ?? p.estado,
      p.modo === "cuota" ? "Por cuota" : "Por tasa",
      p.fecha_entrega,
      p.capital_entregado,
      p.cuotas,
      p.valor_cuota,
      p.saldo_capital,
      p.dias_atraso,
      ORIGEN_EXCEL[p.origen] ?? p.origen
    ]),
    totales: [{ col: 5, tipo: "sumasi", colCriterio: 10, distintoDe: sinPlan }, { col: 8, tipo: "suma" }]
  };
  const cuotas = {
    nombre: "Cuotas",
    columnas: [
      { titulo: "Código", tipo: "texto", ancho: 11 },
      { titulo: "Cliente", tipo: "texto", ancho: 26 },
      { titulo: "Cálculo", tipo: "texto", ancho: 10 },
      { titulo: "Cuota", tipo: "entero", ancho: 7 },
      { titulo: "Vencimiento", tipo: "fecha", ancho: 12 },
      { titulo: "Valor de la cuota", tipo: "numero" },
      { titulo: "Capital", tipo: "numero" },
      { titulo: "Seguro", tipo: "numero" },
      { titulo: "Interés", tipo: "numero" },
      { titulo: "Lo pagado", tipo: "numero" },
      { titulo: "Saldo", tipo: "numero" },
      { titulo: "Origen", tipo: "texto", ancho: 24 },
      { titulo: "Nota", tipo: "texto", ancho: 48 }
    ],
    filas: lista("cuotas").map((q) => [
      q.codigo,
      q.cliente,
      q.modo === "cuota" ? "Por cuota" : "Por tasa",
      q.nro,
      q.vencimiento,
      q.cuota,
      q.capital,
      q.seguro,
      q.interes,
      q.pagado,
      q.saldo,
      ORIGEN_EXCEL[q.origen] ?? q.origen,
      q.modo === "tasa" ? "Por tasa el interés corre por días: el saldo es lo pendiente hoy de cada cuota vencida." : Number(q.descontado ?? 0) > 0 ? `Descuento por cancelación anticipada: ${Number(q.descontado).toLocaleString("es-PY")} (no entra en lo pagado).` : ""
    ]),
    totales: [{ col: 9, tipo: "sumasi", colCriterio: 11, distintoDe: sinPlan }, { col: 10, tipo: "suma" }]
  };
  const cob = lista("cobros");
  const hayOtros = cob.some((c) => Number(c.otros ?? 0) !== 0);
  const colsCobro = [
    { titulo: "Fecha", tipo: "fecha", ancho: 12 },
    { titulo: "Código", tipo: "texto", ancho: 11 },
    { titulo: "Cliente", tipo: "texto", ancho: 26 },
    { titulo: "Tipo", tipo: "texto", ancho: 22 },
    { titulo: "Entró a la cuenta", tipo: "numero" },
    { titulo: "Capital", tipo: "numero" },
    { titulo: "Interés", tipo: "numero" },
    { titulo: "Seguro", tipo: "numero" },
    { titulo: "Mora", tipo: "numero" },
    { titulo: "Comisión de envío", tipo: "numero" },
    { titulo: "A favor del cliente", tipo: "numero" },
    { titulo: "Recuperado", tipo: "numero" },
    ...hayOtros ? [{ titulo: "Otros", tipo: "numero" }] : [],
    { titulo: "Forma de pago", tipo: "texto", ancho: 14 },
    { titulo: "Cuenta", tipo: "texto", ancho: 18 },
    { titulo: "Quién", tipo: "texto", ancho: 22 }
  ];
  const cobros = {
    nombre: "Cobros",
    columnas: colsCobro,
    filas: cob.map((c) => [
      c.fecha,
      c.codigo,
      c.cliente,
      TIPO_COBRO_EXCEL[c.tipo] ?? c.tipo,
      c.entro,
      c.capital,
      c.interes,
      c.seguro,
      c.mora,
      c.comision,
      c.a_favor,
      c.recuperado,
      ...hayOtros ? [c.otros] : [],
      nombreFormaExcel(c.forma),
      c.cuenta,
      c.quien
    ]),
    totales: Array.from({ length: hayOtros ? 9 : 8 }, (_, i) => ({ col: 4 + i, tipo: "suma" }))
  };
  const gastos = {
    nombre: "Gastos",
    columnas: [
      { titulo: "Fecha", tipo: "fecha", ancho: 12 },
      { titulo: "Concepto", tipo: "texto", ancho: 24 },
      { titulo: "Descripción", tipo: "texto", ancho: 36 },
      { titulo: "Monto", tipo: "numero" },
      { titulo: "Forma de pago", tipo: "texto", ancho: 14 },
      { titulo: "Cuenta", tipo: "texto", ancho: 18 },
      { titulo: "Quién", tipo: "texto", ancho: 22 },
      { titulo: "Nota", tipo: "texto", ancho: 30 }
    ],
    filas: lista("gastos").map((g) => [
      g.fecha,
      g.concepto,
      g.descripcion,
      g.monto,
      nombreFormaExcel(g.forma),
      g.cuenta,
      g.quien,
      NOTA_GASTO_EXCEL[g.nota] ?? ""
    ]),
    totales: [{ col: 3, tipo: "suma" }]
  };
  const clientes = {
    nombre: "Clientes",
    columnas: [
      { titulo: "Nombre", tipo: "texto", ancho: 28 },
      { titulo: "Barrio", tipo: "texto", ancho: 20 },
      { titulo: "Ciudad", tipo: "texto", ancho: 18 },
      { titulo: "Préstamos activos", tipo: "entero", ancho: 10 },
      { titulo: "Capital en la calle", tipo: "numero" }
    ],
    filas: lista("clientes").map((c) => [c.nombre, c.barrio, c.ciudad, c.activos, c.capital]),
    totales: [{ col: 3, tipo: "suma" }, { col: 4, tipo: "suma" }]
  };
  return [prestamos, cuotas, cobros, gastos, clientes];
}
export function controlesExcel(r) {
  const cob = Array.isArray(r?.cobros) ? r.cobros : [];
  const gas = Array.isArray(r?.gastos) ? r.gastos : [];
  const problemas = [];
  const noCuadra = cob.filter((c) => c.cuadra === false).length;
  if (noCuadra) problemas.push(`${noCuadra} ${noCuadra === 1 ? "cobro no cuadra" : "cobros no cuadran"} con lo que entró a la cuenta`);
  if (cob.reduce((s, c) => s + Number(c.entro ?? 0), 0) !== Number(r?.cobros_total ?? 0)) problemas.push("el total de cobros no coincide con la base");
  if (gas.reduce((s, g) => s + Number(g.monto ?? 0), 0) !== Number(r?.gastos_total ?? 0)) problemas.push("el total de gastos no coincide con la base");
  return problemas;
}
const PERIODOS_EXCEL = [["mes", "Este mes"], ["mes_pasado", "Mes pasado"], ["anio", "Este año"]];
function rangoExcel(clave, hoy = hoyLocal()) {
  if (clave === "anio") return { desde: `${hoy.slice(0, 4)}-01-01`, hasta: hoy };
  return rangoPeriodo(clave, hoy);
}
async function vistaExcel() {
  const { desde, hasta } = rangoExcel("mes");
  contenido.innerHTML = `<h2>Bajar Excel</h2>
    <p class="pista">Un archivo con cinco hojas: préstamos, cuotas, cobros, gastos y clientes. Préstamos, cuotas y clientes salen como están hoy; cobros y gastos, del período que elijas.</p>
    <p class="botones" id="x-periodos">${PERIODOS_EXCEL.map(([k, t]) => `<button type="button" data-p="${k}" class="${k === "mes" ? "" : "secundario"}">${t}</button>`).join("")}</p>
    <form id="f-excel" class="formulario">
      <label>Desde<input name="desde" type="date" required value="${esc(desde)}" max="${esc(hasta)}"></label>
      <label>Hasta<input name="hasta" type="date" required value="${esc(hasta)}" max="${esc(hasta)}"></label>
      <button type="submit" id="x-bajar">Bajar Excel</button>
    </form>
    <div id="x-resultado"></div>
    <p class="pista" id="x-privado">El archivo tiene los nombres y barrios de tus clientes. Guardalo en un lugar seguro y no lo compartas.</p>`;
  const f = $("#f-excel");
  contenido.querySelectorAll("#x-periodos button").forEach((b) => b.addEventListener("click", () => {
    const rg = rangoExcel(b.dataset.p);
    f.elements.desde.value = rg.desde;
    f.elements.hasta.value = rg.hasta;
    contenido.querySelectorAll("#x-periodos button").forEach((o) => o.classList.toggle("secundario", o !== b));
  }));
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    aviso("");
    const d = f.elements.desde.value, h = f.elements.hasta.value, boton = $("#x-bajar");
    if (!d || !h) return aviso("Elegí las fechas desde y hasta.", "error");
    if (d > h) return aviso("La fecha desde no puede ser posterior a la fecha hasta.", "error");
    boton.disabled = true;
    const res = $("#x-resultado");
    res.innerHTML = `<p class="pista">Armando el archivo…</p>`;
    try {
      const r = await leer(sb.rpc("exportar_excel", { p_desde: d, p_hasta: h }));
      const problemas = controlesExcel(r);
      if (problemas.length) {
        res.innerHTML = `<p class="alerta a-rojo" id="x-no-cuadra">No bajé el archivo: ${esc(problemas.join("; "))}. Avisame para revisarlo.</p>`;
        return;
      }
      const hojas = hojasExcel(r);
      const bytes = libroXlsx(hojas, { titulo: `FinPrest del ${fechaCorta(d)} al ${fechaCorta(h)}`, autor: r.quien ?? "" });
      const nombre = `FinPrest_${d}_al_${h}.xlsx`;
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = nombre;
      a.hidden = true;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 6e4);
      const cuenta = hojas.map((x) => `<span>${esc(x.nombre)}</span><span>${x.filas.length}</span>`).join("");
      res.innerHTML = `<p class="alerta a-verde" id="x-listo">Listo: ${esc(nombre)}. Lo encontrás en las descargas del teléfono.</p>
        <div class="datos" id="x-filas">${cuenta}</div>`;
    } catch (err) {
      res.innerHTML = "";
      aviso(err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });
}
async function vistaResumenNegocio() {
  const r = await leer(sb.rpc("resumen_negocio"));
  const n = (k) => Number(r[k] ?? 0);
  const pct2 = (v) => v === null || v === void 0 ? null : `${Number(v).toLocaleString("es-PY", { maximumFractionDigits: 1 })}%`;
  const riesgo = n("cartera_riesgo");
  const resultado = n("resultado_mes");
  const sinPasar = n("atrasados_sin_pasar");
  const cuotas = n("vence_cuotas"), prs = n("vence_prestamos");
  contenido.innerHTML = `<h2>Resumen del negocio</h2>
    <p class="pista" id="r-hora">Al ${esc(fechaCorta(r.hoy))}, con lo registrado hasta ahora.</p>
    <div class="datos" id="r-cifras">
      <span>Saldo de caja</span><span id="r-caja">${fmt(r.caja)}</span>
      <span>Cartera activa</span><span id="r-cartera">${fmt(r.cartera_activa)}</span>
      <span>Cartera en riesgo</span><span id="r-riesgo">${fmt(riesgo)}${riesgo ? ` (${pct2(r.riesgo_pct)})` : ""}</span>
      <span>Fondo de impagos</span><span id="r-fondo">${fmt(r.fondo)}</span>
      <span>Cobertura del fondo</span><span id="r-cobertura">${r.cobertura_pct === null || r.cobertura_pct === void 0 ? "Sin cartera en riesgo" : `${pct2(r.cobertura_pct)} de lo atrasado`}</span>
      <span>Resultado del mes</span><span id="r-resultado">${fmt(resultado)}</span>
      <span>Vence en 7 días</span><span id="r-vence">${fmt(r.vence_monto)}</span></div>
    ${sinPasar ? `<p class="alerta a-ambar" id="r-sin-pasar">${sinPasar === 1 ? "1 préstamo atrasado todavía figura" : `${sinPasar} préstamos atrasados todavía figuran`} al día en el libro, con ${fmt(r.atrasados_sin_pasar_capital)} de capital. Pasan a vencido cuando se abre Cobros de hoy, y ahí entran en la cartera en riesgo.</p>` : ""}
    <p class="pista" id="r-explica-cartera">Cartera activa es el capital prestado que falta cobrar. En riesgo es la parte vencida o en cobro judicial.</p>
    <p class="pista" id="r-explica-resultado">Resultado del ${esc(fechaCorta(r.mes_desde))} a hoy: entraron ${fmt(r.ingresos_mes)} de interés, mora y otros ingresos, y salieron ${fmt(r.egresos_mes)} de gastos, aporte al fondo e interés del banco. El capital prestado o devuelto no cuenta.</p>
    ${n("ingresos_de_reconstruidos") ? `<p class="pista" id="r-reconstruidos">De esos ingresos, ${fmt(r.ingresos_de_reconstruidos)} vino de préstamos migrados sin el plan de cuotas original.</p>` : ""}
    <p class="pista" id="r-explica-vence">${cuotas ? `Del ${esc(fechaCorta(r.vence_desde))} al ${esc(fechaCorta(r.vence_hasta))}: ${cuotas} ${cuotas === 1 ? "cuota" : "cuotas"} de ${prs} ${prs === 1 ? "préstamo" : "préstamos"}, lo que falta pagar de cada una.` : `Nada vence del ${esc(fechaCorta(r.vence_desde))} al ${esc(fechaCorta(r.vence_hasta))}.`} Lo ya atrasado está en Cobros de hoy.</p>
    <p class="botones"><button id="r-cobrado">Ver lo cobrado del mes</button> <button id="r-cobros" class="secundario">Cobros de hoy</button> <button id="r-actualizar" class="secundario">Actualizar</button></p>`;
  $("#r-cobrado").addEventListener("click", () => {
    aviso("");
    vistaLoCobrado("mes").catch((err) => aviso(err.message, "error"));
  });
  $("#r-cobros").addEventListener("click", () => {
    aviso("");
    mostrar("cobros");
  });
  $("#r-actualizar").addEventListener("click", () => {
    aviso("");
    vistaResumenNegocio().catch((err) => aviso(err.message, "error"));
  });
}
const PISTAS_CUENTA = {
  "5.2.13": "Nafta, peajes, pasajes y traslados del negocio.",
  "5.2.08": "Viáticos y comunicaciones para cobrar.",
  "5.2.10": "Lo que no entra en otra cuenta. Describilo con 10 letras como mínimo."
};
const montoDe = (t) => {
  const limpio = String(t ?? "").trim().replace(/[.\s]/g, "");
  if (!/^\d{1,14}$/.test(limpio) || Number(limpio) <= 0) throw new Error("Monto: escribí un número entero mayor que cero, sin comas.");
  if (Number(limpio) > 1e13) throw new Error("Monto: hasta 10.000.000.000.000.");
  return Number(limpio);
};
async function vistaGastos(clave = "mes") {
  const { desde, hasta } = rangoPeriodo(clave);
  const [g, lista] = await Promise.all([leer(sb.rpc("gastos_periodo", { p_desde: desde, p_hasta: hasta })), cajas()]);
  const saldos = lista.map((c) => Number(c.saldo ?? 0));
  const cajaDe = new Map(lista.map((c, i) => [c.id, { ...c, saldo: saldos[i] }]));
  const cuentas = Array.isArray(g.cuentas) ? g.cuentas : [];
  const nombreCuenta = new Map(cuentas.map((c) => [c.cuenta, c.nombre]));
  const hoy = g.hoy ?? hoyLocal();
  const titulo = clave === "todo" ? `Hasta el ${fechaCorta(hasta)}` : desde === hasta ? `El ${fechaCorta(hasta)}` : `Del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`;
  const porCuenta = Array.isArray(g.por_cuenta) ? g.por_cuenta : [];
  const movs = Array.isArray(g.lista) ? g.lista : [];
  const corregir = g.puede_corregir === true;
  const detalle = (m) => {
    if (m.es_correccion) {
      return `Corrección del gasto del ${esc(fechaCorta(m.original_fecha))}${m.original_descripcion ? ` (${esc(m.original_descripcion)})` : ""}` + (m.tipo_correccion === "no_existio" ? " · el gasto no existió" : "") + (m.tipo_correccion === "reemplazo" ? ` · reemplazado por ${fmt(m.reemplazo_monto)}${m.reemplazo_descripcion ? ` (${esc(m.reemplazo_descripcion)})` : ""}` : "") + `<br><span class="pista">Motivo: ${esc(m.descripcion ?? "")}</span>`;
    }
    return `${esc(m.descripcion ?? "")}${m.motivo_fecha ? `<br><span class="pista">Cargado tarde: ${esc(m.motivo_fecha)}</span>` : ""}` + (m.es_reemplazo ? `<br><span class="pista">Reemplaza el gasto del ${esc(fechaCorta(m.reemplaza_fecha))} de ${fmt(m.reemplaza_monto)}</span>` : "") + (m.corregido ? `<br><span class="pista">Corregido${m.corregido_el ? ` el ${esc(fechaCorta(m.corregido_el))}` : ""}${m.corregido_por ? ` por ${esc(m.corregido_por)}` : ""}${m.corregido_motivo ? `: ${esc(m.corregido_motivo)}` : ""}</span>` : "");
  };
  contenido.innerHTML = `<h2>Gastos</h2>
    ${g.puede_registrar ? `<form id="f-gasto" class="formulario">
      <label>Forma de pago ${selectForma()}</label>
      <label>Sale de<select name="caja" required data-saldo="si">${lista.map((c, i) => `<option value="${esc(c.id)}">${esc(c.nombre)} (hay ${fmt(saldos[i])})</option>`).join("")}</select></label>
      <label>Cuenta<select name="cuenta" required><option value="">Elegí la cuenta</option>
        ${cuentas.map((c) => `<option value="${esc(c.cuenta)}">${esc(c.nombre)}</option>`).join("")}</select></label>
      <p class="pista" id="g-pista-cuenta"></p>
      <label>Monto<input name="monto" inputmode="numeric" required autocomplete="off"></label>
      <label>En qué se gastó<input name="descripcion" required maxlength="300" placeholder="por ejemplo: nafta de la moto para cobrar"></label>
      ${g.puede_fecha_anterior ? `<label>Fecha (hasta 7 días atrás)<input name="fecha" type="date" value="${esc(hoy)}" max="${esc(hoy)}" min="${esc(g.fecha_minima ?? "")}"></label>
      <label id="g-motivo-fecha" hidden>Por qué se carga tarde<input name="motivo_fecha" maxlength="300"></label>` : ""}
      <p class="botones"><button type="submit">Registrar el gasto</button></p></form>` : `<p class="pista" id="g-solo">Los gastos los registran solo el Administrador y el Supervisor.</p>`}
    <div id="g-corregir"></div>
    <h3>Lo gastado</h3>
    <p class="botones" id="g-periodos">${PERIODOS.map(([k, t]) => `<button data-p="${k}" class="${k === clave ? "" : "secundario"}">${t}</button>`).join("")}</p>
    <p class="pista" id="g-rango">${esc(titulo)}</p>
    <div class="datos" id="g-totales"><span>Total</span><span id="g-total">${fmt(g.total ?? 0)}</span>
      ${porCuenta.map((c) => `<span>${esc(c.nombre)}</span><span>${fmt(c.monto)}</span>`).join("")}</div>
    ${movs.length ? `<table id="g-lista"><thead><tr><th>Fecha</th><th>Cuenta</th><th>En qué</th><th>Caja</th><th class="n">Monto</th><th>Quién</th>${corregir ? "<th></th>" : ""}</tr></thead><tbody>
      ${movs.map((m, i) => `<tr${m.corregido || m.es_correccion ? ' class="t-gris"' : ""}><td>${esc(fechaCorta(m.fecha))}</td><td>${esc(m.nombre_cuenta)}</td>
        <td>${detalle(m)}</td>
        <td>${esc(m.caja ?? "-")}</td><td class="n">${fmt(m.monto)}</td><td>${esc(m.quien ?? "-")}</td>
        ${corregir ? `<td>${m.se_puede_corregir ? `<button type="button" class="secundario" data-corregir="${i}">Corregir</button>` : ""}</td>` : ""}</tr>`).join("")}</tbody></table>
      ${Number(g.movimientos ?? 0) > movs.length ? `<p class="pista">Se muestran los ${movs.length} más nuevos de ${fmt(g.movimientos)}.</p>` : ""}` : `<p class="pista" id="g-vacio">No hubo gastos en este período.</p>`}
    <p class="pista">Un gasto mal cargado no se borra: ${corregir ? "con Corregir se anula entero, con fecha de hoy, y la plata vuelve a la caja de la que salió" : "lo corrige el Administrador, que lo anula entero con fecha de hoy"}${g.plazo_correccion_dias ? `, hasta ${esc(g.plazo_correccion_dias)} días después de cargado` : ""}. El gasto y su corrección quedan los dos en el libro.</p>`;
  contenido.querySelectorAll("#g-periodos button").forEach((b) => b.addEventListener("click", () => {
    aviso("");
    vistaGastos(b.dataset.p).catch((err) => aviso(err.message, "error"));
  }));
  contenido.querySelectorAll("button[data-corregir]").forEach((b) => b.addEventListener("click", () => {
    aviso("");
    abrirCorreccionGasto(movs[Number(b.dataset.corregir)], { cajaDe, lista, saldos, cuentas, nombreCuenta, clave, g });
  }));
  const form = $("#f-gasto");
  if (!form) return;
  const selCuenta = form.querySelector('select[name="cuenta"]');
  selCuenta.addEventListener("change", () => {
    $("#g-pista-cuenta").textContent = PISTAS_CUENTA[selCuenta.value] ?? "";
  });
  const inFecha = form.querySelector('input[name="fecha"]');
  const motivoFecha = $("#g-motivo-fecha");
  const verFecha = () => {
    const tarde = inFecha.value && diasEntre(inFecha.value, hoy) > 3;
    motivoFecha.hidden = !tarde;
    motivoFecha.querySelector("input").required = tarde;
  };
  if (inFecha) inFecha.addEventListener("change", verFecha);
  formulario(form, "gasto_registrar", (fd) => {
    const cuenta = String(fd.get("cuenta") ?? "");
    if (!cuenta) throw new Error("Elegí en qué cuenta va el gasto.");
    const descripcion = String(fd.get("descripcion") ?? "").trim();
    if (!descripcion) throw new Error("Escribí en qué se gastó.");
    if (cuenta === "5.2.10" && descripcion.length < 10) throw new Error("En Gastos varios, describí el gasto con 10 letras como mínimo.");
    const d = { instrumento_id: String(fd.get("caja") ?? ""), forma: String(fd.get("forma") ?? ""), cuenta, monto: montoDe(fd.get("monto")), descripcion };
    const fecha2 = String(fd.get("fecha") ?? "");
    if (fecha2 && fecha2 !== hoy) {
      if (fecha2 > hoy) throw new Error("La fecha del gasto no puede ser futura.");
      d.fecha = fecha2;
      if (diasEntre(fecha2, hoy) > 3) {
        const mf = String(fd.get("motivo_fecha") ?? "").trim();
        if (mf.length < 10) throw new Error("El gasto es de más de 3 días atrás: escribí por qué se carga tarde (10 letras como mínimo).");
        d.motivo_fecha = mf;
      }
    }
    return d;
  }, () => vistaGastos(clave), (d) => {
    const c = cajaDe.get(d.instrumento_id);
    const queda = (c?.saldo ?? 0) - d.monto;
    const filas = [
      ["Cuenta", nombreCuenta.get(d.cuenta) ?? d.cuenta],
      ["Monto", fmt(d.monto)],
      ["Sale de", `${c?.nombre ?? "Caja"}, ${formaEntrega(d.forma)}`],
      ["Queda en la cuenta", fmt(queda), queda < 0 ? "rojo" : void 0],
      ["En qué se gastó", d.descripcion]
    ];
    if (d.fecha) filas.push(["Fecha", fechaCorta(d.fecha), "ambar"]);
    if (d.motivo_fecha) filas.push(["Por qué tarde", d.motivo_fecha]);
    const alertas = queda < 0 ? [["En esa caja no alcanza: la base no lo va a dejar pasar.", "rojo"]] : [];
    return revisarAntes({ titulo: "Revisá el gasto", filas, alertas, confirmar: "Registrar el gasto" });
  });
}
function abrirCorreccionGasto(m, { cajaDe, lista, saldos, cuentas, nombreCuenta, clave, g }) {
  if (!m) return;
  const hoy = g.hoy ?? hoyLocal();
  const fechaOrig = String(m.fecha ?? "").slice(0, 10);
  const fechaDef = fechaOrig >= (g.fecha_minima ?? hoy) && fechaOrig <= hoy ? fechaOrig : hoy;
  const lugar = $("#g-corregir");
  lugar.innerHTML = `<form id="f-corregir" class="formulario">
    <h3>Corregir un gasto</h3>
    <div class="datos" id="c-original"><span>Gasto del</span><span>${esc(fechaCorta(m.fecha))}</span>
      <span>Cuenta</span><span>${esc(m.nombre_cuenta)}</span>
      <span>En qué se gastó</span><span>${esc(m.descripcion ?? "")}</span>
      <span>Salió de</span><span>${esc(m.caja ?? "Caja")}${m.forma ? `, ${esc(formaEntrega(m.forma))}` : ""}</span>
      <span>Monto</span><span>${fmt(m.monto)}</span>
      <span>Lo cargó</span><span>${esc(m.quien ?? "-")}</span></div>
    <p class="pista">Se anula el gasto entero, con fecha de hoy, y los ${fmt(m.monto)} vuelven a ${esc(m.caja ?? "la caja")}. El gasto queda en el libro con su corrección al lado.${m.forma ? ` En el libro, la corrección lleva la forma del gasto que se anula (${esc(formaEntrega(m.forma))}): no dice cómo se devolvió la plata.` : ""}</p>
    <fieldset id="c-tipo"><legend>¿Qué pasó con el gasto?</legend>
      <label><input type="radio" name="tipo" value="no_existio"> No existió (se cargó de más o dos veces)</label>
      <label><input type="radio" name="tipo" value="reemplazo"> Había un gasto, pero con otro monto, otra cuenta u otra caja</label></fieldset>
    <fieldset id="c-reemplazo" hidden><legend>El gasto correcto (se registra junto con la corrección)</legend>
      <label>Forma de pago ${selectForma("forma", m.forma ?? "efectivo")}</label>
      <label>Sale de<select name="caja" data-saldo="si">${lista.map((c, i) => `<option value="${esc(c.id)}"${c.id === m.instrumento_id ? " selected" : ""}>${esc(c.nombre)} (hay ${fmt(saldos[i])})</option>`).join("")}</select></label>
      <label>Cuenta<select name="r_cuenta">${cuentas.map((c) => `<option value="${esc(c.cuenta)}"${c.cuenta === m.cuenta ? " selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select></label>
      <label>Monto<input name="r_monto" inputmode="numeric" autocomplete="off" value="${esc(String(m.monto ?? ""))}"></label>
      <label>En qué se gastó<input name="r_descripcion" maxlength="300" value="${esc(m.descripcion ?? "")}"></label>
      <label>Fecha (hasta 7 días atrás)<input name="r_fecha" type="date" value="${esc(fechaDef)}" max="${esc(hoy)}" min="${esc(g.fecha_minima ?? "")}"></label>
      <p class="pista">Cambiá lo que estaba mal. Si el gasto correcto no se puede registrar (por ejemplo, no alcanza la caja), no se corrige nada.</p></fieldset>
    <label>Por qué se corrige<input name="motivo" required maxlength="300" minlength="10" placeholder="por ejemplo: se cargó dos veces"></label>
    <p class="botones"><button type="button" class="secundario" id="c-cancelar">Cancelar</button><button type="submit">Corregir el gasto</button></p></form>`;
  $("#c-cancelar").addEventListener("click", () => {
    lugar.innerHTML = "";
  });
  const form = $("#f-corregir");
  form.querySelectorAll('input[name="tipo"]').forEach((r) => r.addEventListener("change", () => {
    $("#c-reemplazo").hidden = form.querySelector('input[name="tipo"]:checked')?.value !== "reemplazo";
  }));
  formulario(form, "gasto_corregir", (fd) => {
    const tipo = String(fd.get("tipo") ?? "");
    if (tipo !== "no_existio" && tipo !== "reemplazo") throw new Error("Elegí qué pasó con el gasto: no existió, o había un gasto con otros datos.");
    const motivo = String(fd.get("motivo") ?? "").trim();
    if (motivo.length < 10) throw new Error("Escribí por qué se corrige el gasto (10 letras como mínimo).");
    const d = { evento_id: m.evento_id, motivo, tipo };
    if (tipo === "reemplazo") {
      const cuenta = String(fd.get("r_cuenta") ?? "");
      const descripcion = String(fd.get("r_descripcion") ?? "").trim();
      if (!cuenta) throw new Error("Elegí en qué cuenta va el gasto correcto.");
      if (!descripcion) throw new Error("Escribí en qué se gastó el gasto correcto.");
      if (cuenta === "5.2.10" && descripcion.length < 10) throw new Error("En Gastos varios, describí el gasto con 10 letras como mínimo.");
      const instrumento_id = String(fd.get("caja") ?? "");
      if (!instrumento_id) throw new Error("Elegí de qué caja sale el gasto correcto (ninguna admite esa forma de pago).");
      const r = { instrumento_id, forma: String(fd.get("forma") ?? ""), cuenta, monto: montoDe(fd.get("r_monto")), descripcion };
      const fecha2 = String(fd.get("r_fecha") ?? "");
      if (fecha2 && fecha2 !== hoy) {
        if (fecha2 > hoy) throw new Error("La fecha del gasto correcto no puede ser futura.");
        r.fecha = fecha2;
      }
      if (r.instrumento_id === m.instrumento_id && r.forma === (m.forma ?? r.forma) && r.cuenta === m.cuenta && r.monto === Number(m.monto) && r.descripcion === (m.descripcion ?? "")) {
        throw new Error("El gasto correcto es igual al que se corrige: cambiá lo que estaba mal.");
      }
      d.reemplazo = r;
    }
    return d;
  }, () => vistaGastos(clave), (d) => {
    const cajaO = cajaDe.get(m.instrumento_id);
    const filas = [
      ["Gasto del", fechaCorta(m.fecha)],
      ["Cuenta", m.nombre_cuenta],
      ["En qué se gastó", m.descripcion ?? ""],
      ["Monto que vuelve", fmt(m.monto)],
      ["Vuelve a", m.caja ?? "Caja"],
      ["Qué pasó", d.tipo === "no_existio" ? "El gasto no existió" : "Había un gasto con otros datos"]
    ];
    if (m.forma) filas.push(["Forma del gasto que se anula", formaEntrega(m.forma)]);
    const alertas = [["La corrección no se deshace y el gasto no se puede corregir otra vez.", "ambar"]];
    if (m.forma) alertas.push([`La corrección lleva la forma del gasto que se anula (${formaEntrega(m.forma)}): no dice cómo se devolvió la plata. Si volvió por otra vía, eso es otro movimiento.`, "ambar"]);
    if (d.tipo === "reemplazo") {
      const cajaR = cajaDe.get(d.reemplazo.instrumento_id);
      filas.push(
        ["Gasto correcto", fmt(d.reemplazo.monto)],
        ["Cuenta del correcto", nombreCuenta.get(d.reemplazo.cuenta) ?? d.reemplazo.cuenta],
        ["En qué", d.reemplazo.descripcion],
        ["Sale de", `${cajaR?.nombre ?? "Caja"}, ${formaEntrega(d.reemplazo.forma)}`]
      );
      if (d.reemplazo.fecha) filas.push(["Fecha del correcto", fechaCorta(d.reemplazo.fecha), "ambar"]);
      const quedaO = Number(cajaO?.saldo ?? 0) + Number(m.monto) - (d.reemplazo.instrumento_id === m.instrumento_id ? d.reemplazo.monto : 0);
      filas.push([`Queda en ${cajaO?.nombre ?? "la caja"}`, fmt(quedaO), quedaO < 0 ? "rojo" : void 0]);
      if (quedaO < 0) alertas.push(["En esa caja no alcanza: la base no lo va a dejar pasar y no se corrige nada.", "rojo"]);
      if (d.reemplazo.instrumento_id !== m.instrumento_id) {
        const quedaR = Number(cajaR?.saldo ?? 0) - d.reemplazo.monto;
        filas.push([`Queda en ${cajaR?.nombre ?? "la otra caja"}`, fmt(quedaR), quedaR < 0 ? "rojo" : void 0]);
        if (quedaR < 0) alertas.push(["En esa caja no alcanza: la base no lo va a dejar pasar y no se corrige nada.", "rojo"]);
      }
      alertas.push(["Se anula el gasto y se registra el correcto juntos: si uno no pasa, no se guarda ninguno.", "ambar"]);
    } else if (cajaO) {
      filas.push(["Queda en la caja", fmt(Number(cajaO.saldo ?? 0) + Number(m.monto))]);
    }
    filas.push(["Fecha de la corrección", fechaCorta(hoy)], ["Motivo", d.motivo]);
    return revisarAntes({ titulo: "Revisá la corrección", filas, alertas, confirmar: "Corregir el gasto" });
  });
  form.querySelector('input[name="motivo"]').focus();
}
const SENTIDO_DUENO = {
  "dueño_presta": "El dueño presta al negocio (entra)",
  "negocio_devuelve": "El negocio le devuelve al dueño (sale)",
  "dueño_toma": "El dueño saca plata (sale)"
};
const SENTIDO_ENTRA = ["dueño_presta"];
const opcionesCuentas = (lista, conSaldo = true) => lista.filter((c) => c.activa && c.tipo).map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}${conSaldo ? ` (hay ${fmt(c.saldo)})` : ""}</option>`).join("");
async function vistaCaja() {
  const [lista, per] = await Promise.all([cajas(), leer(sb.rpc("permisos_cuentas"))]);
  const du = per?.dueno ? await leer(sb.rpc("dueno_negocio")).catch(() => null) : null;
  if (du?.dueno_correo) await cargarNombres();
  const soloPresta = du !== null && du?.es_dueno === false;
  const hoy = per?.hoy ?? hoyLocal();
  const sinTipo = lista.filter((c) => !c.tipo);
  const formasTxt = (c) => c.formas.map((f) => formaEntrega(f)).join(" o ");
  contenido.innerHTML = `<h2>Cuentas</h2>
    <table id="c-lista"><thead><tr><th>Cuenta</th><th>Tipo</th><th>Admite</th><th class="n">Saldo</th></tr></thead><tbody>
    ${lista.map((c) => `<tr${c.activa ? "" : ' class="t-gris"'}><td>${esc(c.nombre)}${c.activa ? "" : " (dada de baja)"}</td>
      <td>${c.tipo ? esc(TIPO_CUENTA[c.tipo] + (c.entidad ? `, ${c.entidad}` : "")) : '<span class="t-rojo">Sin tipo</span>'}</td>
      <td>${esc(formasTxt(c) || "-")}</td><td class="n">${fmt(c.saldo)}</td></tr>`).join("")}
    </tbody></table>
    <p class="pista">Efectivo va solo en la caja; depósito solo en un banco; transferencia en un banco o una billetera; giro en la caja o una billetera.</p>
    ${per?.alta && sinTipo.length ? `<form id="f-tipo" class="formulario"><strong>Poner el tipo a una cuenta que ya existía</strong>
      <label>Cuenta <select name="cuenta">${sinTipo.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join("")}</select></label>
      <label>Tipo <select name="tipo"><option value="caja">Caja</option><option value="banco">Banco</option><option value="billetera">Billetera</option></select></label>
      <label data-entidad hidden>Banco o empresa <input name="entidad" maxlength="60" placeholder="por ejemplo Itaú o Tigo Money"></label>
      <p class="pista">El tipo se pone una sola vez: después no se cambia.</p>
      <p class="botones"><button type="submit">Poner el tipo</button></p></form>` : ""}
    ${per?.alta ? `<form id="f-cuenta" class="formulario"><strong>Nueva cuenta</strong>
      <label>Nombre <input name="nombre" maxlength="60" required placeholder="por ejemplo Itaú cuenta corriente"></label>
      <label>Tipo <select name="tipo"><option value="caja">Caja</option><option value="banco">Banco</option><option value="billetera">Billetera</option></select></label>
      <label data-entidad hidden>Banco o empresa <input name="entidad" maxlength="60" placeholder="por ejemplo Itaú o Tigo Money"></label>
      <p class="botones"><button type="submit">Dar de alta</button></p></form>` : ""}
    ${per?.transferir ? `<form id="f-transf" class="formulario"><strong>Pasar plata entre cuentas</strong>
      <label>Sale de <select name="origen">${opcionesCuentas(lista)}</select></label>
      <label>Entra a <select name="destino">${opcionesCuentas(lista)}</select></label>
      <label>Monto <input name="monto" inputmode="numeric" required autocomplete="off"></label>
      ${per.fecha_anterior ? `<label>Fecha <input name="fecha" type="date" value="${esc(hoy)}" max="${esc(hoy)}"></label>
      <label data-tarde hidden>Por qué se carga tarde <input name="motivo_fecha" maxlength="300"></label>` : ""}
      <p class="pista">La forma sale de las dos cuentas: de la caja al banco es un depósito; del banco a la caja, efectivo; con una billetera y la caja, giro; entre bancos y billeteras, transferencia.</p>
      <p class="botones"><button type="submit">Pasar la plata</button></p></form>` : ""}
    ${per?.dueno ? `<form id="f-dueno" class="formulario"><strong>Movimientos del dueño</strong>
      ${soloPresta ? `<p class="pista">${du.hay_dueno ? `El dueño del negocio es ${esc(nombreDe(du.dueno_correo) ?? "otro Administrador")}.` : "Este negocio no tiene un dueño activo."}
        Solo el dueño saca plata para sí o recibe la devolución de lo que prestó. Vos podés registrar cuando el dueño le presta al negocio.</p>` : ""}
      <label>Qué pasa <select name="sentido">${Object.entries(SENTIDO_DUENO).filter(([k]) => !soloPresta || k === "dueño_presta").map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join("")}</select></label>
      <label>Forma de pago ${selectForma()}</label>
      <label>Cuenta <select name="caja" required data-saldo="si"></select></label>
      <label>Monto <input name="monto" inputmode="numeric" required autocomplete="off"></label>
      <label>Motivo <input name="motivo" maxlength="300" required></label>
      <p class="botones"><button type="submit">Registrar</button></p></form>` : ""}
    ${per?.capital ? `<form id="f-capital" class="formulario"><strong>Aporte o retiro de capital</strong>
      <label>Qué pasa <select name="tipo_cap"><option value="capital_aporte">Aporte de capital (entra)</option><option value="capital_retiro">Retiro de capital (sale)</option></select></label>
      <label>Forma de pago ${selectForma()}</label>
      <label>Cuenta <select name="caja" required data-saldo="si"></select></label>
      <label>Monto <input name="monto" inputmode="numeric" required autocomplete="off"></label>
      <p class="pista">Con dos o más Administradores, el retiro queda pendiente hasta que otro lo confirme, en "Retiros de capital" (botón en Inicio y acá abajo).</p>
      <p class="botones"><button type="submit">Registrar</button> <button type="button" id="c-ver-retiros" class="secundario">Retiros de capital</button></p></form>` : ""}
    ${per?.banco ? `<h3>Préstamos del banco</h3><div id="c-banco"><p class="pista">Leyendo…</p></div>` : ""}
    ${per?.movimientos ? `<h3>Movimientos de una cuenta</h3>
      <form id="f-movs" class="formulario"><label>Cuenta <select name="cuenta">${lista.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join("")}</select></label>
      <div class="fila"><label>Desde <input name="desde" type="date" value="${esc(String(hoy).slice(0, 8))}01"></label>
      <label>Hasta <input name="hasta" type="date" value="${esc(hoy)}"></label></div>
      <p class="botones"><button type="submit" class="secundario">Ver</button></p></form><div id="c-movs"></div>
      <div id="c-sinforma"></div>` : ""}`;
  const recargar = () => vistaCaja().catch((err) => aviso(err.message, "error"));
  contenido.querySelectorAll('select[name="tipo"]').forEach((sel) => {
    const ent = sel.closest("form").querySelector("[data-entidad]");
    const pintar = () => {
      ent.hidden = sel.value === "caja";
      ent.querySelector("input").required = sel.value !== "caja";
    };
    sel.addEventListener("change", pintar);
    pintar();
  });
  const fTipo = $("#f-tipo");
  if (fTipo) formulario(fTipo, "cuenta_tipo", (fd) => ({
    instrumento_id: fd.get("cuenta"),
    tipo: fd.get("tipo"),
    ...fd.get("tipo") === "caja" ? {} : { entidad: String(fd.get("entidad") ?? "").trim() }
  }), recargar, async (d) => revisarAntes({ titulo: "Revisá el tipo", filas: [
    ["Cuenta", lista.find((c) => c.id === d.instrumento_id)?.nombre ?? ""],
    ["Tipo", TIPO_CUENTA[d.tipo] + (d.entidad ? `, ${d.entidad}` : "")]
  ], alertas: [["El tipo no se cambia después.", "ambar"]], confirmar: "Poner el tipo" }));
  const fCuenta = $("#f-cuenta");
  if (fCuenta) formulario(fCuenta, "cuenta_crear", (fd) => {
    const nombre = String(fd.get("nombre") ?? "").trim();
    if (nombre.length < 3) throw new Error("El nombre de la cuenta va de 3 a 60 letras.");
    return {
      instrumento_id: crypto.randomUUID(),
      nombre,
      tipo: fd.get("tipo"),
      ...fd.get("tipo") === "caja" ? {} : { entidad: String(fd.get("entidad") ?? "").trim() }
    };
  }, recargar, async (d) => revisarAntes({
    titulo: "Revisá la cuenta nueva",
    filas: [
      ["Nombre", d.nombre],
      ["Tipo", TIPO_CUENTA[d.tipo] + (d.entidad ? `, ${d.entidad}` : "")],
      ["Admite", (d.tipo === "caja" ? ["efectivo", "giro"] : d.tipo === "banco" ? ["transferencia", "deposito"] : ["transferencia", "giro"]).map(formaEntrega).join(" o ")]
    ],
    alertas: [["El tipo no se cambia después.", "ambar"]],
    confirmar: "Dar de alta"
  }));
  const fTr = $("#f-transf");
  if (fTr) {
    const inF = fTr.querySelector('input[name="fecha"]'), tarde = fTr.querySelector("[data-tarde]");
    if (inF) inF.addEventListener("change", () => {
      const t = inF.value && diasEntre(inF.value, hoy) > 3;
      tarde.hidden = !t;
      tarde.querySelector("input").required = t;
    });
    formulario(fTr, "transferencia_registrar", (fd) => {
      const d = { origen: fd.get("origen"), destino: fd.get("destino"), monto: montoDe(fd.get("monto")) };
      if (!d.origen || !d.destino || d.origen === d.destino) throw new Error("Elegí dos cuentas distintas.");
      const f = String(fd.get("fecha") ?? "");
      if (f && f !== hoy) {
        d.fecha = f;
        const mf = String(fd.get("motivo_fecha") ?? "").trim();
        if (mf) d.motivo_fecha = mf;
      }
      return d;
    }, async (r) => {
      aviso(`Listo: pasó como ${formaEntrega(r?.forma).toLowerCase()}.`, "ok");
      await recargar();
    }, async (d) => {
      const o = lista.find((c) => c.id === d.origen), x = lista.find((c) => c.id === d.destino);
      const queda = (o?.saldo ?? 0) - d.monto;
      const fx = formaPase(o?.tipo, x?.tipo);
      return revisarAntes({ titulo: "Revisá el pase entre cuentas", filas: [
        ["Sale de", o?.nombre ?? ""],
        ["Entra a", x?.nombre ?? ""],
        ["Forma", fx ? formaEntrega(fx) : "la decide la base al registrar"],
        ["Monto", fmt(d.monto)],
        ["Queda en " + (o?.nombre ?? "la cuenta"), fmt(queda), queda < 0 ? "rojo" : void 0],
        ...d.fecha ? [["Fecha", fechaCorta(d.fecha), "ambar"]] : []
      ], alertas: queda < 0 ? [["No alcanza: la base lo va a frenar.", "rojo"]] : [], confirmar: "Pasar la plata" });
    });
  }
  const fDu = $("#f-dueno");
  if (fDu) formulario(fDu, "dueno_movimiento", (fd) => {
    const motivo = String(fd.get("motivo") ?? "").trim();
    if (!motivo) throw new Error("Escribí el motivo.");
    return { instrumento_id: fd.get("caja"), forma: fd.get("forma"), sentido: fd.get("sentido"), monto: montoDe(fd.get("monto")), motivo };
  }, recargar, async (d) => {
    const cu = lista.find((c) => c.id === d.instrumento_id);
    const sale = !SENTIDO_ENTRA.includes(d.sentido);
    const queda = (cu?.saldo ?? 0) + (sale ? -d.monto : d.monto);
    return revisarAntes({
      titulo: "Revisá el movimiento del dueño",
      filas: [
        ["Qué pasa", SENTIDO_DUENO[d.sentido]],
        ["Cuenta", `${cu?.nombre ?? ""}, ${formaEntrega(d.forma)}`],
        ["Monto", fmt(d.monto)],
        ["Queda en la cuenta", fmt(queda), queda < 0 ? "rojo" : void 0],
        ["Motivo", d.motivo]
      ],
      alertas: queda < 0 ? [["No alcanza: la base lo va a frenar.", "rojo"]] : [],
      confirmar: "Registrar"
    });
  });
  const fCap = $("#f-capital");
  if (fCap) {
    let op = "capital_aporte";
    fCap.querySelector('select[name="tipo_cap"]').addEventListener("change", (e) => {
      op = e.target.value;
    });
    fCap.addEventListener("submit", () => {
      fCap.dataset.op = op;
    }, true);
    formularioVarias(
      fCap,
      () => fCap.dataset.op || op,
      (fd) => ({ instrumento_id: fd.get("caja"), forma: fd.get("forma"), monto: montoDe(fd.get("monto")) }),
      async (r) => {
        aviso(r?.estado === "pendiente" ? 'Listo: el retiro queda pendiente hasta que otro Administrador lo confirme en "Retiros de capital". Si nadie lo confirma en 72 horas, vence y la plata no sale.' : "Listo.", "ok");
        await recargar();
      },
      async (d) => {
        const retiro = op !== "capital_aporte";
        const cu = lista.find((c) => c.id === d.instrumento_id);
        const queda = (cu?.saldo ?? 0) + (retiro ? -d.monto : d.monto);
        const alertas = [];
        const nAdm = retiro ? Number((await leer(sb.rpc("permisos_usuarios")).catch(() => null))?.administradores_activos ?? NaN) : NaN;
        if (retiro && nAdm >= 2) alertas.push([`Queda pendiente: la plata sale recién cuando otro Administrador lo confirme en "Retiros de capital". Si nadie lo confirma en ${PLAZO_RETIRO_HORAS} horas, vence y no sale.`, "ambar"]);
        else if (retiro && nAdm === 1) alertas.push(["Hay un solo Administrador: la plata sale ahora, sin segundo control, y queda marcado así.", "ambar"]);
        else if (retiro) alertas.push(['Con dos o más Administradores, queda pendiente hasta que otro lo confirme en "Retiros de capital".', "ambar"]);
        if (queda < 0) alertas.push(["No alcanza: la base lo va a frenar.", "rojo"]);
        return revisarAntes({
          titulo: retiro ? "Revisá el retiro de capital" : "Revisá el aporte de capital",
          filas: [
            ["Cuenta", `${cu?.nombre ?? ""}, ${formaEntrega(d.forma)}`],
            ["Monto", fmt(d.monto)],
            ["Queda en la cuenta", fmt(queda), queda < 0 ? "rojo" : void 0]
          ],
          alertas,
          confirmar: "Registrar"
        });
      }
    );
  }
  $("#c-ver-retiros")?.addEventListener("click", () => vistaRetiros().catch((err) => aviso(err.message, "error")));
  if (per?.banco) cargarBanco(lista, hoy, recargar);
  const fMov = $("#f-movs");
  if (fMov) {
    fMov.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(fMov);
      try {
        const m = await leer(sb.rpc("movimientos_cuenta", { p_instrumento_id: fd.get("cuenta"), p_desde: fd.get("desde"), p_hasta: fd.get("hasta") }));
        $("#c-movs").innerHTML = m.length ? `<table><thead><tr><th>Fecha</th><th>Qué</th><th>Forma</th><th class="n">Entra</th><th class="n">Sale</th><th class="n">Queda</th></tr></thead><tbody>
          ${m.map((x) => {
          const aj = x.detalle === "ajuste_arqueo";
          return `<tr><td>${esc(fechaCorta(x.fecha))}</td><td>${aj ? `Ajuste de arqueo (${Number(x.sale) ? "faltante" : "sobrante"})` : `${esc(QUE_MOVIMIENTO[x.movimiento] ?? QUE_EVENTO[x.tipo_evento] ?? x.tipo_evento)}${x.detalle ? `<br><span class="pista">${esc(x.detalle)}</span>` : ""}`}</td>
            <td>${aj ? '<span class="pista">no lleva</span>' : x.forma ? esc(formaEntrega(x.forma)) : '<span class="t-ambar">sin forma</span>'}</td><td class="n">${Number(x.entra) ? fmt(x.entra) : ""}</td>
            <td class="n">${Number(x.sale) ? fmt(x.sale) : ""}</td><td class="n">${fmt(x.saldo)}</td></tr>`;
        }).join("")}</tbody></table>` : `<p class="pista">No hubo movimientos en ese período.</p>`;
      } catch (err) {
        aviso(err.message, "error");
      }
    });
    leer(sb.rpc("movimientos_sin_forma")).then((sin) => {
      const grupos = {};
      sin.forEach((x) => {
        grupos[x.detalle] = (grupos[x.detalle] ?? 0) + 1;
      });
      $("#c-sinforma").innerHTML = sin.length ? `<div class="alerta a-ambar"><strong>Revisar formas de pago</strong><ul>${Object.entries(grupos).map(([d, k]) => `<li>${esc(d)}${k > 1 ? ` (${k})` : ""}</li>`).join("")}</ul></div>` : "";
    }).catch(() => {
    });
  }
}
const formaPase = (o, x) => !o || !x ? null : o === "caja" && x === "caja" ? "efectivo" : o === "caja" && x === "banco" ? "deposito" : o === "banco" && x === "caja" ? "efectivo" : o === "caja" || x === "caja" ? "giro" : "transferencia";
const QUE_MOVIMIENTO = {
  entrega: "Entrega de préstamo",
  cobro: "Cobro",
  gasto: "Gasto",
  dueno: "Movimiento del dueño",
  aporte_capital: "Aporte de capital",
  retiro_capital: "Retiro de capital",
  transferencia: "Pase entre cuentas",
  cuota_banco: "Cuota del banco",
  devolucion_pago: "Pago devuelto"
};
const QUE_EVENTO = {
  saldo_inicial_migrado: "Saldo de la carga",
  prestamo_bancario_registrado: "Préstamo del banco recibido",
  mora_resuelta: "Mora cobrada",
  aporte_capital: "Aporte de capital",
  egreso_registrado: "Egreso",
  ingreso_registrado: "Ingreso"
};
function formularioVarias(form, operacionDe, armarDatos, alTerminar, revisar) {
  let cmd = crypto.randomUUID();
  atarFormaCuenta(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const boton = form.querySelector("button[type=submit]");
    boton.disabled = true;
    aviso("");
    try {
      const datos = armarDatos(new FormData(form));
      if (revisar && !await revisar(datos)) return;
      const resultado = await comando(operacionDe(), cmd, datos);
      cmd = crypto.randomUUID();
      aviso("Listo.");
      await alTerminar(resultado);
    } catch (err) {
      if (err.status && err.status >= 400 && err.status < 500 && err.status !== 409) cmd = crypto.randomUUID();
      aviso(err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });
}
const NOMBRE_ROL = {
  super_admin: "Super Admin",
  administrador: "Administrador",
  supervisor: "Supervisor",
  operador_creditos: "Operador de créditos",
  operador: "Operador",
  cajero: "Cajero",
  cobrador: "Cobrador",
  solo_lectura: "Solo lectura",
  sistema: "Sistema (tareas automáticas)"
};
const QUE_HACE_ROL = [
  ["administrador", "Todo el negocio: usuarios, configuración, caja, capital y reportes. Los retiros de capital los confirma otro Administrador."],
  ["supervisor", "Control y reportes: aprueba y entrega préstamos, registra gastos y exonera mora hasta la mitad. No cambia la configuración ni crea usuarios."],
  ["operador_creditos", "Clientes y solicitudes de préstamo. Sin caja ni gastos."],
  ["cajero", "Cobra cuotas y ve lo que se debe. No crea préstamos."],
  ["solo_lectura", "Mira sin cambiar nada."]
];
const ESTADO_RETIRO = {
  por_confirmar: ["Por confirmar", "e-solicitado"],
  confirmado: ["Confirmado: salió", "e-aprobado"],
  vencido: ["Venció: no salió", "e-vencido"],
  ejecutado: ["Salió sin segundo control", "e-aprobado"]
};
let NOMBRES = /* @__PURE__ */ new Map(), NOMBRES_EN = 0;
async function cargarNombres(forzar = false) {
  if (!forzar && Date.now() - NOMBRES_EN < 6e4) return;
  try {
    const l = await leer(sb.rpc("usuario_nombres"));
    NOMBRES = new Map(l.map((x) => [String(x.correo).toLowerCase(), x.nombre_usuario]));
    NOMBRES_EN = Date.now();
  } catch {
  }
}
const nombreDe = (correo) => correo ? NOMBRES.get(String(correo).toLowerCase()) ?? correo : correo;
const quien = (correo, mio) => mio ? "Vos" : correo ? nombreDe(correo) : "Otro usuario";
function textoQueda(seg) {
  const s = Number(seg);
  if (!(s > 0)) return "vence ya";
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return h >= 1 ? `quedan ${h} h ${m} min` : `quedan ${m} min`;
}
function textoMinutos(min) {
  const m = Number(min);
  if (min === null || min === void 0 || Number.isNaN(m)) return "";
  if (m < 1) return "Recién";
  if (m < 60) return `Hace ${m} min`;
  if (m < 48 * 60) return `Hace ${Math.floor(m / 60)} h`;
  return `Hace ${Math.floor(m / 1440)} días`;
}
const CLAVE_CONFIRMAR = "finprest_confirmar_retiro_v1";
function leerConfirmaciones() {
  try {
    const o = JSON.parse(localStorage.getItem(CLAVE_CONFIRMAR) ?? "{}");
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}
function guardarConfirmaciones(o) {
  try {
    localStorage.setItem(CLAVE_CONFIRMAR, JSON.stringify(o));
    return true;
  } catch {
    return false;
  }
}
async function cmdConfirmacion(uid, ret) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`finprest:confirmar_retiro:v1:${uid}:${ret}`))).slice(0, 16);
  b[6] = b[6] & 15 | 128;
  b[8] = b[8] & 63 | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const rechazoDeNegocio = (err) => err?.status === 422 || err?.status === 400 && Boolean(err?.codigo);
async function usuarioSesion() {
  const { data } = await sb.auth.getSession();
  return data?.session?.user?.id ?? "sin-usuario";
}
const COMP_OBJETIVO = 110 * 1024;
const COMP_TOPE = 300 * 1024;
const NOMBRE_FORMA = { transferencia: "Transferencia", deposito: "Depósito", giro: "Giro" };
const NOMBRE_MOV = { entrega: "Entrega", cobro: "Cobro" };
const cargaComprobante = /* @__PURE__ */ new Map();
export async function achicarFoto(archivo, { lado = 1280, objetivo = COMP_OBJETIVO, tope = COMP_TOPE } = {}) {
  if (!archivo || !String(archivo.type ?? "").startsWith("image/")) throw new Error("Elegí una foto (imagen).");
  let img;
  try {
    img = await createImageBitmap(archivo, { imageOrientation: "from-image" });
  } catch {
    throw new Error("No se pudo abrir esa imagen. Probá con otra foto o una captura de pantalla.");
  }
  for (const l of [lado, 1e3, 800]) {
    const k = Math.min(1, l / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.72, 0.62, 0.52, 0.42]) {
      const b = await new Promise((r) => c.toBlob(r, "image/jpeg", q));
      if (b && b.size <= objetivo) return { blob: b, ancho: c.width, alto: c.height };
      if (b && b.size <= tope && q === 0.42 && l === 800) return { blob: b, ancho: c.width, alto: c.height };
    }
  }
  throw new Error("La foto sigue pesando demasiado aun achicada. Probá con una captura de pantalla del comprobante.");
}
export async function huellaArchivo(blob) {
  const d = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const leerEspacioComp = () => leer(sb.rpc("comprobantes_espacio")).catch(() => null);
function textoEspacio(e) {
  if (!e) return "";
  const pct2 = Number(e.porcentaje ?? 0).toLocaleString("es-PY");
  if (e.estado === "lleno") return `<p class="alerta a-rojo">El espacio para fotos está al ${pct2}%. Desde el ${e.freno_pct}% no se cargan fotos nuevas hasta liberar espacio.</p>`;
  if (e.estado === "aviso") return `<p class="alerta a-ambar">El espacio para fotos está al ${pct2}%. Al ${e.freno_pct}% se frenan las cargas nuevas.</p>`;
  return `<p class="pista">Espacio usado: ${pct2}% (${fmt(Math.round(Number(e.usado ?? 0) / 1024))} KB de ${fmt(Math.round(Number(e.limite ?? 0) / 1048576))} MB).</p>`;
}
const parteDe = (m) => Number(m.partes ?? 1) > 1 ? `<br><span class="pista-chica">Parte en ${esc(m.cuenta ?? "otra cuenta")} (${m.partes} partes con foto)</span>` : "";
const filaComprobante = (m, conCliente = true) => `<tr class="clic" data-cmd="${esc(m.command_id)}" data-inst="${esc(m.instrumento_id ?? "")}">
  <td>${esc(fecha(m.fecha))}${conCliente ? `<br><span class="pista-chica">${esc(m.cliente ?? "-")}</span>` : ""}</td>
  <td>${esc(NOMBRE_MOV[m.movimiento] ?? m.movimiento)}<br><span class="pista-chica">${esc(NOMBRE_FORMA[m.forma] ?? m.forma)}</span>${parteDe(m)}</td>
  <td class="n">${fmt(m.monto)}</td>
  <td>${m.comprobante_id ? `<span class="t-verde">Con foto</span>` : `<span class="t-ambar">Falta</span>`}</td></tr>`;
const tablaComprobantes = (l, conCliente = true) => `<table><thead><tr><th>Fecha</th><th>Movimiento</th><th class="n">Monto</th><th>Foto</th></tr></thead>
  <tbody>${l.map((m) => filaComprobante(m, conCliente)).join("")}</tbody></table>`;
async function vistaComprobantes(todos = false) {
  const [lista, e] = await Promise.all([leer(sb.rpc("comprobantes_movimientos", { p_solo_faltantes: !todos })), leerEspacioComp()]);
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Inicio</button></p>
    <h2>Comprobantes</h2>
    <p class="pista">Foto del comprobante de cada entrega y cada cobro por transferencia, depósito o giro. El efectivo no lleva. Cada foto se guarda 2 años desde el movimiento.</p>
    ${textoEspacio(e)}
    <p class="botones"><button type="button" class="${todos ? "secundario" : ""}" id="c-faltan">Faltan</button>
      <button type="button" class="${todos ? "" : "secundario"}" id="c-todos">Todos</button></p>
    ${lista.length === 0 ? `<p class="pista">${todos ? "No hay entregas ni cobros que lleven comprobante." : "No falta ningún comprobante."}</p>` : tablaComprobantes(lista)}`;
  $("#volver").addEventListener("click", () => mostrar("inicio"));
  $("#c-faltan").addEventListener("click", () => vistaComprobantes(false).catch((err) => aviso(err.message, "error")));
  $("#c-todos").addEventListener("click", () => vistaComprobantes(true).catch((err) => aviso(err.message, "error")));
  contenido.querySelectorAll("tr.clic").forEach((tr) => tr.addEventListener("click", () => vistaComprobante(tr.dataset.cmd, () => vistaComprobantes(todos), tr.dataset.inst || null).catch((err) => aviso(err.message, "error"))));
}
async function vistaComprobante(cmd, volver, inst = null) {
  const [todos, historial, e] = await Promise.all([
    leer(sb.rpc("comprobantes_movimientos")),
    leer(inst ? sb.rpc("comprobantes_de_parte", { p_command_id: cmd, p_instrumento_id: inst }) : sb.rpc("comprobantes_de_movimiento", { p_command_id: cmd })),
    leerEspacioComp()
  ]);
  const m = todos.find((x) => x.command_id === cmd && (!inst || x.instrumento_id === inst));
  if (!m) {
    aviso("No se encontró ese movimiento.", "error");
    return volver();
  }
  const max = Number(e?.max_por_movimiento ?? 3);
  const n = historial.length;
  const reemplazo = n > 0;
  const puede2 = Boolean(e?.puede_cargar) && n < max;
  const porQue = !e?.rol ? "Cargan comprobantes el Administrador, el Supervisor y el Operador." : !e?.segundo_factor ? "Para cargar hace falta el segundo factor. Volvé a entrar." : e?.estado === "lleno" ? "El espacio para fotos está lleno: no se cargan fotos nuevas." : n >= max ? `${Number(m.partes ?? 1) > 1 ? "Esta parte" : "Este movimiento"} ya tiene ${max} fotos (la primera y dos reemplazos). No se aceptan más.` : "";
  const quien2 = (h) => h.es_vos ? "Vos" : h.correo ?? (h.rol ? `Otro usuario (${h.rol})` : "Otro usuario");
  contenido.innerHTML = `
    <p><button class="secundario" id="volver">← Volver</button></p>
    <h2>Comprobante de ${esc((NOMBRE_MOV[m.movimiento] ?? m.movimiento).toLowerCase())}</h2>
    <div class="datos">
      <span>Cliente</span><span>${esc(m.cliente ?? "-")}</span>
      <span>Fecha</span><span>${esc(fecha(m.fecha))}</span>
      <span>Forma</span><span>${esc(NOMBRE_FORMA[m.forma] ?? m.forma)}</span>
      ${m.cuenta ? `<span>Cuenta</span><span>${esc(m.cuenta)}</span>` : ""}
      <span>Monto${Number(m.partes ?? 1) > 1 ? " de esta parte" : ""}</span><span>${fmt(m.monto)}</span>
      ${m.vence_el ? `<span>Se guarda hasta</span><span>${esc(fecha(m.vence_el))}</span>` : ""}
    </div>
    ${m.prestamo_id ? `<p><button type="button" class="secundario" id="c-prestamo">Ver el préstamo</button></p>` : ""}
    <h3>Foto</h3>
    ${Number(m.partes ?? 1) > 1 ? `<p class="pista">Este movimiento se repartió: cada parte con transferencia, depósito o giro lleva su propia foto. Esta es la de ${esc(m.cuenta ?? "esta cuenta")}.</p>` : ""}
    <div id="c-foto">${m.comprobante_id ? `<p class="pista">Leyendo la foto…</p>` : `<p class="alerta a-ambar">Falta la foto del comprobante.</p>`}</div>
    ${n > 1 ? `<h3>Historial de fotos</h3><ul class="historial">${historial.map((h) => `<li>
      <strong>${h.vigente ? "Vigente" : "Reemplazada"}</strong> · ${esc(fechaHora(h.registrado_en))} · ${esc(quien2(h))}
      ${h.motivo ? `<br><span class="pista-chica">Motivo del reemplazo: ${esc(h.motivo)}</span>` : ""}
      ${h.vigente ? "" : `<br><button type="button" class="secundario chico" data-ver="${esc(h.ruta)}">Ver esta foto</button>`}</li>`).join("")}</ul>` : ""}
    <h3>${reemplazo ? "Reemplazar la foto" : "Cargar la foto"}</h3>
    ${puede2 ? `<form id="c-form">
      <label>Foto del comprobante <input type="file" name="foto" accept="image/*" required></label>
      <div id="c-vista"></div>
      ${reemplazo ? `<label>Motivo del reemplazo <textarea name="motivo" maxlength="300" required placeholder="Por qué se cambia la foto (al menos ${MOTIVO_MIN} letras)"></textarea></label>
        <p class="pista">La foto actual no se borra: queda en el historial como reemplazada. ${max - n === 1 ? "Queda 1 reemplazo" : `Quedan ${max - n} reemplazos`}.</p>` : ""}
      <button type="submit" id="c-guardar" disabled>Guardar comprobante</button>
    </form>` : `<p class="pista">${esc(porQue)}</p>`}`;
  $("#volver").addEventListener("click", () => volver().catch((err) => aviso(err.message, "error")));
  $("#c-prestamo")?.addEventListener("click", () => {
    marcarMenu("prestamos");
    vistaPrestamo(m.prestamo_id).catch((err) => aviso(err.message, "error"));
  });
  if (m.comprobante_id) mostrarFotoComprobante($("#c-foto"), m.ruta, quien2(historial.find((h) => h.vigente) ?? {}), historial.find((h) => h.vigente)?.registrado_en);
  contenido.querySelectorAll("[data-ver]").forEach((b) => b.addEventListener("click", () => abrirFotoComprobante(b.dataset.ver)));
  const form = $("#c-form");
  if (!form) return;
  const clave = `${cmd}|${m.instrumento_id ?? ""}`;
  form.querySelector("[name=foto]").addEventListener("change", async () => {
    const boton = $("#c-guardar");
    boton.disabled = true;
    $("#c-vista").innerHTML = `<p class="pista">Achicando la foto…</p>`;
    try {
      const { blob } = await achicarFoto(form.querySelector("[name=foto]").files[0]);
      const sha = await huellaArchivo(blob);
      const previa = cargaComprobante.get(clave);
      cargaComprobante.set(clave, { blob, sha, registro: previa?.sha === sha ? previa.registro : crypto.randomUUID() });
      const url = URL.createObjectURL(blob);
      $("#c-vista").innerHTML = `<img class="comprobante-foto" src="${url}" alt="Foto achicada del comprobante">
        <p class="pista">Lista para guardar: ${fmt(Math.round(blob.size / 1024))} KB.</p>`;
      boton.disabled = false;
    } catch (err) {
      cargaComprobante.delete(clave);
      $("#c-vista").innerHTML = `<p class="alerta a-rojo">${esc(err.message)}</p>`;
    }
  });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const boton = $("#c-guardar");
    const c = cargaComprobante.get(clave);
    if (!c) return aviso("Elegí la foto primero.", "error");
    const motivo = reemplazo ? String(form.querySelector("[name=motivo]").value ?? "").trim() : null;
    if (reemplazo && motivo.length < MOTIVO_MIN) return aviso(`Escribí el motivo del reemplazo (al menos ${MOTIVO_MIN} letras).`, "error");
    boton.disabled = true;
    try {
      await guardarComprobante(e?.negocio, cmd, c, motivo, m.instrumento_id ?? null);
      cargaComprobante.delete(clave);
      aviso(reemplazo ? "Foto reemplazada. La anterior quedó en el historial." : "Comprobante guardado.");
      await vistaComprobante(cmd, volver, m.instrumento_id ?? null);
    } catch (err) {
      aviso(err.message, "error");
      boton.disabled = false;
    }
  });
}
async function guardarComprobante(negocio, cmd, c, motivo, inst = null) {
  if (!negocio) throw new Error("No se pudo saber el negocio de la sesión. Volvé a entrar.");
  const ruta = `${negocio}/${c.sha}.jpg`;
  const { error: errSubir } = await sb.storage.from("comprobantes").upload(ruta, c.blob, { contentType: "image/jpeg", upsert: false });
  if (errSubir && !/exist|duplicate/i.test(`${errSubir.message} ${errSubir.error ?? ""} ${errSubir.statusCode ?? ""}`)) {
    throw new Error(/row-level|policy|security/i.test(errSubir.message ?? "") ? "No se pudo subir la foto: falta permiso, segundo factor o espacio." : `No se pudo subir la foto: ${errSubir.message}`);
  }
  const { data, error } = inst ? await sb.rpc("registrar_comprobante_parte", {
    p_command_id: cmd,
    p_instrumento_id: inst,
    p_sha256: c.sha,
    p_bytes: c.blob.size,
    p_motivo: motivo,
    p_registro_id: c.registro
  }) : await sb.rpc("registrar_comprobante", {
    p_command_id: cmd,
    p_sha256: c.sha,
    p_bytes: c.blob.size,
    p_motivo: motivo,
    p_registro_id: c.registro
  });
  if (error) throw new Error(error.message);
  return data;
}
async function enlaceFoto(ruta) {
  const { data, error } = await sb.storage.from("comprobantes").createSignedUrl(ruta, 300);
  if (error || !data?.signedUrl) throw new Error("No se pudo abrir la foto.");
  return data.signedUrl;
}
async function mostrarFotoComprobante(lugar, ruta, quien2, cuando) {
  try {
    const url = await enlaceFoto(ruta);
    if (!lugar.isConnected) return;
    lugar.innerHTML = `<a href="${esc(url)}" target="_blank" rel="noopener"><img class="comprobante-foto" src="${esc(url)}" alt="Foto del comprobante"></a>
      <p class="pista">Cargada por ${esc(quien2)}${cuando ? ` el ${esc(fechaHora(cuando))}` : ""}. Tocala para verla grande.</p>`;
  } catch (err) {
    if (lugar.isConnected) lugar.innerHTML = `<p class="alerta a-ambar">${esc(err.message)}</p>`;
  }
}
async function abrirFotoComprobante(ruta) {
  try {
    window.open(await enlaceFoto(ruta), "_blank", "noopener");
  } catch (err) {
    aviso(err.message, "error");
  }
}
async function cargarComprobantesPrestamo(pr) {
  const lugar = $("#comprobantes-prestamo");
  if (!lugar) return;
  let filas;
  try {
    filas = await leer(sb.rpc("comprobantes_movimientos", { p_prestamo_id: pr }));
  } catch {
    lugar.closest("section")?.remove();
    return;
  }
  if (!lugar.isConnected) return;
  if (!filas.length) {
    lugar.innerHTML = `<p class="pista">Ninguna entrega ni cobro de este préstamo lleva comprobante (todo en efectivo o sin forma guardada).</p>`;
    return;
  }
  lugar.innerHTML = tablaComprobantes(filas, false);
  lugar.querySelectorAll("tr.clic").forEach((tr) => tr.addEventListener("click", () => vistaComprobante(tr.dataset.cmd, () => vistaPrestamo(pr), tr.dataset.inst || null).catch((err) => aviso(err.message, "error"))));
}
async function vistaRetiros() {
  await cargarNombres();
  const [l, per, lista, uid] = await Promise.all([leer(sb.rpc("retiros_capital_lista")), leer(sb.rpc("permisos_usuarios")), cajas(), usuarioSesion()]);
  const conf = leerConfirmaciones();
  const avisos = [];
  for (const k of Object.keys(conf)) {
    const [u, ret] = k.split("|");
    if (u !== uid) continue;
    const x = l.find((y) => y.retiro_id === ret);
    if (x?.estado === "por_confirmar") continue;
    if (x?.estado === "confirmado") avisos.push(`El retiro de ${fmt(x.monto)} que confirmabas quedó confirmado: salió de ${x.cuenta ?? "la cuenta"}.`);
    delete conf[k];
  }
  guardarConfirmaciones(conf);
  const pendienteDe = (ret) => conf[`${uid}|${ret}`];
  const porConfirmar = l.filter((x) => x.estado === "por_confirmar");
  const resto = l.filter((x) => x.estado !== "por_confirmar");
  const otrosAdm = Math.max(0, Number(per?.administradores_activos ?? 0) - 1);
  const fila = (x) => `<tr><td>${esc(fechaHora(x.pedido_en))}</td><td>${esc(quien(x.pedido_por_correo, x.es_mio))}</td>
      <td class="n">${fmt(x.monto)}</td><td>${esc(x.cuenta ?? "")}${x.forma ? `, ${esc(formaEntrega(x.forma).toLowerCase())}` : ""}</td>`;
  const accion = (x) => x.puede_confirmar ? `<button type="button" data-confirmar="${esc(x.retiro_id)}">${pendienteDe(x.retiro_id) ? "Reintentar la confirmación" : "Confirmar"}</button>
       ${pendienteDe(x.retiro_id) ? '<br><span class="pista">Tu confirmación anterior quedó sin respuesta. El reintento usa la misma: no saca la plata dos veces.</span>' : ""}` : x.forma_falta ? '<span class="pista">Se pidió sin forma de pago: no se confirma. Hay que pedirlo de nuevo desde Cuentas.</span>' : x.es_mio ? `<span class="pista">${otrosAdm ? "Lo confirma otro Administrador" : "No hay otro Administrador activo: va a vencer"}</span>` : "";
  contenido.innerHTML = `<h2>Retiros de capital</h2>
    ${avisos.map((t) => `<p class="alerta a-verde">${esc(t)}</p>`).join("")}
    <p class="pista">Con dos o más Administradores, un retiro de capital queda pedido hasta que lo confirma otro Administrador. Recién ahí sale la plata.
      Si nadie lo confirma en ${PLAZO_RETIRO_HORAS} horas, vence y la plata no sale. La plata que saca el dueño para su uso va por Cuentas, "Movimientos del dueño", y no espera confirmación.</p>
    <section class="inicio-bloque"><h3>Por confirmar${porConfirmar.length ? ` (${porConfirmar.length})` : ""}</h3>
    ${porConfirmar.length ? `<table><thead><tr><th>Pedido</th><th>Quién</th><th class="n">Monto</th><th>Sale de</th><th>Hasta</th><th></th></tr></thead><tbody>
      ${porConfirmar.map((x) => `${fila(x)}<td>${esc(fechaHora(x.vence_en))}<br><span class="pista">${esc(textoQueda(x.segundos_restantes))}</span></td>
        <td>${accion(x)}</td></tr>`).join("")}
      </tbody></table>
      <p class="pista">El botón aparece si el pedido sigue vigente y lo pidió otro. Al confirmar, la base vuelve a controlar todo (plazo, caja, capital y patrimonio) y, si algo no da, no sale nada y lo dice.</p>` : `<p class="pista">No hay retiros esperando confirmación.</p>`}</section>
    <section class="inicio-bloque"><h3>Últimos 30 días</h3>
    ${resto.length ? `<table><thead><tr><th>Pedido</th><th>Quién</th><th class="n">Monto</th><th>Sale de</th><th>Qué pasó</th></tr></thead><tbody>
      ${resto.map((x) => {
    const [t, c] = ESTADO_RETIRO[x.estado] ?? [x.estado, ""];
    return `${fila(x)}<td><span class="estado ${c}">${esc(t)}</span>${x.resuelto_en ? `<br><span class="pista">${esc(fechaHora(x.resuelto_en))}${x.estado === "confirmado" ? `, ${esc(quien(x.resuelto_por_correo, false))}` : ""}</span>` : ""}</td></tr>`;
  }).join("")}
      </tbody></table>` : `<p class="pista">No hubo otros retiros de capital.</p>`}</section>`;
  const recargar = () => vistaRetiros().catch((err) => aviso(err.message, "error"));
  contenido.querySelectorAll("button[data-confirmar]").forEach((b) => b.addEventListener("click", async () => {
    const ret = b.dataset.confirmar;
    b.disabled = true;
    aviso("");
    try {
      const [l2, lista2] = await Promise.all([leer(sb.rpc("retiros_capital_lista")), cajas()]);
      const x = l2.find((y) => y.retiro_id === ret);
      if (!x || !x.puede_confirmar) {
        aviso(x?.estado === "confirmado" ? "Ese retiro ya está confirmado." : "Ese retiro ya no está por confirmar.", "error");
        await recargar();
        return;
      }
      const cuenta = lista2.find((c) => c.id === x.instrumento_id);
      const queda = (cuenta?.saldo ?? 0) - Number(x.monto);
      const si = await revisarAntes({
        titulo: "Confirmá el retiro de capital",
        confirmar: "Confirmar el retiro",
        filas: [
          ["Lo pidió", quien(x.pedido_por_correo, false)],
          ["Cuándo", fechaHora(x.pedido_en)],
          ["Monto", fmt(x.monto)],
          ["Sale de", `${x.cuenta ?? ""}${x.forma ? `, ${formaEntrega(x.forma).toLowerCase()}` : ""}`],
          ["Hay ahora en " + (x.cuenta ?? "la cuenta"), fmt(cuenta?.saldo ?? 0)],
          ["Quedaría", fmt(queda), queda < 0 ? "rojo" : void 0]
        ],
        alertas: [
          ["Al confirmar, la plata sale de la cuenta como retiro de capital. Desde la app no se deshace.", "ambar"],
          ["El saldo se leyó recién; la base lo vuelve a controlar al registrar.", "ambar"],
          ...queda < 0 ? [["No alcanza: la base lo va a frenar.", "rojo"]] : []
        ]
      });
      if (!si) return;
      const uid2 = await usuarioSesion();
      const clave = `${uid2}|${ret}`;
      const cmd = await cmdConfirmacion(uid2, ret);
      const c1 = leerConfirmaciones();
      if (!c1[clave]) {
        c1[clave] = { cmd, creado: (/* @__PURE__ */ new Date()).toISOString() };
        guardarConfirmaciones(c1);
      }
      try {
        await comando("capital_retiro_confirmar", cmd, { retiro_id: ret });
      } catch (err) {
        if (rechazoDeNegocio(err)) {
          const c2 = leerConfirmaciones();
          delete c2[clave];
          guardarConfirmaciones(c2);
        }
        throw err;
      }
      const c3 = leerConfirmaciones();
      delete c3[clave];
      guardarConfirmaciones(c3);
      aviso(`Listo: salieron ${fmt(x.monto)} de ${x.cuenta ?? "la cuenta"}.`, "ok");
      await recargar();
    } catch (err) {
      aviso(err.message, "error");
    } finally {
      b.disabled = false;
    }
  }));
}
const ROLES_ASIGNABLES = ["supervisor", "operador_creditos", "cajero", "solo_lectura", "administrador"];
const CMD_USUARIOS = {};
const cmdUsuarios = (k) => CMD_USUARIOS[k] ??= crypto.randomUUID();
const textoAvisos = (a) => !a ? "" : a.sin_servicio ? " El aviso por correo quedó guardado: sale cuando se conecte el servicio de correo." : a.enviados ? " Le mandamos el aviso por correo." : a.pendientes ? " El aviso por correo no salió todavía; se reintenta solo." : "";
async function mandarUsuarios(clave, op, datos) {
  try {
    const r = await usuarios(op, cmdUsuarios(clave), datos);
    delete CMD_USUARIOS[clave];
    return r;
  } catch (err) {
    if (rechazoDeNegocio(err) || err.status === 409 || err.status === 403) delete CMD_USUARIOS[clave];
    throw err;
  }
}
async function vistaUsuarios(mensaje = "") {
  const [u, per] = await Promise.all([leer(sb.rpc("usuarios_negocio")), leer(sb.rpc("permisos_usuarios")).catch(() => null)]);
  await cargarNombres(true);
  const esAdm = per?.rol === "administrador";
  const activos = u.filter((x) => x.activo && !x.es_sistema);
  const nAdm = activos.filter((x) => x.rol === "administrador").length;
  const enLinea = activos.filter((x) => x.en_linea).length;
  const enApp = (x) => {
    if (x.es_sistema) return '<span class="pista">Automático</span>';
    if (x.invitado_sin_ingresar) return '<span class="pista">Invitado: todavía no entró</span>';
    if (x.en_linea) return `<span class="t-verde">● Usó la app hace menos de ${MINUTOS_EN_LINEA} min</span>`;
    const hace = x.visto_en ? `${esc(textoMinutos(x.minutos_desde_visto))}<br><span class="pista">${esc(fechaHora(x.visto_en))}</span>` : "";
    const ingreso = x.ultimo_ingreso ? `<br><span class="pista">Último ingreso: ${esc(fechaHora(x.ultimo_ingreso))}</span>` : "";
    return hace || ingreso ? `${hace}${ingreso}` : `<span class="pista">${esAdm ? "Nunca" : "No en este momento"}</span>`;
  };
  const nombre = (x) => x.es_sistema ? "Sistema" : x.nombre_usuario ? `<strong>${esc(x.nombre_usuario)}</strong>` : `<span class="pista">Sin nombre</span>${esAdm ? `<br><button type="button" class="secundario" data-nombre="${esc(x.usuario_id)}">Poner nombre</button>` : ""}`;
  const cambio = (x) => {
    const c = x.ultimo_cambio;
    if (!esAdm || !c) return "";
    const t = c.tipo === "baja" ? "Dado de baja" : c.tipo === "rol" ? `Rol cambiado de ${NOMBRE_ROL[c.rol_anterior] ?? c.rol_anterior}` : "Alta";
    return `<br><span class="pista">${esc(t)} el ${esc(fechaHora(c.cuando))}${c.por ? `, por ${esc(c.por)}` : ""}${x.avisos_pendientes ? ". Aviso por correo pendiente" : ""}</span>`;
  };
  const acciones = (x) => esAdm && x.activo && !x.es_sistema && !x.es_vos ? `<button type="button" class="secundario" data-rol="${esc(x.usuario_id)}">Cambiar rol</button>
       <button type="button" class="secundario" data-baja="${esc(x.usuario_id)}">Dar de baja</button>
       <button type="button" class="secundario" data-enlace="${esc(x.usuario_id)}">Mandar enlace de contraseña</button>` : "";
  contenido.innerHTML = `<h2>Usuarios y roles</h2>
    ${mensaje ? `<p class="alerta a-verde">${esc(mensaje)}</p>` : ""}
    <p class="pista">${activos.length} ${activos.length === 1 ? "usuario activo" : "usuarios activos"}; ${enLinea} ${enLinea === 1 ? "usó" : "usaron"} la app en los últimos ${MINUTOS_EN_LINEA} minutos.
      Esto es orientativo: muestra cuándo la app avisó que estaba abierta, no prueba asistencia ni que la sesión siga abierta.</p>
    ${esAdm ? '<p class="botones"><button type="button" id="u-agregar">Agregar usuario</button></p><div id="u-form"></div>' : ""}
    <table id="u-lista"><thead><tr><th>Nombre</th><th>Rol</th><th>Correo</th><th>Estado</th><th>En la app</th>${esAdm ? "<th></th>" : ""}</tr></thead><tbody>
    ${u.map((x) => `<tr${x.activo ? "" : ' class="t-gris"'}><td>${nombre(x)}${x.es_vos ? " (vos)" : ""}</td>
      <td>${esc(NOMBRE_ROL[x.rol] ?? x.rol ?? "-")}</td><td>${x.es_sistema ? "" : esc(x.correo ?? "Sin correo de ingreso")}</td>
      <td>${x.activo ? '<span class="estado e-activo">Activo</span>' : '<span class="estado">Dado de baja</span>'}${cambio(x)}</td>
      <td>${enApp(x)}</td>${esAdm ? `<td>${acciones(x)}</td>` : ""}</tr>`).join("")}
    </tbody></table>
    <p class="${nAdm === 0 ? "alerta a-rojo" : "pista"}">${nAdm === 0 ? "No hay Administradores activos: revisá esta situación." : nAdm >= 2 ? `Hay ${nAdm} Administradores activos: un retiro de capital espera la confirmación de otro Administrador.` : "Hay un solo Administrador activo: un retiro de capital sale sin segundo control y queda marcado así."}</p>
    <h3>Qué hace cada rol</h3>
    <table><tbody>${QUE_HACE_ROL.map(([r, t]) => `<tr><td><strong>${esc(NOMBRE_ROL[r])}</strong></td><td>${esc(t)}</td></tr>`).join("")}</tbody></table>
    <p class="pista">${esAdm ? "Solo el Administrador da de alta, da de baja o cambia el rol. Nadie se da de baja ni se cambia el rol a sí mismo: lo hace otro Administrador. La baja no borra el historial." : "Los usuarios y sus roles los maneja el Administrador."}</p>`;
  if (!esAdm) return;
  const recargar = (m = "") => vistaUsuarios(m).catch((err) => aviso(err.message, "error"));
  const fila = (id) => u.find((x) => x.usuario_id === id);
  const opcionesRol = (sin) => ROLES_ASIGNABLES.filter((r) => r !== sin).map((r) => `<option value="${esc(r)}">${esc(NOMBRE_ROL[r])}</option>`).join("");
  const form = $("#u-form");
  $("#u-agregar").addEventListener("click", () => {
    form.innerHTML = `<form id="f-u-alta" class="formulario"><strong>Agregar usuario</strong>
      <label>Nombre de usuario <input name="nombre_usuario" maxlength="30" required autocomplete="off"></label>
      <label>Correo <input name="correo" type="email" maxlength="254" required autocomplete="off"></label>
      <label>Rol <select name="rol">${opcionesRol(null)}</select></label>
      <label data-motivo hidden>Por qué le das el rol de Administrador <input name="motivo" maxlength="300" autocomplete="off"></label>
      <p class="pista">Le llega una invitación al correo y la persona elige su propia contraseña. Nadie más la ve. Después activa el segundo factor como todos.</p>
      <p class="botones"><button type="submit">Revisar y mandar la invitación</button> <button type="button" class="secundario" data-cancelar>Cancelar</button></p></form>`;
    const f = $("#f-u-alta");
    const rolSel = f.elements.rol;
    rolSel.addEventListener("change", () => {
      f.querySelector("[data-motivo]").hidden = rolSel.value !== "administrador";
    });
    f.querySelector("[data-cancelar]").addEventListener("click", () => {
      form.innerHTML = "";
      delete CMD_USUARIOS.alta;
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      const datos = { nombre_usuario: d.nombre_usuario.trim(), correo: d.correo.trim(), rol: d.rol };
      if (d.rol === "administrador") {
        if ((d.motivo ?? "").trim().length < 10) return aviso("Escribí por qué le das el rol de Administrador (10 letras como mínimo).", "error");
        datos.motivo = d.motivo.trim();
      }
      const si = await revisarAntes({
        titulo: "Revisá antes de invitar",
        confirmar: "Mandar la invitación",
        filas: [
          ["Nombre de usuario", datos.nombre_usuario],
          ["Correo", datos.correo],
          ["Rol", NOMBRE_ROL[datos.rol]],
          ...datos.motivo ? [["Motivo", datos.motivo]] : []
        ],
        alertas: [
          ["La invitación sale al correo apenas confirmes. Revisá que el correo esté bien escrito.", "ambar"],
          ...datos.rol === "administrador" ? [["Con dos Administradores, cada retiro de capital espera la confirmación del otro, y el otro Administrador puede dar de baja o cambiar el rol de cualquiera.", "ambar"]] : []
        ]
      });
      if (!si) return;
      const b = f.querySelector('button[type="submit"]');
      b.disabled = true;
      aviso("");
      try {
        const r = await mandarUsuarios("alta", "usuario_alta", datos);
        const inv = r.invitacion === "no_reenviada" ? " Ese correo ya tenía una invitación sin usar; si no le llegó, que revise el correo no deseado." : r.invitacion === "ya_registrada" ? "" : " Le llegó la invitación al correo.";
        await recargar(`Listo: ${r.nombre_usuario ?? datos.nombre_usuario} quedó dado de alta como ${NOMBRE_ROL[datos.rol]}.${inv}`);
      } catch (err) {
        aviso(err.message, "error");
      } finally {
        b.disabled = false;
      }
    });
    f.elements.nombre_usuario.focus();
  });
  contenido.querySelectorAll("button[data-rol]").forEach((boton) => boton.addEventListener("click", () => {
    const x = fila(boton.dataset.rol);
    const quienEs = x.nombre_usuario ?? x.correo ?? "este usuario";
    form.innerHTML = `<form id="f-u-rol" class="formulario"><strong>Cambiar el rol de ${esc(quienEs)}</strong>
      <p class="pista">Ahora es ${esc(NOMBRE_ROL[x.rol] ?? x.rol)}.</p>
      <label>Rol nuevo <select name="rol">${opcionesRol(x.rol)}</select></label>
      <label>Motivo <input name="motivo" maxlength="300" required autocomplete="off"></label>
      <p class="botones"><button type="submit">Revisar el cambio</button> <button type="button" class="secundario" data-cancelar>Cancelar</button></p></form>`;
    const f = $("#f-u-rol");
    const clave = `rol|${x.usuario_id}`;
    f.querySelector("[data-cancelar]").addEventListener("click", () => {
      form.innerHTML = "";
      delete CMD_USUARIOS[clave];
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if ((d.motivo ?? "").trim().length < 10) return aviso("Escribí el motivo del cambio de rol (10 letras como mínimo).", "error");
      const alertas = [["El rol nuevo vale desde su próximo movimiento en la app.", "ambar"], ["Le llega un aviso por correo con el rol anterior y el nuevo, sin el motivo.", "ambar"]];
      if (x.rol === "administrador") alertas.push(["Deja de ser Administrador. Esto frena los retiros de capital por 24 horas.", "ambar"]);
      if (d.rol === "administrador") alertas.push(["Con dos Administradores, cada retiro de capital espera la confirmación del otro.", "ambar"]);
      const si = await revisarAntes({
        titulo: "Revisá el cambio de rol",
        confirmar: "Cambiar el rol",
        filas: [["Usuario", quienEs], ["Rol actual", NOMBRE_ROL[x.rol] ?? x.rol], ["Rol nuevo", NOMBRE_ROL[d.rol]], ["Motivo", d.motivo.trim()]],
        alertas
      });
      if (!si) return;
      const b = f.querySelector('button[type="submit"]');
      b.disabled = true;
      aviso("");
      try {
        const r = await mandarUsuarios(clave, "usuario_rol", { usuario_id: x.usuario_id, rol: d.rol, motivo: d.motivo.trim() });
        await recargar(`Listo: ${quienEs} ahora es ${NOMBRE_ROL[d.rol]}.${textoAvisos(r.avisos)}`);
      } catch (err) {
        aviso(err.message, "error");
      } finally {
        b.disabled = false;
      }
    });
  }));
  contenido.querySelectorAll("button[data-baja]").forEach((boton) => boton.addEventListener("click", () => {
    const x = fila(boton.dataset.baja);
    const quienEs = x.nombre_usuario ?? x.correo ?? "este usuario";
    form.innerHTML = `<form id="f-u-baja" class="formulario"><strong>Dar de baja a ${esc(quienEs)}</strong>
      <label>Motivo <input name="motivo" maxlength="300" required autocomplete="off"></label>
      <p class="pista">Pierde el acceso desde su próximo movimiento y su cuenta de ingreso queda bloqueada. Lo que hizo queda en el historial con su nombre.</p>
      <p class="botones"><button type="submit">Revisar la baja</button> <button type="button" class="secundario" data-cancelar>Cancelar</button></p></form>`;
    const f = $("#f-u-baja");
    const clave = `baja|${x.usuario_id}`;
    f.querySelector("[data-cancelar]").addEventListener("click", () => {
      form.innerHTML = "";
      delete CMD_USUARIOS[clave];
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      if ((d.motivo ?? "").trim().length < 10) return aviso("Escribí el motivo de la baja (10 letras como mínimo).", "error");
      const alertas = [
        ["La baja no se deshace desde la app: para que vuelva, hay que darlo de alta de nuevo con otro correo.", "rojo"],
        ["Le llega un aviso por correo, sin el motivo.", "ambar"]
      ];
      if (x.rol === "administrador") alertas.push(["Es Administrador: su baja frena los retiros de capital por 24 horas.", "ambar"]);
      const si = await revisarAntes({
        titulo: "Revisá la baja",
        confirmar: "Dar de baja",
        filas: [["Usuario", quienEs], ["Rol", NOMBRE_ROL[x.rol] ?? x.rol], ["Motivo", d.motivo.trim()]],
        alertas
      });
      if (!si) return;
      const b = f.querySelector('button[type="submit"]');
      b.disabled = true;
      aviso("");
      try {
        const r = await mandarUsuarios(clave, "usuario_baja", { usuario_id: x.usuario_id, motivo: d.motivo.trim() });
        const bloqueo = r.cuenta_bloqueada === false ? " La cuenta de ingreso no se pudo bloquear todavía; se reintenta sola, y mientras tanto la app ya no le muestra nada." : "";
        await recargar(`Listo: ${quienEs} quedó dado de baja.${bloqueo}${textoAvisos(r.avisos)}`);
      } catch (err) {
        aviso(err.message, "error");
      } finally {
        b.disabled = false;
      }
    });
  }));
  contenido.querySelectorAll("button[data-enlace]").forEach((boton) => boton.addEventListener("click", async () => {
    const x = fila(boton.dataset.enlace);
    const quienEs = x.nombre_usuario ?? x.correo ?? "este usuario";
    const si = await revisarAntes({
      titulo: "Mandar enlace de contraseña",
      confirmar: "Mandar el enlace",
      filas: [["Usuario", quienEs], ["Correo", x.correo ?? "-"]],
      alertas: [["Le llega un correo para elegir una contraseña nueva. Sirve si no terminó la invitación o si se olvidó la contraseña. El segundo factor sigue igual.", "ambar"]]
    });
    if (!si) return;
    boton.disabled = true;
    aviso("");
    try {
      await usuarios("usuario_enlace_clave", crypto.randomUUID(), { usuario_id: x.usuario_id });
      aviso(`Listo: le mandamos a ${quienEs} el enlace para elegir su contraseña.`, "ok");
    } catch (err) {
      aviso(err.message, "error");
    } finally {
      boton.disabled = false;
    }
  }));
  contenido.querySelectorAll("button[data-nombre]").forEach((boton) => boton.addEventListener("click", () => {
    const x = fila(boton.dataset.nombre);
    form.innerHTML = `<form id="f-u-nombre" class="formulario"><strong>Nombre de usuario para ${esc(x.correo ?? "este usuario")}</strong>
      <label>Nombre de usuario <input name="nombre_usuario" maxlength="30" required autocomplete="off"></label>
      <p class="pista">Se pone una sola vez y se ve en lugar del correo.</p>
      <p class="botones"><button type="submit">Guardar</button> <button type="button" class="secundario" data-cancelar>Cancelar</button></p></form>`;
    const f = $("#f-u-nombre");
    const clave = `nombre|${x.usuario_id}`;
    f.querySelector("[data-cancelar]").addEventListener("click", () => {
      form.innerHTML = "";
      delete CMD_USUARIOS[clave];
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = f.querySelector('button[type="submit"]');
      const nombreNuevo = f.elements.nombre_usuario.value.trim();
      const si = await revisarAntes({
        titulo: "Revisá el nombre de usuario",
        confirmar: "Poner el nombre",
        filas: [["Usuario", x.correo ?? "-"], ["Nombre de usuario", nombreNuevo]],
        alertas: [["El nombre se pone una sola vez: después no se cambia desde la app.", "ambar"]]
      });
      if (!si) return;
      b.disabled = true;
      aviso("");
      try {
        const r = await mandarUsuarios(clave, "usuario_nombre", { usuario_id: x.usuario_id, nombre_usuario: f.elements.nombre_usuario.value.trim() });
        await recargar(`Listo: ahora se ve como ${r.nombre_usuario}.`);
      } catch (err) {
        aviso(err.message, "error");
      } finally {
        b.disabled = false;
      }
    });
  }));
}
let PRESENCIA = null, PRESENCIA_EN_CAMINO = false;
function marcarPresencia() {
  if (document.visibilityState === "hidden" || PRESENCIA_EN_CAMINO) return;
  PRESENCIA_EN_CAMINO = true;
  Promise.resolve(sb.rpc("presencia_marcar")).then(() => {
  }, () => {
  }).finally(() => {
    PRESENCIA_EN_CAMINO = false;
  });
}
function iniciarPresencia() {
  marcarPresencia();
  if (PRESENCIA) return;
  PRESENCIA = setInterval(marcarPresencia, 12e4);
  document.addEventListener("visibilitychange", marcarPresencia);
}
function pararPresencia() {
  if (PRESENCIA) clearInterval(PRESENCIA);
  PRESENCIA = null;
  document.removeEventListener("visibilitychange", marcarPresencia);
}
async function cargarBanco(lista, hoy, recargar) {
  let obl = [];
  try {
    obl = await leer(sb.rpc("obligaciones_banco"));
  } catch (err) {
    $("#c-banco").innerHTML = `<p class="alerta a-ambar">${esc(err.message)}</p>`;
    return;
  }
  const activas = obl.filter((o) => o.estado === "activa");
  if (!activas.length) {
    $("#c-banco").innerHTML = `<p class="pista">No hay préstamos del banco activos.</p>`;
    return;
  }
  $("#c-banco").innerHTML = activas.map((o, i) => `<div class="tarjeta"><strong>${esc(o.entidad)}</strong>
    <div class="datos"><span>Capital pendiente</span><span>${fmt(o.capital_pendiente)}</span><span>Interés pendiente</span><span>${fmt(o.interes_pendiente)}</span>
    <span>Cuotas que faltan</span><span>${o.cuotas_pendientes}</span>
    ${o.proxima_cuota ? `<span>Próxima cuota</span><span>${fmt(Number(o.proxima_cuota.capital_pendiente) + Number(o.proxima_cuota.interes_pendiente))}, vence el ${esc(fechaCorta(o.proxima_cuota.vencimiento))}</span>` : ""}</div>
    <form class="formulario" data-obl="${esc(o.obligacion_id)}" id="f-banco-${i}"><strong>Pagar cuota</strong>
      <label>Forma de pago ${selectForma("forma", "transferencia")}</label>
      <label>Sale de <select name="caja" required data-saldo="si"></select></label>
      <div class="fila"><label>Capital <input name="capital" inputmode="numeric" value="${o.proxima_cuota ? fmt(o.proxima_cuota.capital_pendiente) : ""}"></label>
      <label>Interés <input name="interes" inputmode="numeric" value="${o.proxima_cuota ? fmt(o.proxima_cuota.interes_pendiente) : ""}"></label></div>
      <label>Fecha del pago <input name="fecha" type="date" value="${esc(hoy)}" max="${esc(hoy)}"></label>
      <label data-tarde hidden>Por qué se carga tarde <input name="motivo_fecha" maxlength="300"></label>
      <p class="botones"><button type="submit">Pagar</button></p></form></div>`).join("");
  activas.forEach((o, i) => {
    const f = $(`#f-banco-${i}`);
    const inF = f.querySelector('input[name="fecha"]'), tarde = f.querySelector("[data-tarde]");
    inF.addEventListener("change", () => {
      const t = inF.value && diasEntre(inF.value, hoy) > 3;
      tarde.hidden = !t;
      tarde.querySelector("input").required = t;
    });
    formulario(f, "banco_cuota", (fd) => {
      const d = {
        obligacion_id: o.obligacion_id,
        instrumento_id: fd.get("caja"),
        forma: fd.get("forma"),
        capital: String(fd.get("capital") ?? "").trim() ? montoDe(fd.get("capital")) : 0,
        interes: String(fd.get("interes") ?? "").trim() ? montoDe(fd.get("interes")) : 0
      };
      if (d.capital + d.interes <= 0) throw new Error("Escribí cuánto va a capital y cuánto a interés.");
      const fe = String(fd.get("fecha") ?? "");
      if (fe && fe !== hoy) {
        d.fecha = fe;
        const mf = String(fd.get("motivo_fecha") ?? "").trim();
        if (mf) d.motivo_fecha = mf;
      }
      return d;
    }, recargar, async (d) => revisarAntes({ titulo: "Revisá el pago al banco", filas: [
      ["Préstamo", o.entidad],
      ["Sale de", `${lista.find((c) => c.id === d.instrumento_id)?.nombre ?? ""}, ${formaEntrega(d.forma)}`],
      ["Capital", fmt(d.capital)],
      ["Interés", fmt(d.interes)],
      ["Total", fmt(d.capital + d.interes)],
      ...d.fecha ? [["Fecha", fechaCorta(d.fecha), "ambar"]] : []
    ], confirmar: "Pagar" }));
  });
}
async function agregarDevolverPago(pr, recargar) {
  let p = null;
  try {
    [p] = await leer(sb.rpc("pago_para_devolver", { p_prestamo_id: pr }));
  } catch {
    return;
  }
  if (!p) return;
  const lugar = $("#gestiones");
  if (!lugar) return;
  lugar.insertAdjacentHTML("afterend", `<h3>Devolver el último pago</h3>
    <p class="pista">Pago del ${esc(fechaCorta(p.fecha))} por ${fmt(p.importe)}, ${esc(p.cuenta ?? "")}${p.forma ? `, ${esc(formaEntrega(p.forma).toLowerCase())}` : ""}.</p>
    ${p.se_puede ? `<form id="f-devolver" class="formulario"><label>Por qué se devuelve <input name="motivo" maxlength="300" required placeholder="por ejemplo: se cargó dos veces"></label>
      <p class="botones"><button type="submit" class="peligro">Devolver el pago</button></p></form>` : `<p class="pista">No se puede devolver: ${esc(p.razon ?? "")}</p>`}`);
  const f = $("#f-devolver");
  if (!f) return;
  formulario(f, "pago_devolver", (fd) => {
    const motivo = String(fd.get("motivo") ?? "").trim();
    if (motivo.length < 10) throw new Error("Escribí por qué se devuelve el pago (10 letras como mínimo).");
    return { prestamo_id: pr, evento_pago_id: p.evento_id, motivo };
  }, recargar, async (d) => revisarAntes({
    titulo: "Revisá la devolución",
    filas: [
      ["Pago", `${fechaCorta(p.fecha)}, ${fmt(p.importe)}`],
      ["Sale de", `${p.cuenta ?? ""}${p.forma ? `, ${formaEntrega(p.forma)}` : ""}`],
      ["Motivo", d.motivo]
    ],
    alertas: [["El pago se deshace: el préstamo vuelve a deber esa plata.", "rojo"]],
    confirmar: "Devolver"
  }));
}
const hoyLocal = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(/* @__PURE__ */ new Date());
const fechaCorta = (f) => f ? String(f).slice(0, 10).split("-").reverse().join("/") : "";
async function vistaCopia() {
  const ordenGuardado = localStorage.getItem("copia_orden_siguiente") ?? "";
  contenido.innerHTML = `
    <h2>Copia del día <span class="marca">beta</span></h2>
    <p>Todo lo que la app registró en el día, en el formato de tu libro. Revisalo antes de pegarlo.</p>
    <form id="f-copia">
      <div class="fila">
        <label>Día <input name="fecha" type="date" value="${hoyLocal()}" max="${hoyLocal()}" required></label>
        <label>Número de orden siguiente en tu libro <input name="orden" inputmode="numeric" value="${esc(ordenGuardado)}" required></label>
      </div>
      <p class="pista" id="copia-orden-pista">${ordenGuardado ? "Este número es una sugerencia que quedó guardada en este teléfono la última vez que copiaste. " : ""}Antes de pegar, mirá en tu libro cuál fue el último número de orden y poné el que sigue.</p>
      <div><button type="submit">Ver la copia</button></div>
    </form>
    <div id="copia"></div>`;
  $("#f-copia").addEventListener("submit", async (e) => {
    e.preventDefault();
    const boton = e.target.querySelector("button[type=submit]");
    boton.disabled = true;
    aviso("");
    try {
      const fd = new FormData(e.target);
      const orden = entero(fd.get("orden"));
      if (orden < 1) throw new Error("El número de orden empieza en 1.");
      const res = await copiaDelDia(String(fd.get("fecha")), orden);
      mostrarCopia(res, orden);
    } catch (err) {
      aviso(err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });
}
function mostrarCopia(res, orden) {
  const caja = $("#copia");
  if (res.filas.length === 0) {
    caja.innerHTML = `<p>No hay movimientos el ${esc(fechaCorta(res.fecha))}.</p>`;
    return;
  }
  const ultimo = Math.max(...res.filas.map((f) => f.orden));
  caja.innerHTML = `
    <p>${res.asientos} ${res.asientos === 1 ? "asiento" : "asientos"}, ${res.filas.length} filas (orden ${orden} a ${ultimo}).</p>
    <p><button id="copiar">Copiar para pegar en el libro</button></p>
    <div class="ancha"><table><thead><tr><th>Orden</th><th>Fecha</th><th>Cupón</th><th>Código</th><th>Nombre</th><th>Tipo</th>
      <th>Descripción</th><th>Vence</th><th class="n">Debe</th><th class="n">Haber</th></tr></thead><tbody>
    ${res.filas.map((f) => `<tr><td>${f.orden}</td><td>${esc(fechaCorta(f.fecha))}</td><td>${esc(f.cupon)}</td><td>${esc(f.codigo)}</td>
      <td>${esc(f.nombre)}</td><td>${esc(f.tipo)}</td><td>${esc(f.descripcion)}</td><td>${esc(fechaCorta(f.vencimiento))}</td>
      <td class="n">${f.debe ? fmt(f.debe) : ""}</td><td class="n">${f.haber ? fmt(f.haber) : ""}</td></tr>`).join("")}
    </tbody></table></div>`;
  $("#copiar").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(res.texto);
    } catch {
      caja.insertAdjacentHTML("beforeend", `<textarea id="copia-texto" rows="8" readonly>${esc(res.texto)}</textarea>`);
      $("#copia-texto").select();
      aviso("No se pudo copiar solo. Dejé el texto seleccionado: en el teléfono, mantené apretado sobre el texto y elegí Copiar; en la computadora, Ctrl+C.", "ok");
      return;
    }
    localStorage.setItem("copia_orden_siguiente", String(ultimo + 1));
    aviso(`Copiado. La próxima vez este teléfono va a sugerir el número de orden ${ultimo + 1}; mirá igual tu libro antes de pegar.`, "ok");
  });
}
function vistaElegirClave() {
  $("#menu").hidden = true;
  $("#salir").hidden = true;
  $("#abrir-menu").hidden = true;
  cerrarCajon(false);
  history.replaceState(null, "", location.pathname + location.search);
  contenido.innerHTML = `<h2>Bienvenido</h2>
    <p>Elegí tu contraseña para FinPrest: solo vos la sabés.</p>
    <form id="f-clave">
      <label>Contraseña <input name="clave" type="password" autocomplete="new-password" minlength="10" required></label>
      <label>Repetila <input name="clave2" type="password" autocomplete="new-password" minlength="10" required></label>
      <p class="pista">10 caracteres como mínimo. Después vas a activar el segundo factor con una aplicación de autenticación.</p>
      <div><button type="submit">Guardar la contraseña</button></div></form>`;
  $("#f-clave").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const clave = String(fd.get("clave") ?? "");
    if (clave.length < 10) return aviso("La contraseña tiene que tener 10 caracteres como mínimo.", "error");
    if (clave !== fd.get("clave2")) return aviso("Las dos contraseñas no son iguales.", "error");
    const b = e.target.querySelector("button");
    b.disabled = true;
    const { error } = await sb.auth.updateUser({ password: clave });
    b.disabled = false;
    if (error) return aviso(`No se pudo guardar la contraseña: ${error.message}`, "error");
    aviso("");
    INGRESO_RECIENTE = true;
    segundoFactor();
  });
}
function vistaIngreso() {
  $("#menu").hidden = true;
  $("#salir").hidden = true;
  $("#abrir-menu").hidden = true;
  cerrarCajon(false);
  contenido.innerHTML = `
    <h2>Ingresar</h2>
    <form id="f-ingreso">
      <label>Correo <input name="correo" type="email" autocomplete="username" required></label>
      <label>Contraseña <input name="clave" type="password" autocomplete="current-password" required></label>
      <div><button type="submit">Ingresar</button></div></form>`;
  $("#f-ingreso").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const { error } = await sb.auth.signInWithPassword({ email: fd.get("correo"), password: fd.get("clave") });
    if (error) return aviso("Correo o contraseña incorrectos.", "error");
    aviso("");
    INGRESO_RECIENTE = true;
    segundoFactor();
  });
}
function qrComoImagen(q) {
  const t = String(q).trim();
  if (t.startsWith("<")) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(t)}`;
  const coma = t.indexOf(",");
  if (t.startsWith("data:") && coma > 0) {
    const cabeza = t.slice(0, coma), cuerpo = t.slice(coma + 1);
    if (cabeza.includes(";base64")) return t;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cuerpo.trimStart().startsWith("<") ? cuerpo : decodeURIComponent(cuerpo))}`;
  }
  return t;
}
async function segundoFactor() {
  const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (nivel?.currentLevel === "aal2") return pasarCandado();
  const { data: factores } = await sb.auth.mfa.listFactors();
  let factor = factores?.totp?.find((f) => f.status === "verified");
  let alta = "";
  if (!factor) {
    for (const f of factores?.all ?? []) if (f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "app" });
    if (error) return aviso(`No se pudo preparar el segundo factor: ${error.message}`, "error");
    factor = data;
    alta = `<p>Escaneá este código con tu aplicación de autenticación, o cargá la clave a mano.</p>
      <div class="qr"><img id="qr-2fa" alt="Código QR del segundo factor"></div>
      <p>Clave: <code>${esc(data.totp.secret)}</code></p>`;
  }
  contenido.innerHTML = `<h2>Segundo factor</h2>${alta}
    <form id="f-2fa"><label>Código de 6 dígitos <input name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required></label>
    <div><button type="submit">Confirmar</button></div></form>`;
  const qr = $("#qr-2fa");
  if (qr && factor?.totp?.qr_code) qr.src = qrComoImagen(factor.totp.qr_code);
  $("#f-2fa").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = new FormData(e.target).get("codigo");
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (error) return aviso("Código incorrecto o vencido.", "error");
    aviso("");
    pasarCandado();
  });
}
const PIN_CLAVE = "finprest_pin_v1";
const PIN_ITER = 21e4;
const PIN_INTENTOS = 5;
const PIN_INACTIVO_MS = 5 * 60 * 1e3;
let INGRESO_RECIENTE = false;
let BLOQUEADA = false, ULTIMO_USO = Date.now(), VIGIA = null;
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function leerPin() {
  try {
    const r = JSON.parse(localStorage.getItem(PIN_CLAVE) ?? "null");
    return r && r.v === 1 ? r : null;
  } catch {
    return null;
  }
}
const guardarPin = (r) => localStorage.setItem(PIN_CLAVE, JSON.stringify(r));
const borrarPin = () => localStorage.removeItem(PIN_CLAVE);
async function derivarPin(pin, sal, iter) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iter }, k, 256));
}
function pinDebil(p) {
  if (/^(\d)\1{5}$/.test(p)) return true;
  return "0123456789012".includes(p) || "9876543210987".includes(p);
}
async function sesionUid() {
  const { data } = await sb.auth.getSession();
  return data?.session?.user?.id ?? null;
}
async function cerrarSesionLocal(texto) {
  pararCandado();
  borrarPin();
  pararPresencia();
  await sb.auth.signOut({ scope: "local" }).catch(() => {
  });
  ocultarCandado();
  vistaIngreso();
  aviso(texto, "error");
}
async function pasarCandado() {
  const uid = await sesionUid();
  if (!uid) {
    borrarPin();
    return vistaIngreso();
  }
  if (INGRESO_RECIENTE) {
    INGRESO_RECIENTE = false;
    return pantallaCrearPin(uid);
  }
  const r = leerPin();
  if (r && r.uid === uid) return mostrarCandado();
  return cerrarSesionLocal("Por seguridad, ingresá de nuevo con tu correo, contraseña y código para crear tu PIN.");
}
function pantallaCrearPin(uid) {
  borrarPin();
  $("#menu").hidden = true;
  $("#salir").hidden = true;
  $("#abrir-menu").hidden = true;
  cerrarCajon(false);
  contenido.innerHTML = `<h2>Crear tu PIN</h2>
    <p>La app te lo va a pedir al abrirla en este teléfono y cuando la dejes 5 minutos sin usar. Es solo para este teléfono.</p>
    <form id="f-pin-nuevo">
      <label>PIN de 6 números <input name="pin" type="password" inputmode="numeric" autocomplete="off" pattern="[0-9]{6}" maxlength="6" required></label>
      <label>Repetí el PIN <input name="pin2" type="password" inputmode="numeric" autocomplete="off" pattern="[0-9]{6}" maxlength="6" required></label>
      <p class="pista">No uses números iguales (111111) ni seguidos (123456). Si fallás 5 veces, se cierra la sesión.</p>
      <div><button type="submit">Guardar el PIN</button></div></form>`;
  $("#f-pin-nuevo").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const pin = String(fd.get("pin") ?? ""), pin2 = String(fd.get("pin2") ?? "");
    if (!/^\d{6}$/.test(pin)) return aviso("El PIN tiene que tener 6 números.", "error");
    if (pin !== pin2) return aviso("Los dos PIN no coinciden. Escribilos de nuevo.", "error");
    if (pinDebil(pin)) return aviso("Ese PIN es muy fácil de adivinar. Elegí otro.", "error");
    const b = e.target.querySelector("button");
    b.disabled = true;
    const sal = crypto.getRandomValues(new Uint8Array(16));
    const d = await derivarPin(pin, sal, PIN_ITER);
    guardarPin({ v: 1, uid, sal: b64(sal), iter: PIN_ITER, d: b64(d), fallos: 0 });
    aviso("PIN guardado en este teléfono.");
    desbloquear(true);
  });
}
function mostrarCandado() {
  BLOQUEADA = true;
  pararPresencia();
  cerrarCajon(false);
  let c = $("#candado");
  if (!c) {
    c = document.createElement("div");
    c.id = "candado";
    c.setAttribute("role", "dialog");
    c.setAttribute("aria-modal", "true");
    c.setAttribute("aria-label", "App bloqueada");
    document.body.appendChild(c);
  }
  for (const s of ["header", "#cajon", "#aviso", "main", "footer"]) {
    const el = $(s);
    if (el) {
      el.setAttribute("inert", "");
      el.setAttribute("aria-hidden", "true");
    }
  }
  const r = leerPin();
  const quedan = PIN_INTENTOS - (r?.fallos ?? 0);
  c.innerHTML = `<div class="candado-caja"><h2>Libro Diario</h2><p>Escribí tu PIN para seguir.</p>
    <form id="f-pin"><label>PIN <input name="pin" type="password" inputmode="numeric" autocomplete="off" pattern="[0-9]{6}" maxlength="6" required></label>
      <p id="pin-aviso" class="pista" role="status">${quedan < PIN_INTENTOS ? `Te quedan ${quedan} intentos.` : ""}</p>
      <div><button type="submit">Entrar</button></div></form>
    <button type="button" id="pin-olvido" class="secundario">Olvidé mi PIN</button></div>`;
  c.hidden = false;
  c.querySelector("input")?.focus();
  c.querySelector("#pin-olvido").addEventListener("click", () => cerrarSesionLocal("Sesión cerrada. Ingresá con tu correo, contraseña y código, y creá un PIN nuevo."));
  c.querySelector("#f-pin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button");
    const pin = String(new FormData(e.target).get("pin") ?? "");
    const reg = leerPin();
    const uid = await sesionUid();
    if (!reg || !uid || reg.uid !== uid) return cerrarSesionLocal("La sesión de este teléfono se cerró. Ingresá de nuevo.");
    b.disabled = true;
    const d = b64(await derivarPin(pin, deB64(reg.sal), reg.iter));
    b.disabled = false;
    if (/^\d{6}$/.test(pin) && d === reg.d) {
      guardarPin({ ...reg, fallos: 0 });
      return desbloquear(false);
    }
    const fallos = (reg.fallos ?? 0) + 1;
    if (fallos >= PIN_INTENTOS) return cerrarSesionLocal("Pusiste mal el PIN 5 veces y se cerró la sesión. Ingresá con tu correo, contraseña y código.");
    guardarPin({ ...reg, fallos });
    e.target.reset();
    $("#pin-aviso").textContent = `PIN incorrecto. Te quedan ${PIN_INTENTOS - fallos} intentos.`;
    e.target.querySelector("input")?.focus();
  });
}
function ocultarCandado() {
  BLOQUEADA = false;
  const c = $("#candado");
  if (c) {
    c.hidden = true;
    c.innerHTML = "";
  }
  for (const s of ["header", "#cajon", "#aviso", "main", "footer"]) {
    const el = $(s);
    if (el) {
      el.removeAttribute("inert");
      el.removeAttribute("aria-hidden");
    }
  }
}
function desbloquear(primera) {
  const yaAdentro = !$("#menu").hidden;
  ocultarCandado();
  ULTIMO_USO = Date.now();
  iniciarCandado();
  if (primera || !yaAdentro) entrar();
  else iniciarPresencia();
}
function usoApp() {
  if (!BLOQUEADA) ULTIMO_USO = Date.now();
}
function revisarInactividad() {
  if (BLOQUEADA || !leerPin()) return;
  if (Date.now() - ULTIMO_USO >= PIN_INACTIVO_MS) mostrarCandado();
}
function alCambiarVista() {
  if (document.visibilityState === "hidden") return;
  revisarInactividad();
}
function iniciarCandado() {
  if (VIGIA) return;
  for (const t of ["pointerdown", "keydown", "touchstart", "wheel"]) document.addEventListener(t, usoApp, { passive: true, capture: true });
  document.addEventListener("visibilitychange", alCambiarVista);
  window.addEventListener("pageshow", alCambiarVista);
  VIGIA = setInterval(revisarInactividad, 15e3);
}
function pararCandado() {
  if (VIGIA) clearInterval(VIGIA);
  VIGIA = null;
  for (const t of ["pointerdown", "keydown", "touchstart", "wheel"]) document.removeEventListener(t, usoApp, { capture: true });
  document.removeEventListener("visibilitychange", alCambiarVista);
  window.removeEventListener("pageshow", alCambiarVista);
}
const ESTADO_LINEA_ARQUEO = {
  cuadra: ["Cuadra", ""],
  ajustada: ["Ajustada", "verde"],
  pedido: ["Ajuste pedido", "ambar"],
  sin_pedir: ["Sin ajustar", "rojo"],
  sin_ajuste: ["Quedó sin ajustar", "gris"]
};
const ESTADO_AJUSTE = { por_confirmar: "Por confirmar", confirmado: "Confirmado", vencido: "Vencido", sin_valor: "Ya no vale" };
const textoDif = (d) => {
  const v = Number(d);
  return v === 0 ? "0" : `${v < 0 ? "Faltan" : "Sobran"} ${fmt(Math.abs(v))}`;
};
const claseDif = (d) => Number(d) < 0 ? "t-rojo" : Number(d) > 0 ? "t-ambar" : "";
const hora = (ts) => ts ? new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", hour: "2-digit", minute: "2-digit" }).format(new Date(ts)) : "";
const venceEn = (seg) => {
  const h = Math.floor(Number(seg) / 3600);
  return h >= 1 ? `vence en ${h} ${h === 1 ? "hora" : "horas"}` : "vence en menos de una hora";
};
const CMD_CONFIRMAR_AJUSTE = {
  clave: (sol) => `libro-diario:confirmar-ajuste:${sol}`,
  tomar(sol) {
    let c = null;
    try {
      c = localStorage.getItem(this.clave(sol));
    } catch {
    }
    if (!c) {
      c = crypto.randomUUID();
      try {
        localStorage.setItem(this.clave(sol), c);
      } catch {
      }
    }
    return c;
  },
  borrar(sol) {
    try {
      localStorage.removeItem(this.clave(sol));
    } catch {
    }
  }
};
async function vistaArqueo(resultado = null) {
  await cargarNombres();
  const p = await leer(sb.rpc("permisos_arqueo"));
  if (!p.contar) {
    contenido.innerHTML = `<h2>Arqueo de caja</h2><p class="pista" id="a-solo">El arqueo lo hacen el Supervisor y el Administrador.</p>`;
    return;
  }
  const [ajustes, arqs] = await Promise.all([leer(sb.rpc("ajustes_arqueo_lista")), leer(sb.rpc("arqueos_negocio", { p_dias: 30 }))]);
  const porConfirmar = ajustes.filter((a) => a.estado === "por_confirmar");
  const resueltos = ajustes.filter((a) => a.estado !== "por_confirmar").slice(0, 10);
  const fila = (a) => `<div class="ajuste" data-sol="${esc(a.solicitud_id)}">
      <p><strong>${esc(a.cuenta)}: ${a.sentido === "faltante" ? "faltan" : "sobran"} ${fmt(a.monto)}</strong></p>
      <p class="pista">Contado a las ${esc(hora(a.hora_conteo))} · pedido por ${esc(a.es_mio ? "vos" : nombreDe(a.pedido_por_correo) ?? "-")} · ${esc(venceEn(a.segundos_restantes))}</p>
      <p>${esc(a.descripcion ?? "")}</p>
      ${a.puede_confirmar ? `<p class="botones"><button type="button" data-confirmar="${esc(a.solicitud_id)}">Confirmar el ajuste</button></p>` : a.motivo ? `<p class="pista">${esc(a.motivo)}</p>` : ""}</div>`;
  const lineaArqueo = (q, l) => {
    const [txt, color] = ESTADO_LINEA_ARQUEO[l.estado] ?? [l.estado, ""];
    const puedePedir = l.estado === "sin_pedir" && p.pedir;
    return `<tr><td>${esc(l.nombre)}</td><td class="n">${fmt(l.saldo_declarado)}</td><td class="n">${fmt(l.saldo_esperado)}</td>
      <td class="n ${claseDif(l.diferencia)}">${esc(textoDif(l.diferencia))}</td>
      <td><span class="${color ? `t-${color}` : ""}">${esc(txt)}</span>${l.motivo ? `<br><span class="pista">${esc(l.motivo)}</span>` : ""}
        ${Number(l.movimientos_posteriores) > 0 ? `<br><span class="pista t-ambar">Hubo ${fmt(l.movimientos_posteriores)} movimientos entre el conteo y el guardado.</span>` : ""}
        ${puedePedir ? `<br><button type="button" class="secundario" data-pedir="${esc(q.arqueo_id)}|${esc(l.instrumento_id)}">Pedir ajuste</button>` : ""}</td></tr>`;
  };
  contenido.innerHTML = `<h2>Arqueo de caja</h2>
    <p class="pista">Contá la plata de todas las cuentas (caja, bancos y billeteras) y escribí lo que hay. El saldo del sistema aparece recién al guardar.</p>
    <div id="a-resultado">${resultado ?? ""}</div>
    <p class="botones"><button type="button" id="a-empezar">Empezar a contar</button></p>
    <div id="a-conteo"></div>
    ${porConfirmar.length ? `<h3>Ajustes por confirmar</h3><div id="a-por-confirmar">${porConfirmar.map(fila).join("")}</div>` : ""}
    <div id="a-pedir"></div>
    <h3>Arqueos de los últimos 30 días</h3>
    ${arqs.length ? arqs.map((q) => `<section class="arqueo" data-arq="${esc(q.arqueo_id)}">
      <p class="pista">${esc(fechaCorta(q.fecha))} a las ${esc(hora(q.hora_conteo))} · contó ${esc(q.es_mio ? "vos" : nombreDe(q.registrado_por_correo) ?? "-")}${Number(q.numero_del_dia) > 1 ? ` · ${esc(q.numero_del_dia)}.º arqueo del día` : ""}</p>
      <table><thead><tr><th>Cuenta</th><th class="n">Contado</th><th class="n">Sistema</th><th class="n">Diferencia</th><th></th></tr></thead>
      <tbody>${(q.lineas ?? []).map((l) => lineaArqueo(q, l)).join("")}</tbody></table></section>`).join("") : `<p class="pista" id="a-sin-arqueos">Todavía no hay arqueos.</p>`}
    ${resueltos.length ? `<h3>Ajustes pedidos</h3><table id="a-resueltos"><thead><tr><th>Cuenta</th><th class="n">Monto</th><th>Estado</th></tr></thead><tbody>
      ${resueltos.map((a) => `<tr><td>${esc(a.cuenta)}<br><span class="pista">${esc(a.descripcion ?? "")}</span></td>
        <td class="n">${a.sentido === "faltante" ? "-" : "+"}${fmt(a.monto)}</td>
        <td>${esc(ESTADO_AJUSTE[a.estado] ?? a.estado)}${a.estado === "confirmado" && a.resuelto_por_correo ? `<br><span class="pista">por ${esc(nombreDe(a.resuelto_por_correo))}</span>` : ""}
          ${a.estado !== "confirmado" && a.motivo ? `<br><span class="pista">${esc(a.motivo)}</span>` : ""}</td></tr>`).join("")}</tbody></table>` : ""}
    <p class="pista">Un arqueo no se borra. Una diferencia se ajusta en dos pasos: el Supervisor o el Administrador la pide con la explicación, y otro Administrador la confirma${Number(p.administradores_activos) < 2 ? " (hoy hay un solo Administrador activo, así que todavía no se puede confirmar ninguna)" : ""}. Desde que empezás a contar hasta que se confirma, no muevas plata en esa cuenta: un movimiento en el medio deja la diferencia sin poder ajustarse y hay que contar de nuevo.</p>`;
  $("#a-empezar").addEventListener("click", () => {
    aviso("");
    empezarConteo().catch((err) => aviso(err.message, "error"));
  });
  contenido.querySelectorAll("button[data-pedir]").forEach((b) => b.addEventListener("click", () => {
    aviso("");
    const [arq, inst] = b.dataset.pedir.split("|");
    const q = arqs.find((x) => x.arqueo_id === arq);
    abrirPedidoAjuste(q, (q?.lineas ?? []).find((l) => l.instrumento_id === inst), Number(p.administradores_activos));
  }));
  contenido.querySelectorAll("button[data-confirmar]").forEach((b) => b.addEventListener("click", () => {
    aviso("");
    confirmarAjusteArqueo(porConfirmar.find((a) => a.solicitud_id === b.dataset.confirmar), b).catch((err) => aviso(err.message, "error"));
  }));
}
async function empezarConteo() {
  $("#a-empezar").disabled = true;
  let ini;
  try {
    ini = await comando("arqueo_empezar", crypto.randomUUID(), {});
  } finally {
    $("#a-empezar").disabled = false;
  }
  const cuentas = Array.isArray(ini?.cuentas) ? ini.cuentas : [];
  if (!cuentas.length) throw new Error("El negocio no tiene cuentas activas para contar.");
  const empezado = ini.empezado_en;
  $("#a-empezar").hidden = true;
  $("#a-conteo").innerHTML = `<form id="f-arqueo" class="formulario">
      <p class="pista">Empezaste a contar a las ${esc(hora(empezado))}. Escribí lo que hay en cada cuenta, en guaraníes.</p>
      ${cuentas.map((c) => `<label>${esc(c.nombre)}${c.tipo ? ` <span class="pista">(${esc(TIPO_CUENTA[c.tipo] ?? c.tipo)})</span>` : ""}
        <input name="c-${esc(c.instrumento_id)}" inputmode="numeric" required autocomplete="off"></label>`).join("")}
      <p class="botones"><button type="submit">Guardar el arqueo</button> <button type="button" class="secundario" id="a-cancelar">Cancelar</button></p></form>`;
  $("#a-cancelar").addEventListener("click", () => {
    $("#a-conteo").innerHTML = "";
    $("#a-empezar").hidden = false;
    aviso("");
  });
  formulario($("#f-arqueo"), "arqueo_registrar", (fd) => ({
    inicio_id: ini.inicio_id,
    cuentas: cuentas.map((c) => {
      const t = String(fd.get(`c-${c.instrumento_id}`) ?? "").trim();
      if (!t) throw new Error(`Escribí lo que contaste en ${c.nombre}. Si no hay nada, poné 0.`);
      const v = t === "0" ? 0 : montoDe(t);
      return { instrumento_id: c.instrumento_id, contado: v };
    })
  }), (r) => vistaArqueo(htmlResultadoArqueo(r)), (d) => revisarAntes({
    titulo: "Guardar el arqueo",
    filas: d.cuentas.map((x) => [cuentas.find((c) => c.instrumento_id === x.instrumento_id)?.nombre ?? "Cuenta", fmt(x.contado)]),
    alertas: [["El arqueo no se borra. Al guardar vas a ver el saldo del sistema y la diferencia de cada cuenta.", "ambar"]],
    confirmar: "Guardar el arqueo"
  }));
}
function htmlResultadoArqueo(r) {
  const lineas = Array.isArray(r?.lineas) ? r.lineas : [];
  const conDif = lineas.filter((l) => Number(l.diferencia) !== 0);
  return `<div class="alerta ${conDif.length ? "a-ambar" : "a-verde"}" id="a-guardado"><strong>${conDif.length ? `Arqueo guardado: ${conDif.length === 1 ? "una cuenta no coincide" : `${conDif.length} cuentas no coinciden`} con el sistema` : "Arqueo guardado: todo coincide con el sistema"}</strong>
    <table><thead><tr><th>Cuenta</th><th class="n">Contado</th><th class="n">Sistema</th><th class="n">Diferencia</th></tr></thead><tbody>
    ${lineas.map((l) => `<tr><td>${esc(l.nombre)}</td><td class="n">${fmt(l.saldo_declarado)}</td><td class="n">${fmt(l.saldo_esperado)}</td>
      <td class="n ${claseDif(l.diferencia)}">${esc(textoDif(l.diferencia))}</td></tr>`).join("")}</tbody></table>
    ${lineas.some((l) => Number(l.movimientos_posteriores) > 0) ? `<p class="t-ambar">Hubo movimientos entre que empezaste a contar y el guardado: esa diferencia no es confiable. Contá de nuevo.</p>` : conDif.length ? `<p>Para ajustar una diferencia, tocá Pedir ajuste en la lista de abajo y escribí qué pasó.</p>` : ""}</div>`;
}
function abrirPedidoAjuste(q, l, administradores = 2) {
  if (!q || !l) return;
  const lugar = $("#a-pedir");
  lugar.innerHTML = `<h3>Pedir el ajuste</h3><form id="f-pedir-ajuste" class="formulario">
      <div class="datos"><span>Cuenta</span><span>${esc(l.nombre)}</span><span>Diferencia</span><span class="${claseDif(l.diferencia)}">${esc(textoDif(l.diferencia))}</span>
        <span>Contado</span><span>${esc(fechaCorta(q.fecha))} a las ${esc(hora(q.hora_conteo))}</span></div>
      <label>Qué pasó (10 letras como mínimo)<textarea name="descripcion" required maxlength="300" placeholder="por ejemplo: no aparece el vuelto de un cobro de la mañana"></textarea></label>
      <p class="botones"><button type="submit">Pedir el ajuste</button> <button type="button" class="secundario" id="a-pedir-cancelar">Cancelar</button></p></form>`;
  $("#a-pedir-cancelar").addEventListener("click", () => {
    lugar.innerHTML = "";
    aviso("");
  });
  formulario(
    $("#f-pedir-ajuste"),
    "arqueo_ajuste_pedir",
    (fd) => {
      const descripcion = String(fd.get("descripcion") ?? "").trim();
      if (descripcion.length < 10) throw new Error("Escribí qué pasó con la diferencia (10 letras como mínimo).");
      return { arqueo_id: q.arqueo_id, instrumento_id: l.instrumento_id, descripcion };
    },
    () => vistaArqueo(`<div class="alerta a-verde" id="a-pedido"><strong>Ajuste pedido.</strong> Lo tiene que confirmar otro Administrador antes de 72 horas. Hasta entonces el libro no cambia.${administradores < 2 ? " Hoy hay un solo Administrador activo: nadie lo puede confirmar, así que este pedido va a vencer sin cambiar el libro." : ""}</div>`),
    (d) => revisarAntes({
      titulo: "Pedir el ajuste",
      filas: [["Cuenta", l.nombre], ["Diferencia", textoDif(l.diferencia), Number(l.diferencia) < 0 ? "rojo" : "ambar"], ["Qué pasó", d.descripcion]],
      alertas: [["El pedido no se borra. El libro cambia recién cuando otro Administrador lo confirma.", "ambar"]],
      confirmar: "Pedir el ajuste"
    })
  );
  lugar.scrollIntoView({ block: "nearest" });
}
async function confirmarAjusteArqueo(a, boton) {
  if (!a) return;
  const faltante = a.sentido === "faltante";
  const si = await revisarAntes({
    titulo: "Confirmar el ajuste del arqueo",
    filas: [
      ["Cuenta", a.cuenta],
      [faltante ? "Faltante" : "Sobrante", fmt(a.monto), faltante ? "rojo" : "ambar"],
      ["Pedido por", nombreDe(a.pedido_por_correo) ?? "-"],
      ["Qué pasó", a.descripcion ?? ""],
      ["Contado", `a las ${hora(a.hora_conteo)}`]
    ],
    alertas: [[faltante ? `Al confirmar, ${a.cuenta} baja ${fmt(a.monto)} en el libro, como faltante de caja. No se deshace.` : `Al confirmar, ${a.cuenta} sube ${fmt(a.monto)} en el libro, como sobrante de caja. No se deshace.`, faltante ? "rojo" : "ambar"]],
    confirmar: "Confirmar el ajuste"
  });
  if (!si) return;
  boton.disabled = true;
  try {
    let r;
    try {
      r = await comando("arqueo_ajuste_confirmar", CMD_CONFIRMAR_AJUSTE.tomar(a.solicitud_id), { solicitud_id: a.solicitud_id });
    } catch (err) {
      const hecho = (await leer(sb.rpc("ajustes_arqueo_lista")).catch(() => [])).find((x) => x.solicitud_id === a.solicitud_id && x.estado === "confirmado");
      if (!hecho) throw err;
      CMD_CONFIRMAR_AJUSTE.borrar(a.solicitud_id);
      aviso("");
      await vistaArqueo(`<div class="alerta a-verde" id="a-confirmado"><strong>Este ajuste ya está confirmado.</strong> ${esc(hecho.cuenta)}: ${hecho.sentido === "faltante" ? "bajó" : "subió"} ${fmt(hecho.monto)} en el libro${hecho.resuelto_por_correo ? `, confirmado por ${esc(nombreDe(hecho.resuelto_por_correo))}` : ""}${hecho.resuelto_en ? ` el ${esc(fechaCorta(hecho.resuelto_en))} a las ${esc(hora(hecho.resuelto_en))}` : ""}.</div>`);
      return;
    }
    CMD_CONFIRMAR_AJUSTE.borrar(a.solicitud_id);
    aviso("Listo.");
    await vistaArqueo(`<div class="alerta a-verde" id="a-confirmado"><strong>Ajuste confirmado.</strong> ${esc(r.cuenta)}: ${r.sentido === "faltante" ? "bajó" : "subió"} ${fmt(r.monto)} en el libro.${r.saldo_cuenta == null ? "" : ` Ahora tiene ${fmt(r.saldo_cuenta)}.`}</div>`);
  } finally {
    boton.disabled = false;
  }
}
function avisoDiagnostico(d) {
  if (!d || !d.rojo && !d.sin_noche) return "";
  const titulos = Array.isArray(d.ultima?.titulos) ? d.ultima.titulos : [];
  const texto = d.rojo ? `El chequeo del dinero encontró ${titulos.length === 1 ? "algo que no cierra" : `${titulos.length} cosas que no cierran`}: ${esc(titulos.join(", "))}.` : d.ultima_noche ? `El chequeo de la noche no corre desde el ${esc(fechaHora(d.ultima_noche))}.` : "El chequeo de la noche todavía no corrió.";
  return `<div class="alerta a-rojo diag-aviso" id="i-diag"><span>${texto}</span>
    <button type="button" class="secundario" id="i-ver-diag">Ver diagnóstico</button></div>`;
}
const DIAG_EJEMPLO = (e) => Object.entries(e ?? {}).filter(([k]) => !/_id$/.test(k)).map(([k, v]) => `${esc(k)}: ${esc(typeof v === "number" ? fmt(v) : typeof v === "object" ? JSON.stringify(v) : v)}`).join(" · ");
function filasChequeos(lista) {
  return `<ul class="diag-lista">${lista.map((c) => `<li class="${c.ok ? "diag-ok" : "diag-mal"}">
      <span class="diag-punto" aria-hidden="true">${c.ok ? "●" : "●"}</span>
      <div><strong>${esc(c.titulo)}</strong> <span class="${c.ok ? "t-verde" : "t-rojo"}">${c.ok ? "Bien" : "Revisar"}</span>
        <span class="pista">${esc(c.detalle ?? "")}</span>
        ${!c.ok && Array.isArray(c.ejemplos) && c.ejemplos.length ? `<details><summary>Ver ${c.ejemplos.length === 1 ? "el caso" : `${c.ejemplos.length} casos`}</summary>
          <ul class="diag-casos">${c.ejemplos.map((e) => `<li>${DIAG_EJEMPLO(e)}</li>`).join("")}</ul></details>` : ""}</div></li>`).join("")}</ul>`;
}
const numVersion = (v) => String(v ?? "0").split(".").map((x) => Number(x) || 0);
export function versionVieja(app, minima) {
  const a = numVersion(app), m = numVersion(minima);
  for (let i = 0; i < Math.max(a.length, m.length); i++) {
    if ((a[i] ?? 0) !== (m[i] ?? 0)) return (a[i] ?? 0) < (m[i] ?? 0);
  }
  return false;
}
async function vistaDiagnostico() {
  contenido.innerHTML = `<h2>Diagnóstico</h2><p class="pista">Revisando…</p>`;
  const t0 = performance.now();
  let b = null, errBasico = null;
  try {
    b = await leer(sb.rpc("diagnostico_basico"));
  } catch (err) {
    errBasico = err.message;
  }
  const ms = Math.round(performance.now() - t0);
  const { data: ses } = await sb.auth.getSession();
  const correo = ses?.session?.user?.email ?? b?.usuario ?? "";
  const minima = b?.version?.web_minima;
  const vieja = minima ? versionVieja(VERSION_APP, minima) : false;
  const esAdm = b?.rol === "administrador";
  const fila = (ok, t, v) => `<tr><td><span class="${ok ? "t-verde" : "t-rojo"}" aria-hidden="true">●</span> ${t}</td><td>${v}</td></tr>`;
  contenido.innerHTML = `<h2>Diagnóstico</h2>
    <h3>Básico</h3>
    <table class="diag-basico"><tbody>
      ${fila(!errBasico, "Conexión con la base", errBasico ? esc(errBasico) : `Responde (${fmt(ms)} ms)`)}
      ${fila(!errBasico && !vieja, "Versión de la pantalla", `${esc(VERSION_APP)}${minima ? ` (la base pide ${esc(minima)} o más)` : ""}${vieja ? ". Cerrá y abrí la app para que se actualice." : ""}`)}
      ${fila(Boolean(b?.rol), "Usuario", `${esc(b?.nombre || correo || "-")}${b?.nombre && correo ? ` (${esc(correo)})` : ""}`)}
      ${fila(Boolean(b?.rol), "Rol", esc(NOMBRE_ROL[b?.rol] ?? b?.rol ?? "Sin rol"))}
      ${b?.negocio ? fila(true, "Negocio", esc(b.negocio)) : ""}
    </tbody></table>
    <h3>Chequeo del dinero</h3>
    <div id="diag-dinero">${esAdm ? `<p class="pista">Leyendo el último chequeo…</p>` : `<p class="pista">Lo ve y lo corre el Administrador. Si algo no cierra, le aparece un aviso en su Inicio.</p>`}</div>`;
  if (!esAdm) return;
  const pintar = (c, titulo) => {
    const lista = Array.isArray(c?.chequeos) ? c.chequeos : [];
    $("#diag-dinero").innerHTML = `${c ? `<p class="${Number(c.rojos) ? "alerta a-rojo" : "alerta a-verde"}">${Number(c.rojos) ? `${Number(c.rojos) === 1 ? "Un punto para revisar" : `${Number(c.rojos)} puntos para revisar`}` : "Todo cierra"}. ${esc(titulo)}: ${esc(fechaHora(c.termino))}${c.origen === "noche" ? " (el de la noche)" : ""}.</p>
      ${filasChequeos(lista)}` : `<p class="pista">Todavía no hay ningún chequeo guardado.</p>`}
      <p class="botones"><button type="button" id="diag-correr">Revisar ahora</button></p>
      <p class="pista">Solo lee: no cambia nada. La base lo corre sola cada noche a las 3 de la mañana.</p>`;
    $("#diag-correr").addEventListener("click", async (e) => {
      const boton = e.currentTarget;
      boton.disabled = true;
      boton.textContent = "Revisando…";
      try {
        pintar(await leer(sb.rpc("diagnostico_correr")), "Revisado ahora");
      } catch (err) {
        aviso(err.message, "error");
        boton.disabled = false;
        boton.textContent = "Revisar ahora";
      }
    });
  };
  try {
    pintar(await leer(sb.rpc("diagnostico_ultima")), "Último chequeo");
  } catch (err) {
    $("#diag-dinero").innerHTML = `<p class="alerta a-rojo">${esc(err.message)}</p>`;
  }
}
const VISTAS = { excel: vistaExcel, retiros: vistaRetiros, usuarios: vistaUsuarios, ajustes_mora: vistaAjustesMora, lo_cobrado: vistaLoCobrado, inicio: vistaInicio, cobros: vistaCobros, prestamos: vistaPrestamos, clientes: vistaClientes, caja: vistaCaja, copia: vistaCopia };
function marcarMenu(nombre) {
  document.querySelectorAll("#menu button[data-vista]").forEach((b) => b.classList.toggle("activo", b.dataset.vista === nombre));
}
async function mostrar(nombre) {
  marcarMenu(nombre);
  try {
    await VISTAS[nombre]();
  } catch (err) {
    aviso(err.message, "error");
  }
}
function entrar() {
  $("#menu").hidden = false;
  $("#salir").hidden = false;
  $("#abrir-menu").hidden = false;
  iniciarPresencia();
  mostrar("inicio");
}
document.querySelectorAll("#menu button[data-vista]").forEach((b) => b.addEventListener("click", () => {
  aviso("");
  mostrar(b.dataset.vista);
}));
const ACCIONES_MENU = {
  cobros: () => mostrar("cobros"),
  prestamos: () => mostrar("prestamos"),
  clientes: () => mostrar("clientes"),
  caja: () => mostrar("caja"),
  copia: () => mostrar("copia"),
  solicitud: () => {
    marcarMenu("prestamos");
    return vistaSolicitud();
  },
  alta: () => {
    marcarMenu("clientes");
    return vistaAltaCliente();
  },
  "i-resumen": () => {
    marcarMenu("inicio");
    return vistaResumenNegocio();
  },
  // resumen del negocio
  "i-cobrado": () => {
    marcarMenu("inicio");
    return vistaLoCobrado();
  },
  "i-mora": () => {
    marcarMenu("inicio");
    return vistaAjustesMora();
  },
  "i-gastos": () => {
    marcarMenu("inicio");
    return vistaGastos();
  },
  "i-arqueo": () => {
    marcarMenu("inicio");
    return vistaArqueo();
  },
  "i-visitas": () => {
    marcarMenu("inicio");
    return vistaVisitas();
  },
  "i-retiros": () => {
    marcarMenu("inicio");
    return vistaRetiros();
  },
  // v0.45
  "i-usuarios": () => {
    marcarMenu("inicio");
    return vistaUsuarios();
  },
  // v0.45
  "i-excel": () => {
    marcarMenu("inicio");
    return vistaExcel();
  },
  "i-comprobantes": () => {
    marcarMenu("inicio");
    return vistaComprobantes();
  },
  "i-cedulas": () => {
    marcarMenu("inicio");
    return vistaCedulas();
  },
  // v0.56
  "i-diagnostico": () => {
    marcarMenu("inicio");
    return vistaDiagnostico();
  }
  // v0.59
};
function abrirCajon() {
  $("#cajon").hidden = false;
  $("#abrir-menu").setAttribute("aria-expanded", "true");
  $("#version-menu").textContent = `Versión ${VERSION_APP}`;
  $("#cajon .cajon-grupos button")?.focus();
}
function cerrarCajon(devolverFoco = true) {
  if ($("#cajon").hidden) return;
  $("#cajon").hidden = true;
  $("#abrir-menu").setAttribute("aria-expanded", "false");
  if (devolverFoco && !$("#abrir-menu").hidden) $("#abrir-menu").focus();
}
$("#abrir-menu").addEventListener("click", abrirCajon);
$("#cajon").addEventListener("click", (e) => {
  if (e.target.closest("[data-cerrar]")) return cerrarCajon();
  const b = e.target.closest(".cajon-grupos button");
  if (!b) return;
  const accion = ACCIONES_MENU[b.dataset.ir ?? b.id];
  if (!accion) return;
  cerrarCajon(false);
  aviso("");
  Promise.resolve().then(accion).catch((err) => aviso(err.message, "error"));
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") cerrarCajon();
});
$("#salir").addEventListener("click", async () => {
  const b = $("#salir");
  b.disabled = true;
  pararPresencia();
  const { error } = await sb.auth.signOut();
  b.disabled = false;
  if (error) return aviso("No se pudo cerrar la sesión. Probá de nuevo.", "error");
  pararCandado();
  borrarPin();
  aviso("Sesión cerrada en este teléfono.");
  vistaIngreso();
});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {
});
const { data: inicio } = await sb.auth.getSession();
if (inicio.session) {
  if (VIENE_DE_INVITACION) vistaElegirClave();
  else segundoFactor();
} else {
  borrarPin();
  vistaIngreso();
}

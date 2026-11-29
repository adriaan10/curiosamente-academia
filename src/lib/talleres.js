// TALLERES: fechas (tramos "de tal día a tal día"), meses, concepto del recibo,
// calendario y precios. Sin DOM ni Supabase (se prueba con `npm test`).
//
// Las fechas son textos 'YYYY-MM-DD'. Un TRAMO es { desde, hasta } (los dos
// incluidos); cada apuntado tiene uno o varios. Las SEMANAS (el lunes de cada
// una) salen de los tramos y sirven para contarlas y para filtrar.
import { MESES } from './util.js';
import { lunesDe, sumarDias, diaLocal } from './movimientos.js';

const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const partes = (iso) => String(iso).split('-').map(Number);
const diaDeLaSemana = (iso) => { // 1 = lunes … 7 = domingo
  const [a, m, d] = partes(iso);
  return ((new Date(a, m - 1, d).getDay() + 6) % 7) + 1;
};
export const esFinDeSemana = (iso) => diaDeLaSemana(iso) > 5;

// Ordenados, y los que se pisan o van seguidos (acaba un día y empieza el
// siguiente) se funden en uno.
export function normalizarTramos(tramos) {
  const limpios = (tramos || [])
    .filter(t => t && t.desde && t.hasta)
    .map(t => (t.desde <= t.hasta ? { desde: t.desde, hasta: t.hasta } : { desde: t.hasta, hasta: t.desde }))
    .sort((a, b) => a.desde.localeCompare(b.desde));
  const salida = [];
  for (const t of limpios) {
    const ultimo = salida[salida.length - 1];
    if (ultimo && t.desde <= sumarDias(ultimo.hasta, 1)) {
      if (t.hasta > ultimo.hasta) ultimo.hasta = t.hasta;
    } else salida.push({ ...t });
  }
  return salida;
}

export const anadirTramo = (tramos, a, b) => normalizarTramos([...(tramos || []), { desde: a, hasta: b }]);
export const diaEnTramos = (tramos, dia) => (tramos || []).some(t => dia >= t.desde && dia <= t.hasta);
// Quita ENTERO el tramo que contiene ese día.
export const quitarTramoCon = (tramos, dia) => (tramos || []).filter(t => !(dia >= t.desde && dia <= t.hasta));

export function diasDeTramos(tramos) {
  const dias = [];
  for (const t of normalizarTramos(tramos)) {
    // (tope de un año por si llegara un tramo disparatado)
    for (let d = t.desde, i = 0; d <= t.hasta && i < 370; d = sumarDias(d, 1), i++) dias.push(d);
  }
  return dias;
}
// Los días que "cuentan": de lunes a viernes; si solo hay fin de semana (un
// taller de sábados), todos los marcados.
function diasQueCuentan(tramos) {
  const todos = diasDeTramos(tramos);
  const lectivos = todos.filter(d => !esFinDeSemana(d));
  return lectivos.length ? lectivos : todos;
}

export function semanasDeTramos(tramos) {
  return [...new Set(diasQueCuentan(tramos).map(lunesDe))].sort();
}

// "diciembre", "diciembre-enero", "octubre-diciembre"; si entre medias hay
// meses sin taller, "diciembre y febrero".
export function mesesDeTramos(tramos) {
  const claves = new Set(diasQueCuentan(tramos).map(d => { const [a, m] = partes(d); return a * 12 + (m - 1); }));
  const orden = [...claves].sort((a, b) => a - b);
  const nombre = (k) => MESES[k % 12].toLowerCase();
  if (orden.length <= 1) return orden.length ? nombre(orden[0]) : '';
  const seguidos = orden.every((k, i) => i === 0 || k === orden[i - 1] + 1);
  if (seguidos) return `${nombre(orden[0])}-${nombre(orden[orden.length - 1])}`;
  const nombres = orden.map(nombre);
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

// "7 dic" · "7 – 11 dic" · "28 dic – 1 ene"
export function etiquetaTramo({ desde, hasta }) {
  const [, m1, d1] = partes(desde);
  const [, m2, d2] = partes(hasta);
  if (desde === hasta) return `${d1} ${MES_CORTO[m1 - 1]}`;
  return m1 === m2 ? `${d1} – ${d2} ${MES_CORTO[m2 - 1]}` : `${d1} ${MES_CORTO[m1 - 1]} – ${d2} ${MES_CORTO[m2 - 1]}`;
}
export const textoTramos = (tramos) => normalizarTramos(tramos).map(etiquetaTramo).join(' · ');
// La semana (para el filtro por semana), de lunes a viernes.
export const etiquetaSemana = (lunes) => etiquetaTramo({ desde: lunes, hasta: sumarDias(lunes, 4) });

export function textoSemanas(n) {
  return `${n} semana${n === 1 ? '' : 's'}`;
}

// "Taller Navidad" tanto si el taller se llama "Navidad" como "Taller Navidad".
export function nombreDeTaller(nombre) {
  const n = String(nombre || '').trim();
  return /^taller(es)?\b/i.test(n) ? n : `Taller ${n}`;
}

// El concepto del recibo: "Taller Navidad diciembre-enero (1 semana)"
export function conceptoTaller(nombreTaller, tramos) {
  return `${nombreDeTaller(nombreTaller)} ${mesesDeTramos(tramos)} (${textoSemanas(semanasDeTramos(tramos).length)})`;
}

// Lo que va en el hueco {{2}} de las plantillas de WhatsApp YA APROBADAS, según
// cómo está escrita cada una:
//   recibo (enviar_recibo):  "Aquí tienes el recibo del mes de {{2}} de Curiosamente"
//   pago   (recibo_pagado):  "Hemos recibido tu pago correspondiente de {{2}}"
//   parcial (pagado_parcial): "Hemos recibido tu pago parcial de {{2}} … Te quedan {{3}}€ pendientes de este mes"
export function datoWhatsAppTaller(tipo, nombreTaller, tramos) {
  if (tipo !== 'recibo') return conceptoTaller(nombreTaller, tramos);
  return `${mesesDeTramos(tramos)} (${nombreDeTaller(nombreTaller)}, ${textoSemanas(semanasDeTramos(tramos).length)})`;
}

// La primera frase de cada plantilla, para enseñar antes de enviar cómo se va a leer.
export function fraseWhatsAppTaller(tipo, nombre, dato, pendiente) {
  if (tipo === 'parcial') {
    return `¡Hola ${nombre}! Hemos recibido tu pago parcial de ${dato} en Curiosamente💛 Te quedan ${pendiente}€ pendientes de este mes`;
  }
  return tipo === 'pago'
    ? `¡Hola ${nombre}! Hemos recibido tu pago correspondiente de ${dato} 😊`
    : `¡Hola ${nombre}! Aquí tienes el recibo del mes de ${dato} de Curiosamente 😊`;
}

// ------------------------------------------------ un alumno, una vez por día
// Los días marcados que quedan al quitar otros, vueltos a agrupar en tramos.
export function restarTramos(tramos, quitar) {
  const fuera = new Set(diasDeTramos(quitar));
  return normalizarTramos(diasDeTramos(tramos).filter(d => !fuera.has(d)).map(d => ({ desde: d, hasta: d })));
}

// Los días que ese alumno YA tiene en ese taller (en otros apuntes): no se le
// puede volver a poner en ellos. Se le identifica por su ficha de la academia o
// por su ficha de "solo talleres".
export function diasOcupados(apuntes, { tallerId, alumnoId, tallerAlumnoId, exceptoId }) {
  if (!alumnoId && !tallerAlumnoId) return [];
  return normalizarTramos((apuntes || [])
    .filter(r => r.id !== exceptoId && r.taller_id === tallerId
      && (alumnoId ? r.alumno_id === alumnoId : r.taller_alumno_id === tallerAlumnoId))
    .flatMap(r => r.tramos || []));
}

// Los días de `tramos` que chocan con lo que ya tiene (vacío = se puede apuntar).
export function tramosRepetidos(apuntes, { tramos, ...quien }) {
  const mios = new Set(diasDeTramos(tramos));
  return normalizarTramos(diasDeTramos(diasOcupados(apuntes, quien)).filter(d => mios.has(d)).map(d => ({ desde: d, hasta: d })));
}

// ------------------------------------------------------------------- control
// Cómo va cada apuntado. En enviado y justificante, 'na' = no toca (todavía no
// hay recibo o cobro, o ya no hace falta: se cobró en mano sin enviar el recibo).
export function situacionTaller(r) {
  const recibo = r.referencia != null;
  const pagado = r.estado === 'pagado';
  const parcial = !pagado && Number(r.importe_parcial) > 0;
  return {
    recibo,
    // Con pagos a plazos ya no se persigue el envío del recibo (como en las mensualidades).
    enviado: r.fecha_envio_whatsapp ? 'si' : (recibo && !pagado && !parcial ? 'no' : 'na'),
    pagado,
    parcial,
    // Cobrado: ¿se le ha dado el justificante? A plazos: ¿queda algún pago sin avisar?
    justificante: pagado ? (r.fecha_justificante ? 'si' : 'no')
      : parcial ? (r.pagos_sin_avisar ? 'no' : 'si') : 'na'
  };
}

// Los filtros del control (lo que falta por hacer, y lo ya cobrado).
export const FILTROS_SITUACION = {
  'sin-recibo': (r) => !situacionTaller(r).recibo,
  'sin-enviar': (r) => situacionTaller(r).enviado === 'no',
  'sin-pagar': (r) => !situacionTaller(r).pagado,
  parciales: (r) => situacionTaller(r).parcial,
  'sin-justificante': (r) => situacionTaller(r).justificante === 'no',
  pagados: (r) => situacionTaller(r).pagado
};

// { filtro: { n, importe } } para los contadores. El dinero de "sin pagar" es lo
// que falta; el de "pagos parciales" y "sin justificante", lo ya recibido.
const DINERO_DE = { 'sin-pagar': (r) => pendienteDe(r), parciales: (r) => cobradoDe(r), 'sin-justificante': (r) => cobradoDe(r) };
export function resumenSituacion(apuntes) {
  return Object.fromEntries(Object.entries(FILTROS_SITUACION).map(([clave, cumple]) => {
    const lista = (apuntes || []).filter(cumple);
    const de = DINERO_DE[clave] || ((r) => Number(r.importe || 0));
    return [clave, { n: lista.length, importe: redondear(lista.reduce((s, r) => s + de(r), 0)) }];
  }));
}

// ---------------------------------------------------------------- calendario
// El mes 'YYYY-MM' en filas de 7 casillas (lunes a domingo); null = hueco.
export function semanasDelMes(mes) {
  const [anio, m] = partes(mes);
  const diasEnMes = new Date(anio, m, 0).getDate();
  const huecos = diaDeLaSemana(`${mes}-01`) - 1;
  const casillas = [
    ...Array.from({ length: huecos }, () => null),
    ...Array.from({ length: diasEnMes }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)
  ];
  while (casillas.length % 7) casillas.push(null);
  return Array.from({ length: casillas.length / 7 }, (_, i) => casillas.slice(i * 7, i * 7 + 7));
}
export function sumarMeses(mes, n) {
  const [anio, m] = partes(mes);
  const total = anio * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

// -------------------------------------------------------------------- dinero
const redondear = (n) => Math.round(n * 100) / 100;

// Lo ya recibido y lo que falta de un apuntado (con o sin pagos a plazos).
export const cobradoDe = (r) => redondear(r.estado === 'pagado' ? Number(r.importe || 0) : Number(r.importe_parcial) || 0);
export const pendienteDe = (r) => redondear(Number(r.importe || 0) - cobradoDe(r));

// Lo que ENTRÓ de ese apuntado en el mes 'YYYY-MM': a plazos, cada pago cuenta
// en su mes; cobrado de una vez, todo en el mes del cobro.
export function cobradoEnMes(r, pagos, mes) {
  const suyos = (pagos || []).filter(p => p.taller_recibo_id === r.id);
  if (suyos.length) {
    return redondear(suyos.filter(p => String(p.fecha).slice(0, 7) === mes).reduce((s, p) => s + Number(p.importe), 0));
  }
  return r.estado === 'pagado' && r.fecha_pago && diaLocal(r.fecha_pago).slice(0, 7) === mes ? Number(r.importe) : 0;
}

// "45", "45,50", "45.5" -> número; vacío o no numérico -> NaN.
export function leerEuros(texto) {
  const t = String(texto ?? '').replace('€', '').trim().replace(',', '.');
  return t === '' || !/^\d+(\.\d{1,2})?$/.test(t) ? NaN : Number(t);
}

// Precio y descuento los pone la jefa a mano. Devuelve
// { precio, descuento, importe } o { error }.
export function calcularImporte(precioTexto, descuentoTexto) {
  const precio = leerEuros(precioTexto);
  if (Number.isNaN(precio)) return { error: 'Pon el precio (por ejemplo 45 o 45,50).' };
  const descuento = String(descuentoTexto ?? '').trim() === '' ? 0 : leerEuros(descuentoTexto);
  if (Number.isNaN(descuento)) return { error: 'El descuento tiene que ser una cantidad en euros.' };
  if (descuento > precio) return { error: 'El descuento no puede ser mayor que el precio.' };
  return { precio: redondear(precio), descuento: redondear(descuento), importe: redondear(precio - descuento) };
}

// Tests de talleres: fechas, concepto, calendario, precios y el PDF (src/lib/talleres.js, pdf.js).
import fs from 'node:fs';
import {
  normalizarTramos, anadirTramo, quitarTramoCon, diaEnTramos, diasDeTramos, semanasDeTramos, mesesDeTramos,
  etiquetaTramo, textoTramos, etiquetaSemana, textoSemanas, nombreDeTaller, conceptoTaller, datoWhatsAppTaller,
  fraseWhatsAppTaller, semanasDelMes, sumarMeses, esFinDeSemana, leerEuros, calcularImporte, tramosRepetidos,
  restarTramos, diasOcupados, situacionTaller, FILTROS_SITUACION, resumenSituacion, cobradoDe, pendienteDe, cobradoEnMes
} from '../src/lib/talleres.js';
import { generarReciboTallerPdf } from '../src/lib/pdf.js';

let fallos = 0;
function esperar(real, esperado, etiqueta) {
  const a = JSON.stringify(real), b = JSON.stringify(esperado);
  const ok = a === b;
  if (!ok) fallos++;
  console.log(`${ok ? 'OK ' : 'FALLO'} ${etiqueta}${ok ? '' : `: ${a} (esperado ${b})`}`);
}
const t = (desde, hasta = desde) => ({ desde, hasta });

// ---- tramos ----
esperar(normalizarTramos([t('2026-12-14', '2026-12-18'), t('2026-12-07', '2026-12-11')]), [t('2026-12-07', '2026-12-11'), t('2026-12-14', '2026-12-18')], 'se ordenan; con un fin de semana en medio quedan separados');
esperar(normalizarTramos([t('2026-12-11', '2026-12-07')]), [t('2026-12-07', '2026-12-11')], 'al revés también vale');
esperar(anadirTramo([t('2026-12-07', '2026-12-10')], '2026-12-09', '2026-12-15'), [t('2026-12-07', '2026-12-15')], 'si se pisan, se funden');
esperar(anadirTramo([t('2026-12-07', '2026-12-10')], '2026-12-11', '2026-12-11'), [t('2026-12-07', '2026-12-11')], 'si van seguidos, también');
esperar(quitarTramoCon([t('2026-12-07', '2026-12-11'), t('2026-12-21')], '2026-12-09'), [t('2026-12-21')], 'quita el tramo entero que contiene el día');
esperar(diaEnTramos([t('2026-12-07', '2026-12-11')], '2026-12-11'), true, 'el último día está incluido');
esperar(diasDeTramos([t('2026-12-30', '2027-01-02')]), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'], 'días de un tramo que cambia de año');
esperar([esFinDeSemana('2026-12-05'), esFinDeSemana('2026-12-07')], [true, false], 'sábado sí, lunes no');

// ---- semanas y meses ----
esperar(semanasDeTramos([t('2026-12-28', '2027-01-01')]), ['2026-12-28'], 'una semana');
esperar(semanasDeTramos([t('2026-12-07', '2026-12-20')]), ['2026-12-07', '2026-12-14'], 'del lunes al domingo siguiente: dos');
esperar(semanasDeTramos([t('2026-12-11', '2026-12-14')]), ['2026-12-07', '2026-12-14'], 'de viernes a lunes toca dos semanas');
esperar(semanasDeTramos([t('2026-12-07', '2026-12-13')]), ['2026-12-07'], 'el fin de semana no añade semanas');
esperar(semanasDeTramos([t('2026-12-12')]), ['2026-12-07'], 'un taller de sábado cuenta su semana');
esperar(mesesDeTramos([t('2026-12-28', '2027-01-01')]), 'diciembre-enero', 'una semana que coge dos meses');
esperar(mesesDeTramos([t('2026-12-28', '2026-12-31')]), 'diciembre', 'si no llega a enero, solo diciembre');
esperar(mesesDeTramos([t('2026-12-07', '2026-12-11'), t('2027-02-08', '2027-02-12')]), 'diciembre y febrero', 'con un mes en medio sin taller');
esperar(mesesDeTramos([t('2026-10-05'), t('2026-11-09'), t('2026-12-07')]), 'octubre-diciembre', 'tres meses seguidos');

// ---- textos ----
esperar(etiquetaTramo(t('2026-12-07')), '7 dic', 'un solo día');
esperar(etiquetaTramo(t('2026-12-07', '2026-12-11')), '7 – 11 dic', 'dentro de un mes');
esperar(etiquetaTramo(t('2026-12-28', '2027-01-01')), '28 dic – 1 ene', 'entre dos meses');
esperar(textoTramos([t('2027-01-04', '2027-01-08'), t('2026-12-21')]), '21 dic · 4 – 8 ene', 'varios tramos, en orden');
esperar(etiquetaSemana('2026-12-28'), '28 dic – 1 ene', 'semana para el filtro');
esperar([textoSemanas(1), textoSemanas(3)], ['1 semana', '3 semanas'], 'singular y plural');
esperar([nombreDeTaller('Navidad'), nombreDeTaller('Taller Lego'), nombreDeTaller('Talleres de verano')], ['Taller Navidad', 'Taller Lego', 'Talleres de verano'], 'antepone "Taller" sin repetirlo');
esperar(conceptoTaller('Navidad', [t('2026-12-28', '2027-01-01')]), 'Taller Navidad diciembre-enero (1 semana)', 'concepto como lo pidió la jefa');
esperar(datoWhatsAppTaller('recibo', 'Navidad', [t('2026-12-28', '2027-01-01')]), 'diciembre-enero (Taller Navidad, 1 semana)', 'en "recibo del mes de …" van primero los meses');
esperar(datoWhatsAppTaller('pago', 'Navidad', [t('2026-12-28', '2027-01-01')]), 'Taller Navidad diciembre-enero (1 semana)', 'en "pago correspondiente de …" va el concepto');
esperar(fraseWhatsAppTaller('recibo', 'María', datoWhatsAppTaller('recibo', 'Lego', [t('2026-12-07', '2026-12-18')])),
  '¡Hola María! Aquí tienes el recibo del mes de diciembre (Taller Lego, 2 semanas) de Curiosamente 😊', 'así se lee el mensaje del recibo');

// ---- calendario ----
const dic = semanasDelMes('2026-12');
esperar(dic[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'], 'diciembre 2026 empieza en martes');
esperar([dic.length, dic.at(-1).filter(Boolean).at(-1), dic.every(s => s.length === 7)], [5, '2026-12-31', true], 'filas completas de 7 hasta el 31');
esperar(semanasDelMes('2027-02').flat().filter(Boolean).length, 28, 'febrero de 28 días');
esperar([sumarMeses('2026-12', 1), sumarMeses('2027-01', -1), sumarMeses('2026-11', 14)], ['2027-01', '2026-12', '2028-01'], 'sumar meses cruza años');

// ---- dinero ----
esperar(leerEuros('45,50'), 45.5, 'coma decimal');
esperar(leerEuros(' 45 € '), 45, 'con símbolo y espacios');
esperar(['', '-5', '4 5'].map(x => Number.isNaN(leerEuros(x))), [true, true, true], 'vacío, negativo o con espacios no vale');
esperar(calcularImporte('50', ''), { precio: 50, descuento: 0, importe: 50 }, 'sin descuento');
esperar(calcularImporte('50', '7,5'), { precio: 50, descuento: 7.5, importe: 42.5 }, 'con descuento');
esperar(calcularImporte('0,3', '0,1'), { precio: 0.3, descuento: 0.1, importe: 0.2 }, 'sin errores de decimales');
esperar([Boolean(calcularImporte('', '').error), Boolean(calcularImporte('40', '45').error)], [true, true], 'falta el precio o descuento mayor');
esperar(calcularImporte('40', '40').importe, 0, 'plaza gratis permitida');

// ---- repetidos ----
const apuntes = [
  { id: 'r1', taller_id: 'nav', alumno_id: 'a1', tramos: [t('2026-12-21', '2026-12-31')] },
  { id: 'r2', taller_id: 'lego', alumno_id: 'a1', tramos: [t('2026-12-07')] },
  { id: 'r3', taller_id: 'nav', taller_alumno_id: 'x1', tramos: [t('2026-12-21')] }
];
esperar(tramosRepetidos(apuntes, { tallerId: 'nav', alumnoId: 'a1', tramos: [t('2026-12-30', '2027-01-08')] }), [t('2026-12-30', '2026-12-31')], 'avisa de los días ya apuntados');
esperar(tramosRepetidos(apuntes, { tallerId: 'nav', alumnoId: 'a1', tramos: [t('2026-12-28')], exceptoId: 'r1' }), [], 'al editar no choca consigo mismo');
esperar(tramosRepetidos(apuntes, { tallerId: 'lego', alumnoId: 'a1', tramos: [t('2026-12-21')] }), [], 'otro taller no cuenta');
esperar(tramosRepetidos(apuntes, { tallerId: 'nav', tallerAlumnoId: 'x1', tramos: [t('2026-12-21')] }).length, 1, 'también con los de solo talleres');
esperar(tramosRepetidos(apuntes, { tallerId: 'nav', tramos: [t('2026-12-21')] }), [], 'un alumno nuevo no repite nada');

// ---- días ocupados ----
esperar(restarTramos([t('2026-12-07', '2026-12-18')], [t('2026-12-09', '2026-12-11')]), [t('2026-12-07', '2026-12-08'), t('2026-12-12', '2026-12-18')], 'quitar días de en medio parte el tramo');
esperar(restarTramos([t('2026-12-07', '2026-12-11')], [t('2026-12-01', '2026-12-31')]), [], 'si lo tiene todo, no queda nada');
esperar(restarTramos([t('2026-12-07')], []), [t('2026-12-07')], 'sin nada ocupado, igual');
esperar(diasOcupados(apuntes, { tallerId: 'nav', alumnoId: 'a1' }), [t('2026-12-21', '2026-12-31')], 'días que ya tiene en ese taller');
esperar(diasOcupados(apuntes, { tallerId: 'nav' }), [], 'sin alumno elegido no hay nada ocupado');
esperar(diasOcupados([...apuntes, { id: 'r4', taller_id: 'nav', alumno_id: 'a1', tramos: [t('2027-01-01', '2027-01-05')] }], { tallerId: 'nav', alumnoId: 'a1' }),
  [t('2026-12-21', '2027-01-05')], 'junta lo de todos sus apuntes');

// ---- control: recibo, enviado, pagado, justificante ----
const sinRecibo = { referencia: null, estado: 'pendiente', importe: 40 };
const porEnviar = { referencia: 1, estado: 'pendiente', importe: 45 };
const enviado = { referencia: 2, estado: 'pendiente', fecha_envio_whatsapp: 'x', importe: 50 };
const cobradoEnMano = { referencia: 3, estado: 'pagado', importe: 55.5 };
const completo = { referencia: 4, estado: 'pagado', fecha_envio_whatsapp: 'x', fecha_justificante: 'y', importe: 60 };
esperar(situacionTaller(sinRecibo), { recibo: false, enviado: 'na', pagado: false, parcial: false, justificante: 'na' }, 'apuntado sin recibo');
esperar(situacionTaller(porEnviar), { recibo: true, enviado: 'no', pagado: false, parcial: false, justificante: 'na' }, 'con recibo y sin enviar');
esperar(situacionTaller(enviado).enviado, 'si', 'enviado');
esperar(situacionTaller(cobradoEnMano), { recibo: true, enviado: 'na', pagado: true, parcial: false, justificante: 'no' }, 'cobrado sin enviar: el envío ya no hace falta, pero falta el justificante');
esperar(situacionTaller(completo), { recibo: true, enviado: 'si', pagado: true, parcial: false, justificante: 'si' }, 'todo hecho');
const todosCtl = [sinRecibo, porEnviar, enviado, cobradoEnMano, completo];
esperar(resumenSituacion(todosCtl), {
  'sin-recibo': { n: 1, importe: 40 }, 'sin-enviar': { n: 1, importe: 45 }, 'sin-pagar': { n: 3, importe: 135 },
  parciales: { n: 0, importe: 0 }, 'sin-justificante': { n: 1, importe: 55.5 }, pagados: { n: 2, importe: 115.5 }
}, 'contadores del control');
esperar(todosCtl.filter(FILTROS_SITUACION['sin-justificante']).length, 1, 'filtro sin justificante');

// ---- pagos a plazos ----
const aPlazos = { id: 'p1', referencia: 5, estado: 'pendiente', importe: 60, importe_parcial: 20, pagos_sin_avisar: 1 };
const aPlazosAvisado = { ...aPlazos, id: 'p2', pagos_sin_avisar: 0, fecha_envio_whatsapp: 'x' };
esperar(situacionTaller(aPlazos), { recibo: true, enviado: 'na', pagado: false, parcial: true, justificante: 'no' }, 'a plazos sin avisar: ya no se persigue el envío del recibo y falta su justificante');
esperar([situacionTaller(aPlazosAvisado).justificante, situacionTaller(aPlazosAvisado).enviado], ['si', 'si'], 'a plazos ya avisado');
esperar(situacionTaller({ ...aPlazos, estado: 'pagado', importe_parcial: 20 }).parcial, false, 'una vez cobrado deja de ser parcial');
esperar([cobradoDe(aPlazos), pendienteDe(aPlazos)], [20, 40], 'lo recibido y lo que falta');
esperar([cobradoDe(completo), pendienteDe(completo), cobradoDe(porEnviar), pendienteDe(porEnviar)], [60, 0, 0, 45], 'cobrado entero y sin cobrar nada');
esperar(pendienteDe({ estado: 'pendiente', importe: 0.3, importe_parcial: 0.1 }), 0.2, 'sin errores de decimales');
esperar(resumenSituacion([aPlazos, aPlazosAvisado, porEnviar]), {
  'sin-recibo': { n: 0, importe: 0 }, 'sin-enviar': { n: 1, importe: 45 }, 'sin-pagar': { n: 3, importe: 125 },
  parciales: { n: 2, importe: 40 }, 'sin-justificante': { n: 1, importe: 20 }, pagados: { n: 0, importe: 0 }
}, 'contadores con pagos a plazos: sin pagar = lo que falta; parciales y sin justificante = lo recibido');
const plazos = [
  { taller_recibo_id: 'p1', importe: 20, fecha: '2026-12-15' },
  { taller_recibo_id: 'p1', importe: 40, fecha: '2027-01-08' },
  { taller_recibo_id: 'otro', importe: 99, fecha: '2026-12-15' }
];
const cobradoAPlazos = { ...aPlazos, estado: 'pagado', importe_parcial: null, fecha_pago: '2027-01-08T10:00:00' };
esperar([cobradoEnMes(cobradoAPlazos, plazos, '2026-12'), cobradoEnMes(cobradoAPlazos, plazos, '2027-01')], [20, 40], 'a plazos, cada pago cuenta en su mes');
const deUnaVez = { id: 'u1', estado: 'pagado', importe: 45, fecha_pago: '2027-01-02T10:00:00' };
esperar([cobradoEnMes(deUnaVez, plazos, '2026-12'), cobradoEnMes(deUnaVez, plazos, '2027-01')], [0, 45], 'de una vez, en el mes en que se cobra');
esperar(cobradoEnMes({ id: 'n1', estado: 'pendiente', importe: 45 }, plazos, '2026-12'), 0, 'sin cobrar no suma');
esperar(datoWhatsAppTaller('parcial', 'Navidad', [t('2026-12-28', '2027-01-01')]), 'Taller Navidad diciembre-enero (1 semana)', 'en el parcial va el concepto');
esperar(fraseWhatsAppTaller('parcial', 'María', 'Taller Lego diciembre (1 semana)', '40'),
  '¡Hola María! Hemos recibido tu pago parcial de Taller Lego diciembre (1 semana) en Curiosamente💛 Te quedan 40€ pendientes de este mes', 'así se lee el mensaje del pago parcial');

// ---- PDF ----
const base = {
  numero: 'T-00001', fechaEmision: '29/11/2026', alumno: 'Alumno de Prueba Łópez 🎄', taller: 'Taller Navidad 🎄',
  concepto: 'Taller Navidad diciembre-enero (1 semana)', cantidadLetras: 'Cuarenta y cinco',
  fechas: ['28 dic – 1 ene'], precio: '50', descuento: '5', total: '45'
};
const pendiente = await generarReciboTallerPdf(base);
esperar(pendiente.length > 1000, true, 'genera el PDF aunque haya emojis o letras raras');
const pagado = await generarReciboTallerPdf({ ...base, pagado: true, fechaPago: '02/01/2027', formaPago: 'efectivo', fechas: Array.from({ length: 11 }, (_, i) => `${i + 1} dic`) });
esperar(pagado.length > 1000, true, 'con sello de pagado y muchos tramos');
fs.mkdirSync(new URL('./salida', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('./salida/recibo_taller_muestra.pdf', import.meta.url), pendiente);
fs.writeFileSync(new URL('./salida/recibo_taller_pagado_muestra.pdf', import.meta.url), pagado);
const parcialPdf = await generarReciboTallerPdf({
  ...base, fechaPago: '15/12/2026', pagoParcial: { pagadoCifra: '20', pendienteCifra: '25', ultimoCifra: '20' }
});
esperar(parcialPdf.length > 1000 && parcialPdf.length !== pendiente.length, true, 'con sello de pago parcial');
fs.writeFileSync(new URL('./salida/recibo_taller_parcial_muestra.pdf', import.meta.url), parcialPdf);

console.log(fallos ? `\n${fallos} test(s) fallan.` : '\nTodos los tests de talleres pasan.');
process.exit(fallos ? 1 : 0);

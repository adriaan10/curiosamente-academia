// Utilidades compartidas del renderer.

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// "Abril+mayo+junio" — el primer mes con mayúscula, el resto en minúscula,
// tal y como aparece en la plantilla de la academia.
export function conceptoDesdeMeses(meses) {
  return meses
    .map((m, i) => (i === 0 ? m : m.toLowerCase()))
    .join('+');
}

export function hoyDDMMAAAA() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

// Normaliza un teléfono español para wa.me: quita separadores y añade 34.
export function telefonoWa(telefono) {
  let t = String(telefono || '').replace(/[^\d+]/g, '');
  if (t.startsWith('+')) t = t.slice(1);
  if (t.length === 9 && /^[679]/.test(t)) t = '34' + t;
  // Un número que no llega a ser un móvil completo (ej. 8 dígitos por faltar
  // uno al escribirlo) no es válido: WhatsApp lo rechazaría. Entre 10 y 15
  // dígitos (E.164) se deja pasar para números con prefijo de otro país.
  if (t.length < 10 || t.length > 15) return '';
  return t;
}

// Meses que factura un recibo: sus periodos, o (recibos muy antiguos sin
// periodos) el mes de su fecha de emisión.
export function mesesDeRecibo(r) {
  return (r?.periodos && r.periodos.length)
    ? r.periodos
    : [String(r?.fecha_emision || '').slice(0, 7)];
}

// ¿Dos recibos facturan exactamente los mismos meses? Es lo que decide si dos
// hermanos "van juntos" (envío y cobro conjuntos): Octubre con Octubre sí,
// Octubre con Noviembre NO aunque se hayan generado el mismo día.
export function mismosMesesDeRecibo(a, b) {
  const clave = (r) => [...mesesDeRecibo(r)].sort().join(',');
  return clave(a) === clave(b);
}

// Lo que falta por cobrar de un recibo (el total menos sus pagos parciales) y la
// suma de varios: para elegir qué hermanos se cobran.
export function importePorCobrar(r) {
  return (Math.round(Number(r.importe || 0) * 100) - Math.round(Number(r.importe_parcial || 0) * 100)) / 100;
}
export function sumaPorCobrar(recibos) {
  return recibos.reduce((s, r) => s + Math.round(importePorCobrar(r) * 100), 0) / 100;
}

export function linkWhatsApp(telefono, mensaje) {
  const t = telefonoWa(telefono);
  if (!t) return null;
  return `https://wa.me/${t}?text=${encodeURIComponent(mensaje)}`;
}

// Formatea importe: sin decimales si es entero (como "210€" en la plantilla).
export function formatoImporte(n) {
  const v = Number(n);
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ',');
}

export function aCsv(filas, columnas) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lineas = [columnas.map(c => esc(c.titulo)).join(';')];
  for (const f of filas) lineas.push(columnas.map(c => esc(c.valor(f))).join(';'));
  return lineas.join('\r\n');
}

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

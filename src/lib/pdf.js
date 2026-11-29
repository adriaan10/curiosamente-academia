// Genera el PDF del recibo replicando la plantilla de Curiosamente:
// cabecera con logo, Fecha de Emisión, Recibí de, La cantidad de, Concepto y Total.
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';

const NARANJA = rgb(0.95, 0.55, 0.16); // naranja del lápiz del logo
const GRIS = rgb(0.35, 0.35, 0.35);
const NEGRO = rgb(0.1, 0.1, 0.1);
const VERDE = rgb(0.16, 0.53, 0.30); // sello de pagado

// Dibuja un lápiz naranja vectorial como sustituto del logo si no hay logo.png.
function dibujarLapiz(page, x, y, escala = 1) {
  const w = 46 * escala, h = 12 * escala;
  // cuerpo
  page.drawRectangle({ x, y, width: w, height: h, color: NARANJA });
  // punta (triángulo aproximado con svg path)
  page.drawSvgPath(`M 0 0 L ${14 * escala} ${h / 2} L 0 ${h} Z`, {
    x: x + w, y: y + h, color: rgb(0.85, 0.65, 0.45)
  });
  // mina
  page.drawSvgPath(`M 0 ${h / 2 - 2 * escala} L ${5 * escala} ${h / 2} L 0 ${h / 2 + 2 * escala} Z`, {
    x: x + w + 9 * escala, y: y + h, color: NEGRO
  });
  // goma
  page.drawRectangle({ x: x - 6 * escala, y, width: 6 * escala, height: h, color: rgb(0.93, 0.45, 0.45) });
}

/**
 * @param {object} datos
 *  - fechaEmision: string (ej. "08/07/2026")
 *  - recibiDe: string (nombre del alumno o pagador)
 *  - cantidadLetras: string (ej. "Doscientos diez")
 *  - concepto: string (ej. "Abril+mayo+junio")
 *  - totalCifra: string (ej. "210")
 *  - referencia: string interna opcional (no visible salvo pie discreto)
 *  - logoPngBase64: base64 del logo real (opcional)
 *  - desglose: string[] opcional — recibo conjunto de hermanos: una línea ya
 *    formada por quien llama (ej. "Ana — Inglés Septiembre — 60€") por cada
 *    hermano, sustituyendo la línea única de "Concepto:". `totalCifra` sigue
 *    siendo la suma de todos, calculada por quien llama.
 *  - pagoParcial: { pagadoCifra, pendienteCifra, ultimoCifra } opcional — en
 *    vez del sello verde "PAGADO" (que implica el recibo entero saldado),
 *    dibuja un sello naranja "PAGO PARCIAL" con lo pagado hasta ahora y lo
 *    que queda; la línea "La cantidad de:" dice lo pagado EN ESE MOMENTO
 *    (ultimoCifra: la suma de los pagos que recoge este justificante, o el
 *    único pago si solo hay uno). Incompatible con `pagado` (uno de los
 *    dos, no ambos).
 * @returns {Uint8Array} bytes del PDF
 */
export async function generarReciboPdf(datos) {
  const doc = await PDFDocument.create();
  const desglose = datos.desglose && datos.desglose.length ? datos.desglose : null;
  // A5 apaisado: formato compacto de "recibí". Con desglose (hermanos) se
  // alarga la página para que quepan las líneas de más sin recortarse.
  const extraAlto = desglose ? Math.max(0, desglose.length - 1) * 20 : 0;
  const page = doc.addPage([595, 420 + extraAlto]);
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();
  const margen = 48;

  // ---- Cabecera ----
  let cursorY = height - 70;
  if (datos.logoPngBase64) {
    const png = await doc.embedPng(Uint8Array.from(atob(datos.logoPngBase64), c => c.charCodeAt(0)));
    const maxW = 220, maxH = 60;
    const ratio = Math.min(maxW / png.width, maxH / png.height);
    page.drawImage(png, {
      x: margen, y: cursorY - 10,
      width: png.width * ratio, height: png.height * ratio
    });
  } else {
    page.drawText('Curiosamente', { x: margen, y: cursorY, size: 26, font: helvBold, color: NARANJA });
    dibujarLapiz(page, margen + 185, cursorY + 2, 1);
    page.drawText('tu centro de estudios', { x: margen + 2, y: cursorY - 16, size: 11, font: helv, color: GRIS });
  }

  page.drawText('RECIBO', { x: width - margen - 78, y: cursorY, size: 16, font: helvBold, color: NEGRO });

  // línea separadora
  cursorY -= 46;
  page.drawLine({
    start: { x: margen, y: cursorY }, end: { x: width - margen, y: cursorY },
    thickness: 1.2, color: NARANJA
  });

  // ---- Campos ----
  // Con pago parcial, "La cantidad de" deja de ser el total en letras y dice
  // lo que se ha pagado EN ESE MOMENTO (el último abono, en cifras); lo
  // acumulado y lo que falta salen en el "Total:" y en el sello de más abajo.
  // Sin el dato del último abono (no debería pasar) se cae al resumen
  // acumulado de antes.
  const cantidadTxt = datos.pagoParcial
    ? (datos.pagoParcial.ultimoCifra
      ? `${datos.pagoParcial.ultimoCifra}€`
      : `${datos.pagoParcial.pagadoCifra}€ de ${datos.totalCifra}€, faltan ${datos.pagoParcial.pendienteCifra}€`)
    : `${datos.cantidadLetras}€`;
  const campos = [
    ['Fecha de Emisión:', datos.fechaEmision],
    ['Recibí de:', datos.recibiDe],
    ['La cantidad de:', cantidadTxt]
  ];
  if (!desglose) campos.push(['Concepto:', datos.concepto]);

  cursorY -= 42;
  const xEtiqueta = margen;
  const xValor = margen + 130;
  for (const [etiqueta, valor] of campos) {
    page.drawText(etiqueta, { x: xEtiqueta, y: cursorY, size: 12, font: helvBold, color: NEGRO });
    page.drawText(String(valor || ''), { x: xValor, y: cursorY, size: 12, font: helv, color: NEGRO });
    // línea de puntos bajo el valor, estilo formulario de la plantilla
    page.drawLine({
      start: { x: xValor - 4, y: cursorY - 4 }, end: { x: width - margen, y: cursorY - 4 },
      thickness: 0.5, color: rgb(0.75, 0.75, 0.75), dashArray: [1.5, 2.5]
    });
    cursorY -= 38;
  }

  // ---- Desglose (recibo conjunto de hermanos): sustituye a "Concepto:" ----
  if (desglose) {
    page.drawText('Concepto:', { x: xEtiqueta, y: cursorY, size: 12, font: helvBold, color: NEGRO });
    let yLinea = cursorY;
    for (const linea of desglose) {
      page.drawText(linea, { x: xValor, y: yLinea, size: 10.5, font: helv, color: NEGRO });
      yLinea -= 20;
    }
    page.drawLine({
      start: { x: xValor - 4, y: yLinea + 12 }, end: { x: width - margen, y: yLinea + 12 },
      thickness: 0.5, color: rgb(0.75, 0.75, 0.75), dashArray: [1.5, 2.5]
    });
    cursorY = yLinea - 12;
  }

  // ---- Total destacado ----
  cursorY -= 8;
  const cajaW = 200, cajaH = 40;
  const cajaX = width - margen - cajaW;
  page.drawRectangle({
    x: cajaX, y: cursorY - cajaH + 22, width: cajaW, height: cajaH,
    borderColor: NARANJA, borderWidth: 1.4
  });
  page.drawText('Total:', { x: cajaX + 14, y: cursorY, size: 14, font: helvBold, color: NEGRO });
  // Con pago parcial, el número destacado pasa a ser "pagado/total" (ej.
  // "50/110€") en vez del total a secas — así se ve de un vistazo en qué
  // punto va, tal cual se pidió.
  const totalTxt = datos.pagoParcial
    ? `${datos.pagoParcial.pagadoCifra}/${datos.totalCifra}€`
    : `${datos.totalCifra}€`;
  const totalW = helvBold.widthOfTextAtSize(totalTxt, 16);
  page.drawText(totalTxt, { x: cajaX + cajaW - 14 - totalW, y: cursorY - 1, size: 16, font: helvBold, color: NARANJA });

  // ---- Sello PAGADO: convierte el recibo en justificante de pago ----
  if (datos.pagado) {
    const ang = 14;
    const rad = (ang * Math.PI) / 180;
    const tamTexto = 24;
    const anchoTexto = helvBold.widthOfTextAtSize('PAGADO', tamTexto);
    const padX = 16, padY = 10;
    const cajaAncho = anchoTexto + padX * 2;
    const cajaAlto = tamTexto + padY * 2 + (datos.fechaPago ? 12 : 0);
    const x0 = margen + 14, y0 = 50;
    // Posición dentro del sello, girada con el mismo ángulo que la caja.
    const enSello = (dx, dy) => ({
      x: x0 + dx * Math.cos(rad) - dy * Math.sin(rad),
      y: y0 + dx * Math.sin(rad) + dy * Math.cos(rad)
    });

    page.drawRectangle({
      x: x0, y: y0, width: cajaAncho, height: cajaAlto,
      rotate: degrees(ang), borderColor: VERDE, borderWidth: 2.5, borderOpacity: 0.85
    });
    const pTexto = enSello(padX, cajaAlto - padY - tamTexto + 5);
    page.drawText('PAGADO', {
      x: pTexto.x, y: pTexto.y, size: tamTexto, font: helvBold,
      color: VERDE, rotate: degrees(ang), opacity: 0.85
    });
    if (datos.fechaPago) {
      const pFecha = enSello(padX, padY - 2);
      page.drawText(datos.fechaPago, {
        x: pFecha.x, y: pFecha.y, size: 9, font: helv,
        color: VERDE, rotate: degrees(ang), opacity: 0.85
      });
    }
  } else if (datos.pagoParcial) {
    // ---- Sello PAGO PARCIAL: mismo mecanismo que el de arriba, en naranja
    // (no verde, para no dar a entender que el recibo ya está saldado del
    // todo) y con el desglose de lo cobrado ahora y lo que queda.
    const { pagadoCifra, pendienteCifra } = datos.pagoParcial;
    const ang = 14;
    const rad = (ang * Math.PI) / 180;
    const tamTitulo = 15;
    const titulo = 'PAGO PARCIAL';
    const detalle = `Pagado ${pagadoCifra}€  ·  Pendiente ${pendienteCifra}€`;
    const anchoTitulo = helvBold.widthOfTextAtSize(titulo, tamTitulo);
    const anchoDetalle = helv.widthOfTextAtSize(detalle, 9);
    const padX = 14, padY = 8;
    const cajaAncho = Math.max(anchoTitulo, anchoDetalle) + padX * 2;
    const cajaAlto = tamTitulo + 9 + padY * 2 + 6 + (datos.fechaPago ? 12 : 0);
    const x0 = margen + 14, y0 = 50;
    const enSello = (dx, dy) => ({
      x: x0 + dx * Math.cos(rad) - dy * Math.sin(rad),
      y: y0 + dx * Math.sin(rad) + dy * Math.cos(rad)
    });

    page.drawRectangle({
      x: x0, y: y0, width: cajaAncho, height: cajaAlto,
      rotate: degrees(ang), borderColor: NARANJA, borderWidth: 2, borderOpacity: 0.85
    });
    const pTitulo = enSello(padX, cajaAlto - padY - tamTitulo + 4);
    page.drawText(titulo, {
      x: pTitulo.x, y: pTitulo.y, size: tamTitulo, font: helvBold,
      color: NARANJA, rotate: degrees(ang), opacity: 0.9
    });
    const pDetalle = enSello(padX, cajaAlto - padY - tamTitulo - 12);
    page.drawText(detalle, {
      x: pDetalle.x, y: pDetalle.y, size: 9, font: helv,
      color: NARANJA, rotate: degrees(ang), opacity: 0.9
    });
    if (datos.fechaPago) {
      const pFecha = enSello(padX, padY - 2);
      page.drawText(datos.fechaPago, {
        x: pFecha.x, y: pFecha.y, size: 8, font: helv,
        color: NARANJA, rotate: degrees(ang), opacity: 0.85
      });
    }
  }

  // ---- Pie: referencia interna discreta ----
  if (datos.referencia) {
    page.drawText(`Ref. ${datos.referencia}`, {
      x: margen, y: 28, size: 7.5, font: helv, color: rgb(0.65, 0.65, 0.65)
    });
  }

  return doc.save();
}

// ------------------------------------------------------------ talleres ----
// Recibo de TALLERES, con la marca de Curiosamente (cabecera granate con el
// logo, franja naranja). Es aparte del recibo de mensualidad de arriba.
const GRANATE = rgb(0.361, 0.090, 0.133);       // #5C1722
const NARANJA_MARCA = rgb(0.961, 0.639, 0.251); // #F5A340
const CREMA = rgb(0.992, 0.953, 0.890);         // #FDF3E3
const BLANCO = rgb(1, 1, 1);

// Las fuentes estándar del PDF solo entienden el alfabeto occidental: un emoji
// o una letra rara en un nombre rompería el PDF, así que se simplifican.
function paraPdf(texto) {
  const vale = /^[\x20-\x7E -ÿ€–—‘’“”•…]$/;
  return Array.from(String(texto ?? '').normalize('NFC'), (c) => {
    if (vale.test(c)) return c;
    if (c === 'Ł') return 'L';
    if (c === 'ł') return 'l';
    const base = c.normalize('NFD')[0];
    return vale.test(base) ? base : '';
  }).join('').replace(/\s+/g, ' ').trim();
}

/**
 * @param {object} datos
 *  - numero ("T-00001"), fechaEmision ("29/11/2026")
 *  - alumno, taller, concepto, cantidadLetras
 *  - fechas: string[] de tramos ya formateados ("28 dic – 1 ene")
 *  - precio, descuento, total: cifras ya formateadas (descuento "0" = no se pinta)
 *  - pagado, fechaPago, formaPago ("efectivo" | "banco"): sello PAGADO
 *  - pagoParcial: { pagadoCifra, pendienteCifra, ultimoCifra } opcional — sello
 *    naranja "PAGO PARCIAL", igual que en el recibo de mensualidad (fechaPago
 *    es la del último pago)
 *  - logoPngBase64 (opcional)
 * @returns {Uint8Array} bytes del PDF
 */
export async function generarReciboTallerPdf(datos) {
  const doc = await PDFDocument.create();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  const cursiva = await doc.embedFont(StandardFonts.HelveticaOblique);

  const fechas = (datos.fechas || []).map(paraPdf);
  const filasFechas = Math.max(1, Math.ceil(fechas.length / 3));
  const ancho = 595;
  const alto = 436 + (filasFechas - 1) * 24;
  const page = doc.addPage([ancho, alto]);
  const margen = 40;

  const texto = (t, x, y, { size = 12, font = helv, color = NEGRO } = {}) =>
    page.drawText(paraPdf(t), { x, y, size, font, color });
  const aLaDerecha = (t, xDerecha, y, opciones = {}) => {
    const limpio = paraPdf(t);
    const w = (opciones.font || helv).widthOfTextAtSize(limpio, opciones.size || 12);
    texto(limpio, xDerecha - w, y, opciones);
  };
  // Si un texto no cabe en su hueco, se le baja la letra hasta que quepa.
  const ajustado = (t, x, y, maximo, opciones = {}) => {
    const limpio = paraPdf(t);
    let size = opciones.size || 12;
    while (size > 7 && (opciones.font || helv).widthOfTextAtSize(limpio, size) > maximo) size -= 0.5;
    texto(limpio, x, y, { ...opciones, size });
  };

  // ---- Cabecera de marca ----
  page.drawRectangle({ x: 0, y: alto - 98, width: ancho, height: 98, color: GRANATE });
  page.drawRectangle({ x: 0, y: alto - 103, width: ancho, height: 5, color: NARANJA_MARCA });
  let xMarca = margen;
  if (datos.logoPngBase64) {
    const png = await doc.embedPng(Uint8Array.from(atob(datos.logoPngBase64), c => c.charCodeAt(0)));
    const lado = 68;
    const ratio = Math.min(lado / png.width, lado / png.height);
    page.drawImage(png, { x: margen, y: alto - 83, width: png.width * ratio, height: png.height * ratio });
    xMarca = margen + lado + 14;
  }
  texto('Curiosamente', xMarca, alto - 51, { size: 24, font: negrita, color: BLANCO });
  texto('tu centro de estudios', xMarca + 1, alto - 69, { size: 11, font: cursiva, color: NARANJA_MARCA });
  aLaDerecha('RECIBO DE TALLERES', ancho - margen, alto - 46, { size: 14, font: negrita, color: BLANCO });
  aLaDerecha(`${datos.numero}  ·  ${datos.fechaEmision}`, ancho - margen, alto - 66, { size: 10, color: NARANJA_MARCA });

  // ---- Campos ----
  let y = alto - 138;
  const xValor = margen + 112;
  const parcial = datos.pagado ? null : datos.pagoParcial;
  const campos = [
    ['Recibí de:', datos.alumno],
    // A plazos, "La cantidad de" es lo que se ha pagado en ese momento.
    ['La cantidad de:', parcial ? `${parcial.ultimoCifra || parcial.pagadoCifra}€` : `${datos.cantidadLetras}€`],
    ['Concepto:', datos.concepto]
  ];
  for (const [etiqueta, valor] of campos) {
    texto(etiqueta, margen, y, { size: 11.5, font: negrita, color: GRANATE });
    ajustado(valor, xValor, y, ancho - margen - xValor, { size: 12 });
    page.drawLine({
      start: { x: xValor - 4, y: y - 5 }, end: { x: ancho - margen, y: y - 5 },
      thickness: 0.5, color: rgb(0.78, 0.74, 0.70), dashArray: [1.5, 2.5]
    });
    y -= 30;
  }

  // ---- Fechas, en casillas de tres en tres ----
  texto('Fechas:', margen, y, { size: 11.5, font: negrita, color: GRANATE });
  const anchoCasilla = (ancho - margen - xValor - 16) / 3;
  fechas.forEach((s, i) => {
    const x = xValor - 4 + (i % 3) * (anchoCasilla + 8);
    const yc = y - Math.floor(i / 3) * 24;
    page.drawRectangle({ x, y: yc - 6, width: anchoCasilla, height: 19, color: CREMA, borderColor: NARANJA_MARCA, borderWidth: 0.8 });
    const w = helv.widthOfTextAtSize(s, 10);
    texto(s, x + Math.max(4, (anchoCasilla - w) / 2), yc, { size: 10 });
  });
  y -= filasFechas * 24 + 18;

  // ---- Precio, descuento y total ----
  const cajaW = 220;
  const cajaX = ancho - margen - cajaW;
  const hayDescuento = datos.descuento && datos.descuento !== '0';
  texto('Precio', cajaX + 12, y, { size: 11, color: GRIS });
  aLaDerecha(`${datos.precio}€`, ancho - margen - 12, y, { size: 11, color: GRIS });
  if (hayDescuento) {
    y -= 18;
    texto('Descuento', cajaX + 12, y, { size: 11, color: GRIS });
    aLaDerecha(`-${datos.descuento}€`, ancho - margen - 12, y, { size: 11, color: GRIS });
  }
  y -= 40;
  page.drawRectangle({ x: cajaX, y: y - 9, width: cajaW, height: 32, color: GRANATE });
  texto('TOTAL', cajaX + 12, y + 2, { size: 13, font: negrita, color: BLANCO });
  aLaDerecha(parcial ? `${parcial.pagadoCifra}/${datos.total}€` : `${datos.total}€`, ancho - margen - 12, y + 1, { size: 17, font: negrita, color: NARANJA_MARCA });

  // ---- Sello PAGO PARCIAL (naranja: todavía no está saldado) ----
  if (parcial) {
    const ang = 12;
    const rad = (ang * Math.PI) / 180;
    const detalle = `Pagado ${parcial.pagadoCifra}€  ·  Pendiente ${parcial.pendienteCifra}€`;
    const tam = 15, padX = 14, padY = 8;
    const cajaAncho = Math.max(negrita.widthOfTextAtSize('PAGO PARCIAL', tam), helv.widthOfTextAtSize(paraPdf(detalle), 9)) + padX * 2;
    const cajaAlto = tam + 9 + padY * 2 + 6 + (datos.fechaPago ? 12 : 0);
    const x0 = margen + 20, y0 = 48;
    const enSello = (dx, dy) => ({
      x: x0 + dx * Math.cos(rad) - dy * Math.sin(rad),
      y: y0 + dx * Math.sin(rad) + dy * Math.cos(rad)
    });
    page.drawRectangle({ x: x0, y: y0, width: cajaAncho, height: cajaAlto, rotate: degrees(ang), borderColor: NARANJA, borderWidth: 2, borderOpacity: 0.85 });
    const linea = (t, dy, size, font) => {
      const p = enSello(padX, dy);
      page.drawText(paraPdf(t), { x: p.x, y: p.y, size, font, color: NARANJA, rotate: degrees(ang), opacity: 0.9 });
    };
    linea('PAGO PARCIAL', cajaAlto - padY - tam + 4, tam, negrita);
    linea(detalle, cajaAlto - padY - tam - 12, 9, helv);
    if (datos.fechaPago) linea(datos.fechaPago, padY - 2, 8, helv);
  }

  // ---- Sello PAGADO: lo convierte en justificante de pago ----
  if (datos.pagado) {
    const ang = 12;
    const rad = (ang * Math.PI) / 180;
    const detalle = [datos.fechaPago, datos.formaPago].filter(Boolean).join('  ·  ');
    const tam = 24, padX = 16, padY = 9;
    const cajaAncho = Math.max(negrita.widthOfTextAtSize('PAGADO', tam), helv.widthOfTextAtSize(paraPdf(detalle), 9)) + padX * 2;
    const cajaAlto = tam + padY * 2 + (detalle ? 12 : 0);
    const x0 = margen + 20, y0 = 48;
    const enSello = (dx, dy) => ({
      x: x0 + dx * Math.cos(rad) - dy * Math.sin(rad),
      y: y0 + dx * Math.sin(rad) + dy * Math.cos(rad)
    });
    page.drawRectangle({ x: x0, y: y0, width: cajaAncho, height: cajaAlto, rotate: degrees(ang), borderColor: VERDE, borderWidth: 2.5, borderOpacity: 0.85 });
    const p1 = enSello(padX, cajaAlto - padY - tam + 5);
    page.drawText('PAGADO', { x: p1.x, y: p1.y, size: tam, font: negrita, color: VERDE, rotate: degrees(ang), opacity: 0.85 });
    if (detalle) {
      const p2 = enSello(padX, padY - 2);
      page.drawText(paraPdf(detalle), { x: p2.x, y: p2.y, size: 9, font: helv, color: VERDE, rotate: degrees(ang), opacity: 0.85 });
    }
  }

  // ---- Pie ----
  page.drawLine({ start: { x: margen, y: 34 }, end: { x: ancho - margen, y: 34 }, thickness: 1, color: NARANJA_MARCA });
  texto(`Curiosamente  ·  tu centro de estudios  ·  ${datos.taller}`, margen, 20, { size: 8.5, color: GRIS });
  aLaDerecha(`Ref. ${datos.numero}`, ancho - margen, 20, { size: 7.5, color: rgb(0.6, 0.6, 0.6) });

  return doc.save();
}

// Nombre de archivo: Recibo_NombreAlumno_MesAño.pdf
// (con sufijo _PAGADO cuando es el justificante de pago, o _PAGO_PARCIAL si
// se pasa 'parcial' — es el nombre que ven las familias al recibir el PDF)
export function nombreArchivoRecibo(nombreAlumno, concepto, pagado = false) {
  const limpio = (s) => String(s).trim()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9+]+/g, '_').replace(/^_+|_+$/g, '');
  const sufijo = pagado === 'parcial' ? '_PAGO_PARCIAL' : pagado ? '_PAGADO' : '';
  return `Recibo_${limpio(nombreAlumno)}_${limpio(concepto)}${sufijo}.pdf`;
}

// Curiosamente — app de gestión de la academia (renderer).
// Vistas: configuración inicial, login, alumnos, recibos e historial, ajustes.
import { createClient } from '@supabase/supabase-js';
import { importeALetras } from './lib/numeroALetras.js';
import { generarReciboPdf, generarReciboTallerPdf, nombreArchivoRecibo } from './lib/pdf.js';
import {
  MESES, conceptoDesdeMeses, hoyDDMMAAAA, telefonoWa,
  formatoImporte, aCsv, escapeHtml, mesesDeRecibo, mismosMesesDeRecibo, importePorCobrar, sumaPorCobrar
} from './lib/util.js';
import {
  CATEGORIAS as CATEGORIAS_MOV, TIPOS as TIPOS_MOV, construirEventos, filtrarEventos, agruparPorDia,
  conteoSemana, resumenEventos, rangoMovimientos, sumarDias, horaLocal
} from './lib/movimientos.js';
import {
  primerNombre, limpiarVariable, rellenarPlantilla, unirNombres, familiasDeAlumnos
} from './lib/mensajes.js';
import { asisteEnDia, apuntadosEnDia, diasDeClase, normalizarDias, alternarDia } from './lib/clases.js';
import {
  normalizarTramos, anadirTramo, diaEnTramos, quitarTramoCon, diasDeTramos, semanasDeTramos, mesesDeTramos, etiquetaTramo,
  textoTramos, etiquetaSemana, textoSemanas, nombreDeTaller, conceptoTaller, datoWhatsAppTaller, fraseWhatsAppTaller,
  semanasDelMes, sumarMeses, esFinDeSemana, calcularImporte, tramosRepetidos, restarTramos, diasOcupados,
  situacionTaller, FILTROS_SITUACION, resumenSituacion, cobradoDe, pendienteDe, cobradoEnMes
} from './lib/talleres.js';

const S = {
  cfg: {},
  sb: null,
  session: null,
  profesor: null,     // fila de `profesores` del usuario conectado
  profesores: [],
  asignaturas: [],
  profAsig: [],
  alumnos: [],
  recibos: [],
  reciboPagos: [], // abonos de los recibos (con si ya se mandó su justificante)
  clases: [],
  excepciones: [],
  notas: [],
  profesorHorario: [],
  profesorHorarioCambios: [],
  recibosCorrecciones: [],
  talleres: [],        // pestaña Talleres (solo admin): tipos de taller…
  tallerAlumnos: [],   // …niños que solo van a talleres…
  tallerRecibos: [],   // …y los apuntados (cada uno es su recibo)
  tallerPagos: [],     // pagos a plazos de los talleres
  talleresVista: null, // filtros de esa pantalla (ver estadoTalleres)
  plantillasMensajes: [], // plantillas de WhatsApp de la pestaña Mensajes (solo admin)
  mensajesEnviados: [],   // historial de esos mensajes
  mensajesEstados: {},    // entregado / leído / fallido, por id de WhatsApp
  msg: null,              // estado de la pantalla Mensajes (ver msgEstado)
  actividad: [],      // registro de lo que hace cada profesor y no queda en otra tabla
  cambiosHorario: [],
  reactivaciones: [],
  bajasAsignatura: [],
  faltas: [],
  avisosDescartados: [],
  finanzas: [],
  finanzasCategorias: [],
  cuentasSaldoInicial: [],
  vista: 'inicio',
  vistaRecibos: 'pendientes',
  mesRecibos: '',
  mesRevisor: '',
  filtroRevisorProfesor: '',
  vistaAdminRevisor: 'resumen',
  mesFaltas: '',
  // Panel "Movimientos" de Inicio: quién (mios | profes), día o semana, qué
  // día/semana (ancla), profesor y categoría elegidos para filtrar.
  mov: { alcance: '', modo: 'dia', ancla: '', prof: '', cat: '' },
  recibosSeleccionados: new Set(),
  vistaRosterRecibos: false,
  filtros: { texto: '', asignatura: '', estado: 'activo', profesor: '', textoRecibo: '', taller: '' },
  logoBase64: null,
  actualizacionPendiente: null,
  actualizacionNecesitaReinicio: false
};

// Vuelve a dejar S como recién arrancado, salvo lo que NO es de una sesión
// concreta (cfg/sb: conexión; logoBase64 y actualizacion*: del proceso, no
// del usuario). Se usa en los 4 sitios donde se cierra sesión (botón
// "Salir", inactividad, dado de baja, sin acceso a la web) — antes solo se
// vaciaban session/profesor, así que si alguien iniciaba sesión con OTRA
// cuenta sin reiniciar la app entera (ej. "cierro con la mía y entro rápido
// con la de Francis"), se quedaban colgados los datos y hasta la pestaña
// (Ingresos, Admin Revisor…) del usuario anterior — el nuevo veía cosas que
// no le tocaban, o pantallas rotas por estar en una pestaña que no es suya.
function reiniciarEstadoSesion() {
  S.session = null;
  S.profesor = null;
  S.profesores = [];
  S.asignaturas = [];
  S.profAsig = [];
  S.alumnos = [];
  S.recibos = [];
  S.reciboPagos = [];
  S.clases = [];
  S.excepciones = [];
  S.notas = [];
  S.profesorHorario = [];
  S.profesorHorarioCambios = [];
  S.recibosCorrecciones = [];
  S.actividad = [];
  S.talleres = [];
  S.tallerAlumnos = [];
  S.tallerRecibos = [];
  S.tallerPagos = [];
  S.talleresVista = null;
  S.plantillasMensajes = [];
  S.mensajesEnviados = [];
  S.mensajesEstados = {};
  S.msg = null;
  S.cambiosHorario = [];
  S.reactivaciones = [];
  S.bajasAsignatura = [];
  S.faltas = [];
  S.avisosDescartados = [];
  S.finanzas = [];
  S.finanzasCategorias = [];
  S.cuentasSaldoInicial = [];
  S.vista = 'inicio';
  S.vistaRecibos = 'pendientes';
  S.mesRecibos = '';
  S.mesRevisor = '';
  S.filtroRevisorProfesor = '';
  S.vistaAdminRevisor = 'resumen';
  S.mesFaltas = '';
  S.mov = { alcance: '', modo: 'dia', ancla: '', prof: '', cat: '' };
  S.recibosSeleccionados = new Set();
  S.vistaRosterRecibos = false;
  S.filtros = { texto: '', asignatura: '', estado: 'activo', profesor: '', textoRecibo: '', taller: '' };
}

const $app = () => document.getElementById('app');
const e = escapeHtml;

// ---------------------------------------------------------------- arranque

async function init() {
  // Aviso de "sin conexión" ya desde el login: si no hay adaptador de red
  // en absoluto, es instantáneo. La vuelta a "conectado" NO se decide aquí
  // (puede haber wifi sin internet de verdad) — de eso se encarga el canal
  // de tiempo real, ver iniciarTiempoReal().
  window.addEventListener('offline', marcarDesconectado);
  window.addEventListener('online', () => { /* solo informativo; la reconexión real la confirma el canal */ });

  // Si ya hay una versión descargada esperando (el proceso principal la
  // recuerda aunque haya terminado antes de que esta ventana cargara), se
  // avisa antes que nada; si llega mientras se usa la app, el aviso salta en
  // cuanto llegue (o al cerrar un modal que estuviera abierto, ver cerrarModal).
  window.api.onActualizacionLista((version, necesitaReinicioLimpio) => avisoActualizacionPendiente(version, necesitaReinicioLimpio));
  const yaLista = await window.api.getActualizacionPendiente();
  if (yaLista) return avisoActualizacionPendiente(yaLista);

  S.cfg = await window.api.getConfig();
  S.logoBase64 = await window.api.getLogo();
  if (!S.cfg.supabaseUrl || !S.cfg.supabaseKey) return renderSetup();
  S.sb = createClient(S.cfg.supabaseUrl, S.cfg.supabaseKey);
  // Nuevo cliente (o venimos de reconfigurar la conexión en Ajustes): el canal
  // en tiempo real anterior, si había, quedaba atado al cliente viejo.
  canalTiempoReal = null;
  const { data } = await S.sb.auth.getSession();
  S.session = data.session;
  if (!S.session) return renderLogin();
  try {
    await cargarTodo();
    renderMain();
  } catch { /* expulsado por baja: ya se muestra el login */ }
}

async function cargarTodo() {
  const uid = S.session.user.id;
  const [prof, profs, asigs, profAsig] = await Promise.all([
    S.sb.from('profesores').select('*').eq('id', uid).single(),
    S.sb.from('profesores').select('*').order('nombre'),
    S.sb.from('asignaturas').select('*').order('id'),
    S.sb.from('profesor_asignaturas').select('*')
  ]);
  // Si esta consulta falla justo al entrar (un hipo de red puntual), no se
  // sigue con un perfil vacío — se vuelve al login y se puede reintentar,
  // en vez de arrastrar una sesión a medio cargar por el resto de la app.
  if (prof.error) {
    renderLogin();
    setTimeout(() => {
      const m = document.getElementById('msg');
      if (m) m.textContent = 'No se pudo cargar tu perfil (' + prof.error.message + '). Inténtalo de nuevo.';
    }, 0);
    throw new Error('error cargando perfil');
  }
  S.profesor = prof.data;
  // Si el profesor fue dado de baja con la sesión aún abierta, se le expulsa.
  if (S.profesor?.estado === 'baja') {
    detenerTiempoReal();
    detenerControlInactividad();
    await S.sb.auth.signOut();
    reiniciarEstadoSesion();
    renderLogin();
    setTimeout(() => {
      const m = document.getElementById('msg');
      if (m) m.textContent = 'Tu acceso está desactivado. Habla con la academia.';
    }, 0);
    throw new Error('acceso desactivado');
  }
  // Solo aplica a la versión web (window.api.esWeb lo pone web/api-shim.js;
  // en el escritorio no existe esa propiedad, así que esto nunca afecta a
  // Electron). Acceso a la web solo para quien Adrián marque a mano
  // (profesores.acceso_web) — al resto se le manda a la app oficial.
  if (window.api.esWeb && !S.profesor?.acceso_web) {
    detenerTiempoReal();
    detenerControlInactividad();
    await S.sb.auth.signOut();
    reiniciarEstadoSesion();
    renderLogin();
    setTimeout(() => {
      const m = document.getElementById('msg');
      if (m) m.textContent = 'Esta cuenta no tiene acceso a la versión web de Curiosamente. '
        + 'Usa la app oficial de escritorio: https://github.com/adriaan10/curiosamente-academia/releases/latest';
    }, 0);
    throw new Error('sin acceso web');
  }
  if (profs.error) avisar('Error cargando profesores: ' + profs.error.message, true);
  else S.profesores = profs.data || [];
  if (asigs.error) avisar('Error cargando asignaturas: ' + asigs.error.message, true);
  else S.asignaturas = asigs.data || [];
  if (profAsig.error) avisar('Error cargando asignaturas de profesor: ' + profAsig.error.message, true);
  else S.profAsig = profAsig.data || [];
  await Promise.all([
    cargarAlumnos(), cargarRecibos(), cargarClases(), cargarNotas(), cargarFaltas(),
    cargarHorarioTrabajo(), cargarMovimientosHorarioTrabajo(), cargarMovimientosCorrecciones(), cargarActividad(), cargarMensajes(), cargarTalleres(), cargarCambiosHorario(), cargarReactivaciones(), cargarBajasAsignatura(),
    cargarFinanzas(), cargarFinanzasCategorias(), cargarCuentasSaldoInicial(), cargarAvisosDescartados()
  ]);
  backupAutomatico();
  window.api.getRecibosDir(); // crea la carpeta de recibos de este equipo si no existía aún
  iniciarTiempoReal();
  iniciarControlInactividad();
}

// ---------------------------------------------------------------- tiempo real
//
// La app carga los datos una vez al iniciar sesión; sin esto, un cambio hecho
// en otro ordenador no se vería hasta cerrar y volver a abrir. Aquí nos
// suscribimos a los cambios de Supabase en las tablas compartidas y, cuando
// llega uno, recargamos y repintamos solos.
//
// No se aplican parches fila a fila (sería mucho más código y más frágil,
// sobre todo con las tablas que se cruzan entre sí como alumnos+matrículas o
// clases+horarios+inscritos): al llegar cualquier cambio, se recarga todo de
// golpe. Con los tamaños de datos de una academia esto es prácticamente
// instantáneo, así que no compensa la complejidad de ir más fino.
const TABLAS_TIEMPO_REAL = [
  'alumnos', 'matriculas', 'clases', 'clase_asignaturas', 'clase_horarios', 'clase_alumnos', 'clase_excepciones',
  'recibos', 'notas', 'profesor_horario', 'cambios_horario', 'reactivaciones_alumno', 'bajas_asignatura', 'faltas_alumnos',
  'finanzas_movimientos', 'finanzas_categorias', 'profesores', 'asignaturas', 'profesor_asignaturas',
  'cuentas_saldo_inicial', 'avisos_descartados', 'recibo_pagos', 'actividad',
  'talleres', 'taller_alumnos', 'taller_recibos', 'taller_pagos' // (toda tabla de aquí debe estar publicada en supabase_realtime)
];

let canalTiempoReal = null;
let timerRecargaTiempoReal = null;

// Aviso de Inicio actualmente mostrado en un modal (fichas sin precio,
// cambios de horario, altas fuera de fecha, reactivaciones, bajas de
// asignatura) — { tipo, ids } — o null si no hay ninguno abierto. Lo limpia
// abrirModal() en cuanto se abre CUALQUIER otro modal (ver más abajo).
let avisoAbierto = null;

let timerRecargaMensajes = null;
function programarRecargaMensajes() {
  if (timerRecargaMensajes) return;
  timerRecargaMensajes = setTimeout(async () => {
    timerRecargaMensajes = null;
    await cargarMensajes();
    if (S.vista === 'mensajes') pintarHistorialMensajes();
  }, 1500);
}

function iniciarTiempoReal() {
  if (canalTiempoReal) return; // ya está en marcha, no crear otro canal duplicado
  let canal = S.sb.channel('cambios-academia');
  for (const tabla of TABLAS_TIEMPO_REAL) {
    canal = canal.on('postgres_changes', { event: '*', schema: 'public', table: tabla }, programarRecargaTiempoReal);
  }
  // Mensajes sueltos: solo se repinta su historial (no toda la app), para no
  // quitar las marcas ni parar el vídeo mientras van llegando los "entregado".
  for (const tabla of ['mensajes_whatsapp', 'mensajes_estados']) {
    canal = canal.on('postgres_changes', { event: '*', schema: 'public', table: tabla }, programarRecargaMensajes);
  }
  // Aviso instantáneo de actualización: en cuanto se publica una versión
  // nueva se cambia esta fila (a mano, no desde la app), y todas las
  // sesiones abiertas lo notan al momento y comprueban ya la actualización,
  // en vez de esperar a que alguien cierre y vuelva a abrir la app.
  canal = canal.on('postgres_changes', { event: '*', schema: 'public', table: 'app_version' },
    () => window.api.comprobarActualizacionesAhora());
  // El estado de este canal es también la señal de "hay conexión de verdad
  // con Supabase" (no solo con la red local) para la pantalla de "Sin
  // conexión": la librería reconecta sola con reintentos, así que basta con
  // escuchar cuándo lo consigue o lo pierde, sin sondear nada por nuestra cuenta.
  canal.subscribe((status) => {
    if (status === 'SUBSCRIBED') marcarConectado();
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') marcarDesconectado();
  });
  canalTiempoReal = canal;
}

function detenerTiempoReal() {
  if (canalTiempoReal) S.sb.removeChannel(canalTiempoReal);
  canalTiempoReal = null;
  clearTimeout(timerRecargaTiempoReal);
}

// Cierra la sesión sola si nadie toca nada durante 20 minutos, para no
// dejar la app abierta indefinidamente en un ordenador compartido.
const INACTIVIDAD_MS = 20 * 60 * 1000;
const EVENTOS_ACTIVIDAD = ['mousemove', 'keydown', 'click', 'scroll'];
let timerInactividad = null;

function reiniciarTimerInactividad() {
  clearTimeout(timerInactividad);
  timerInactividad = setTimeout(() => cerrarSesion('Sesión cerrada por inactividad.'), INACTIVIDAD_MS);
}
function iniciarControlInactividad() {
  EVENTOS_ACTIVIDAD.forEach(ev => document.addEventListener(ev, reiniciarTimerInactividad));
  reiniciarTimerInactividad();
}
function detenerControlInactividad() {
  clearTimeout(timerInactividad);
  EVENTOS_ACTIVIDAD.forEach(ev => document.removeEventListener(ev, reiniciarTimerInactividad));
}

// Varios cambios pueden llegar seguidos (ej. un envío de recibos en lote): se
// agrupan en una sola recarga en vez de una por cada aviso.
function programarRecargaTiempoReal() {
  clearTimeout(timerRecargaTiempoReal);
  timerRecargaTiempoReal = setTimeout(recargarTrasCambioRemoto, 400);
}

async function recargarTrasCambioRemoto() {
  const [profs, asigs, profAsig] = await Promise.all([
    S.sb.from('profesores').select('*').order('nombre'),
    S.sb.from('asignaturas').select('*').order('id'),
    S.sb.from('profesor_asignaturas').select('*'),
    cargarAlumnos(), cargarRecibos(), cargarClases(), cargarNotas(), cargarFaltas(),
    cargarHorarioTrabajo(), cargarMovimientosHorarioTrabajo(), cargarMovimientosCorrecciones(), cargarActividad(), cargarMensajes(), cargarTalleres(), cargarCambiosHorario(), cargarReactivaciones(), cargarBajasAsignatura(),
    cargarFinanzas(), cargarFinanzasCategorias(), cargarCuentasSaldoInicial(), cargarAvisosDescartados()
  ]);
  // Si alguna de estas tres falla (un hipo de red, el token de sesión
  // renovándose justo en ese momento…) no se pisa lo que ya había: hacerlo
  // sin comprobar el error es lo que provocaba que, tras dejar la app
  // abierta un rato, "desaparecieran" los profesores (o asignaturas) de la
  // pantalla hasta el siguiente cambio en tiempo real.
  if (profs.error) avisar('Error recargando profesores: ' + profs.error.message, true);
  else S.profesores = profs.data || [];
  if (asigs.error) avisar('Error recargando asignaturas: ' + asigs.error.message, true);
  else S.asignaturas = asigs.data || [];
  if (profAsig.error) avisar('Error recargando asignaturas de profesor: ' + profAsig.error.message, true);
  else S.profAsig = profAsig.data || [];

  // La lista de profesores ya incluye la propia fila: se actualiza S.profesor
  // con ella para que un cambio hecho por otra persona (quitar admin, quitar
  // asignaturas, marcar de baja…) se note en la propia sesión ya abierta, sin
  // esperar a un cierre y apertura. Si a alguien lo dan de baja mientras
  // tiene la app abierta, se le expulsa igual que al iniciar sesión.
  if (!profs.error && S.profesor) {
    const propia = S.profesores.find(p => p.id === S.profesor.id);
    if (propia?.estado === 'baja') {
      detenerTiempoReal();
      detenerControlInactividad();
      await S.sb.auth.signOut();
      reiniciarEstadoSesion();
      renderLogin();
      setTimeout(() => {
        const m = document.getElementById('msg');
        if (m) m.textContent = 'Tu acceso está desactivado. Habla con la academia.';
      }, 0);
      return;
    }
    // Un cambio de es_admin a mitad de sesión deja desactualizado demasiado
    // (finanzas cargadas o no, gestión de profesores visible o no...) para
    // parchearlo en caliente: mejor forzar un reinicio limpio, como con la
    // baja de arriba, en vez de arriesgarse a que la app se quede rara.
    if (propia && propia.es_admin !== S.profesor.es_admin) {
      const esAdminNuevo = propia.es_admin;
      detenerTiempoReal();
      detenerControlInactividad();
      mostrarPantallaReinicioAdmin(esAdminNuevo);
      return;
    }
    if (propia) S.profesor = propia;
  }

  // Si hay un aviso de "versión nueva" en pantalla (mostrarPantallaActualizacion
  // pinta directo sobre $app(), no en modal-raiz), no lo tapes con un repintado
  // normal: sin esto, el primer cambio en tiempo real que llegara mientras se
  // veía el aviso lo borraba solo, sin que nadie tocara nada — la actualización
  // seguía descargada de fondo, pero el aviso desaparecía sin explicación.
  if (S.actualizacionPendiente) return mostrarOReiniciar();

  // No interrumpir con un repintado completo si hay una ficha/modal abierta:
  // se vería la pantalla de golpe y se perdería lo que se estuviera editando.
  // Excepción: un aviso de Inicio (fichas sin precio, cambios de horario...)
  // abierto en modal SÍ se refresca en su sitio — es solo una lista de
  // solo-lectura + botones, sin nada que se pueda estar escribiendo, y así
  // un admin no se queda mirando una fila ya resuelta por el otro sin saberlo.
  const modal = document.getElementById('modal-raiz');
  if (modal && modal.innerHTML.trim()) {
    refrescarAvisoAbierto();
    return;
  }
  // conFocoPreservado: si se está escribiendo en un buscador/filtro de una
  // lista (sin ningún modal abierto) justo cuando llega un cambio remoto, el
  // repintado completo no debe hacer perder el foco ni la posición del cursor.
  conFocoPreservado(renderVistaActual);
}

async function cargarCambiosHorario() {
  // profesores!profesor_id: ahora que la tabla tiene una SEGUNDA FK a
  // profesores (visto_por, para saber quién marcó el aviso como visto), hay
  // que decir cuál de las dos relaciones es "profesores(nombre)" o
  // PostgREST la da por ambigua. Esta sigue siendo el profesor que ORIGINÓ
  // el cambio, no quien lo revisó.
  const { data, error } = await S.sb.from('cambios_horario')
    .select('*, alumnos(nombre), profesores!profesor_id(nombre)')
    .order('fecha', { ascending: false });
  if (error) return avisar('Error cargando modificaciones: ' + error.message, true);
  S.cambiosHorario = data || [];
}

async function cargarReactivaciones() {
  const { data, error } = await S.sb.from('reactivaciones_alumno')
    .select('*, alumnos(nombre), profesores!profesor_id(nombre)')
    .order('fecha', { ascending: false });
  if (error) return avisar('Error cargando reactivaciones: ' + error.message, true);
  S.reactivaciones = data || [];
}

async function cargarBajasAsignatura() {
  const { data, error } = await S.sb.from('bajas_asignatura')
    .select('*, alumnos(nombre), profesores!profesor_id(nombre), asignaturas(nombre)')
    .order('fecha', { ascending: false });
  if (error) return avisar('Error cargando bajas de asignatura: ' + error.message, true);
  S.bajasAsignatura = data || [];
}

// Faltas de alumnos a clase, marcadas por el profesor de cada grupo ("Faltas
// alumnos" en Inicio). La RLS ya limita esto a las clases propias del
// profesor (o todas, si es admin), así que no hace falta filtrar aquí.
async function cargarFaltas() {
  const { data, error } = await S.sb.from('faltas_alumnos').select('*').order('fecha', { ascending: false });
  if (error) return avisar('Error cargando faltas: ' + error.message, true);
  S.faltas = data || [];
}

// Avisos que este admin ya ha descartado a mano ("Marcar visto" sobre algo
// que resolvió OTRO admin) — la RLS ya limita esta tabla a las filas del
// propio admin, así que no hace falta filtrar por profesor_id aquí.
async function cargarAvisosDescartados() {
  if (!S.profesor?.es_admin) { S.avisosDescartados = []; return; }
  const { data, error } = await S.sb.from('avisos_descartados').select('*');
  if (error) return avisar('Error cargando avisos descartados: ' + error.message, true);
  S.avisosDescartados = data || [];
}

// Solo el administrador ve/gestiona finanzas (RLS ya lo restringe también).
async function cargarFinanzas() {
  if (!S.profesor?.es_admin) { S.finanzas = []; return; }
  const { data, error } = await S.sb.from('finanzas_movimientos').select('*').order('fecha', { ascending: false });
  if (error) return avisar('Error cargando finanzas: ' + error.message, true);
  S.finanzas = data || [];
}

// Categorías extra que el admin haya creado (además de las fijas de siempre).
async function cargarFinanzasCategorias() {
  if (!S.profesor?.es_admin) { S.finanzasCategorias = []; return; }
  const { data, error } = await S.sb.from('finanzas_categorias').select('*');
  if (error) return avisar('Error cargando categorías: ' + error.message, true);
  S.finanzasCategorias = data || [];
}

// Saldo de partida de Efectivo/Banco (como mucho 2 filas, una por cuenta).
async function cargarCuentasSaldoInicial() {
  if (!S.profesor?.es_admin) { S.cuentasSaldoInicial = []; return; }
  const { data, error } = await S.sb.from('cuentas_saldo_inicial').select('*');
  if (error) return avisar('Error cargando saldos iniciales: ' + error.message, true);
  S.cuentasSaldoInicial = data || [];
}

async function cargarHorarioTrabajo() {
  const { data, error } = await S.sb.from('profesor_horario').select('*');
  if (error) return avisar('Error cargando horario de trabajo: ' + error.message, true);
  S.profesorHorario = data || [];
}

// Historial de cambios del horario de trabajo, para el panel de movimientos de
// Inicio. La RLS ya da a cada uno solo lo suyo (y a los admin, todo).
async function cargarMovimientosHorarioTrabajo() {
  const { data, error } = await S.sb.from('profesor_horario_cambios').select('*');
  if (error) return avisar('Error cargando movimientos de horario: ' + error.message, true);
  S.profesorHorarioCambios = data || [];
}

// Correcciones de recibos ya cobrados (solo las hacen y las ven los admin),
// para el panel de movimientos.
async function cargarMovimientosCorrecciones() {
  if (!S.profesor?.es_admin) { S.recibosCorrecciones = []; return; }
  const { data, error } = await S.sb.from('recibos_correcciones').select('*, recibos(referencia, concepto)');
  if (error) return avisar('Error cargando correcciones de recibos: ' + error.message, true);
  S.recibosCorrecciones = data || [];
}

// Plantillas de WhatsApp, historial de la pestaña Mensajes y cómo va cada envío
// (solo admin: la RLS ya lo impide al resto).
async function cargarMensajes() {
  if (!S.profesor?.es_admin) { S.plantillasMensajes = []; S.mensajesEnviados = []; S.mensajesEstados = {}; return; }
  const [pl, hist, est] = await Promise.all([
    S.sb.from('mensajes_plantillas').select('*').order('orden'),
    S.sb.from('mensajes_whatsapp').select('*').order('fecha', { ascending: false }).limit(600),
    S.sb.from('mensajes_estados').select('*').order('actualizado_en', { ascending: false }).limit(1000)
  ]);
  if (!est.error) S.mensajesEstados = Object.fromEntries((est.data || []).map(x => [x.wamid, x]));
  if (pl.error) avisar('Error cargando plantillas de mensajes: ' + pl.error.message, true);
  else S.plantillasMensajes = pl.data || [];
  if (hist.error) avisar('Error cargando mensajes enviados: ' + hist.error.message, true);
  else S.mensajesEnviados = hist.data || [];
}

// Talleres (solo admin: la RLS no da nada al resto).
async function cargarTalleres() {
  if (!S.profesor?.es_admin) { S.talleres = []; S.tallerAlumnos = []; S.tallerRecibos = []; S.tallerPagos = []; return; }
  const [tipos, externos, recibos, pagos] = await Promise.all([
    S.sb.from('talleres').select('*').order('nombre'),
    S.sb.from('taller_alumnos').select('*').order('nombre'),
    S.sb.from('taller_recibos').select('*').order('created_at', { ascending: false }),
    S.sb.from('taller_pagos').select('*').order('created_at')
  ]);
  const error = tipos.error || externos.error || recibos.error || pagos.error;
  if (error) return avisar('Error cargando talleres: ' + error.message, true);
  S.talleres = tipos.data || [];
  S.tallerAlumnos = externos.data || [];
  S.tallerPagos = pagos.data || [];
  // Cada apuntado lleva la cuenta de sus pagos sin justificante (para el control).
  S.tallerRecibos = (recibos.data || []).map(r => ({
    ...r, pagos_sin_avisar: S.tallerPagos.filter(p => p.taller_recibo_id === r.id && !p.justificante_enviado_en).length
  }));
}

// Registro de actividad (tabla `actividad`): lo que hace cada profesor y no
// queda guardado en ninguna otra tabla. La RLS da a cada uno lo suyo y a
// quien tenga ve_movimientos_profesores, todo. Solo los últimos 120 días, en
// páginas de 1000 (el máximo que devuelve Supabase de una vez).
async function cargarActividad() {
  const desde = new Date(Date.now() - 120 * 24 * 3600 * 1000).toISOString();
  const filas = [];
  for (let pagina = 0; pagina < 8; pagina++) {
    const { data, error } = await S.sb.from('actividad').select('*')
      .gte('fecha', desde).order('fecha', { ascending: false })
      .range(pagina * 1000, pagina * 1000 + 999);
    if (error) return avisar('Error cargando actividad: ' + error.message, true);
    filas.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  S.actividad = filas;
}

// Apunta en `actividad` algo que el profesor acaba de hacer y que no queda ya
// guardado en otra tabla (para "Movimientos"). Va "a lo suyo": no espera, no
// bloquea la acción principal y, si falla, solo avisa por consola — que no
// quede constancia nunca debe impedir hacer el trabajo.
function registrarActividad(tipo, { alumnoId = null, detalle = null, importe = null } = {}) {
  try {
    if (!S.profesor?.id) return;
    S.sb.from('actividad')
      .insert({ profesor_id: S.profesor.id, tipo, alumno_id: alumnoId, detalle, importe })
      .then(({ error }) => { if (error) console.warn('No se pudo apuntar la actividad:', error.message); },
        (err) => console.warn('No se pudo apuntar la actividad:', err?.message));
  } catch (err) {
    console.warn('No se pudo apuntar la actividad:', err?.message);
  }
}

async function cargarNotas() {
  const { data, error } = await S.sb.from('notas').select('*').order('created_at', { ascending: false });
  if (error) return avisar('Error cargando notas: ' + error.message, true);
  S.notas = data || [];
}

async function cargarClases() {
  const [clases, excepciones] = await Promise.all([
    S.sb.from('clases')
      .select('*, clase_asignaturas(asignaturas(id, nombre)), profesores(nombre), clase_horarios(*), clase_alumnos(alumno_id, dias_semana)')
      .order('nombre'),
    S.sb.from('clase_excepciones').select('*').order('fecha')
  ]);
  if (clases.error) return avisar('Error cargando clases: ' + clases.error.message, true);
  S.clases = clases.data || [];
  if (excepciones.error) avisar('Error cargando excepciones de clase: ' + excepciones.error.message, true);
  else S.excepciones = excepciones.data || [];
}

// Copia de seguridad local diaria con los datos visibles para este usuario.
async function backupAutomatico() {
  try {
    await window.api.saveBackup(JSON.stringify({
      fecha: new Date().toISOString(),
      usuario: S.profesor?.email,
      alumnos: S.alumnos,
      recibos: S.recibos,
      talleres: S.talleres,
      tallerAlumnos: S.tallerAlumnos,
      tallerRecibos: S.tallerRecibos,
      tallerPagos: S.tallerPagos
    }, null, 2));
  } catch { /* el backup nunca debe bloquear el uso de la app */ }
}

async function cargarAlumnos() {
  // Por apellido (con el nombre completo como segundo criterio, para
  // ordenar entre sí a los hermanos que comparten apellido) — así se ven
  // los hermanos juntos y controlados de un vistazo en el listado.
  const { data, error } = await S.sb.from('alumnos')
    .select('*, matriculas(*, asignaturas(nombre, color))')
    .order('apellidos', { nullsFirst: false })
    .order('nombre');
  if (error) return avisar('Error cargando alumnos: ' + error.message, true);
  S.alumnos = data || [];
}

// Mismo criterio que la carga (apellido, luego nombre completo como
// desempate) para los listados que se ordenan aparte en memoria.
function compararAlumnosPorApellido(a, b) {
  return (a.apellidos || '').localeCompare(b.apellidos || '') || (a.nombre || '').localeCompare(b.nombre || '');
}

// Pagos parciales de los recibos aún sin cobrar del todo, sin haberles mandado
// justificante todavía (recibo_pagos.justificante_enviado_en vacío).
function pagosSinJustificanteDe(reciboId) {
  return S.reciboPagos.filter(p => p.recibo_id === reciboId && !p.justificante_enviado_en);
}
// Parte de lo pagado de un recibo que NO consta como pagos (recibo_pagos):
// pagos parciales que se anotaron con la versión anterior de la app, que solo
// guardaba un importe suelto — sin cuenta, sin fecha, sin pasar por Ingresos y
// gastos, y sin que nadie les haya mandado nunca justificante. Es 0 en todo
// recibo anotado con la versión nueva.
function parcialSinDetalle(r) {
  const suma = S.reciboPagos.filter(p => p.recibo_id === r.id).reduce((s, p) => s + Number(p.importe), 0);
  const d = Math.round((Number(r.importe_parcial || 0) - suma) * 100) / 100;
  return d > 0.005 ? d : 0;
}
// Cuántos pagos de este recibo siguen sin justificante enviado (lo anotado sin
// detalle cuenta como uno más: nunca se ha avisado de ello).
function nPagosSinAvisar(r) {
  return pagosSinJustificanteDe(r.id).length + (parcialSinDetalle(r) > 0 ? 1 : 0);
}
// Etiqueta de las listas para un recibo con pagos parciales: cuántos pagos
// están sin avisar (rojo) o que ya está todo avisado (verde).
function chipJustificanteParcial(r) {
  const n = nPagosSinAvisar(r);
  return n
    ? `<span class="chip justificante-no" title="Hay pagos de este recibo a los que todavía no se ha mandado el justificante">⚠ ${n} pago${n === 1 ? '' : 's'} sin justificante</span>`
    : '<span class="chip justificante-si" title="Todos los pagos de este recibo ya tienen su justificante enviado">✓ Justificante enviado</span>';
}

// Cuenta(s) en las que se cobró un recibo: si se cobró en varios pagos
// (recibo_pagos) pueden ser las dos, p. ej. "Efectivo + Banco".
function textoCuentas(r) {
  const deLosPagos = S.reciboPagos.filter(p => p.recibo_id === r.id).map(p => p.cuenta);
  const cuentas = deLosPagos.length ? ['efectivo', 'banco'].filter(c => deLosPagos.includes(c)) : (r.cuenta ? [r.cuenta] : []);
  return cuentas.map(c => c === 'banco' ? 'Banco' : 'Efectivo').join(' + ');
}

async function cargarRecibos() {
  const [{ data, error }, resPagos] = await Promise.all([
    // profesores!recibos_profesor_id_fkey: ahora que recibos tiene una SEGUNDA
    // FK a profesores (cobrado_por), hay que decir cuál de las dos es
    // "profesores(nombre)" o PostgREST la da por ambigua (PGRST201) y esta
    // consulta entera falla — se queda sin cargar NINGÚN recibo, para nadie.
    // Sigue siendo el profesor titular del recibo, no quien lo cobró.
    S.sb.from('recibos')
      .select('*, alumnos(nombre, telefono, tutor_telefono, tutor_nombre, facturacion_nombre, madre_nombre, madre_telefono, padre_nombre, padre_telefono), profesores!recibos_profesor_id_fkey(nombre)')
      .order('created_at', { ascending: false }),
    S.sb.from('recibo_pagos').select('id, recibo_id, importe, cuenta, fecha, creado_por, created_at, justificante_enviado_en, justificante_enviado_por')
      .order('created_at')
  ]);
  if (error) return avisar('Error cargando recibos: ' + error.message, true);
  if (resPagos.error) avisar('Error cargando los pagos de los recibos: ' + resPagos.error.message, true);
  else S.reciboPagos = resPagos.data || [];
  // Si el alumno o el profesor de un recibo se borraron de verdad (ver
  // borrar_alumno/borrar_profesor), el embed de Supabase llega a null — se
  // rellena aquí con el nombre guardado en el propio recibo (alumno_nombre/
  // profesor_nombre, copiado al crearlo) para que el resto de la app siga
  // mostrando de quién era sin tener que tocar cada pantalla una por una.
  for (const r of data || []) {
    if (!r.alumnos) r.alumnos = { nombre: `${r.alumno_nombre || 'Alumno'} (eliminado)` };
    if (!r.profesores) r.profesores = { nombre: `${r.profesor_nombre || 'Profesor'} (eliminado)` };
  }
  S.recibos = data || [];
}

// ---------------------------------------------------------------- setup / login

function renderSetup() {
  $app().innerHTML = `
  <div class="centrado">
    <div class="tarjeta login">
      <div class="marca">Curiosamente<span class="lapiz"></span></div>
      <p class="sub">tu centro de estudios</p>
      <h2>Configuración inicial</h2>
      <p class="ayuda">Introduce los datos del proyecto Supabase de la academia.
      Solo hay que hacerlo una vez por ordenador.</p>
      <label>URL del proyecto
        <input id="cfg-url" type="text" placeholder="https://xxxx.supabase.co" value="${e(S.cfg.supabaseUrl || '')}">
      </label>
      <label>Clave pública (anon / publishable)
        <input id="cfg-key" type="text" placeholder="sb_publishable_... o eyJ...">
      </label>
      <button class="btn primario" id="cfg-guardar">Guardar y continuar</button>
      <p id="msg" class="error"></p>
    </div>
  </div>`;
  document.getElementById('cfg-guardar').onclick = async () => {
    const supabaseUrl = document.getElementById('cfg-url').value.trim();
    const supabaseKey = document.getElementById('cfg-key').value.trim();
    if (!supabaseUrl || !supabaseKey) {
      document.getElementById('msg').textContent = 'Rellena los dos campos.';
      return;
    }
    S.cfg = await window.api.setConfig({ supabaseUrl, supabaseKey });
    init();
  };
}

// Pantalla completa que obliga a actualizar: se dispara en cuanto el proceso
// principal avisa de que ya hay una versión descargada y lista para instalar.
// Bloqueo por desconexión: en vez de dejar navegar por una app que va a
// fallar en cada acción sin internet, se tapa todo con un aviso claro
// hasta que vuelva la conexión — sola, sin tener que recargar nada.
let conectado = true;

function mostrarPantallaSinConexion() {
  $app().innerHTML = `
  <div class="centrado">
    <div class="tarjeta login">
      ${logoHtml()}
      <p class="sub">tu centro de estudios</p>
      <h2>Sin conexión</h2>
      <p class="ayuda">Se ha perdido la conexión a internet. La app se recupera sola en cuanto vuelva.</p>
    </div>
  </div>`;
}

// Pantalla completa (igual de bloqueante que la de "Sin conexión") cuando un
// admin te acaba de hacer o quitar administrador mientras tenías la app
// abierta: en vez de intentar parchear en caliente todo lo que depende de
// es_admin (finanzas, gestión de profesores...), se fuerza un reinicio limpio.
function mostrarPantallaReinicioAdmin(esAdminNuevo) {
  $app().innerHTML = `
  <div class="centrado">
    <div class="tarjeta login">
      ${logoHtml()}
      <p class="sub">tu centro de estudios</p>
      <h2>Tus permisos han cambiado</h2>
      <p class="ayuda">${esAdminNuevo
        ? 'Un administrador te acaba de dar permisos de administrador.'
        : 'Un administrador te acaba de quitar los permisos de administrador.'}
      Reinicia la app para que se apliquen bien.</p>
      <button class="btn primario" id="btn-reiniciar-admin" style="margin-top:14px; width:100%">Reiniciar ahora</button>
    </div>
  </div>`;
  document.getElementById('btn-reiniciar-admin').onclick = () => window.api.restartApp();
}

function marcarDesconectado() {
  if (!conectado) return; // ya se sabía, no repintar de más
  conectado = false;
  mostrarPantallaSinConexion();
}

function marcarConectado() {
  if (conectado) return;
  conectado = true;
  // Puede haberse perdido algo mientras tanto: recarga todo si hay sesión;
  // si no, vuelve al login tal cual.
  if (S.session) cargarTodo().then(renderMain).catch(() => {});
  else renderLogin();
}

function mostrarPantallaActualizacion(version) {
  $app().innerHTML = `
  <div class="centrado">
    <div class="tarjeta login">
      ${logoHtml()}
      <p class="sub">tu centro de estudios</p>
      <h2>Hay una versión nueva</h2>
      <p class="ayuda">La versión ${e(version)} ya está descargada. Actualiza para seguir usando la app con las últimas mejoras.</p>
      <button class="btn primario" id="actualizar-btn">Actualizar</button>
    </div>
  </div>`;
  document.getElementById('actualizar-btn').onclick = (ev) => {
    ev.target.disabled = true;
    ev.target.textContent = 'Actualizando…';
    window.api.instalarActualizacion();
  };
}

// Si hay un modal abierto (una ficha a medio editar, un recibo a medio
// generar…) se espera a que se cierre antes de tapar la pantalla entera:
// cerrarModal() se encarga de mostrarla en cuanto quede libre.
function avisoActualizacionPendiente(version, necesitaReinicioLimpio) {
  S.actualizacionPendiente = version;
  S.actualizacionNecesitaReinicio = Boolean(necesitaReinicioLimpio);
  const modalAbierto = document.getElementById('modal-raiz')?.innerHTML.trim();
  if (!modalAbierto) mostrarOReiniciar();
}

// En Mac, la segunda actualización descargada en la misma sesión abierta no
// se aplica bien con el botón normal (ver el aviso en main.js) — en vez de
// ofrecerlo, se reinicia la app sola y silenciosa: el proceso nuevo vuelve a
// contar como "primera vez" y ahí el botón de siempre ya funciona fiable.
function mostrarOReiniciar() {
  if (S.actualizacionNecesitaReinicio) window.api.restartApp();
  else mostrarPantallaActualizacion(S.actualizacionPendiente);
}

function logoHtml(clase = 'logo-login') {
  return S.logoBase64
    ? `<img class="${clase}" src="data:image/png;base64,${S.logoBase64}" alt="Curiosamente">`
    : `<div class="marca">Curiosamente<span class="lapiz"></span></div>`;
}

function renderLogin() {
  $app().innerHTML = `
  <div class="centrado">
    <div class="tarjeta login">
      ${logoHtml()}
      <p class="sub">tu centro de estudios</p>
      <h2>Iniciar sesión</h2>
      <label>Email <input id="login-email" type="email" autocomplete="username"></label>
      <label>Contraseña
        <span class="campo-pass">
          <input id="login-pass" type="password" autocomplete="current-password">
          <button type="button" class="ver-pass" id="ver-pass" title="Ver contraseña">👁</button>
        </span>
      </label>
      <label class="check-inline" style="margin-top:6px">
        <input type="checkbox" id="login-recordar"> Recordar sesión en este ordenador
      </label>
      <button class="btn primario" id="login-btn">Entrar</button>
      <p id="msg" class="error"></p>
    </div>
  </div>`;
  const $pass = document.getElementById('login-pass');
  document.getElementById('ver-pass').onclick = (ev) => {
    const visible = $pass.type === 'text';
    $pass.type = visible ? 'password' : 'text';
    ev.currentTarget.textContent = visible ? '👁' : '🙈';
    $pass.focus();
  };
  // Si se guardó el email/contraseña la última vez ("Recordar sesión"), se
  // rellenan solos en cuanto llegan (lectura local, casi instantánea) — no
  // hace falta esperar a esto para pintar la pantalla de login.
  window.api.cargarCredenciales().then((cred) => {
    const $email = document.getElementById('login-email');
    if (!cred || !$email) return;
    $email.value = cred.email;
    $pass.value = cred.password;
    document.getElementById('login-recordar').checked = true;
  });
  const entrar = async () => {
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-pass').value;
    const recordar = document.getElementById('login-recordar').checked;
    const btn = document.getElementById('login-btn');
    btn.disabled = true; btn.textContent = 'Entrando…';
    const { data, error } = await S.sb.auth.signInWithPassword({ email, password });
    if (error) {
      btn.disabled = false; btn.textContent = 'Entrar';
      document.getElementById('msg').textContent =
        error.message === 'Invalid login credentials' ? 'Email o contraseña incorrectos.'
          : /banned/i.test(error.message) ? 'Tu acceso está desactivado. Habla con la academia.'
            : error.message;
      return;
    }
    // Se guarda/borra DESPUÉS de confirmar que el login es correcto: así
    // nunca se recuerda una contraseña equivocada.
    if (recordar) await window.api.guardarCredenciales(email, password);
    else await window.api.borrarCredenciales();
    S.session = data.session;
    // Por si se publicó una versión nueva mientras esta sesión estaba
    // cerrada (por inactividad, por ejemplo) y no hubo ningún cambio en
    // tiempo real después para avisar solo: se comprueba también aquí,
    // en cada inicio de sesión, aunque el proceso no se haya reiniciado.
    window.api.comprobarActualizacionesAhora();
    try {
      await cargarTodo();
      renderMain();
    } catch { /* expulsado por baja: ya se muestra el login */ }
  };
  document.getElementById('login-btn').onclick = entrar;
  document.getElementById('login-pass').onkeydown = (ev) => { if (ev.key === 'Enter') entrar(); };
}

// ---------------------------------------------------------------- layout principal

function renderMain() {
  const esAdmin = S.profesor?.es_admin;
  $app().innerHTML = `
  <header>
    <div class="marca chica">
      ${S.logoBase64 ? `<img class="logo-mini" src="data:image/png;base64,${S.logoBase64}" alt="">` : ''}
      Curiosamente<span class="lapiz"></span>
    </div>
    <nav>
      <button data-v="inicio" class="tab ${S.vista === 'inicio' ? 'activa' : ''}">Inicio</button>
      <button data-v="alumnos" class="tab ${S.vista === 'alumnos' ? 'activa' : ''}">Alumnos</button>
      <button data-v="clases" class="tab ${S.vista === 'clases' ? 'activa' : ''}">Clases</button>
      <button data-v="horario" class="tab ${S.vista === 'horario' ? 'activa' : ''}">Horario</button>
      <button data-v="recibos" class="tab ${S.vista === 'recibos' ? 'activa' : ''}">Recibos</button>
      ${esAdmin ? `<button data-v="talleres" class="tab ${S.vista === 'talleres' ? 'activa' : ''}">Talleres</button>` : ''}
      <button data-v="notas" class="tab ${S.vista === 'notas' ? 'activa' : ''}">Notas</button>
      <button data-v="profesores" class="tab ${S.vista === 'profesores' ? 'activa' : ''}">Profesores</button>
      ${esAdmin ? `<button data-v="mensajes" class="tab ${S.vista === 'mensajes' ? 'activa' : ''}">Mensajes</button>` : ''}
      ${esAdmin ? `<button data-v="finanzas" class="tab ${S.vista === 'finanzas' ? 'activa' : ''}">Ingresos y gastos</button>` : ''}
      ${esAdmin ? `<button data-v="reestructuracion" class="tab ${S.vista === 'reestructuracion' ? 'activa' : ''}">Reestructuración</button>` : ''}
      <button data-v="ajustes" class="tab ${S.vista === 'ajustes' ? 'activa' : ''}">Ajustes</button>
    </nav>
    <div class="usuario">
      <span>${e(S.profesor?.nombre || '')}${S.profesor?.es_desarrollador
        ? ' <span class="chip desarrollador">Desarrollador</span>'
        : (esAdmin ? ' · admin' : '')}</span>
      <button class="btn liso" id="logout">Salir</button>
    </div>
  </header>
  <main id="contenido"></main>
  <div id="modal-raiz"></div>
  <div id="toast"></div>`;
  document.querySelectorAll('.tab').forEach(b => b.onclick = () => { S.vista = b.dataset.v; renderMain(); });
  document.getElementById('logout').onclick = () => cerrarSesion();
  renderVistaActual();
}

// Compartido por el botón "Salir" y el cierre automático por inactividad.
async function cerrarSesion(mensaje) {
  detenerTiempoReal();
  detenerControlInactividad();
  await S.sb.auth.signOut();
  reiniciarEstadoSesion();
  renderLogin();
  if (mensaje) setTimeout(() => {
    const m = document.getElementById('msg');
    if (m) m.textContent = mensaje;
  }, 0);
}

// Repinta solo la pestaña actual (sin reconstruir cabecera/menú), usada tanto
// al cambiar de pestaña como al recibir un cambio en tiempo real de otro equipo.
function renderVistaActual() {
  if (S.vista === 'inicio') renderInicio();
  else if (S.vista === 'alumnos') renderAlumnos();
  else if (S.vista === 'clases') renderClases();
  else if (S.vista === 'horario') renderHorario();
  else if (S.vista === 'recibos') renderRecibos();
  else if (S.vista === 'notas') renderNotas();
  else if (S.vista === 'profesores') renderProfesores();
  else if (S.vista === 'mensajes') renderMensajes();
  else if (S.vista === 'talleres') renderTalleres();
  else if (S.vista === 'finanzas') renderFinanzas();
  else if (S.vista === 'reestructuracion') renderReestructuracion();
  else if (S.vista === 'admin-revisor') renderAdminRevisor();
  else if (S.vista === 'informacion-alumnado') renderInformacionAlumnado();
  else renderAjustes();
}

// ---------------------------------------------------------------- portada

function renderInicio() {
  const hoy = new Date();
  const diaHoy = ((hoy.getDay() + 6) % 7) + 1; // 1=lunes … 7=domingo
  const fecha = `${DIAS[diaHoy - 1]}, ${hoy.getDate()} de ${MESES[hoy.getMonth()].toLowerCase()} de ${hoy.getFullYear()}`;

  // Cada profesor cuenta solo sus propios alumnos, los de sus matrículas de
  // verdad (el admin, todos) — no basta con dar la asignatura: puede ser
  // compartida con otro profesor. La base de datos completa se ve en Alumnos
  // marcando "Toda la academia".
  const misAlumnosActivos = S.alumnos.filter(a =>
    a.estado === 'activo' && (S.profesor?.es_admin || misMatriculas(a).length > 0));
  const activos = misAlumnosActivos.length;
  // Para la tarjeta "Información alumnado": a cuántos de mis alumnos les
  // falta entregar y a cuántos les falta firmar ALGUNO de los 3 documentos
  // (circular, redes, intolerancias), por separado. Un mismo alumno puede
  // contar en los dos a la vez, o en uno por un documento y no por otro.
  const sinEntregar = misAlumnosActivos.filter(a =>
    !a.entregado_circular || !a.entregado_redes || !a.entregado_intolerancias).length;
  const sinFirmar = misAlumnosActivos.filter(a =>
    !a.firmado_circular || !a.firmado_redes || !a.firmado_intolerancias).length;
  // Faltas de las clases propias (faltas_alumnos.profesor_id, copiado al
  // marcarlas — no depende de a quién esté asignada la clase AHORA MISMO).
  const misFaltas = S.faltas.filter(f => f.profesor_id === S.profesor?.id);
  const mesActualClave = claveMes(new Date().toISOString());
  const faltasEsteMes = misFaltas.filter(f => claveMes(f.fecha) === mesActualClave);
  const pendientes = S.recibos.filter(r => r.estado !== 'pagado');
  const totalPendiente = pendientes.reduce((s, r) => s + Number(r.importe), 0);
  // Siempre las clases de quien ha entrado, nunca las del filtro compartido
  // de Clases/Horario/Recibos (S.filtros.profesor) — si no, un admin que
  // hubiera mirado el horario de otro profesor vería esas clases "de hoy"
  // coladas en su propia portada.
  const clasesHoy = [];
  for (const c of S.clases.filter(c2 => c2.profesor_id === S.profesor?.id)) {
    for (const h of c.clase_horarios || []) {
      if (h.dia_semana === diaHoy) clasesHoy.push({ ...h, clase: c });
    }
  }
  clasesHoy.sort((a, b) => String(a.hora).localeCompare(String(b.hora)));

  // Avisos solo para el administrador: fichas sin precio, modificaciones de
  // horas sin revisar, altas tardías con recibo pendiente de generar a mano,
  // y recibos ya marcados pagados (por cualquier profesor) que faltan por
  // mandar el justificante — solo el admin tiene acceso al envío.
  const esAdmin = S.profesor?.es_admin;
  const daClases = S.profesor?.da_clases !== false;
  const fichasIncompletas = esAdmin ? fichasParaAdmin() : [];
  const modificacionesSinVer = esAdmin ? cambiosParaAdmin() : [];
  const altasFueraDeFecha = esAdmin ? altasFueraDeFechaParaAdmin() : [];
  const reactivacionesSinVer = esAdmin ? reactivacionesParaAdmin() : [];
  const bajasAsignaturaSinVer = esAdmin ? bajasAsignaturaParaAdmin() : [];
  // Igual que los demás avisos: los pendientes, más los que ya mandó el otro
  // admin (con "Justificante enviado por X" hasta que se marquen como vistos).
  const pagadosPorEnviar = esAdmin ? pagadosPorEnviarParaAdmin() : [];
  const pagosParciales = esAdmin ? pagosParcialesParaAdmin() : [];
  // A petición de Judith: que los cobros de OTRO admin (Dani) se vean igual
  // que los de un profesor normal — aquí no hay nada que hacer, es solo para
  // que se enteren.
  const cobrosAdmin = esAdmin ? cobrosAdminParaAdmin() : [];

  document.getElementById('contenido').innerHTML = `
  <div class="portada">
    <div class="portada-marca">
      ${S.logoBase64
        ? `<img class="logo-portada" src="data:image/png;base64,${S.logoBase64}" alt="Curiosamente">`
        : `<div class="marca grande">Curiosamente<span class="lapiz lapiz-grande"></span></div>`}
      <p class="portada-sub">tu centro de estudios</p>
    </div>
    <p class="portada-hola">Hola, <strong>${e(S.profesor?.nombre || '')}</strong> · ${e(fecha)}</p>
    ${esAdmin ? `
    <div class="portada-cards" style="margin-bottom:10px">
      <div class="portada-card admin-revisor" id="pc-admin-revisor">
        <div class="pc-titulo">ADMIN REVISOR</div>
        <div class="pc-detalle">Vista completa de la academia, mes a mes</div>
      </div>
    </div>` : ''}
    <div class="portada-cards">
      ${daClases ? `
      <div class="portada-card" data-ir="horario">
        <div class="pc-num">${clasesHoy.length}</div>
        <div class="pc-titulo">clase${clasesHoy.length === 1 ? '' : 's'} hoy</div>
        <div class="pc-detalle">${clasesHoy.length
          ? e(clasesHoy.slice(0, 3).map(s => `${horaCorta(s.hora)} ${s.clase.nombre}`).join(' · ')) + (clasesHoy.length > 3 ? '…' : '')
          : 'Nada en el horario de hoy'}</div>
      </div>` : ''}
      <div class="portada-card" data-ir="alumnos">
        <div class="pc-num">${activos}</div>
        <div class="pc-titulo">alumno${activos === 1 ? '' : 's'} activo${activos === 1 ? '' : 's'}</div>
        <div class="pc-detalle">Ver la base de datos</div>
      </div>
      <div class="portada-card ${(sinEntregar || sinFirmar) ? 'alerta' : ''}" data-ir="informacion-alumnado">
        <div class="pc-num-doble">
          <div><span class="pc-num">${sinEntregar}</span><span class="pc-num-etq">por entregar</span></div>
          <div><span class="pc-num">${sinFirmar}</span><span class="pc-num-etq">por firmar</span></div>
        </div>
        <div class="pc-titulo">Información alumnado</div>
      </div>
      ${daClases ? `
      <div class="portada-card" id="pc-faltas">
        <div class="pc-num">${faltasEsteMes.length}</div>
        <div class="pc-titulo">falta${faltasEsteMes.length === 1 ? '' : 's'} este mes</div>
        <div class="pc-detalle">${faltasEsteMes.length ? 'Ver quién y cuándo' : 'Nadie ha faltado 🎉'}</div>
      </div>` : ''}
      <div class="portada-card ${pendientes.length ? 'alerta' : ''}" data-ir="recibos">
        <div class="pc-num">${pendientes.length}</div>
        <div class="pc-titulo">recibo${pendientes.length === 1 ? '' : 's'} pendiente${pendientes.length === 1 ? '' : 's'}</div>
        <div class="pc-detalle">${!pendientes.length ? 'Todo cobrado 🎉' : esAdmin ? formatoImporte(totalPendiente) + '€ por cobrar' : 'Ver quién falta'}</div>
      </div>
      <div class="portada-card" data-ir="notas">
        <div class="pc-num">${S.notas.length}</div>
        <div class="pc-titulo">nota${S.notas.length === 1 ? '' : 's'}</div>
        <div class="pc-detalle">Tus pósits</div>
      </div>
    </div>
    ${esAdmin && (fichasIncompletas.length || modificacionesSinVer.length || altasFueraDeFecha.length || reactivacionesSinVer.length || bajasAsignaturaSinVer.length || pagadosPorEnviar.length || pagosParciales.length || cobrosAdmin.length) ? `
    <h3 class="seccion" style="margin-top:28px">Pendiente de revisar</h3>
    <div class="portada-cards">
      ${cobrosAdmin.length ? `
      <div class="portada-card alerta" id="pc-cobros-admin">
        <div class="pc-num">${cobrosAdmin.length}</div>
        <div class="pc-titulo">cobro${cobrosAdmin.length === 1 ? '' : 's'} de otro admin</div>
        <div class="pc-detalle">Solo para que los veas</div>
      </div>` : ''}
      ${pagadosPorEnviar.length ? `
      <div class="portada-card alerta" id="pc-pagados-enviar">
        <div class="pc-num">${pagadosPorEnviar.length}</div>
        <div class="pc-titulo">recibo${pagadosPorEnviar.length === 1 ? '' : 's'} cobrado${pagadosPorEnviar.length === 1 ? '' : 's'} por enviar</div>
        <div class="pc-detalle">Un profesor ha marcado un pago: manda el justificante</div>
      </div>` : ''}
      ${pagosParciales.length ? `
      <div class="portada-card alerta" id="pc-pagos-parciales">
        <div class="pc-num">${pagosParciales.length}</div>
        <div class="pc-titulo">pago${pagosParciales.length === 1 ? '' : 's'} parcial${pagosParciales.length === 1 ? '' : 'es'}</div>
        <div class="pc-detalle">Avísales de cuánto llevan pagado</div>
      </div>` : ''}
      ${fichasIncompletas.length ? `
      <div class="portada-card alerta" id="pc-fichas">
        <div class="pc-num">${fichasIncompletas.length}</div>
        <div class="pc-titulo">ficha${fichasIncompletas.length === 1 ? '' : 's'} sin precio</div>
        <div class="pc-detalle">Completar para que se generen sus recibos</div>
      </div>` : ''}
      ${modificacionesSinVer.length ? `
      <div class="portada-card alerta" id="pc-modificaciones">
        <div class="pc-num">${modificacionesSinVer.length}</div>
        <div class="pc-titulo">modificación${modificacionesSinVer.length === 1 ? '' : 'es'} horas alumnos</div>
        <div class="pc-detalle">Un profesor ha cambiado las horas de un alumno</div>
      </div>` : ''}
      ${altasFueraDeFecha.length ? `
      <div class="portada-card alerta" id="pc-fuera-fecha">
        <div class="pc-num">${altasFueraDeFecha.length}</div>
        <div class="pc-titulo">recibo${altasFueraDeFecha.length === 1 ? '' : 's'} de este mes sin generar</div>
        <div class="pc-detalle">Revisa que no falte nadie por facturar</div>
      </div>` : ''}
      ${reactivacionesSinVer.length ? `
      <div class="portada-card alerta" id="pc-reactivaciones">
        <div class="pc-num">${reactivacionesSinVer.length}</div>
        <div class="pc-titulo">alumno${reactivacionesSinVer.length === 1 ? '' : 's'} reactivado${reactivacionesSinVer.length === 1 ? '' : 's'}</div>
        <div class="pc-detalle">Un profesor ha reactivado a un alumno</div>
      </div>` : ''}
      ${bajasAsignaturaSinVer.length ? `
      <div class="portada-card alerta" id="pc-bajas-asignatura">
        <div class="pc-num">${bajasAsignaturaSinVer.length}</div>
        <div class="pc-titulo">baja${bajasAsignaturaSinVer.length === 1 ? '' : 's'} de asignatura</div>
        <div class="pc-detalle">Un profesor ha dado de baja a un alumno de una asignatura: revisa el precio</div>
      </div>` : ''}
    </div>` : ''}
    <section class="mov-panel" id="panel-mov"></section>
  </div>`;
  pintarPanelMovimientos();

  document.querySelectorAll('[data-ir]').forEach(c => c.onclick = () => {
    S.vista = c.dataset.ir;
    renderMain();
  });
  const pcAdminRevisor = document.getElementById('pc-admin-revisor');
  if (pcAdminRevisor) pcAdminRevisor.onclick = () => { S.vista = 'admin-revisor'; renderMain(); };
  const pcFichas = document.getElementById('pc-fichas');
  if (pcFichas) pcFichas.onclick = () => modalFichasIncompletas(fichasIncompletas);
  const pcMod = document.getElementById('pc-modificaciones');
  if (pcMod) pcMod.onclick = () => modalModificacionesSinVer(modificacionesSinVer);
  const pcFuera = document.getElementById('pc-fuera-fecha');
  if (pcFuera) pcFuera.onclick = () => modalRecibosFueraDeFecha(altasFueraDeFecha);
  const pcReact = document.getElementById('pc-reactivaciones');
  if (pcReact) pcReact.onclick = () => modalReactivacionesSinVer(reactivacionesSinVer);
  const pcBajasAsig = document.getElementById('pc-bajas-asignatura');
  if (pcBajasAsig) pcBajasAsig.onclick = () => modalBajasAsignaturaSinVer(bajasAsignaturaSinVer);
  const pcPagados = document.getElementById('pc-pagados-enviar');
  if (pcPagados) pcPagados.onclick = () => modalPagadosPorEnviar(pagadosPorEnviar);
  const pcFaltas = document.getElementById('pc-faltas');
  if (pcFaltas) pcFaltas.onclick = () => modalFaltasAlumnos(misFaltas);
  const pcPagosParciales = document.getElementById('pc-pagos-parciales');
  if (pcPagosParciales) pcPagosParciales.onclick = () => modalPagosParcialesSinEnviar(pagosParciales);
  const pcCobrosAdmin = document.getElementById('pc-cobros-admin');
  if (pcCobrosAdmin) pcCobrosAdmin.onclick = () => modalCobrosAdmin(cobrosAdmin);
}

// ------------------------------------------------------- admin revisor ----
// Vista de solo lectura, solo para el admin: toda la academia de un vistazo,
// mes a mes, sin ir pestaña por pestaña. Junta las mismas 5 categorías que
// ya existen repartidas en Recibos, más los alumnos que ni siquiera tienen
// recibo generado ese mes — nada de acciones desde aquí, es un panel de
// revisión, no de gestión (para eso ya está la pestaña Recibos).

// Mismo criterio que candidataAltaFueraDeFecha(), pero para un mes cualquiera
// en vez de "hoy" — usa el estado ACTUAL del alumno (no hay histórico de
// bajas/altas), así que para meses pasados es una aproximación razonable,
// no un dato exacto.
function alumnosSinReciboDelMes(mes) {
  const mesNum = Number(mes.split('-')[1]);
  if ([7, 8].includes(mesNum)) return []; // julio/agosto, sin actividad
  return S.alumnos.filter(a => {
    if (a.empieza_proximo_mes) return false;
    if (a.estado !== 'activo') return false;
    if (!(a.matriculas || []).some(m => m.tipo_tarifa === 'mes' && m.tarifa != null)) return false;
    return !S.recibos.some(r => r.alumno_id === a.id && (r.periodos || []).includes(mes));
  });
}

function profesoresDeAlumno(a) {
  const asigIds = new Set((a.matriculas || []).map(m => m.asignatura_id));
  const ids = new Set(S.profAsig.filter(x => asigIds.has(x.asignatura_id)).map(x => x.profesor_id));
  const nombres = [...ids].map(id => S.profesores.find(p => p.id === id)?.nombre).filter(Boolean);
  return nombres.length ? nombres.join(', ') : '—';
}

// Teléfono(s) de un alumno para el panel Admin Revisor: el de siempre, o los
// dos (madre y padre, cada uno en su línea) si tiene los padres separados.
function telefonosRevisor(a) {
  if (!a) return '—';
  if (a.padres_separados && (a.madre_telefono || a.padre_telefono)) {
    return [a.madre_telefono && `Madre: ${a.madre_telefono}`, a.padre_telefono && `Padre: ${a.padre_telefono}`]
      .filter(Boolean).map(t => e(t)).join('<br>');
  }
  return e(a.telefono || a.tutor_telefono || '—');
}

function filaRevisorRecibo(r) {
  const estado = estadoRecibo(r, r.estado === 'pagado');
  return `<tr>
    <td><strong>${e(r.alumnos?.nombre || '')}</strong> ${chipHermanastros(nombresHermanastrosDe(r.alumno_id))}<br><small>R-${String(r.referencia).padStart(5, '0')}</small></td>
    <td class="rej-tel">${telefonosRevisor(S.alumnos.find(a => a.id === r.alumno_id))}</td>
    <td>${e(r.profesor_titular_nombre || r.profesores?.nombre || '—')}</td>
    <td>${e(r.concepto)}</td>
    <td><strong>${formatoImporte(r.importe)}€</strong></td>
    <td><div class="estado-chips">
      <span class="chip ${estado.clase}">${estado.texto}</span>
      ${r.importe_parcial && r.estado !== 'pagado' ? `<span class="chip pago-parcial" title="Ya han pagado ${formatoImporte(r.importe_parcial)}€ de ${formatoImporte(r.importe)}€">Quedan ${formatoImporte(r.importe - r.importe_parcial)}€</span> ${chipJustificanteParcial(r)}` : ''}
    </div></td>
  </tr>`;
}

function filaRevisorSinRecibo(a) {
  return `<tr>
    <td><strong>${e(a.nombre)}</strong></td>
    <td class="rej-tel">${telefonosRevisor(a)}</td>
    <td>${e(profesoresDeAlumno(a))}</td>
    <td colspan="2">—</td>
    <td><span class="chip pendiente">Sin recibo generado</span></td>
  </tr>`;
}

// Talleres en el resumen del mes (aparte de las mensualidades): lo cobrado
// ESE mes (los talleres cuentan cuando se cobran) y lo que sigue pendiente de
// semanas de ese mes.
function revisorTalleresDelMes(mes) {
  const conDinero = S.tallerRecibos.filter(r => cobradoEnMes(r, S.tallerPagos, mes) > 0);
  const pendientes = S.tallerRecibos.filter(r => r.estado !== 'pagado'
    && diasDeTramos(r.tramos).some(d => claveMes(d) === mes));
  // (cobrado gratis en el mes: no mueve dinero, pero también se enseña)
  const gratis = S.tallerRecibos.filter(r => r.estado === 'pagado' && !Number(r.importe) && claveMes(fechaISO(new Date(r.fecha_pago))) === mes);
  const lista = [...new Set([...pendientes, ...conDinero, ...gratis])];
  if (!lista.length) return '';
  const cobradoMes = conDinero.reduce((s, r) => s + cobradoEnMes(r, S.tallerPagos, mes), 0);
  const porCobrar = pendientes.reduce((s, r) => s + pendienteDe(r), 0);
  return `<h3 class="mes-seccion">🎨 Talleres <small>${formatoImporte(cobradoMes)}€ cobrados este mes${pendientes.length ? ` · ${formatoImporte(porCobrar)}€ pendientes` : ''}</small></h3>
    <table><thead><tr><th>Alumno / alumna</th><th>Taller</th><th>Fechas</th><th>Total</th><th>Estado</th></tr></thead>
    <tbody>${lista.map(r => `<tr>
      <td><strong>${e(nombreEnTaller(r))}</strong>${numeroTaller(r) ? `<br><small>${numeroTaller(r)}</small>` : ''}</td>
      <td>${chipTaller(r.taller_id)}</td>
      <td><small>${e(textoTramos(r.tramos))}</small></td>
      <td><strong>${formatoImporte(Number(r.importe))}€</strong></td>
      <td>${chipCortoTaller(r)}</td>
    </tr>`).join('')}</tbody></table>`;
}

function tablaRevisor(titulo, filasHtml) {
  if (!filasHtml.length) return '';
  return `<h3 class="mes-seccion">${titulo} <small>${filasHtml.length}</small></h3>
    <table><thead><tr><th>Alumno</th><th>Teléfono</th><th>Profesor</th><th>Concepto</th><th>Total</th><th>Estado</th></tr></thead>
    <tbody>${filasHtml.join('')}</tbody></table>`;
}

// Los 11 meses del curso, septiembre → julio (sin agosto: reutiliza
// mesesDelCurso()/cursoActual(), ya usadas en Ingresos y gastos, y le quita
// el último mes — agosto — porque aquí no interesa como columna).
function mesesCursoRevisor() {
  return mesesDelCurso(cursoActual()).slice(0, 11);
}
// Columnas de las rejillas "Pagos" y "Recibos": el mes actual y los dos
// siguientes de entrada — y a partir de ahí NUNCA se quita una columna ya
// mostrada, solo se añade la siguiente según pasan los meses, hasta llegar
// a julio.
function mesesVisiblesRevisor() {
  const curso = mesesCursoRevisor();
  const idx = curso.indexOf(claveMes(new Date().toISOString()));
  const limite = idx === -1 ? 2 : Math.min(idx + 2, curso.length - 1);
  return curso.slice(0, limite + 1);
}

// Recibo de un alumno que cubre un mes concreto (mismo criterio que
// reciboDelPeriodoActual, para cualquier mes en vez de solo "ahora").
function reciboDelAlumnoEnMes(alumnoId, mes) {
  return S.recibos.find(r => r.alumno_id === alumnoId && (r.periodos || []).includes(mes));
}
// Celda de la rejilla "Pagos": verde=cobrado del todo, naranja=pago
// parcial (con lo que falta en el título), rojo=nada pagado (haya recibo o
// no) — se recalcula siempre de recibos/recibo_pagos en vivo, así que
// deshacer un cobro o un pago parcial lo devuelve a rojo solo.
// Un mes que todavía no ha empezado no puede estar "sin pagar" de verdad
// (nadie debería nada todavía) — se enseña con un guion neutro en vez de la
// cruz roja, para no liarlo con un mes que sí tocaba y no se ha pagado. Si
// ya hay recibo aunque el mes no haya empezado (alguien se adelantó), se
// respeta su estado real en vez de ocultarlo.
function celdaFutura(mes) {
  return mes > claveMes(new Date().toISOString());
}
function celdaPago(alumnoId, mes) {
  const r = reciboDelAlumnoEnMes(alumnoId, mes);
  if (r?.estado === 'pagado') return '<span class="celda-grid celda-verde" title="Cobrado">✓</span>';
  if (r?.importe_parcial) return `<span class="celda-grid celda-naranja" title="Pago parcial — quedan ${formatoImporte(r.importe - r.importe_parcial)}€">✓</span>`;
  if (!r && celdaFutura(mes)) return '<span class="celda-grid celda-neutral" title="Este mes todavía no ha empezado">–</span>';
  return '<span class="celda-grid celda-roja" title="Sin pagar">✕</span>';
}
// Celda de la rejilla "Recibos": verde=generado y enviado, naranja=generado
// sin enviar, rojo=no generado — igual, en vivo desde recibos.
function celdaRecibo(alumnoId, mes) {
  const r = reciboDelAlumnoEnMes(alumnoId, mes);
  if (r?.fecha_envio_whatsapp) return '<span class="celda-grid celda-verde" title="Generado y enviado">✓</span>';
  if (r) return '<span class="celda-grid celda-naranja" title="Generado, falta enviar">✓</span>';
  if (celdaFutura(mes)) return '<span class="celda-grid celda-neutral" title="Este mes todavía no ha empezado">–</span>';
  return '<span class="celda-grid celda-roja" title="Recibo no generado">✕</span>';
}

function renderAdminRevisor() {
  if (!S.profesor?.es_admin) { S.vista = 'inicio'; renderInicio(); return; }
  const sub = S.vistaAdminRevisor || 'resumen';
  const filtroProf = S.filtroRevisorProfesor || '';

  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <button class="btn liso" id="ar-volver">← Inicio</button>
    <div class="segmentos">
      <button class="seg ${sub === 'resumen' ? 'activo' : ''}" data-sub-ar="resumen">Resumen</button>
      <button class="seg ${sub === 'pagos' ? 'activo' : ''}" data-sub-ar="pagos">Pagos</button>
      <button class="seg ${sub === 'recibos' ? 'activo' : ''}" data-sub-ar="recibos">Recibos</button>
    </div>
    <select id="ar-prof">
      <option value="">Toda la academia</option>
      ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === filtroProf ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
    </select>
    <span class="flex1"></span>
  </div>
  <div id="ar-cuerpo"></div>`;

  document.getElementById('ar-volver').onclick = () => { S.vista = 'inicio'; renderMain(); };
  document.querySelectorAll('[data-sub-ar]').forEach(b => b.onclick = () => { S.vistaAdminRevisor = b.dataset.subAr; renderAdminRevisor(); });
  document.getElementById('ar-prof').onchange = (ev) => { S.filtroRevisorProfesor = ev.target.value; renderAdminRevisor(); };

  if (sub === 'pagos') renderRevisorGrid('pagos', filtroProf);
  else if (sub === 'recibos') renderRevisorGrid('recibos', filtroProf);
  else renderRevisorResumen(filtroProf);
}

function renderRevisorResumen(filtroProf) {
  const meses = mesesConRecibos();
  const mesActual = claveMes(new Date().toISOString());
  if (!S.mesRevisor || !meses.includes(S.mesRevisor)) S.mesRevisor = meses.includes(mesActual) ? mesActual : (meses[0] || mesActual);
  const mes = S.mesRevisor;
  const esElMasReciente = mes === meses[0];
  const esElMasAntiguo = mes === meses[meses.length - 1];

  const recibosDelMes = juntarHermanastros(S.recibos.filter(r => reciboEsDelMes(r, mes)
    && (!filtroProf || (r.profesor_titular_ids || []).includes(filtroProf))), r => r.alumno_id);
  const sinRecibo = alumnosSinReciboDelMes(mes).filter(a => !filtroProf || matriculasDeProfesor(a, filtroProf).length > 0);

  const porEnviar = recibosDelMes.filter(r => r.estado !== 'pagado' && !r.importe_parcial && !r.fecha_envio_whatsapp);
  const pendientesPago = recibosDelMes.filter(r => r.estado !== 'pagado' && !r.importe_parcial && r.fecha_envio_whatsapp);
  const parciales = recibosDelMes.filter(r => r.estado !== 'pagado' && r.importe_parcial);
  const pagadosPorEnviar = recibosDelMes.filter(r => r.estado === 'pagado' && !r.fecha_envio_whatsapp_pago);
  const cobrados = recibosDelMes.filter(r => r.estado === 'pagado' && r.fecha_envio_whatsapp_pago);

  // Cobrado = lo de los recibos ya pagados + lo que llevan pagado los de pago parcial
  const totalCobrado = [...cobrados, ...pagadosPorEnviar].reduce((s, r) => s + Number(r.importe), 0)
    + parciales.reduce((s, r) => s + Number(r.importe_parcial), 0);
  const totalGeneral = recibosDelMes.reduce((s, r) => s + Number(r.importe), 0);
  const totalAlumnos = sinRecibo.length + recibosDelMes.length;

  document.getElementById('ar-cuerpo').innerHTML = `
  <div class="barra">
    <div class="mes-nav">
      <button class="btn chico liso" id="ar-mes-ant" ${esElMasAntiguo ? 'disabled' : ''}>‹</button>
      <select id="ar-mes">${meses.map(m => `<option value="${m}" ${m === mes ? 'selected' : ''}>${tituloMes(m)}</option>`).join('')}</select>
      <button class="btn chico liso" id="ar-mes-sig" ${esElMasReciente ? 'disabled' : ''}>›</button>
    </div>
    <span class="flex1"></span>
    <small class="ayuda">${totalAlumnos} alumno${totalAlumnos === 1 ? '' : 's'} · ${formatoImporte(totalCobrado)}€ cobrados de ${formatoImporte(totalGeneral)}€</small>
  </div>
  ${totalAlumnos === 0 ? '<div class="vacio">No hay nada que mostrar este mes.</div>' : ''}
  ${tablaRevisor('⚠ Sin recibo generado', sinRecibo.map(filaRevisorSinRecibo))}
  ${tablaRevisor('Pendientes de envío', porEnviar.map(filaRevisorRecibo))}
  ${tablaRevisor('Pendientes de pago', pendientesPago.map(filaRevisorRecibo))}
  ${tablaRevisor('Pagos parciales', parciales.map(filaRevisorRecibo))}
  ${tablaRevisor('Justificantes por enviar', pagadosPorEnviar.map(filaRevisorRecibo))}
  ${tablaRevisor('Cobrados', cobrados.map(filaRevisorRecibo))}
  ${filtroProf ? '' : revisorTalleresDelMes(mes)}`;

  const arMesAnt = document.getElementById('ar-mes-ant');
  const arMesSig = document.getElementById('ar-mes-sig');
  if (arMesAnt) arMesAnt.onclick = () => { S.mesRevisor = meses[meses.indexOf(mes) + 1]; renderAdminRevisor(); };
  if (arMesSig) arMesSig.onclick = () => { S.mesRevisor = meses[meses.indexOf(mes) - 1]; renderAdminRevisor(); };
  document.getElementById('ar-mes').onchange = (ev) => { S.mesRevisor = ev.target.value; renderAdminRevisor(); };
}

// Rejillas "Pagos"/"Recibos": todos los alumnos activos de la academia (o
// los de un profesor si se filtra) en filas, meses del curso en columnas.
// Solo lectura, sin ninguna acción — un vistazo para detectar huecos.
// Chip pequeño de leyenda: mismo estilo que las celdas de la rejilla, en
// tamaño reducido, con su etiqueta al lado.
function chipLeyenda(clase, simbolo, texto) {
  return `<span class="leyenda-item"><span class="celda-grid chico ${clase}">${simbolo}</span> ${texto}</span>`;
}
function leyendaRevisorGrid(tipo) {
  const items = tipo === 'pagos'
    ? [chipLeyenda('celda-verde', '✓', 'Cobrado'), chipLeyenda('celda-naranja', '✓', 'Pago parcial'), chipLeyenda('celda-roja', '✕', 'Sin pagar')]
    : [chipLeyenda('celda-verde', '✓', 'Generado y enviado'), chipLeyenda('celda-naranja', '✓', 'Generado, sin enviar'), chipLeyenda('celda-roja', '✕', 'No generado')];
  items.push(chipLeyenda('celda-neutral', '–', 'Mes sin empezar'));
  return `<div class="rejilla-leyenda">${items.join('')}</div>`;
}

function renderRevisorGrid(tipo, filtroProf) {
  const meses = mesesVisiblesRevisor();
  const alumnos = juntarHermanastros(S.alumnos
    .filter(a => a.estado === 'activo' && (!filtroProf || matriculasDeProfesor(a, filtroProf).length > 0))
    .slice().sort(compararAlumnosPorApellido), a => a.id);
  const celda = tipo === 'pagos' ? celdaPago : celdaRecibo;

  document.getElementById('ar-cuerpo').innerHTML = leyendaRevisorGrid(tipo) + (alumnos.length === 0
    ? '<div class="vacio">No hay alumnos que mostrar.</div>'
    : `<div class="rejilla-scroll"><table class="tabla-rejilla"><thead><tr>
        <th>Alumno</th>${tipo === 'pagos' ? '<th class="rej-tel">Teléfono</th>' : ''}${meses.map(m => `<th>${nombreCortoMes(m)} ${m.slice(2, 4)}</th>`).join('')}
      </tr></thead>
      <tbody>${alumnos.map(a => `<tr>
        <td><strong>${e(a.nombre)}</strong> ${chipHermanastros(nombresHermanastrosDe(a.id))}</td>
        ${tipo === 'pagos' ? `<td class="rej-tel">${telefonosRevisor(a)}</td>` : ''}
        ${meses.map(m => `<td>${celda(a.id, m)}</td>`).join('')}
      </tr>`).join('')}</tbody></table></div>`);
}

// Alumnos dados de alta este mes DESPUÉS del día 1 (fuera de la generación
// automática) que ya tienen precio fijado pero todavía no tienen recibo de
// este mes: hay que generárselo a mano una vez.
// Mes actual en formato 'YYYY-MM', para comparar con recibos.periodos.
function periodoActualClave() {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
}

// ¿Debería este alumno tener un recibo de mensualidad este mes? (activo, con
// una asignatura de tarifa mensual puesta, sin "empieza el próximo mes").
// Antes solo miraba altas tardías (después del día 1, fuera del envío
// automático); ahora cubre a cualquiera que se quede sin recibo este mes,
// sea cual sea el motivo (alta tardía, un fallo puntual del automático,
// septiembre entero al ser manual...) — así el aviso de Inicio sirve de
// comprobación completa de que no falta nadie por facturar. No dice nada de
// si YA tiene recibo o no — eso se mira aparte (reciboDelPeriodoActual),
// para poder reusar este mismo criterio tanto para "todavía pendiente" como
// para "ya se generó, pero por otro admin".
function candidataAltaFueraDeFecha(a) {
  const hoy = new Date();
  // En julio y agosto apenas hay actividad (receso de verano, ver
  // generar_recibos_mensuales() en el servidor) — no tiene sentido avisar
  // de recibos sin generar esos meses. Septiembre SÍ cuenta: ahí la
  // generación es manual en vez de automática, pero sigue habiendo que
  // facturar con normalidad.
  if ([6, 7].includes(hoy.getMonth())) return false;
  // Marcado como "empieza el próximo mes": no se le genera nada este mes a
  // propósito, así que tampoco tiene sentido avisar de que falta.
  if (a.empieza_proximo_mes) return false;
  if (a.estado !== 'activo') return false;
  return (a.matriculas || []).some(m => m.tipo_tarifa === 'mes' && m.tarifa != null);
}
// Recibo ya generado para este alumno en el mes actual (si lo hay).
function reciboDelPeriodoActual(alumnoId) {
  const periodoActual = periodoActualClave();
  return S.recibos.find(r => r.alumno_id === alumnoId && (r.periodos || []).includes(periodoActual));
}
function recibosPendientesFueraDeFecha() {
  return S.alumnos.filter(a => candidataAltaFueraDeFecha(a) && !reciboDelPeriodoActual(a.id));
}

// ---- Avisos de Inicio: no repetir una acción que ya hizo el otro admin ----
// Un aviso resuelto (ficha ya con precio, cambio ya marcado visto, alta ya
// con recibo...) sigue saliéndole a los admins que NO lo resolvieron, hasta
// que cada uno lo descarta a mano ("Marcar visto") — sea cual sea el momento
// en que entren (no basta con que tuvieran el modal abierto en el instante
// exacto: avisos_descartados guarda quién ya lo ha visto, de verdad).

function descartado(tipo, referencia) {
  return S.avisosDescartados.some(d => d.tipo === tipo && d.referencia === String(referencia));
}
async function marcarDescartado(tipo, referencia) {
  const { error } = await S.sb.from('avisos_descartados')
    .insert({ tipo, referencia: String(referencia), profesor_id: S.profesor.id });
  if (error) return avisar('Error: ' + error.message, true);
  await cargarAvisosDescartados();
}
function nombreProfesor(id) {
  return S.profesores.find(p => p.id === id)?.nombre || 'otro admin';
}

// ---- Modo desarrollador: ve los avisos pero no cuenta como admin que tiene
// que actuar. Un aviso resuelto por un admin de verdad se le sigue mostrando
// (con "Hecho por X", sin botón) hasta que TODOS los demás admins de verdad
// también lo hayan visto/descartado — solo entonces desaparece, sin que el
// desarrollador tenga que marcar nada él mismo.
function adminsReales() {
  return S.profesores.filter(p => p.es_admin && !p.es_desarrollador && p.estado === 'activo');
}
function resueltoParaTodosLosAdmins(tipo, referencia, actorId) {
  return adminsReales().every(p => p.id === actorId ||
    S.avisosDescartados.some(d => d.tipo === tipo && d.referencia === String(referencia) && d.profesor_id === p.id));
}

// Fila ya resuelta por OTRO admin: sin botón de acción, con quién lo hizo, y
// un "Marcar visto" que guarda el descarte para este admin (persiste: no
// vuelve a salirle a él, siga o no abierto el modal, entre cuando entre). En
// modo desarrollador no hay botón: no le toca actuar, solo desaparece sola
// cuando el resto de admins de verdad ya la hayan visto (ver arriba).
function filaAvisoResuelto(tipo, id, etiquetaHtml, nombreQuien, accion = 'Hecho por') {
  const boton = S.profesor?.es_desarrollador ? '' :
    `<button class="btn chico liso" data-marcar-visto-tipo="${tipo}" data-marcar-visto-ref="${e(String(id))}">Marcar visto</button>`;
  return `<li data-item="${e(String(id))}">${etiquetaHtml}
    <br><span class="chip envio-si">✓ ${e(accion)} ${e(nombreQuien)}</span>
    ${boton}</li>`;
}
// "Marcar todo lo hecho como visto": para los avisos que pueden acumular
// muchas filas ya resueltas por el otro admin (un envío en bloque de
// justificantes deja decenas). Solo aparece si hay alguna fila resuelta.
function botonMarcarTodoVisto() {
  return S.profesor?.es_desarrollador ? ''
    : '<button class="btn liso" id="av-marcar-todos-hechos" hidden>Marcar todo lo hecho como visto</button>';
}
function activarMarcarTodoVisto() {
  const btn = document.getElementById('av-marcar-todos-hechos');
  if (!btn) return;
  const lista = btn.closest('.modal')?.querySelector('ul.detalle-alumnos');
  btn.hidden = !lista?.querySelector('[data-marcar-visto-tipo]');
  btn.onclick = async () => {
    const botones = [...document.querySelectorAll('[data-marcar-visto-tipo]')];
    if (!botones.length) return;
    const { error } = await S.sb.from('avisos_descartados').insert(botones.map(b => ({
      tipo: b.dataset.marcarVistoTipo, referencia: b.dataset.marcarVistoRef, profesor_id: S.profesor.id
    })));
    if (error) return avisar('Error: ' + error.message, true);
    await cargarAvisosDescartados();
    botones.forEach(b => b.closest('[data-item]')?.remove());
    btn.hidden = true;
    if (S.vista === 'inicio') renderInicio();
  };
}
// Cierra un aviso de Inicio y repinta la portada: los contadores de detrás
// se quedaban con la foto de cuando se abrió.
function cerrarAviso() {
  cerrarModal();
  if (S.vista === 'inicio') renderInicio();
}
function activarMarcarVistoAviso() {
  document.querySelectorAll('[data-marcar-visto-tipo]').forEach(b => b.onclick = async () => {
    await marcarDescartado(b.dataset.marcarVistoTipo, b.dataset.marcarVistoRef);
    b.closest('[data-item]')?.remove();
    if (S.vista === 'inicio') renderInicio();
  });
}

// ---- Fichas sin precio ----
// Cada elemento: { alumno, matricula, resuelto }. resuelto=true cuando la
// matrícula ya tiene precio, lo puso OTRO admin (no yo) y yo no lo he
// descartado todavía — matriculas.actualizado_por solo se guarda cuando el
// precio pasa de vacío a puesto (ver guardarFicha), así que no hay ruido de
// ediciones normales de matrículas que siempre tuvieron precio.
function fichasParaAdmin() {
  const esDev = S.profesor?.es_desarrollador;
  const items = [];
  for (const al of S.alumnos) {
    for (const m of al.matriculas || []) {
      if (m.tarifa == null) { items.push({ alumno: al, matricula: m, resuelto: false }); continue; }
      if (!m.actualizado_por) continue;
      const ref = `${al.id}|${m.asignatura_id}`;
      const pendiente = esDev
        ? !resueltoParaTodosLosAdmins('ficha', ref, m.actualizado_por)
        : m.actualizado_por !== S.profesor.id && !descartado('ficha', ref);
      if (pendiente) items.push({ alumno: al, matricula: m, resuelto: true });
    }
  }
  return items;
}
function filaFichaIncompleta({ alumno, matricula, resuelto }) {
  const id = `${alumno.id}|${matricula.asignatura_id}`;
  if (resuelto) {
    return filaAvisoResuelto('ficha', id,
      `${e(alumno.nombre)} <small>· ${e(matricula.asignaturas?.nombre || '')}</small>`,
      nombreProfesor(matricula.actualizado_por));
  }
  return `<li data-item="${id}">
    <button class="btn chico" data-completar="${alumno.id}">Completar</button>
    &nbsp;${e(alumno.nombre)} <small>· ${e(matricula.asignaturas?.nombre || '')}</small>
  </li>`;
}
function activarBotonesFichasIncompletas() {
  document.querySelectorAll('[data-completar]').forEach(b => b.onclick = () => {
    cerrarModal();
    modalAlumno(S.alumnos.find(a => a.id === b.dataset.completar));
  });
}
function modalFichasIncompletas(lista) {
  abrirModal(`
  <h2>Fichas sin precio</h2>
  <p class="ayuda">Estos alumnos tienen alguna asignatura sin tarifa fijada — no se les generará
  recibo hasta que se complete.</p>
  <ul class="detalle-alumnos" id="av-fichas">
    ${lista.map(filaFichaIncompleta).join('')}
  </ul>
  <div class="pie-modal"><button class="btn liso" id="m-cancelar">Cerrar</button></div>`);
  avisoAbierto = { tipo: 'fichas', ids: lista.map(({ alumno, matricula }) => `${alumno.id}|${matricula.asignatura_id}`) };
  document.getElementById('m-cancelar').onclick = cerrarAviso;
  activarBotonesFichasIncompletas();
  activarMarcarVistoAviso();
}

// ---- Altas fuera de fecha ----
// Cada elemento: { alumno, resuelto }. resuelto=true cuando ya hay recibo de
// este mes, lo generó OTRO admin y yo no lo he descartado todavía.
function altasFueraDeFechaParaAdmin() {
  const esDev = S.profesor?.es_desarrollador;
  const pendientes = recibosPendientesFueraDeFecha().map(alumno => ({ alumno, resuelto: false }));
  const resueltas = S.alumnos.filter(a => {
    if (!candidataAltaFueraDeFecha(a)) return false;
    const recibo = reciboDelPeriodoActual(a.id);
    if (!recibo) return false;
    if (esDev) return !resueltoParaTodosLosAdmins('alta_fuera_fecha', a.id, recibo.profesor_id);
    return recibo.profesor_id !== S.profesor.id && !descartado('alta_fuera_fecha', a.id);
  }).map(alumno => ({ alumno, resuelto: true }));
  return [...pendientes, ...resueltas];
}
function filaAltaFueraDeFecha({ alumno: a, resuelto }) {
  if (resuelto) {
    const recibo = reciboDelPeriodoActual(a.id);
    return filaAvisoResuelto('alta_fuera_fecha', a.id, e(a.nombre), nombreProfesor(recibo?.profesor_id));
  }
  return `<li data-item="${a.id}">
    <button class="btn chico" data-generar="${a.id}">Generar recibo</button>
    &nbsp;${e(a.nombre)}
  </li>`;
}
function activarBotonesAltasFueraDeFecha() {
  document.querySelectorAll('[data-generar]').forEach(b => b.onclick = async () => {
    const alumno = S.alumnos.find(a => a.id === b.dataset.generar);
    // Última comprobación antes de generar: si el otro admin lo generó justo
    // antes de que este clic llegara, no duplicar el recibo.
    const periodoActual = periodoActualClave();
    const { data: recibosAlumno } = await S.sb.from('recibos').select('id, periodos').eq('alumno_id', alumno.id);
    if ((recibosAlumno || []).some(r => (r.periodos || []).includes(periodoActual))) {
      await cargarRecibos();
      cerrarModal();
      if (S.vista === 'inicio') renderInicio();
      return avisar('Ya se generó el recibo de este alumno (lo hizo el otro admin).', true);
    }
    cerrarModal();
    modalRecibo(alumno);
  });
}
function modalRecibosFueraDeFecha(lista) {
  abrirModal(`
  <h2>Recibos de este mes sin generar</h2>
  <p class="ayuda">Alumnos activos con tarifa mensual que todavía no tienen recibo de este mes
  (alta tardía, un fallo puntual, o porque este mes toca a mano). Genera su recibo con el botón y listo.</p>
  <ul class="detalle-alumnos" id="av-altas">
    ${lista.map(filaAltaFueraDeFecha).join('')}
  </ul>
  <div class="pie-modal"><button class="btn liso" id="m-cancelar">Cerrar</button></div>`);
  avisoAbierto = { tipo: 'altas', ids: lista.map(({ alumno }) => alumno.id) };
  document.getElementById('m-cancelar').onclick = cerrarAviso;
  activarBotonesAltasFueraDeFecha();
  activarMarcarVistoAviso();
}

// ---- cambios de horario / reactivaciones / bajas de asignatura ----
// Comparten forma: fila con visto/visto_por. Pendiente si !visto; resuelta
// (para mí) si visto=true, lo marcó OTRO admin y yo no lo he descartado — o,
// en modo desarrollador, si todavía no lo han visto TODOS los admins reales.
function pendienteParaAdmin(item, tipo) {
  if (!item.visto) return true;
  if (S.profesor?.es_desarrollador) return !resueltoParaTodosLosAdmins(tipo, item.id, item.visto_por);
  return item.visto_por !== S.profesor.id && !descartado(tipo, item.id);
}
function cambiosParaAdmin() {
  return S.cambiosHorario.filter(c => pendienteParaAdmin(c, 'cambio'));
}
function reactivacionesParaAdmin() {
  return S.reactivaciones.filter(r => pendienteParaAdmin(r, 'reactivacion'));
}
function bajasAsignaturaParaAdmin() {
  return S.bajasAsignatura.filter(b => pendienteParaAdmin(b, 'baja_asignatura'));
}

// ---- pagos parciales sin justificante / cobrados por enviar ----
// Mismo patrón, pero aquí "hecho" = mandar el justificante (se hace en la
// pestaña Recibos, no desde el aviso). Cada elemento: { recibo, resuelto,
// ref, quien }. resuelto=true cuando el justificante ya lo mandó OTRO admin
// y yo no lo he descartado. `ref` lleva la fecha del envío: si luego hay un
// pago nuevo y otro envío, es un aviso distinto.

// Último envío de justificante de pago parcial de un recibo: { en, por } o
// null. Los envíos anteriores a que se guardara quién lo mandó no tienen "por".
function ultimoEnvioParcial(reciboId) {
  const enviados = S.reciboPagos.filter(p => p.recibo_id === reciboId && p.justificante_enviado_en);
  if (!enviados.length) return null;
  const en = enviados.map(p => p.justificante_enviado_en).sort().pop();
  return { en, por: enviados.find(p => p.justificante_enviado_en === en)?.justificante_enviado_por || null };
}
function pagosParcialesParaAdmin() {
  const esDev = S.profesor?.es_desarrollador;
  const items = [];
  for (const r of S.recibos) {
    if (r.estado === 'pagado' || !r.importe_parcial) continue;
    if (nPagosSinAvisar(r)) { items.push({ recibo: r, resuelto: false }); continue; }
    const envio = ultimoEnvioParcial(r.id);
    if (!envio?.por) continue;
    const ref = `${r.id}|${envio.en}`;
    const pendiente = esDev
      ? !resueltoParaTodosLosAdmins('pago_parcial', ref, envio.por)
      : envio.por !== S.profesor.id && !descartado('pago_parcial', ref);
    if (pendiente) items.push({ recibo: r, resuelto: true, ref, quien: envio.por });
  }
  return items;
}
function pagadosPorEnviarParaAdmin() {
  const esDev = S.profesor?.es_desarrollador;
  const items = [];
  for (const r of S.recibos) {
    if (r.estado !== 'pagado') continue;
    if (!r.fecha_envio_whatsapp_pago) { items.push({ recibo: r, resuelto: false }); continue; }
    if (!r.envio_pago_por) continue;
    const ref = `${r.id}|${r.fecha_envio_whatsapp_pago}`;
    const pendiente = esDev
      ? !resueltoParaTodosLosAdmins('pago_por_enviar', ref, r.envio_pago_por)
      : r.envio_pago_por !== S.profesor.id && !descartado('pago_por_enviar', ref);
    if (pendiente) items.push({ recibo: r, resuelto: true, ref, quien: r.envio_pago_por });
  }
  return items;
}

function cabeceraReciboAviso(r) {
  return `<strong>${e(r.alumnos?.nombre || '')}</strong> <small>· R-${String(r.referencia).padStart(5, '0')} · ${e(r.concepto)}</small>`;
}
function filaPagoParcialAviso({ recibo: r, resuelto, ref, quien }) {
  const cabecera = `${cabeceraReciboAviso(r)}<br><small>Pagado ${formatoImporte(r.importe_parcial)}€ de ${formatoImporte(r.importe)}€ · quedan ${formatoImporte(r.importe - r.importe_parcial)}€</small>`;
  if (resuelto) return filaAvisoResuelto('pago_parcial', ref, cabecera, nombreProfesor(quien), 'Justificante enviado por');
  // Solo los pagos que aún no se han avisado: son los que llevará el
  // justificante (los ya avisados salen en Recibos → Pago incompleto).
  const lineas = pagosSinJustificanteDe(r.id).map(p => {
    const quienAnoto = S.profesores.find(x => x.id === p.creado_por)?.nombre;
    return `<small>• <strong>${formatoImporte(p.importe)}€</strong> · ${etiquetaCuenta(p.cuenta)} · ${fmtFecha(String(p.fecha).slice(0, 10))}${quienAnoto ? ' · anotado por ' + e(quienAnoto) : ''}</small>`;
  });
  if (parcialSinDetalle(r) > 0) lineas.push(`<small>• <strong>${formatoImporte(parcialSinDetalle(r))}€</strong> · anotados con la versión anterior</small>`);
  return `<li data-item="${r.id}">${cabecera} ${chipJustificanteParcial(r)}<br>${lineas.join('<br>')}</li>`;
}
function filaPagadoPorEnviarAviso({ recibo: r, resuelto, ref, quien }) {
  const cabecera = `${cabeceraReciboAviso(r)}<br><small>${formatoImporte(r.importe)}€${textoCuentas(r) ? ' · ' + textoCuentas(r) : ''}${r.fecha_pago ? ' · cobrado el ' + fmtFecha(String(r.fecha_pago).slice(0, 10)) : ''}</small>`;
  if (resuelto) return filaAvisoResuelto('pago_por_enviar', ref, cabecera, nombreProfesor(quien), r.justificante_papel ? 'Justificante dado en papel por' : 'Justificante enviado por');
  return `<li data-item="${r.id}">${cabecera} <span class="chip justificante-no">⚠ Justificante sin enviar</span></li>`;
}

function irARecibos(sub) {
  cerrarModal();
  S.vista = 'recibos';
  S.vistaRosterRecibos = false;
  S.vistaRecibos = sub;
  renderMain();
}
function modalPagosParcialesSinEnviar(lista) {
  abrirModal(`
  <h2>Pagos parciales</h2>
  <p class="ayuda">Recibos con pagos anotados (por un profesor o por ti) a los que todavía no se ha mandado el
  justificante. Para mandarlos ve a Recibos → "Pagos parciales": ahí ves lo que se envía antes de confirmar.
  Cuando lo manda uno de los admins, al otro le aparece aquí como hecho.</p>
  <ul class="detalle-alumnos" id="av-parciales">${lista.map(filaPagoParcialAviso).join('')}</ul>
  <div class="pie-modal">
    ${botonMarcarTodoVisto()}
    <button class="btn liso" id="m-cancelar">Cerrar</button>
    <button class="btn primario" id="pp-ir">Ir a Pagos parciales</button>
  </div>`);
  avisoAbierto = { tipo: 'parciales', ids: null };
  document.getElementById('m-cancelar').onclick = cerrarAviso;
  document.getElementById('pp-ir').onclick = () => irARecibos('parciales');
  activarMarcarVistoAviso();
  activarMarcarTodoVisto();
}
function modalPagadosPorEnviar(lista) {
  abrirModal(`
  <h2>Recibos cobrados por enviar</h2>
  <p class="ayuda">Recibos ya cobrados (por un profesor o por ti) a los que falta mandar el justificante de pago.
  Para mandarlos ve a Recibos → "Justificantes por enviar". Cuando lo manda uno de los admins, al otro le aparece
  aquí como hecho.</p>
  <ul class="detalle-alumnos" id="av-cobrados">${lista.map(filaPagadoPorEnviarAviso).join('')}</ul>
  <div class="pie-modal">
    ${botonMarcarTodoVisto()}
    <button class="btn liso" id="m-cancelar">Cerrar</button>
    <button class="btn primario" id="pe-ir">Ir a Justificantes por enviar</button>
  </div>`);
  avisoAbierto = { tipo: 'cobrados', ids: null };
  document.getElementById('m-cancelar').onclick = cerrarAviso;
  document.getElementById('pe-ir').onclick = () => irARecibos('pagados-enviar');
  activarMarcarVistoAviso();
  activarMarcarTodoVisto();
}

// ---- "Cobros de administración": a petición de Judith, que las acciones de
// Dani (u otro admin) se vean igual que las de un profesor normal — pero
// aquí no hay nada que HACER (a diferencia de los avisos de arriba), es solo
// para enterarse; por eso todas las filas salen ya "resueltas" desde el
// principio. Cubre los 3 tipos de cobro: normal, rápido y pago parcial
// (recibo_pagos.creado_por, que ya existía). Los cobros de un profesor NO
// admin no salen aquí — esos ya se ven en "Recibos cobrados por enviar"/
// "Pagos parciales" de siempre; esto es solo la parte que antes no dejaba
// ningún rastro por ser un admin quien la hacía.
function esAdminId(id) {
  return S.profesores.find(p => p.id === id)?.es_admin === true;
}
function cobrosAdminParaAdmin() {
  const esDev = S.profesor?.es_desarrollador;
  const items = [];
  for (const r of S.recibos) {
    if (r.estado !== 'pagado' || !r.cobrado_por || !esAdminId(r.cobrado_por)) continue;
    const ref = `${r.id}|${r.fecha_pago}`;
    const pendiente = esDev
      ? !resueltoParaTodosLosAdmins('cobro', ref, r.cobrado_por)
      : r.cobrado_por !== S.profesor.id && !descartado('cobro', ref);
    if (pendiente) items.push({ tipo: r.cobro_rapido ? 'Cobro rápido' : 'Cobrado', recibo: r, ref, quien: r.cobrado_por, cuando: r.fecha_pago });
  }
  for (const p of S.reciboPagos) {
    if (!p.creado_por || !esAdminId(p.creado_por)) continue;
    const r = S.recibos.find(x => x.id === p.recibo_id);
    if (!r) continue;
    const ref = p.id;
    const pendiente = esDev
      ? !resueltoParaTodosLosAdmins('cobro', ref, p.creado_por)
      : p.creado_por !== S.profesor.id && !descartado('cobro', ref);
    if (pendiente) items.push({ tipo: 'Pago parcial', recibo: r, pago: p, ref, quien: p.creado_por, cuando: p.created_at });
  }
  return items.sort((a, b) => String(b.cuando || '').localeCompare(String(a.cuando || '')));
}
function filaCobroAdminAviso({ tipo, recibo: r, pago, ref, quien }) {
  const importe = pago ? pago.importe : r.importe;
  const cuenta = pago ? pago.cuenta : r.cuenta;
  const fecha = pago ? pago.fecha : r.fecha_pago;
  const cabecera = `${cabeceraReciboAviso(r)}<br><small>${e(tipo)} · <strong>${formatoImporte(importe)}€</strong>${cuenta ? ' · ' + etiquetaCuenta(cuenta) : ''}${fecha ? ' · ' + fmtFecha(String(fecha).slice(0, 10)) : ''}</small>`;
  return filaAvisoResuelto('cobro', ref, cabecera, nombreProfesor(quien), 'Hecho por');
}
function modalCobrosAdmin(lista) {
  abrirModal(`
  <h2>Cobros de administración</h2>
  <p class="ayuda">Cobros (normales, rápidos o pagos parciales) que ha hecho otro admin — solo para que los veas, no hace falta que hagas nada con ellos.</p>
  <ul class="detalle-alumnos" id="av-cobros-admin">${lista.map(filaCobroAdminAviso).join('') || '<li class="ayuda">Nada nuevo.</li>'}</ul>
  <div class="pie-modal">
    ${botonMarcarTodoVisto()}
    <button class="btn liso" id="m-cancelar">Cerrar</button>
  </div>`);
  avisoAbierto = { tipo: 'cobrosAdmin', ids: null };
  document.getElementById('m-cancelar').onclick = cerrarAviso;
  activarMarcarVistoAviso();
  activarMarcarTodoVisto();
}

// Refresca en su sitio el aviso que se tenga abierto (si hay uno) cuando
// llega un cambio en tiempo real, en vez de dejarlo con la foto fija de
// cuando se abrió. La llama recargarTrasCambioRemoto().
function refrescarAvisoAbierto() {
  if (!avisoAbierto) return;
  const cont = document.getElementById('av-' + avisoAbierto.tipo);
  if (!cont) { avisoAbierto = null; return; } // el modal ya no es este aviso

  const FUENTES = {
    fichas: () => fichasParaAdmin().filter(it => avisoAbierto.ids.includes(`${it.alumno.id}|${it.matricula.asignatura_id}`)),
    altas: () => altasFueraDeFechaParaAdmin().filter(it => avisoAbierto.ids.includes(it.alumno.id)),
    cambios: () => cambiosParaAdmin().filter(c => avisoAbierto.ids.includes(c.id)),
    reactivaciones: () => reactivacionesParaAdmin().filter(r => avisoAbierto.ids.includes(r.id)),
    bajas: () => bajasAsignaturaParaAdmin().filter(b => avisoAbierto.ids.includes(b.id)),
    // Estos dos enseñan siempre la lista actual entera (no solo lo que había
    // al abrir): un profesor puede anotar otro pago mientras se mira.
    parciales: () => pagosParcialesParaAdmin(),
    cobrados: () => pagadosPorEnviarParaAdmin(),
    cobrosAdmin: () => cobrosAdminParaAdmin()
  };
  const FILAS = {
    fichas: filaFichaIncompleta, altas: filaAltaFueraDeFecha,
    cambios: filaCambioHorario, reactivaciones: filaReactivacion, bajas: filaBajaAsignatura,
    parciales: filaPagoParcialAviso, cobrados: filaPagadoPorEnviarAviso, cobrosAdmin: filaCobroAdminAviso
  };
  const ACTIVAR = {
    fichas: activarBotonesFichasIncompletas, altas: activarBotonesAltasFueraDeFecha,
    cambios: activarBotonesCambiosHorario, reactivaciones: activarBotonesReactivaciones, bajas: activarBotonesBajasAsignatura,
    parciales: () => {}, cobrados: () => {}, cobrosAdmin: () => {}
  };
  const fuente = FUENTES[avisoAbierto.tipo];
  if (!fuente) return;
  cont.innerHTML = fuente().map(FILAS[avisoAbierto.tipo]).join('')
    || '<li class="ayuda">Ya no queda nada pendiente aquí.</li>';
  ACTIVAR[avisoAbierto.tipo]();
  activarMarcarVistoAviso();
  activarMarcarTodoVisto();
}

// ---------------------------------------------------------------- alumnos

// Asignaturas que imparte un profesor. El admin (o un profesor sin materias
// asignadas todavía) ve todas.
function asignaturasDeProfesor(profesorId) {
  const ids = S.profAsig.filter(x => x.profesor_id === profesorId).map(x => x.asignatura_id);
  if (!ids.length) return S.asignaturas;
  return S.asignaturas.filter(a => ids.includes(a.id));
}

function misAsignaturas() {
  return S.profesor?.es_admin ? S.asignaturas : asignaturasDeProfesor(S.profesor?.id);
}

// Si una asignatura la da un único profesor, es quien se preselecciona en el
// filtro de "Profesor" al abrir una ficha con esa asignatura ya puesta (ver
// modalAlumno) — si la dan varios, o ninguno todavía, no se puede adivinar.
function profesorParaAsignatura(asignaturaId) {
  const ps = S.profAsig.filter(x => x.asignatura_id === asignaturaId).map(x => x.profesor_id);
  return ps.length === 1 ? ps[0] : '';
}

// Profesor(es) real(es) del alumno, para dejar constancia en el recibo de a
// quién le corresponde (no confundir con quién lo generó/emitió, que puede
// ser cualquier admin desde que la generación se restringió a admins). Usa
// matriculas.profesor_id (ya fijo, no adivinado) con el mismo fallback que
// la ficha para matrículas antiguas sin ese dato todavía. Puede haber más de
// un profesor si la asignatura está compartida (ej. Dani y Carol).
function profesoresTitularesDeAlumno(alumno) {
  const ids = [...new Set((alumno.matriculas || [])
    .map(m => m.profesor_id || profesorParaAsignatura(m.asignatura_id))
    .filter(Boolean))];
  const nombre = ids.map(id => S.profesores.find(p => p.id === id)?.nombre).filter(Boolean).join(' y ') || null;
  return { ids, nombre };
}

function opcionesAsignaturas(profesorId, seleccionadaId) {
  const lista = S.profesor?.es_admin && !profesorId
    ? S.asignaturas
    : asignaturasDeProfesor(profesorId);
  return lista.map(x =>
    `<option value="${x.id}" ${x.id === seleccionadaId ? 'selected' : ''}>${e(x.nombre)}</option>`).join('');
}

// Color de una asignatura: el que se eligió al crearla (asignatura.color) si
// lo hay; si no (asignaturas antiguas, de antes de este color personalizado),
// el reparto automático de siempre por nombre.
function colorArea(asignatura) {
  const obj = asignatura && typeof asignatura === 'object' ? asignatura : null;
  if (obj?.color) return { fondo: obj.color + '33', borde: obj.color };
  const n = String(obj ? obj.nombre : asignatura || '');
  if (n.startsWith('Inglés')) return { fondo: '#FFF1C2', borde: '#C9A227' };
  if (n.startsWith('Matemáticas')) return { fondo: '#DCEBFA', borde: '#3D7DC8' };
  if (n.startsWith('Física')) return { fondo: '#DFF2E4', borde: '#2E9E5B' };
  return { fondo: '#EFEFF2', borde: '#8E8E93' };
}

// Teléfono a mostrar en el listado de alumnos: el normal si lo hay; si no y
// tiene padres separados, los dos (madre y padre) para que no quede vacío.
function telefonosParaLista(a) {
  if (a.telefono || a.tutor_telefono) return a.telefono || a.tutor_telefono;
  if (a.padres_separados) {
    const partes = [];
    if (a.madre_telefono) partes.push(`M: ${a.madre_telefono}`);
    if (a.padre_telefono) partes.push(`P: ${a.padre_telefono}`);
    return partes.join(' · ');
  }
  return '';
}

function chipAsignatura(m, extraHtml = '') {
  const c = colorArea(m.asignaturas);
  return `<span class="chip-asig" style="background:${c.fondo}; border-left: 3px solid ${c.borde}">
    ${e(m.asignaturas?.nombre || '')} · ${formatoImporte(m.tarifa)}€/${m.tipo_tarifa === 'clase' ? 'clase' : 'mes'}${extraHtml}</span>`;
}

// Matrículas de un alumno que corresponden a las asignaturas de un profesor.
// Antes miraba si la asignatura de la matrícula era una de las que da ese
// profesor (asignaturasDeProfesor) — con asignaturas compartidas (ej. Mate
// entre Carol y Dani) eso hacía que los DOS vieran como "suyos" a todos los
// alumnos de esa asignatura, fueran de quien fueran de verdad. Ahora se mira
// el dueño real de la matrícula (matriculas.profesor_id, el mismo campo que
// ya usa profesoresTitularesDeAlumno); solo las matrículas antiguas de antes
// de que existiera ese campo recurren a adivinar por si la asignatura la
// daba un único profesor en ese momento.
function matriculasDeProfesor(alumno, profesorId) {
  return (alumno.matriculas || []).filter(m => (m.profesor_id || profesorParaAsignatura(m.asignatura_id)) === profesorId);
}

// Matrículas que el usuario actual puede gestionar (admin: todas).
function misMatriculas(alumno) {
  return S.profesor?.es_admin ? (alumno.matriculas || []) : matriculasDeProfesor(alumno, S.profesor?.id);
}

function alumnosFiltrados() {
  const f = S.filtros;
  const t = f.texto.toLowerCase();
  const esAdmin = S.profesor?.es_admin;
  return S.alumnos.filter(a =>
    // Por defecto cada profesor ve los alumnos de sus asignaturas; con
    // "Toda la academia" (o buscando por texto) ve la base de datos común.
    (esAdmin || f.verTodos || t || misMatriculas(a).length > 0) &&
    (!t || a.nombre.toLowerCase().includes(t) || (a.telefono || '').includes(t)) &&
    (!f.asignatura || (a.matriculas || []).some(m => String(m.asignatura_id) === f.asignatura)) &&
    (!f.estado || a.estado === f.estado) &&
    (!f.profesor || matriculasDeProfesor(a, f.profesor).length > 0)
  );
}

function renderAlumnos() {
  const esAdmin = S.profesor?.es_admin;
  const lista = alumnosDeLaPestana();
  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <input id="f-texto" type="search" placeholder="Buscar alumno o teléfono…" value="${e(S.filtros.texto)}">
    <select id="f-asig">
      <option value="">Todas las asignaturas</option>
      ${misAsignaturas().map(a => `<option value="${a.id}" ${String(a.id) === S.filtros.asignatura ? 'selected' : ''}>${e(a.nombre)}</option>`).join('')}
    </select>
    <select id="f-estado">
      <option value="" ${!S.filtros.estado ? 'selected' : ''}>Todos</option>
      <option value="activo" ${S.filtros.estado === 'activo' ? 'selected' : ''}>Activos</option>
      <option value="baja" ${S.filtros.estado === 'baja' ? 'selected' : ''}>Bajas</option>
    </select>
    ${esAdmin ? `<select id="f-prof">
      <option value="">Todos los profesores</option>
      ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === S.filtros.profesor ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
    </select>` : `<label class="check-inline"><input type="checkbox" id="f-todos" ${S.filtros.verTodos ? 'checked' : ''}> Toda la academia</label>`}
    ${esAdmin && S.talleres.length ? `<select id="f-taller">
      <option value="">🎨 Talleres: sin filtrar</option>
      <option value="alguno" ${S.filtros.taller === 'alguno' ? 'selected' : ''}>🎨 En algún taller</option>
      ${S.talleres.map(t => `<option value="${t.id}" ${S.filtros.taller === t.id ? 'selected' : ''}>🎨 ${e(t.nombre)}</option>`).join('')}
    </select>` : ''}
    <span class="flex1"></span>
    <button class="btn" id="btn-csv">Exportar CSV</button>
    <div class="btns-columna">
      <button class="btn" id="btn-modificaciones">🔧 Modificación horas alumnos</button>
      ${esAdmin ? `<button class="btn" id="btn-hermanastros">👪 Función hermanastros</button>` : ''}
    </div>
    ${esAdmin ? `<button class="btn" id="btn-bulk">Recibos del mes</button>` : ''}
    <button class="btn primario" id="btn-nuevo">+ Nuevo alumno</button>
  </div>
  ${lista.length === 0 ? `<div class="vacio">No hay alumnos que coincidan.<br>
    <small>Da de alta el primero con “+ Nuevo alumno”.</small></div>` : `
  <table>
    <thead><tr>
      <th>Alumno</th><th>Asignaturas</th><th>Teléfono</th><th>Estado</th><th></th>
    </tr></thead>
    <tbody>
    ${juntarHermanastros(lista, a => a.id).map(a => `<tr class="${a.estado === 'baja' ? 'apagado' : ''}">
      <td><strong>${e(a.nombre)}</strong>${a.matricula_importe != null ? ' <span class="badge-matricula" title="Tiene matrícula puesta en la ficha">M</span>' : ''}${chipHermanastros(nombresHermanastrosDe(a.id)) ? ' ' + chipHermanastros(nombresHermanastrosDe(a.id)) : ''}${a.tutor_nombre ? `<br><small>Tutor: ${e(a.tutor_nombre)}</small>` : ''}${a.empieza_proximo_mes ? '<br><small>⏳ Empieza el próximo mes</small>' : ''}${chipsTalleresDeAlumno(a.id) ? `<br>${chipsTalleresDeAlumno(a.id)}` : ''}</td>
      <td>${(a.matriculas || []).map(m => chipAsignatura(m)).join(' ')
        || '<small>Sin asignaturas</small>'}</td>
      <td>${e(telefonosParaLista(a))}</td>
      <td><span class="chip ${a.estado}">${a.estado}</span></td>
      <td class="acciones">
        ${esAdmin ? `<button class="btn chico" data-recibo="${a.id}">Recibo</button>` : ''}
        <button class="btn chico liso" data-editar="${a.id}">Editar</button>
        ${esAdmin && a.estado === 'baja'
          ? `<button class="btn chico liso peligro" data-borrar-alumno="${a.id}" title="Borrar ficha definitivamente (no afecta a sus recibos ya emitidos)">Borrar</button>`
          : ''}
      </td>
    </tr>`).join('')}
    </tbody>
  </table>`}`;

  const rerender = () => renderAlumnos();
  document.getElementById('f-texto').oninput = (ev) => { S.filtros.texto = ev.target.value; conFocoPreservado(rerender); };
  document.getElementById('f-asig').onchange = (ev) => { S.filtros.asignatura = ev.target.value; rerender(); };
  document.getElementById('f-estado').onchange = (ev) => { S.filtros.estado = ev.target.value; rerender(); };
  const fp = document.getElementById('f-prof');
  if (fp) fp.onchange = (ev) => { S.filtros.profesor = ev.target.value; rerender(); };
  const ft = document.getElementById('f-todos');
  if (ft) ft.onchange = (ev) => { S.filtros.verTodos = ev.target.checked; rerender(); };
  const fTaller = document.getElementById('f-taller');
  if (fTaller) fTaller.onchange = (ev) => { S.filtros.taller = ev.target.value; rerender(); };
  document.getElementById('btn-nuevo').onclick = () => modalAlumno(null);
  document.getElementById('btn-modificaciones').onclick = () => modalModificaciones();
  const btnHermanastros = document.getElementById('btn-hermanastros');
  if (btnHermanastros) btnHermanastros.onclick = () => modalHermanastros();
  const btnBulk = document.getElementById('btn-bulk');
  if (btnBulk) btnBulk.onclick = () => modalReciboBulk();
  document.getElementById('btn-csv').onclick = exportarAlumnosCsv;
  document.querySelectorAll('[data-editar]').forEach(b =>
    b.onclick = () => modalAlumno(S.alumnos.find(a => a.id === b.dataset.editar)));
  document.querySelectorAll('[data-recibo]').forEach(b =>
    b.onclick = () => modalRecibo(S.alumnos.find(a => a.id === b.dataset.recibo)));
  document.querySelectorAll('[data-borrar-alumno]').forEach(b => b.onclick = async () => {
    const a = S.alumnos.find(x => x.id === b.dataset.borrarAlumno);
    if (!(await confirmarAccion(`¿Borrar definitivamente la ficha de ${a?.nombre || 'este alumno'}? Sus recibos ya emitidos se conservan (quedan como "alumno eliminado"), pero esta acción no se puede deshacer.`))) return;
    const { error } = await S.sb.rpc('borrar_alumno', { p_alumno: b.dataset.borrarAlumno });
    if (error) return avisar('Error: ' + error.message, true);
    await cargarAlumnos();
    renderAlumnos();
    avisar('Alumno borrado definitivamente.');
  });
}

// Separa nombre de pila y apellidos para rellenar las dos casillas. Si el
// alumno ya tiene apellidos guardados, se quitan del final de "nombre" (por
// si quedó sin limpiar de un guardado anterior); si no los tiene aún (fichas
// de antes del cambio), se adivinan solos con la primera palabra como nombre
// y el resto como apellidos — así el admin no tiene que recortar nada a mano,
// que fue justo lo que provocó apellidos duplicados la primera vez.
// ---- Información alumnado: intolerancias, redes sociales, entregado y
// firmado, hiladas con la ficha (mismas columnas de `alumnos`, así que
// cambiar algo aquí o en la ficha es lo mismo, sin nada que sincronizar
// aparte). Mismo filtro que Alumnos (S.filtros/alumnosFiltrados): cada
// profesor ve los suyos, con "Toda la academia" para ver el resto.
// Celda con los dos chips "E"/"F" (entregado/firmado) de un documento
// concreto (circular/redes/intolerancias) — mismo campo genérico que ya usa
// el resto de la tabla (data-toggle-campo), solo cambia el sufijo.
function celdaEntregadoFirmado(a, sufijo) {
  const campoE = `entregado_${sufijo}`, campoF = `firmado_${sufijo}`;
  return `<button type="button" class="chip-toggle chip mini ${a[campoE] ? 'activo' : 'pendiente'}" data-toggle-campo="${a.id}|${campoE}" title="Entregado">E</button>
    <button type="button" class="chip-toggle chip mini ${a[campoF] ? 'activo' : 'pendiente'}" data-toggle-campo="${a.id}|${campoF}" title="Firmado">F</button>`;
}

function renderInformacionAlumnado() {
  const esAdmin = S.profesor?.es_admin;
  const lista = alumnosFiltrados();
  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <button class="btn liso" id="ia-volver">← Inicio</button>
    <input id="f-texto" type="search" placeholder="Buscar alumno…" value="${e(S.filtros.texto)}">
    <select id="f-estado">
      <option value="" ${!S.filtros.estado ? 'selected' : ''}>Todos</option>
      <option value="activo" ${S.filtros.estado === 'activo' ? 'selected' : ''}>Activos</option>
      <option value="baja" ${S.filtros.estado === 'baja' ? 'selected' : ''}>Bajas</option>
    </select>
    ${esAdmin ? `<select id="f-prof">
      <option value="">Todos los profesores</option>
      ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === S.filtros.profesor ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
    </select>` : `<label class="check-inline"><input type="checkbox" id="f-todos" ${S.filtros.verTodos ? 'checked' : ''}> Toda la academia</label>`}
    <span class="flex1"></span>
  </div>
  <p class="ayuda">Toca "Ninguna"/el texto para las intolerancias, SI/NO para redes sociales, y E/F (entregado/firmado) para cada documento — se guarda al momento y es lo mismo que ves en la ficha del alumno.</p>
  ${lista.length === 0 ? `<div class="vacio">No hay alumnos que coincidan.</div>` : `
  <div class="tabla-wrap"><table>
    <thead><tr>
      <th>Alumno</th>${esAdmin ? '<th>Profesor</th>' : ''}<th>Intolerancias</th><th>Redes sociales</th><th>Circular academia</th><th>Redes (doc.)</th><th>Intolerancias (doc.)</th>
    </tr></thead>
    <tbody>
    ${lista.map(a => `<tr class="${a.estado === 'baja' ? 'apagado' : ''}">
      <td><strong>${e(a.nombre)}</strong>${a.tutor_nombre ? `<br><small>Tutor: ${e(a.tutor_nombre)}</small>` : ''}</td>
      ${esAdmin ? `<td><small>${e(profesoresDeAlumno(a))}</small></td>` : ''}
      <td><button type="button" class="chip-toggle chip ${a.intolerancias ? 'pendiente' : 'baja'}" data-editar-intol="${a.id}" title="Toca para editar">${a.intolerancias ? e(a.intolerancias) : 'Ninguna'}</button></td>
      <td><button type="button" class="chip-toggle chip ${a.redes_sociales ? 'activo' : 'pendiente'}" data-toggle-campo="${a.id}|redes_sociales">${a.redes_sociales ? 'SI' : 'NO'}</button></td>
      <td>${celdaEntregadoFirmado(a, 'circular')}</td>
      <td>${celdaEntregadoFirmado(a, 'redes')}</td>
      <td>${celdaEntregadoFirmado(a, 'intolerancias')}</td>
    </tr>`).join('')}
    </tbody>
  </table></div>`}`;

  document.getElementById('ia-volver').onclick = () => { S.vista = 'inicio'; renderMain(); };
  const rerender = () => renderInformacionAlumnado();
  document.getElementById('f-texto').oninput = (ev) => { S.filtros.texto = ev.target.value; conFocoPreservado(rerender); };
  document.getElementById('f-estado').onchange = (ev) => { S.filtros.estado = ev.target.value; rerender(); };
  const fp = document.getElementById('f-prof');
  if (fp) fp.onchange = (ev) => { S.filtros.profesor = ev.target.value; rerender(); };
  const ft = document.getElementById('f-todos');
  if (ft) ft.onchange = (ev) => { S.filtros.verTodos = ev.target.checked; rerender(); };
  document.querySelectorAll('[data-editar-intol]').forEach(b => b.onclick = () =>
    modalEditarIntolerancias(S.alumnos.find(a => a.id === b.dataset.editarIntol)));
  document.querySelectorAll('[data-toggle-campo]').forEach(b => b.onclick = async () => {
    const [id, campo] = b.dataset.toggleCampo.split('|');
    const a = S.alumnos.find(x => x.id === id);
    if (!a) return;
    b.disabled = true;
    const { error } = await S.sb.from('alumnos').update({ [campo]: !a[campo] }).eq('id', id);
    if (error) { b.disabled = false; return avisar('Error: ' + error.message, true); }
    // campo = "entregado_circular" / "firmado_redes" / "firmado_intolerancias"…
    const [paso, doc] = campo.split('_');
    const nombreDoc = { circular: 'Circular academia', redes: 'Redes sociales', intolerancias: 'Intolerancias' }[doc] || doc;
    registrarActividad('documento', {
      alumnoId: id, detalle: `${nombreDoc} · ${paso === 'entregado' ? 'entregado' : 'firmado'}: ${!a[campo] ? 'sí' : 'no'}`
    });
    await cargarAlumnos();
    renderInformacionAlumnado();
  });
}

// Editar intolerancias desde "Información alumnado" (mismo campo que la
// ficha: alumnos.intolerancias — null/vacío significa "Ninguna").
function modalEditarIntolerancias(alumno) {
  abrirModal(`
  <h2>Intolerancias — ${e(alumno.nombre)}</h2>
  <div class="cuenta-opciones compacta" id="ei-modo">
    <button type="button" class="cuenta-opcion ${alumno.intolerancias ? '' : 'activa'}" data-modo="ninguna">Ninguna</button>
    <button type="button" class="cuenta-opcion ${alumno.intolerancias ? 'activa' : ''}" data-modo="otras">Escribir</button>
  </div>
  <input id="ei-texto" placeholder="ej. Frutos secos, lactosa…" value="${e(alumno.intolerancias || '')}"
    style="${alumno.intolerancias ? '' : 'display:none'}; margin-top:10px">
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="ei-guardar">Guardar</button>
  </div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.querySelectorAll('#ei-modo .cuenta-opcion').forEach(b => b.onclick = () => {
    document.querySelectorAll('#ei-modo .cuenta-opcion').forEach(o => o.classList.toggle('activa', o === b));
    const $t = document.getElementById('ei-texto');
    $t.style.display = b.dataset.modo === 'otras' ? '' : 'none';
    if (b.dataset.modo === 'ninguna') $t.value = '';
  });
  document.getElementById('ei-guardar').onclick = async () => {
    const valor = document.getElementById('ei-texto').value.trim() || null;
    const { error } = await S.sb.from('alumnos').update({ intolerancias: valor }).eq('id', alumno.id);
    cerrarModal();
    if (error) return avisar('Error: ' + error.message, true);
    registrarActividad('ficha_editada', { alumnoId: alumno.id, detalle: `Intolerancias: ${valor || 'ninguna'}` });
    await cargarAlumnos();
    if (S.vista === 'informacion-alumnado') renderInformacionAlumnado();
    avisar('Intolerancias actualizadas.');
  };
}

// ------------------------------------------------------ panel de movimientos
//
// Recuadro de Inicio con lo que ha hecho cada profesor (cobros, altas, bajas,
// faltas, recibos, fichas…), por día o por semana. Cada profesor ve SUS
// movimientos; quien tenga profesores.ve_movimientos_profesores (hoy: Judith y
// el desarrollador) ve además los de todos los profesores. Es un histórico de
// consulta, no una lista de cosas por hacer: nunca se "resuelve". La lógica
// (de dónde sale cada cosa, días, semanas, resúmenes) está en
// lib/movimientos.js, con sus tests.

// Un color fijo por profesor (el mismo en todas las pantallas), sacado de su id.
const PALETA_PROFESORES = ['#C8506A', '#1A6DC4', '#1E8E4E', '#8E5BBF', '#E07B12', '#00897B', '#7B5E3B', '#B23A8C'];
function colorProfesor(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETA_PROFESORES[h % PALETA_PROFESORES.length];
}
function inicialesDe(nombre) {
  const partes = String(nombre || '?').trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] || '?') + (partes[1]?.[0] || '')).toUpperCase();
}

// "jueves, 19 de noviembre" (sin año; el año solo si no es el actual).
function diaLargo(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  const fecha = new Date(a, m - 1, d);
  const sufijo = a !== new Date().getFullYear() ? ` de ${a}` : '';
  return `${DIAS[(fecha.getDay() + 6) % 7].toLowerCase()}, ${d} de ${MESES[m - 1].toLowerCase()}${sufijo}`;
}
function etiquetaRangoSemana(desde, hasta) {
  const [a1, m1, d1] = desde.split('-').map(Number);
  const [, m2, d2] = hasta.split('-').map(Number);
  const mes = (m) => MESES[m - 1].toLowerCase();
  return m1 === m2
    ? `${d1} – ${d2} de ${mes(m2)}`
    : `${d1} de ${mes(m1)} – ${d2} de ${mes(m2)}${a1 !== new Date().getFullYear() ? ` de ${a1}` : ''}`;
}

// Todos los movimientos conocidos (de todos los profesores que este usuario
// puede ver): se recalcula en cada pintado, son pocos miles como mucho.
function todosLosMovimientos() {
  const alumnosPorId = new Map(S.alumnos.map(a => [a.id, a]));
  const clasesPorId = new Map(S.clases.map(c => [c.id, c]));
  const profesoresPorId = new Map(S.profesores.map(p => [p.id, p]));
  return construirEventos({
    recibos: S.recibos, reciboPagos: S.reciboPagos, alumnos: S.alumnos, faltas: S.faltas, clases: S.clases,
    cambiosHorario: S.cambiosHorario, reactivaciones: S.reactivaciones, bajasAsignatura: S.bajasAsignatura,
    profesorHorarioCambios: S.profesorHorarioCambios, recibosCorrecciones: S.recibosCorrecciones,
    finanzas: S.finanzas, actividad: S.actividad, tallerRecibos: S.tallerRecibos, tallerPagos: S.tallerPagos
  }, {
    alumnoNombre: (id) => alumnosPorId.get(id)?.nombre,
    claseNombre: (id) => clasesPorId.get(id)?.nombre,
    asignaturasDeClase: (c) => nombresAsignaturasClase(c),
    profesorNombre: (id) => profesoresPorId.get(id)?.nombre
  });
}

// Profesores que salen en la vista "Profesores": todos los que no están de
// baja (más los de baja que hayan hecho algo en el rango), SIN el
// desarrollador — esto es para que Judith vea a su equipo (y a sí misma), y el
// desarrollador tiene su propia pestaña "Míos".
function profesoresDelPanel(eventosEnRango) {
  const conActividad = new Set(eventosEnRango.map(x => x.prof));
  return S.profesores
    .filter(p => !p.es_desarrollador && (p.estado !== 'baja' || conActividad.has(p.id)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

function htmlFilaMovimiento(ev, mostrarProfesor) {
  const tipo = TIPOS_MOV[ev.tipo];
  const cat = CATEGORIAS_MOV[ev.cat];
  const prof = mostrarProfesor ? S.profesores.find(p => p.id === ev.prof) : null;
  const dinero = ev.importe == null ? '<span class="mov-importe"></span>' : ev.dinero === 'sale'
    ? `<span class="mov-importe sale">−${formatoImporte(ev.importe)}€</span>`
    : ev.dinero === 'entra'
      ? `<span class="mov-importe entra">+${formatoImporte(ev.importe)}€</span>`
      : `<span class="mov-importe">${formatoImporte(ev.importe)}€</span>`;
  return `<div class="mov-fila" style="--mov-color:${cat.color}">
    <span class="mov-hora">${horaLocal(ev.ts)}</span>
    <span class="mov-burbuja" title="${e(cat.etiqueta)}">${tipo.icono}</span>
    <div class="mov-cuerpo">
      <div class="mov-linea"><strong>${e(ev.titulo || tipo.titulo)}</strong>${ev.alumno ? ` <span class="mov-alumno">${e(ev.alumno)}</span>` : ''}</div>
      ${ev.detalle ? `<div class="mov-detalle">${e(ev.detalle)}</div>` : ''}
    </div>
    ${prof ? `<span class="mov-quien" style="--q:${colorProfesor(prof.id)}" title="${e(prof.nombre)}"><i>${e(inicialesDe(prof.nombre))}</i>${e(prof.nombre)}</span>` : ''}
    ${dinero}
  </div>`;
}

function pintarPanelMovimientos() {
  const cont = document.getElementById('panel-mov');
  if (!cont || !S.profesor) return;
  const M = S.mov;
  const veTodos = Boolean(S.profesor.ve_movimientos_profesores);
  if (!veTodos) M.alcance = 'mios';
  else if (!M.alcance) M.alcance = 'profes';
  const hoy = fechaISO(new Date());
  if (!M.ancla) M.ancla = hoy;
  const esDia = M.modo === 'dia';
  const rango = rangoMovimientos(M.modo, M.ancla);
  const deProfes = M.alcance === 'profes';

  const todos = todosLosMovimientos();
  // 1) Quiénes entran en esta vista
  const enRango = filtrarEventos(todos, rango);
  const profesores = deProfes ? profesoresDelPanel(enRango) : [];
  if (deProfes && M.prof && !profesores.some(p => p.id === M.prof)) M.prof = '';
  const idsVista = deProfes
    ? new Set(M.prof ? [M.prof] : profesores.map(p => p.id))
    : new Set([S.profesor.id]);
  const deLaVista = todos.filter(x => idsVista.has(x.prof));

  // 2) Lo que se ve (con el filtro de categoría) y los resúmenes
  const visibles = filtrarEventos(deLaVista, { ...rango, cat: M.cat });
  const enRangoVista = filtrarEventos(deLaVista, rango); // sin filtro de categoría: para los chips
  const resumen = resumenEventos(enRangoVista);
  const semana = conteoSemana(deLaVista.filter(x => !M.cat || x.cat === M.cat), M.ancla);
  const maxDia = Math.max(1, ...semana.map(x => x.n));

  const etiqueta = esDia
    ? `${M.ancla === hoy ? 'Hoy · ' : M.ancla === sumarDias(hoy, -1) ? 'Ayer · ' : ''}${diaLargo(M.ancla)}`
    : `${rango.desde <= hoy && hoy <= rango.hasta ? 'Esta semana · ' : ''}${etiquetaRangoSemana(rango.desde, rango.hasta)}`;
  const esActual = esDia ? M.ancla === hoy : (rango.desde <= hoy && hoy <= rango.hasta);

  // 3) Tarjetas de profesores (solo en la vista "Profesores")
  const cuentaPorProfesor = new Map();
  for (const x of enRango) cuentaPorProfesor.set(x.prof, (cuentaPorProfesor.get(x.prof) || 0) + (x.n || 1));
  const conMovimientos = profesores
    .filter(p => cuentaPorProfesor.get(p.id) || M.prof === p.id)
    .sort((a, b) => (cuentaPorProfesor.get(b.id) || 0) - (cuentaPorProfesor.get(a.id) || 0) || a.nombre.localeCompare(b.nombre));
  const sinMovimientos = profesores.filter(p => !conMovimientos.includes(p));
  const tarjetasProfes = deProfes ? `
    <div class="mov-profes">
      <button class="mov-prof ${!M.prof ? 'activo' : ''}" data-mov-prof="">
        <span class="mov-avatar todos">👥</span><span class="mov-prof-nombre">Todos</span>
        <span class="mov-prof-n">${profesores.reduce((s, p) => s + (cuentaPorProfesor.get(p.id) || 0), 0)}</span>
      </button>
      ${conMovimientos.map(p => {
        const n = cuentaPorProfesor.get(p.id) || 0;
        return `<button class="mov-prof ${M.prof === p.id ? 'activo' : ''}" data-mov-prof="${p.id}" style="--q:${colorProfesor(p.id)}"
          title="${n} movimiento${n === 1 ? '' : 's'}">
          <span class="mov-avatar">${e(inicialesDe(p.nombre))}</span><span class="mov-prof-nombre">${e(p.nombre)}</span>
          <span class="mov-prof-n">${n}</span>
        </button>`;
      }).join('')}
    </div>
    ${sinMovimientos.length && conMovimientos.length ? `<p class="mov-sin">Sin movimientos ${esDia ? 'este día' : 'esta semana'}: ${e(sinMovimientos.map(p => p.nombre).join(', '))}</p>` : ''}` : '';

  // 4) Resumen por categoría (cada chip filtra la lista)
  const chips = Object.entries(CATEGORIAS_MOV).map(([clave, c]) => {
    const n = resumen.porCat[clave] || 0;
    if (!n && M.cat !== clave) return '';
    return `<button class="mov-chip ${M.cat === clave ? 'activo' : ''}" data-mov-cat="${clave}" style="--c:${c.color}" title="Ver solo: ${e(c.etiqueta)}">
      <span>${c.icono}</span>${e(c.etiqueta)}<b>${n}</b></button>`;
  }).join('');

  // 5) La lista
  const mostrarProfesor = deProfes && !M.prof;
  let cuerpo;
  if (!visibles.length) {
    const vacioDia = esDia ? 'este día' : 'esta semana';
    cuerpo = `<div class="mov-vacio">${M.cat ? `Nada de “${e(CATEGORIAS_MOV[M.cat].etiqueta)}” ${vacioDia}.`
      : deProfes ? `Nadie ha registrado movimientos ${vacioDia}.` : `No hay movimientos tuyos ${vacioDia}.`}
      <span>${resumen.total && M.cat ? 'Quita el filtro para ver el resto.' : ''}</span></div>`;
  } else if (esDia) {
    cuerpo = agruparPorDia(visibles).map(g => g.eventos.map(x => htmlFilaMovimiento(x, mostrarProfesor)).join('')).join('');
  } else {
    cuerpo = agruparPorDia(visibles).map(g => `
      <div class="mov-dia-cab"><span>${e(diaLargo(g.dia))}${g.dia === hoy ? ' <em>hoy</em>' : ''}</span><small>${g.eventos.reduce((s, x) => s + (x.n || 1), 0)}</small></div>
      ${g.eventos.map(x => htmlFilaMovimiento(x, mostrarProfesor)).join('')}`).join('');
  }

  cont.innerHTML = `
  <div class="mov-cabecera">
    <h3 class="mov-h">🕘 ${veTodos ? 'Movimientos' : 'Mis movimientos'}</h3>
    ${veTodos ? `<div class="segmentos mov-seg">
      <button class="seg ${deProfes ? 'activo' : ''}" data-mov-alcance="profes">👥 Profesores</button>
      <button class="seg ${!deProfes ? 'activo' : ''}" data-mov-alcance="mios">👤 Míos</button>
    </div>` : ''}
    <span class="flex1"></span>
    <div class="segmentos mov-seg">
      <button class="seg ${esDia ? 'activo' : ''}" data-mov-modo="dia">Día</button>
      <button class="seg ${!esDia ? 'activo' : ''}" data-mov-modo="semana">Semana</button>
    </div>
  </div>
  <div class="mov-nav">
    <button class="btn chico liso" id="mov-ant" title="${esDia ? 'Día anterior' : 'Semana anterior'}">‹</button>
    <strong class="mov-etiqueta">${e(etiqueta)}</strong>
    <button class="btn chico liso" id="mov-sig" title="${esDia ? 'Día siguiente' : 'Semana siguiente'}">›</button>
    ${esActual ? '' : '<button class="btn chico" id="mov-hoy">Volver a hoy</button>'}
  </div>
  <div class="mov-semana">
    ${semana.map((x, i) => {
      const seleccionado = esDia && x.dia === M.ancla;
      return `<button class="mov-dia ${seleccionado ? 'sel' : ''} ${x.dia === hoy ? 'es-hoy' : ''} ${x.dia > hoy ? 'futuro' : ''}" data-mov-dia="${x.dia}" title="${e(diaLargo(x.dia))}: ${x.n} movimiento${x.n === 1 ? '' : 's'}">
        <span class="mov-dia-n">${x.n || ''}</span>
        <span class="mov-dia-barra"><i style="height:${x.n ? Math.max(8, Math.round(x.n / maxDia * 100)) : 0}%"></i></span>
        <span class="mov-dia-letra">${DIAS_CORTO[i]}</span>
        <span class="mov-dia-num">${Number(x.dia.slice(8))}</span>
      </button>`;
    }).join('')}
  </div>
  ${tarjetasProfes}
  ${enRangoVista.length ? `<div class="mov-resumen">
    <div class="mov-chips">${chips}</div>
    ${resumen.cobrado > 0 ? `<div class="mov-cobrado" title="Dinero cobrado en este periodo">💰 <strong>${formatoImporte(resumen.cobrado)}€</strong> cobrados</div>` : ''}
  </div>` : ''}
  <div class="mov-lista-caja">${cuerpo}</div>`;

  const repintar = () => pintarPanelMovimientos();
  cont.querySelectorAll('[data-mov-alcance]').forEach(b => b.onclick = () => { M.alcance = b.dataset.movAlcance; M.prof = ''; M.cat = ''; repintar(); });
  cont.querySelectorAll('[data-mov-modo]').forEach(b => b.onclick = () => { M.modo = b.dataset.movModo; repintar(); });
  cont.querySelectorAll('[data-mov-prof]').forEach(b => b.onclick = () => { M.prof = b.dataset.movProf; repintar(); });
  cont.querySelectorAll('[data-mov-cat]').forEach(b => b.onclick = () => { M.cat = M.cat === b.dataset.movCat ? '' : b.dataset.movCat; repintar(); });
  cont.querySelectorAll('[data-mov-dia]').forEach(b => b.onclick = () => { M.ancla = b.dataset.movDia; M.modo = 'dia'; repintar(); });
  const paso = esDia ? 1 : 7;
  document.getElementById('mov-ant').onclick = () => { M.ancla = sumarDias(M.ancla, -paso); repintar(); };
  document.getElementById('mov-sig').onclick = () => { M.ancla = sumarDias(M.ancla, paso); repintar(); };
  const bHoy = document.getElementById('mov-hoy');
  if (bHoy) bHoy.onclick = () => { M.ancla = hoy; repintar(); };
}

// ------------------------------------------------------------ mensajes
//
// Pestaña "Mensajes" (solo administradores): mensajes sueltos por WhatsApp con
// plantillas de Meta — felicitaciones de Navidad, avisos de que un justificante
// o un recibo llevaba un error (con el PDF correcto), etc. — a uno o a muchos
// números. Las plantillas viven en la tabla `mensajes_plantillas`; NADA se puede
// enviar hasta que cada una esté creada y aprobada en Meta y se marque como
// activa EN LA BASE DE DATOS (a mano, `update mensajes_plantillas set activa =
// true where tipo = ...`; la pantalla no tiene control para eso a propósito:
// las crea y las activa el desarrollador). Lo comprueba la pantalla y, por si
// acaso, también el servidor: supabase/functions/enviar-mensaje.

const normalizarBusqueda = (s) => apellidosNormalizados(String(s || ''));

// Estado de la pantalla (se conserva al cambiar de pestaña y volver).
function msgEstado() {
  if (!S.msg) S.msg = { tipo: '', filtro: '', seleccion: new Set(), recibosSel: new Set() };
  return S.msg;
}
const plantillaDe = (tipo) => S.plantillasMensajes.find(p => p.tipo === tipo);
const ICONOS_MENSAJE = {
  felicitacion_navidad: '🎄', recibo_enviado_por_error: '🚫', recibo_cantidad_incorrecta: '✏️', justificante_enviado_por_error: '↩️'
};

// "34612345678" -> "+34 612 345 678"
function telefonoBonito(t) {
  const s = String(t || '');
  return /^34\d{9}$/.test(s) ? `+34 ${s.slice(2, 5)} ${s.slice(5, 8)} ${s.slice(8)}` : (s ? `+${s}` : '');
}

// Los datos que lleva cada plantilla, en el orden de sus {{1}}, {{2}}…
function variablesDeMensaje(pl, { nombreContacto, recibo }) {
  const nombre = primerNombre(nombreContacto);
  const v = recibo
    ? [nombre, `${primerNombre(recibo.alumnos?.nombre || recibo.alumno_nombre, 'el alumno')}: ${conceptoSinProgenitor(recibo.concepto)}`, `${formatoImporte(recibo.importe)}€`]
    : [nombre];
  const n = Array.isArray(pl.variables) ? pl.variables.length : v.length;
  while (v.length < n) v.push('-');
  return v.slice(0, n).map(limpiarVariable);
}

// A quién se va a mandar (lo que esté marcado), con los datos de cada uno.
function destinatariosDeMensaje() {
  const M = msgEstado();
  const pl = plantillaDe(M.tipo);
  const res = { pl, lista: [], problema: '' };
  if (!pl) return res;
  if (pl.lleva_pdf) {
    // Cada recibo marcado es un mensaje, con su PDF (dos hermanos, dos mensajes).
    for (const r of S.recibos.filter(x => M.recibosSel.has(x.id))) {
      const telefono = telefonoWa(telefonoDeRecibo(r));
      if (!telefono) continue;
      const nombre = destinatarioDeRecibo(r);
      res.lista.push({ telefono, nombre, recibo: r, variables: variablesDeMensaje(pl, { nombreContacto: nombre, recibo: r }), alumnoId: r.alumno_id, reciboId: r.id });
    }
  } else {
    for (const f of familiasDeAlumnos(S.alumnos).familias.filter(x => M.seleccion.has(x.telefono))) {
      res.lista.push({
        telefono: f.telefono, nombre: f.contacto, variables: variablesDeMensaje(pl, { nombreContacto: f.contacto }),
        alumnoId: f.alumnoIds.length === 1 ? f.alumnoIds[0] : null, reciboId: null
      });
    }
  }
  if (!pl.activa) res.problema = '⏳ Este mensaje aún no está disponible.';
  else if (pl.lleva_video && !pl.video_ruta) res.problema = 'Falta elegir el vídeo.';
  return res;
}

// ------- pintado: elegir mensaje, ver cómo queda, marcar y enviar
function renderMensajes() {
  if (!S.profesor?.es_admin) { S.vista = 'inicio'; renderInicio(); return; }
  const M = msgEstado();
  document.getElementById('contenido').innerHTML = `
  <div class="msg-pagina">
    <div class="msg-titulo"><h2>💬 Mensajes por WhatsApp</h2></div>
    <div class="msg-tipos">
      ${S.plantillasMensajes.map(p => `
      <button class="msg-tipo ${M.tipo === p.tipo ? 'activo' : ''}" data-msg-tipo="${e(p.tipo)}" title="${e(p.descripcion)}">
        <span class="msg-tipo-icono">${ICONOS_MENSAJE[p.tipo] || '💬'}</span>
        <strong>${e(p.titulo)}</strong>
        ${p.activa ? '' : '<small>Aún no disponible</small>'}
      </button>`).join('') || '<div class="vacio">No hay tipos de mensaje configurados.</div>'}
    </div>

    <div id="msg-formulario">${M.tipo && plantillaDe(M.tipo) ? '' : '<p class="ayuda msg-elige">👆 Elige qué quieres enviar.</p>'}</div>

    <section class="msg-historial">
      <h3 class="msg-subtitulo">Mensajes enviados</h3>
      <div id="msg-historial"></div>
    </section>
  </div>`;

  document.querySelectorAll('[data-msg-tipo]').forEach(b => b.onclick = () => {
    M.tipo = b.dataset.msgTipo; M.filtro = ''; M.seleccion = new Set(); M.recibosSel = new Set();
    renderMensajes();
  });
  pintarFormularioMensaje();
  pintarHistorialMensajes();
}

function pintarFormularioMensaje() {
  const cont = document.getElementById('msg-formulario');
  const M = msgEstado();
  const pl = plantillaDe(M.tipo);
  if (!cont || !pl) return;
  // "Marcar todas" solo en las felicitaciones: un aviso de error a todo el
  // mundo de un toque sería demasiado fácil de mandar sin querer.
  const conTodas = !pl.lleva_pdf && pl.categoria === 'marketing';

  cont.innerHTML = `
    <div class="msg-dos">
      <section class="msg-caja">
        <h3 class="msg-subtitulo">${pl.lleva_pdf ? 'Marca el recibo' : 'Marca a quién'}</h3>
        <input id="msg-filtro" type="search" placeholder="${pl.lleva_pdf ? 'Buscar alumno o recibo…' : 'Buscar alumno o familia…'}" value="${e(M.filtro)}">
        <div class="msg-fila-cab">
          ${conTodas ? '<button class="btn chico" id="msg-todas">Marcar todas</button>' : ''}
          <button class="btn chico liso" id="msg-ninguna">Quitar marcas</button>
          <span class="flex1"></span>
          <span class="msg-contador" id="msg-contador-sel"></span>
        </div>
        <div class="msg-familias" id="msg-lista"></div>
        <p class="ayuda" id="msg-sin-tel"></p>
      </section>
      <aside class="msg-caja msg-vista">
        <h3 class="msg-subtitulo">Así se ve el mensaje</h3>
        <div class="msg-chat">
          <div class="msg-burbuja">
            ${pl.lleva_video ? `<video id="msg-video-ver" controls playsinline preload="metadata" ${pl.video_ruta ? '' : 'hidden'}></video>` : ''}
            ${pl.lleva_pdf ? '<div class="msg-pdf" id="msg-pdf-nombre">📄 recibo.pdf</div>' : ''}
            ${pl.titulo_mensaje ? `<div class="msg-cabecera">${e(pl.titulo_mensaje)}</div>` : ''}
            <div class="msg-texto" id="msg-texto"></div>
            ${pl.pie ? `<div class="msg-pie">${e(pl.pie)}</div>` : ''}
          </div>
        </div>
        ${pl.lleva_video ? `<div class="msg-video-pie">
          <label class="btn chico liso msg-video-boton">${pl.video_ruta ? 'Cambiar vídeo' : 'Elegir vídeo'}<input type="file" id="msg-video-file" accept="video/mp4" hidden></label>
          <span class="ayuda" id="msg-video-estado">${pl.video_ruta ? 'Cargando el vídeo…' : ''}</span>
        </div>` : ''}
        <p class="msg-problema" id="msg-problema"></p>
        <button class="btn primario msg-boton-enviar" id="msg-enviar" disabled>Enviar</button>
      </aside>
    </div>`;

  const filtro = document.getElementById('msg-filtro');
  filtro.oninput = () => { M.filtro = filtro.value; pintarListaMensaje(); };
  const todas = document.getElementById('msg-todas');
  if (todas) todas.onclick = () => {
    familiasDeAlumnos(S.alumnos).familias.forEach(f => M.seleccion.add(f.telefono));
    pintarListaMensaje(); pintarResumenMensaje();
  };
  document.getElementById('msg-ninguna').onclick = () => {
    M.seleccion = new Set(); M.recibosSel = new Set();
    pintarListaMensaje(); pintarResumenMensaje();
  };
  document.getElementById('msg-enviar').onclick = () => enviarLoteMensajes();
  pintarListaMensaje();
  pintarResumenMensaje();
  pintarVideoMensaje();
}

// El vídeo de la cabecera (felicitaciones): se guarda una vez para todos los
// administradores en el almacén privado "mensajes" y lo añade el servidor al
// enviar. Solo se carga al elegir el mensaje, no al marcar familias.
async function pintarVideoMensaje() {
  const pl = plantillaDe(msgEstado().tipo);
  const archivo = document.getElementById('msg-video-file');
  if (!pl?.lleva_video || !archivo) return;
  const estado = document.getElementById('msg-video-estado');
  archivo.onchange = async () => {
    const f = archivo.files[0];
    if (!f) return;
    if (f.type !== 'video/mp4') return avisar('El vídeo tiene que ser un archivo MP4.', true);
    if (f.size > 16 * 1024 * 1024) return avisar('El vídeo pesa más de 16 MB, que es lo máximo que admite WhatsApp.', true);
    estado.textContent = 'Subiendo el vídeo…';
    const ruta = `video/${pl.tipo}-${Date.now()}.mp4`;
    const { error } = await S.sb.storage.from('mensajes').upload(ruta, f, { contentType: 'video/mp4' });
    if (error) { estado.textContent = ''; return avisar('No se pudo subir el vídeo: ' + error.message, true); }
    const { error: e2 } = await S.sb.from('mensajes_plantillas')
      .update({ video_ruta: ruta, video_media_id: null, video_media_en: null }).eq('tipo', pl.tipo);
    if (e2) return avisar('No se pudo guardar el vídeo: ' + e2.message, true);
    await cargarMensajes();
    if (S.vista === 'mensajes') renderMensajes();
    avisar('Vídeo guardado.');
  };
  if (!pl.video_ruta) return;
  const { data, error } = await S.sb.storage.from('mensajes').createSignedUrl(pl.video_ruta, 3600);
  if (error || !data?.signedUrl) { estado.textContent = 'No se pudo cargar la vista previa del vídeo.'; return; }
  const ver = document.getElementById('msg-video-ver');
  if (ver) { ver.src = data.signedUrl; estado.textContent = ''; }
}

// La lista con casillas: familias, o recibos en los mensajes que llevan PDF.
function pintarListaMensaje() {
  const M = msgEstado();
  const pl = plantillaDe(M.tipo);
  const lista = document.getElementById('msg-lista');
  if (!pl || !lista) return;
  const q = normalizarBusqueda(M.filtro);
  const fila = (clave, marcada, titulo, detalle, derecha, sinTel) => `
    <label class="msg-familia ${sinTel ? 'sin-tel' : ''}">
      <input type="checkbox" data-msg-marca="${e(clave)}" ${marcada ? 'checked' : ''} ${sinTel ? 'disabled' : ''}>
      <span class="msg-familia-quien"><span class="msg-familia-nombre">${e(titulo)}</span>${detalle ? `<span>${e(detalle)}</span>` : ''}</span>
      <small>${e(derecha)}</small>
    </label>`;
  let filas = '';
  let sinTelefono = [];
  if (pl.lleva_pdf) {
    const coinciden = S.recibos
      .filter(r => !q || normalizarBusqueda(`${r.alumnos?.nombre || r.alumno_nombre || ''} R-${String(r.referencia).padStart(5, '0')} ${r.concepto}`).includes(q))
      .slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    // Los marcados no desaparecen aunque se busque otra cosa.
    const marcados = S.recibos.filter(r => M.recibosSel.has(r.id));
    filas = [...marcados, ...coinciden.filter(r => !M.recibosSel.has(r.id)).slice(0, 30)].map(r => {
      const tel = telefonoWa(telefonoDeRecibo(r));
      return fila(r.id, M.recibosSel.has(r.id), r.alumnos?.nombre || r.alumno_nombre || '',
        `R-${String(r.referencia).padStart(5, '0')} · ${r.concepto} · ${formatoImporte(r.importe)}€ · ${r.estado === 'pagado' ? 'cobrado' : 'pendiente'}`,
        tel ? telefonoBonito(tel) : 'sin teléfono', !tel);
    }).join('');
  } else {
    const datos = familiasDeAlumnos(S.alumnos);
    sinTelefono = datos.sinTelefono;
    filas = datos.familias
      .filter(f => !q || normalizarBusqueda(`${f.etiqueta} ${f.contacto}`).includes(q))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta))
      .map(f => fila(f.telefono, M.seleccion.has(f.telefono), f.etiqueta, f.contacto && f.contacto !== f.etiqueta ? f.contacto : '', telefonoBonito(f.telefono), false))
      .join('');
  }
  const arriba = lista.scrollTop;
  lista.innerHTML = filas || '<p class="ayuda">No hay nadie con esa búsqueda.</p>';
  lista.scrollTop = arriba;
  const marcas = pl.lleva_pdf ? M.recibosSel : M.seleccion;
  lista.querySelectorAll('[data-msg-marca]').forEach(c => c.onchange = () => {
    if (c.checked) marcas.add(c.dataset.msgMarca); else marcas.delete(c.dataset.msgMarca);
    pintarResumenMensaje();
  });
  document.getElementById('msg-sin-tel').textContent = sinTelefono.length
    ? `⚠ Sin teléfono válido (no se les puede escribir): ${unirNombres(sinTelefono)}.` : '';
}

// Lo que cambia al marcar: el texto de la vista previa, la cuenta y el botón.
function pintarResumenMensaje() {
  const boton = document.getElementById('msg-enviar');
  if (!boton) return;
  const d = destinatariosDeMensaje();
  const pl = d.pl;
  if (!pl) return;
  const n = d.lista.length;
  const primero = d.lista[0];
  document.getElementById('msg-texto').textContent = rellenarPlantilla(pl.cuerpo, primero?.variables || pl.ejemplos || []);
  const pdf = document.getElementById('msg-pdf-nombre');
  if (pdf) pdf.textContent = primero?.recibo
    ? `📄 Recibo_${(primero.recibo.alumnos?.nombre || primero.recibo.alumno_nombre || '').replace(/\s+/g, '_')}.pdf` : '📄 recibo.pdf';
  const cuantos = pl.lleva_pdf ? `${n} recibo${n === 1 ? '' : 's'}` : `${n} familia${n === 1 ? '' : 's'}`;
  document.getElementById('msg-contador-sel').textContent = n ? `${cuantos} marcad${pl.lleva_pdf ? 'o' : 'a'}${n === 1 ? '' : 's'}` : '';
  document.getElementById('msg-problema').textContent = d.problema;
  boton.disabled = Boolean(d.problema) || !n;
  boton.textContent = !n ? (pl.lleva_pdf ? 'Marca un recibo' : 'Marca a quién enviarlo') : `📤 Enviar a ${pl.lleva_pdf ? (n === 1 ? '1 número' : `${n} números`) : cuantos}`;
}

// Por qué no llegó, en cristiano (códigos de error de WhatsApp).
const MOTIVOS_WHATSAPP = {
  131026: 'WhatsApp no ha podido entregarlo: revisa el número (puede que no tenga WhatsApp o que lo tenga sin actualizar).',
  131049: 'Meta no lo ha entregado por su límite de mensajes de publicidad: prueba otro día.',
  131050: 'Esta persona ha pedido no recibir mensajes de promoción.',
  131053: 'WhatsApp no ha podido procesar el archivo adjunto.'
};
// Cómo va cada mensaje: 'enviado', 'entregado', 'leido' o 'error'.
function entregaDeMensaje(m) {
  if (m.estado === 'error') return { clave: 'error', motivo: m.error || '' };
  const x = S.mensajesEstados[m.whatsapp_message_id];
  if (x?.estado !== 'fallido') return { clave: x?.estado || 'enviado', motivo: '' };
  const err = x.error?.[0];
  return { clave: 'error', motivo: MOTIVOS_WHATSAPP[err?.code] || err?.title || 'WhatsApp no ha podido entregarlo.' };
}
const CHIP_ENTREGA = {
  enviado: '<span class="chip envio-si">✓ Enviado</span>',
  entregado: '<span class="chip envio-si">✓✓ Entregado</span>',
  leido: '<span class="chip wa-leido">✓✓ Leído</span>',
  error: '<span class="chip pendiente">⚠ No se ha podido enviar</span>'
};

// El historial, separado por mensaje: cuántos van leídos y cuáles han fallado.
function pintarHistorialMensajes() {
  const cont = document.getElementById('msg-historial');
  if (!cont) return;
  const M = msgEstado();
  // La primera vez salen abiertos los que tienen envíos; luego, como se dejen.
  if (!M.abiertos && S.mensajesEnviados.length) M.abiertos = new Set(S.mensajesEnviados.map(m => m.tipo));
  cont.innerHTML = S.plantillasMensajes.map(pl => {
    const suyos = S.mensajesEnviados.filter(m => m.tipo === pl.tipo).map(m => ({ m, ent: entregaDeMensaje(m) }));
    const chip = (clave, clase, uno, varios) => {
      const n = suyos.filter(x => x.ent.clave === clave).length;
      return n ? `<span class="chip ${clase}">${n} ${n === 1 ? uno : varios}</span>` : '';
    };
    const resumen = suyos.length
      ? chip('leido', 'wa-leido', 'leído', 'leídos') + chip('entregado', 'envio-si', 'entregado sin leer', 'entregados sin leer')
        + chip('enviado', 'envio-si', 'enviado', 'enviados') + chip('error', 'pendiente', 'con error', 'con error')
      : '<span class="ayuda">Todavía no se ha enviado</span>';
    const filas = suyos.map(({ m, ent }) => {
      const quien = S.profesores.find(p => p.id === m.profesor_id)?.nombre || '';
      const nombre = S.alumnos.find(a => a.id === m.alumno_id)?.nombre || m.nombre || 'Sin nombre';
      const cuando = `${new Date(m.fecha).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} ${horaLocal(m.fecha)}`;
      return `<div class="msg-envio ${ent.clave}">
        <span class="msg-envio-quien"><strong>${e(nombre)}</strong>
          <small>${e(telefonoBonito(m.telefono))} · ${e(cuando)}${quien ? ` · ${e(quien)}` : ''}</small>
          ${ent.motivo ? `<em>${e(ent.motivo)}</em>` : ''}</span>
        ${CHIP_ENTREGA[ent.clave]}
      </div>`;
    }).join('');
    return `<details class="msg-grupo" data-msg-grupo="${e(pl.tipo)}" ${M.abiertos?.has(pl.tipo) ? 'open' : ''}>
      <summary><span class="msg-grupo-nombre">${ICONOS_MENSAJE[pl.tipo] || '💬'} ${e(pl.titulo)}</span><span class="msg-grupo-resumen">${resumen}</span></summary>
      ${suyos.length ? `<div class="msg-envios">${filas}</div>` : ''}
    </details>`;
  }).join('') + '<p class="ayuda">«Leído» solo sale si esa persona tiene activadas las confirmaciones de lectura.</p>';
  cont.querySelectorAll('[data-msg-grupo]').forEach(d => d.ontoggle = () => {
    if (!M.abiertos) M.abiertos = new Set();
    if (d.open) M.abiertos.add(d.dataset.msgGrupo); else M.abiertos.delete(d.dataset.msgGrupo);
  });
}

// ------- envío
// PDF del recibo (o del justificante, con el sello PAGADO) tal como está AHORA
// — con el importe actual, que es justo lo que se ha corregido.
async function pdfDeReciboParaMensaje(r, pagado) {
  const bytes = await generarReciboPdf({
    fechaEmision: fmtFecha(r.fecha_emision),
    recibiDe: nombreParaReciboPdf(r),
    cantidadLetras: importeALetras(r.importe),
    concepto: r.concepto,
    desglose: desgloseDeRecibo(r.concepto, r.importe, r.importe_matricula) || undefined,
    totalCifra: formatoImporte(r.importe),
    referencia: 'R-' + String(r.referencia).padStart(5, '0'),
    logoPngBase64: S.logoBase64,
    pagado,
    fechaPago: pagado ? fmtFecha((r.fecha_pago || new Date().toISOString()).slice(0, 10)) : null
  });
  return { base64: bytesABase64(bytes), nombreArchivo: nombreArchivoRecibo(r.alumnos?.nombre || r.alumno_nombre || 'alumno', r.concepto, pagado) };
}

// Mensaje de error de una función de Supabase que respondió con error.
async function textoErrorFuncion(error) {
  try {
    const j = await error.context.json();
    if (j?.error) return { texto: j.error, inactiva: Boolean(j.inactiva) };
  } catch { /* sin cuerpo legible */ }
  return { texto: error.message || 'el servidor rechazó el envío', inactiva: false };
}

async function enviarLoteMensajes() {
  const d = destinatariosDeMensaje();
  const pl = d.pl;
  if (!pl || d.problema || !d.lista.length) return;
  const n = d.lista.length;
  const aviso = pl.categoria === 'marketing'
    ? ' Es un mensaje de felicitación/promoción: envíalo solo a familias que han aceptado recibir mensajes de la academia.' : '';
  if (!(await confirmarAccion(`Vas a enviar «${pl.titulo}» a ${n} número${n === 1 ? '' : 's'}.${aviso} No se puede deshacer.`))) return;

  let cancelado = false;
  abrirModal(`
    <h2>Enviando «${e(pl.titulo)}»…</h2>
    <p class="ayuda" id="msg-prog-texto">Preparando…</p>
    <div class="msg-barra"><i id="msg-prog-barra" style="width:0%"></i></div>
    <div class="pie-modal"><button class="btn liso" id="msg-prog-cancelar">Parar</button></div>`);
  document.getElementById('msg-prog-cancelar').onclick = () => { cancelado = true; };

  const resultados = [];
  for (let i = 0; i < d.lista.length && !cancelado; i++) {
    const dst = d.lista[i];
    document.getElementById('msg-prog-texto').textContent = `Enviando ${i + 1} de ${n}…`;
    document.getElementById('msg-prog-barra').style.width = `${Math.round((i / n) * 100)}%`;
    let res;
    try {
      // Con PDF, cada destinatario lleva el de SU recibo.
      const pdf = pl.lleva_pdf ? await pdfDeReciboParaMensaje(dst.recibo, dst.recibo.estado === 'pagado') : null;
      const { data, error } = await S.sb.functions.invoke('enviar-mensaje', {
        body: { tipo: pl.tipo, telefono: dst.telefono, variables: dst.variables, ...(pdf ? { pdfBase64: pdf.base64, nombreArchivo: pdf.nombreArchivo } : {}) }
      });
      if (error) { const t = await textoErrorFuncion(error); res = { ok: false, error: t.texto, inactiva: t.inactiva }; }
      else if (data?.ok) res = { ok: true, mensajeId: data.mensajeId || null };
      else res = { ok: false, error: data?.error || 'error desconocido', inactiva: Boolean(data?.inactiva) };
    } catch (err) {
      res = { ok: false, error: err.message };
    }
    resultados.push({ dst, res });
    if (res.inactiva) break; // la plantilla no está activa: no tiene sentido seguir
    await new Promise(r => setTimeout(r, 250)); // sin atropellar a la API de WhatsApp
  }

  // Todo queda anotado, también lo que falló.
  if (resultados.length) {
    const { error } = await S.sb.from('mensajes_whatsapp').insert(resultados.map(({ dst, res }) => ({
      tipo: pl.tipo, telefono: dst.telefono, nombre: dst.nombre || null, alumno_id: dst.alumnoId, recibo_id: dst.reciboId,
      variables: dst.variables, estado: res.ok ? 'enviado' : 'error', error: res.ok ? null : String(res.error).slice(0, 500),
      whatsapp_message_id: res.mensajeId || null
    })));
    if (error) console.warn('No se pudo guardar el historial de mensajes:', error.message);
  }
  const ok = resultados.filter(x => x.res.ok).length;
  const fallos = resultados.filter(x => !x.res.ok);
  if (ok) {
    registrarActividad('mensaje', {
      detalle: `${pl.titulo} · ${ok} enviado${ok === 1 ? '' : 's'}${fallos.length ? `, ${fallos.length} con error` : ''}`, importe: null
    });
  }
  // Lo marcado se quita, para no mandarlo dos veces sin querer.
  msgEstado().seleccion = new Set();
  msgEstado().recibosSel = new Set();
  await cargarMensajes();
  if (S.vista === 'mensajes') renderMensajes();

  const sinEnviar = n - resultados.length;
  abrirModal(`
    <h2>${fallos.length ? 'Terminado, con errores' : 'Enviado ✓'}</h2>
    <p><strong>${ok}</strong> enviado${ok === 1 ? '' : 's'}${fallos.length ? ` · <strong>${fallos.length}</strong> con error` : ''}${sinEnviar ? ` · ${sinEnviar} sin enviar (parado)` : ''}.</p>
    ${fallos.length ? `<ul class="detalle-alumnos" style="columns:1">${fallos.map(f => `<li>${e(f.dst.nombre || telefonoBonito(f.dst.telefono))} <small>${e(telefonoBonito(f.dst.telefono))}</small><br><small>${e(f.res.error)}</small></li>`).join('')}</ul>` : ''}
    <p class="ayuda">«Enviado» significa que WhatsApp ha aceptado el mensaje; si el número no tiene WhatsApp no llegará aunque salga aquí.</p>
    <div class="pie-modal"><button class="btn primario" id="msg-fin">Cerrar</button></div>`);
  document.getElementById('msg-fin').onclick = cerrarModal;
}

// ------------------------------------------------------------ talleres
//
// Pestaña "Talleres" (solo administradores). Apartado APARTE de los recibos de
// mensualidad (tablas propias: talleres, taller_alumnos, taller_recibos): un
// recibo de taller nunca cuenta como mensualidad, no bloquea la generación del
// mes y no mete a nadie en "alumnos activos". Pasos de cada apuntado:
// APUNTADO (solo se mete, con sus días y su precio) → RECIBO (se genera cuando
// se quiera; ahí recibe su número T-) → COBRADO. El cobro entra en Ingresos y
// gastos ("Talleres") con la fecha en que se cobra. Fechas, concepto,
// calendario y precios: lib/talleres.js.
//
// El WhatsApp usa las plantillas de recibo y de justificante YA aprobadas (la
// función enviar-whatsapp de siempre, sin cambios); lo que va en su hueco del
// concepto se adapta a cómo está escrita cada una (datoWhatsAppTaller).

const COLORES_TALLER = ['#8E5BBF', '#C8506A', '#1A6DC4', '#1E8E4E', '#E07B12', '#00897B', '#B23A8C', '#7B5E3B'];

function estadoTalleres() {
  if (!S.talleresVista) S.talleresVista = { vista: 'tarjetas', taller: '', modo: 'fichas', fase: '', semana: '', texto: '', orden: 'alumno' };
  return S.talleresVista;
}
const tallerPorId = (id) => S.talleres.find(t => t.id === id);
const numeroTaller = (r) => (r.referencia != null ? 'T-' + String(r.referencia).padStart(5, '0') : '');
const nombreEnTaller = (r) => (r.alumno_id && S.alumnos.find(a => a.id === r.alumno_id)?.nombre) || r.alumno_nombre;
const esSoloTalleres = (r) => Boolean(r.taller_alumno_id);
// En qué paso está: 'apuntado' (sin recibo) · 'recibo' (por cobrar) · 'cobrado'
const faseTaller = (r) => (r.estado === 'pagado' ? 'cobrado' : r.referencia != null ? 'recibo' : 'apuntado');
const NOMBRE_FASE = { apuntado: 'sin recibo', recibo: 'pendiente', cobrado: 'cobrado' };
const euros = (n) => `${formatoImporte(Number(n))}€`;
const sumaImportes = (lista) => lista.reduce((s, r) => s + Number(r.importe), 0);
const diaCorto = (iso) => fmtFecha(fechaISO(new Date(iso)));
// Para los cuadros de texto: 45.5 -> "45,50"
const eurosParaCampo = (n) => (Number(n) ? formatoImporte(Number(n)) : (n === 0 || n === '0' ? '0' : ''));
// "Del 21 dic al 1 ene" · "7 dic"
const textoDelAl = (t) => (t.desde === t.hasta
  ? etiquetaTramo(t)
  : `Del ${etiquetaTramo({ desde: t.desde, hasta: t.desde })} al ${etiquetaTramo({ desde: t.hasta, hasta: t.hasta })}`);
const fechasDelTaller = (t) => (t?.fecha_desde ? { desde: t.fecha_desde, hasta: t.fecha_hasta } : null);

function chipTaller(tallerId) {
  const t = tallerPorId(tallerId);
  return `<span class="tl-chip" style="--c:${e(t?.color || '#8E5BBF')}">${e(t?.nombre || 'Taller')}</span>`;
}

// ------- cobros: los mismos tres que en los recibos de la academia
const pagosGuardadosTaller = (id) => S.tallerPagos.filter(p => p.taller_recibo_id === id);
const parcialDeTaller = (r) => (r.estado !== 'pagado' ? Number(r.importe_parcial) || 0 : 0);
const enCentimos = (n) => Math.round(Number(n) * 100);
// "Efectivo", "Banco" o "Efectivo + Banco" (a plazos pueden ser las dos).
function textoCuentasTaller(r) {
  const deLosPagos = pagosGuardadosTaller(r.id).map(p => p.cuenta);
  const cuentas = deLosPagos.length ? ['efectivo', 'banco'].filter(c => deLosPagos.includes(c)) : (r.cuenta ? [r.cuenta] : []);
  return cuentas.map(c => (c === 'banco' ? 'Banco' : 'Efectivo')).join(' + ');
}
// Igual que en la academia: sin haber enviado el recibo (ni cobrado nada) se
// cobra con "Cobro rápido"; si ya se envió o va a plazos, con "Cobrado".
const tocaCobroRapido = (r) => !r.fecha_envio_whatsapp && !parcialDeTaller(r);
function botonesCobroTaller(r, tam = '') {
  const cobrar = tocaCobroRapido(r)
    ? `<button type="button" class="btn ${tam} cobro-rapido" data-tl-rapido="${r.id}" title="Cobrado en persona al momento, sin enviar nada">⚡ Cobro rápido</button>`
    : `<button type="button" class="btn ${tam} pagar" data-tl-cobrar="${r.id}">✓ Cobrado</button>`;
  const plazos = Number(r.importe) > 0
    ? `<button type="button" class="btn ${tam} pago-incompleto" data-tl-incompleto="${r.id}" title="Registrar un pago parcial">Pago incompleto</button>` : '';
  return cobrar + plazos;
}
// Estado (mismo texto y color que en los recibos), lo que queda y los avisos.
function chipsEstadoTaller(r) {
  if (r.referencia == null) return '';
  const estado = estadoRecibo({
    cobro_rapido: r.cobro_rapido, fecha_envio_whatsapp: r.fecha_envio_whatsapp,
    fecha_envio_whatsapp_pago: r.fecha_justificante, justificante_papel: r.justificante_papel
  }, r.estado === 'pagado');
  const parcial = parcialDeTaller(r);
  const sinAvisar = r.pagos_sin_avisar || 0;
  const aviso = sinAvisar
    ? `<span class="chip justificante-no" title="Hay pagos de este recibo a los que todavía no se ha mandado el justificante">⚠ ${sinAvisar} pago${sinAvisar === 1 ? '' : 's'} sin justificante</span>`
    : '<span class="chip justificante-si" title="Todos los pagos de este recibo ya tienen su justificante enviado">✓ Justificante enviado</span>';
  return `<div class="estado-chips">
    <span class="chip ${estado.clase}">${estado.texto}</span>
    ${parcial ? `<span class="chip pago-parcial" title="Ya han pagado ${euros(parcial)} de ${euros(r.importe)}">Quedan ${euros(pendienteDe(r))}</span>${aviso}` : ''}
  </div>`;
}
// Para las tablas (Admin Revisor y ficha del alumno).
function chipCortoTaller(r) {
  if (parcialDeTaller(r)) return `<span class="chip pago-parcial">Quedan ${euros(pendienteDe(r))}</span>`;
  if (r.estado === 'pagado') {
    return r.cobro_rapido ? '<span class="chip cobro-rapido">cobro rápido</span>' : '<span class="chip pagado">cobrado</span>';
  }
  return `<span class="chip pendiente">${NOMBRE_FASE[faseTaller(r)]}</span>`;
}
async function pagosDeTaller(id) {
  const { data, error } = await S.sb.from('taller_pagos').select('*').eq('taller_recibo_id', id).order('created_at');
  return error ? null : (data || []);
}

// ------- calendario dibujado
// Dos meses a la vista. Se pulsa el PRIMER día y luego el ÚLTIMO y el tramo
// queda pintado. Con `varios`, se pueden marcar varios tramos y pulsar uno
// marcado lo quita; sin él, solo hay uno (cada selección sustituye a la
// anterior). `sombra` = fechas del taller, que se ven de fondo. `ocupados` =
// días que el alumno ya tiene en ese taller: salen rayados y no se pueden coger.
function montarCalendario(caja, { tramos = [], varios = true, sombra = null, ocupados = [], alCambiar }) {
  let marcados = normalizarTramos(tramos);
  let inicio = null;
  let noSePuede = ''; // motivo del último toque rechazado
  let mes = (marcados[0]?.desde || sombra?.desde || fechaISO(new Date())).slice(0, 7);

  const cambiar = (nuevos) => { marcados = normalizarTramos(nuevos); alCambiar(marcados); };
  const dibujarMes = (m) => {
    const [anio, n] = m.split('-').map(Number);
    const hoy = fechaISO(new Date());
    return `<div class="cal-mes"><div class="cal-mes-titulo">${MESES[n - 1]} ${anio}</div>
      <div class="cal-rejilla">
        ${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(x => `<span class="cal-cab">${x}</span>`).join('')}
        ${semanasDelMes(m).flat().map(d => {
          if (!d) return '<span></span>';
          const t = marcados.find(x => d >= x.desde && d <= x.hasta);
          const cogido = diaEnTramos(ocupados, d);
          const clases = ['cal-dia', esFinDeSemana(d) && 'finde', sombra && d >= sombra.desde && d <= sombra.hasta && 'del-taller',
            cogido && 'ocupado', t && 'marcado', t && d === t.desde && 'desde', t && d === t.hasta && 'hasta', d === inicio && 'inicio', d === hoy && 'hoy']
            .filter(Boolean).join(' ');
          return `<button type="button" class="${clases}" data-cal="${d}"${cogido ? ' title="Ya está apuntado este día"' : ''}>${Number(d.slice(8))}</button>`;
        }).join('')}
      </div></div>`;
  };
  const pintar = () => {
    const ayuda = inicio ? '👉 Ahora pulsa el <strong>último</strong> día (o el mismo, si es un solo día).'
      : (marcados.length && !varios) ? 'Pulsa otro día si quieres cambiar las fechas.'
        : `Pulsa el <strong>primer</strong> día y luego el <strong>último</strong>.${varios && marcados.length ? ' Puedes marcar más tramos.' : ''}`;
    caja.innerHTML = `<div class="cal">
      <div class="cal-nav">
        <button type="button" class="btn chico" data-cal-mover="-1">‹ Antes</button>
        <span class="cal-ayuda ${noSePuede ? 'mal' : ''}">${noSePuede || ayuda}</span>
        <button type="button" class="btn chico" data-cal-mover="1">Después ›</button>
      </div>
      <div class="cal-meses">${dibujarMes(mes)}${dibujarMes(sumarMeses(mes, 1))}</div>
      <div class="cal-elegido">${marcados.length
        ? marcados.map((t, i) => `<span class="cal-tramo">📅 ${e(textoDelAl(t))}<button type="button" data-cal-quitar="${i}" title="Quitar estas fechas">✕</button></span>`).join('')
        : '<span class="cal-nada">Ninguna fecha elegida todavía.</span>'}</div>
    </div>`;
    caja.querySelectorAll('[data-cal-mover]').forEach(b => b.onclick = () => { noSePuede = ''; mes = sumarMeses(mes, Number(b.dataset.calMover)); pintar(); });
    caja.querySelectorAll('[data-cal-quitar]').forEach(b => b.onclick = () => {
      inicio = null;
      cambiar(marcados.filter((_, i) => i !== Number(b.dataset.calQuitar)));
      pintar();
    });
    caja.querySelectorAll('[data-cal]').forEach(b => b.onclick = () => {
      const d = b.dataset.cal;
      noSePuede = '';
      if (diaEnTramos(ocupados, d)) {
        noSePuede = '🚫 Ese día ya lo tiene apuntado en este taller.';
      } else if (inicio) {
        const [a, z] = [inicio, d].sort();
        inicio = null;
        if (diasDeTramos([{ desde: a, hasta: z }]).some(x => diaEnTramos(ocupados, x))) {
          noSePuede = '🚫 Entre esos dos días hay fechas que ya tiene: marca solo los días libres.';
        } else cambiar(varios ? anadirTramo(marcados, a, z) : [{ desde: a, hasta: z }]);
      } else if (varios && diaEnTramos(marcados, d)) {
        cambiar(quitarTramoCon(marcados, d));
      } else {
        inicio = d;
        if (!varios) cambiar([]);
      }
      pintar();
    });
  };
  // Mientras se elige, se va "dibujando" el tramo al pasar el ratón.
  caja.onmouseover = (ev) => {
    const b = ev.target.closest('[data-cal]');
    if (!inicio || !b) return;
    const [a, z] = [inicio, b.dataset.cal].sort();
    caja.querySelectorAll('[data-cal]').forEach(x => x.classList.toggle('previa', x.dataset.cal >= a && x.dataset.cal <= z));
  };
  pintar();
  return {
    aMedias: () => Boolean(inicio),
    poner: (nuevos) => {
      inicio = null;
      noSePuede = '';
      cambiar(restarTramos(nuevos, ocupados));
      if (marcados[0]) mes = marcados[0].desde.slice(0, 7);
      pintar();
    }
  };
}

// ------- datos de un participante
// Teléfono y persona de contacto de un alumno de la academia, con el mismo
// criterio que sus recibos (y con padres separados, el que haya).
function contactoDeAlumnoAcademia(a) {
  return {
    nombre: a.facturacion_nombre || a.tutor_nombre || a.madre_nombre || a.padre_nombre || a.nombre || '',
    telefono: a.telefono || a.tutor_telefono || a.madre_telefono || a.padre_telefono || ''
  };
}

// ------- PDF
async function pdfDeTaller(r, pagado) {
  const taller = tallerPorId(r.taller_id);
  // A plazos: sello "PAGO PARCIAL" con lo pagado, lo pendiente y el último abono.
  let parcial = null, fechaParcial = null, pagosIds = [];
  if (!pagado && parcialDeTaller(r)) {
    const pagos = await pagosDeTaller(r.id);
    if (!pagos) throw new Error('no se pudieron leer los pagos del recibo');
    const resumen = resumenJustificanteParcial(pagos, r.importe_parcial);
    pagosIds = resumen.ids;
    parcial = {
      pagadoCifra: formatoImporte(parcialDeTaller(r)),
      pendienteCifra: formatoImporte(pendienteDe(r)),
      ultimoCifra: resumen.importe != null ? formatoImporte(resumen.importe) : undefined
    };
    fechaParcial = resumen.fecha ? fmtFecha(String(resumen.fecha).slice(0, 10)) : hoyDDMMAAAA();
  }
  const bytes = await generarReciboTallerPdf({
    numero: numeroTaller(r),
    fechaEmision: diaCorto(r.recibo_generado_en || Date.now()),
    alumno: nombreEnTaller(r),
    taller: nombreDeTaller(taller?.nombre || 'Taller'),
    concepto: r.concepto,
    cantidadLetras: importeALetras(Number(r.importe)),
    fechas: normalizarTramos(r.tramos).map(etiquetaTramo),
    precio: formatoImporte(Number(r.precio)),
    descuento: formatoImporte(Number(r.descuento)),
    total: formatoImporte(Number(r.importe)),
    pagado,
    fechaPago: pagado ? (r.fecha_pago ? diaCorto(r.fecha_pago) : null) : fechaParcial,
    formaPago: pagado ? textoCuentasTaller(r).toLowerCase() : null,
    pagoParcial: parcial,
    logoPngBase64: S.logoBase64
  });
  return { bytes, pagosIds, nombreArchivo: nombreArchivoRecibo(nombreEnTaller(r), r.concepto, pagado || (parcial ? 'parcial' : false)) };
}

// Guarda y abre el PDF (en la web se descarga).
async function abrirPdfTaller(r) {
  const { bytes, nombreArchivo } = await pdfDeTaller(r, r.estado === 'pagado');
  const ruta = await window.api.savePdf(Array.from(bytes), nombreArchivo);
  if (ruta) await window.api.openPdf(ruta);
}

// ------- WhatsApp
// tipo: 'recibo' | 'pago' | 'parcial' (las tres plantillas ya aprobadas). Manda
// y apunta el envío; no pregunta ni repinta. Devuelve { ok, error, simulado }.
async function mandarTallerPorWhatsApp(r, tipo) {
  const tel = telefonoWa(r.telefono);
  if (!tel) return { ok: false, error: 'sin teléfono válido' };
  try {
    const { bytes, nombreArchivo, pagosIds } = await pdfDeTaller(r, tipo === 'pago');
    const { data, error } = await S.sb.functions.invoke('enviar-whatsapp', {
      body: {
        tipo, telefono: tel,
        nombre: primerNombre(r.contacto_nombre || nombreEnTaller(r)),
        concepto: datoWhatsAppTaller(tipo, tallerPorId(r.taller_id)?.nombre || 'Taller', r.tramos),
        importe: formatoImporte(Number(r.importe)),
        ...(tipo === 'parcial' ? { pendiente: formatoImporte(pendienteDe(r)) } : {}),
        pdfBase64: bytesABase64(bytes), nombreArchivo
      }
    });
    if (error) return { ok: false, error: 'el servidor rechazó el envío' };
    if (!data?.ok) return { ok: false, error: data?.error || 'error desconocido' };
    if (data.simulado) return { ok: true, simulado: true };
    const ahora = new Date().toISOString();
    if (tipo === 'parcial') {
      // Los pagos que recoge este justificante quedan marcados como avisados.
      if (!pagosIds.length) return { ok: true };
      const { error: e2 } = await S.sb.from('taller_pagos')
        .update({ justificante_enviado_en: ahora, justificante_enviado_por: S.profesor.id }).in('id', pagosIds);
      return { ok: true, errorMarca: e2?.message };
    }
    const cambios = tipo === 'pago'
      ? { fecha_justificante: ahora, justificante_por: S.profesor.id, justificante_papel: false }
      : { fecha_envio_whatsapp: ahora, enviado_por: S.profesor.id };
    const { error: e2 } = await S.sb.from('taller_recibos').update(cambios).eq('id', r.id);
    return { ok: true, errorMarca: e2?.message };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function enviarTallerPorWhatsApp(r, tipo) { // tipo: 'recibo' | 'pago'
  const esPago = tipo === 'pago';
  if (!telefonoWa(r.telefono)) return avisar('No tiene un teléfono válido: corrígelo con ✎ (si ya está cobrado, dáselo en papel).', true);
  const frase = fraseWhatsAppTaller(tipo, primerNombre(r.contacto_nombre || nombreEnTaller(r)),
    datoWhatsAppTaller(tipo, tallerPorId(r.taller_id)?.nombre || 'Taller', r.tramos));
  if (!(await confirmarAccion(`Se va a mandar ${esPago ? 'el justificante de pago' : 'el recibo'} ${numeroTaller(r)} por WhatsApp a ${r.telefono}. El mensaje empezará así: “${frase}” ¿Enviar?`))) return;
  const res = await mandarTallerPorWhatsApp(r, tipo);
  if (!res.ok) return avisar('No se pudo enviar: ' + res.error, true);
  if (res.simulado) return avisar('WhatsApp aún no está configurado: ha sido una simulación, no se ha enviado nada real.', true);
  cerrarModal();
  await cargarTalleres();
  repintarSiTalleres();
  avisar(res.errorMarca ? 'Enviado, pero no se pudo guardar que se envió: ' + res.errorMarca : 'Enviado por WhatsApp.', Boolean(res.errorMarca));
}

function repintarSiTalleres() {
  if (S.vista === 'talleres') renderTalleres();
}

// ------- pantalla principal
function renderTalleres() {
  if (!S.profesor?.es_admin) { S.vista = 'inicio'; renderInicio(); return; }
  const V = estadoTalleres();
  if (V.vista === 'detalle' && !tallerPorId(V.taller)) { V.vista = 'tarjetas'; V.taller = ''; }
  document.getElementById('contenido').innerHTML = '<div class="tl-pagina" id="tl-pagina"></div>';
  if (V.vista === 'detalle') pintarDetalleTaller(tallerPorId(V.taller));
  else if (V.vista === 'todos') pintarDetalleTaller(null);
  else if (V.vista === 'externos') pintarExternosTaller();
  else pintarTarjetasTalleres();
}

function irATalleres(vista, taller = '', fase = '') {
  const V = estadoTalleres();
  Object.assign(V, { vista, taller, fase, semana: '', texto: '' });
  renderTalleres();
  document.getElementById('contenido').scrollTop = 0;
}

// Contadores de arriba: lo que falta por hacer. Cada uno es un botón que filtra.
const CAJAS_TALLER = [
  { clave: 'sin-recibo', icono: '🧾', texto: 'sin recibo', clase: 'aviso' },
  { clave: 'sin-enviar', icono: '📨', texto: 'recibos sin enviar', clase: 'aviso' },
  { clave: 'sin-pagar', icono: '⏳', texto: 'sin pagar', clase: 'pendiente', dinero: true },
  { clave: 'parciales', icono: '💵', texto: 'pagos parciales', clase: 'parcial', dinero: true },
  { clave: 'sin-justificante', icono: '📤', texto: 'sin justificante', clase: 'pendiente' },
  { clave: 'pagados', icono: '✅', texto: 'pagados', clase: 'cobrado', dinero: true }
];
function cajasResumen(lista, activo = '') {
  const r = resumenSituacion(lista);
  return `<div class="tl-resumen">${CAJAS_TALLER.map(c => `
    <button type="button" class="${c.clase} ${activo === c.clave ? 'activo' : ''} ${r[c.clave].n ? '' : 'cero'}" data-tl-filtro="${c.clave}" title="Ver solo: ${c.texto}">
      <span class="tl-resumen-icono">${c.icono}</span>
      <b>${r[c.clave].n}${c.dinero ? ` <em>${euros(r[c.clave].importe)}</em>` : ''}</b><span>${c.texto}</span>
    </button>`).join('')}
  </div>`;
}

// Los talleres, en tarjetas.
function pintarTarjetasTalleres() {
  const pagina = document.getElementById('tl-pagina');
  const porTaller = (id) => S.tallerRecibos.filter(r => r.taller_id === id);
  // Los archivados solo salen si tienen apuntados (para no perderlos de vista).
  const talleres = S.talleres.filter(t => !t.archivado || porTaller(t.id).length)
    .sort((a, b) => Number(a.archivado) - Number(b.archivado)
      || String(a.fecha_desde || '9999').localeCompare(String(b.fecha_desde || '9999')) || a.nombre.localeCompare(b.nombre));

  pagina.innerHTML = `
    <div class="tl-cabecera">
      <div>
        <h2>🎨 Talleres</h2>
        <p class="ayuda">Aparte de las mensualidades.</p>
      </div>
      <span class="flex1"></span>
      <button class="btn" data-tl-ir="externos">👥 Solo de talleres (${S.tallerAlumnos.length})</button>
      <button class="btn" data-tl-ir="todos">📊 Control de pagos y envíos</button>
      <button class="btn primario" id="tl-apuntar">+ Apuntar a un taller</button>
    </div>
    ${S.tallerRecibos.length ? cajasResumen(S.tallerRecibos) : ''}
    <div class="tl-tarjetas">
      ${talleres.map(t => {
        const lista = porTaller(t.id);
        const control = resumenSituacion(lista);
        const falta = [['sin-recibo', '🧾', 'sin recibo'], ['sin-enviar', '📨', 'sin enviar'], ['sin-justificante', '📤', 'sin justificante']]
          .filter(([k]) => control[k].n).map(([k, icono, texto]) => `<span class="tl-card-aviso">${icono} ${control[k].n} ${texto}</span>`).join('');
        const porCobrar = lista.reduce((s, r) => s + pendienteDe(r), 0);
        const cobrado = lista.reduce((s, r) => s + cobradoDe(r), 0);
        const todosPagados = lista.every(r => r.estado === 'pagado');
        const nombres = [...new Set(lista.map(nombreEnTaller))];
        const fechas = fechasDelTaller(t);
        return `<button type="button" class="tl-card ${t.archivado ? 'archivado' : ''}" data-tl-abrir="${t.id}" style="--c:${e(t.color)}">
          <span class="tl-card-cab">
            <span class="tl-card-nombre">${e(t.nombre)}${t.archivado ? ' <small>(archivado)</small>' : ''}</span>
            <span class="tl-card-fechas">📅 ${fechas ? e(textoDelAl(fechas)) : 'Sin fechas puestas'}</span>
          </span>
          <span class="tl-card-cuerpo">
            <span class="tl-card-gente">
              ${nombres.slice(0, 5).map(n => `<i title="${e(n)}">${e(inicialesDe(n))}</i>`).join('')}${nombres.length > 5 ? `<i class="mas">+${nombres.length - 5}</i>` : ''}
              <b>${nombres.length ? `${nombres.length} alumno${nombres.length === 1 ? '' : 's'}` : 'Nadie apuntado todavía'}</b>
            </span>
            <span class="tl-card-dinero">
              <span class="pend"><small>Por cobrar</small><b>${euros(porCobrar)}</b></span>
              <span class="cob"><small>Cobrado</small><b>${euros(cobrado)}</b></span>
            </span>
            ${lista.length ? `<span class="tl-card-progreso"><span>✅ Han pagado <b>${control.pagados.n} de ${lista.length}</b></span><i><u style="width:${Math.round(control.pagados.n / lista.length * 100)}%"></u></i></span>` : ''}
            <span class="tl-card-pie"><span class="tl-card-avisos">${falta || (lista.length && todosPagados ? '<span class="tl-card-ok">✓ Todo hecho</span>' : '')}</span><span class="tl-card-entrar">Abrir →</span></span>
          </span>
        </button>`;
      }).join('')}
      <button type="button" class="tl-card tl-card-nueva" id="tl-nuevo-tipo"><span>＋</span>Nuevo taller</button>
    </div>`;

  document.getElementById('tl-nuevo-tipo').onclick = () => modalTipoTaller(null);
  document.getElementById('tl-apuntar').onclick = () => modalApuntarTaller({});
  pagina.querySelectorAll('[data-tl-ir]').forEach(b => b.onclick = () => {
    if (b.dataset.tlIr === 'todos') estadoTalleres().modo = 'control';
    irATalleres(b.dataset.tlIr);
  });
  pagina.querySelectorAll('[data-tl-filtro]').forEach(b => b.onclick = () => {
    estadoTalleres().modo = 'control';
    irATalleres('todos', '', b.dataset.tlFiltro);
  });
  pagina.querySelectorAll('[data-tl-abrir]').forEach(b => b.onclick = () => irATalleres('detalle', b.dataset.tlAbrir));
}

// Un taller por dentro (o, con taller = null, todos los apuntados).
function pintarDetalleTaller(taller) {
  const V = estadoTalleres();
  const pagina = document.getElementById('tl-pagina');
  const suyos = S.tallerRecibos.filter(r => !taller || r.taller_id === taller.id);
  const sinRecibo = suyos.filter(FILTROS_SITUACION['sin-recibo']);
  const semanas = ordenarListaSemanas(suyos);
  if (V.semana && !semanas.includes(V.semana)) V.semana = '';
  const fechas = fechasDelTaller(taller);

  pagina.innerHTML = `
    <button class="btn liso tl-volver" id="tl-volver">← Todos los talleres</button>
    <div class="tl-banda" style="--c:${e(taller?.color || '#5C1722')}">
      <div>
        <h2>${taller ? e(taller.nombre) : '📊 Control de talleres'}</h2>
        ${taller ? `<p>📅 ${fechas ? e(textoDelAl(fechas)) : 'Sin fechas puestas (ponlas en “Editar taller”)'}</p>` : '<p>De todos los talleres: quién ha pagado y qué falta por enviar</p>'}
      </div>
      <span class="flex1"></span>
      ${taller ? '<button class="btn" id="tl-editar-tipo">✎ Editar taller</button>' : ''}
      ${sinRecibo.length ? `<button class="btn" id="tl-generar-todos">🧾 Generar todos los recibos (${sinRecibo.length})</button>` : ''}
      <button class="btn primario" id="tl-apuntar">+ Apuntar alumno</button>
    </div>
    ${cajasResumen(suyos, V.fase)}
    <div class="barra tl-filtros">
      <div class="segmentos">
        <button type="button" class="seg ${V.modo === 'control' ? '' : 'activo'}" data-tl-modo="fichas">🗂 Fichas</button>
        <button type="button" class="seg ${V.modo === 'control' ? 'activo' : ''}" data-tl-modo="control">📊 Control</button>
      </div>
      <input id="tl-texto" type="search" placeholder="Buscar alumno, teléfono o recibo…" value="${e(V.texto)}">
      <select id="tl-fase">
        <option value="">Todos</option>
        ${CAJAS_TALLER.map(c => `<option value="${c.clave}" ${V.fase === c.clave ? 'selected' : ''}>Solo ${c.texto}</option>`).join('')}
      </select>
      <select id="tl-semana">
        <option value="">Todas las semanas</option>
        ${semanas.map(s => `<option value="${s}" ${V.semana === s ? 'selected' : ''}>Semana ${e(etiquetaSemana(s))}</option>`).join('')}
      </select>
      <select id="tl-orden">
        <option value="alumno" ${V.orden === 'alumno' ? 'selected' : ''}>Ordenar por nombre</option>
        <option value="fecha" ${V.orden === 'fecha' ? 'selected' : ''}>Ordenar por fecha</option>
        ${taller ? '' : `<option value="taller" ${V.orden === 'taller' ? 'selected' : ''}>Ordenar por taller</option>`}
        <option value="reciente" ${V.orden === 'reciente' ? 'selected' : ''}>Últimos apuntados</option>
      </select>
    </div>
    <div id="tl-lista"></div>`;

  document.getElementById('tl-volver').onclick = () => irATalleres('tarjetas');
  document.getElementById('tl-apuntar').onclick = () => modalApuntarTaller({ tallerId: taller?.id || '' });
  const editar = document.getElementById('tl-editar-tipo');
  if (editar) editar.onclick = () => modalTipoTaller(taller);
  const todos = document.getElementById('tl-generar-todos');
  if (todos) todos.onclick = () => generarRecibosQueFaltan(sinRecibo);
  const cambiar = (campo) => (ev) => { V[campo] = ev.target.value; pintarFichasTaller(taller); };
  // El filtro de lo que falta se elige en las cajas de arriba o en el desplegable.
  const filtrar = (fase) => { V.fase = fase; renderTalleres(); };
  pagina.querySelectorAll('[data-tl-filtro]').forEach(b => b.onclick = () => filtrar(V.fase === b.dataset.tlFiltro ? '' : b.dataset.tlFiltro));
  pagina.querySelectorAll('[data-tl-modo]').forEach(b => b.onclick = () => { V.modo = b.dataset.tlModo; renderTalleres(); });
  document.getElementById('tl-texto').oninput = cambiar('texto');
  document.getElementById('tl-fase').onchange = (ev) => filtrar(ev.target.value);
  document.getElementById('tl-semana').onchange = cambiar('semana');
  document.getElementById('tl-orden').onchange = cambiar('orden');
  pintarFichasTaller(taller);
}

const ordenarListaSemanas = (lista) => [...new Set(lista.flatMap(r => r.semanas || []))].sort();

function apuntesFiltrados(taller) {
  const V = estadoTalleres();
  const q = apellidosNormalizados(V.texto || '');
  const lista = S.tallerRecibos.filter(r =>
    (!taller || r.taller_id === taller.id) &&
    (!V.fase || FILTROS_SITUACION[V.fase](r)) &&
    (!V.semana || (r.semanas || []).includes(V.semana)) &&
    (!q || apellidosNormalizados(`${nombreEnTaller(r)} ${r.contacto_nombre || ''} ${r.telefono || ''} ${numeroTaller(r)}`).includes(q)));
  const porNombre = (a, b) => nombreEnTaller(a).localeCompare(nombreEnTaller(b));
  const primera = (r) => normalizarTramos(r.tramos)[0]?.desde || '';
  const ordenes = {
    alumno: porNombre,
    fecha: (a, b) => primera(a).localeCompare(primera(b)) || porNombre(a, b),
    taller: (a, b) => (tallerPorId(a.taller_id)?.nombre || '').localeCompare(tallerPorId(b.taller_id)?.nombre || '') || porNombre(a, b),
    reciente: (a, b) => String(b.created_at).localeCompare(String(a.created_at))
  };
  return lista.sort(ordenes[V.orden] || porNombre);
}

// La ficha de cada apuntado: quién, qué días, cuánto, en qué paso va y qué toca.
function fichaDeApunte(r, conTaller) {
  const fase = faseTaller(r);
  const nombre = nombreEnTaller(r);
  const taller = tallerPorId(r.taller_id);
  const semanas = (r.semanas || []).length;
  const parcial = parcialDeTaller(r);
  const paso = (clase, marca, titulo, detalle) => `<li class="${clase}"><i>${marca}</i><span>${titulo}${detalle ? `<small>${detalle}</small>` : ''}</span></li>`;
  const pasos = [
    paso('hecho', '✓', 'Apuntado'),
    paso(fase === 'apuntado' ? 'toca' : 'hecho', fase === 'apuntado' ? '2' : '✓', 'Recibo', e(numeroTaller(r))),
    paso(fase === 'cobrado' ? 'hecho' : fase === 'recibo' ? 'toca' : '', fase === 'cobrado' ? '✓' : parcial ? '½' : '3', 'Cobrado',
      fase === 'cobrado' ? `${e(textoCuentasTaller(r).toLowerCase())} · ${diaCorto(r.fecha_pago)}`
        : parcial ? `${euros(parcial)} de ${euros(r.importe)}` : '')
  ].join('');
  const nota = fase !== 'cobrado' && r.fecha_envio_whatsapp
    ? `<span class="ok">📨 Recibo enviado el ${diaCorto(r.fecha_envio_whatsapp)}</span>` : '';
  const acciones = fase === 'apuntado'
    ? `<button class="btn primario" data-tl-generar="${r.id}">🧾 Generar recibo</button>`
    : fase === 'recibo'
      ? `${botonesCobroTaller(r)}
         ${parcial ? `<button class="btn enviar-parcial ancho-completo" data-tl-parcial="${r.id}" title="Avisar por WhatsApp de cuánto llevan pagado (antes te enseña lo que se va a mandar)">📤 Enviar justificante pago parcial</button>` : ''}
         <button class="btn" data-tl-pdf="${r.id}">📄 PDF</button>
         ${parcial ? '' : `<button class="btn" data-tl-wa="${r.id}">📨 Enviar</button>`}`
      : `${r.fecha_justificante ? '' : `<button class="btn enviar-parcial ancho-completo" data-tl-justificante="${r.id}" title="Dar el justificante de pago: en papel o por WhatsApp">📤 Justificante</button>`}
         <button class="btn" data-tl-pdf="${r.id}">📄 PDF</button>
         <button class="btn liso" data-tl-pendiente="${r.id}">↩ Pendiente</button>
         <button class="btn liso estrecho" data-tl-cuenta="${r.id}" title="Corregir efectivo/banco">✎</button>`;
  return `<article class="tl-ficha fase-${fase}" style="--c:${e(taller?.color || '#8E5BBF')}">
    <div class="tl-ficha-cab">
      <span class="tl-avatar">${e(inicialesDe(nombre))}</span>
      <div class="tl-ficha-quien">
        <strong>${e(nombre)}</strong>
        <small>${esSoloTalleres(r) ? '<span class="tl-solo">solo talleres</span> ' : ''}${[r.contacto_nombre && r.contacto_nombre !== nombre ? r.contacto_nombre : '', r.telefono || 'sin teléfono'].filter(Boolean).map(e).join(' · ')}</small>
      </div>
      ${fase !== 'cobrado' ? `<button class="tl-icono" data-tl-editar="${r.id}" title="Editar">✎</button>
        <button class="tl-icono peligro" data-tl-borrar="${r.id}" title="Quitar del taller">✕</button>` : ''}
    </div>
    ${conTaller ? `<div>${chipTaller(r.taller_id)}</div>` : ''}
    <div class="tl-ficha-datos">
      <div class="tl-ficha-fechas">
        ${normalizarTramos(r.tramos).map(t => `<span>📅 ${e(textoDelAl(t))}</span>`).join('')}
        <small>${textoSemanas(semanas)}</small>
      </div>
      <div class="tl-ficha-precio"><b>${euros(r.importe)}</b>${Number(r.descuento) > 0 ? `<small>${euros(r.precio)} − ${euros(r.descuento)} dto.</small>` : ''}</div>
    </div>
    <ol class="tl-pasos">${pasos}</ol>
    ${chipsEstadoTaller(r)}
    ${nota ? `<p class="tl-nota">${nota}</p>` : ''}
    <div class="tl-ficha-pie">${acciones}</div>
  </article>`;
}

// Vista de control: de un vistazo, recibo · enviado · pagado · justificante de
// cada uno. En rojo lo que falta (pulsando la casilla se hace desde aquí).
function tablaControlTaller(lista, conTaller) {
  const hecho = (texto) => `<span class="tl-celda si">✓ ${texto}</span>`;
  const falta = (accion, r, texto) => `<button type="button" class="tl-celda no" data-tl-${accion}="${r.id}">✕ ${texto}</button>`;
  const nada = (motivo) => `<span class="tl-celda nada" title="${motivo}">—</span>`;
  const fila = (r) => {
    const s = situacionTaller(r);
    return `<tr>
      <td><strong>${e(nombreEnTaller(r))}</strong><br><small>${e(textoTramos(r.tramos))}${r.telefono ? ` · ${e(r.telefono)}` : ''}</small></td>
      ${conTaller ? `<td>${chipTaller(r.taller_id)}</td>` : ''}
      <td><strong>${euros(r.importe)}</strong></td>
      <td>${s.recibo ? `<button type="button" class="tl-celda si" data-tl-pdf="${r.id}" title="Ver el PDF">✓ ${numeroTaller(r)}</button>` : falta('generar', r, 'Generar')}</td>
      <td>${s.enviado === 'si' ? hecho(diaCorto(r.fecha_envio_whatsapp)) : s.enviado === 'no' ? falta('wa', r, 'Enviar')
        : nada(s.pagado ? 'Se cobró sin enviar el recibo: ya no hace falta'
          : s.parcial ? 'Va a plazos: se le manda el justificante de pago parcial' : 'Primero hay que generar el recibo')}</td>
      <td>${s.pagado ? `<span class="tl-celda ${r.cobro_rapido ? 'rapido' : 'si'}" title="${r.cobro_rapido ? 'Cobro rápido' : 'Cobrado'}">${r.cobro_rapido ? '⚡' : '✓'} ${e(textoCuentasTaller(r).toLowerCase())} · ${diaCorto(r.fecha_pago)}</span>`
        : s.recibo ? `<div class="tl-celda-cobro">${s.parcial ? `<span class="chip pago-parcial">Quedan ${euros(pendienteDe(r))}</span>` : ''}${botonesCobroTaller(r, 'chico')}</div>`
          : '<span class="tl-celda no fija">✕ Sin pagar</span>'}</td>
      <td>${s.parcial
        ? (s.justificante === 'si' ? hecho('parcial enviado')
          : `<button type="button" class="btn chico enviar-parcial" data-tl-parcial="${r.id}">📤 Enviar parcial (${r.pagos_sin_avisar})</button>`)
        : s.justificante === 'si' ? hecho(`${r.justificante_papel ? 'en papel' : 'enviado'} · ${diaCorto(r.fecha_justificante)}`)
          : s.justificante === 'no' ? falta('justificante', r, 'Dar') : nada('Cuando se cobre')}</td>
    </tr>`;
  };
  return `<div class="tabla-wrap"><table class="tl-control">
    <thead><tr><th>Alumno / alumna</th>${conTaller ? '<th>Taller</th>' : ''}<th>Importe</th><th>🧾 Recibo</th><th>📨 Enviado</th><th>💰 Pagado</th><th>📤 Justificante</th></tr></thead>
    <tbody>${lista.map(fila).join('')}</tbody>
  </table></div>
  <p class="ayuda">✓ en verde, hecho (⚡ en morado, cobro rápido) · en rojo, lo que falta (pulsa la casilla para hacerlo desde aquí) · en “Pagado” están los botones de cobro · — todavía no toca, o ya no hace falta.</p>`;
}

function pintarFichasTaller(taller) {
  const caja = document.getElementById('tl-lista');
  if (!caja) return;
  const lista = apuntesFiltrados(taller);
  if (!lista.length) {
    const hayAlguno = S.tallerRecibos.some(r => !taller || r.taller_id === taller.id);
    caja.innerHTML = `<div class="vacio">${hayAlguno ? 'No hay nadie con esos filtros.'
      : 'Todavía no hay nadie apuntado.<br><small>Empieza con “+ Apuntar alumno”.</small>'}</div>`;
    return;
  }
  caja.innerHTML = estadoTalleres().modo === 'control'
    ? tablaControlTaller(lista, !taller)
    : `<div class="tl-fichas">${lista.map(r => fichaDeApunte(r, !taller)).join('')}</div>`;
  const apunte = (id) => S.tallerRecibos.find(x => x.id === id);
  const al = (atributo, hacer) => caja.querySelectorAll(`[data-tl-${atributo}]`).forEach(b =>
    b.onclick = () => hacer(apunte(b.getAttribute(`data-tl-${atributo}`)), b));
  al('generar', (r, b) => { b.disabled = true; generarReciboDeTaller(r); });
  al('pdf', async (r) => { try { await abrirPdfTaller(r); } catch (err) { avisar('No se pudo hacer el PDF: ' + err.message, true); } });
  al('cobrar', cobrarTaller);
  al('rapido', cobroRapidoTaller);
  al('incompleto', modalPagoIncompletoTaller);
  al('parcial', modalConfirmarEnvioParcialTaller);
  al('cuenta', corregirCuentaTaller);
  al('wa', (r) => enviarTallerPorWhatsApp(r, 'recibo'));
  al('justificante', modalJustificanteTaller);
  al('pendiente', volverAPendienteTaller);
  al('editar', (r) => modalApuntarTaller({ recibo: r }));
  al('borrar', borrarReciboTaller);
}

// ------- acciones
// Genera el recibo de un apuntado (la base de datos le pone el número T-).
async function marcarReciboGenerado(r) {
  const taller = tallerPorId(r.taller_id);
  const { data, error } = await S.sb.from('taller_recibos')
    .update({ recibo_generado_en: new Date().toISOString(), recibo_generado_por: S.profesor.id, concepto: conceptoTaller(taller?.nombre || 'Taller', r.tramos) })
    .eq('id', r.id).is('recibo_generado_en', null).select('id');
  if (error) return error.message;
  return data?.length ? null : 'ya tenía su recibo generado';
}

async function generarReciboDeTaller(r) {
  const error = await marcarReciboGenerado(r);
  await cargarTalleres();
  repintarSiTalleres();
  if (error) return avisar('No se pudo generar: ' + error, true);
  modalReciboTallerListo(S.tallerRecibos.find(x => x.id === r.id));
}

async function generarRecibosQueFaltan(lista) {
  const cuantos = lista.length === 1 ? 'el recibo que falta' : `los ${lista.length} recibos que faltan, uno por cada apuntado`;
  if (!(await confirmarAccion(`Se van a generar ${cuantos} (no se envía nada). ¿Continuar?`))) return;
  // De uno en uno y por nombre, para que la numeración salga ordenada.
  const fallos = [];
  for (const r of lista.slice().sort((a, b) => nombreEnTaller(a).localeCompare(nombreEnTaller(b)))) {
    const error = await marcarReciboGenerado(r);
    if (error) fallos.push(`${nombreEnTaller(r)}: ${error}`);
  }
  await cargarTalleres();
  repintarSiTalleres();
  avisar(fallos.length ? `No se pudieron generar ${fallos.length}: ${fallos.join('; ')}` : lista.length === 1 ? 'Recibo generado.' : `${lista.length} recibos generados.`, Boolean(fallos.length));
}

function modalReciboTallerListo(r) {
  abrirModal(`
  <h2>Recibo ${numeroTaller(r)} generado ✓</h2>
  <p><strong>${e(nombreEnTaller(r))}</strong> — ${e(r.concepto)} — <strong>${euros(r.importe)}</strong></p>
  <div class="pie-modal columna">
    <button class="btn primario" id="tl-ok-pdf">📄 Ver el PDF</button>
    <button class="btn" id="tl-ok-wa">📨 Enviar por WhatsApp</button>
    <button class="btn cobro-rapido" id="tl-ok-rapido">⚡ Cobro rápido</button>
    ${Number(r.importe) > 0 ? '<button class="btn pago-incompleto" id="tl-ok-incompleto">Pago incompleto</button>' : ''}
    <button class="btn liso" id="m-cancelar">Cerrar</button>
  </div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('tl-ok-pdf').onclick = async () => {
    try { await abrirPdfTaller(r); } catch (err) { avisar('No se pudo hacer el PDF: ' + err.message, true); }
  };
  document.getElementById('tl-ok-wa').onclick = () => enviarTallerPorWhatsApp(r, 'recibo');
  document.getElementById('tl-ok-rapido').onclick = () => cobroRapidoTaller(r);
  const incompleto = document.getElementById('tl-ok-incompleto');
  if (incompleto) incompleto.onclick = () => modalPagoIncompletoTaller(r);
}

// Cobro completo (normal o rápido). Si iba a plazos, la base de datos anota
// sola el último pago por lo que faltaba, en la cuenta elegida.
async function registrarCobroTaller(r, cuenta, rapido) {
  const { data, error } = await S.sb.from('taller_recibos')
    .update({ estado: 'pagado', cuenta, fecha_pago: new Date().toISOString(), cobrado_por: S.profesor.id, cobro_rapido: rapido })
    .eq('id', r.id).eq('estado', 'pendiente').select('id');
  cerrarModal();
  if (error) return avisar('Error al cobrar: ' + error.message, true);
  await Promise.all([cargarTalleres(), cargarFinanzas()]);
  repintarSiTalleres();
  if (!data?.length) return avisar('Ese recibo ya estaba cobrado.', true);
  avisar(rapido ? 'Marcado como cobro rápido.' : 'Marcado como cobrado.');
}

function textoDeCobroTaller(r) {
  const parcial = parcialDeTaller(r);
  return `el recibo ${numeroTaller(r)} de <strong>${e(nombreEnTaller(r))}</strong> (${euros(r.importe)}, ${e(r.concepto)})?${parcial
    ? ` Ya llevan ${euros(parcial)}: ahora se anota solo lo que faltaba, <strong>${euros(pendienteDe(r))}</strong>.` : ''}`;
}

function cobrarTaller(r) {
  modalElegirCuentaCobro('Marcar como cobrado',
    `¿Cómo se ha cobrado ${textoDeCobroTaller(r)} Entra en Ingresos y gastos, en “Talleres”, con la fecha de hoy.`,
    (cuenta) => registrarCobroTaller(r, cuenta, false));
}

function cobroRapidoTaller(r) {
  modalCobroRapido(`¿Cómo se ha cobrado en persona ${textoDeCobroTaller(r)}`,
    (cuenta) => registrarCobroTaller(r, cuenta, true),
    'su justificante de pago queda pendiente de darle (WhatsApp o papel), en “sin justificante”');
}

// Pago incompleto: cada abono con su cuenta, a Ingresos y gastos al momento.
async function modalPagoIncompletoTaller(r) {
  const pagos = await pagosDeTaller(r.id);
  if (!pagos) return avisar('No se pudieron cargar los pagos de este recibo.', true);
  const total = Number(r.importe);
  const pagado = pagos.reduce((s, p) => s + enCentimos(p.importe), 0) / 100;
  const resto = (enCentimos(total) - enCentimos(pagado)) / 100;
  const sinEnviar = pagos.filter(p => !p.justificante_enviado_en);
  const completarCon = !r.fecha_envio_whatsapp && !pagos.length ? '⚡ Cobro rápido' : '✓ Cobrado';
  abrirModal(`
  <h2>Pago incompleto — ${e(nombreEnTaller(r))}</h2>
  <p class="ayuda">Apunta cada abono por separado: el importe de <strong>este</strong> pago, no el total. Se suma a
  Ingresos y gastos, en “Talleres”, con la cuenta y la fecha de hoy. El recibo sigue pendiente hasta que se
  complete con "${completarCon}"; el justificante se manda después con "Enviar justificante pago parcial".</p>
  <div class="resumen-pagos">
    <div><small>Total del recibo</small><strong>${euros(total)}</strong></div>
    <div><small>Pagado hasta ahora</small><strong>${euros(pagado)}</strong></div>
    <div><small>Quedan</small><strong>${euros(resto)}</strong></div>
  </div>
  ${sinEnviar.length
    ? `<p class="aviso-justificante">⚠ ${sinEnviar.length === 1 ? 'Hay 1 pago' : `Hay ${sinEnviar.length} pagos`} (${euros(sinEnviar.reduce((s, p) => s + Number(p.importe), 0))}) sin justificante enviado — mándalo con "Enviar justificante pago parcial".</p>`
    : ''}
  ${pagos.length
    ? `<h3 class="seccion">Pagos ya registrados</h3><ul class="lista-pagos">${filasPagosRecibo(pagos, true)}</ul>`
    : '<p class="ayuda">Todavía no hay ningún pago registrado en este recibo.</p>'}
  <label>Importe de este pago (€)<input id="pi-importe" type="number" min="0.01" step="5" placeholder="0"></label>
  <p class="ayuda" id="pi-pendiente"></p>
  <p class="ayuda" style="margin:14px 0 4px">¿Cómo han pagado?</p>
  <div class="cuenta-opciones" id="pi-cuenta-nueva">
    <button type="button" class="cuenta-opcion activa" data-cuenta="efectivo">💶 Efectivo</button>
    <button type="button" class="cuenta-opcion" data-cuenta="banco">🏦 Banco</button>
  </div>
  <div class="pie-modal grande">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="pi-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;

  let cuenta = 'efectivo';
  document.querySelectorAll('#pi-cuenta-nueva .cuenta-opcion').forEach(b => b.onclick = () => {
    cuenta = b.dataset.cuenta;
    document.querySelectorAll('#pi-cuenta-nueva .cuenta-opcion').forEach(o => o.classList.toggle('activa', o === b));
  });
  const $importe = document.getElementById('pi-importe');
  $importe.oninput = () => {
    const n = Number($importe.value) || 0;
    const quedaria = (enCentimos(resto) - enCentimos(n)) / 100;
    document.getElementById('pi-pendiente').textContent = n <= 0 ? ''
      : quedaria <= 0 ? `Con esto ya estaría todo pagado (${euros(total)}): usa "${completarCon}" en vez de "Pago incompleto".`
        : `Con este pago llevarán ${euros((enCentimos(pagado) + enCentimos(n)) / 100)} de ${euros(total)}. Quedarán ${euros(quedaria)} por pagar.`;
  };

  document.getElementById('pi-guardar').onclick = async () => {
    const importe = enCentimos($importe.value) / 100;
    const msg = document.getElementById('m-msg');
    if (!importe || importe <= 0) { msg.textContent = 'Pon el importe de este pago (mayor que 0).'; return; }
    if (enCentimos(importe) >= enCentimos(resto)) { msg.textContent = `Con este pago ya llegarían al total del recibo (${euros(total)}) — si han pagado todo, usa "${completarCon}".`; return; }
    const boton = document.getElementById('pi-guardar');
    boton.disabled = true;
    const { error } = await S.sb.from('taller_pagos').insert({ taller_recibo_id: r.id, importe, cuenta, creado_por: S.profesor.id });
    if (error) { boton.disabled = false; msg.textContent = 'Error: ' + error.message; return; }
    await Promise.all([cargarTalleres(), cargarFinanzas()]);
    cerrarModal();
    repintarSiTalleres();
    const lleva = (enCentimos(pagado) + enCentimos(importe)) / 100;
    avisar(`Pago de ${euros(importe)} registrado. Llevan ${euros(lleva)} de ${euros(total)} (quedan ${euros((enCentimos(total) - enCentimos(lleva)) / 100)}).`);
  };

  // Quitar un pago anotado por error: también sale de Ingresos y gastos.
  document.querySelectorAll('[data-quitar-pago]').forEach(b => b.onclick = async () => {
    const p = pagos.find(x => x.id === b.dataset.quitarPago);
    if (!p) return;
    if (!(await confirmarAccion(`¿Quitar el pago de ${euros(p.importe)} (${etiquetaCuenta(p.cuenta)}, ${fmtFecha(String(p.fecha).slice(0, 10))})? También se resta de Ingresos y gastos.`))) return;
    const { error } = await S.sb.from('taller_pagos').delete().eq('id', p.id);
    if (error) return avisar('Error: ' + error.message, true);
    await Promise.all([cargarTalleres(), cargarFinanzas()]);
    repintarSiTalleres();
    const fresco = S.tallerRecibos.find(x => x.id === r.id);
    if (fresco) modalPagoIncompletoTaller(fresco); else cerrarModal();
    avisar('Pago quitado.');
  });
}

// Justificante de pago parcial: primero se enseña lo que se va a mandar.
async function modalConfirmarEnvioParcialTaller(r) {
  const pagos = await pagosDeTaller(r.id);
  if (!pagos) return avisar('No se pudieron cargar los pagos de este recibo.', true);
  const pagado = parcialDeTaller(r);
  const envio = resumenJustificanteParcial(pagos, r.importe_parcial);
  const valido = Boolean(telefonoWa(r.telefono));
  const destinatario = r.contacto_nombre || nombreEnTaller(r);
  const frase = fraseWhatsAppTaller('parcial', primerNombre(destinatario),
    datoWhatsAppTaller('parcial', tallerPorId(r.taller_id)?.nombre || 'Taller', r.tramos), formatoImporte(pendienteDe(r)));
  abrirModal(`
  <h2>Enviar justificante de pago parcial</h2>
  <p class="ayuda">Revisa lo que se va a mandar. No se envía nada hasta que pulses "Enviar ahora".</p>
  <div class="caja-envio">
    <p><strong>Para:</strong> ${e(destinatario)} · ${e(r.telefono || 'sin teléfono')}</p>
    <p><strong>Recibo:</strong> ${numeroTaller(r)} · ${e(nombreEnTaller(r))} — ${e(r.concepto)} (${euros(r.importe)})</p>
    <h3 class="seccion">Pagos registrados</h3>
    <ul class="lista-pagos">${filasPagosRecibo(pagos, false)}</ul>
    <p class="linea-total">Pagado hasta ahora: <strong>${euros(pagado)}</strong> de ${euros(r.importe)} · Quedan <strong>${euros(pendienteDe(r))}</strong></p>
    <p class="ayuda">Al enviarlo, los pagos con "⚠ Justificante sin enviar" quedan marcados como "justificante enviado".</p>
  </div>
  <div class="caja-envio">
    <h3 class="seccion">Lo que recibirá</h3>
    <p>📱 <strong>WhatsApp</strong> (plantilla pagado_parcial), que empieza así: “${e(frase)}”</p>
    <p>📄 <strong>PDF adjunto</strong>: en "La cantidad de:" ${envio.n > 1
      ? `la suma de los ${envio.n} pagos que aún no se habían avisado (<strong>${formatoImporte(envio.importe)}€</strong>)`
      : `lo pagado en ese momento (<strong>${envio.importe != null ? formatoImporte(envio.importe) : '—'}€</strong>)`}; en el total ${formatoImporte(pagado)}/${formatoImporte(r.importe)}€ y el sello PAGO PARCIAL.</p>
  </div>
  ${valido ? '' : '<p class="error">No hay un teléfono válido para WhatsApp: corrígelo con ✎ en la ficha del taller antes de enviar.</p>'}
  <div class="pie-modal grande">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="ep-enviar" ${valido && pagado > 0 ? '' : 'disabled'}>📤 Enviar ahora</button>
  </div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('ep-enviar').onclick = async () => {
    const boton = document.getElementById('ep-enviar');
    boton.disabled = true; boton.textContent = 'Enviando…';
    const res = await mandarTallerPorWhatsApp(r, 'parcial');
    cerrarModal();
    await cargarTalleres();
    repintarSiTalleres();
    if (!res.ok) return avisar('No se pudo avisar por WhatsApp: ' + res.error, true);
    if (res.errorMarca) return avisar('Justificante enviado, pero no se pudieron marcar los pagos como avisados: ' + res.errorMarca, true);
    avisar(res.simulado
      ? 'WhatsApp aún no está configurado: ha sido una simulación, no se ha enviado nada real.'
      : 'Justificante de pago parcial enviado.');
  };
}

// Corregir efectivo/banco de algo ya cobrado (no cambia fechas).
function corregirCuentaTaller(r) {
  const pagos = pagosGuardadosTaller(r.id);
  if (!pagos.length) {
    return modalElegirCuentaCobro('Corregir cuenta de cobro',
      `¿En qué cuenta se cobró de verdad el recibo ${numeroTaller(r)} de ${e(nombreEnTaller(r))} (${euros(r.importe)})? Esto solo corrige en qué cuenta se contabiliza — no cambia el estado ni la fecha de cobro.`,
      async (cuenta) => {
        const { error } = await S.sb.from('taller_recibos').update({ cuenta }).eq('id', r.id);
        cerrarModal();
        if (error) return avisar('Error: ' + error.message, true);
        await Promise.all([cargarTalleres(), cargarFinanzas()]);
        repintarSiTalleres();
        avisar('Cuenta corregida.');
      });
  }
  const elegidas = new Map(pagos.map(p => [p.id, p.cuenta]));
  abrirModal(`
  <h2>Corregir cuentas — ${e(nombreEnTaller(r))}</h2>
  <p class="ayuda">Este recibo (${euros(r.importe)}, ${e(r.concepto)}) se cobró en varios pagos.
  Elige en qué cuenta entró cada uno: se corrige también en Ingresos y gastos.</p>
  <ul class="lista-pagos">
    ${pagos.map(p => `<li class="fila-pago" data-pago="${p.id}">
      <span><strong>${euros(p.importe)}</strong> · ${fmtFecha(String(p.fecha).slice(0, 10))}</span>
      <span class="cuenta-opciones compacta">
        <button type="button" class="cuenta-opcion ${p.cuenta === 'efectivo' ? 'activa' : ''}" data-cuenta="efectivo">💶 Efectivo</button>
        <button type="button" class="cuenta-opcion ${p.cuenta === 'banco' ? 'activa' : ''}" data-cuenta="banco">🏦 Banco</button>
      </span>
    </li>`).join('')}
  </ul>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="cc-guardar">Guardar</button>
  </div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.querySelectorAll('[data-pago] .cuenta-opcion').forEach(b => b.onclick = () => {
    const fila = b.closest('[data-pago]');
    elegidas.set(fila.dataset.pago, b.dataset.cuenta);
    fila.querySelectorAll('.cuenta-opcion').forEach(o => o.classList.toggle('activa', o === b));
  });
  document.getElementById('cc-guardar').onclick = async () => {
    const cambiados = pagos.filter(p => elegidas.get(p.id) !== p.cuenta);
    if (!cambiados.length) return cerrarModal();
    for (const p of cambiados) {
      // (la base de datos corrige a la vez su ingreso)
      const { error } = await S.sb.from('taller_pagos').update({ cuenta: elegidas.get(p.id) }).eq('id', p.id);
      if (error) { cerrarModal(); return avisar('Error: ' + error.message, true); }
    }
    await S.sb.from('taller_recibos').update({ cuenta: elegidas.get(pagos[pagos.length - 1].id) }).eq('id', r.id);
    cerrarModal();
    await Promise.all([cargarTalleres(), cargarFinanzas()]);
    repintarSiTalleres();
    avisar('Cuentas corregidas.');
  };
}

async function volverAPendienteTaller(r) {
  if (!(await confirmarAccion(`¿Estás segura de que quieres volver a dejar PENDIENTE el recibo ${numeroTaller(r)} de ${nombreEnTaller(r)} (${formatoImporte(Number(r.importe))}€)? Se quita de Ingresos y gastos, también los pagos parciales que tuviera anotados.`))) return;
  // (la base de datos borra los pagos y sus ingresos en el mismo paso)
  const { error } = await S.sb.from('taller_recibos').update({
    estado: 'pendiente', cuenta: null, fecha_pago: null, cobrado_por: null, cobro_rapido: false, importe_parcial: null,
    fecha_justificante: null, justificante_por: null, justificante_papel: false
  }).eq('id', r.id);
  if (error) return avisar('Error: ' + error.message, true);
  registrarActividad('recibo_pendiente', { alumnoId: r.alumno_id, importe: Number(r.importe), detalle: `${numeroTaller(r)} · ${nombreEnTaller(r)} · ${r.concepto}` });
  await Promise.all([cargarTalleres(), cargarFinanzas()]);
  repintarSiTalleres();
  avisar('Recibo devuelto a pendiente.');
}

async function borrarReciboTaller(r) {
  if (r.estado === 'pagado') return avisar('Está cobrado: primero ponlo en “↩ Pendiente”.', true);
  if (parcialDeTaller(r)) return avisar('Tiene pagos anotados: quítalos antes en “Pago incompleto”.', true);
  const numero = numeroTaller(r);
  if (!(await confirmarAccion(`¿Quitar a ${nombreEnTaller(r)} de "${tallerPorId(r.taller_id)?.nombre || 'este taller'}"?${numero ? ` También se borra su recibo ${numero}.` : ''} No se puede deshacer.`))) return;
  const { error } = await S.sb.from('taller_recibos').delete().eq('id', r.id).eq('estado', 'pendiente');
  if (error) return avisar('Error al quitar: ' + error.message, true);
  if (numero) registrarActividad('recibo_eliminado', { alumnoId: r.alumno_id, importe: Number(r.importe), detalle: `${numero} · ${nombreEnTaller(r)} · ${r.concepto}` });
  await cargarTalleres();
  repintarSiTalleres();
  avisar('Quitado del taller.');
}

function modalJustificanteTaller(r) {
  abrirModal(`
  <h2>Justificante de pago — ${e(nombreEnTaller(r))}</h2>
  <p class="ayuda">${numeroTaller(r)} · ${e(r.concepto)} · <strong>${euros(r.importe)}</strong>. ¿Cómo se lo das?</p>
  <div class="pie-modal columna">
    <button class="btn primario" id="tl-jp-papel">📄 Papel</button>
    <button class="btn primario" id="tl-jp-wa">💬 Enviar por WhatsApp</button>
    <button class="btn liso" id="m-cancelar">Cancelar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('tl-jp-wa').onclick = () => enviarTallerPorWhatsApp(r, 'pago');
  document.getElementById('tl-jp-papel').onclick = async () => {
    try { await abrirPdfTaller(r); }
    catch (err) { document.getElementById('m-msg').textContent = 'No se pudo abrir el PDF para imprimirlo: ' + err.message; return; }
    const { error } = await S.sb.from('taller_recibos')
      .update({ fecha_justificante: new Date().toISOString(), justificante_por: S.profesor.id, justificante_papel: true }).eq('id', r.id);
    if (error) { document.getElementById('m-msg').textContent = 'Se abrió el PDF pero no se pudo marcar como dado: ' + error.message; return; }
    cerrarModal();
    await cargarTalleres();
    repintarSiTalleres();
    avisar('Justificante marcado como dado en papel.');
  };
}

// ------- crear / editar un taller
function modalTipoTaller(taller, alGuardar) {
  const usados = taller ? S.tallerRecibos.filter(r => r.taller_id === taller.id).length : 0;
  let color = taller?.color || COLORES_TALLER[S.talleres.length % COLORES_TALLER.length];
  let fechas = fechasDelTaller(taller) ? [fechasDelTaller(taller)] : [];
  abrirModal(`
  <h2>${taller ? 'Editar taller' : 'Nuevo taller'}</h2>
  <label>Nombre del taller *<input id="tt-nombre" value="${e(taller?.nombre || '')}" maxlength="60"></label>
  <label>Color</label>
  <div class="colores" id="tt-colores">${COLORES_TALLER.map(c => `<button type="button" class="color-swatch ${c === color ? 'elegido' : ''}" data-tt-color="${c}" style="background:${c}"></button>`).join('')}</div>
  <h3 class="seccion">¿De qué día a qué día es? <small>(se puede dejar sin poner)</small></h3>
  <div id="tt-calendario"></div>
  ${taller ? `<label class="check-inline" style="margin-top:10px"><input type="checkbox" id="tt-archivado" ${taller.archivado ? 'checked' : ''}> Archivado (ya no sale al apuntar; lo apuntado se conserva)</label>` : ''}
  <div class="pie-modal">
    ${taller && !usados ? '<button class="btn liso peligro" id="tt-borrar">Borrar taller</button><span class="flex1"></span>' : ''}
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="tt-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.querySelector('#modal-raiz .modal').classList.add('ancho');
  const calendario = montarCalendario(document.getElementById('tt-calendario'), { tramos: fechas, varios: false, alCambiar: (t) => { fechas = t; } });
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.querySelectorAll('[data-tt-color]').forEach(b => b.onclick = () => {
    color = b.dataset.ttColor;
    document.querySelectorAll('[data-tt-color]').forEach(x => x.classList.toggle('elegido', x === b));
  });
  const borrar = document.getElementById('tt-borrar');
  if (borrar) borrar.onclick = async () => {
    if (!(await confirmarAccion(`¿Borrar el taller "${taller.nombre}"? No tiene a nadie apuntado.`))) return;
    const { error } = await S.sb.from('talleres').delete().eq('id', taller.id);
    if (error) return avisar('Error: ' + error.message, true);
    cerrarModal();
    await cargarTalleres();
    irATalleres('tarjetas');
  };
  document.getElementById('tt-guardar').onclick = async () => {
    const nombre = document.getElementById('tt-nombre').value.trim();
    const msg = document.getElementById('m-msg');
    if (!nombre) { msg.textContent = 'Pon el nombre del taller.'; return; }
    if (calendario.aMedias()) { msg.textContent = 'En el calendario falta pulsar el último día (si es un solo día, púlsalo otra vez).'; return; }
    const fila = {
      nombre, color, fecha_desde: fechas[0]?.desde || null, fecha_hasta: fechas[0]?.hasta || null,
      ...(taller ? { archivado: document.getElementById('tt-archivado').checked } : {})
    };
    const res = taller
      ? await S.sb.from('talleres').update(fila).eq('id', taller.id).select('id').single()
      : await S.sb.from('talleres').insert(fila).select('id').single();
    if (res.error) {
      msg.textContent = res.error.code === '23505' ? 'Ya hay un taller con ese nombre.' : 'Error: ' + res.error.message;
      return;
    }
    cerrarModal();
    await cargarTalleres();
    repintarSiTalleres();
    avisar(taller ? 'Taller actualizado.' : 'Taller creado.');
    if (alGuardar) alGuardar(res.data.id);
  };
}

// ------- apuntar a un alumno (o editar un apunte sin cobrar). NO genera el recibo.
function modalApuntarTaller({ recibo = null, tallerId = '', externo = null, estado = null } = {}) {
  const activos = S.talleres.filter(t => !t.archivado || t.id === recibo?.taller_id);
  if (!activos.length) {
    // Sin ningún taller todavía: primero se crea uno.
    return modalTipoTaller(null, (id) => modalApuntarTaller({ tallerId: id, externo }));
  }
  const tallerInicial = recibo?.taller_id || (activos.some(t => t.id === tallerId) ? tallerId : activos[0].id);
  const diasDe = (id) => (fechasDelTaller(tallerPorId(id)) ? [fechasDelTaller(tallerPorId(id))] : []);
  // Lo escrito en el formulario (se conserva si se sale a crear un taller).
  const F = estado || {
    tallerId: tallerInicial,
    tipo: externo || recibo?.taller_alumno_id ? 'externo' : 'academia',
    alumnoId: recibo?.alumno_id || '',
    externoId: externo?.id || recibo?.taller_alumno_id || '',
    busqueda: '',
    nuevoNombre: '',
    nuevoTutor: externo?.tutor_nombre || '',
    // Al apuntar se proponen todos los días del taller (si los tiene puestos).
    tramos: recibo ? normalizarTramos(recibo.tramos) : diasDe(tallerInicial),
    fechasTocadas: Boolean(recibo),
    precio: recibo ? eurosParaCampo(Number(recibo.precio)) : '',
    descuento: recibo && Number(recibo.descuento) ? eurosParaCampo(Number(recibo.descuento)) : '',
    contacto: recibo?.contacto_nombre || externo?.tutor_nombre || '',
    telefono: recibo?.telefono || externo?.telefono || ''
  };

  abrirModal(`
  <h2>${recibo ? `Editar — ${e(nombreEnTaller(recibo))}` : 'Apuntar a un taller'}</h2>
  ${recibo?.referencia != null ? `<p class="ayuda">Ya tiene el recibo ${numeroTaller(recibo)}: al guardar, el PDF saldrá con los datos nuevos y el mismo número.${recibo.fecha_envio_whatsapp ? ' <strong>Ya se le envió</strong>: habrá que mandárselo otra vez.' : ''}</p>` : ''}
  ${recibo && parcialDeTaller(recibo) ? `<p class="aviso-justificante">Ya tiene ${euros(parcialDeTaller(recibo))} pagados: el total nuevo tiene que ser mayor que eso. Si hay que corregir un pago, quítalo en "Pago incompleto".</p>` : ''}
  <h3 class="seccion">1 · Taller</h3>
  <div class="tl-fila">
    <select id="ap-taller">${activos.map(t => `<option value="${t.id}" ${t.id === F.tallerId ? 'selected' : ''}>${e(t.nombre)}</option>`).join('')}</select>
    <button class="btn chico" id="ap-crear-taller" type="button">+ Crear otro taller</button>
  </div>

  ${recibo ? '' : `<h3 class="seccion">2 · ¿Quién?</h3>
  <div class="segmentos">
    <button type="button" class="seg" data-ap-tipo="academia">Alumno de la academia</button>
    <button type="button" class="seg" data-ap-tipo="externo">Solo va a talleres</button>
  </div>
  <div id="ap-quien"></div>`}

  <h3 class="seccion">${recibo ? '2' : '3'} · ¿Qué días va?</h3>
  <div id="ap-todo-taller"></div>
  <div id="ap-calendario"></div>
  <p class="tl-resumen-dias" id="ap-dias-resumen"></p>

  <h3 class="seccion">${recibo ? '3' : '4'} · Precio</h3>
  <div class="tl-precio">
    <label>Precio (€) *<input id="ap-precio" inputmode="decimal" value="${e(F.precio)}"></label>
    <label>Descuento (€)<input id="ap-descuento" inputmode="decimal" value="${e(F.descuento)}"></label>
    <div class="tl-total"><span>Total</span><b id="ap-total">—</b></div>
  </div>

  <h3 class="seccion">${recibo ? '4' : '5'} · A quién se le manda</h3>
  <div class="grid2">
    <label>Nombre de contacto<input id="ap-contacto" value="${e(F.contacto)}" placeholder="padre, madre o tutor"></label>
    <label>Teléfono / WhatsApp<input id="ap-telefono" inputmode="tel" value="${e(F.telefono)}"></label>
  </div>
  <p class="tl-concepto" id="ap-concepto"></p>

  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="ap-guardar">${recibo ? 'Guardar cambios' : 'Apuntar'}</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.querySelector('#modal-raiz .modal').classList.add('ancho');

  const $ = (id) => document.getElementById(id);
  const msg = (t) => { $('m-msg').textContent = t; };
  let calendario = null;

  const pintarResumenDias = () => {
    const t = tallerPorId($('ap-taller').value);
    const hay = F.tramos.length;
    $('ap-dias-resumen').textContent = hay ? `${textoSemanas(semanasDeTramos(F.tramos).length)} · ${mesesDeTramos(F.tramos)}` : '';
    $('ap-concepto').innerHTML = hay && t
      ? `Cuando generes su recibo pondrá: <strong>${e(conceptoTaller(t.nombre, F.tramos))}</strong>` : '';
  };
  // A quién se está apuntando (si ya se ha elegido) y qué días tiene ya cogidos
  // en el taller elegido: esos no se pueden repetir.
  const quienEs = () => (recibo
    ? { alumnoId: recibo.alumno_id, tallerAlumnoId: recibo.taller_alumno_id }
    : F.tipo === 'academia' ? { alumnoId: F.alumnoId || null } : { tallerAlumnoId: F.externoId || null });
  const ocupadosDe = (quien) => diasOcupados(S.tallerRecibos, { tallerId: $('ap-taller').value, ...quien, exceptoId: recibo?.id });
  // El calendario, con las fechas del taller sombreadas de fondo.
  const ponerCalendario = () => {
    const todo = fechasDelTaller(tallerPorId($('ap-taller').value));
    const ocupados = ocupadosDe(quienEs());
    // Mientras no se toquen las fechas, se proponen los días libres del taller.
    F.tramos = restarTramos(F.fechasTocadas ? F.tramos : diasDe($('ap-taller').value), ocupados);
    const libres = todo ? restarTramos([todo], ocupados) : [];
    $('ap-todo-taller').innerHTML = [
      ocupados.length ? `<p class="tl-ocupado">🚫 Ya está apuntado a este taller: <strong>${e(textoTramos(ocupados))}</strong>. Esos días salen rayados y no se pueden repetir.${todo && !libres.length ? ' <strong>Ya tiene todos los días del taller.</strong>' : ''}</p>` : '',
      libres.length ? `<button type="button" class="btn chico" id="ap-todo">${ocupados.length ? '✓ Va todos los días que le quedan' : `✓ Va todo el taller (${e(textoDelAl(todo).toLowerCase())})`}</button>` : ''
    ].join('');
    calendario = montarCalendario($('ap-calendario'), {
      tramos: F.tramos, varios: true, sombra: todo, ocupados,
      alCambiar: (t) => { F.tramos = t; F.fechasTocadas = true; pintarResumenDias(); }
    });
    if (libres.length) $('ap-todo').onclick = () => calendario.poner(libres);
    pintarResumenDias();
  };
  const pintarTotal = () => {
    const c = calcularImporte(F.precio, F.descuento);
    $('ap-total').textContent = c.error ? '—' : euros(c.importe);
  };

  const ponerContacto = (nombre, telefono) => {
    F.contacto = nombre || ''; F.telefono = telefono || '';
    $('ap-contacto').value = F.contacto; $('ap-telefono').value = F.telefono;
  };
  const pintarQuien = () => {
    const caja = $('ap-quien');
    if (!caja) return;
    document.querySelectorAll('[data-ap-tipo]').forEach(b => b.classList.toggle('activo', b.dataset.apTipo === F.tipo));
    if (F.tipo === 'academia') {
      const elegido = S.alumnos.find(a => a.id === F.alumnoId);
      if (elegido) {
        caja.innerHTML = `<div class="tl-elegido">🎒 <strong>${e(elegido.nombre)}</strong> <span class="flex1"></span><button type="button" class="btn chico liso" id="ap-cambiar">Cambiar</button></div>`;
        $('ap-cambiar').onclick = () => { F.alumnoId = ''; ponerContacto('', ''); pintarQuien(); ponerCalendario(); };
        return;
      }
      caja.innerHTML = `<input id="ap-busca" type="search" placeholder="Escribe el nombre del alumno…" value="${e(F.busqueda)}"><div class="tl-resultados" id="ap-resultados"></div>`;
      const pintarResultados = () => {
        const q = apellidosNormalizados(F.busqueda || '');
        const res = S.alumnos.filter(a => a.estado === 'activo' && (!q || apellidosNormalizados(a.nombre).includes(q))).slice(0, 8);
        $('ap-resultados').innerHTML = res.map(a => {
          const ya = ocupadosDe({ alumnoId: a.id });
          return `<button type="button" data-ap-alumno="${a.id}">${e(a.nombre)}${ya.length ? `<small class="tl-ya">ya apuntado: ${e(textoTramos(ya))}</small>` : ''}</button>`;
        }).join('')
          || '<p class="ayuda">No hay ningún alumno con ese nombre. Si solo va a talleres, usa la otra pestaña.</p>';
        $('ap-resultados').querySelectorAll('[data-ap-alumno]').forEach(b => b.onclick = () => {
          const a = S.alumnos.find(x => x.id === b.dataset.apAlumno);
          F.alumnoId = a.id;
          const c = contactoDeAlumnoAcademia(a);
          ponerContacto(c.nombre, c.telefono);
          pintarQuien();
          ponerCalendario();
        });
      };
      $('ap-busca').oninput = (ev) => { F.busqueda = ev.target.value; pintarResultados(); };
      pintarResultados();
    } else {
      const lista = S.tallerAlumnos.slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
      caja.innerHTML = `
        <select id="ap-externo">
          <option value="">➕ Nuevo alumno o alumna de talleres</option>
          ${lista.map(x => `<option value="${x.id}" ${x.id === F.externoId ? 'selected' : ''}>${e(x.nombre)}${x.tutor_nombre ? ` (${e(x.tutor_nombre)})` : ''}${ocupadosDe({ tallerAlumnoId: x.id }).length ? ' · ya apuntado a este taller' : ''}</option>`).join('')}
        </select>
        ${F.externoId ? '' : `<div class="grid2">
          <label>Nombre y apellidos del alumno o alumna *<input id="ap-nuevo-nombre" value="${e(F.nuevoNombre)}"></label>
          <label>Padre / madre / tutor<input id="ap-nuevo-tutor" value="${e(F.nuevoTutor)}"></label>
        </div><p class="ayuda">Se guarda solo en Talleres: no cuenta como alumno de la academia. Su teléfono va en el apartado de abajo.</p>`}`;
      $('ap-externo').onchange = (ev) => {
        F.externoId = ev.target.value;
        const x = S.tallerAlumnos.find(y => y.id === F.externoId);
        ponerContacto(x?.tutor_nombre || '', x?.telefono || '');
        F.nuevoNombre = ''; F.nuevoTutor = '';
        pintarQuien();
        ponerCalendario();
      };
      const nn = $('ap-nuevo-nombre');
      if (nn) nn.oninput = () => { F.nuevoNombre = nn.value; };
      const nt = $('ap-nuevo-tutor');
      if (nt) nt.oninput = () => {
        // El tutor es, normalmente, a quien se le escribe.
        if (!F.contacto || F.contacto === F.nuevoTutor) { F.contacto = nt.value; $('ap-contacto').value = nt.value; }
        F.nuevoTutor = nt.value;
      };
    }
  };

  document.querySelectorAll('[data-ap-tipo]').forEach(b => b.onclick = () => {
    if (F.tipo === b.dataset.apTipo) return;
    F.tipo = b.dataset.apTipo;
    F.alumnoId = ''; F.externoId = '';
    ponerContacto('', '');
    pintarQuien();
    ponerCalendario();
  });
  $('ap-taller').onchange = () => {
    F.tallerId = $('ap-taller').value;
    pintarQuien(); // quién está ya apuntado depende del taller
    ponerCalendario();
  };
  $('ap-crear-taller').onclick = () => modalTipoTaller(null, (id) => {
    F.tallerId = id;
    if (!F.fechasTocadas) F.tramos = diasDe(id);
    modalApuntarTaller({ recibo, estado: F });
  });
  $('ap-precio').oninput = () => { F.precio = $('ap-precio').value; pintarTotal(); };
  $('ap-descuento').oninput = () => { F.descuento = $('ap-descuento').value; pintarTotal(); };
  $('ap-contacto').oninput = () => { F.contacto = $('ap-contacto').value; };
  $('ap-telefono').oninput = () => { F.telefono = $('ap-telefono').value; };
  $('m-cancelar').onclick = cerrarModal;

  pintarQuien();
  ponerCalendario();
  pintarTotal();

  $('ap-guardar').onclick = async () => {
    const taller = tallerPorId($('ap-taller').value);
    if (!taller) return msg('Elige el taller.');
    const alumno = F.tipo === 'academia' ? S.alumnos.find(a => a.id === (recibo ? recibo.alumno_id : F.alumnoId)) : null;
    const externoElegido = F.tipo === 'externo' ? S.tallerAlumnos.find(x => x.id === F.externoId) : null;
    if (!recibo) {
      if (F.tipo === 'academia' && !alumno) return msg('Elige el alumno (o usa "Solo va a talleres").');
      if (F.tipo === 'externo' && !externoElegido && !F.nuevoNombre.trim()) return msg('Escribe el nombre del alumno o la alumna.');
    }
    if (calendario.aMedias()) return msg('En el calendario falta pulsar el último día (si es un solo día, púlsalo otra vez).');
    const tramos = normalizarTramos(F.tramos);
    if (!tramos.length) {
      return msg(ocupadosDe(quienEs()).length
        ? `No se puede: esos días ya los tiene apuntados en "${taller.nombre}". Marca en el calendario otros que tenga libres.`
        : 'Marca en el calendario qué días va.');
    }
    const dinero = calcularImporte(F.precio, F.descuento);
    if (dinero.error) return msg(dinero.error);
    const yaPagado = recibo ? parcialDeTaller(recibo) : 0;
    if (yaPagado && enCentimos(dinero.importe) <= enCentimos(yaPagado)) {
      return msg(`Ya se han pagado ${euros(yaPagado)}: el total tiene que ser mayor. Si han pagado todo, usa "✓ Cobrado".`);
    }
    const telefono = F.telefono.trim();
    if (telefono && !telefonoWa(telefono) &&
      !(await confirmarAccion(`El teléfono "${telefono}" no parece válido (deberían ser 9 dígitos): no se le podrá escribir por WhatsApp. ¿Guardar igualmente?`))) return;
    // El mismo alumno no puede estar dos veces en un taller los mismos días (la
    // base de datos también lo impide).
    const repetidos = tramosRepetidos(S.tallerRecibos, {
      tallerId: taller.id, alumnoId: alumno?.id, tallerAlumnoId: recibo ? recibo.taller_alumno_id : externoElegido?.id,
      tramos, exceptoId: recibo?.id
    });
    if (repetidos.length) return msg(`No se puede: ya está apuntado a "${taller.nombre}" estos días: ${textoTramos(repetidos)}.`);
    // Ni "de nuevo" como niño de fuera alguien que ya está en las listas.
    if (!recibo && F.tipo === 'externo' && !externoElegido) {
      const nuevo = apellidosNormalizados(F.nuevoNombre);
      const mismoExterno = S.tallerAlumnos.find(x => apellidosNormalizados(x.nombre) === nuevo);
      if (mismoExterno) return msg(`"${mismoExterno.nombre}" ya está en los alumnos de talleres: elígelo en la lista de arriba.`);
      const deAcademia = S.alumnos.find(a => a.estado === 'activo' && apellidosNormalizados(a.nombre) === nuevo);
      if (deAcademia) return msg(`"${deAcademia.nombre}" es alumno de la academia: apúntalo en “Alumno de la academia”.`);
    }

    $('ap-guardar').disabled = true;
    const falla = (t) => { $('ap-guardar').disabled = false; msg(t); };
    const comunes = {
      taller_id: taller.id, tramos, semanas: semanasDeTramos(tramos), concepto: conceptoTaller(taller.nombre, tramos),
      precio: dinero.precio, descuento: dinero.descuento, importe: dinero.importe,
      contacto_nombre: F.contacto.trim() || null, telefono: telefono || null
    };

    if (recibo) {
      // Solo se edita mientras no está cobrado.
      const { data, error } = await S.sb.from('taller_recibos').update(comunes).eq('id', recibo.id).eq('estado', 'pendiente').select('id');
      if (error) return falla('Error: ' + error.message);
      if (!data?.length) return falla('Ya no se puede editar (¿se ha cobrado?): cierra y vuelve a mirar.');
      cerrarModal();
      await cargarTalleres();
      repintarSiTalleres();
      return avisar('Cambios guardados.');
    }

    let externoId = externoElegido?.id || null;
    if (F.tipo === 'externo') {
      const ficha = { telefono: telefono || externoElegido?.telefono || null };
      if (!externoId) {
        const { data, error } = await S.sb.from('taller_alumnos')
          .insert({ nombre: F.nuevoNombre.trim(), tutor_nombre: F.nuevoTutor.trim() || F.contacto.trim() || null, ...ficha }).select('id').single();
        if (error) return falla('No se pudo guardar al alumno: ' + error.message);
        externoId = data.id;
        // Si luego fallara el apunte, al reintentar no se crea dos veces.
        F.externoId = externoId;
        await cargarTalleres();
      } else if (ficha.telefono !== externoElegido.telefono) {
        await S.sb.from('taller_alumnos').update(ficha).eq('id', externoId);
      }
    }
    const nombre = alumno?.nombre || S.tallerAlumnos.find(x => x.id === externoId)?.nombre || F.nuevoNombre.trim();
    const { error } = await S.sb.from('taller_recibos')
      .insert({ ...comunes, alumno_id: alumno?.id || null, taller_alumno_id: externoId, alumno_nombre: nombre });
    if (error) return falla('No se pudo apuntar: ' + error.message);
    cerrarModal();
    await cargarTalleres();
    if (S.vista === 'talleres') irATalleres('detalle', taller.id);
    avisar(`${nombre} apuntado a ${taller.nombre}. Su recibo se genera cuando quieras.`);
  };
}

// ------- alumnos que solo van a talleres
function pintarExternosTaller() {
  const pagina = document.getElementById('tl-pagina');
  const lista = S.tallerAlumnos.slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
  pagina.innerHTML = `
    <button class="btn liso tl-volver" id="tl-volver">← Todos los talleres</button>
    <div class="tl-banda" style="--c:#5C1722"><div><h2>👥 Alumnos solo de talleres</h2><p>No cuentan como alumnos de la academia.</p></div></div>
    ${lista.length === 0
    ? '<div class="vacio">Todavía no hay ninguno.<br><small>Se añaden al apuntar a alguien como “Solo va a talleres”.</small></div>'
    : `<div class="tabla-wrap"><table>
      <thead><tr><th>Alumno / alumna</th><th>Tutor</th><th>Teléfono</th><th>Talleres</th><th></th></tr></thead>
      <tbody>${lista.map(x => {
        const suyos = S.tallerRecibos.filter(r => r.taller_alumno_id === x.id);
        return `<tr>
          <td><strong>${e(x.nombre)}</strong>${x.notas ? `<br><small>${e(x.notas)}</small>` : ''}</td>
          <td>${e(x.tutor_nombre || '—')}</td>
          <td>${e(x.telefono || '—')}</td>
          <td>${[...new Set(suyos.map(r => r.taller_id))].map(chipTaller).join(' ') || '<small>ninguno ahora</small>'}</td>
          <td class="acciones">
            <button class="btn chico" data-ex-apuntar="${x.id}">+ Apuntar</button>
            <button class="btn chico liso" data-ex-editar="${x.id}">Editar</button>
            ${suyos.length ? '' : `<button class="btn chico liso peligro" data-ex-borrar="${x.id}" title="Borrar">✕</button>`}
          </td></tr>`;
      }).join('')}</tbody></table></div>`}`;
  document.getElementById('tl-volver').onclick = () => irATalleres('tarjetas');
  const externo = (id) => S.tallerAlumnos.find(x => x.id === id);
  pagina.querySelectorAll('[data-ex-apuntar]').forEach(b => b.onclick = () => modalApuntarTaller({ externo: externo(b.dataset.exApuntar) }));
  pagina.querySelectorAll('[data-ex-editar]').forEach(b => b.onclick = () => modalEditarExterno(externo(b.dataset.exEditar)));
  pagina.querySelectorAll('[data-ex-borrar]').forEach(b => b.onclick = async () => {
    const x = externo(b.dataset.exBorrar);
    if (!(await confirmarAccion(`¿Borrar a ${x.nombre} de los alumnos de talleres? No está apuntado a nada.`))) return;
    const { error } = await S.sb.from('taller_alumnos').delete().eq('id', x.id);
    if (error) return avisar('Error: ' + error.message, true);
    await cargarTalleres();
    repintarSiTalleres();
  });
}

function modalEditarExterno(x) {
  abrirModal(`
  <h2>Editar — ${e(x.nombre)}</h2>
  <label>Nombre y apellidos *<input id="ex-nombre" value="${e(x.nombre)}"></label>
  <label>Padre / madre / tutor<input id="ex-tutor" value="${e(x.tutor_nombre || '')}"></label>
  <label>Teléfono / WhatsApp<input id="ex-telefono" inputmode="tel" value="${e(x.telefono || '')}"></label>
  <label>Notas (alergias, quién recoge…)<input id="ex-notas" value="${e(x.notas || '')}"></label>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="ex-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('ex-guardar').onclick = async () => {
    const nombre = document.getElementById('ex-nombre').value.trim();
    if (!nombre) { document.getElementById('m-msg').textContent = 'El nombre es obligatorio.'; return; }
    const { error } = await S.sb.from('taller_alumnos').update({
      nombre,
      tutor_nombre: document.getElementById('ex-tutor').value.trim() || null,
      telefono: document.getElementById('ex-telefono').value.trim() || null,
      notas: document.getElementById('ex-notas').value.trim() || null
    }).eq('id', x.id);
    if (error) { document.getElementById('m-msg').textContent = 'Error: ' + error.message; return; }
    cerrarModal();
    await cargarTalleres();
    repintarSiTalleres();
    avisar('Guardado.');
  };
}

// ------- talleres en otras pantallas
// Alumnos de la pestaña "Alumnos": los filtros de siempre más el de talleres
// (aparte, para no arrastrarlo a "Información alumnado").
function alumnosDeLaPestana() {
  const f = S.filtros.taller;
  const lista = alumnosFiltrados();
  if (!S.profesor?.es_admin || !f) return lista;
  const en = new Set(S.tallerRecibos.filter(r => f === 'alguno' || r.taller_id === f).map(r => r.alumno_id));
  return lista.filter(a => en.has(a.id));
}
// Chips de los talleres de un alumno (para la lista de Alumnos).
function chipsTalleresDeAlumno(alumnoId) {
  if (!S.profesor?.es_admin) return '';
  return [...new Set(S.tallerRecibos.filter(r => r.alumno_id === alumnoId).map(r => r.taller_id))].map(chipTaller).join(' ');
}

function separarNombreApellidos(a) {
  if (a.apellidos) {
    let base = a.nombre || '';
    while (base.length > a.apellidos.length && base.endsWith(' ' + a.apellidos)) {
      base = base.slice(0, -(a.apellidos.length + 1));
    }
    return { nombre: base, apellidos: a.apellidos };
  }
  const partes = (a.nombre || '').trim().split(/\s+/).filter(Boolean);
  return { nombre: partes[0] || '', apellidos: partes.slice(1).join(' ') };
}

// "612345678" -> "612 345 678", solo para que se lea mejor en la ficha — se
// guarda siempre sin espacios (quitarEspacios() al leer el campo al guardar).
function formatearTelefono(valor) {
  return String(valor || '').replace(/\D/g, '').slice(0, 9).replace(/(\d{3})(?=\d)/g, '$1 ');
}
function quitarEspacios(valor) {
  return String(valor || '').replace(/\s+/g, '');
}

function modalAlumno(alumno) {
  const esAdmin = S.profesor?.es_admin;
  const a = alumno || {};
  const nombreForm = separarNombreApellidos(a);
  // Matrículas en edición local: las de mis asignaturas (o todas si admin) se
  // pueden tocar; las del resto de profesores se muestran solo informativas.
  const ms = alumno ? misMatriculas(alumno).map(m => ({ ...m })) : [];
  const soloLectura = alumno ? (alumno.matriculas || []).filter(m => !ms.some(x => x.id === m.id)) : [];
  const idsOriginales = ms.map(m => m.id);
  // Precio que tenía cada matrícula ANTES de abrir este modal — para saber,
  // al guardar, si de verdad se acaba de completar una que estaba sin precio
  // (y así avisar en tiempo real al otro admin) o si solo se ha tocado otra
  // cosa de una matrícula que ya tenía precio de antes.
  const tarifasOriginales = new Map(ms.map(m => [m.id, m.tarifa]));
  // Una fila nueva empieza con el filtro de "Profesor" puesto en quien la
  // está creando (y su primera asignatura propia), no en "Todas" — un admin
  // que también da clases (ej. Dani) normalmente mete alumnos de LAS SUYAS,
  // aunque puede cambiar el filtro si hace falta. Para un admin sin
  // asignaturas propias (ej. Adrián) esto no cambia nada: asignaturasDe
  // Profesor() ya le enseña todas igualmente (su "sin asignaturas ve
  // todas" de siempre).
  const nuevaMatricula = () => {
    const propias = asignaturasDeProfesor(S.profesor?.id);
    return { id: null, asignatura_id: propias[0]?.id, tarifa: '', tipo_tarifa: 'mes', horas_semana: '', _profSel: S.profesor?.id };
  };
  if (!alumno) ms.push(nuevaMatricula());

  // Historial de recibos de este alumno (ya filtrado por lo que el usuario
  // puede ver, según las reglas de seguridad del servidor).
  const historialRecibos = alumno
    ? S.recibos.filter(r => r.alumno_id === alumno.id)
      .sort((x, y) => (y.fecha_emision || '').localeCompare(x.fecha_emision || ''))
    : [];
  const historialTalleres = alumno && S.profesor?.es_admin
    ? S.tallerRecibos.filter(r => r.alumno_id === alumno.id) : [];

  abrirModal(`
  <h2>${alumno ? 'Ficha de ' + e(a.nombre) : 'Nuevo alumno'}</h2>
  ${alumno && a.estado === 'baja' ? '<p class="ayuda">⚠ Este alumno está <strong>de baja</strong>. Puedes corregir sus datos (nivel, precio, horas…) y reactivarlo a la vez con el botón de abajo.</p>' : ''}
  <div class="grid2">
    <label>Nombre *<input id="a-nombre" value="${e(nombreForm.nombre)}"></label>
    <label>Apellidos <small>(para detectar hermanos automáticamente)</small>
      <input id="a-apellidos" value="${e(nombreForm.apellidos)}" placeholder="ej. García López"></label>
    <label>Colegio <small>(solo informativo)</small>
      <input id="a-colegio" value="${e(a.colegio || '')}" placeholder="ej. CEIP Cervantes"></label>
    <label>Teléfono / WhatsApp (si es menor, el del padre/madre)
      <input id="a-tel" value="${e(formatearTelefono(a.telefono || a.tutor_telefono))}" inputmode="numeric" maxlength="11" placeholder="612 345 678"></label>
    <label>Padre / madre / tutor (nombre y apellidos)
      <input id="a-tutor" value="${e(a.tutor_nombre || '')}" placeholder="El recibo irá a su nombre"></label>
    <label>Fecha de alta<input id="a-alta" type="date" value="${e(a.fecha_alta || new Date().toISOString().slice(0, 10))}"></label>
    <label>Facturar a (si difiere)<input id="a-fact-nombre" value="${e(a.facturacion_nombre || '')}"></label>
    <label>Dirección de facturación<input id="a-fact-dir" value="${e(a.facturacion_direccion || '')}"></label>
    <label>Descuento especial (€/mes)${esAdmin ? '' : ' <small>(solo admin)</small>'}
      <input id="a-descuento" type="number" min="0" step="0.01" value="${a.descuento_extra || ''}" placeholder="0" ${esAdmin ? '' : 'disabled'}></label>
    <label>Matrícula (€)${esAdmin ? ' <small>(se cobra 1 sola vez)</small>' : ' <small>(solo admin)</small>'}
      <input id="a-matricula" type="number" min="0" step="5" value="${a.matricula_importe ?? ''}" placeholder="0" ${esAdmin ? '' : 'disabled'}></label>
  </div>
  <label class="check-inline" style="margin-top:10px">
    <input type="checkbox" id="a-empieza-prox-mes" ${a.empieza_proximo_mes ? 'checked' : ''}>
    Empieza el próximo mes — no generará recibo este mes; el día 1 del que viene entra solo
  </label>
  <label class="check-inline" style="margin-top:10px">
    <input type="checkbox" id="a-padres-sep" ${a.padres_separados ? 'checked' : ''}>
    Padres separados — repartir el recibo entre los dos, cada uno a su teléfono
  </label>
  <div id="a-padres-sep-bloque" style="${a.padres_separados ? '' : 'display:none'}; margin-top:8px">
    <div class="grid2">
      <label>Nombre de la madre<input id="a-madre-nombre" value="${e(a.madre_nombre || '')}"></label>
      <label>Teléfono de la madre<input id="a-madre-tel" value="${e(formatearTelefono(a.madre_telefono))}" inputmode="numeric" maxlength="11" placeholder="612 345 678"></label>
      <label>Nombre del padre<input id="a-padre-nombre" value="${e(a.padre_nombre || '')}"></label>
      <label>Teléfono del padre<input id="a-padre-tel" value="${e(formatearTelefono(a.padre_telefono))}" inputmode="numeric" maxlength="11" placeholder="612 345 678"></label>
    </div>
    <label class="check-inline">
      <input type="radio" name="a-reparto" id="a-reparto-igual" ${Number(a.madre_porcentaje ?? 50) === 50 ? 'checked' : ''}> 50% / 50%
    </label>
    <label class="check-inline">
      <input type="radio" name="a-reparto" id="a-reparto-custom" ${Number(a.madre_porcentaje ?? 50) !== 50 ? 'checked' : ''}> Personalizado
    </label>
    <div class="grid2" id="a-reparto-custom-bloque" style="${Number(a.madre_porcentaje ?? 50) !== 50 ? '' : 'display:none'}">
      <label>% que paga la madre<input id="a-madre-pct" type="number" min="1" max="99" value="${a.madre_porcentaje ?? 50}"></label>
      <label>% que paga el padre (automático)<input id="a-padre-pct" type="number" disabled value="${100 - Number(a.madre_porcentaje ?? 50)}"></label>
    </div>
  </div>
  <h3 class="seccion">Asignaturas apuntadas</h3>
  ${soloLectura.length ? `<div class="detalle-horarios">
    ${soloLectura.map(m => chipAsignatura(m, ' <small>(otro profesor)</small>')).join('')}
  </div>` : ''}
  <div id="a-matriculas"></div>
  <button class="btn chico" id="a-add-mat">+ Añadir asignatura</button>
  ${!esAdmin ? '<p class="ayuda">El precio lo fija la administradora; deja ese campo en blanco.</p>' : ''}
  <div id="a-descuentos-resumen"></div>
  ${alumno ? `
  <h3 class="seccion">Historial de recibos</h3>
  ${historialRecibos.length === 0 ? '<p class="ayuda">Todavía no tiene recibos.</p>' : `
  <div class="tabla-wrap"><table>
    <thead><tr><th>Fecha</th><th>Concepto</th><th>Importe</th><th>Estado</th><th></th></tr></thead>
    <tbody>
    ${historialRecibos.map(r => `<tr>
      <td>${e(fmtFecha(r.fecha_emision))}</td>
      <td>${e(r.concepto)}</td>
      <td><strong>${formatoImporte(r.importe)}€</strong></td>
      <td><span class="chip ${r.estado}">${r.estado}</span></td>
      <td class="acciones"><button class="btn chico liso" data-pdf-hist="${r.id}">PDF</button></td>
    </tr>`).join('')}
    </tbody>
  </table></div>`}` : ''}
  ${historialTalleres.length ? `
  <h3 class="seccion">Talleres</h3>
  <div class="tabla-wrap"><table>
    <thead><tr><th>Taller</th><th>Fechas</th><th>Importe</th><th>Estado</th><th></th></tr></thead>
    <tbody>
    ${historialTalleres.map(r => `<tr>
      <td>${chipTaller(r.taller_id)}</td>
      <td><small>${e(textoTramos(r.tramos))}</small></td>
      <td><strong>${formatoImporte(Number(r.importe))}€</strong></td>
      <td>${chipCortoTaller(r)}</td>
      <td class="acciones">${r.referencia != null ? `<button type="button" class="btn chico liso" data-pdf-taller="${r.id}">PDF</button>` : ''}</td>
    </tr>`).join('')}
    </tbody>
  </table></div>` : ''}
  <h3 class="seccion">Información adicional</h3>
  <label>Intolerancias
    <div class="cuenta-opciones compacta" id="a-intol-modo">
      <button type="button" class="cuenta-opcion ${a.intolerancias ? '' : 'activa'}" data-modo="ninguna">Ninguna</button>
      <button type="button" class="cuenta-opcion ${a.intolerancias ? 'activa' : ''}" data-modo="otras">Escribir</button>
    </div>
  </label>
  <input id="a-intolerancias" placeholder="ej. Frutos secos, lactosa…" value="${e(a.intolerancias || '')}"
    style="${a.intolerancias ? '' : 'display:none'}; margin-top:6px">
  <label class="check-inline" style="margin-top:8px"><input type="checkbox" id="a-redes" ${a.redes_sociales ? 'checked' : ''}> Puede salir en redes sociales</label>
  <h3 class="seccion">Entregado y firmado</h3>
  <table class="tabla-entregado-firmado">
    <thead><tr><th></th><th>Entregado</th><th>Firmado</th></tr></thead>
    <tbody>
      <tr><td>Circular academia</td>
        <td><input type="checkbox" id="a-ent-circular" ${a.entregado_circular ? 'checked' : ''}></td>
        <td><input type="checkbox" id="a-firm-circular" ${a.firmado_circular ? 'checked' : ''}></td></tr>
      <tr><td>Redes sociales</td>
        <td><input type="checkbox" id="a-ent-redes" ${a.entregado_redes ? 'checked' : ''}></td>
        <td><input type="checkbox" id="a-firm-redes" ${a.firmado_redes ? 'checked' : ''}></td></tr>
      <tr><td>Intolerancias</td>
        <td><input type="checkbox" id="a-ent-intolerancias" ${a.entregado_intolerancias ? 'checked' : ''}></td>
        <td><input type="checkbox" id="a-firm-intolerancias" ${a.firmado_intolerancias ? 'checked' : ''}></td></tr>
    </tbody>
  </table>
  <label>Notas / observaciones<textarea id="a-notas" rows="3">${e(a.notas || '')}</textarea></label>
  <div class="pie-modal">
    ${alumno ? (a.estado === 'baja'
      ? '<button class="btn" id="a-reactivar">Reactivar y guardar cambios</button>'
      : '<button class="btn liso peligro" id="a-baja">Sistema de bajas</button>') : ''}
    <span class="flex1"></span>
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="m-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.querySelector('.modal').classList.add('ancho');

  const pintarMatriculas = () => {
    document.getElementById('a-matriculas').innerHTML = ms.map((m, i) => {
      // Filtro de "Profesor" (para cualquiera, no solo admin — quien da de
      // alta a un alumno puede no ser quien le dará todas sus asignaturas):
      // sirve para acortar la lista de asignaturas a las de ese profesor,
      // así cada uno organiza las suyas sin depender de un descuento por
      // número de asignaturas (ya no existe). Al reabrir una matrícula ya
      // guardada, se usa quien se eligió de verdad (m.profesor_id) en vez
      // de adivinarlo — antes, si dos profesores acababan dando la misma
      // asignatura (ej. Dani y Carol), ya no se podía adivinar y salía
      // "Todas las asignaturas" sin más. Solo para matrículas antiguas de
      // antes de este cambio (profesor_id aún null) se recurre a adivinar
      // por si esa asignatura la da un único profesor.
      if (m._profSel === undefined) m._profSel = m.profesor_id || profesorParaAsignatura(m.asignatura_id);
      return `
      <div class="fila-horario">
        <select data-m-prof="${i}">
          <option value="">Todas las asignaturas</option>
          ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === m._profSel ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
        </select>
        <select data-m-asig="${i}">${opcionesAsignaturas(m._profSel || null, m.asignatura_id)}</select>
        <input type="number" data-m-tarifa="${i}" min="0" step="5" placeholder="${esAdmin ? '€' : 'lo pone el admin'}"
          value="${m.tarifa ?? ''}" class="ancho-tarifa" ${esAdmin ? '' : 'disabled'}>
        <select data-m-tipo="${i}">
          <option value="mes" ${m.tipo_tarifa !== 'clase' ? 'selected' : ''}>€/mes</option>
          <option value="clase" ${m.tipo_tarifa === 'clase' ? 'selected' : ''}>€/clase</option>
        </select>
        <input type="number" data-m-horas="${i}" min="0" step="0.5" placeholder="h/sem" value="${m.horas_semana ?? ''}" class="ancho-horas">
        <button class="btn chico liso" data-m-quitar="${i}" title="Quitar esta asignatura">✕</button>
      </div>`;
    }).join('') || '<p class="ayuda">Sin asignaturas tuyas todavía.</p>';
    const cont = document.getElementById('a-matriculas');
    cont.querySelectorAll('[data-m-prof]').forEach(s => s.onchange = () => {
      const i = +s.dataset.mProf;
      ms[i]._profSel = s.value;
      const disponibles = (s.value ? asignaturasDeProfesor(s.value) : S.asignaturas).map(a => a.id);
      if (!disponibles.includes(ms[i].asignatura_id)) ms[i].asignatura_id = disponibles[0] ?? null;
      pintarMatriculas();
    });
    cont.querySelectorAll('[data-m-asig]').forEach(s => s.onchange = () => { ms[+s.dataset.mAsig].asignatura_id = Number(s.value); });
    cont.querySelectorAll('[data-m-tarifa]').forEach(s => s.oninput = () => { ms[+s.dataset.mTarifa].tarifa = s.value; });
    cont.querySelectorAll('[data-m-tipo]').forEach(s => s.onchange = () => { ms[+s.dataset.mTipo].tipo_tarifa = s.value; });
    cont.querySelectorAll('[data-m-horas]').forEach(s => s.oninput = () => { ms[+s.dataset.mHoras].horas_semana = s.value; });
    cont.querySelectorAll('[data-m-quitar]').forEach(b => b.onclick = () => { ms.splice(+b.dataset.mQuitar, 1); pintarMatriculas(); });
  };
  pintarMatriculas();
  document.getElementById('a-add-mat').onclick = () => { ms.push(nuevaMatricula()); pintarMatriculas(); };
  document.getElementById('a-tel').oninput = (ev) => {
    ev.target.value = formatearTelefono(ev.target.value);
  };
  document.getElementById('a-madre-tel').oninput = (ev) => {
    ev.target.value = formatearTelefono(ev.target.value);
  };
  document.getElementById('a-padre-tel').oninput = (ev) => {
    ev.target.value = formatearTelefono(ev.target.value);
  };
  document.getElementById('a-padres-sep').onchange = (ev) => {
    document.getElementById('a-padres-sep-bloque').style.display = ev.target.checked ? '' : 'none';
  };
  document.querySelectorAll('#a-intol-modo .cuenta-opcion').forEach(b => b.onclick = () => {
    document.querySelectorAll('#a-intol-modo .cuenta-opcion').forEach(o => o.classList.toggle('activa', o === b));
    const $intol = document.getElementById('a-intolerancias');
    $intol.style.display = b.dataset.modo === 'otras' ? '' : 'none';
    if (b.dataset.modo === 'ninguna') $intol.value = '';
  });
  const $repartoCustomBloque = document.getElementById('a-reparto-custom-bloque');
  document.getElementById('a-reparto-igual').onchange = () => { $repartoCustomBloque.style.display = 'none'; };
  document.getElementById('a-reparto-custom').onchange = () => { $repartoCustomBloque.style.display = ''; };
  document.getElementById('a-madre-pct').oninput = (ev) => {
    const pct = Math.min(99, Math.max(1, Number(ev.target.value) || 0));
    document.getElementById('a-padre-pct').value = 100 - pct;
  };

  // Resumen de descuentos ya aplicados (solo tiene sentido con datos guardados).
  if (alumno) {
    S.sb.rpc('calcular_descuentos_alumno', { p_alumno_id: alumno.id }).then(({ data }) => {
      const cont = document.getElementById('a-descuentos-resumen');
      if (!cont) return; // el modal ya se cerró antes de que respondiera
      const d = data?.[0];
      if (!d || d.base == null) {
        cont.innerHTML = '<p class="ayuda">Sin precio fijado todavía: no se puede calcular el importe con descuentos.</p>';
        return;
      }
      const partes = [];
      if (d.descuento_extra > 0) partes.push(`−${formatoImporte(d.descuento_extra)}€ descuento especial`);
      cont.innerHTML = `<p class="letras">Precio base: ${formatoImporte(d.base)}€${partes.length ? '<br>' + partes.join('<br>') : ''}<br>
        <strong>Total mensual: ${formatoImporte(d.total)}€</strong></p>`;
    });
  }

  const msg = (t) => { document.getElementById('m-msg').textContent = t; };

  if (alumno) {
    const btnBaja = document.getElementById('a-baja');
    if (btnBaja) btnBaja.onclick = () => modalSistemaBajas(alumno);
    const btnRe = document.getElementById('a-reactivar');
    if (btnRe) btnRe.onclick = () => guardarFicha('activo');
    document.querySelectorAll('[data-pdf-taller]').forEach(b => b.onclick = async () => {
      try { await abrirPdfTaller(S.tallerRecibos.find(x => x.id === b.dataset.pdfTaller)); }
      catch (err) { avisar('No se pudo hacer el PDF: ' + err.message, true); }
    });
    document.querySelectorAll('[data-pdf-hist]').forEach(b => b.onclick = async () => {
      const r = S.recibos.find(x => x.id === b.dataset.pdfHist);
      const abierto = await window.api.openPdf(r.pdf_path);
      if (!abierto) {
        const ruta = await regenerarPdf(r);
        window.api.openPdf(ruta);
      }
    });
  }

  // Guarda la ficha (alta o edición) y, si se pasa estadoNuevo, reactiva en el
  // mismo paso: así al volver a septiembre se puede corregir nivel/precio/horas
  // y dar de alta a la vez, sin tener que reactivar primero y editar después.
  const guardarFicha = async (estadoNuevo) => {
    const v = (id) => document.getElementById(id)?.value.trim();
    const nombreSolo = v('a-nombre');
    const apellidos = v('a-apellidos') || null;
    const fila = {
      // La ficha ahora pide nombre y apellidos por separado (antes había que
      // escribir el apellido dos veces); el nombre completo que usan los
      // recibos, la búsqueda, etc. se sigue guardando junto, como siempre.
      nombre: [nombreSolo, apellidos].filter(Boolean).join(' '),
      apellidos,
      colegio: v('a-colegio') || null,
      telefono: quitarEspacios(v('a-tel')) || null,
      tutor_nombre: v('a-tutor') || null,
      fecha_alta: v('a-alta') || null,
      facturacion_nombre: v('a-fact-nombre') || null,
      facturacion_direccion: v('a-fact-dir') || null,
      intolerancias: v('a-intolerancias') || null,
      redes_sociales: document.getElementById('a-redes').checked,
      entregado_circular: document.getElementById('a-ent-circular').checked,
      firmado_circular: document.getElementById('a-firm-circular').checked,
      entregado_redes: document.getElementById('a-ent-redes').checked,
      firmado_redes: document.getElementById('a-firm-redes').checked,
      entregado_intolerancias: document.getElementById('a-ent-intolerancias').checked,
      firmado_intolerancias: document.getElementById('a-firm-intolerancias').checked,
      notas: v('a-notas') || null,
      descuento_extra: esAdmin ? (Number(v('a-descuento')) || 0) : undefined,
      matricula_importe: esAdmin ? (v('a-matricula') ? Number(v('a-matricula')) : null) : undefined,
      empieza_proximo_mes: document.getElementById('a-empieza-prox-mes').checked
    };
    // Padres separados: si se desmarca, se limpian los datos del reparto (no
    // dejar configuración vieja colgando de una familia que ya no la usa).
    const padresSeparados = document.getElementById('a-padres-sep').checked;
    fila.padres_separados = padresSeparados;
    if (padresSeparados) {
      fila.madre_nombre = v('a-madre-nombre') || null;
      fila.madre_telefono = quitarEspacios(v('a-madre-tel')) || null;
      fila.padre_nombre = v('a-padre-nombre') || null;
      fila.padre_telefono = quitarEspacios(v('a-padre-tel')) || null;
      const repartoCustom = document.getElementById('a-reparto-custom').checked;
      fila.madre_porcentaje = repartoCustom ? Number(v('a-madre-pct')) || 50 : 50;
    } else {
      fila.madre_nombre = null;
      fila.madre_telefono = null;
      fila.padre_nombre = null;
      fila.padre_telefono = null;
      fila.madre_porcentaje = 50;
    }
    if (estadoNuevo) fila.estado = estadoNuevo;
    if (!esAdmin) { delete fila.descuento_extra; delete fila.matricula_importe; } // el profesor no los toca, no se envían
    if (!nombreSolo) return msg('El nombre es obligatorio.');
    if (padresSeparados && (!fila.madre_telefono || !fila.padre_telefono)) {
      return msg('Si los padres están separados, hacen falta los dos teléfonos.');
    }
    if (padresSeparados && (fila.madre_porcentaje <= 0 || fila.madre_porcentaje >= 100)) {
      return msg('El % de la madre tiene que estar entre 1 y 99.');
    }
    if (ms.some(m => !m.asignatura_id)) return msg('Elige la asignatura en cada fila.');
    if (esAdmin && ms.some(m => m.tarifa !== '' && m.tarifa != null && Number(m.tarifa) <= 0)) {
      return msg('Si pones un precio, tiene que ser mayor que 0.');
    }
    // Aviso (sin bloquear: a veces se apunta un número a medias) si algún
    // teléfono no tiene 9 dígitos — con eso WhatsApp no lo entrega y el envío
    // de recibos lo trata como "sin teléfono válido".
    const telefonosRaros = [['teléfono', fila.telefono], ['teléfono de la madre', fila.madre_telefono], ['teléfono del padre', fila.padre_telefono]]
      .filter(([, t]) => t && String(t).replace(/\D/g, '').length !== 9);
    if (telefonosRaros.length) {
      const piezas = telefonosRaros.map(([n, t]) => `${n} "${t}" (${String(t).replace(/\D/g, '').length} dígitos)`).join(', ');
      if (!(await confirmarAccion(`Revisa: ${piezas}. Debería tener 9 dígitos; con otro número no se podrán enviar recibos por WhatsApp. ¿Guardar igualmente?`))) return;
    }

    let alumnoId = alumno?.id;
    if (alumno) {
      const { error } = await S.sb.from('alumnos').update(fila).eq('id', alumno.id);
      if (error) return msg(errorAlumno(error));
    } else {
      fila.creado_por = S.profesor.id;
      const { data, error } = await S.sb.from('alumnos').insert(fila).select('id').single();
      if (error) return msg(errorAlumno(error));
      alumnoId = data.id;
    }
    // Sincroniza las matrículas gestionadas desde este modal
    const borradas = idsOriginales.filter(id => !ms.some(m => m.id === id));
    if (borradas.length) await S.sb.from('matriculas').delete().in('id', borradas);
    for (const m of ms) {
      const tarifaNueva = (m.tarifa === '' || m.tarifa == null) ? null : Number(m.tarifa);
      const datos = {
        alumno_id: alumnoId,
        asignatura_id: Number(m.asignatura_id),
        // Quién se eligió en el filtro de "Profesor" de esta fila, para que
        // al reabrir la ficha se sepa de verdad quién era (antes había que
        // adivinarlo cada vez mirando quién da esa asignatura AHORA MISMO —
        // si dos profesores la comparten, ya no se puede adivinar y salía
        // "Todas las asignaturas" o incluso el profesor equivocado).
        profesor_id: m._profSel || null,
        tarifa: tarifaNueva,
        tipo_tarifa: m.tipo_tarifa,
        horas_semana: m.horas_semana ? Number(m.horas_semana) : null
      };
      // Solo se marca "quién lo completó" cuando de verdad se acaba de poner
      // precio a una matrícula que no lo tenía — para que el aviso de
      // "fichas sin precio" se entere de esta transición concreta, y no
      // salga ruido cada vez que se toca cualquier otra cosa de una
      // matrícula que ya tenía precio de antes.
      if (m.id && tarifasOriginales.get(m.id) == null && tarifaNueva != null) {
        datos.actualizado_por = S.profesor.id;
        datos.actualizado_en = new Date().toISOString();
      }
      const { error } = m.id
        ? await S.sb.from('matriculas').update(datos).eq('id', m.id)
        : await S.sb.from('matriculas').insert(datos);
      if (error) return msg(errorMatricula(error));
    }
    // Si reactiva un profesor (no la admin), se avisa a la admin para que lo revise.
    if (estadoNuevo === 'activo' && !esAdmin) {
      await S.sb.from('reactivaciones_alumno').insert({ alumno_id: alumnoId, profesor_id: S.profesor.id });
    } else if (estadoNuevo === 'activo') {
      registrarActividad('reactivacion', { alumnoId }); // la de un profesor ya queda en reactivaciones_alumno
    } else if (alumno) {
      registrarActividad('ficha_editada', { alumnoId, detalle: 'Ficha del alumno guardada' });
    }
    cerrarModal();
    await Promise.all([cargarAlumnos(), cargarReactivaciones()]);
    renderAlumnos();
    avisar(estadoNuevo ? `${fila.nombre} reactivado.` : (alumno ? 'Ficha actualizada.' : 'Alumno dado de alta.'));
  };

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('m-guardar').onclick = () => guardarFicha();
}

// Da de baja al alumno de TODO: todas las asignaturas y todas las clases,
// pero conserva sus matrículas (por si vuelve, para no reintroducir precio
// y horas de cero) y su ficha entera bajo el filtro "Bajas".
async function confirmarBajaCompleta(alumno) {
  if (!(await confirmarAccion(`Vas a dar de baja a ${alumno.nombre} de TODO: todas las asignaturas y todas las clases. La ficha se conserva en el filtro "Bajas" por si vuelve. ¿Continuar?`))) return;
  const { error } = await S.sb.rpc('dar_baja_alumno', { p_alumno: alumno.id });
  if (error) return avisar('Error: ' + error.message, true);
  registrarActividad('baja_alumno', { alumnoId: alumno.id, detalle: 'De todas las asignaturas' });
  cerrarModal();
  await Promise.all([cargarAlumnos(), cargarClases()]);
  renderAlumnos();
  avisar(`${alumno.nombre} dado de baja. Su ficha sigue en el filtro "Bajas".`);
}

// Da de baja al alumno de UNA sola asignatura: se borra esa matrícula (y sus
// clases de esa asignatura), pero sigue activo en el resto — a diferencia de
// la baja completa, aquí no tiene sentido conservar la matrícula porque no
// es "todo el alumno" lo que pausa, solo esa asignatura concreta. El
// histórico de recibos no depende de las matrículas, así que no se toca.
async function confirmarBajaAsignatura(alumno, asignaturaId, nombreAsignatura) {
  if (!(await confirmarAccion(`¿Dar de baja a ${alumno.nombre} de ${nombreAsignatura}? Dejará de salir en esa asignatura; su historial de recibos se conserva igual.`))) return;
  const { error } = await S.sb.rpc('dar_baja_asignatura', { p_alumno: alumno.id, p_asignatura: asignaturaId });
  if (error) { avisar('Error: ' + error.message, true); return; }
  // Si lo hace un profesor (no la admin), se avisa a la admin para que
  // revise el precio de la ficha (puede que ya no le corresponda el
  // descuento por varias asignaturas).
  if (!S.profesor?.es_admin) {
    await S.sb.from('bajas_asignatura').insert({
      alumno_id: alumno.id, asignatura_id: asignaturaId, profesor_id: S.profesor.id
    });
  } else {
    // La de un profesor ya queda en bajas_asignatura (de ahí la lee el panel
    // de movimientos); la de un admin no tenía dónde, se apunta aquí.
    registrarActividad('baja_asignatura', { alumnoId: alumno.id, detalle: nombreAsignatura });
  }
  cerrarModal();
  await Promise.all([cargarAlumnos(), cargarClases(), cargarBajasAsignatura()]);
  renderAlumnos();
  avisar(`${alumno.nombre} dado de baja de ${nombreAsignatura}.`);
}

// Si el profesor que da de baja tiene más de una asignatura propia con este
// alumno, deja elegir cuál; si solo tiene una, va directo sin preguntar.
function modalElegirAsignaturaBaja(alumno, matriculasPropias) {
  if (matriculasPropias.length === 1) {
    const m = matriculasPropias[0];
    return confirmarBajaAsignatura(alumno, m.asignatura_id, m.asignaturas?.nombre || '');
  }
  abrirModal(`
  <h2>¿De qué asignatura? — ${e(alumno.nombre)}</h2>
  <ul class="detalle-alumnos">
    ${matriculasPropias.map(m => `<li>
      <button class="btn chico peligro" data-baja-asig="${m.asignatura_id}">Dar de baja</button>
      &nbsp;${e(m.asignaturas?.nombre || '')}
    </li>`).join('')}
  </ul>
  <div class="pie-modal"><button class="btn liso" id="m-cancelar">Cancelar</button></div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.querySelectorAll('[data-baja-asig]').forEach(b => b.onclick = () => {
    const asignaturaId = Number(b.dataset.bajaAsig);
    const m = matriculasPropias.find(x => x.asignatura_id === asignaturaId);
    confirmarBajaAsignatura(alumno, asignaturaId, m?.asignaturas?.nombre || '');
  });
}

// Punto de entrada del botón "Sistema de bajas": si el alumno solo tiene una
// asignatura en total, es una baja completa directa (no hay nada que
// "separar"). Si tiene varias, deja elegir entre dar de baja solo una de las
// tuyas o la baja completa — la baja completa solo se ofrece si todas las
// asignaturas del alumno son tuyas (o eres admin): no tiene sentido que un
// profesor pueda desapuntar de golpe una asignatura que no es la suya.
function modalSistemaBajas(alumno) {
  const esAdmin = S.profesor?.es_admin;
  const todasMats = alumno.matriculas || [];
  const misMats = misMatriculas(alumno);

  if (todasMats.length <= 1) return confirmarBajaCompleta(alumno);

  const puedeBajaCompleta = esAdmin || misMats.length === todasMats.length;
  abrirModal(`
  <h2>Sistema de bajas — ${e(alumno.nombre)}</h2>
  <p class="ayuda">Este alumno está apuntado a ${todasMats.length} asignaturas.</p>
  <div class="pie-modal columna">
    ${misMats.length ? '<button class="btn liso" id="sb-una">Dar de baja de una asignatura</button>' : ''}
    ${puedeBajaCompleta ? '<button class="btn liso peligro" id="sb-completa">Dar de baja completa (de todo)</button>' : ''}
    <button class="btn liso" id="m-cancelar">Cancelar</button>
  </div>
  ${!puedeBajaCompleta ? '<p class="ayuda">También está en asignaturas de otro profesor, así que solo puedes darle de baja de las tuyas.</p>' : ''}`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  const btnUna = document.getElementById('sb-una');
  if (btnUna) btnUna.onclick = () => modalElegirAsignaturaBaja(alumno, misMats);
  const btnCompleta = document.getElementById('sb-completa');
  if (btnCompleta) btnCompleta.onclick = () => confirmarBajaCompleta(alumno);
}

function errorAlumno(error) {
  if (error.code === '23505' || /alumnos_nombre_unico|duplicate key/.test(error.message || '')) {
    return '⚠ Ya existe un alumno con ese nombre. Búscalo en el listado (marca "Toda la academia") y edita su ficha para añadirle tu asignatura.';
  }
  return 'Error al guardar: ' + error.message;
}

function errorMatricula(error) {
  if (error.code === '23505' || /duplicate key/.test(error.message || '')) {
    return '⚠ Ese alumno ya está apuntado a esa asignatura.';
  }
  return 'Error al guardar la matrícula: ' + error.message;
}

// ---------------------------------------------------------------- modificaciones de horas

// Busca un alumno y cambia las horas semanales de una asignatura suya,
// dejando constancia del cambio (avisa al administrador en Inicio).
function modalModificaciones() {
  const esAdmin = S.profesor?.es_admin;
  abrirModal(`
  <h2>Modificación horas alumnos</h2>
  <p class="ayuda">Busca al alumno y cambia las horas semanales de la asignatura que quieras.
  El cambio queda registrado y avisa al administrador.</p>
  <label>Buscar alumno<input id="md-buscar" type="search" placeholder="Nombre del alumno…"></label>
  <div id="md-resultados"></div>
  <div class="pie-modal"><button class="btn liso" id="m-cancelar">Cerrar</button></div>`);

  document.getElementById('m-cancelar').onclick = cerrarModal;
  const $buscar = document.getElementById('md-buscar');

  const pintarResultados = () => {
    const texto = $buscar.value.trim().toLowerCase();
    const candidatos = !texto ? [] : S.alumnos.filter(a => {
      if (a.estado !== 'activo' || !a.nombre.toLowerCase().includes(texto)) return false;
      return (esAdmin ? (a.matriculas || []) : misMatriculas(a)).length > 0;
    }).slice(0, 8);

    document.getElementById('md-resultados').innerHTML = candidatos.length === 0
      ? (texto ? '<p class="ayuda">Sin resultados.</p>' : '')
      : candidatos.map(a => `
      <div class="md-alumno">
        <strong>${e(a.nombre)}</strong>
        ${(esAdmin ? (a.matriculas || []) : misMatriculas(a)).map(m => `
        <div class="fila-horario">
          <span class="md-asig">${e(m.asignaturas?.nombre || '')}</span>
          <span class="ayuda">ahora: ${m.horas_semana ?? '—'} h/sem${esAdmin ? ` · ${formatoImporte(m.tarifa)}€/${m.tipo_tarifa === 'clase' ? 'clase' : 'mes'}` : ''}</span>
          <input type="number" min="0" step="0.5" placeholder="horas nuevas" data-nueva-hora="${m.id}" class="ancho-horas">
          ${esAdmin ? `<input type="number" min="0" step="5" placeholder="precio nuevo" data-nuevo-precio="${m.id}" class="ancho-tarifa">` : ''}
          <button class="btn chico" data-guardar-hora="${m.id}" data-alumno="${a.id}" data-antes="${m.horas_semana ?? ''}">Guardar</button>
        </div>`).join('')}
      </div>`).join('');

    document.querySelectorAll('[data-guardar-hora]').forEach(b => b.onclick = async () => {
      const input = document.querySelector(`[data-nueva-hora="${b.dataset.guardarHora}"]`);
      const inputPrecio = esAdmin ? document.querySelector(`[data-nuevo-precio="${b.dataset.guardarHora}"]`) : null;
      const cambiaHoras = input.value !== '';
      const cambiaPrecio = inputPrecio && inputPrecio.value !== '';
      if (!cambiaHoras && !cambiaPrecio) return avisar('Introduce las horas o el precio nuevos.', true);

      const datos = {};
      let nueva = null, antes = null;
      if (cambiaHoras) {
        nueva = Number(input.value);
        if (nueva < 0) return avisar('Las horas no pueden ser negativas.', true);
        antes = b.dataset.antes ? Number(b.dataset.antes) : null;
        datos.horas_semana = nueva;
      }
      if (cambiaPrecio) {
        const nuevoPrecio = Number(inputPrecio.value);
        if (nuevoPrecio <= 0) return avisar('Si cambias el precio, tiene que ser mayor que 0.', true);
        datos.tarifa = nuevoPrecio;
      }
      const { error: e1 } = await S.sb.from('matriculas').update(datos).eq('id', b.dataset.guardarHora);
      if (e1) return avisar('Error: ' + e1.message, true);
      if (cambiaHoras) {
        await S.sb.from('cambios_horario').insert({
          matricula_id: b.dataset.guardarHora, alumno_id: b.dataset.alumno,
          profesor_id: S.profesor.id, horas_antes: antes, horas_despues: nueva
        });
      }
      await Promise.all([cargarAlumnos(), cargarCambiosHorario()]);
      avisar('Actualizado.');
      pintarResultados();
    });
  };
  $buscar.oninput = () => conFocoPreservado(pintarResultados);
}

// ---- Función hermanastros ----
// Junta a alumnos que son hermanastros (sin apellidos en común, así que la
// app no lo puede detectar sola) en un mismo grupo — alumnos.grupo_hermanastros,
// un uuid compartido, sin tabla aparte: unir A+B y luego B+C deja un grupo
// de 3. Los recibos de un grupo se envían en un solo PDF y se cobran juntos
// (mismo mecanismo que los hermanos, ver recibosHermanosDe), pero en la app
// siguen apareciendo por separado, uno al lado del otro, con su etiqueta.
// Nunca lleva descuento automático.
function nuevoUuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function modalHermanastros() {
  if (!S.profesor?.es_admin) return avisar('Solo un administrador puede juntar hermanastros.', true);
  const seleccion = new Set(); // ids elegidos (como mucho 2 a la vez)

  abrirModal(`
  <h2>Función hermanastros</h2>
  <p class="ayuda">Para alumnos que son hermanastros y no comparten apellidos (la app no puede saberlo
  sola). Busca a los dos, márcalos y pulsa Guardar: sus recibos del mismo mes se enviarán en un solo PDF
  y se cobrarán juntos, igual que los hermanos. Sin ningún descuento automático. Los alumnos que ya son
  hermanos (mismos apellidos) no salen en la lista: la app los junta sola.</p>
  <label>Buscar alumno<input id="hs-buscar" type="search" placeholder="Nombre del alumno…"></label>
  <div id="hs-lista" class="hs-lista"></div>
  <p class="ayuda" id="hs-resumen"></p>
  <div id="hs-grupos"></div>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cerrar</button>
    <button class="btn primario" id="hs-guardar" disabled>Guardar</button>
  </div>`);

  const $buscar = document.getElementById('hs-buscar');
  const $lista = document.getElementById('hs-lista');
  const $resumen = document.getElementById('hs-resumen');
  const $guardar = document.getElementById('hs-guardar');
  const alumnoDe = (id) => S.alumnos.find(a => a.id === id);
  document.getElementById('m-cancelar').onclick = () => { cerrarModal(); if (S.vista === 'alumnos') renderAlumnos(); };

  const pintarLista = () => {
    const texto = $buscar.value.trim().toLowerCase();
    // Los que ya son hermanos (comparten apellidos con otro alumno activo) no
    // salen aquí: la app ya los junta sola, no tiene sentido ofrecerlos.
    const alumnosPorApellido = new Map();
    S.alumnos.filter(a => a.estado === 'activo' && a.apellidos?.trim()).forEach(a => {
      const k = apellidosNormalizados(a.apellidos);
      alumnosPorApellido.set(k, (alumnosPorApellido.get(k) || 0) + 1);
    });
    const esHermano = (a) => a.apellidos?.trim() && alumnosPorApellido.get(apellidosNormalizados(a.apellidos)) > 1;
    const visibles = S.alumnos.filter(a => a.estado === 'activo' && !esHermano(a)
      && (!texto || seleccion.has(a.id) || a.nombre.toLowerCase().includes(texto)));
    const scroll = $lista.scrollTop;
    $lista.innerHTML = visibles.length === 0
      ? '<p class="ayuda">Sin resultados.</p>'
      : visibles.map(a => {
        const marcado = seleccion.has(a.id);
        return `<label class="check-inline hs-fila">
          <input type="checkbox" data-hs="${a.id}" ${marcado ? 'checked' : ''} ${!marcado && seleccion.size >= 2 ? 'disabled' : ''}>
          ${e(a.nombre)} ${chipHermanastros(nombresHermanastrosDe(a.id))}</label>`;
      }).join('');
    $lista.scrollTop = scroll;
    $lista.querySelectorAll('[data-hs]').forEach(ch => ch.onchange = () => {
      if (ch.checked) seleccion.add(ch.dataset.hs); else seleccion.delete(ch.dataset.hs);
      pintarLista();
    });
    const nombres = [...seleccion].map(id => alumnoDe(id)?.nombre || '');
    $resumen.textContent = seleccion.size === 0 ? 'Elige a los dos alumnos.'
      : seleccion.size === 1 ? `Elegido: ${nombres[0]}. Falta uno más.`
      : `Se juntarán: ${nombres[0]} y ${nombres[1]}.`;
    $guardar.disabled = seleccion.size !== 2;
  };

  // Grupos que ya existen, con "quitar" por alumno para deshacer un enlace
  // hecho por error (si en un grupo solo queda uno, se disuelve entero).
  const pintarGrupos = () => {
    const porGrupo = new Map();
    S.alumnos.filter(a => a.grupo_hermanastros && a.estado === 'activo').forEach(a => {
      if (!porGrupo.has(a.grupo_hermanastros)) porGrupo.set(a.grupo_hermanastros, []);
      porGrupo.get(a.grupo_hermanastros).push(a);
    });
    const grupos = [...porGrupo.values()].filter(g => g.length >= 2);
    document.getElementById('hs-grupos').innerHTML = grupos.length === 0 ? '' : `
      <h3 class="seccion">Ya juntados como hermanastros</h3>
      <ul class="detalle-alumnos">
        ${grupos.map(g => `<li>${g.map(a => `${e(a.nombre)}
          <button class="btn chico liso peligro" data-hs-quitar="${a.id}" title="Quitar de este grupo">✕</button>`).join(' + ')}</li>`).join('')}
      </ul>`;
    document.querySelectorAll('[data-hs-quitar]').forEach(b => b.onclick = async () => {
      const a = alumnoDe(b.dataset.hsQuitar);
      if (!a) return;
      if (!(await confirmarAccion(`¿Quitar a ${a.nombre} del grupo de hermanastros? Sus recibos dejarán de enviarse y cobrarse junto con los del resto del grupo.`))) return;
      const resto = S.alumnos.filter(x => x.grupo_hermanastros === a.grupo_hermanastros && x.id !== a.id);
      const ids = [a.id, ...(resto.length <= 1 ? resto.map(x => x.id) : [])];
      const { error } = await S.sb.from('alumnos').update({ grupo_hermanastros: null }).in('id', ids);
      if (error) return avisar('Error: ' + error.message, true);
      await cargarAlumnos();
      pintarLista(); pintarGrupos();
      if (S.vista === 'alumnos') renderAlumnos();
      avisar('Hermanastros separados.');
    });
  };

  $guardar.onclick = async () => {
    const [idA, idB] = [...seleccion];
    const A = alumnoDe(idA), B = alumnoDe(idB);
    if (!A || !B) return;
    const gA = A.grupo_hermanastros, gB = B.grupo_hermanastros;
    if (gA && gA === gB) return avisar('Ya están juntados como hermanastros.', true);

    const destino = gA || gB || nuevoUuid();
    // Si alguno ya tenía su propio grupo, todo ese grupo se une también.
    const ids = new Set([idA, idB]);
    [gA, gB].filter(g => g && g !== destino).forEach(g =>
      S.alumnos.filter(x => x.grupo_hermanastros === g).forEach(x => ids.add(x.id)));
    const yaEnGrupo = [...new Set([gA, gB].filter(Boolean))].length > 0;

    const confirmado = await confirmarAccion(
      `Vas a juntar a ${A.nombre} y ${B.nombre} como hermanastros.` +
      (yaEnGrupo ? ' Además se unirán a los hermanastros que alguno de los dos ya tenía.' : '') +
      ` A partir de ahora, sus recibos del mismo mes se enviarán en un solo PDF conjunto y se cobrarán juntos (igual que los hermanos), pero en la app seguirán viéndose por separado, uno al lado del otro, con la etiqueta "Hermanastros". No lleva ningún descuento automático. Puedes deshacerlo cuando quieras desde esta misma ventana. ¿Continuar?`);
    if (!confirmado) return;

    const { error } = await S.sb.from('alumnos').update({ grupo_hermanastros: destino }).in('id', [...ids]);
    if (error) return avisar('Error: ' + error.message, true);
    await cargarAlumnos();
    seleccion.clear();
    pintarLista(); pintarGrupos();
    if (S.vista === 'alumnos') renderAlumnos();
    avisar('Hermanastros juntados.');
  };

  $buscar.oninput = () => conFocoPreservado(pintarLista);
  pintarLista();
  pintarGrupos();
}

// Vista para el administrador de los cambios de horas que no ha revisado aún.
function etiquetaCambioHorario(c) {
  return `<strong>${e(c.alumnos?.nombre || '')}</strong> — ${c.horas_antes ?? '—'} → ${c.horas_despues} h/sem
    <br><small>${e(c.profesores?.nombre || '')} · ${fmtFecha(String(c.fecha).slice(0, 10))}</small>`;
}
function filaCambioHorario(c) {
  if (c.visto && c.visto_por !== S.profesor.id) {
    return filaAvisoResuelto('cambio', c.id, etiquetaCambioHorario(c), nombreProfesor(c.visto_por));
  }
  return `<li data-item="${c.id}">${etiquetaCambioHorario(c)}
    <br>
    <button class="btn chico" data-editar-cambio="${c.id}" data-alumno-cambio="${c.alumno_id}">Editar ficha</button>
    <button class="btn chico liso" data-visto-cambio="${c.id}">✓ Visto</button>
  </li>`;
}
// "Marcar todas": si de verdad estaba pendiente, la resuelve (visto=true);
// si ya la había resuelto OTRO admin y solo me faltaba a mí, la descarta.
async function resolverCambioHorario(c) {
  if (!c.visto) {
    await S.sb.from('cambios_horario').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', c.id);
  } else {
    await marcarDescartado('cambio', c.id);
  }
}
function activarBotonesCambiosHorario() {
  document.querySelectorAll('[data-visto-cambio]').forEach(b => b.onclick = async () => {
    await S.sb.from('cambios_horario').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', b.dataset.vistoCambio);
    await cargarCambiosHorario();
    cerrarModal();
    if (S.vista === 'inicio') renderInicio();
    avisar('Marcado como visto.');
  });
  document.querySelectorAll('[data-editar-cambio]').forEach(b => b.onclick = async () => {
    await S.sb.from('cambios_horario').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', b.dataset.editarCambio);
    await cargarCambiosHorario();
    cerrarModal();
    modalAlumno(S.alumnos.find(a => a.id === b.dataset.alumnoCambio));
  });
}
function modalModificacionesSinVer(lista) {
  abrirModal(`
  <h2>Modificación horas alumnos sin revisar</h2>
  <ul class="detalle-alumnos" id="av-cambios" style="columns:1">
    ${lista.map(filaCambioHorario).join('')}
  </ul>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cerrar sin marcar</button>
    <button class="btn primario" id="md-marcar-vistas">Marcar todas como vistas</button>
  </div>`);
  avisoAbierto = { tipo: 'cambios', ids: lista.map(c => c.id) };
  document.getElementById('m-cancelar').onclick = cerrarAviso;
  document.getElementById('md-marcar-vistas').onclick = async () => {
    await Promise.all(lista.map(resolverCambioHorario));
    await Promise.all([cargarCambiosHorario(), cargarAvisosDescartados()]);
    cerrarModal();
    if (S.vista === 'inicio') renderInicio();
    avisar('Modificaciones marcadas como vistas.');
  };
  activarBotonesCambiosHorario();
  activarMarcarVistoAviso();
}

// Alumnos que un profesor (no la admin) ha reactivado: ella puede entrar a
// corregir la ficha (nivel, precio, horas…) o simplemente marcarlo como visto.
function etiquetaReactivacion(r) {
  return `<strong>${e(r.alumnos?.nombre || '')}</strong>
    <br><small>Reactivado por ${e(r.profesores?.nombre || '')} · ${fmtFecha(String(r.fecha).slice(0, 10))}</small>`;
}
function filaReactivacion(r) {
  if (r.visto && r.visto_por !== S.profesor.id) {
    return filaAvisoResuelto('reactivacion', r.id, etiquetaReactivacion(r), nombreProfesor(r.visto_por));
  }
  return `<li data-item="${r.id}">${etiquetaReactivacion(r)}
    <br>
    <button class="btn chico" data-editar-reactivacion="${r.id}" data-alumno-reactivacion="${r.alumno_id}">Editar ficha</button>
    <button class="btn chico liso" data-visto-reactivacion="${r.id}">✓ Visto</button>
  </li>`;
}
async function resolverReactivacion(r) {
  if (!r.visto) {
    await S.sb.from('reactivaciones_alumno').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', r.id);
  } else {
    await marcarDescartado('reactivacion', r.id);
  }
}
function activarBotonesReactivaciones() {
  document.querySelectorAll('[data-visto-reactivacion]').forEach(b => b.onclick = async () => {
    await S.sb.from('reactivaciones_alumno').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', b.dataset.vistoReactivacion);
    await cargarReactivaciones();
    cerrarModal();
    if (S.vista === 'inicio') renderInicio();
    avisar('Marcado como visto.');
  });
  document.querySelectorAll('[data-editar-reactivacion]').forEach(b => b.onclick = async () => {
    await S.sb.from('reactivaciones_alumno').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', b.dataset.editarReactivacion);
    await cargarReactivaciones();
    cerrarModal();
    modalAlumno(S.alumnos.find(a => a.id === b.dataset.alumnoReactivacion));
  });
}
function modalReactivacionesSinVer(lista) {
  abrirModal(`
  <h2>Alumnos reactivados por profesores</h2>
  <ul class="detalle-alumnos" id="av-reactivaciones" style="columns:1">
    ${lista.map(filaReactivacion).join('')}
  </ul>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cerrar sin marcar</button>
    <button class="btn primario" id="rv-marcar-vistas">Marcar todas como vistas</button>
  </div>`);
  avisoAbierto = { tipo: 'reactivaciones', ids: lista.map(r => r.id) };
  document.getElementById('m-cancelar').onclick = cerrarAviso;
  document.getElementById('rv-marcar-vistas').onclick = async () => {
    await Promise.all(lista.map(resolverReactivacion));
    await Promise.all([cargarReactivaciones(), cargarAvisosDescartados()]);
    cerrarModal();
    if (S.vista === 'inicio') renderInicio();
    avisar('Reactivaciones marcadas como vistas.');
  };
  activarBotonesReactivaciones();
  activarMarcarVistoAviso();
}

// Alumnos que un profesor (no la admin) ha dado de baja de UNA asignatura:
// la admin puede entrar a revisar el precio (puede que ya no le corresponda
// el descuento por varias asignaturas) o simplemente marcarlo como visto.
function etiquetaBajaAsignatura(b) {
  return `<strong>${e(b.alumnos?.nombre || '')}</strong> — baja de ${e(b.asignaturas?.nombre || '')}
    <br><small>${e(b.profesores?.nombre || '')} · ${fmtFecha(String(b.fecha).slice(0, 10))}</small>`;
}
function filaBajaAsignatura(b) {
  if (b.visto && b.visto_por !== S.profesor.id) {
    return filaAvisoResuelto('baja_asignatura', b.id, etiquetaBajaAsignatura(b), nombreProfesor(b.visto_por));
  }
  return `<li data-item="${b.id}">${etiquetaBajaAsignatura(b)}
    <br>
    <button class="btn chico" data-editar-baja-asig="${b.id}" data-alumno-baja-asig="${b.alumno_id}">Editar ficha</button>
    <button class="btn chico liso" data-visto-baja-asig="${b.id}">✓ Visto</button>
  </li>`;
}
async function resolverBajaAsignatura(b) {
  if (!b.visto) {
    await S.sb.from('bajas_asignatura').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', b.id);
  } else {
    await marcarDescartado('baja_asignatura', b.id);
  }
}
function activarBotonesBajasAsignatura() {
  document.querySelectorAll('[data-visto-baja-asig]').forEach(b => b.onclick = async () => {
    await S.sb.from('bajas_asignatura').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', b.dataset.vistoBajaAsig);
    await cargarBajasAsignatura();
    cerrarModal();
    if (S.vista === 'inicio') renderInicio();
    avisar('Marcado como visto.');
  });
  document.querySelectorAll('[data-editar-baja-asig]').forEach(b => b.onclick = async () => {
    await S.sb.from('bajas_asignatura').update({ visto: true, visto_por: S.profesor.id, visto_en: new Date().toISOString() }).eq('id', b.dataset.editarBajaAsig);
    await cargarBajasAsignatura();
    cerrarModal();
    modalAlumno(S.alumnos.find(a => a.id === b.dataset.alumnoBajaAsig));
  });
}
function modalBajasAsignaturaSinVer(lista) {
  abrirModal(`
  <h2>Bajas de asignatura sin revisar</h2>
  <ul class="detalle-alumnos" id="av-bajas" style="columns:1">
    ${lista.map(filaBajaAsignatura).join('')}
  </ul>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cerrar sin marcar</button>
    <button class="btn primario" id="ba-marcar-vistas">Marcar todas como vistas</button>
  </div>`);
  avisoAbierto = { tipo: 'bajas', ids: lista.map(b => b.id) };
  document.getElementById('m-cancelar').onclick = cerrarAviso;
  document.getElementById('ba-marcar-vistas').onclick = async () => {
    await Promise.all(lista.map(resolverBajaAsignatura));
    await Promise.all([cargarBajasAsignatura(), cargarAvisosDescartados()]);
    cerrarModal();
    if (S.vista === 'inicio') renderInicio();
    avisar('Bajas de asignatura marcadas como vistas.');
  };
  activarBotonesBajasAsignatura();
  activarMarcarVistoAviso();
}

async function exportarAlumnosCsv() {
  const csv = aCsv(alumnosDeLaPestana(), [
    { titulo: 'Nombre', valor: a => a.nombre },
    { titulo: 'Asignaturas', valor: a => (a.matriculas || [])
      .map(m => `${m.asignaturas?.nombre} (${m.tarifa}€/${m.tipo_tarifa})`).join(' | ') },
    { titulo: 'Teléfono', valor: a => a.telefono },
    { titulo: 'Padre/madre/tutor', valor: a => a.tutor_nombre },
    { titulo: 'Estado', valor: a => a.estado },
    { titulo: 'Fecha alta', valor: a => a.fecha_alta },
    { titulo: 'Notas', valor: a => a.notas }
  ]);
  const ruta = await window.api.saveCsv(csv, 'alumnos_curiosamente.csv');
  if (ruta) avisar('CSV guardado en ' + ruta);
}

// ---------------------------------------------------------------- clases (grupos)

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const DIAS_CORTO = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function horaCorta(hora) {
  return String(hora || '').slice(0, 5); // "17:00:00" -> "17:00"
}

function horaFin(hora, duracionMin) {
  const [h, m] = String(hora).split(':').map(Number);
  const total = h * 60 + m + (duracionMin || 60);
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function fechaISO(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Día de la semana (1=lunes … 7=domingo) de una fecha "YYYY-MM-DD". El
// mediodía fijo evita que un cambio de huso horario la haga caer en el día
// de al lado.
function diaSemanaDeFecha(fechaIso) {
  return ((new Date(fechaIso + 'T12:00:00').getDay() + 6) % 7) + 1;
}

function fmtFecha(iso) {
  return String(iso || '').split('-').reverse().join('/');
}

// Próxima fecha (desde hoy) en la que toca esta clase según su horario semanal.
function proximaFechaClase(clase) {
  const dias = new Set((clase.clase_horarios || []).map(h => h.dia_semana));
  const d = new Date();
  for (let i = 0; i < 14; i++) {
    if (dias.has(((d.getDay() + 6) % 7) + 1)) return fechaISO(d);
    d.setDate(d.getDate() + 1);
  }
  return fechaISO(new Date());
}

// Set "claseId|fecha" con las anulaciones, para consultas rápidas al pintar.
function setAnuladas() {
  return new Set(S.excepciones.filter(x => x.tipo === 'anulada').map(x => x.clase_id + '|' + x.fecha));
}

function textoHorarios(clase) {
  const hs = [...(clase.clase_horarios || [])].sort((a, b) =>
    a.dia_semana - b.dia_semana || String(a.hora).localeCompare(String(b.hora)));
  return hs.map(h => `${DIAS_CORTO[h.dia_semana - 1]} ${horaCorta(h.hora)}`).join(' · ') || '—';
}

function clasesFiltradas() {
  return S.clases.filter(c => !S.filtros.profesor || c.profesor_id === S.filtros.profesor);
}

// Colores disponibles para las clases (cada clase elige el suyo). Con muchas
// clases creadas, 10 se quedaban cortos y se repetían demasiado — ampliado
// a un abanico más grande de tonos para que se puedan distinguir bien.
const COLORES_CLASE = ['#F28C28', '#3D7DC8', '#2E9E5B', '#8E5BBF', '#C8506A',
  '#C2A61B', '#2E9E9E', '#D96C3C', '#5B6ABF', '#4E9E2E',
  '#B0479A', '#1F8A9E', '#A64B2A', '#6B8E23', '#C0392B',
  '#2C6E8C', '#8E6BC8', '#3E9E7A', '#B87333', '#5C6BC0',
  '#9E3E6B', '#4A9E9E', '#8A9E2E', '#9E6B2E', '#6E4E9E'];

// Cuántos alumnos van a la sesión con más gente de la clase: el aforo es por
// sesión, y quien solo va algunos días no ocupa plaza los demás.
function maxAlumnosPorDia(clase) {
  const dias = diasDeClase(clase?.clase_horarios);
  return dias.length ? Math.max(...dias.map(d => apuntadosEnDia(clase, d).length)) : (clase?.clase_alumnos || []).length;
}

// Una clase puede tener varias asignaturas (ej. un alumno suelto entre medio
// de dos niveles: "Inglés B2" + "Inglés B1" en el mismo grupo).
function idsAsignaturasClase(clase) {
  return (clase?.clase_asignaturas || []).map(x => x.asignaturas?.id ?? x.asignatura_id).filter(id => id != null);
}
function nombresAsignaturasClase(clase) {
  return (clase?.clase_asignaturas || []).map(x => x.asignaturas?.nombre).filter(Boolean).join(' + ');
}

// Color de una clase: el elegido por el usuario o, si no, uno fijo según su
// primera asignatura.
function colorClase(clase) {
  const primeraAsig = idsAsignaturasClase(clase)[0];
  const borde = clase?.color || COLORES_CLASE[(Number(primeraAsig) || 0) % COLORES_CLASE.length];
  return { borde, fondo: borde + '22' }; // fondo = mismo color con transparencia suave
}

function renderClases() {
  const esAdmin = S.profesor?.es_admin;
  const lista = clasesFiltradas();
  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    ${esAdmin ? `<select id="fc-prof">
      <option value="">Todos los profesores</option>
      ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === S.filtros.profesor ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
    </select>` : ''}
    <span class="flex1"></span>
    <button class="btn primario" id="btn-nueva-clase">+ Nueva clase</button>
  </div>
  ${lista.length === 0 ? `<div class="vacio">Todavía no hay clases.<br>
    <small>Crea un grupo con “+ Nueva clase”: elige los alumnos apuntados y sus días y horas.</small></div>` : `
  <div class="clases-grid">
    ${lista.map(c => {
      const n = (c.clase_alumnos || []).length;
      const cap = c.capacidad || 6;
      const maxDia = maxAlumnosPorDia(c);
      const col = colorClase(c);
      return `<div class="clase-tile" data-abrir-clase="${c.id}"
        style="background:${col.fondo}; border-top-color:${col.borde}">
        <div class="tile-nombre">${e(c.nombre)}</div>
        <div class="tile-asig">${e(nombresAsignaturasClase(c))}</div>
        <div class="tile-horario">${e(textoHorarios(c))}</div>
        <div class="tile-pie">${maxDia < n ? `${n} apuntados · máx. ${maxDia}/${cap} por día` : `${n}/${cap} alumnos`}${maxDia >= cap ? ' · lleno' : ''}${esAdmin ? ' · ' + e(c.profesores?.nombre || '') : ''}</div>
      </div>`;
    }).join('')}
  </div>`}`;

  const fc = document.getElementById('fc-prof');
  if (fc) fc.onchange = (ev) => { S.filtros.profesor = ev.target.value; renderClases(); };
  document.getElementById('btn-nueva-clase').onclick = () => modalClase(null);
  document.querySelectorAll('[data-abrir-clase]').forEach(t =>
    t.onclick = () => modalDetalleClase(S.clases.find(c => c.id === t.dataset.abrirClase)));
}

// Ficha de la clase en modo consulta: nombre, horario y alumnos.
// El lápiz ✏️ abre el editor; "Anular clase" gestiona los días sin clase.
function modalDetalleClase(clase, fechaCtx) {
  const color = colorClase(clase);
  const hs = [...(clase.clase_horarios || [])].sort((a, b) =>
    a.dia_semana - b.dia_semana || String(a.hora).localeCompare(String(b.hora)));
  const alumnos = (clase.clase_alumnos || [])
    .map(ca => S.alumnos.find(a => a.id === ca.alumno_id))
    .filter(Boolean)
    .sort(compararAlumnosPorApellido);
  const hoyIso = fechaISO(new Date());
  const proximasExc = S.excepciones.filter(x => x.clase_id === clase.id && x.fecha >= hoyIso);
  const anulaciones = proximasExc.filter(x => x.tipo === 'anulada');
  const alternativas = proximasExc.filter(x => x.tipo === 'extra');

  abrirModal(`
  <div class="detalle-cabecera" style="border-left: 5px solid ${color.borde}">
    <div>
      <h2>${e(clase.nombre)}</h2>
      <p class="ayuda">${e(nombresAsignaturasClase(clase))}${S.profesor?.es_admin ? ' · ' + e(clase.profesores?.nombre || '') : ''}</p>
    </div>
    <button class="btn btn-lapiz" id="d-editar" title="Editar la clase">✏️</button>
  </div>
  ${clase.notas ? `<p class="ayuda">${e(clase.notas)}</p>` : ''}
  <h3 class="seccion">Horario</h3>
  ${hs.length === 0 ? '<p class="ayuda">Sin horario asignado.</p>' : `
  <div class="detalle-horarios">
    ${hs.map(h => `<span class="horario-pastilla" style="background:${color.fondo}; border-color:${color.borde}">
      ${DIAS[h.dia_semana - 1]} · ${horaCorta(h.hora)}–${horaFin(h.hora, h.duracion_min)}</span>`).join('')}
  </div>`}
  ${anulaciones.length ? `
  <h3 class="seccion">Anulaciones próximas</h3>
  <div class="detalle-horarios">
    ${anulaciones.map(x => `<span class="horario-pastilla anulada-pastilla">
      ${fmtFecha(x.fecha)}${x.motivo ? ' · ' + e(x.motivo) : ''}
      <button class="quitar-exc" data-quitar-exc="${x.id}" title="Quitar la anulación">✕</button></span>`).join('')}
  </div>` : ''}
  ${alternativas.length ? `
  <h3 class="seccion">Clases alternativas próximas</h3>
  <div class="detalle-horarios">
    ${alternativas.map(x => `<span class="horario-pastilla" style="background:${color.fondo}; border-color:${color.borde}">
      ${fmtFecha(x.fecha)} · ${horaCorta(x.hora)}${x.nombre ? ' · ' + e(x.nombre) : ''}
      <button class="quitar-exc" data-quitar-exc="${x.id}" title="Eliminar la clase alternativa">✕</button></span>`).join('')}
  </div>` : ''}
  <h3 class="seccion" id="dc-titulo-alumnos">Alumnos (${alumnos.length}/${clase.capacidad || 6})${maxAlumnosPorDia(clase) >= (clase.capacidad || 6) ? ' — grupo lleno' : ''}</h3>
  ${alumnos.length === 0 ? '<p class="ayuda">Todavía no hay alumnos apuntados.</p>' : `
  ${diasDeClase(clase.clase_horarios).length > 1 ? `<p class="ayuda dias-ayuda">📅 <strong>Días que va cada alumno:</strong>
    <span class="dia-pill va">✓ Lun</span> los que va · <span class="dia-pill no-va">✕ Mié</span> el que <strong>NO</strong> va.
    Toca un día para marcar que ese alumno <strong>no va</strong> ese día; tócalo otra vez para deshacerlo.</p>` : ''}
  <p class="ayuda">Elige el día de esa clase y marca a quien haya faltado — se guarda al momento en "Faltas alumnos" de Inicio.</p>
  <div class="asistencia-barra">
    <label>Día<input type="date" id="dc-fecha" value="${e(fechaCtx || hoyIso)}"></label>
    <label>Hora<span id="dc-hora-cont"></span></label>
  </div>
  <ul class="lista-pagos" id="dc-lista-alumnos"></ul>`}
  <div class="pie-modal">
    <button class="btn liso peligro" id="d-anular">Anular clase…</button>
    <span class="flex1"></span>
    <button class="btn liso" id="m-cancelar">Cerrar</button>
  </div>`);

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('d-editar').onclick = () => {
    cerrarModal();
    modalClase(clase);
  };
  document.getElementById('d-anular').onclick = () => modalAnularClase(clase, fechaCtx);
  document.querySelectorAll('[data-quitar-exc]').forEach(b => b.onclick = async (ev) => {
    ev.stopPropagation();
    await S.sb.from('clase_excepciones').delete().eq('id', b.dataset.quitarExc);
    await cargarClases();
    modalDetalleClase(S.clases.find(c => c.id === clase.id), fechaCtx);
    avisar('Excepción eliminada.');
  });

  if (alumnos.length) pintarPaseDeLista(clase, alumnos, hs);
}

// "Pasar lista" dentro de modalDetalleClase: por cada día elegido, la hora se
// ofrece entre los tramos de horario de ESE día de la semana (normalmente
// solo hay uno); si ese día no tiene ninguno (horario cambiado después, o
// solo por hacer una recuperación puntual), se ofrecen todos los tramos de
// la clase igualmente, para no dejar sin poder marcar nada.
function pintarPaseDeLista(clase, alumnos, hs) {
  const $fecha = document.getElementById('dc-fecha');
  const $horaCont = document.getElementById('dc-hora-cont');
  const $lista = document.getElementById('dc-lista-alumnos');
  let horaSel = null;

  const pintarHora = () => {
    const candidatos = hs.filter(h => h.dia_semana === diaSemanaDeFecha($fecha.value));
    const opciones = candidatos.length ? candidatos : hs;
    if (!opciones.some(h => horaCorta(h.hora) === horaSel)) horaSel = horaCorta(opciones[0].hora);
    $horaCont.innerHTML = opciones.length === 1
      ? `<strong>${horaCorta(opciones[0].hora)}</strong>`
      : `<select id="dc-hora">${opciones.map(h => `<option value="${horaCorta(h.hora)}" ${horaCorta(h.hora) === horaSel ? 'selected' : ''}>${horaCorta(h.hora)}</option>`).join('')}</select>`;
    const $sel = document.getElementById('dc-hora');
    if ($sel) $sel.onchange = () => { horaSel = $sel.value; pintarLista(); };
  };

  const diasClase = diasDeClase(hs);
  const caDe = (id) => (clase.clase_alumnos || []).find(ca => ca.alumno_id === id);

  const pintarLista = () => {
    const fecha = $fecha.value;
    // Si ese día de la semana no tiene clase (una recuperación suelta) vienen todos;
    // si lo tiene, no vienen los que tienen ese día tachado.
    const dia = diaSemanaDeFecha(fecha);
    const hayClaseEseDia = hs.some(h => h.dia_semana === dia);
    $lista.innerHTML = alumnos.map(a => {
      const ca = caDe(a.id);
      const viene = !hayClaseEseDia || asisteEnDia(ca, dia);
      const falta = S.faltas.find(f => f.alumno_id === a.id && f.clase_id === clase.id
        && f.fecha === fecha && horaCorta(f.hora) === horaSel);
      const pastillas = diasClase.length > 1 ? `<span class="dias-va">${diasClase.map(d => {
        const va = asisteEnDia(ca, d);
        const nombreDia = DIAS[d - 1].toLowerCase();
        return `<button type="button" class="dia-pill ${va ? 'va' : 'no-va'}" data-dia-alumno="${a.id}|${d}"
          title="${va ? `Va el ${nombreDia}. Toca para marcar que NO va ese día.` : `NO va el ${nombreDia}. Toca para volver a apuntarlo.`}">${va ? '✓' : '✕'} ${DIAS_CORTO[d - 1]}</button>`;
      }).join('')}</span>` : '';
      return `<li class="fila-pago ${viene ? '' : 'no-viene'}" data-alumno="${a.id}">
        <span class="flex1 nombre-alumno">${e(a.nombre)}${a.telefono ? ` · <small>${e(a.telefono)}</small>` : ''}</span>
        ${pastillas}
        ${!viene
          ? '<span class="chip baja">No viene este día</span>'
          : falta
            ? `<span class="chip falta-si">❌ Faltó</span><button class="btn chico liso" data-quitar-falta="${falta.id}">Deshacer</button>`
            : `<button class="btn chico liso falta-marcar" data-marcar-falta="${a.id}">Falta de asistencia</button>`}
      </li>`;
    }).join('');
    document.querySelectorAll('[data-dia-alumno]').forEach(b => b.onclick = async () => {
      const [alumnoId, diaTxt] = b.dataset.diaAlumno.split('|');
      const ca = caDe(alumnoId);
      const r = alternarDia(ca?.dias_semana, diasClase, Number(diaTxt));
      if (r.error) return avisar('Tiene que ir al menos a un día. Si ya no viene a ninguno, quítalo de la clase (✏️).', true);
      b.disabled = true;
      const { error } = await S.sb.from('clase_alumnos').update({ dias_semana: r.dias })
        .eq('clase_id', clase.id).eq('alumno_id', alumnoId);
      if (error) {
        b.disabled = false;
        return avisar(error.message.startsWith('Conflicto de horario') ? '⚠ ' + error.message : 'Error: ' + error.message, true);
      }
      if (ca) ca.dias_semana = r.dias; // se ve al momento; abajo se recarga todo
      pintarLista();
      const cap = clase.capacidad || 6;
      const titulo = document.getElementById('dc-titulo-alumnos');
      if (titulo) titulo.textContent = `Alumnos (${alumnos.length}/${cap})${maxAlumnosPorDia(clase) >= cap ? ' — grupo lleno' : ''}`;
      await cargarClases();
      if (S.vista === 'horario') renderHorario();
      if (S.vista === 'clases') renderClases();
    });
    document.querySelectorAll('[data-marcar-falta]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      const { error } = await S.sb.from('faltas_alumnos').insert({
        alumno_id: b.dataset.marcarFalta, clase_id: clase.id, profesor_id: clase.profesor_id,
        fecha, hora: horaSel, creado_por: S.profesor.id
      });
      if (error) { b.disabled = false; return avisar('Error: ' + error.message, true); }
      await cargarFaltas();
      pintarLista();
      if (S.vista === 'inicio') renderInicio();
      avisar('Falta registrada.');
    });
    document.querySelectorAll('[data-quitar-falta]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      const { error } = await S.sb.from('faltas_alumnos').delete().eq('id', b.dataset.quitarFalta);
      if (error) { b.disabled = false; return avisar('Error: ' + error.message, true); }
      await cargarFaltas();
      pintarLista();
      if (S.vista === 'inicio') renderInicio();
      avisar('Falta quitada.');
    });
  };

  $fecha.onchange = () => { pintarHora(); pintarLista(); };
  pintarHora();
  pintarLista();
}

// Ventana de confirmación para anular la clase de un día concreto.
function modalAnularClase(clase, fechaDefault) {
  abrirModal(`
  <h2>Anular clase — ${e(clase.nombre)}</h2>
  <p class="ayuda">La clase de ese día aparecerá como <strong>ANULADA</strong> en el horario y el calendario.
  El horario semanal de siempre no cambia; solo se anula ese día concreto.</p>
  <div class="grid2">
    <label>Día a anular<input id="an-fecha" type="date" value="${e(fechaDefault || proximaFechaClase(clase))}"></label>
    <label>Motivo (opcional)<input id="an-motivo" placeholder="ej. fiesta, asuntos propios…"></label>
  </div>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">No, volver</button>
    <button class="btn peligro-solido" id="an-confirmar">Sí, anular la clase</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  document.getElementById('m-cancelar').onclick = () => modalDetalleClase(clase);
  document.getElementById('an-confirmar').onclick = async () => {
    const fecha = document.getElementById('an-fecha').value;
    if (!fecha) {
      document.getElementById('m-msg').textContent = 'Elige el día a anular.';
      return;
    }
    const yaAnulada = S.excepciones.some(x => x.clase_id === clase.id && x.fecha === fecha && x.tipo === 'anulada');
    if (yaAnulada) {
      document.getElementById('m-msg').textContent = 'Ese día ya está anulado.';
      return;
    }
    const { error } = await S.sb.from('clase_excepciones').insert({
      clase_id: clase.id,
      fecha,
      tipo: 'anulada',
      motivo: document.getElementById('an-motivo').value.trim() || null
    });
    if (error) {
      document.getElementById('m-msg').textContent = 'Error: ' + error.message;
      return;
    }
    cerrarModal();
    await cargarClases();
    if (S.vista === 'horario') renderHorario();
    if (S.vista === 'clases') renderClases();
    avisar(`Clase anulada el ${fmtFecha(fecha)}.`);
  };
}

// Ficha de una clase alternativa concreta, con botón para eliminarla.
function modalDetalleAlternativa(exc) {
  if (!exc) return;
  const clase = S.clases.find(c => c.id === exc.clase_id);
  const color = colorClase(clase || {});
  abrirModal(`
  <div class="detalle-cabecera" style="border-left: 5px solid ${color.borde}">
    <div>
      <h2>★ ${e(exc.nombre || clase?.nombre || 'Clase alternativa')}</h2>
      <p class="ayuda">Clase alternativa de <strong>${e(clase?.nombre || '')}</strong></p>
    </div>
  </div>
  <div class="detalle-horarios" style="margin-top:10px">
    <span class="horario-pastilla" style="background:${color.fondo}; border-color:${color.borde}">
      ${e(fmtFecha(exc.fecha))} · ${horaCorta(exc.hora)}–${horaFin(exc.hora, exc.duracion_min)}</span>
  </div>
  <div class="pie-modal">
    <button class="btn peligro-solido" id="alt-eliminar">Eliminar clase alternativa</button>
    <span class="flex1"></span>
    <button class="btn" id="alt-ver-clase">Ver la clase</button>
    <button class="btn liso" id="m-cancelar">Cerrar</button>
  </div>`);

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('alt-ver-clase').onclick = () => {
    cerrarModal();
    if (clase) modalDetalleClase(clase, exc.fecha);
  };
  document.getElementById('alt-eliminar').onclick = async () => {
    if (!(await confirmarAccion(`¿Eliminar la clase alternativa del ${fmtFecha(exc.fecha)} a las ${horaCorta(exc.hora)}?`))) return;
    await S.sb.from('clase_excepciones').delete().eq('id', exc.id);
    cerrarModal();
    await cargarClases();
    if (S.vista === 'horario') renderHorario();
    avisar('Clase alternativa eliminada.');
  };
}

// Añadir una sesión con horario alternativo en una fecha concreta.
function modalClaseAlternativa(fechaDefault) {
  const clases = clasesFiltradas();
  if (!clases.length) return avisar('Primero crea alguna clase.', true);
  abrirModal(`
  <h2>Clase con horario alternativo</h2>
  <p class="ayuda">Añade una sesión suelta en el día y hora que quieras (un cambio de horario,
  una recuperación…). Aparecerá en el horario y el calendario como <strong>alternativa</strong>.</p>
  <div class="grid2">
    <label>Clase<select id="al-clase">
      ${clases.map(c => `<option value="${c.id}">${e(c.nombre)}</option>`).join('')}
    </select></label>
    <label>Nombre para identificarla<input id="al-nombre"></label>
    <label>Día<input id="al-fecha" type="date" value="${e(fechaDefault || fechaISO(new Date()))}"></label>
    <label>Hora<input id="al-hora" type="time" value="17:00"></label>
    <label>Duración<select id="al-dur">
      ${[30, 45, 60, 90, 120].map(m => `<option value="${m}" ${m === 60 ? 'selected' : ''}>${m} min</option>`).join('')}
    </select></label>
  </div>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="al-guardar">Añadir al calendario</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  const $clase = document.getElementById('al-clase');
  const $nombre = document.getElementById('al-nombre');
  const ponerNombre = () => {
    const c = clases.find(x => x.id === $clase.value);
    $nombre.value = `${c?.nombre || ''} (cambio de horario)`;
  };
  $clase.onchange = ponerNombre;
  ponerNombre();

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('al-guardar').onclick = async () => {
    const fecha = document.getElementById('al-fecha').value;
    const hora = document.getElementById('al-hora').value;
    if (!fecha || !hora) {
      document.getElementById('m-msg').textContent = 'Día y hora son obligatorios.';
      return;
    }
    // A propósito NO se comprueba el horario de trabajo del profesor: una sesión
    // alternativa (recuperación, cambio puntual...) puede ir fuera de él. Solo
    // las clases normales (modalClase) tienen que caer dentro.
    const { error } = await S.sb.from('clase_excepciones').insert({
      clase_id: $clase.value,
      fecha,
      tipo: 'extra',
      hora,
      duracion_min: Number(document.getElementById('al-dur').value),
      nombre: $nombre.value.trim() || null
    });
    if (error) {
      document.getElementById('m-msg').textContent = 'Error: ' + error.message;
      return;
    }
    cerrarModal();
    await cargarClases();
    renderHorario();
    avisar(`Clase alternativa añadida el ${fmtFecha(fecha)} a las ${hora}.`);
  };
}

function modalClase(clase) {
  const esAdmin = S.profesor?.es_admin;
  const c = clase || {};
  // Horarios y alumnos se editan en local y se guardan al final.
  const hs = (c.clase_horarios || []).map(h => ({
    dia_semana: h.dia_semana, hora: horaCorta(h.hora), duracion_min: h.duracion_min
  }));
  if (!hs.length) hs.push({ dia_semana: 1, hora: '17:00', duracion_min: 60 });
  const marcados = new Set((c.clase_alumnos || []).map(ca => ca.alumno_id));
  // Los días a los que va cada alumno (solo algunos de los de la clase) se
  // cambian desde la ficha de la clase, no aquí; pero al guardar aquí se
  // reescriben todos los apuntados, así que se conservan tal cual estaban.
  const diasPorAlumno = new Map((c.clase_alumnos || [])
    .filter(ca => ca.dias_semana?.length).map(ca => [ca.alumno_id, new Set(ca.dias_semana)]));
  const diasDeLaClase = () => diasDeClase(hs);
  // Normalmente una sola asignatura; puede haber varias si el grupo mezcla
  // niveles (ej. un alumno suelto que da Inglés B1 mientras el resto da B2).
  const asigs = idsAsignaturasClase(c).length
    ? [...idsAsignaturasClase(c)]
    : [asignaturasDeProfesor(c.profesor_id || S.profesor.id)[0]?.id ?? null];

  abrirModal(`
  <h2>${clase ? 'Editar clase' : 'Nueva clase'}</h2>
  <div class="grid2">
    <label>Nombre del grupo *<input id="c-nombre" value="${e(c.nombre || '')}" placeholder="ej. B1 tardes"></label>
    ${esAdmin ? `<label>Profesor<select id="c-prof">
      ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === (c.profesor_id || S.profesor.id) ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
    </select></label>` : ''}
    <label>Aforo (máx. alumnos)<select id="c-aforo">
      ${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option value="${n}" ${(c.capacidad || 6) === n ? 'selected' : ''}>${n}</option>`).join('')}
    </select></label>
    <label>Notas<input id="c-notas" value="${e(c.notas || '')}"></label>
  </div>
  <h3 class="seccion">Asignatura(s) *</h3>
  <p class="ayuda">Normalmente una sola; añade otra si el grupo mezcla niveles (ej. un alumno suelto que da Inglés B1 mientras el resto da B2).</p>
  <div id="c-asignaturas"></div>
  <button class="btn chico" id="c-add-asig">+ Añadir asignatura</button>
  <p class="ayuda">Cuando el grupo llegue a su aforo, esa hora deja de salir como "hueco libre" en el horario.</p>
  <h3 class="seccion">Color de la clase</h3>
  <p class="ayuda">Elige uno rápido de la paleta, o "Personalizado…" para cualquier color.</p>
  <div class="colores" id="c-colores">
    ${COLORES_CLASE.map(col => `<button type="button" class="color-swatch ${c.color === col ? 'elegido' : ''}"
      data-color="${col}" style="background:${col}" title="${col}"></button>`).join('')}
    <label class="color-swatch color-personalizado" id="c-color-personalizado-etq" title="Personalizado…">
      🎨<input type="color" id="c-color-personalizado" value="${e(c.color || '#F28C28')}">
    </label>
  </div>
  <h3 class="seccion">Días y horas</h3>
  <div id="c-horarios"></div>
  <button class="btn chico" id="c-add-horario">+ Añadir día</button>
  <h3 class="seccion">Alumnos apuntados</h3>
  <input id="c-buscar-alumno" placeholder="Buscar por nombre…" style="margin-bottom:8px">
  <div id="c-alumnos" class="lista-alumnos"></div>
  <div class="pie-modal">
    ${clase ? '<button class="btn liso peligro" id="c-borrar">Borrar clase</button>' : ''}
    <span class="flex1"></span>
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="c-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  const btnBorrar = document.getElementById('c-borrar');
  if (btnBorrar) btnBorrar.onclick = async () => {
    if (!(await confirmarAccion(`¿Borrar la clase "${clase.nombre}"? Los alumnos no se borran, solo el grupo.`))) return;
    const { error } = await S.sb.from('clases').delete().eq('id', clase.id);
    if (error) return avisar('Error al borrar: ' + error.message, true);
    cerrarModal();
    await cargarClases();
    renderClases();
    avisar('Clase borrada.');
  };

  const profesorActual = () => (esAdmin ? document.getElementById('c-prof').value : S.profesor.id);

  let colorSel = c.color || null;
  document.querySelectorAll('.color-swatch[data-color]').forEach(sw => sw.onclick = () => {
    colorSel = sw.dataset.color;
    document.querySelectorAll('.color-swatch[data-color]').forEach(x => x.classList.toggle('elegido', x === sw));
    document.getElementById('c-color-personalizado').value = colorSel;
  });
  document.getElementById('c-color-personalizado').oninput = (ev) => {
    colorSel = ev.target.value;
    // El personalizado no "es" ninguno de los botones de la paleta: se
    // desmarcan todos para que quede claro cuál manda de verdad.
    document.querySelectorAll('.color-swatch[data-color]').forEach(x => x.classList.remove('elegido'));
  };

  // Un día/hora que la clase YA tenía guardado no se vuelve a exigir dentro del
  // horario de trabajo (si no, no se podría ni apuntar a un alumno en una clase
  // antigua que quedó fuera): solo lo que se crea o se cambia ahora.
  const originales = new Set((c.clase_horarios || []).map(h => `${h.dia_semana}|${horaCorta(h.hora)}|${h.duracion_min}`));
  const yaExistia = (h, pid) => Boolean(clase) && pid === clase.profesor_id
    && originales.has(`${h.dia_semana}|${h.hora}|${h.duracion_min}`);
  const motivoFila = (h, pid) => (!h.hora || yaExistia(h, pid)) ? null
    : motivoFueraDeHorario(pid, h.dia_semana, h.hora, h.duracion_min);

  // Aviso en vivo bajo cada fila que caiga fuera del horario de trabajo del
  // profesor elegido (al guardar se bloquea igual; esto lo enseña antes).
  const pintarAvisosHorario = () => {
    const pid = profesorActual();
    document.querySelectorAll('#c-horarios [data-h-aviso]').forEach(el => {
      const motivo = motivoFila(hs[Number(el.dataset.hAviso)], pid);
      el.textContent = motivo ? '⚠ ' + motivo : '';
    });
  };

  const pintarHorarios = () => {
    document.getElementById('c-horarios').innerHTML = hs.map((h, i) => `
      <div>
        <div class="fila-horario">
          <select data-h-dia="${i}">
            ${DIAS.map((d, j) => `<option value="${j + 1}" ${h.dia_semana === j + 1 ? 'selected' : ''}>${d}</option>`).join('')}
          </select>
          <input type="time" data-h-hora="${i}" value="${e(h.hora)}">
          <select data-h-dur="${i}">
            ${[30, 45, 60, 90, 120].map(m => `<option value="${m}" ${h.duracion_min === m ? 'selected' : ''}>${m} min</option>`).join('')}
          </select>
          <button class="btn chico liso" data-h-quitar="${i}" ${hs.length === 1 ? 'disabled' : ''}>✕</button>
        </div>
        <small class="aviso-fuera" data-h-aviso="${i}"></small>
      </div>`).join('');
    const cont = document.getElementById('c-horarios');
    cont.querySelectorAll('[data-h-dia]').forEach(s => s.onchange = () => { hs[Number(s.dataset.hDia)].dia_semana = Number(s.value); pintarAvisosHorario(); });
    cont.querySelectorAll('[data-h-hora]').forEach(s => s.onchange = () => { hs[Number(s.dataset.hHora)].hora = s.value; pintarAvisosHorario(); });
    cont.querySelectorAll('[data-h-dur]').forEach(s => s.onchange = () => { hs[Number(s.dataset.hDur)].duracion_min = Number(s.value); pintarAvisosHorario(); });
    cont.querySelectorAll('[data-h-quitar]').forEach(b => b.onclick = () => { hs.splice(Number(b.dataset.hQuitar), 1); pintarHorarios(); });
    pintarAvisosHorario();
  };

  // El aforo tope solo se aplica al CREAR (clase == null): si es una clase ya
  // existente, el profesor la edita y mete a quien haga falta sin límite.
  const aforoActual = () => Number(document.getElementById('c-aforo').value) || 1;
  const pintarAlumnos = () => {
    const pid = profesorActual();
    const termino = (document.getElementById('c-buscar-alumno')?.value || '').trim().toLowerCase();
    const candidatos = S.alumnos.filter(a => a.estado === 'activo' && matriculasDeProfesor(a, pid).length > 0
      && (!termino || a.nombre.toLowerCase().includes(termino)));
    document.getElementById('c-alumnos').innerHTML = candidatos.length === 0
      ? `<p class="ayuda">${termino ? 'Ningún alumno coincide con la búsqueda.' : 'Este profesor no tiene alumnos activos en sus asignaturas todavía.'}</p>`
      : candidatos.map(a => `
        <label class="mes"><input type="checkbox" data-c-alumno="${a.id}" ${marcados.has(a.id) ? 'checked' : ''}>
        ${e(a.nombre)} <small>· ${e(matriculasDeProfesor(a, pid).map(m => m.asignaturas?.nombre).join(', '))}</small></label>`).join('');
    document.querySelectorAll('[data-c-alumno]').forEach(ch => ch.onchange = () => {
      if (ch.checked) {
        if (!clase && marcados.size >= aforoActual()) {
          ch.checked = false;
          avisar(`El aforo es de ${aforoActual()}. Sube el aforo si necesitas apuntar a más.`, true);
          return;
        }
        marcados.add(ch.dataset.cAlumno);
      } else {
        marcados.delete(ch.dataset.cAlumno);
      }
    });
  };

  const pintarAsignaturas = () => {
    const pid = profesorActual();
    document.getElementById('c-asignaturas').innerHTML = asigs.map((asigId, i) => `
      <div class="fila-horario">
        <select data-a-asig="${i}">${opcionesAsignaturas(pid, asigId)}</select>
        <button class="btn chico liso" data-a-quitar="${i}" ${asigs.length === 1 ? 'disabled' : ''} title="Quitar esta asignatura">✕</button>
      </div>`).join('');
    const cont = document.getElementById('c-asignaturas');
    cont.querySelectorAll('[data-a-asig]').forEach(s => s.onchange = () => { asigs[Number(s.dataset.aAsig)] = Number(s.value); });
    cont.querySelectorAll('[data-a-quitar]').forEach(b => b.onclick = () => { asigs.splice(Number(b.dataset.aQuitar), 1); pintarAsignaturas(); });
  };

  pintarHorarios();
  pintarAsignaturas();
  pintarAlumnos();
  document.getElementById('c-buscar-alumno').oninput = pintarAlumnos;
  document.getElementById('c-add-asig').onclick = () => {
    const pid = profesorActual();
    const disponibles = (S.profesor?.es_admin && !pid ? S.asignaturas : asignaturasDeProfesor(pid)).map(x => x.id);
    asigs.push(disponibles.find(id => !asigs.includes(id)) ?? disponibles[0] ?? null);
    pintarAsignaturas();
  };
  const selProf = document.getElementById('c-prof');
  if (selProf) selProf.onchange = () => {
    marcados.clear();
    diasPorAlumno.clear();
    pintarAlumnos();
    asigs.length = 0;
    asigs.push(asignaturasDeProfesor(selProf.value)[0]?.id ?? null);
    pintarAsignaturas();
    pintarAvisosHorario(); // el horario de trabajo es el del profesor recién elegido
  };

  document.getElementById('c-add-horario').onclick = () => {
    hs.push({ dia_semana: 1, hora: '17:00', duracion_min: 60 });
    pintarHorarios();
  };
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('c-guardar').onclick = async () => {
    const nombre = document.getElementById('c-nombre').value.trim();
    if (!nombre) {
      document.getElementById('m-msg').textContent = 'El nombre del grupo es obligatorio.';
      return;
    }
    const pidClase = profesorActual();
    if (hs.some(h => !h.hora)) {
      document.getElementById('m-msg').textContent = 'Pon la hora de cada día.';
      return;
    }
    // No se deja crear (ni mover) una clase fuera del horario de trabajo del profesor.
    const filaFuera = hs.find(h => motivoFila(h, pidClase));
    if (filaFuera) {
      document.getElementById('m-msg').textContent = `⚠ ${motivoFila(filaFuera, pidClase)}. `
        + 'Elige otra hora, u otro profesor, o ajusta el horario en Ajustes → Horario de trabajo.';
      return;
    }
    if (asigs.some(id => !id)) {
      document.getElementById('m-msg').textContent = 'Elige la asignatura en cada fila.';
      return;
    }
    if (new Set(asigs).size !== asigs.length) {
      document.getElementById('m-msg').textContent = 'No repitas la misma asignatura en el mismo grupo.';
      return;
    }
    const fila = {
      nombre,
      profesor_id: pidClase,
      color: colorSel,
      capacidad: Number(document.getElementById('c-aforo').value),
      notas: document.getElementById('c-notas').value.trim() || null
    };
    let claseId = clase?.id;
    let error;
    if (clase) ({ error } = await S.sb.from('clases').update(fila).eq('id', clase.id));
    else {
      const res = await S.sb.from('clases').insert(fila).select('id').single();
      error = res.error;
      claseId = res.data?.id;
    }
    if (error) {
      document.getElementById('m-msg').textContent = 'Error al guardar: ' + error.message;
      return;
    }
    // Reemplaza horarios y alumnos por lo que hay en el modal. Si la base de
    // datos detecta un choque de horario del mismo alumno con otra clase
    // (de cualquier profesor), rechaza el guardado y se muestra el motivo.
    const mostrarError = (err) => {
      document.getElementById('m-msg').textContent =
        err.message.startsWith('Conflicto de horario') ? '⚠ ' + err.message : 'Error al guardar: ' + err.message;
    };
    await S.sb.from('clase_asignaturas').delete().eq('clase_id', claseId);
    const { error: eas } = await S.sb.from('clase_asignaturas').insert(asigs.map(id => ({ clase_id: claseId, asignatura_id: id })));
    if (eas) return mostrarError(eas);
    await S.sb.from('clase_horarios').delete().eq('clase_id', claseId);
    if (hs.length) {
      const { error: eh } = await S.sb.from('clase_horarios').insert(hs.map(h => ({ ...h, clase_id: claseId })));
      if (eh) return mostrarError(eh);
    }
    await S.sb.from('clase_alumnos').delete().eq('clase_id', claseId);
    if (marcados.size) {
      const diasClase = diasDeLaClase();
      const { error: ea } = await S.sb.from('clase_alumnos').insert([...marcados].map(id => ({
        clase_id: claseId, alumno_id: id, dias_semana: normalizarDias(diasPorAlumno.get(id), diasClase)
      })));
      if (ea) return mostrarError(ea);
    }
    cerrarModal();
    await cargarClases();
    renderClases();
    avisar(clase ? 'Clase actualizada.' : 'Clase creada.');
  };
}

// ---------------------------------------------------------------- horario semanal

function renderHorario() {
  const esAdmin = S.profesor?.es_admin;
  const clases = clasesFiltradas();
  const modo = S.horarioModo || 'semana';
  if (!S.mesVisto) {
    const hoy = new Date();
    S.mesVisto = { anio: hoy.getFullYear(), mes: hoy.getMonth() };
  }

  const sesiones = [];
  for (const c of clases) {
    for (const h of c.clase_horarios || []) sesiones.push({ ...h, clase: c });
  }

  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <div class="segmentos">
      <button class="seg ${modo === 'semana' ? 'activo' : ''}" data-modo="semana">Semana</button>
      <button class="seg ${modo === 'mes' ? 'activo' : ''}" data-modo="mes">Mes</button>
      <button class="seg ${modo === 'huecos' ? 'activo' : ''}" data-modo="huecos">Huecos libres</button>
    </div>
    ${modo === 'mes' ? `
    <div class="mes-nav">
      <button class="btn chico liso" id="mes-ant">‹</button>
      <strong>${MESES[S.mesVisto.mes]} ${S.mesVisto.anio}</strong>
      <button class="btn chico liso" id="mes-sig">›</button>
    </div>` : ''}
    ${(() => {
      if (modo !== 'huecos') return '';
      const idObjetivo = esAdmin ? S.filtros.profesor : S.profesor.id;
      const tramos = idObjetivo ? S.profesorHorario.filter(h => h.profesor_id === idObjetivo) : [];
      if (idObjetivo && !tramos.length) return `
      <label class="inline">Desde <input type="time" id="hu-desde" value="${e(S.huecosDesde || '16:00')}"></label>
      <label class="inline">hasta <input type="time" id="hu-hasta" value="${e(S.huecosHasta || '21:00')}"></label>`;
      return '';
    })()}
    <span class="flex1"></span>
    ${esAdmin ? `<select id="fh-prof">
      <option value="">${modo === 'huecos' ? 'Elige un profesor…' : 'Todos los profesores'}</option>
      ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === S.filtros.profesor ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
    </select>` : ''}
    ${modo !== 'huecos' ? '<button class="btn" id="btn-alternativa">+ Clase alternativa</button>' : ''}
  </div>
  ${modo === 'huecos' ? htmlHuecos(esAdmin ? S.filtros.profesor : S.profesor.id, esAdmin)
    : (sesiones.length === 0 ? `<div class="vacio">No hay clases con horario todavía.<br>
      <small>Crea grupos en la pestaña Clases y asígnales días y horas.</small></div>`
      : (modo === 'semana' ? htmlSemana(sesiones, esAdmin) : htmlMes(sesiones)))}`;

  document.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => {
    S.horarioModo = b.dataset.modo;
    renderHorario();
  });
  const fh = document.getElementById('fh-prof');
  if (fh) fh.onchange = (ev) => { S.filtros.profesor = ev.target.value; renderHorario(); };
  const ant = document.getElementById('mes-ant');
  if (ant) ant.onclick = () => {
    S.mesVisto.mes--;
    if (S.mesVisto.mes < 0) { S.mesVisto.mes = 11; S.mesVisto.anio--; }
    renderHorario();
  };
  const sig = document.getElementById('mes-sig');
  if (sig) sig.onclick = () => {
    S.mesVisto.mes++;
    if (S.mesVisto.mes > 11) { S.mesVisto.mes = 0; S.mesVisto.anio++; }
    renderHorario();
  };
  const huDesde = document.getElementById('hu-desde');
  const huHasta = document.getElementById('hu-hasta');
  if (huDesde) huDesde.onchange = (ev) => { S.huecosDesde = ev.target.value; renderHorario(); };
  if (huHasta) huHasta.onchange = (ev) => { S.huecosHasta = ev.target.value; renderHorario(); };
  const btnAlt = document.getElementById('btn-alternativa');
  if (btnAlt) btnAlt.onclick = () => modalClaseAlternativa();
  document.querySelectorAll('[data-ver-clase]').forEach(el => el.onclick = () =>
    modalDetalleClase(S.clases.find(c => c.id === el.dataset.verClase), el.dataset.fecha || undefined));
  document.querySelectorAll('[data-ver-alt]').forEach(el => el.onclick = () =>
    modalDetalleAlternativa(S.excepciones.find(x => x.id === el.dataset.verAlt)));
}

// ---- Huecos libres: tramos sin clase en el horario fijo de cada día ----

// ¿Cae [horaInicio, horaInicio+duracionMin) dentro de algún tramo del horario
// de trabajo del profesor ese día? Si el profesor no tiene horario configurado
// (ningún tramo en ningún día), no se restringe: se comporta como hasta ahora.
function horarioDentroDeTrabajo(profesorId, diaSemana, horaInicio, duracionMin) {
  const tramosProfesor = S.profesorHorario.filter(h => h.profesor_id === profesorId);
  if (!tramosProfesor.length) return true;
  const iniMin = minutosDeHora(horaInicio);
  const finMin = iniMin + (duracionMin || 0);
  return tramosProfesor
    .filter(t => t.dia_semana === diaSemana)
    .some(t => iniMin >= minutosDeHora(horaCorta(t.hora_inicio)) && finMin <= minutosDeHora(horaCorta(t.hora_fin)));
}

// Tramos de trabajo de un profesor un día concreto, en texto ("16:00–21:00" o
// "10:00–14:00 y 17:00–21:00"); '' si ese día no trabaja (o no tiene horario).
function tramosTrabajoTexto(profesorId, diaSemana) {
  return S.profesorHorario
    .filter(h => h.profesor_id === profesorId && h.dia_semana === diaSemana)
    .sort((x, y) => String(x.hora_inicio).localeCompare(String(y.hora_inicio)))
    .map(t => `${horaCorta(t.hora_inicio)}–${horaCorta(t.hora_fin)}`).join(' y ');
}

// Por qué una sesión NO cabe en el horario de trabajo del profesor (texto para
// enseñar tal cual), o null si cabe o si el profesor no tiene horario
// configurado (entonces no se restringe nada).
function motivoFueraDeHorario(profesorId, diaSemana, hora, duracionMin) {
  if (horarioDentroDeTrabajo(profesorId, diaSemana, hora, duracionMin)) return null;
  const nombre = S.profesores.find(p => p.id === profesorId)?.nombre || 'el profesor';
  const dia = DIAS[diaSemana - 1];
  const suyo = tramosTrabajoTexto(profesorId, diaSemana);
  return `El ${dia.toLowerCase()} de ${hora} a ${horaFin(hora, duracionMin)} está fuera del horario de trabajo de ${nombre} `
    + (suyo ? `(ese día trabaja ${suyo})` : '(ese día no trabaja)');
}

function minutosDeHora(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + (m || 0);
}

// 90 → "1 h 30 min", 120 → "2 h", 45 → "45 min"
function duracionTexto(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

function minutosAHora(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// Resta los tramos ocupados (horarios de clase) al rango [desde, hasta] de un día.
function huecosLibresDia(sesionesDia, desdeMin, hastaMin) {
  const ocupados = sesionesDia
    .map(s => {
      const ini = minutosDeHora(horaCorta(s.hora));
      return [ini, ini + (s.duracion_min || 60)];
    })
    .sort((a, b) => a[0] - b[0]);
  const libres = [];
  let cursor = desdeMin;
  for (const [ini, fin] of ocupados) {
    if (ini > cursor) libres.push([cursor, Math.min(ini, hastaMin)]);
    cursor = Math.max(cursor, fin);
    if (cursor >= hastaMin) break;
  }
  if (cursor < hastaMin) libres.push([cursor, hastaMin]);
  return libres.filter(([a, b]) => b > a);
}

// Huecos libres de un profesor concreto. Usa su horario de trabajo (Ajustes)
// si lo tiene configurado; si no, el horario genérico ajustable Desde/Hasta.
// Un grupo con plazas libres (no lleno) no bloquea su hora: se muestra aparte
// como "hay sitio", no como ocupado.
function htmlHuecos(profesorId, esAdmin) {
  if (esAdmin && !profesorId) {
    return '<div class="vacio">Elige un profesor arriba para ver sus huecos libres.</div>';
  }

  const clasesDelProfesor = S.clases.filter(c => c.profesor_id === profesorId);
  const porDia = Array.from({ length: 7 }, () => []);
  for (const c of clasesDelProfesor) {
    for (const h of c.clase_horarios || []) porDia[h.dia_semana - 1].push({ ...h, clase: c });
  }

  const tramosProfesor = S.profesorHorario.filter(h => h.profesor_id === profesorId);
  const tramosPorDia = new Map();
  for (const t of tramosProfesor) {
    if (!tramosPorDia.has(t.dia_semana)) tramosPorDia.set(t.dia_semana, []);
    tramosPorDia.get(t.dia_semana).push(t);
  }
  const configurado = tramosProfesor.length > 0;

  let diasBloques; // [{ dia: 0-6, rangos: [[desdeMin, hastaMin], ...] }]
  if (configurado) {
    diasBloques = [...tramosPorDia.keys()].sort((a, b) => a - b).map(diaSemana => ({
      dia: diaSemana - 1,
      rangos: tramosPorDia.get(diaSemana)
        .map(t => [minutosDeHora(horaCorta(t.hora_inicio)), minutosDeHora(horaCorta(t.hora_fin))])
        .sort((a, b) => a[0] - b[0])
    }));
  } else {
    const desde = minutosDeHora(S.huecosDesde || '16:00');
    const hasta = minutosDeHora(S.huecosHasta || '21:00');
    if (hasta <= desde) return '<div class="vacio">La hora "hasta" debe ser posterior a "desde".</div>';
    const diasConClase = new Set();
    porDia.forEach((lista, i) => { if (lista.length) diasConClase.add(i); });
    const dias = [0, 1, 2, 3, 4, ...(diasConClase.has(5) ? [5] : []), ...(diasConClase.has(6) ? [6] : [])];
    diasBloques = dias.map(d => ({ dia: d, rangos: [[desde, hasta]] }));
  }

  const avisoConfig = configurado ? '' : `<p class="ayuda" style="margin-bottom:14px">
    ⚠ Este profesor no ha configurado su horario de trabajo (Ajustes → Mi horario de trabajo);
    se está usando un horario genérico de ${e(S.huecosDesde || '16:00')} a ${e(S.huecosHasta || '21:00')}.</p>`;

  return avisoConfig + `<div class="horario-grid" style="grid-template-columns: repeat(${diasBloques.length}, 1fr)">
    ${diasBloques.map(({ dia, rangos }) => {
      const entradasDia = porDia[dia];
      const bloques = rangos.map(([desdeMin, hastaMin]) => {
        // Todas las clases que empiezan dentro de este tramo, llenas o no:
        // mientras da clase el profesor no está libre. Se pintan en orden de
        // hora, con el hueco libre de antes y de después de cada clase.
        const enTramo = entradasDia.filter(s => {
          const ini = minutosDeHora(horaCorta(s.hora));
          return ini >= desdeMin && ini < hastaMin;
        });
        const libres = huecosLibresDia(enTramo, desdeMin, hastaMin);
        const linea = [
          ...libres.map(([a, b]) => ({
            ini: a,
            html: `<div class="hueco-card">${minutosAHora(a)}–${minutosAHora(b)}<small>libre · ${duracionTexto(b - a)}</small></div>`
          })),
          ...enTramo.map(s => {
            const n = apuntadosEnDia(s.clase, s.dia_semana).length;
            const cap = s.clase.capacidad || 6;
            const restantes = cap - n;
            return {
              ini: minutosDeHora(horaCorta(s.hora)),
              html: `<div class="hueco-grupo-card ${restantes > 0 ? '' : 'completa'}" data-ver-clase="${s.clase.id}">
                ${horaCorta(s.hora)}–${horaFin(s.hora, s.duracion_min)} · ${e(s.clase.nombre)}
                <small>${restantes > 0 ? `quedan ${restantes} plaza${restantes === 1 ? '' : 's'}` : `completa (${n}/${cap})`}</small></div>`
            };
          })
        ].sort((x, y) => x.ini - y.ini);
        return linea.map(x => x.html).join('');
      }).join('');
      return `<div class="dia-col">
        <div class="dia-titulo">${DIAS[dia]}</div>
        ${bloques || '<div class="dia-libre">Sin huecos</div>'}
      </div>`;
    }).join('')}
  </div>
  <p class="ayuda" style="margin-top:14px">Cada día, en orden de hora: en verde, el tiempo libre del profesor
  (antes, entre y después de sus clases, dentro de su horario de trabajo); en azul, cada clase con las plazas que
  le quedan; en gris, las clases ya completas. No descuenta anulaciones puntuales ni sesiones alternativas.</p>`;
}

// Semana actual: columnas por día (con su fecha) con las clases ordenadas por
// hora. Marca las anuladas y añade las sesiones alternativas de la semana.
function htmlSemana(sesiones, esAdmin) {
  const anuladas = setAnuladas();
  const idsVisibles = new Set(clasesFiltradas().map(c => c.id));
  const lunes = new Date();
  lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
  const fechas = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(lunes);
    d.setDate(lunes.getDate() + i);
    return d;
  });
  const hoyIso = fechaISO(new Date());

  const porDia = Array.from({ length: 7 }, () => []);
  for (const s of sesiones) porDia[s.dia_semana - 1].push(s);
  // Sesiones alternativas cuya fecha cae en esta semana
  for (const x of S.excepciones.filter(x => x.tipo === 'extra' && idsVisibles.has(x.clase_id))) {
    const idx = fechas.findIndex(f => fechaISO(f) === x.fecha);
    if (idx === -1) continue;
    const clase = S.clases.find(c => c.id === x.clase_id);
    if (clase) porDia[idx].push({ hora: x.hora, duracion_min: x.duracion_min, clase, extra: x });
  }
  porDia.forEach(d => d.sort((a, b) => String(a.hora).localeCompare(String(b.hora))));
  const dias = [0, 1, 2, 3, 4, ...(porDia[5].length ? [5] : []), ...(porDia[6].length ? [6] : [])];

  return `<div class="horario-grid" style="grid-template-columns: repeat(${dias.length}, 1fr)">
    ${dias.map(d => {
      const fecha = fechaISO(fechas[d]);
      return `
    <div class="dia-col ${fecha === hoyIso ? 'dia-hoy' : ''}">
      <div class="dia-titulo">${DIAS[d]} <span class="dia-num">${fechas[d].getDate()}</span></div>
      ${porDia[d].length === 0 ? '<div class="dia-libre">—</div>' : porDia[d].map(s => {
        const color = colorClase(s.clase);
        const n = s.extra ? (s.clase.clase_alumnos || []).length : apuntadosEnDia(s.clase, s.dia_semana).length;
        const estaAnulada = !s.extra && anuladas.has(s.clase.id + '|' + fecha);
        return `
      <div class="clase-card ${estaAnulada ? 'anulada' : ''} ${s.extra ? 'alternativa' : ''}"
        ${s.extra ? `data-ver-alt="${s.extra.id}"` : `data-ver-clase="${s.clase.id}"`} data-fecha="${fecha}"
        style="background:${color.fondo}; border-left-color:${color.borde}">
        ${estaAnulada ? '<div class="etiqueta-anulada">ANULADA</div>' : ''}
        ${s.extra ? '<div class="etiqueta-alternativa">ALTERNATIVA</div>' : ''}
        <div class="clase-hora">${horaCorta(s.hora)}–${horaFin(s.hora, s.duracion_min)}</div>
        <div class="clase-nombre">${e(s.extra?.nombre || s.clase.nombre)}</div>
        <div class="clase-detalle">${e(s.clase.asignaturas?.nombre || '')} · ${n} alumno${n === 1 ? '' : 's'}</div>
        ${esAdmin && !S.filtros.profesor ? `<div class="clase-detalle">${e(s.clase.profesores?.nombre || '')}</div>` : ''}
      </div>`;
      }).join('')}
    </div>`;
    }).join('')}
  </div>`;
}

// Mes: calendario en cuadrados; las clases semanales se pintan en su día.
function htmlMes(sesiones) {
  const { anio, mes } = S.mesVisto;
  const primerDia = new Date(anio, mes, 1);
  const diasMes = new Date(anio, mes + 1, 0).getDate();
  const offset = (primerDia.getDay() + 6) % 7; // lunes = 0
  const hoy = new Date();

  const anuladas = setAnuladas();
  const idsVisibles = new Set(clasesFiltradas().map(c => c.id));
  const porDiaSemana = Array.from({ length: 7 }, () => []);
  for (const s of sesiones) porDiaSemana[s.dia_semana - 1].push(s);
  porDiaSemana.forEach(l => l.sort((a, b) => String(a.hora).localeCompare(String(b.hora))));

  const celdas = [];
  for (let i = 0; i < offset; i++) celdas.push('<div class="mes-celda vacia"></div>');
  for (let dia = 1; dia <= diasMes; dia++) {
    const dow = (new Date(anio, mes, dia).getDay() + 6) % 7;
    const fecha = fechaISO(new Date(anio, mes, dia));
    const esHoy = dia === hoy.getDate() && mes === hoy.getMonth() && anio === hoy.getFullYear();
    let eventos = porDiaSemana[dow].map(s => {
      const color = colorClase(s.clase);
      const estaAnulada = anuladas.has(s.clase.id + '|' + fecha);
      return `<div class="mes-evento ${estaAnulada ? 'anulada' : ''}" data-ver-clase="${s.clase.id}" data-fecha="${fecha}"
        style="background:${color.fondo}; border-left-color:${color.borde}"
        title="${e(s.clase.nombre)} · ${horaCorta(s.hora)}–${horaFin(s.hora, s.duracion_min)}${estaAnulada ? ' · ANULADA' : ''}">
        ${estaAnulada ? 'ANULADA · ' : ''}${horaCorta(s.hora)} ${e(s.clase.nombre)}</div>`;
    }).join('');
    // Sesiones alternativas de esta fecha concreta
    eventos += S.excepciones
      .filter(x => x.tipo === 'extra' && x.fecha === fecha && idsVisibles.has(x.clase_id))
      .map(x => {
        const clase = S.clases.find(c => c.id === x.clase_id);
        if (!clase) return '';
        const color = colorClase(clase);
        return `<div class="mes-evento alternativa" data-ver-alt="${x.id}" data-fecha="${fecha}"
          style="background:${color.fondo}; border-left-color:${color.borde}"
          title="${e(x.nombre || clase.nombre)} · ${horaCorta(x.hora)}–${horaFin(x.hora, x.duracion_min)} (alternativa)">
          ★ ${horaCorta(x.hora)} ${e(x.nombre || clase.nombre)}</div>`;
      }).join('');
    celdas.push(`<div class="mes-celda ${esHoy ? 'hoy' : ''}">
      <div class="mes-num">${dia}</div>${eventos}</div>`);
  }

  return `<div class="mes-grid">
    ${DIAS.map(d => `<div class="mes-diasem">${d}</div>`).join('')}
    ${celdas.join('')}
  </div>`;
}

// ---------------------------------------------------------------- recibos

function selectorMeses(idPrefijo) {
  const hoy = new Date();
  const anio = hoy.getFullYear();
  return `
  <div class="meses">
    <label class="inline">Año <select id="${idPrefijo}-anio">
      ${[anio - 1, anio, anio + 1].map(a => `<option ${a === anio ? 'selected' : ''}>${a}</option>`).join('')}
    </select></label>
    <div class="meses-grid">
      ${MESES.map((m, i) => `<label class="mes"><input type="checkbox" data-mes="${i}" ${i === hoy.getMonth() ? 'checked' : ''}> ${m}</label>`).join('')}
    </div>
  </div>`;
}

function mesesMarcados(cont) {
  return [...cont.querySelectorAll('[data-mes]:checked')].map(c => MESES[Number(c.dataset.mes)]);
}

// Meses marcados en formato 'YYYY-MM' (para el control anti-recibo-repetido).
function periodosMarcados(cont, idPrefijo) {
  const anio = document.getElementById(`${idPrefijo}-anio`)?.value || new Date().getFullYear();
  return [...cont.querySelectorAll('[data-mes]:checked')]
    .map(c => `${anio}-${String(Number(c.dataset.mes) + 1).padStart(2, '0')}`);
}

function modalRecibo(alumno) {
  // Generar recibos es cosa de administradores — un profesor normal puede
  // ver el historial (arriba, en la ficha), pero no crear ninguno nuevo.
  // El botón que llega aquí ya está oculto para ellos; esto es solo la
  // segunda barrera, por si se llega desde otro sitio.
  if (!S.profesor?.es_admin) return avisar('Solo un administrador puede generar recibos.', true);
  const todasMats = alumno.matriculas || [];
  const idsMias = new Set(misMatriculas(alumno).map(m => m.id));
  if (!todasMats.length) return avisar('Este alumno no tiene ninguna asignatura apuntada.', true);

  // La matrícula se cobra 1 sola vez: si la ficha tiene un importe puesto y
  // este alumno todavía no tiene ningún recibo con matrícula incluida, se
  // preselecciona sola (con el importe de la ficha) para no tener que
  // acordarse de marcarla a mano. Si ya se cobró alguna vez, no se vuelve a
  // proponer — pero se puede seguir marcando a mano si hiciera falta.
  const matriculaYaCobrada = S.recibos.some(r => r.alumno_id === alumno.id && r.incluye_matricula);
  const matriculaPendiente = !matriculaYaCobrada && alumno.matricula_importe != null;

  abrirModal(`
  <h2>Recibo — ${e(alumno.nombre)}</h2>
  <p class="ayuda">Marca las asignaturas a cobrar y los meses. El concepto y el importe se calculan
  solos con los descuentos que le correspondan, y puedes ajustarlos.
  Si este mes ha hecho horas de más, apúntalas en "Extra".</p>
  <div class="detalle-horarios">
    ${todasMats.map(m => `<label class="mes"><input type="checkbox" data-mat="${m.id}" ${idsMias.has(m.id) ? 'checked' : ''}>
      ${e(m.asignaturas?.nombre || '')} · ${formatoImporte(m.tarifa)}€/${m.tipo_tarifa === 'clase' ? 'clase' : 'mes'}</label>`).join('')}
  </div>
  <p class="ayuda" id="r-descuentos"></p>
  ${selectorMeses('r')}
  <div class="grid2">
    <label>Extra (€) — horas sueltas, material…
      <input id="r-extra" type="number" min="0" step="0.01" placeholder="0"></label>
    <label>Descripción del extra
      <input id="r-extra-desc" placeholder="ej. 2 horas extra"></label>
    <label>Concepto<input id="r-concepto"></label>
    <label>Importe total (€)<input id="r-importe" type="number" min="0" step="0.01"></label>
    <label>Recibí de<input id="r-recibide" value="${e(nombreAlumnoParaPdf(alumno))}"></label>
    <label>Fecha de emisión<input id="r-fecha" value="${hoyDDMMAAAA()}"></label>
  </div>
  <label class="check-inline" style="margin-top:10px">
    <input type="checkbox" id="r-matricula" ${matriculaPendiente ? 'checked' : ''} ${matriculaYaCobrada ? 'disabled' : ''}> Añadir matrícula (aparte, va a Ingresos &gt; Matrícula)
    ${matriculaYaCobrada ? ' <small>(ya se le cobró antes — no se puede volver a añadir; corrígelo desde "Editar recibo" del recibo que la lleva si hace falta)</small>' : ''}
  </label>
  <input id="r-importe-matricula" type="number" min="0" step="0.01" placeholder="Importe de la matrícula (€)"
    value="${matriculaPendiente ? alumno.matricula_importe : ''}" style="${matriculaPendiente ? '' : 'display:none'}; margin-top:6px">
  <p class="letras">La cantidad de: <strong id="r-letras"></strong>€</p>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="r-generar">Generar recibo PDF</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  const cont = document.querySelector('.modal');
  const $concepto = document.getElementById('r-concepto');
  const $importe = document.getElementById('r-importe');
  const $letras = document.getElementById('r-letras');
  const $extra = document.getElementById('r-extra');
  const $extraDesc = document.getElementById('r-extra-desc');
  const $matriculaChk = document.getElementById('r-matricula');
  const $matriculaImporte = document.getElementById('r-importe-matricula');

  // Descuento especial del alumno, consultado una vez al abrir el recibo —
  // misma fuente que usa la generación automática. (El descuento automático
  // por hermanos se quitó: ni existe ya en el servidor ni se resta aquí.)
  let descuentos = { descuento_multi: 0, descuento_hermano: 0, descuento_extra: 0 };
  S.sb.rpc('calcular_descuentos_alumno', { p_alumno_id: alumno.id }).then(({ data }) => {
    const $descuentos = document.getElementById('r-descuentos');
    if (!$descuentos) return; // el modal ya se cerró antes de que respondiera
    const d = data?.[0];
    if (d) {
      descuentos = d;
      const partes = [];
      if (d.descuento_extra > 0) partes.push(`−${formatoImporte(d.descuento_extra)}€/mes descuento especial`);
      $descuentos.textContent = partes.length ? 'Descuentos: ' + partes.join(' · ') : '';
    }
    recalcular();
  });

  const recalcular = () => {
    const meses = mesesMarcados(cont);
    const extra = Number($extra.value) || 0;
    const desc = $extraDesc.value.trim();
    const conMatricula = $matriculaChk.checked;
    const importeMatricula = conMatricula ? (Number($matriculaImporte.value) || 0) : 0;

    let concepto = conceptoDesdeMeses(meses) + (extra && desc ? ' + ' + desc : '');
    if (conMatricula) concepto += ' + Matrícula';
    $concepto.value = concepto;

    const marcadas = [...cont.querySelectorAll('[data-mat]:checked')]
      .map(ch => todasMats.find(m => m.id === ch.dataset.mat)).filter(Boolean);
    const marcadasMes = marcadas.filter(m => m.tipo_tarifa === 'mes');
    const marcadasClase = marcadas.filter(m => m.tipo_tarifa === 'clase');

    const baseMes = marcadasMes.reduce((s, m) => s + Number(m.tarifa), 0) * meses.length;
    const baseClase = marcadasClase.reduce((s, m) => s + Number(m.tarifa), 0);
    // El descuento automático por varias asignaturas se quitó: cuando el
    // mismo profesor da dos asignaturas de Bachillerato con un precio ya
    // combinado, no tiene sentido restar más — la jefa lo ajusta a mano con
    // el "Descuento especial" caso por caso si hace falta.
    const descExtra = (descuentos.descuento_extra > 0 && marcadasMes.length) ? descuentos.descuento_extra * meses.length : 0;

    const total = Math.max(0, baseMes - descExtra) + baseClase + extra + importeMatricula;
    $importe.value = total || '';
    $letras.textContent = importeALetras($importe.value || 0);
  };
  cont.querySelectorAll('[data-mes]').forEach(c => c.onchange = recalcular);
  cont.querySelectorAll('[data-mat]').forEach(c => c.onchange = recalcular);
  $extra.oninput = recalcular;
  $extraDesc.oninput = recalcular;
  $importe.oninput = () => { $letras.textContent = importeALetras($importe.value || 0); };
  $matriculaChk.onchange = () => {
    $matriculaImporte.style.display = $matriculaChk.checked ? '' : 'none';
    recalcular();
  };
  $matriculaImporte.oninput = recalcular;
  recalcular();

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('r-generar').onclick = async () => {
    const concepto = $concepto.value.trim();
    const importe = Number($importe.value);
    if (!concepto || !importe) {
      document.getElementById('m-msg').textContent = 'Concepto e importe son obligatorios.';
      return;
    }
    const btn = document.getElementById('r-generar');
    btn.disabled = true; btn.textContent = 'Generando…';
    try {
      const periodos = periodosMarcados(cont, 'r');
      // Mismo control que en "en lote" y "altas fuera de fecha": si ya hay
      // un recibo de alguno de estos meses (lo generó otro profesor que
      // comparte alguna asignatura de este alumno, justo antes de que
      // llegara este clic), no se duplica.
      if (periodos.length) {
        const { data: existentes } = await S.sb.from('recibos').select('periodos').eq('alumno_id', alumno.id);
        if ((existentes || []).some(r => (r.periodos || []).some(p => periodos.includes(p)))) {
          btn.disabled = false; btn.textContent = 'Generar recibo PDF';
          document.getElementById('m-msg').textContent = 'Ya hay un recibo de ese mes para este alumno (puede que lo generara otro profesor). Revisa su historial antes de generar otro.';
          return;
        }
      }
      const recibos = await crearRecibos(alumno, {
        concepto, importe,
        recibiDe: document.getElementById('r-recibide').value.trim() || alumno.nombre,
        fechaEmision: document.getElementById('r-fecha').value.trim() || hoyDDMMAAAA(),
        periodos,
        importeMatricula: $matriculaChk.checked ? (Number($matriculaImporte.value) || 0) : 0
      });
      cerrarModal();
      // cargarAlumnos() también, por si crearRecibo() acaba de rellenar la
      // matrícula de la ficha: así la insignia "M" se ve sin recargar.
      await Promise.all([cargarRecibos(), cargarAlumnos()]);
      modalReciboListo(recibos);
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Generar recibo PDF';
      document.getElementById('m-msg').textContent = 'Error: ' + err.message;
    }
  };
}

// Crea el recibo: fila en BD + PDF en disco. Devuelve la fila con datos del alumno.
// `progenitor` ('madre'|'padre'|null) solo se usa con alumnos de padres
// separados — ver crearRecibos(), que es quien decide si hace 1 o 2.
async function crearRecibo(alumno, { concepto, importe, recibiDe, fechaEmision, periodos, importeMatricula }, progenitor = null) {
  const letras = importeALetras(importe);
  // La fecha del PDF (DD/MM/AAAA, editable) y la de la BD deben coincidir.
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(fechaEmision || '');
  const fechaIso = m ? `${m[3]}-${m[2]}-${m[1]}` : new Date().toISOString().slice(0, 10);
  const titulares = profesoresTitularesDeAlumno(alumno);
  const { data: fila, error } = await S.sb.from('recibos').insert({
    alumno_id: alumno.id,
    alumno_nombre: alumno.nombre, // copia fija: si algún día se borra la ficha, el recibo no se queda sin nombre
    profesor_id: S.profesor.id, // quien emite el recibo (no confundir con profesor_titular_*, de quién es el alumno)
    profesor_nombre: S.profesor.nombre,
    profesor_titular_ids: titulares.ids.length ? titulares.ids : null,
    profesor_titular_nombre: titulares.nombre,
    fecha_emision: fechaIso,
    concepto,
    importe,
    importe_letras: letras,
    estado: 'pendiente',
    periodos: periodos && periodos.length ? periodos : null,
    incluye_matricula: Boolean(importeMatricula),
    importe_matricula: importeMatricula || 0,
    progenitor
  }).select('*').single();
  if (error) throw new Error(error.message);

  // Si esta matrícula no estaba ya anotada en la ficha (se acaba de marcar
  // aquí mismo, a mano, la primera vez), se deja constancia también ahí —
  // así la insignia "M" y el autocompletado del próximo recibo ya la ven,
  // aunque se haya añadido desde el recibo y no desde la ficha.
  if (importeMatricula > 0 && alumno.matricula_importe == null) {
    await S.sb.from('alumnos').update({ matricula_importe: importeMatricula }).eq('id', alumno.id);
  }

  const referencia = 'R-' + String(fila.referencia).padStart(5, '0');
  const bytes = await generarReciboPdf({
    fechaEmision, recibiDe,
    cantidadLetras: letras,
    concepto,
    desglose: desgloseDeRecibo(concepto, importe, importeMatricula) || undefined,
    totalCifra: formatoImporte(importe),
    referencia,
    logoPngBase64: S.logoBase64
  });
  const filename = nombreArchivoRecibo(alumno.nombre, concepto);
  const pdfPath = await window.api.savePdf(Array.from(bytes), filename);
  await S.sb.from('recibos').update({ pdf_path: pdfPath }).eq('id', fila.id);
  return { ...fila, pdf_path: pdfPath, alumnos: alumno };
}

// Decide si al alumno le corresponde 1 recibo normal o 2 (uno por
// progenitor, con su % de la mensualidad y de la matrícula) cuando tiene
// padres separados. El importe del padre es el RESTO del de la madre (no
// se redondean los dos por separado) para que la suma cuadre siempre con
// el total exacto, sin descuadres de un céntimo.
async function crearRecibos(alumno, opts) {
  if (!alumno.padres_separados) return [await crearRecibo(alumno, opts)];
  const pctMadre = Number(alumno.madre_porcentaje) || 50;
  const pctPadre = 100 - pctMadre;
  const round2 = (n) => Math.round(n * 100) / 100;
  const importeMadre = round2(opts.importe * pctMadre / 100);
  const importePadre = round2(opts.importe - importeMadre);
  const importeMatriculaMadre = opts.importeMatricula ? round2(opts.importeMatricula * pctMadre / 100) : 0;
  const importeMatriculaPadre = opts.importeMatricula ? round2(opts.importeMatricula - importeMatriculaMadre) : 0;
  // El PDF de cada uno va a nombre del alumno igualmente (recibiDe se
  // hereda de opts sin más) — antes se sustituía aquí por el nombre de la
  // madre o el padre, aunque el recibo fuera del hijo.
  const madre = await crearRecibo(alumno, {
    ...opts, importe: importeMadre, importeMatricula: importeMatriculaMadre,
    concepto: `${opts.concepto} (Madre · ${pctMadre}%)`
  }, 'madre');
  const padre = await crearRecibo(alumno, {
    ...opts, importe: importePadre, importeMatricula: importeMatriculaPadre,
    concepto: `${opts.concepto} (Padre · ${pctPadre}%)`
  }, 'padre');
  return [madre, padre];
}

// Si el recibo lleva matrícula aparte, se desglosa en el PDF en dos líneas
// (mes y matrícula, cada una con su precio) en vez de una sola de "Concepto:".
// Sin matrícula se deja tal cual, como toda la vida.
function desgloseDeRecibo(concepto, importe, importeMatricula) {
  if (!importeMatricula) return null;
  const base = String(concepto || '').replace(/ \+ Matrícula$/, '');
  const importeBase = Number(importe) - Number(importeMatricula);
  return [
    `${base} — ${formatoImporte(importeBase)}€`,
    `Matrícula — ${formatoImporte(importeMatricula)}€`
  ];
}

// Teléfono/nombre a usar para un recibo concreto: si es de un progenitor
// (padres separados), el suyo; si no, la cadena de siempre.
function telefonoDeRecibo(recibo) {
  const a = recibo.alumnos || {};
  if (recibo.progenitor === 'madre') return a.madre_telefono;
  if (recibo.progenitor === 'padre') return a.padre_telefono;
  return a.telefono || a.tutor_telefono;
}
// A quién se dirige el MENSAJE de WhatsApp: al padre/madre/tutor (el que
// vaya a leerlo), o al propio alumno si es mayor de edad y no tiene tutor
// puesto. Esto no cambia — sigue siendo distinto de a quién va el PDF (ver
// nombreAlumnoParaPdf/nombreParaReciboPdf justo abajo).
function destinatarioDeRecibo(recibo) {
  const a = recibo.alumnos || {};
  if (recibo.progenitor === 'madre') return a.madre_nombre || a.tutor_nombre || a.nombre || '';
  if (recibo.progenitor === 'padre') return a.padre_nombre || a.tutor_nombre || a.nombre || '';
  return a.facturacion_nombre || a.tutor_nombre || a.nombre || '';
}

// A nombre de quién va el PDF del recibo (el "Recibí de:"): siempre el
// propio alumno, aunque sea menor y tenga tutor puesto — el tutor es solo
// a quien se AVISA por WhatsApp (destinatarioDeRecibo, arriba), no a quien
// se le hace el recibo. Se respeta "Facturar a" (facturacion_nombre) si el
// admin lo puso a mano en la ficha — es una elección explícita suya para
// ese caso concreto (ej. una empresa pagando), distinta del arrastre
// automático al tutor que aquí se ha quitado.
function nombreAlumnoParaPdf(alumno) {
  return alumno?.facturacion_nombre || alumno?.nombre || '';
}
// Mismo criterio que la de arriba, pero a partir de un recibo ya guardado
// (con el alumno embebido) en vez del objeto alumno directo — para
// regenerar un PDF ya emitido, donde no se guarda "recibí de" en la BD.
function nombreParaReciboPdf(recibo) {
  return nombreAlumnoParaPdf(recibo.alumnos) || recibo.alumno_nombre || '';
}
// Recibo conjunto de hermanos: el PDF va a nombre de TODOS los hijos
// incluidos ("Ana, Carlos y Pedro"), no del padre/tutor de la familia.
function nombresEnLista(nombres) {
  const limpios = nombres.filter(Boolean);
  if (limpios.length <= 1) return limpios[0] || '';
  if (limpios.length === 2) return `${limpios[0]} y ${limpios[1]}`;
  return `${limpios.slice(0, -1).join(', ')} y ${limpios[limpios.length - 1]}`;
}

// El concepto interno de un recibo de padres separados lleva "(Madre · 33%)"
// / "(Padre · 67%)" para poder distinguirlos en la app — pero eso es un
// detalle interno que no debe salir en el mensaje de WhatsApp que lee la
// familia, así que se quita solo de cara al envío.
function conceptoSinProgenitor(concepto) {
  return String(concepto || '').replace(/\s*\((?:Madre|Padre)\s*·\s*\d+%\)\s*$/, '');
}

function modalReciboListo(recibos) {
  const lista = Array.isArray(recibos) ? recibos : [recibos];
  const esAdmin = S.profesor?.es_admin;
  abrirModal(`
  <h2>Recibo${lista.length > 1 ? 's' : ''} generado${lista.length > 1 ? 's' : ''} ✓</h2>
  ${lista.map((recibo, i) => `
    <p>${recibo.progenitor ? `<strong>${recibo.progenitor === 'madre' ? 'Madre' : 'Padre'}:</strong> ` : ''}${e(recibo.alumnos?.nombre || '')} — ${e(recibo.concepto)} — <strong>${formatoImporte(recibo.importe)}€</strong></p>
    <p class="ayuda">PDF guardado como <code>${e(recibo.pdf_path)}</code></p>
    <div class="pie-modal columna">
      <button class="btn" data-rl-abrir="${i}">Ver PDF</button>
      <button class="btn" data-rl-carpeta="${i}">Mostrar en carpeta</button>
    </div>`).join('<hr>')}
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cerrar</button>
    ${esAdmin ? '<button class="btn primario" id="rl-ir-enviar">📤 Ir a Pendientes de envío</button>' : ''}
  </div>`);
  document.getElementById('m-cancelar').onclick = () => { cerrarModal(); renderVistaActual(); };
  const irEnviar = document.getElementById('rl-ir-enviar');
  if (irEnviar) irEnviar.onclick = () => {
    cerrarModal();
    S.vista = 'recibos';
    S.vistaRosterRecibos = false;
    S.vistaRecibos = 'enviar';
    renderMain();
  };
  lista.forEach((recibo, i) => {
    document.querySelector(`[data-rl-abrir="${i}"]`).onclick = () => window.api.openPdf(recibo.pdf_path);
    document.querySelector(`[data-rl-carpeta="${i}"]`).onclick = () => window.api.revealPdf(recibo.pdf_path);
  });
}

// ---- Envío automático por la API oficial de WhatsApp ----

// Convierte los bytes del PDF a texto para poder mandarlo al servidor.
// Se hace por trozos porque un PDF entero de golpe desborda la pila.
function bytesABase64(bytes) {
  let binario = '';
  const trozo = 0x8000;
  for (let i = 0; i < bytes.length; i += trozo) {
    binario += String.fromCharCode.apply(null, bytes.subarray(i, i + trozo));
  }
  return btoa(binario);
}

function apuntarEnvioDeRecibo(r) {
  registrarActividad('recibo_enviado', {
    alumnoId: r.alumno_id, importe: Number(r.importe),
    detalle: `R-${String(r.referencia).padStart(5, '0')} · ${r.concepto} · por WhatsApp`
  });
}

// Envía un recibo (o el justificante de pago) con el PDF ya adjunto.
// Devuelve { ok, simulado, error } — nunca lanza, para poder usarlo en tandas.
async function enviarPorWhatsAppApi(recibo, tipo = 'recibo') {
  // El justificante de pago PARCIAL es un caso aparte: no se agrupa con
  // hermanos (cada recibo lleva su propio importe_parcial, puede ir distinto
  // en cada uno) y su PDF/mensaje son diferentes — delega entero en
  // enviarJustificanteParcial().
  if (tipo === 'parcial') return enviarJustificanteParcial(recibo);
  // Si tiene hermanos con un recibo pendiente de este mismo envío, se manda
  // todo junto en un solo mensaje/PDF en vez de uno por hermano.
  const esPago = tipo === 'pago';
  const hermanos = recibosHermanosDe(recibo).filter(h => esPago ? !h.fecha_envio_whatsapp_pago : !h.fecha_envio_whatsapp);
  if (hermanos.length) return enviarPorWhatsAppApiConjunto([recibo, ...hermanos], tipo);

  const alumno = recibo.alumnos || {};
  const tel = telefonoDeRecibo(recibo);
  if (!telefonoWa(tel)) return { ok: false, error: 'sin teléfono válido' };
  const destinatario = destinatarioDeRecibo(recibo); // para el mensaje: padre/tutor
  const nombrePdf = nombreParaReciboPdf(recibo); // para el PDF: el alumno

  try {
    const letras = recibo.importe_letras || importeALetras(recibo.importe);
    const bytes = await generarReciboPdf({
      fechaEmision: fmtFecha(recibo.fecha_emision),
      recibiDe: nombrePdf,
      cantidadLetras: letras,
      concepto: recibo.concepto,
      desglose: desgloseDeRecibo(recibo.concepto, recibo.importe, recibo.importe_matricula) || undefined,
      totalCifra: formatoImporte(recibo.importe),
      referencia: 'R-' + String(recibo.referencia).padStart(5, '0'),
      logoPngBase64: S.logoBase64,
      pagado: esPago,
      fechaPago: esPago ? fmtFecha((recibo.fecha_pago || new Date().toISOString()).slice(0, 10)) : null
    });

    const nombreArchivo = nombreArchivoRecibo(alumno.nombre || 'alumno', recibo.concepto, esPago);
    const { data, error } = await S.sb.functions.invoke('enviar-whatsapp', {
      body: {
        tipo,
        telefono: tel,
        nombre: destinatario.split(' ')[0] || destinatario,
        concepto: conceptoSinProgenitor(recibo.concepto),
        importe: formatoImporte(recibo.importe),
        pdfBase64: bytesABase64(bytes),
        nombreArchivo
      }
    });
    if (error) return { ok: false, error: 'el servidor rechazó el envío' };
    if (!data?.ok) return { ok: false, error: data?.error || 'error desconocido' };

    // Se guarda también en este equipo el MISMO pdf que se acaba de mandar
    // (con el sello PAGADO si tocaba) — así el botón "PDF" enseña siempre lo
    // último enviado en vez de una versión vieja sin sello.
    const ruta = await window.api.savePdf(Array.from(bytes), nombreArchivo);
    // Con un envío real (no simulado) guardamos el id del mensaje: es lo que
    // luego usa el webhook para saber a qué recibo corresponde cada aviso de
    // "entregado"/"leído"/"fallido" que llegue de Meta.
    const actualizacion = { pdf_path: ruta };
    if (esPago) {
      actualizacion.fecha_envio_whatsapp_pago = new Date().toISOString();
      actualizacion.envio_pago_por = S.profesor.id; // para el "Hecho por X" del otro admin
    } else actualizacion.fecha_envio_whatsapp = new Date().toISOString();
    if (!data.simulado && data.mensajeId) {
      actualizacion.whatsapp_message_id = data.mensajeId;
      actualizacion.estado_whatsapp = 'enviado';
    }
    const { error: errorUpdate } = await S.sb.from('recibos').update(actualizacion).eq('id', recibo.id);
    if (errorUpdate) return { ok: false, error: 'enviado, pero no se pudo guardar el estado: ' + errorUpdate.message };
    // El justificante de pago ya deja su rastro (envio_pago_por); el envío del
    // recibo normal no, así que se apunta aquí para "Movimientos".
    if (!esPago && !data.simulado) apuntarEnvioDeRecibo(recibo);
    return { ok: true, simulado: Boolean(data.simulado), idsIncluidos: [recibo.id] };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Justificante de un pago PARCIAL, botón aparte "Enviar justificante pago
// parcial" (admin-only, en filasRecibos y en el aviso de Inicio) — se manda
// con lo ACUMULADO hasta ahora (recibo.importe_parcial), no con "el último
// abono": puede haber varios profesores anotando plazos antes de que el
// admin mande ningún aviso, así que lo que se comunica es el total real.
// Datos del sello y de la línea "La cantidad de:" del PDF de pago parcial: lo
// pagado hasta ahora y lo pendiente (acumulado, del recibo) más el ÚLTIMO
// abono con su fecha — la cantidad que sale en el PDF es la de ese momento.
// `estricto`: si no se pueden leer los pagos devuelve null (para no mandar
// un PDF a medias); si no, se apaña sin el último abono.
// Qué recoge el próximo justificante de pago parcial: los pagos que aún no se
// han avisado (más lo anotado con la versión anterior, que no tiene fila). Su
// SUMA es lo que sale en "La cantidad de:" del PDF. Si ya no queda nada sin
// avisar (p. ej. al volver a generar el PDF), se enseña lo que recogió el
// último justificante enviado: los pagos con la fecha de envío más reciente
// (un envío marca todos sus pagos con el mismo instante).
// Devuelve { ids (filas sin avisar), n (nº de pagos), importe, fecha }.
function resumenJustificanteParcial(pagos, importeParcial) {
  const r2 = (n) => Math.round(n * 100) / 100;
  const suma = (ps) => r2(ps.reduce((s, p) => s + Number(p.importe), 0));
  const sinAvisar = pagos.filter(p => !p.justificante_enviado_en);
  const anteriores = Math.max(0, r2(Number(importeParcial || 0) - suma(pagos)));
  if (sinAvisar.length || anteriores > 0) {
    return {
      ids: sinAvisar.map(p => p.id),
      n: sinAvisar.length + (anteriores > 0 ? 1 : 0),
      importe: r2(suma(sinAvisar) + anteriores),
      fecha: sinAvisar.length ? sinAvisar[sinAvisar.length - 1].fecha : null
    };
  }
  const ultimoEnvio = pagos.map(p => p.justificante_enviado_en).filter(Boolean).sort().pop();
  const lote = ultimoEnvio ? pagos.filter(p => p.justificante_enviado_en === ultimoEnvio) : [];
  return {
    ids: [],
    n: lote.length,
    importe: lote.length ? suma(lote) : null,
    fecha: lote.length ? lote[lote.length - 1].fecha : null
  };
}

async function datosPagoParcialPdf(recibo, estricto = false) {
  const pagos = await pagosDeRecibo(recibo.id);
  if (!pagos && estricto) return null;
  const resumen = pagos ? resumenJustificanteParcial(pagos, recibo.importe_parcial) : null;
  const pagado = Number(recibo.importe_parcial) || 0;
  return {
    pagoParcial: {
      pagadoCifra: formatoImporte(pagado),
      pendienteCifra: formatoImporte(Number(recibo.importe) - pagado),
      ultimoCifra: resumen?.importe != null ? formatoImporte(resumen.importe) : undefined
    },
    fechaPago: resumen?.fecha ? fmtFecha(String(resumen.fecha).slice(0, 10)) : hoyDDMMAAAA(),
    pagosIds: resumen ? resumen.ids : [] // solo los que aún no tenían justificante: son los que marca este envío
  };
}

// Usa la plantilla propia de Meta 'pagado_parcial' (tipo:'parcial' en la
// función enviar-whatsapp), cuyo texto lleva el importe que queda pendiente
// ({{3}}); el PDF adjunto lleva el sello "PAGO PARCIAL" con el desglose en
// vez de "PAGADO". No toca fecha_envio_whatsapp_pago (ese campo es del
// justificante de pago COMPLETO — el recibo aquí sigue pendiente de verdad)
// ni agrupa hermanos (cada uno puede deber un resto distinto).
async function enviarJustificanteParcial(recibo) {
  const tel = telefonoDeRecibo(recibo);
  if (!telefonoWa(tel)) return { ok: false, error: 'sin teléfono válido' };
  const destinatario = destinatarioDeRecibo(recibo);
  const nombrePdf = nombreParaReciboPdf(recibo);
  const pagado = Number(recibo.importe_parcial) || 0;
  const pendiente = Number(recibo.importe) - pagado;
  try {
    const parcial = await datosPagoParcialPdf(recibo, true);
    if (!parcial) return { ok: false, error: 'no se pudieron leer los pagos del recibo' };
    const letras = recibo.importe_letras || importeALetras(recibo.importe);
    const bytes = await generarReciboPdf({
      fechaEmision: fmtFecha(recibo.fecha_emision),
      recibiDe: nombrePdf,
      cantidadLetras: letras,
      concepto: recibo.concepto,
      desglose: desgloseDeRecibo(recibo.concepto, recibo.importe, recibo.importe_matricula) || undefined,
      totalCifra: formatoImporte(recibo.importe),
      referencia: 'R-' + String(recibo.referencia).padStart(5, '0'),
      logoPngBase64: S.logoBase64,
      pagoParcial: parcial.pagoParcial,
      fechaPago: parcial.fechaPago
    });
    const nombreArchivo = nombreArchivoRecibo(recibo.alumnos?.nombre || recibo.alumno_nombre || 'alumno', recibo.concepto, 'parcial');
    const { data, error } = await S.sb.functions.invoke('enviar-whatsapp', {
      body: {
        tipo: 'parcial',
        telefono: tel,
        nombre: destinatario.split(' ')[0] || destinatario,
        concepto: conceptoSinProgenitor(recibo.concepto),
        pendiente: formatoImporte(pendiente),
        pdfBase64: bytesABase64(bytes),
        nombreArchivo
      }
    });
    if (error) return { ok: false, error: 'el servidor rechazó el envío' };
    if (!data?.ok) return { ok: false, error: data?.error || 'error desconocido' };
    // Igual que con el justificante completo: se guarda el mismo PDF que se
    // acaba de mandar, para que el botón "PDF" enseñe lo último de verdad.
    const ruta = await window.api.savePdf(Array.from(bytes), nombreArchivo);
    // El "Leído"/"Por leer" que se ve en Recibos es el del ÚLTIMO mensaje: al
    // mandar este justificante se apunta su id (el webhook de Meta solo
    // actualiza el estado del mensaje que consta aquí, así que un "leído" del
    // mensaje anterior ya no puede colarse) y el estado vuelve a "enviado"
    // (sin chip) hasta que llegue el "entregado"/"leído" del nuevo. Si Meta no
    // devolviera id, se quita igualmente el estado viejo para no dar por leído
    // este mensaje con el "Leído" del anterior. Con un envío simulado no se ha
    // mandado nada, así que se deja como estaba.
    const actualizacion = { pdf_path: ruta };
    if (!data.simulado) {
      actualizacion.whatsapp_message_id = data.mensajeId || null;
      actualizacion.estado_whatsapp = data.mensajeId ? 'enviado' : null;
    }
    const { error: errEstado } = await S.sb.from('recibos').update(actualizacion).eq('id', recibo.id);
    // Los pagos que recoge este justificante quedan marcados como avisados
    // (así en "Pago incompleto" se ve cuáles faltan por avisar). Con un envío
    // simulado no se ha mandado nada de verdad, así que no se marca.
    let errorMarca = errEstado ? 'no se pudo guardar el estado del mensaje: ' + errEstado.message : null;
    if (!data.simulado && parcial.pagosIds.length) {
      const { error: errUpd } = await S.sb.from('recibo_pagos')
        .update({ justificante_enviado_en: new Date().toISOString(), justificante_enviado_por: S.profesor.id }).in('id', parcial.pagosIds);
      if (errUpd) errorMarca = errUpd.message;
    }
    return { ok: true, simulado: Boolean(data.simulado), idsIncluidos: [recibo.id], errorMarca };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Recibo conjunto de hermanos: un solo PDF con el desglose de cada uno y un
// solo envío por WhatsApp al teléfono de la familia. Al terminar, marca
// TODOS los recibos incluidos como enviados (no solo el que lo disparó).
// La plantilla de WhatsApp solo admite 2 parámetros de texto fijos (nombre,
// concepto) — el desglose completo con los importes va en el PDF adjunto;
// el "concepto" del mensaje solo lleva los nombres de los hermanos incluidos.
async function enviarPorWhatsAppApiConjunto(recibos, tipo = 'recibo') {
  const esPago = tipo === 'pago';
  const primero = recibos[0];
  const tel = telefonoDeRecibo(primero);
  if (!telefonoWa(tel)) return { ok: false, error: 'sin teléfono válido' };
  const destinatario = destinatarioDeRecibo(primero); // para el mensaje: padre/tutor de la familia
  const nombresPdf = nombresEnLista(recibos.map(nombreParaReciboPdf)); // para el PDF: los hermanos
  const total = recibos.reduce((s, r) => s + Number(r.importe), 0);
  // Solo nombres + concepto de cada hermano, para que se sepa quiénes van
  // incluidos — sin el importe de cada uno, que solo se ve dentro del PDF.
  const conceptoCombinado = recibos
    .map(r => `${(r.alumnos?.nombre || '').split(' ')[0]}: ${conceptoSinProgenitor(r.concepto)}`)
    .join(' + ');

  try {
    // El desglose (una línea por hermano, con su propio importe) ya estaba
    // perfecto — no se toca. Lo que cambia es solo el "Recibí de:" de
    // arriba, que iba al padre/tutor y ahora va a los propios hijos.
    const desglose = recibos.map(r => `${r.alumnos?.nombre || ''} — ${r.concepto} — ${formatoImporte(r.importe)}€`);
    const bytes = await generarReciboPdf({
      fechaEmision: fmtFecha(primero.fecha_emision),
      recibiDe: nombresPdf,
      cantidadLetras: importeALetras(total),
      desglose,
      totalCifra: formatoImporte(total),
      referencia: recibos.map(r => 'R-' + String(r.referencia).padStart(5, '0')).join(' / '),
      logoPngBase64: S.logoBase64,
      pagado: esPago,
      fechaPago: esPago ? fmtFecha((primero.fecha_pago || new Date().toISOString()).slice(0, 10)) : null
    });

    const { data, error } = await S.sb.functions.invoke('enviar-whatsapp', {
      body: {
        tipo,
        telefono: tel,
        nombre: destinatario.split(' ')[0] || destinatario,
        concepto: conceptoCombinado,
        importe: formatoImporte(total),
        pdfBase64: bytesABase64(bytes),
        nombreArchivo: nombreArchivoRecibo(recibos.map(r => r.alumnos?.nombre).join('_'), 'hermanos', esPago)
      }
    });
    if (error) return { ok: false, error: 'el servidor rechazó el envío' };
    if (!data?.ok) return { ok: false, error: data?.error || 'error desconocido' };

    // fecha_envio_whatsapp(_pago) se pone en TODOS los recibos incluidos —
    // pero whatsapp_message_id tiene un índice ÚNICO en la base de datos (lo
    // usa el webhook para saber a qué recibo corresponde un "leído" que
    // llegue de Meta), así que el mismo id de mensaje no se puede repetir en
    // varias filas: solo se guarda en la primera, el resto se queda sin él
    // (comparten el mismo envío, así que su estado de entrega también vale).
    const fechaCampo = esPago ? 'fecha_envio_whatsapp_pago' : 'fecha_envio_whatsapp';
    const actualizacionPrimero = { [fechaCampo]: new Date().toISOString() };
    if (esPago) actualizacionPrimero.envio_pago_por = S.profesor.id; // para el "Hecho por X" del otro admin
    if (!data.simulado && data.mensajeId) {
      actualizacionPrimero.whatsapp_message_id = data.mensajeId;
      actualizacionPrimero.estado_whatsapp = 'enviado';
    }
    const { error: errorPrimero } = await S.sb.from('recibos').update(actualizacionPrimero).eq('id', primero.id);
    if (errorPrimero) return { ok: false, error: 'enviado, pero no se pudo guardar el estado: ' + errorPrimero.message };

    const resto = recibos.slice(1);
    if (resto.length) {
      const { error: errorResto } = await S.sb.from('recibos')
        .update({ [fechaCampo]: actualizacionPrimero[fechaCampo], ...(esPago ? { envio_pago_por: S.profesor.id } : {}) })
        .in('id', resto.map(r => r.id));
      if (errorResto) return { ok: false, error: 'enviado, pero no se pudo guardar el estado de todos: ' + errorResto.message };
    }
    if (!esPago && !data.simulado) recibos.forEach(apuntarEnvioDeRecibo);
    return { ok: true, simulado: Boolean(data.simulado), idsIncluidos: recibos.map(r => r.id) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Envío masivo por tandas, con progreso y resumen final. tipo='recibo' manda
// el recibo normal; tipo='pago' manda el justificante de pago (mismo PDF,
// sellado como PAGADO); tipo='parcial' manda el aviso de pago parcial
// (sello PAGO PARCIAL, con lo acumulado y lo pendiente de cada uno).
function modalEnvioMasivo(lista, tipo = 'recibo') {
  // En bloque, el justificante de pago parcial solo se manda a los recibos que
  // tienen algún pago SIN justificante enviado: los ya avisados se omiten, así
  // nunca se repite un mensaje a una familia. (Para repetir uno a propósito,
  // está el botón "Enviar justificante pago parcial" de cada recibo.)
  let yaAvisados = [];
  if (tipo === 'parcial') {
    yaAvisados = lista.filter(r => !nPagosSinAvisar(r));
    lista = lista.filter(r => nPagosSinAvisar(r));
  }
  const esPago = tipo !== 'recibo';
  const etiquetaLista = tipo === 'parcial' ? 'justificantes de pago parcial' : esPago ? 'justificantes de pago' : 'recibos';
  const conTelefono = lista.filter(r => telefonoWa(telefonoDeRecibo(r)));
  const sinTelefono = lista.length - conTelefono.length;
  const TANDA = 10;

  abrirModal(`
  <h2>Enviar ${etiquetaLista} por WhatsApp</h2>
  <p class="ayuda">Se ${conTelefono.length === 1 ? 'enviará' : 'enviarán'} <strong>${conTelefono.length}</strong> ${esPago ? 'justificante' : 'recibo'}${conTelefono.length === 1 ? '' : 's'} con el PDF ya adjunto,
  en tandas de ${TANDA} para poder seguirlo con calma.
  ${sinTelefono ? `<br>⚠ ${sinTelefono} ${esPago ? 'justificante' : 'recibo'}${sinTelefono === 1 ? '' : 's'} sin teléfono válido se omitirá${sinTelefono === 1 ? '' : 'n'}.` : ''}</p>
  ${tipo === 'parcial' ? `<ul class="detalle-alumnos">${lista.map(r => `<li>${e(r.alumnos?.nombre || '')} — pagado ${formatoImporte(r.importe_parcial)}€ de ${formatoImporte(r.importe)}€, quedan ${formatoImporte(r.importe - r.importe_parcial)}€ ${chipJustificanteParcial(r)}</li>`).join('')}</ul>` : ''}
  ${yaAvisados.length ? `<p class="ayuda">ℹ ${yaAvisados.length} ${yaAvisados.length === 1 ? 'recibo ya tenía' : 'recibos ya tenían'} todos sus pagos avisados y no se vuelve${yaAvisados.length === 1 ? '' : 'n'} a mandar: ${yaAvisados.map(r => e(r.alumnos?.nombre || '')).join(', ')}.</p>` : ''}
  <div id="em-progreso"></div>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="em-enviar" ${conTelefono.length ? '' : 'disabled'}>Enviar ${conTelefono.length}</button>
  </div>`);

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('em-enviar').onclick = async () => {
    const btn = document.getElementById('em-enviar');
    const cancelar = document.getElementById('m-cancelar');
    const prog = document.getElementById('em-progreso');
    btn.disabled = true;
    cancelar.disabled = true;
    const fallos = [];
    let enviados = 0, simulado = false;
    // Si dos hermanos están seleccionados a la vez, el primero ya manda el
    // combinado de los dos — el segundo se salta para no repetir el envío.
    const procesados = new Set();

    for (let i = 0; i < conTelefono.length; i++) {
      const r = conTelefono[i];
      if (procesados.has(r.id)) continue;
      prog.innerHTML = `<p class="letras">Enviando ${i + 1} de ${conTelefono.length}…
        <strong>${e(r.alumnos?.nombre || '')}</strong></p>`;
      const res = await enviarPorWhatsAppApi(r, tipo);
      if (res.ok) {
        const ids = res.idsIncluidos || [r.id];
        enviados += ids.length;
        ids.forEach(id => procesados.add(id));
        simulado = simulado || res.simulado;
      } else fallos.push(`${r.alumnos?.nombre || 'Alumno'} — ${res.error}`);
      // Respiro entre tandas para no saturar el envío.
      if ((i + 1) % TANDA === 0 && i + 1 < conTelefono.length) {
        prog.innerHTML = `<p class="ayuda">Pausa entre tandas… (${i + 1} de ${conTelefono.length})</p>`;
        await new Promise(res2 => setTimeout(res2, 1500));
      }
    }

    await cargarRecibos();
    prog.innerHTML = `
      <p class="letras"><strong>${enviados}</strong> enviado${enviados === 1 ? '' : 's'}${fallos.length ? ` · ${fallos.length} con problema` : ''}</p>
      ${simulado ? '<p class="ayuda">⚠ WhatsApp aún no está configurado: ha sido una simulación, no se ha enviado nada real.</p>' : ''}
      ${fallos.length ? `<ul class="detalle-alumnos">${fallos.map(f => `<li>${e(f)}</li>`).join('')}</ul>` : ''}`;
    cancelar.disabled = false;
    cancelar.textContent = 'Cerrar';
    cancelar.onclick = () => { cerrarModal(); renderRecibos(); };
    btn.remove();
  };
}

// ---- Hermanos y hermanastros ----
// Solo sirven para JUNTAR recibos al enviar y al cobrar (un único PDF y un
// único cobro por familia). Ya no hay ningún descuento automático por
// hermanos: se quitó del servidor y de la app — si a una familia le toca
// rebaja, va a mano en el "Descuento especial" de la ficha.

function apellidosNormalizados(s) {
  return s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
}

// Otros alumnos activos con los mismos apellidos ("hermanos" de siempre,
// detectados solos).
function idsHermanosPorApellido(alumno) {
  if (!alumno?.apellidos || !alumno.apellidos.trim()) return new Set();
  const mio = apellidosNormalizados(alumno.apellidos);
  return new Set(S.alumnos
    .filter(a2 => a2.id !== alumno.id && a2.estado === 'activo' && a2.apellidos && apellidosNormalizados(a2.apellidos) === mio)
    .map(a2 => a2.id));
}

// Hermanastros: enlace manual (alumnos.grupo_hermanastros) para quienes NO
// comparten apellidos y por eso no se pueden detectar solos. Mismo grupo =
// mismo id; el admin los junta desde "Función hermanastros" en Alumnos.
function idsHermanastrosDe(alumno) {
  if (!alumno?.grupo_hermanastros) return new Set();
  return new Set(S.alumnos
    .filter(a2 => a2.id !== alumno.id && a2.estado === 'activo' && a2.grupo_hermanastros === alumno.grupo_hermanastros)
    .map(a2 => a2.id));
}

// Recibos de esos alumnos que están en el MISMO paso de la cadena que `r`
// (pendientes con pendientes, pagados con pagados — no tiene sentido juntar
// un pendiente con uno ya cobrado) y del MISMO MES FACTURADO (sus periodos,
// no el día en que se generaron: si no, un recibo de octubre generado el 18
// de noviembre se juntaba con el de noviembre del hermano y, al cobrar uno,
// se daba por cobrado el otro). No se guarda ningún enlace entre recibos: se
// calcula al vuelo cada vez, así que funciona con 2 o con 3 y da igual quién
// ni cuándo generó cada uno.
function recibosDeAlumnosEnMismoPaso(r, ids) {
  if (!ids.size) return [];
  return S.recibos.filter(r2 => r2.id !== r.id && ids.has(r2.alumno_id)
    && mismosMesesDeRecibo(r2, r) && r2.estado === r.estado);
}
function recibosHermanosPorApellidoDe(r) {
  return recibosDeAlumnosEnMismoPaso(r, idsHermanosPorApellido(S.alumnos.find(a => a.id === r.alumno_id)));
}
function recibosHermanastrosDe(r) {
  return recibosDeAlumnosEnMismoPaso(r, idsHermanastrosDe(S.alumnos.find(a => a.id === r.alumno_id)));
}
// Todos los recibos con los que se junta `r` (hermanos + hermanastros): es
// lo que usan el envío conjunto y el cobro conjunto.
function recibosHermanosDe(r) {
  const vistos = new Set();
  return [...recibosHermanosPorApellidoDe(r), ...recibosHermanastrosDe(r)]
    .filter(x => !vistos.has(x.id) && vistos.add(x.id));
}

// Nombres de los hermanastros de un alumno (vacío si no tiene ninguno) y la
// etiqueta que se pone junto a su nombre en los listados.
function nombresHermanastrosDe(alumnoId) {
  const alumno = S.alumnos.find(a => a.id === alumnoId);
  return [...idsHermanastrosDe(alumno)].map(id => S.alumnos.find(a => a.id === id)?.nombre).filter(Boolean);
}
function chipHermanastros(nombres) {
  return nombres.length
    ? `<span class="chip hermanastros" title="Hermanastros de: ${e(nombres.join(', '))}">Hermanastros</span>`
    : '';
}

// Deja los hermanastros uno al lado del otro en un listado, sin tocar el
// orden del resto: cada grupo se coloca donde aparece su primer miembro.
// `alumnoIdDe` dice de cada elemento a qué alumno corresponde.
function juntarHermanastros(lista, alumnoIdDe) {
  const grupoPorAlumno = new Map(S.alumnos.map(a => [a.id, a.grupo_hermanastros || null]));
  const grupoDe = (item) => grupoPorAlumno.get(alumnoIdDe(item)) || null;
  const puestos = new Set();
  const salida = [];
  for (const item of lista) {
    const g = grupoDe(item);
    if (!g) { salida.push(item); continue; }
    if (puestos.has(g)) continue;
    puestos.add(g);
    for (const otro of lista) if (grupoDe(otro) === g) salida.push(otro);
  }
  return salida;
}

function modalReciboBulk() {
  // Solo administradores — mismo motivo que modalRecibo(). Cierra además el
  // hueco de que un profesor con 0 asignaturas asignadas (que por diseño
  // "ve todas", para no dejarlo con la pantalla vacía nada más entrar) se
  // encontrara generando recibos en lote de TODA la academia por error, no
  // solo de sus alumnos — ya no puede llegar aquí en absoluto.
  if (!S.profesor?.es_admin) return avisar('Solo un administrador puede generar recibos.', true);
  const candidatos = alumnosFiltrados().filter(a => a.estado === 'activo' && misMatriculas(a).some(m => m.tarifa != null));
  abrirModal(`
  <h2>Recibos del mes (en lote)</h2>
  <p class="ayuda">Genera el recibo de los meses marcados para los <strong>${candidatos.length}</strong> alumnos
  activos del listado con asignaturas tuyas (se cobra la suma de tus asignaturas; las de tarifa
  por clase se aplican tal cual, ajústalas luego si hace falta).</p>
  ${selectorMeses('b')}
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="b-generar">Generar ${candidatos.length} recibos</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('b-generar').onclick = async () => {
    const cont = document.querySelector('.modal');
    const meses = mesesMarcados(cont);
    if (!meses.length) {
      document.getElementById('m-msg').textContent = 'Marca al menos un mes.';
      return;
    }
    const concepto = conceptoDesdeMeses(meses);
    const periodos = periodosMarcados(cont, 'b');
    const btn = document.getElementById('b-generar');
    btn.disabled = true;
    let ok = 0, mal = 0, repetidos = 0;
    const nombresRepetidos = [];
    for (const a of candidatos) {
      btn.textContent = `Generando ${ok + mal + repetidos + 1}/${candidatos.length}…`;
      try {
        // Si ya hay un recibo de alguno de estos meses para este alumno, no
        // se duplica — se salta. Hace falta desde que una asignatura puede
        // tener más de un profesor (ej. Dani y Carol): si los dos generan
        // "Recibos del mes en lote" para sus alumnos, antes se creaban dos
        // recibos distintos para el mismo alumno del mismo mes. Mismo
        // criterio que ya usaba "altas fuera de fecha" desde antes.
        const { data: existentes } = await S.sb.from('recibos').select('periodos').eq('alumno_id', a.id);
        if ((existentes || []).some(r => (r.periodos || []).some(p => periodos.includes(p)))) {
          repetidos++;
          nombresRepetidos.push(a.nombre);
          continue;
        }
        const misMats = misMatriculas(a);
        const misMesMats = misMats.filter(m => m.tipo_tarifa === 'mes' && m.tarifa != null);
        const misClaseMats = misMats.filter(m => m.tipo_tarifa === 'clase' && m.tarifa != null);
        const baseMes = misMesMats.reduce((s, m) => s + Number(m.tarifa), 0) * meses.length;
        const baseClase = misClaseMats.reduce((s, m) => s + Number(m.tarifa), 0);
        const descExtra = (misMesMats.length && a.descuento_extra > 0) ? a.descuento_extra * meses.length : 0;
        const importe = Math.max(0, baseMes - descExtra) + baseClase;
        if (importe <= 0) { mal++; continue; }
        const generados = await crearRecibos(a, {
          concepto, importe,
          recibiDe: nombreAlumnoParaPdf(a),
          fechaEmision: hoyDDMMAAAA(),
          periodos
        });
        ok += generados.length;
      } catch { mal++; }
    }
    cerrarModal();
    await cargarRecibos();
    S.vista = 'recibos';
    renderMain();
    if (nombresRepetidos.length) {
      modalResultadoBulk(ok, mal, nombresRepetidos);
    } else {
      avisar(`Generados ${ok} recibos${mal ? `, ${mal} con error` : ''}. Los PDF están en la carpeta de recibos.`);
    }
  };
}

// Lista con nombre y apellidos a quién se le ha saltado la generación en
// lote por ya tener recibo de ese mes — para poder verificar de un vistazo
// que no se ha colado ni faltado nadie, en vez de fiarse solo de un número.
function modalResultadoBulk(ok, mal, nombresRepetidos) {
  abrirModal(`
  <h2>Recibos del mes (en lote) — hecho</h2>
  <p class="ayuda">Generados <strong>${ok}</strong> recibo${ok === 1 ? '' : 's'}${mal ? `, ${mal} con error` : ''}.
  Los PDF están en la carpeta de recibos.</p>
  <p class="ayuda"><strong>${nombresRepetidos.length}</strong> alumno${nombresRepetidos.length === 1 ? '' : 's'}
  ya tenía${nombresRepetidos.length === 1 ? '' : 'n'} recibo de ese mes, así que no se
  ${nombresRepetidos.length === 1 ? 'le generó otro' : 'les generó otro'} (revísalos si hace falta):</p>
  <ul class="detalle-alumnos">
    ${nombresRepetidos.map(n => `<li>${e(n)}</li>`).join('')}
  </ul>
  <div class="pie-modal"><button class="btn primario" id="m-cancelar">Entendido</button></div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
}

// Regenera el PDF de un recibo a partir de sus datos y actualiza la ruta en la BD.
// Los recibos automáticos llegan sin el importe en letras: se completa aquí.
// Reconoce el estado ACTUAL del recibo (cobrado del todo, pago parcial, o
// normal) para poner el sello que toque — así el botón "PDF" nunca enseña
// una versión vieja (ej. sin sello) de un recibo que ya se cobró o que tiene
// un pago parcial más reciente.
async function regenerarPdf(r) {
  let letras = r.importe_letras;
  if (!letras) {
    letras = importeALetras(r.importe);
    await S.sb.from('recibos').update({ importe_letras: letras }).eq('id', r.id);
  }
  const pagado = r.estado === 'pagado';
  const pendienteParcial = !pagado && Number(r.importe_parcial) > 0;
  const parcial = pendienteParcial ? await datosPagoParcialPdf(r) : null;
  const bytes = await generarReciboPdf({
    fechaEmision: (r.fecha_emision || '').split('-').reverse().join('/'),
    recibiDe: nombreParaReciboPdf(r),
    cantidadLetras: letras,
    concepto: r.concepto,
    desglose: desgloseDeRecibo(r.concepto, r.importe, r.importe_matricula) || undefined,
    totalCifra: formatoImporte(r.importe),
    referencia: 'R-' + String(r.referencia).padStart(5, '0'),
    logoPngBase64: S.logoBase64,
    pagado,
    fechaPago: pagado ? fmtFecha((r.fecha_pago || new Date().toISOString()).slice(0, 10)) : (parcial?.fechaPago ?? null),
    pagoParcial: parcial?.pagoParcial
  });
  const ruta = await window.api.savePdf(Array.from(bytes), nombreArchivoRecibo(r.alumnos?.nombre || 'alumno', r.concepto, pagado || (pendienteParcial && 'parcial')));
  await S.sb.from('recibos').update({ pdf_path: ruta }).eq('id', r.id);
  await cargarRecibos();
  return ruta;
}

function recibosFiltrados() {
  const f = S.filtros;
  const t = (f.textoRecibo || '').toLowerCase().trim();
  return S.recibos.filter(r => {
    if (t) {
      const refFormateada = `r-${String(r.referencia).padStart(5, '0')}`;
      const coincide = (r.alumnos?.nombre || '').toLowerCase().includes(t)
        || (r.concepto || '').toLowerCase().includes(t)
        || refFormateada.includes(t)
        || String(r.referencia).includes(t);
      if (!coincide) return false;
    }
    return !f.profesor || (r.profesor_titular_ids || []).includes(f.profesor);
  });
}

function claveMes(fechaIso) {
  return String(fechaIso || '').slice(0, 7); // "2026-07"
}

// El mes "de verdad" de un recibo es el de su periodo de facturación
// (periodos), no el día en que se generó el PDF — casi siempre coinciden,
// pero no cuando se genera con unos días de margen (septiembre es manual) o
// de antelación ("empieza el próximo mes"). Sin periodos (recibos muy
// antiguos), se usa la fecha de emisión como mejor estimación disponible.
// (mesesDeRecibo vive en lib/util.js para poder probarse con `npm test`)
function reciboEsDelMes(r, mes) {
  return mesesDeRecibo(r).includes(mes);
}

// Meses a mostrar en el recap de "Faltas alumnos": desde el primero que
// tenga alguna falta hasta el actual (o el más reciente con datos, si hay
// alguno en el futuro) — mismo criterio que mesesConRecibos(), para que el
// mes de hoy siempre esté aunque todavía no haya ninguna falta marcada.
function mesesConFaltas(lista) {
  const mesActual = claveMes(new Date().toISOString());
  const meses = lista.map(f => claveMes(f.fecha)).sort();
  const primerMes = meses.length ? meses[0] : mesActual;
  const ultimoMes = meses.length && meses[meses.length - 1] > mesActual ? meses[meses.length - 1] : mesActual;
  return mesesEntre(primerMes, ultimoMes).reverse();
}

// "Faltas alumnos" de Inicio: recap mensual de lo marcado con "Ha faltado" al
// pasar lista en cada clase (ver pintarPaseDeLista) — mismo estilo de
// navegación por mes que Admin Revisor, acotado a las clases propias.
function modalFaltasAlumnos(listaInicial) {
  let lista = listaInicial;
  const meses = mesesConFaltas(lista);
  const mesActual = claveMes(new Date().toISOString());
  if (!S.mesFaltas || !meses.includes(S.mesFaltas)) S.mesFaltas = meses.includes(mesActual) ? mesActual : meses[0];

  const pintar = () => {
    const mes = S.mesFaltas;
    const delMes = lista.filter(f => claveMes(f.fecha) === mes)
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.hora).localeCompare(String(a.hora)));
    const alumnosDistintos = new Set(delMes.map(f => f.alumno_id)).size;

    document.getElementById('fa-cuerpo').innerHTML = `
    <div class="barra">
      <div class="mes-nav">
        <button class="btn chico liso" id="fa-mes-ant" ${mes === meses[meses.length - 1] ? 'disabled' : ''}>‹</button>
        <select id="fa-mes">${meses.map(m => `<option value="${m}" ${m === mes ? 'selected' : ''}>${tituloMes(m)}</option>`).join('')}</select>
        <button class="btn chico liso" id="fa-mes-sig" ${mes === meses[0] ? 'disabled' : ''}>›</button>
      </div>
      <span class="flex1"></span>
      <small class="ayuda">${delMes.length} falta${delMes.length === 1 ? '' : 's'} · ${alumnosDistintos} alumno${alumnosDistintos === 1 ? '' : 's'}</small>
    </div>
    ${delMes.length === 0 ? '<div class="vacio">Nadie ha faltado este mes.</div>' : `
    <div class="tabla-wrap"><table>
      <thead><tr><th>Alumno</th><th>Clase</th><th>Día</th><th>Hora</th><th></th></tr></thead>
      <tbody>
      ${delMes.map(f => {
        const alumno = S.alumnos.find(a => a.id === f.alumno_id);
        const clase = S.clases.find(c => c.id === f.clase_id);
        return `<tr>
          <td><strong>${e(alumno?.nombre || 'Alumno eliminado')}</strong></td>
          <td>${e(clase?.nombre || '—')}</td>
          <td>${e(DIAS[diaSemanaDeFecha(f.fecha) - 1])} ${fmtFecha(f.fecha)}</td>
          <td>${horaCorta(f.hora)}</td>
          <td class="acciones"><button class="btn chico liso peligro" data-quitar-falta-recap="${f.id}" title="Quitar esta falta">✕</button></td>
        </tr>`;
      }).join('')}
      </tbody>
    </table></div>`}`;

    const faMesAnt = document.getElementById('fa-mes-ant');
    const faMesSig = document.getElementById('fa-mes-sig');
    if (faMesAnt) faMesAnt.onclick = () => { S.mesFaltas = meses[meses.indexOf(mes) + 1]; pintar(); };
    if (faMesSig) faMesSig.onclick = () => { S.mesFaltas = meses[meses.indexOf(mes) - 1]; pintar(); };
    document.getElementById('fa-mes').onchange = (ev) => { S.mesFaltas = ev.target.value; pintar(); };
    document.querySelectorAll('[data-quitar-falta-recap]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      const { error } = await S.sb.from('faltas_alumnos').delete().eq('id', b.dataset.quitarFaltaRecap);
      if (error) { b.disabled = false; return avisar('Error: ' + error.message, true); }
      await cargarFaltas();
      lista = S.faltas.filter(f => f.profesor_id === S.profesor?.id);
      pintar();
      if (S.vista === 'inicio') renderInicio();
      avisar('Falta quitada.');
    });
  };

  abrirModal(`
  <h2>Faltas de alumnos</h2>
  <p class="ayuda">Lo que se ha marcado como "Ha faltado" al pasar lista en cada clase (ver "Alumnos" dentro de cada clase, en Horario o Clases).</p>
  <div id="fa-cuerpo"></div>
  <div class="pie-modal"><button class="btn liso" id="m-cancelar">Cerrar</button></div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  pintar();
}

function tituloMes(clave) {
  const [anio, mes] = clave.split('-').map(Number);
  return `${MESES[(mes || 1) - 1]} ${anio || ''}`;
}

// Un solo estado por fila que cuenta la cadena completa (en vez de dos chips
// sueltos de "estado" + "envío" que no dejaban claro en qué paso iba cada
// recibo): sin enviar el recibo no tiene sentido hablar de "cobro" (el
// alumno/tutor ni sabe que tiene que pagar), y una vez cobrado lo que queda
// por seguir es el justificante de PAGO, no el recibo original.
function estadoRecibo(r, pagados) {
  if (!pagados) {
    return r.fecha_envio_whatsapp
      ? { clase: 'envio-no', texto: 'Pendiente por cobrar' }
      : { clase: 'pendiente', texto: 'Pendiente de envío' };
  }
  // Un cobro rápido también tiene justificante de pago (se puede mandar por
  // WhatsApp o dar en papel); lo único distinto es que se saltó el envío del
  // recibo original.
  if (r.cobro_rapido && !r.fecha_envio_whatsapp_pago) return { clase: 'cobro-rapido', texto: 'COBRO RÁPIDO · por enviar' };
  const base = r.cobro_rapido ? 'Cobro rápido' : 'Cobrado';
  if (r.fecha_envio_whatsapp_pago) {
    return { clase: r.cobro_rapido ? 'cobro-rapido' : 'pagado', texto: r.justificante_papel ? `${base} · justificante en papel` : `${base} y enviado` };
  }
  return { clase: 'envio-no', texto: 'Cobrado y por enviar' };
}

// Modal pequeño de "¿efectivo o banco?", reutilizado tanto al marcar un
// recibo cobrado como al corregir la cuenta de uno ya cobrado.
// Al marcar "✓ Cobrado"/"⚡ Cobro rápido", registra en recibo_pagos solo lo
// que falte de cada recibo que YA tuviera algún pago parcial anotado antes
// (importe - lo ya anotado) — así el pago final no vuelve a contabilizar en
// Ingresos y gastos lo que esos abonos ya habían sumado por su cuenta. Los
// recibos que se cobran de un tirón, SIN haber pasado nunca por "Pago
// incompleto", no se tocan aquí a propósito: se deja que el trigger de
// siempre (sincronizar_finanzas_recibo, en Supabase) haga su trabajo tal
// cual, con la separación Mensualidad/Matrícula que ya hacía — meterlos
// también por aquí perdería esa separación (recibo_pagos solo categoriza
// "Mensualidad", sin repartir la matrícula). Devuelve el mensaje de error,
// o null si fue bien (incluido el caso de no haber nada que registrar).
// Nota para la ventana de cobro cuando algún recibo tiene pagos anotados con
// la versión anterior (que se contabilizan ahora, junto con el resto).
function notaPagosAnteriores(recibos) {
  const total = recibos.reduce((s, r) => s + parcialSinDetalle(r), 0);
  return total > 0
    ? `<br><small>Incluye ${formatoImporte(total)}€ anotados con la versión anterior, que se contabilizan ahora en Ingresos y gastos junto con el resto, en la cuenta que elijas.</small>`
    : '';
}

async function registrarPagosRestantes(recibos, cuenta) {
  // Recibos con pagos anotados con la versión anterior (sin cuenta ni
  // detalle, ver parcialSinDetalle): aquella versión no los contabilizaba, el
  // dinero entraba de golpe al cobrar. Se sigue igual: junto con el resto, en
  // la cuenta elegida ahora. Van PRIMERO (es dinero anterior), para que la
  // matrícula se cubra con ese antes que con el resto.
  const previos = recibos
    .filter(r => parcialSinDetalle(r) > 0)
    .map(r => ({ recibo_id: r.id, importe: parcialSinDetalle(r), cuenta, creado_por: S.profesor.id }));
  const pagos = [...previos, ...recibos
    .filter(r => Number(r.importe_parcial) > 0)
    .map(r => ({ recibo_id: r.id, importe: Number(r.importe) - Number(r.importe_parcial), cuenta, creado_por: S.profesor.id }))
    .filter(p => p.importe > 0)];
  if (!pagos.length) return null;
  const { error } = await S.sb.from('recibo_pagos').insert(pagos);
  return error ? error.message : null;
}

// ------- cobro de hermanos: elegir cuáles
// A veces una familia paga solo a algunos hermanos. Cuando un recibo va con
// otros (mismo mes y mismo paso) se enseña la lista con casillas: salen todos
// marcados (si pagan todo es como antes) y solo se toca lo que quede marcado.
function modalElegirHermanos({ titulo, ayuda, recibos, resumen, marcado, sinMarcar, detalle, botones, avisarAnteriores, onElegir }) {
  const lista = recibos.slice().sort((a, b) => (a.alumnos?.nombre || '').localeCompare(b.alumnos?.nombre || ''));
  abrirModal(`
  <h2>${titulo}</h2>
  <p class="ayuda">${ayuda}</p>
  <div class="lista-hermanos">${lista.map(r => `
    <label class="fila-hermano">
      <input type="checkbox" data-hermano="${r.id}" checked>
      <span class="fh-quien">
        <strong>${e(r.alumnos?.nombre || 'Alumno')}</strong>
        <small>R-${String(r.referencia).padStart(5, '0')} · ${e(r.concepto)}${r.progenitor ? ` · ${r.progenitor === 'madre' ? 'Madre' : 'Padre'}` : ''}${detalle ? ` · ${e(detalle(r))}` : ''}</small>
      </span>
      <span class="fh-importe">
        <b>${formatoImporte(importePorCobrar(r))}€</b>
        ${Number(r.importe_parcial) > 0 ? `<small>quedan, de ${formatoImporte(r.importe)}€</small>` : ''}
        <small class="fh-nota"></small>
      </span>
    </label>`).join('')}
  </div>
  <div class="total-hermanos"><span id="fh-resumen"></span><b id="fh-total"></b></div>
  <p class="ayuda" id="fh-anteriores"></p>
  <div class="pie-modal columna">
    ${botones.map(b => `<button type="button" class="btn ${b.clase}" data-fh="${b.valor}">${b.texto}</button>`).join('')}
    <button class="btn liso" id="m-cancelar">Cancelar</button>
  </div>`);
  const casillas = [...document.querySelectorAll('[data-hermano]')];
  const elegidos = () => lista.filter(r => casillas.some(c => c.dataset.hermano === r.id && c.checked));
  const pintar = () => {
    const sel = elegidos();
    casillas.forEach(c => {
      const fila = c.closest('.fila-hermano');
      fila.classList.toggle('marcada', c.checked);
      fila.querySelector('.fh-nota').textContent = c.checked ? marcado : sinMarcar;
    });
    document.getElementById('fh-resumen').textContent = `${resumen} (${sel.length} de ${lista.length})`;
    document.getElementById('fh-total').textContent = `${formatoImporte(sumaPorCobrar(sel))}€`;
    document.getElementById('fh-anteriores').innerHTML = avisarAnteriores ? notaPagosAnteriores(sel) : '';
    document.querySelectorAll('[data-fh]').forEach(b => { b.disabled = !sel.length; });
  };
  casillas.forEach(c => { c.onchange = pintar; });
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.querySelectorAll('[data-fh]').forEach(b => b.onclick = () => {
    const sel = elegidos();
    if (!sel.length) return;
    document.querySelectorAll('[data-fh]').forEach(x => { x.disabled = true; }); // sin dobles cobros
    onElegir(sel, b.dataset.fh, lista.filter(r => !sel.includes(r)));
  });
  pintar();
}

// Marca como cobrados esos recibos (cobro normal o rápido). Si alguno tenía
// pagos parciales, solo se anota lo que le faltaba.
async function cobrarRecibos(lista, cuenta, rapido, quedan = []) {
  const comoQue = rapido ? 'cobro rápido' : 'cobrado';
  const errorPagos = await registrarPagosRestantes(lista, cuenta);
  if (errorPagos) { cerrarModal(); return avisar('Error al registrar el cobro: ' + errorPagos, true); }
  const { error } = await S.sb.from('recibos')
    .update({ estado: 'pagado', fecha_pago: new Date().toISOString(), cuenta, cobro_rapido: rapido, cobrado_por: S.profesor.id, pdf_path: null })
    .in('id', lista.map(x => x.id));
  cerrarModal();
  if (error) return avisar(`Error al marcar como ${comoQue}: ` + error.message, true);
  await Promise.all([cargarRecibos(), cargarFinanzas()]);
  renderRecibos();
  // El justificante no se manda solo: lo manda el admin desde "Justificantes
  // por enviar" (así cualquier profesor puede marcar el pago).
  avisar(`Marcado como ${comoQue}.${quedan.length ? ` Sigue pendiente: ${quedan.map(x => x.alumnos?.nombre || '').join(', ')}.` : ''}`);
}

function pedirCobro(r, rapido) {
  const hermanos = recibosHermanosDe(r).filter(h => h.estado !== 'pagado');
  if (!hermanos.length) {
    const nombre = e(r.alumnos?.nombre || 'este alumno');
    const enPersona = rapido ? ' en persona' : '';
    // Con pagos parciales, la cifra que sale es SOLO lo que falta por cobrar.
    const pregunta = (Number(r.importe_parcial) > 0
      ? `¿Cómo se han cobrado${enPersona} los <strong>${formatoImporte(importePorCobrar(r))}€</strong> que faltaban del recibo de ${nombre} (${e(r.concepto)})?`
      : `¿Cómo se ha cobrado${enPersona} el recibo de ${nombre} (${formatoImporte(r.importe)}€, ${e(r.concepto)})?`) + notaPagosAnteriores([r]);
    return rapido
      ? modalCobroRapido(pregunta, (cuenta) => cobrarRecibos([r], cuenta, true))
      : modalElegirCuentaCobro('Marcar como cobrado', pregunta, (cuenta) => cobrarRecibos([r], cuenta, false));
  }
  const clase = rapido ? 'cobro-rapido' : 'primario';
  modalElegirHermanos({
    titulo: rapido ? '⚡ Cobro rápido — hermanos' : 'Cobrar — hermanos',
    ayuda: `¿Qué recibos han pagado? <strong>Desmarca los que no</strong> y elige cómo han pagado.${rapido ? ' No se enviará el recibo: el justificante queda en "Justificantes por enviar".' : ''}`,
    recibos: [r, ...hermanos],
    resumen: 'Se cobran', marcado: 'se cobra', sinMarcar: 'sigue pendiente',
    avisarAnteriores: true,
    botones: [{ valor: 'efectivo', texto: '💶 Efectivo', clase }, { valor: 'banco', texto: '🏦 Banco', clase }],
    onElegir: (elegidos, cuenta, quedan) => cobrarRecibos(elegidos, cuenta, rapido, quedan)
  });
}

// "Volver a pendiente" deshace el cobro entero, no solo el último plazo: si hubo
// pagos parciales también se borran (y lo que sumaran en Ingresos y gastos),
// para no dejar un estado a medias confuso.
async function devolverAPendiente(lista) {
  const ids = lista.map(x => x.id);
  await S.sb.from('recibo_pagos').delete().in('recibo_id', ids);
  const { error } = await S.sb.from('recibos').update({ estado: 'pendiente', fecha_pago: null, fecha_envio_whatsapp_pago: null, envio_pago_por: null, justificante_papel: false, cuenta: null, cobro_rapido: false, cobrado_por: null, importe_parcial: null, pdf_path: null })
    .in('id', ids);
  if (error) return avisar('Error: ' + error.message, true);
  for (const x of lista) {
    registrarActividad('recibo_pendiente', {
      alumnoId: x.alumno_id, importe: Number(x.importe),
      detalle: `R-${String(x.referencia).padStart(5, '0')} · ${x.concepto}`
    });
  }
  await Promise.all([cargarRecibos(), cargarFinanzas()]);
  renderRecibos();
  avisar(lista.length === 1 ? 'Recibo devuelto a pendientes.' : `${lista.length} recibos devueltos a pendientes.`);
}

async function pedirVolverAPendiente(r) {
  const hermanos = recibosHermanosDe(r).filter(h => h.estado === 'pagado');
  if (!hermanos.length) {
    if (!(await confirmarAccion(`¿Estás segura de que quieres volver a dejar PENDIENTE el recibo de ${r.alumnos?.nombre || 'este alumno'} (${formatoImporte(r.importe)}€, ${r.concepto})? Si tenía pagos parciales anotados, también se borran (y lo que sumaran en Ingresos y gastos).`))) return;
    return devolverAPendiente([r]);
  }
  modalElegirHermanos({
    titulo: '↩ Volver a pendiente — hermanos',
    ayuda: '¿Cuáles vuelven a pendiente? <strong>Desmarca los que estén bien cobrados.</strong> En los marcados se quita también lo que sumaran en Ingresos y gastos, pagos parciales incluidos.',
    recibos: [r, ...hermanos],
    resumen: 'Vuelven a pendiente', marcado: 'vuelve a pendiente', sinMarcar: 'sigue cobrado',
    detalle: (x) => `${x.fecha_pago ? `cobrado el ${fmtFecha(fechaISO(new Date(x.fecha_pago)))}` : 'cobrado'} ${textoCuentas(x)}`,
    botones: [{ valor: 'si', texto: '↩ Dejar pendientes', clase: 'primario' }],
    onElegir: (elegidos) => { cerrarModal(); devolverAPendiente(elegidos); }
  });
}

function modalElegirCuentaCobro(titulo, mensaje, onElegir) {
  abrirModal(`
  <h2>${e(titulo)}</h2>
  <p class="ayuda">${mensaje}</p>
  <div class="pie-modal columna">
    <button class="btn primario" id="ec-efectivo">💶 Efectivo</button>
    <button class="btn primario" id="ec-banco">🏦 Banco</button>
    <button class="btn liso" id="m-cancelar">Cancelar</button>
  </div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('ec-efectivo').onclick = () => onElegir('efectivo');
  document.getElementById('ec-banco').onclick = () => onElegir('banco');
}

// Cobro rápido: la jefa cobra en persona nada más apuntarse (antes de
// mandar nada) y se salta el trámite entero de enviar/esperar — pasa
// directo a Cobrado, sin justificante pendiente. Aparte del cobro normal
// para no liarlos: pregunta Efectivo/Banco y el resultado se marca con
// `cobro_rapido: true` para que se identifique luego en la pestaña de Cobrados.
// Justificante de pago de UN recibo ya cobrado (cobro normal o rápido): se
// elige cómo se le da. "Enviar todos" (casillas + botón de arriba en
// Justificantes por enviar) sigue mandando todo por WhatsApp; esto es para el
// caso suelto — en papel (se abre el PDF para imprimirlo y queda marcado como
// dado) o por WhatsApp (el mismo envío de siempre, con confirmación).
function modalJustificantePago(r) {
  abrirModal(`
  <h2>Justificante de pago — ${e(r.alumnos?.nombre || '')}</h2>
  <p class="ayuda">R-${String(r.referencia).padStart(5, '0')} · ${e(r.concepto)} · <strong>${formatoImporte(r.importe)}€</strong>${r.cobro_rapido ? ' · cobro rápido' : ''}. ¿Cómo se lo das?</p>
  <div class="pie-modal columna">
    <button class="btn primario" id="jp-papel">📄 Papel</button>
    <button class="btn primario" id="jp-whatsapp">💬 Enviar por WhatsApp</button>
    <button class="btn liso" id="m-cancelar">Cancelar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('jp-whatsapp').onclick = () => modalEnvioMasivo([r], 'pago');
  document.getElementById('jp-papel').onclick = async () => {
    const btn = document.getElementById('jp-papel');
    btn.disabled = true;
    try {
      // Tras cobrar, pdf_path se vacía: el PDF se rehace ya con el sello PAGADO.
      let ruta = r.pdf_path;
      let abierto = ruta ? await window.api.openPdf(ruta) : false;
      if (!abierto) {
        ruta = await regenerarPdf(r);
        abierto = await window.api.openPdf(ruta);
      }
      if (!abierto) throw new Error('no se pudo abrir el PDF');
    } catch (err) {
      btn.disabled = false;
      document.getElementById('m-msg').textContent = 'No se pudo abrir el PDF para imprimirlo: ' + err.message;
      return;
    }
    const { error } = await S.sb.from('recibos').update({
      fecha_envio_whatsapp_pago: new Date().toISOString(), envio_pago_por: S.profesor.id, justificante_papel: true
    }).eq('id', r.id);
    if (error) {
      btn.disabled = false;
      document.getElementById('m-msg').textContent = 'Se abrió el PDF pero no se pudo marcar como dado: ' + error.message;
      return;
    }
    cerrarModal();
    await cargarRecibos();
    renderRecibos();
    avisar('Justificante marcado como dado en papel.');
  };
}

function modalCobroRapido(mensaje, onElegir, dondeQueda = 'su justificante de pago queda en "Justificantes por enviar" (WhatsApp o papel)') {
  abrirModal(`
  <h2>⚡ Cobro rápido</h2>
  <p class="ayuda">${mensaje} No se enviará el recibo: se marca como cobrado directamente y ${dondeQueda}.</p>
  <div class="pie-modal columna">
    <button class="btn cobro-rapido" id="cr-efectivo">💶 Efectivo</button>
    <button class="btn cobro-rapido" id="cr-banco">🏦 Banco</button>
    <button class="btn liso" id="m-cancelar">Cancelar</button>
  </div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('cr-efectivo').onclick = () => onElegir('efectivo');
  document.getElementById('cr-banco').onclick = () => onElegir('banco');
}

// Registra un pago PARCIAL real: cada abono pide su cuenta (Efectivo o
// Banco) y se suma a Ingresos y gastos en el momento en que se cobra — ver
// recibo_pagos y su disparador en Supabase.
// Cualquier profesor puede registrar un abono (igual que "✓ Cobrado", que
// tampoco es solo-admin) — lo que sí sigue siendo solo del admin es MANDAR
// el justificante, con el botón aparte "Enviar justificante pago parcial"
// que solo sale cuando el recibo ya tiene algo pagado.
//
// El campo pide siempre el importe de ESTE pago (queda en blanco cada vez que
// se abre) — arriba se ve el historial de lo ya registrado (fecha, importe,
// cuenta, quién lo anotó) y lo que falta, así que no hace falta acordarse de
// cuánto llevaban. Cada abono es una fila en recibo_pagos.
function etiquetaCuenta(c) { return c === 'banco' ? '🏦 Banco' : '💶 Efectivo'; }

async function pagosDeRecibo(reciboId) {
  const { data, error } = await S.sb.from('recibo_pagos').select('*').eq('recibo_id', reciboId).order('created_at');
  return error ? null : (data || []);
}

function filasPagosRecibo(pagos, conQuitar) {
  return pagos.map(p => {
    const quien = S.profesores.find(x => x.id === p.creado_por)?.nombre;
    const aviso = p.justificante_enviado_en
      ? `<span class="chip justificante-si" title="Justificante enviado el ${e(fmtFecha(String(p.justificante_enviado_en).slice(0, 10)))}">✓ Justificante enviado ${e(fmtFecha(String(p.justificante_enviado_en).slice(0, 10)).slice(0, 5))}</span>`
      : '<span class="chip justificante-no" title="Todavía no se ha mandado el justificante de este pago">⚠ Justificante sin enviar</span>';
    return `<li class="fila-pago">
      <span><strong>${formatoImporte(p.importe)}€</strong> · ${etiquetaCuenta(p.cuenta)}</span>
      ${aviso}
      <span class="ayuda">${fmtFecha(String(p.fecha).slice(0, 10))}${quien ? ' · ' + e(quien) : ''}</span>
      ${conQuitar ? `<button class="btn chico liso peligro" data-quitar-pago="${p.id}" title="Quitar este pago (también se resta de Ingresos y gastos)">✕</button>` : ''}
    </li>`;
  }).join('');
}

async function modalPagoIncompleto(r) {
  const pagos = await pagosDeRecibo(r.id);
  if (!pagos) return avisar('No se pudieron cargar los pagos de este recibo.', true);
  const total = Number(r.importe);
  const pagadoFilas = pagos.reduce((s, p) => s + Number(p.importe), 0);
  const esAdmin = S.profesor?.es_admin;
  // Pagos anotados con la versión anterior de la app (sin cuenta ni detalle,
  // no contabilizados): se registran ahora junto con el pago nuevo — si no,
  // lo pagado (que se recalcula solo de las filas de pago) los perdería. Hay
  // que preguntar en qué cuenta se cobraron.
  const previo = Math.max(0, Math.round((Number(r.importe_parcial || 0) - pagadoFilas) * 100) / 100);
  const pagado = pagadoFilas + previo; // todo lo pagado hasta ahora
  abrirModal(`
  <h2>Pago incompleto — ${e(r.alumnos?.nombre || '')}</h2>
  <p class="ayuda">Apunta cada abono por separado: el importe de <strong>este</strong> pago, no el total. Se suma a
  Ingresos y gastos con la cuenta y la fecha de hoy. El recibo sigue "Pendiente de cobrar" hasta que se
  complete con "✓ Cobrado"; el justificante lo manda el admin después con "Enviar justificante pago parcial".</p>
  <div class="resumen-pagos">
    <div><small>Total del recibo</small><strong>${formatoImporte(total)}€</strong></div>
    <div><small>Pagado hasta ahora</small><strong>${formatoImporte(pagado)}€</strong></div>
    <div><small>Quedan</small><strong>${formatoImporte(total - pagado)}€</strong></div>
  </div>
  ${(() => {
    const sinEnviar = pagos.filter(p => !p.justificante_enviado_en);
    const n = sinEnviar.length + (previo > 0 ? 1 : 0);
    const importe = sinEnviar.reduce((s, p) => s + Number(p.importe), 0) + previo;
    return n
      ? `<p class="aviso-justificante">⚠ ${n === 1 ? 'Hay 1 pago' : `Hay ${n} pagos`} (${formatoImporte(importe)}€) sin justificante enviado${esAdmin ? ' — mándalo con "Enviar justificante pago parcial".' : ': avisa al admin para que lo mande.'}</p>`
      : '';
  })()}
  ${previo > 0 ? `<div class="caja-envio">
    <p class="aviso-justificante" style="margin-top:0">⚠ ${formatoImporte(previo)}€ de este recibo se anotaron con la versión anterior de la app, sin decir si fue en efectivo o banco, y todavía no constan en Ingresos y gastos.</p>
    <p>Al guardar este pago se registrarán también ahora. <strong>¿En qué cuenta se cobraron esos ${formatoImporte(previo)}€?</strong></p>
    <div class="cuenta-opciones" id="pi-cuenta-previo">
      <button type="button" class="cuenta-opcion" data-cuenta="efectivo">💶 Efectivo</button>
      <button type="button" class="cuenta-opcion" data-cuenta="banco">🏦 Banco</button>
    </div>
  </div>` : ''}
  ${pagos.length || previo > 0
    ? `<h3 class="seccion">Pagos ya registrados</h3><ul class="lista-pagos">${previo > 0
      ? `<li class="fila-pago"><span><strong>${formatoImporte(previo)}€</strong> · anotados con la versión anterior</span><span class="chip justificante-no">⚠ Justificante sin enviar</span></li>` : ''}${filasPagosRecibo(pagos, esAdmin)}</ul>`
    : '<p class="ayuda">Todavía no hay ningún pago registrado en este recibo.</p>'}
  <label>Importe de este pago (€)<input id="pi-importe" type="number" min="0.01" step="5" placeholder="0"></label>
  <p class="ayuda" id="pi-pendiente"></p>
  <p class="ayuda" style="margin:14px 0 4px">¿Cómo han pagado ${previo > 0 ? 'este pago' : ''}?</p>
  <div class="cuenta-opciones" id="pi-cuenta-nueva">
    <button type="button" class="cuenta-opcion activa" data-cuenta="efectivo">💶 Efectivo</button>
    <button type="button" class="cuenta-opcion" data-cuenta="banco">🏦 Banco</button>
  </div>
  <div class="pie-modal grande">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="pi-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;

  // Efectivo o Banco: dos recuadros, el elegido queda en naranja. Uno para
  // este pago (Efectivo preseleccionado) y, si hay pagos de la versión
  // anterior, otro para ellos (sin preselección: hay que elegir a propósito).
  let cuentaElegida = 'efectivo';
  let cuentaPrevio = null;
  document.querySelectorAll('#pi-cuenta-nueva .cuenta-opcion').forEach(b => b.onclick = () => {
    cuentaElegida = b.dataset.cuenta;
    document.querySelectorAll('#pi-cuenta-nueva .cuenta-opcion').forEach(o => o.classList.toggle('activa', o === b));
  });
  document.querySelectorAll('#pi-cuenta-previo .cuenta-opcion').forEach(b => b.onclick = () => {
    cuentaPrevio = b.dataset.cuenta;
    document.querySelectorAll('#pi-cuenta-previo .cuenta-opcion').forEach(o => o.classList.toggle('activa', o === b));
  });

  const $importe = document.getElementById('pi-importe');
  const $pendiente = document.getElementById('pi-pendiente');
  const actualizarPendiente = () => {
    const n = Number($importe.value) || 0;
    const resto = total - pagado - n;
    if (n <= 0) { $pendiente.textContent = ''; return; }
    $pendiente.textContent = resto <= 0
      ? `Con esto ya estaría todo pagado (${formatoImporte(total)}€): usa "✓ Cobrado" en vez de "Pago incompleto".`
      : `Con este pago llevarán ${formatoImporte(pagado + n)}€ de ${formatoImporte(total)}€. Quedarán ${formatoImporte(resto)}€ por pagar.`;
  };
  $importe.oninput = actualizarPendiente;

  document.getElementById('pi-guardar').onclick = async () => {
    const importe = Number($importe.value);
    const msg = document.getElementById('m-msg');
    if (!importe || importe <= 0) { msg.textContent = 'Pon el importe de este pago (mayor que 0).'; return; }
    if (pagado + importe >= total) { msg.textContent = `Con este pago ya llegarían al total del recibo (${formatoImporte(total)}€) — si han pagado todo, usa "✓ Cobrado".`; return; }
    if (previo > 0 && !cuentaPrevio) { msg.textContent = `Elige en qué cuenta se cobraron los ${formatoImporte(previo)}€ anotados antes (efectivo o banco).`; return; }
    // Los de la versión anterior van primero (es dinero anterior: cubre antes
    // la matrícula) y todo en un solo insert, para que no quede a medias.
    const filas = [];
    if (previo > 0) filas.push({ recibo_id: r.id, importe: previo, cuenta: cuentaPrevio, creado_por: S.profesor.id });
    filas.push({ recibo_id: r.id, importe, cuenta: cuentaElegida, creado_por: S.profesor.id });
    const { error } = await S.sb.from('recibo_pagos').insert(filas);
    if (error) { msg.textContent = 'Error: ' + error.message; return; }
    // El PDF local queda desactualizado en cuanto cambia lo pagado — se
    // limpia para que la próxima vez que se pida (o se mande) se regenere
    // solo con el importe nuevo, en vez de enseñar uno con datos viejos.
    await S.sb.from('recibos').update({ pdf_path: null }).eq('id', r.id);
    await Promise.all([cargarRecibos(), cargarFinanzas()]);
    cerrarModal();
    renderRecibos();
    avisar(`Pago de ${formatoImporte(importe)}€ registrado. Llevan ${formatoImporte(pagado + importe)}€ de ${formatoImporte(total)}€ (quedan ${formatoImporte(total - pagado - importe)}€).`);
  };

  // Quitar un pago anotado por error (solo admin): también desaparece de
  // Ingresos y gastos (el movimiento cuelga del pago) y lo pendiente se
  // recalcula solo.
  document.querySelectorAll('[data-quitar-pago]').forEach(b => b.onclick = async () => {
    const p = pagos.find(x => x.id === b.dataset.quitarPago);
    if (!p) return;
    if (!(await confirmarAccion(`¿Quitar el pago de ${formatoImporte(p.importe)}€ (${etiquetaCuenta(p.cuenta)}, ${fmtFecha(String(p.fecha).slice(0, 10))})? También se resta de Ingresos y gastos.`))) return;
    const { error } = await S.sb.from('recibo_pagos').delete().eq('id', p.id);
    if (error) return avisar('Error: ' + error.message, true);
    await S.sb.from('recibos').update({ pdf_path: null }).eq('id', r.id);
    await Promise.all([cargarRecibos(), cargarFinanzas()]);
    renderRecibos();
    const fresco = S.recibos.find(x => x.id === r.id);
    if (fresco) modalPagoIncompleto(fresco); else cerrarModal();
    avisar('Pago quitado.');
  });
}

// Recuadro previo al envío del justificante de pago parcial: enseña lo que
// se va a mandar (pagos registrados, lo pagado/pendiente, y qué llevan el
// WhatsApp y el PDF) y no envía nada hasta que se pulsa "Enviar ahora".
async function modalConfirmarEnvioParcial(r) {
  const pagos = await pagosDeRecibo(r.id);
  if (!pagos) return avisar('No se pudieron cargar los pagos de este recibo.', true);
  const total = Number(r.importe);
  const pagado = Number(r.importe_parcial) || 0; // lo mismo que usa enviarJustificanteParcial
  const pendiente = total - pagado;
  const envio = resumenJustificanteParcial(pagos, r.importe_parcial); // su importe es "La cantidad de:" del PDF
  const fechaEnvio = envio.fecha ? fmtFecha(String(envio.fecha).slice(0, 10)) : '';
  const tel = telefonoDeRecibo(r);
  const valido = Boolean(telefonoWa(tel));
  const destinatario = destinatarioDeRecibo(r);
  abrirModal(`
  <h2>Enviar justificante de pago parcial</h2>
  <p class="ayuda">Revisa lo que se va a mandar. No se envía nada hasta que pulses "Enviar ahora".</p>
  <div class="caja-envio">
    <p><strong>Para:</strong> ${e(destinatario)} · ${e(tel || 'sin teléfono')}</p>
    <p><strong>Recibo:</strong> ${e(r.alumnos?.nombre || '')} — ${e(r.concepto)} (${formatoImporte(total)}€)</p>
    <h3 class="seccion">Pagos registrados</h3>
    <ul class="lista-pagos">${filasPagosRecibo(pagos, false)}${parcialSinDetalle(r) > 0
      ? `<li class="fila-pago"><span><strong>${formatoImporte(parcialSinDetalle(r))}€</strong> · anotados con la versión anterior</span><span class="chip justificante-no">⚠ Justificante sin enviar</span></li>`
      : ''}</ul>
    <p class="linea-total">Pagado hasta ahora: <strong>${formatoImporte(pagado)}€</strong> de ${formatoImporte(total)}€ · Quedan <strong>${formatoImporte(pendiente)}€</strong></p>
    <p class="ayuda">Al enviarlo, los pagos con "⚠ Justificante sin enviar" quedan marcados como "justificante enviado".</p>
  </div>
  <div class="caja-envio">
    <h3 class="seccion">Lo que recibirá</h3>
    <p>📱 <strong>WhatsApp</strong> (plantilla pagado_parcial) a nombre de ${e(destinatario.split(' ')[0] || destinatario)}, con el concepto "${e(conceptoSinProgenitor(r.concepto))}" y "te quedan ${formatoImporte(pendiente)}€ pendientes".</p>
    <p>📄 <strong>PDF adjunto</strong>: en "La cantidad de:" ${envio.n > 1
      ? `la suma de los ${envio.n} pagos que aún no se habían avisado (<strong>${formatoImporte(envio.importe)}€</strong>)`
      : `lo pagado en ese momento (<strong>${envio.importe != null ? formatoImporte(envio.importe) : '—'}€</strong>${fechaEnvio ? `, ${fechaEnvio}` : ''})`}; en el "Total:" ${formatoImporte(pagado)}/${formatoImporte(total)}€ y el sello PAGO PARCIAL con "Pagado ${formatoImporte(pagado)}€ · Pendiente ${formatoImporte(pendiente)}€".</p>
  </div>
  ${valido ? '' : '<p class="error">No hay un teléfono válido para WhatsApp en este recibo: corrígelo en la ficha del alumno antes de enviar.</p>'}
  <div class="pie-modal grande">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="ep-enviar" ${valido && pagado > 0 ? '' : 'disabled'}>📤 Enviar ahora</button>
  </div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('ep-enviar').onclick = async () => {
    const btn = document.getElementById('ep-enviar');
    btn.disabled = true; btn.textContent = 'Enviando…';
    const resultado = await enviarJustificanteParcial(r);
    await cargarRecibos();
    cerrarModal();
    renderRecibos();
    if (!resultado.ok) return avisar('No se pudo avisar por WhatsApp: ' + resultado.error, true);
    if (resultado.errorMarca) return avisar('Justificante enviado, pero no se pudieron marcar los pagos como avisados: ' + resultado.errorMarca, true);
    avisar(resultado.simulado
      ? 'WhatsApp aún no está configurado: ha sido una simulación, no se ha enviado nada real.'
      : 'Justificante de pago parcial enviado.');
  };
}

function filasRecibos(lista, esAdmin, pagados, seleccionables, permitirCobroRapido) {
  return `<table>
    <thead><tr>
      ${seleccionables ? '<th></th>' : ''}
      <th>Alumno</th><th>Concepto</th><th>Total</th>
      ${esAdmin ? '<th>Profesor</th>' : ''}<th>Estado</th><th></th>
    </tr></thead>
    <tbody>
    ${juntarHermanastros(lista, r => r.alumno_id).map(r => {
      const estado = estadoRecibo(r, pagados);
      const hermanos = recibosHermanosPorApellidoDe(r);
      const hermanastros = nombresHermanastrosDe(r.alumno_id);
      return `<tr>
      ${seleccionables ? `<td><input type="checkbox" data-check="${r.id}" ${S.recibosSeleccionados.has(r.id) ? 'checked' : ''}></td>` : ''}
      <td><strong>${e(r.alumnos?.nombre || '')}</strong><br>
        <small>R-${String(r.referencia).padStart(5, '0')} · ${e((r.fecha_emision || '').split('-').reverse().join('/'))}</small></td>
      <td>${e(r.concepto)}</td>
      <td><strong>${formatoImporte(r.importe)}€</strong></td>
      ${esAdmin ? `<td>${e(r.profesor_titular_nombre || r.profesores?.nombre || '—')}</td>` : ''}
      <td><div class="estado-chips">
        <span class="chip ${estado.clase}">${estado.texto}</span>
        ${pagados && textoCuentas(r) ? `<span class="chip activo">${textoCuentas(r)}</span>` : ''}
        ${!pagados && r.importe_parcial ? `<span class="chip pago-parcial" title="Ya han pagado ${formatoImporte(r.importe_parcial)}€ de ${formatoImporte(r.importe)}€">Quedan ${formatoImporte(r.importe - r.importe_parcial)}€</span>` : ''}
        ${esAdmin && !pagados && r.importe_parcial ? chipJustificanteParcial(r) : ''}
        ${r.progenitor ? `<span class="chip envio-si" title="Recibo repartido entre los dos progenitores">${r.progenitor === 'madre' ? 'Madre' : 'Padre'}</span>` : ''}
        ${hermanos.length ? `<span class="chip activo" title="Junto con: ${e(hermanos.map(h => h.alumnos?.nombre || '').join(', '))}">👪 Recibo hermanos</span>` : ''}
        ${chipHermanastros(hermanastros)}
        ${r.estado_whatsapp === 'fallido' ? '<span class="chip wa-fallido" title="WhatsApp no pudo entregarlo: revisa el teléfono">Fallido</span>'
          : r.estado_whatsapp === 'leido' ? '<span class="chip wa-leido">Leído</span>'
          : r.estado_whatsapp === 'entregado' ? '<span class="chip wa-por-leer">Por leer</span>'
          : ''}</div></td>
      <td class="acciones">
        ${pagados
          ? (esAdmin ? `${r.fecha_envio_whatsapp_pago ? '' : `<button class="btn chico enviar-parcial" data-justificante="${r.id}" title="Dar el justificante de pago: en papel o por WhatsApp">📤 Justificante</button>`}
             <button class="btn chico liso" data-despagar="${r.id}">↩ Pendiente</button>
             <button class="btn chico liso" data-editar-cuenta="${r.id}" title="Corregir efectivo/banco">✎</button>
             ${S.profesor?.puede_corregir_cobros && !r.importe_parcial ? `<button class="btn chico liso" data-corregir-cobro="${r.id}" title="El importe cobrado de verdad no coincide con el del recibo (descuadre de banco)">💶 Corregir importe</button>` : ''}` : '')
          : `${permitirCobroRapido
               ? (esAdmin ? `<button class="btn chico cobro-rapido" data-cobro-rapido="${r.id}" title="Cobrado en persona al momento, sin enviar nada">⚡ Cobro rápido</button>` : '')
               : `<button class="btn chico pagar" data-pagar="${r.id}">✓ Cobrado</button>`}
             <button class="btn chico pago-incompleto" data-pago-incompleto="${r.id}" title="Registrar un pago parcial">Pago incompleto</button>
             ${esAdmin && r.importe_parcial ? `<button class="btn chico enviar-parcial" data-enviar-parcial="${r.id}" title="Avisar por WhatsApp de cuánto llevan pagado (antes te enseña lo que se va a mandar)">📤 Enviar justificante pago parcial</button>` : ''}
             <button class="btn chico liso" data-editar-recibo="${r.id}" title="Editar recibo">✏️</button>`}
        <button class="btn chico liso" data-pdf="${r.id}">PDF</button>
        <button class="btn chico liso peligro" data-borrar-recibo="${r.id}" title="Eliminar recibo">✕</button>
      </td>
    </tr>`;}).join('')}
    </tbody>
  </table>`;
}

// Barra ‹ mes › compartida por las pestañas de Recibos y la vista por alumno
// (mismo patrón que ya usa Finanzas). Devuelve el HTML y dice qué meses hay.
function mesesConRecibos() {
  const mesActual = claveMes(new Date().toISOString());
  const mesesConDatos = S.recibos.flatMap(mesesDeRecibo).sort();
  const primerMes = mesesConDatos.length ? mesesConDatos[0] : mesActual;
  const ultimoMes = mesesConDatos.length && mesesConDatos[mesesConDatos.length - 1] > mesActual
    ? mesesConDatos[mesesConDatos.length - 1] : mesActual;
  return mesesEntre(primerMes, ultimoMes).reverse();
}

function barraMesRecibos() {
  const meses = mesesConRecibos();
  const mesActual = claveMes(new Date().toISOString());
  if (!S.mesRecibos || !meses.includes(S.mesRecibos)) S.mesRecibos = meses.includes(mesActual) ? mesActual : (meses[0] || mesActual);
  const esElMasReciente = S.mesRecibos === meses[0];
  const esElMasAntiguo = S.mesRecibos === meses[meses.length - 1];
  return `
  <div class="mes-nav">
    <button class="btn chico liso" id="rc-mes-ant" ${esElMasAntiguo ? 'disabled' : ''}>‹</button>
    <select id="rc-mes">
      ${meses.map(m => `<option value="${m}" ${m === S.mesRecibos ? 'selected' : ''}>${tituloMes(m)}</option>`).join('')}
    </select>
    <button class="btn chico liso" id="rc-mes-sig" ${esElMasReciente ? 'disabled' : ''}>›</button>
  </div>`;
}

function cambiarMesRecibos(nuevo) {
  if (nuevo === S.mesRecibos) return;
  S.mesRecibos = nuevo;
  S.recibosSeleccionados.clear();
  if (S.vistaRosterRecibos) renderRecibosPorAlumno(); else renderRecibos();
}

function renderRecibos() {
  if (S.vistaRosterRecibos) return renderRecibosPorAlumno();

  const esAdmin = S.profesor?.es_admin;
  const sub = (['enviar', 'pagados-enviar'].includes(S.vistaRecibos) && !esAdmin) ? 'pendientes' : (S.vistaRecibos || 'pendientes');
  const barraMes = barraMesRecibos(); // fija S.mesRecibos por defecto antes de filtrar
  const lista = recibosFiltrados();
  const delMes = lista.filter(r => reciboEsDelMes(r, S.mesRecibos));
  const noPagados = delMes.filter(r => r.estado !== 'pagado');
  const pagados = delMes.filter(r => r.estado === 'pagado');
  // Cadena de estados: sin enviar el recibo no tiene sentido "pendiente de
  // pago" (el alumno/tutor ni sabe que hay que pagar), así que un recibo sin
  // enviar sale solo en "Pendientes de envío" y desaparece de ahí en cuanto
  // se manda — nunca están en las dos pestañas a la vez. Y en cuanto tiene
  // algún pago parcial anotado (con o sin enviar todavía), sale de las dos
  // anteriores y pasa a su propia pestaña "Pagos parciales", donde se queda
  // acumulando plazos hasta completarse — así no se mezcla con los que aún
  // no tienen nada pagado.
  const conParcial = noPagados.filter(r => r.importe_parcial);
  const sinParcial = noPagados.filter(r => !r.importe_parcial);
  const porEnviar = sinParcial.filter(r => !r.fecha_envio_whatsapp);
  const pendientesPago = sinParcial.filter(r => r.fecha_envio_whatsapp);
  const pagadosPorEnviar = pagados.filter(r => !r.fecha_envio_whatsapp_pago);
  // La pestaña activa (si es una que se puede enviar en bloque) y su tipo de
  // envío, para que el bloque de casillas/selección de abajo sirva para las
  // tres — "Pagos parciales" solo entra aquí para el admin (es el único que
  // envía algo desde ahí; un profesor la ve sin casillas ni botón de envío).
  const esEnviableEnBloque = sub === 'enviar' || sub === 'pagados-enviar' || (sub === 'parciales' && esAdmin);
  const listaEnviable = sub === 'pagados-enviar' ? pagadosPorEnviar : sub === 'parciales' ? conParcial : porEnviar;
  const tipoEnviable = sub === 'pagados-enviar' ? 'pago' : sub === 'parciales' ? 'parcial' : 'recibo';
  // "Seleccionar todos": en Pagos parciales solo los que tienen algún pago
  // sin justificante enviado (los ya avisados no se repiten).
  const listaSeleccionable = sub === 'parciales'
    ? listaEnviable.filter(r => nPagosSinAvisar(r))
    : listaEnviable;

  let cuerpo = '';
  if (esEnviableEnBloque) {
    const total = listaEnviable.reduce((s, r) => s + Number(r.importe), 0);
    const totalPagado = sub === 'parciales' ? listaEnviable.reduce((s, r) => s + Number(r.importe_parcial), 0) : 0;
    const nSeleccionados = listaEnviable.filter(r => S.recibosSeleccionados.has(r.id)).length;
    const todosMarcados = listaSeleccionable.length > 0 && listaSeleccionable.every(r => S.recibosSeleccionados.has(r.id));
    const mensajeVacio = sub === 'pagados-enviar'
      ? 'No hay justificantes de pago por enviar este mes. 🎉'
      : sub === 'parciales'
      ? 'No hay recibos con pagos parciales este mes. 🎉'
      : 'No hay recibos por enviar este mes. 🎉';
    const etiquetaLista = sub === 'pagados-enviar' ? 'cobrado'
      : sub === 'parciales' ? `con pago parcial · ${formatoImporte(totalPagado)}€ cobrados de ${formatoImporte(total)}€`
      : 'por enviar';
    const etiquetaBotonEnviar = sub === 'parciales' ? '📤 Enviar justificantes seleccionados' : '📤 Enviar seleccionados';
    cuerpo = listaEnviable.length === 0
      ? `<div class="vacio">${mensajeVacio}</div>`
      : `<h3 class="mes-seccion">${tituloMes(S.mesRecibos)}
          <small>${listaEnviable.length} ${etiquetaLista}${sub === 'parciales' ? '' : ` · ${formatoImporte(total)}€`}</small>
          <button class="btn chico" id="rc-marcar-todos" ${listaSeleccionable.length ? '' : 'disabled'}>${todosMarcados ? 'Quitar selección' : sub === 'parciales' ? 'Seleccionar los sin enviar' : 'Seleccionar todos'}</button>
          <button class="btn primario chico" id="rc-enviar-seleccionados" ${nSeleccionados ? '' : 'disabled'}>${etiquetaBotonEnviar} (${nSeleccionados})</button></h3>
        ${filasRecibos(listaEnviable, esAdmin, sub === 'pagados-enviar', true, sub === 'enviar')}`;
  } else if (sub === 'parciales') {
    // Vista sin selección (para un profesor sin permiso de envío): la misma
    // tabla, solo lectura de estado, sin casillas ni botón de enviar.
    const total = conParcial.reduce((s, r) => s + Number(r.importe), 0);
    const totalPagado = conParcial.reduce((s, r) => s + Number(r.importe_parcial), 0);
    cuerpo = conParcial.length === 0
      ? `<div class="vacio">No hay recibos con pagos parciales este mes. 🎉</div>`
      : `<h3 class="mes-seccion">${tituloMes(S.mesRecibos)}
          <small>${conParcial.length} con pago parcial${esAdmin ? ` · ${formatoImporte(totalPagado)}€ cobrados de ${formatoImporte(total)}€` : ''}</small></h3>
        ${filasRecibos(conParcial, esAdmin, false, false, false)}`;
  } else if (sub === 'pagados') {
    const total = pagados.reduce((s, r) => s + Number(r.importe), 0);
    cuerpo = pagados.length === 0
      ? `<div class="vacio">Todavía no hay recibos cobrados este mes.</div>`
      : `<h3 class="mes-seccion">${tituloMes(S.mesRecibos)}
          <small>${pagados.length} cobrado${pagados.length === 1 ? '' : 's'}${esAdmin ? ` · ${formatoImporte(total)}€` : ''}</small>
          <button class="btn chico" id="rc-descargar-mes">⬇ Descargar todos los PDF</button></h3>
        ${filasRecibos(pagados, esAdmin, true)}`;
  } else {
    const total = pendientesPago.reduce((s, r) => s + Number(r.importe), 0);
    cuerpo = pendientesPago.length === 0
      ? `<div class="vacio">No hay recibos pendientes de pago este mes. 🎉</div>`
      : `<h3 class="mes-seccion">${tituloMes(S.mesRecibos)}
          <small>${pendientesPago.length} pendiente${pendientesPago.length === 1 ? '' : 's'}${esAdmin ? ` · ${formatoImporte(total)}€` : ''}</small>
          <button class="btn chico" id="rc-descargar-mes">⬇ Descargar todos los PDF</button></h3>
        ${filasRecibos(pendientesPago, esAdmin, false)}`;
  }

  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <div class="segmentos">
      ${esAdmin ? `<button class="seg ${sub === 'enviar' ? 'activo' : ''}" data-sub="enviar">Pendientes de envío${porEnviar.length ? ` (${porEnviar.length})` : ''}</button>` : ''}
      <button class="seg ${sub === 'pendientes' ? 'activo' : ''}" data-sub="pendientes">Pendientes de pago${pendientesPago.length ? ` (${pendientesPago.length})` : ''}</button>
      <button class="seg ${sub === 'parciales' ? 'activo' : ''}" data-sub="parciales">Pagos parciales${conParcial.length ? ` (${conParcial.length})` : ''}</button>
      ${esAdmin ? `<button class="seg ${sub === 'pagados-enviar' ? 'activo' : ''}" data-sub="pagados-enviar">Justificantes por enviar${pagadosPorEnviar.length ? ` (${pagadosPorEnviar.length})` : ''}</button>` : ''}
      <button class="seg ${sub === 'pagados' ? 'activo' : ''}" data-sub="pagados">Cobrados</button>
    </div>
    ${barraMes}
    <input id="fr-texto" type="search" placeholder="Buscar por alumno, concepto o referencia (R-00001)…" value="${e(S.filtros.textoRecibo)}">
    ${esAdmin ? `<select id="fr-prof">
      <option value="">Todos los profesores</option>
      ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === S.filtros.profesor ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
    </select>` : ''}
    <span class="flex1"></span>
    ${esAdmin ? '<button class="btn liso" id="rc-por-alumno">Ver por alumno</button>' : ''}
    <button class="btn" id="fr-csv">Exportar CSV</button>
  </div>
  ${cuerpo}`;

  document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => {
    S.vistaRecibos = b.dataset.sub;
    S.recibosSeleccionados.clear();
    renderRecibos();
  });
  const rcMesAnt = document.getElementById('rc-mes-ant');
  const rcMesSig = document.getElementById('rc-mes-sig');
  const rcMes = document.getElementById('rc-mes');
  if (rcMesAnt) rcMesAnt.onclick = () => { const m = mesesConRecibos(); cambiarMesRecibos(m[m.indexOf(S.mesRecibos) + 1]); };
  if (rcMesSig) rcMesSig.onclick = () => { const m = mesesConRecibos(); cambiarMesRecibos(m[m.indexOf(S.mesRecibos) - 1]); };
  if (rcMes) rcMes.onchange = (ev) => cambiarMesRecibos(ev.target.value);
  document.getElementById('fr-texto').oninput = (ev) => { S.filtros.textoRecibo = ev.target.value; conFocoPreservado(renderRecibos); };
  const fp = document.getElementById('fr-prof');
  if (fp) fp.onchange = (ev) => { S.filtros.profesor = ev.target.value; renderRecibos(); };
  document.getElementById('fr-csv').onclick = exportarRecibosCsv;
  const rcPorAlumno = document.getElementById('rc-por-alumno');
  if (rcPorAlumno) rcPorAlumno.onclick = () => { S.vistaRosterRecibos = true; renderRecibosPorAlumno(); };
  document.querySelectorAll('[data-check]').forEach(cb => cb.onchange = () => {
    if (cb.checked) S.recibosSeleccionados.add(cb.dataset.check); else S.recibosSeleccionados.delete(cb.dataset.check);
    renderRecibos();
  });
  const rcDescargarMes = document.getElementById('rc-descargar-mes');
  if (rcDescargarMes) rcDescargarMes.onclick = () => {
    descargarPdfsMes(S.mesRecibos, sub === 'pagados' ? pagados : pendientesPago, rcDescargarMes);
  };
  const rcMarcarTodos = document.getElementById('rc-marcar-todos');
  if (rcMarcarTodos) rcMarcarTodos.onclick = () => {
    const todosMarcados = listaSeleccionable.length > 0 && listaSeleccionable.every(r => S.recibosSeleccionados.has(r.id));
    listaSeleccionable.forEach(r => todosMarcados ? S.recibosSeleccionados.delete(r.id) : S.recibosSeleccionados.add(r.id));
    renderRecibos();
  };
  const rcEnviarSel = document.getElementById('rc-enviar-seleccionados');
  if (rcEnviarSel) rcEnviarSel.onclick = () => {
    const seleccion = listaEnviable.filter(r => S.recibosSeleccionados.has(r.id));
    if (!seleccion.length) return;
    S.recibosSeleccionados.clear();
    modalEnvioMasivo(seleccion, tipoEnviable);
  };

  document.querySelectorAll('[data-pagar]').forEach(b => b.onclick = () => {
    const r = S.recibos.find(x => x.id === b.dataset.pagar);
    if (r) pedirCobro(r, false);
  });
  document.querySelectorAll('[data-cobro-rapido]').forEach(b => b.onclick = () => {
    const r = S.recibos.find(x => x.id === b.dataset.cobroRapido);
    if (r) pedirCobro(r, true);
  });
  document.querySelectorAll('[data-pago-incompleto]').forEach(b => b.onclick = () => {
    const r = S.recibos.find(x => x.id === b.dataset.pagoIncompleto);
    if (!r) return;
    modalPagoIncompleto(r);
  });
  document.querySelectorAll('[data-enviar-parcial]').forEach(b => b.onclick = () => {
    const r = S.recibos.find(x => x.id === b.dataset.enviarParcial);
    if (!r) return;
    modalConfirmarEnvioParcial(r); // enseña lo que se va a mandar; no envía hasta confirmar
  });
  document.querySelectorAll('[data-editar-cuenta]').forEach(b => b.onclick = () => {
    const r = S.recibos.find(x => x.id === b.dataset.editarCuenta);
    if (!r) return;
    // Cobrado en varios pagos: cada uno tiene su cuenta (y su movimiento).
    const pagosR = S.reciboPagos.filter(p => p.recibo_id === r.id);
    if (pagosR.length) return modalCorregirCuentasPagos(r, pagosR);
    modalElegirCuentaCobro('Corregir cuenta de cobro',
      `¿En qué cuenta se cobró de verdad el recibo de ${e(r.alumnos?.nombre || '')} (${formatoImporte(r.importe)}€, ${e(r.concepto)})? Esto solo corrige en qué cuenta se contabiliza — no cambia el estado ni la fecha de cobro.`,
      async (cuenta) => {
        const { error: errorRecibo } = await S.sb.from('recibos').update({ cuenta }).eq('id', r.id);
        if (errorRecibo) { cerrarModal(); return avisar('Error: ' + errorRecibo.message, true); }
        const { error: errorFinanzas } = await S.sb.from('finanzas_movimientos').update({ cuenta })
          .eq('recibo_id', r.id).eq('origen', 'automatico');
        cerrarModal();
        if (errorFinanzas) return avisar('Se corrigió el recibo, pero no Ingresos y gastos: ' + errorFinanzas.message, true);
        await Promise.all([cargarRecibos(), cargarFinanzas()]);
        renderRecibos();
        avisar('Cuenta corregida.');
      });
  });
  document.querySelectorAll('[data-corregir-cobro]').forEach(b => b.onclick = () => {
    const r = S.recibos.find(x => x.id === b.dataset.corregirCobro);
    if (r) modalCorregirCobro(r);
  });
  document.querySelectorAll('[data-despagar]').forEach(b => b.onclick = () => {
    const r = S.recibos.find(x => x.id === b.dataset.despagar);
    if (r) pedirVolverAPendiente(r);
  });
  document.querySelectorAll('[data-borrar-recibo]').forEach(b => b.onclick = async () => {
    const r = S.recibos.find(x => x.id === b.dataset.borrarRecibo);
    if (!(await confirmarAccion(`¿Eliminar el recibo R-${String(r.referencia).padStart(5, '0')} de ${r.alumnos?.nombre || ''} (${formatoImporte(r.importe)}€, ${r.concepto})? Esta acción no se puede deshacer.`))) return;
    const { error } = await S.sb.from('recibos').delete().eq('id', r.id);
    if (error) return avisar('Error al eliminar: ' + error.message, true);
    registrarActividad('recibo_eliminado', {
      alumnoId: r.alumno_id, importe: Number(r.importe),
      detalle: `R-${String(r.referencia).padStart(5, '0')} · ${r.concepto}${r.estado === 'pagado' ? ' · estaba cobrado' : ''}`
    });
    await cargarRecibos();
    renderRecibos();
    avisar('Recibo eliminado.');
  });
  document.querySelectorAll('[data-editar-recibo]').forEach(b => b.onclick = () =>
    modalEditarRecibo(S.recibos.find(x => x.id === b.dataset.editarRecibo)));
  document.querySelectorAll('[data-justificante]').forEach(b => b.onclick = () => {
    const r = S.recibos.find(x => x.id === b.dataset.justificante);
    if (r) modalJustificantePago(r);
  });
  document.querySelectorAll('[data-pdf]').forEach(b => b.onclick = async () => {
    const r = S.recibos.find(x => x.id === b.dataset.pdf);
    const abierto = await window.api.openPdf(r.pdf_path);
    // Si el archivo no está en este equipo (o se borró), se regenera desde los datos.
    if (!abierto) {
      const ruta = await regenerarPdf(r);
      window.api.openPdf(ruta);
    }
  });
}

// Vista "por alumno": para el mes seleccionado, quién ha pagado y quién no.
// Con "Todos los profesores" el admin ve la academia entera; eligiendo uno
// concreto se reduce a los alumnos matriculados en sus asignaturas — así
// cubre tanto la vista global como la de "qué falta por asignatura" sin
// necesitar dos funciones distintas.
function renderRecibosPorAlumno() {
  const esAdmin = S.profesor?.es_admin;
  if (!esAdmin) { S.vistaRosterRecibos = false; return renderRecibos(); }

  const barraMes = barraMesRecibos();
  const t = (S.filtros.textoRecibo || '').toLowerCase();
  const profId = S.filtros.profesor;
  const alumnos = S.alumnos
    .filter(a => a.estado === 'activo')
    .filter(a => !profId || matriculasDeProfesor(a, profId).length > 0)
    .filter(a => !t || (a.nombre || '').toLowerCase().includes(t))
    .sort(compararAlumnosPorApellido);

  const filas = alumnos.map(a => {
    const recibo = S.recibos.find(r => r.alumno_id === a.id && reciboEsDelMes(r, S.mesRecibos));
    const chip = !recibo ? '<span class="chip baja">sin recibo</span>'
      : recibo.estado === 'pagado' ? '<span class="chip pagado">cobrado</span>'
      : '<span class="chip pendiente">pendiente</span>';
    const chipHermanos = recibo && recibosHermanosDe(recibo).length ? ' <span class="chip activo" title="Recibo hermanos">👪</span>' : '';
    const acciones = !recibo
      ? `<button class="btn chico liso" data-generar-recibo="${a.id}">Generar recibo</button>`
      : `<button class="btn chico liso" data-pdf-roster="${recibo.id}">PDF</button>`;
    return `<tr>
      <td><strong>${e(a.nombre)}</strong></td>
      <td>${recibo ? formatoImporte(recibo.importe) + '€' : '—'}</td>
      <td>${chip}${chipHermanos}</td>
      <td class="acciones">${acciones}</td>
    </tr>`;
  }).join('');

  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <button class="btn liso" id="rc-volver-lista">‹ Volver a la lista</button>
    ${barraMes}
    <input id="fr-texto" type="search" placeholder="Buscar alumno…" value="${e(S.filtros.textoRecibo)}">
    <select id="fr-prof">
      <option value="">Todos los profesores</option>
      ${profesoresActivos().map(p => `<option value="${p.id}" ${p.id === profId ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
    </select>
    <span class="flex1"></span>
  </div>
  <h3 class="mes-seccion">${tituloMes(S.mesRecibos)} <small>${alumnos.length} alumno${alumnos.length === 1 ? '' : 's'}</small></h3>
  ${alumnos.length === 0
    ? `<div class="vacio">No hay alumnos que coincidan.</div>`
    : `<table><thead><tr><th>Alumno</th><th>Importe</th><th>Estado</th><th></th></tr></thead><tbody>${filas}</tbody></table>`}`;

  document.getElementById('rc-volver-lista').onclick = () => { S.vistaRosterRecibos = false; renderRecibos(); };
  const rcMesAnt = document.getElementById('rc-mes-ant');
  const rcMesSig = document.getElementById('rc-mes-sig');
  const rcMes = document.getElementById('rc-mes');
  if (rcMesAnt) rcMesAnt.onclick = () => { const m = mesesConRecibos(); cambiarMesRecibos(m[m.indexOf(S.mesRecibos) + 1]); };
  if (rcMesSig) rcMesSig.onclick = () => { const m = mesesConRecibos(); cambiarMesRecibos(m[m.indexOf(S.mesRecibos) - 1]); };
  if (rcMes) rcMes.onchange = (ev) => cambiarMesRecibos(ev.target.value);
  document.getElementById('fr-texto').oninput = (ev) => { S.filtros.textoRecibo = ev.target.value; conFocoPreservado(renderRecibosPorAlumno); };
  document.getElementById('fr-prof').onchange = (ev) => { S.filtros.profesor = ev.target.value; renderRecibosPorAlumno(); };
  document.querySelectorAll('[data-generar-recibo]').forEach(b => b.onclick = () =>
    modalRecibo(S.alumnos.find(a => a.id === b.dataset.generarRecibo)));
  document.querySelectorAll('[data-pdf-roster]').forEach(b => b.onclick = async () => {
    const r = S.recibos.find(x => x.id === b.dataset.pdfRoster);
    const abierto = await window.api.openPdf(r.pdf_path);
    if (!abierto) { const ruta = await regenerarPdf(r); window.api.openPdf(ruta); }
  });
}

// Genera todos los PDFs de un mes en una carpeta propia (ej. "Julio 2026
// recibos academia"), lista para ir arrastrando los archivos a WhatsApp.
async function descargarPdfsMes(claveM, lista, boton) {
  if (!lista.length) return avisar('No hay recibos en ese mes.', true);
  const carpeta = `${tituloMes(claveM)} recibos academia`;
  const textoOriginal = boton.textContent;
  boton.disabled = true;
  let ok = 0;
  let primeraRuta = null;
  for (const r of lista) {
    boton.textContent = `Generando ${ok + 1}/${lista.length}…`;
    try {
      let letras = r.importe_letras;
      if (!letras) {
        letras = importeALetras(r.importe);
        await S.sb.from('recibos').update({ importe_letras: letras }).eq('id', r.id);
      }
      const pagado = r.estado === 'pagado';
      const pendienteParcial = !pagado && Number(r.importe_parcial) > 0;
      const parcial = pendienteParcial ? await datosPagoParcialPdf(r) : null;
      const bytes = await generarReciboPdf({
        fechaEmision: (r.fecha_emision || '').split('-').reverse().join('/'),
        recibiDe: nombreParaReciboPdf(r),
        cantidadLetras: letras,
        concepto: r.concepto,
        desglose: desgloseDeRecibo(r.concepto, r.importe, r.importe_matricula) || undefined,
        totalCifra: formatoImporte(r.importe),
        referencia: 'R-' + String(r.referencia).padStart(5, '0'),
        logoPngBase64: S.logoBase64,
        pagado,
        fechaPago: pagado ? fmtFecha((r.fecha_pago || new Date().toISOString()).slice(0, 10)) : (parcial?.fechaPago ?? null),
        pagoParcial: parcial?.pagoParcial
      });
      const ruta = await window.api.savePdfLote(
        Array.from(bytes),
        nombreArchivoRecibo(r.alumnos?.nombre || 'alumno', r.concepto, pagado || (pendienteParcial && 'parcial')),
        carpeta
      );
      // El recibo apunta a este PDF: el botón WhatsApp abrirá esta carpeta.
      await S.sb.from('recibos').update({ pdf_path: ruta }).eq('id', r.id);
      if (!primeraRuta) primeraRuta = ruta;
      ok++;
    } catch { /* se salta y sigue con el resto */ }
  }
  boton.disabled = false;
  boton.textContent = textoOriginal;
  await cargarRecibos();
  renderRecibos();
  if (primeraRuta) window.api.revealPdf(primeraRuta);
  avisar(`${ok} PDF${ok === 1 ? '' : 's'} en la carpeta "${carpeta}" (ya abierta).`);
}

// Editar un recibo pendiente (ej. añadir horas extra antes de enviarlo).
// Corregir la cuenta de un recibo cobrado en varios pagos (recibo_pagos): cada
// pago tiene la suya, y con ella su movimiento en Ingresos y gastos
// (finanzas_movimientos.recibo_pago_id). El "✎" de siempre solo corrige
// recibos cobrados de un tirón (movimientos 'automatico'), no estos.
function modalCorregirCuentasPagos(r, pagos) {
  const elegidas = new Map(pagos.map(p => [p.id, p.cuenta]));
  abrirModal(`
  <h2>Corregir cuentas — ${e(r.alumnos?.nombre || '')}</h2>
  <p class="ayuda">Este recibo (${formatoImporte(r.importe)}€, ${e(r.concepto)}) se cobró en varios pagos.
  Elige en qué cuenta entró cada uno: se corrige también en Ingresos y gastos.</p>
  <ul class="lista-pagos">
    ${pagos.map(p => `<li class="fila-pago" data-pago="${p.id}">
      <span><strong>${formatoImporte(p.importe)}€</strong> · ${fmtFecha(String(p.fecha).slice(0, 10))}</span>
      <span class="cuenta-opciones compacta">
        <button type="button" class="cuenta-opcion ${p.cuenta === 'efectivo' ? 'activa' : ''}" data-cuenta="efectivo">💶 Efectivo</button>
        <button type="button" class="cuenta-opcion ${p.cuenta === 'banco' ? 'activa' : ''}" data-cuenta="banco">🏦 Banco</button>
      </span>
    </li>`).join('')}
  </ul>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="cc-guardar">Guardar</button>
  </div>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.querySelectorAll('[data-pago] .cuenta-opcion').forEach(b => b.onclick = () => {
    const fila = b.closest('[data-pago]');
    elegidas.set(fila.dataset.pago, b.dataset.cuenta);
    fila.querySelectorAll('.cuenta-opcion').forEach(o => o.classList.toggle('activa', o === b));
  });
  document.getElementById('cc-guardar').onclick = async () => {
    const cambiados = pagos.filter(p => elegidas.get(p.id) !== p.cuenta);
    if (!cambiados.length) return cerrarModal();
    for (const p of cambiados) {
      const cuenta = elegidas.get(p.id);
      const { error } = await S.sb.from('recibo_pagos').update({ cuenta }).eq('id', p.id);
      if (error) { cerrarModal(); return avisar('Error: ' + error.message, true); }
      const { error: errFin } = await S.sb.from('finanzas_movimientos').update({ cuenta }).eq('recibo_pago_id', p.id);
      if (errFin) { cerrarModal(); return avisar('Se corrigió el pago, pero no Ingresos y gastos: ' + errFin.message, true); }
    }
    // recibos.cuenta guarda una sola (la del último pago); las listas
    // enseñan las de todos los pagos (textoCuentas).
    await S.sb.from('recibos').update({ cuenta: elegidas.get(pagos[pagos.length - 1].id) }).eq('id', r.id);
    cerrarModal();
    await Promise.all([cargarRecibos(), cargarFinanzas()]);
    renderRecibos();
    avisar('Cuentas corregidas.');
  };
}

function modalEditarRecibo(r) {
  // Si el recibo ya traía matrícula de fábrica, se separa del resto del
  // importe/concepto para no duplicarla al recalcular (y se le quita el
  // sufijo " + Matrícula" que ya llevara, que se vuelve a añadir solo si
  // sigue marcada la casilla).
  const matriculaOriginal = Number(r.importe_matricula) || 0;
  const importeBase = Number(r.importe) - matriculaOriginal;
  // Un recibo de solo matrícula (sin meses) se genera con concepto "+
  // Matrícula" a secas (sin espacio delante, ver modalRecibo/recalcular);
  // uno con mensualidad de por medio lo lleva como sufijo " + Matrícula".
  // Hay que quitar el que corresponda, si no se duplica al reabrir para editar.
  const conceptoOriginal = r.incluye_matricula
    ? r.concepto.replace(/^\+ Matrícula$/, '').replace(/ \+ Matrícula$/, '')
    : r.concepto;
  // Misma regla que al generar: si OTRO recibo de este alumno ya lleva la
  // matrícula, no se puede añadir también aquí (se cobra una sola vez). El
  // propio recibo que ya la lleva sí puede seguir tocándose (quitarla,
  // corregir el importe...).
  const matriculaEnOtro = S.recibos.some(x => x.alumno_id === r.alumno_id && x.id !== r.id && x.incluye_matricula);
  // Con pagos ya anotados: lo pagado se repartió entre Matrícula y
  // Mensualidad en Ingresos y gastos según la matrícula que tenía el recibo
  // en ese momento, así que no se toca la matrícula; y el nuevo total no
  // puede quedarse por debajo de lo ya pagado.
  const yaPagado = Number(r.importe_parcial) || 0;
  abrirModal(`
  <h2>Editar recibo R-${String(r.referencia).padStart(5, '0')} — ${e(r.alumnos?.nombre || '')}</h2>
  <p class="ayuda">Añade el extra (se suma solo al importe y al concepto) o toca el concepto
  y el importe directamente. El PDF se rehace con los datos nuevos.</p>
  ${yaPagado > 0 ? `<p class="aviso-justificante">Este recibo ya tiene ${formatoImporte(yaPagado)}€ pagados: el importe nuevo tiene que ser mayor que eso, y la matrícula no se puede cambiar (lo pagado ya se repartió en Ingresos y gastos). Si hay que corregir eso, quita antes los pagos en "Pago incompleto".</p>` : ''}
  <div class="grid2">
    <label>Extra (€) — horas de más, material…
      <input id="er-extra" type="number" min="0" step="0.01" placeholder="0"></label>
    <label>Descripción del extra
      <input id="er-extra-desc" placeholder="ej. 2 horas extra"></label>
    <label>Concepto<input id="er-concepto" value="${e(r.concepto)}"></label>
    <label>Importe total (€)<input id="er-importe" type="number" min="0" step="0.01" value="${Number(r.importe)}"></label>
  </div>
  <label class="check-inline" style="margin-top:10px">
    <input type="checkbox" id="er-matricula" ${r.incluye_matricula ? 'checked' : ''} ${matriculaEnOtro || yaPagado > 0 ? 'disabled' : ''}> Añadir matrícula (aparte, va a Ingresos &gt; Matrícula)
    ${matriculaEnOtro ? ' <small>(ya se le cobró en otro recibo suyo — no se puede volver a añadir aquí)</small>' : ''}
  </label>
  <input id="er-importe-matricula" type="number" min="0" step="0.01" placeholder="Importe de la matrícula (€)"
    value="${matriculaOriginal || ''}" ${yaPagado > 0 ? 'disabled' : ''} style="${r.incluye_matricula ? '' : 'display:none'}; margin-top:6px">
  <p class="letras">La cantidad de: <strong id="er-letras"></strong>€</p>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="er-guardar">Guardar cambios</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  const $extra = document.getElementById('er-extra');
  const $desc = document.getElementById('er-extra-desc');
  const $concepto = document.getElementById('er-concepto');
  const $importe = document.getElementById('er-importe');
  const $letras = document.getElementById('er-letras');
  const $matriculaChk = document.getElementById('er-matricula');
  const $matriculaImporte = document.getElementById('er-importe-matricula');

  const recalcular = () => {
    const extra = Number($extra.value) || 0;
    const desc = $desc.value.trim();
    const conMatricula = $matriculaChk.checked;
    const importeMatricula = conMatricula ? (Number($matriculaImporte.value) || 0) : 0;
    $importe.value = (importeBase + extra + importeMatricula) || '';
    $concepto.value = conceptoOriginal + (extra && desc ? ' + ' + desc : '') + (conMatricula ? ' + Matrícula' : '');
    $letras.textContent = importeALetras($importe.value || 0);
  };
  $extra.oninput = recalcular;
  $desc.oninput = recalcular;
  $importe.oninput = () => { $letras.textContent = importeALetras($importe.value || 0); };
  $matriculaChk.onchange = () => {
    $matriculaImporte.style.display = $matriculaChk.checked ? '' : 'none';
    recalcular();
  };
  $matriculaImporte.oninput = recalcular;
  $letras.textContent = importeALetras(Number(r.importe));

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('er-guardar').onclick = async () => {
    const conMatricula = $matriculaChk.checked;
    // Si es solo matrícula (nada de horas extra ni otro concepto), "+
    // Matrícula" ya lo dice todo — no tiene sentido exigir que además se
    // escriba algo. Mismo formato que genera modalRecibo() en este caso
    // (nunca "Matrícula" a secas), para que conceptoOriginal lo reconozca
    // bien si se vuelve a abrir para editar más adelante.
    const concepto = $concepto.value.trim() || (conMatricula ? '+ Matrícula' : '');
    const importe = Number($importe.value);
    if (!concepto || !importe) {
      document.getElementById('m-msg').textContent = 'Concepto e importe son obligatorios.';
      return;
    }
    if (yaPagado > 0 && importe <= yaPagado) {
      document.getElementById('m-msg').textContent = `Ya se han pagado ${formatoImporte(yaPagado)}€: el importe tiene que ser mayor. Si han pagado todo, usa "✓ Cobrado".`;
      return;
    }
    const importeMatricula = conMatricula ? (Number($matriculaImporte.value) || 0) : 0;
    const btn = document.getElementById('er-guardar');
    btn.disabled = true; btn.textContent = 'Guardando…';
    const { error } = await S.sb.from('recibos').update({
      concepto,
      importe,
      importe_letras: importeALetras(importe),
      incluye_matricula: conMatricula,
      importe_matricula: importeMatricula,
      pdf_path: null // el PDF viejo ya no vale: se regenera con los datos nuevos
    }).eq('id', r.id);
    if (error) {
      btn.disabled = false; btn.textContent = 'Guardar cambios';
      document.getElementById('m-msg').textContent = 'Error: ' + error.message;
      return;
    }
    // Igual que al generar un recibo nuevo: si se acaba de marcar la
    // matrícula aquí y la ficha todavía no la tenía, se deja constancia
    // también ahí (insignia "M" + autocompletado del próximo recibo).
    const alumnoDeEste = S.alumnos.find(a => a.id === r.alumno_id);
    if (importeMatricula > 0 && alumnoDeEste && alumnoDeEste.matricula_importe == null) {
      await S.sb.from('alumnos').update({ matricula_importe: importeMatricula }).eq('id', r.alumno_id);
    }
    await Promise.all([cargarRecibos(), cargarAlumnos()]);
    const actualizado = S.recibos.find(x => x.id === r.id);
    if (actualizado) await regenerarPdf(actualizado);
    cerrarModal();
    renderRecibos();
    avisar('Recibo actualizado y PDF regenerado.');
  };
}

// Corregir el importe de un recibo YA cobrado, para el caso de descuadre de
// banco (se cobró 130 y en realidad eran 120): distinto de "Editar recibo"
// (esa es solo para pendientes) — aquí, además de corregir el recibo, se
// corrige también el Ingreso ya contabilizado (el trigger de la base de
// datos solo actualiza Ingresos al pasar A pagado, no si el importe cambia
// estando ya pagado) y, si se quiere, el precio de la ficha (la matrícula ya
// cobrada no se toca; el resto del importe se reparte entre los meses del
// recibo para sacar la mensualidad correcta). Solo para quien tenga
// profesores.puede_corregir_cobros (hoy: Judith y Adrián).
function modalCorregirCobro(r) {
  // Un recibo cobrado mediante pagos parciales (recibo_pagos) deja de tener
  // importe_parcial al completarse, y sus Ingresos son "automatico_parcial"
  // (uno o dos por pago, los crea el trigger al insertar cada pago), no el
  // "automatico" único de un cobro de golpe. Con pagos, al BAJAR el importe se
  // recorta el sobrante empezando por los últimos pagos (borrar un pago borra
  // sus Ingresos en cascada; si solo sobra una parte, se rehace con lo que
  // quede y el trigger recrea su Ingreso); subirlo no se permite aquí.
  const pagosR = S.reciboPagos.filter(p => p.recibo_id === r.id)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const sumaPagos = pagosR.reduce((s, p) => s + Number(p.importe), 0);
  const alumno = S.alumnos.find(a => a.id === r.alumno_id);
  const matriculaFija = Number(r.importe_matricula) || 0;
  const numMeses = (r.periodos || []).length || 1;
  // Solo se propone tocar la ficha si hay una única matrícula mensual: con
  // varias, no hay forma fiable de adivinar a cuál de las asignaturas
  // corresponde este recibo.
  const matriculasMes = (alumno?.matriculas || []).filter(m => m.tipo_tarifa === 'mes');
  const round2 = (n) => Math.round(n * 100) / 100;

  abrirModal(`
  <h2>Corregir importe cobrado — ${e(alumno?.nombre || '')}</h2>
  <p class="ayuda">Para cuando el banco no cuadra con lo que dice el recibo (se cobró de más o de
  menos de lo que se apuntó). Corrige el recibo, el Ingreso que ya se contabilizó
  ${matriculaFija ? `(la matrícula de ${formatoImporte(matriculaFija)}€ no se toca aquí)` : ''}
  y, si quieres, el precio de la ficha.</p>
  <p class="ayuda">R-${String(r.referencia).padStart(5, '0')} · ${e(r.concepto)} · cobrado
  el ${r.fecha_pago ? fmtFecha(String(r.fecha_pago).slice(0, 10)) : '—'}</p>
  ${pagosR.length ? `<p class="ayuda">Se cobró en ${pagosR.length} pagos (${pagosR.map(p => formatoImporte(p.importe) + '€').join(' + ')} = ${formatoImporte(sumaPagos)}€).
  Si bajas el importe, se quita el sobrante de los últimos pagos (y de Ingresos y gastos). No se puede subir por encima de lo ya cobrado.</p>` : ''}
  <label>Importe total cobrado de verdad (€)<input id="cor-importe" type="number" min="0" step="0.01" value="${Number(r.importe)}"></label>
  <p class="ayuda" id="cor-detalle"></p>
  ${matriculasMes.length === 1 ? `
  <label class="check-inline" style="margin-top:8px">
    <input type="checkbox" id="cor-sync-ficha" checked>
    Actualizar también el precio de ${e(matriculasMes[0].asignaturas?.nombre || 'su ficha')} a lo que salga la mensualidad
  </label>` : matriculasMes.length > 1
    ? '<p class="ayuda">Este alumno tiene varias asignaturas mensuales: para no equivocarme de cuál, no toco el precio de la ficha aquí — cámbialo tú a mano si hace falta.</p>'
    : ''}
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="cor-guardar">Guardar corrección</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  const $importe = document.getElementById('cor-importe');
  const $detalle = document.getElementById('cor-detalle');
  const pintarDetalle = () => {
    const total = Number($importe.value) || 0;
    const mensualidad = round2(total - matriculaFija);
    const porMes = round2(mensualidad / numMeses);
    $detalle.textContent = numMeses > 1
      ? `Mensualidad: ${formatoImporte(mensualidad)}€ entre ${numMeses} meses → ${formatoImporte(porMes)}€/mes`
      : `Mensualidad: ${formatoImporte(mensualidad)}€`;
  };
  $importe.oninput = pintarDetalle;
  pintarDetalle();

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('cor-guardar').onclick = async () => {
    const nuevoTotal = Number($importe.value);
    if (!nuevoTotal || nuevoTotal <= 0) {
      document.getElementById('m-msg').textContent = 'Pon un importe válido.';
      return;
    }
    if (nuevoTotal < matriculaFija) {
      document.getElementById('m-msg').textContent = `La matrícula de este recibo ya es ${formatoImporte(matriculaFija)}€: el total no puede ser menor que eso.`;
      return;
    }
    if (pagosR.length && nuevoTotal > round2(sumaPagos)) {
      document.getElementById('m-msg').textContent = `Solo hay ${formatoImporte(sumaPagos)}€ cobrados en los pagos de este recibo: no se puede subir por encima.`;
      return;
    }
    const importeAntes = Number(r.importe);
    const nuevaMensualidad = round2(nuevoTotal - matriculaFija);
    const nuevaTarifaPorMes = round2(nuevaMensualidad / numMeses);
    const btn = document.getElementById('cor-guardar');
    btn.disabled = true; btn.textContent = 'Guardando…';

    const { error } = await S.sb.from('recibos').update({
      importe: nuevoTotal, importe_letras: importeALetras(nuevoTotal), pdf_path: null
    }).eq('id', r.id);
    if (error) {
      btn.disabled = false; btn.textContent = 'Guardar corrección';
      document.getElementById('m-msg').textContent = 'Error: ' + error.message;
      return;
    }

    // El trigger de la base de datos solo crea/borra Ingresos al CAMBIAR de
    // estado (a pagado o desde pagado) — si ya estaba pagado y solo cambia el
    // importe, no se entera solo: hay que corregir aquí el Ingreso de
    // "Mensualidad" que ya se había contabilizado (la Matrícula no se toca).
    if (pagosR.length) {
      let exceso = round2(sumaPagos - nuevoTotal);
      for (const p of [...pagosR].reverse()) {
        if (exceso <= 0) break;
        const importeP = Number(p.importe);
        const { error: errDel } = await S.sb.from('recibo_pagos').delete().eq('id', p.id);
        if (errDel) {
          await Promise.all([cargarRecibos(), cargarFinanzas()]);
          btn.disabled = false; btn.textContent = 'Guardar corrección';
          document.getElementById('m-msg').textContent = 'Se cambió el importe pero no se pudo recortar un pago: ' + errDel.message;
          return;
        }
        if (importeP > exceso) {
          await S.sb.from('recibo_pagos').insert({
            recibo_id: r.id, importe: round2(importeP - exceso), cuenta: p.cuenta, fecha: p.fecha,
            creado_por: S.profesor.id, justificante_enviado_en: p.justificante_enviado_en,
            justificante_enviado_por: p.justificante_enviado_por
          });
          exceso = 0;
        } else {
          exceso = round2(exceso - importeP);
        }
      }
    }
    const { data: movs } = pagosR.length ? { data: null } : await S.sb.from('finanzas_movimientos')
      .select('id').eq('recibo_id', r.id).eq('origen', 'automatico').eq('categoria', 'Mensualidad');
    if (pagosR.length) {
      // Sus Ingresos los llevan los propios pagos (ya recortados arriba).
    } else if (movs && movs.length) {
      await S.sb.from('finanzas_movimientos').update({ importe: nuevaMensualidad }).eq('id', movs[0].id);
    } else if (nuevaMensualidad > 0) {
      await S.sb.from('finanzas_movimientos').insert({
        tipo: 'ingreso', categoria: 'Mensualidad', importe: nuevaMensualidad,
        fecha: r.fecha_pago ? String(r.fecha_pago).slice(0, 10) : fechaISO(new Date()),
        descripcion: 'Recibo R-' + String(r.referencia).padStart(5, '0'), origen: 'automatico',
        recibo_id: r.id, cuenta: r.cuenta
      });
    }

    let matriculaIdSync = null, tarifaAntes = null, tarifaDespues = null;
    const chkFicha = document.getElementById('cor-sync-ficha');
    if (matriculasMes.length === 1 && chkFicha?.checked) {
      matriculaIdSync = matriculasMes[0].id;
      tarifaAntes = matriculasMes[0].tarifa;
      tarifaDespues = nuevaTarifaPorMes;
      await S.sb.from('matriculas').update({
        tarifa: nuevaTarifaPorMes, actualizado_por: S.profesor.id, actualizado_en: new Date().toISOString()
      }).eq('id', matriculaIdSync);
    }

    await S.sb.from('recibos_correcciones').insert({
      recibo_id: r.id, alumno_id: r.alumno_id, corregido_por: S.profesor.id,
      importe_antes: importeAntes, importe_despues: nuevoTotal,
      matricula_id: matriculaIdSync, tarifa_antes: tarifaAntes, tarifa_despues: tarifaDespues
    });

    await Promise.all([cargarRecibos(), cargarAlumnos(), cargarFinanzas(), cargarMovimientosCorrecciones()]);
    const actualizado = S.recibos.find(x => x.id === r.id);
    if (actualizado) await regenerarPdf(actualizado);
    cerrarModal();
    renderRecibos();
    avisar('Recibo corregido' + (tarifaDespues != null ? ' y precio de la ficha actualizado.' : '.'));
  };
}

async function exportarRecibosCsv() {
  const csv = aCsv(recibosFiltrados(), [
    { titulo: 'Referencia', valor: r => 'R-' + String(r.referencia).padStart(5, '0') },
    { titulo: 'Fecha emisión', valor: r => r.fecha_emision },
    { titulo: 'Alumno', valor: r => r.alumnos?.nombre },
    { titulo: 'Profesor', valor: r => r.profesor_titular_nombre || r.profesores?.nombre || '' },
    { titulo: 'Concepto', valor: r => r.concepto },
    { titulo: 'Importe', valor: r => r.importe },
    { titulo: 'Importe en letras', valor: r => r.importe_letras },
    { titulo: 'Estado', valor: r => r.estado },
    { titulo: 'Fecha de pago', valor: r => r.fecha_pago ? String(r.fecha_pago).slice(0, 10) : '' },
    { titulo: 'Enviado por WhatsApp', valor: r => r.fecha_envio_whatsapp }
  ]);
  const ruta = await window.api.saveCsv(csv, 'recibos_curiosamente.csv');
  if (ruta) avisar('CSV guardado en ' + ruta);
}

// ---------------------------------------------------------------- notas (pósits)

const COLORES_POSIT = ['#FFF59D', '#FFCC80', '#F8BBD0', '#C5E1A5', '#B3E5FC', '#E1BEE7'];

function renderNotas() {
  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <p class="ayuda">Apuntes rápidos, solo tuyos. Se guardan solos al dejar de escribir.</p>
    <span class="flex1"></span>
    <button class="btn primario" id="btn-nueva-nota">+ Añadir nota</button>
  </div>
  ${S.notas.length === 0 ? `<div class="vacio">No tienes notas.<br>
    <small>Crea la primera con “+ Añadir nota”.</small></div>` : `
  <div class="posits">
    ${S.notas.map(n => `
    <div class="posit" style="background:${e(n.color || COLORES_POSIT[0])}">
      <button class="posit-borrar" data-borrar-nota="${n.id}" title="Borrar nota">✕</button>
      <textarea data-nota="${n.id}" placeholder="Escribe aquí…">${e(n.texto)}</textarea>
      <div class="posit-fecha">${e(String(n.created_at).slice(0, 10).split('-').reverse().join('/'))}</div>
    </div>`).join('')}
  </div>`}`;

  document.getElementById('btn-nueva-nota').onclick = async () => {
    const color = COLORES_POSIT[Math.floor(Math.random() * COLORES_POSIT.length)];
    const { error } = await S.sb.from('notas').insert({ profesor_id: S.profesor.id, texto: '', color });
    if (error) return avisar('Error al crear la nota: ' + error.message, true);
    await cargarNotas();
    renderNotas();
    document.querySelector('.posit textarea')?.focus();
  };

  document.querySelectorAll('[data-nota]').forEach(t => {
    // Guardado automático al dejar de escribir (1 s) o al salir del pósit.
    let temporizador;
    const guardar = async () => {
      const nota = S.notas.find(n => n.id === t.dataset.nota);
      if (!nota || nota.texto === t.value) return;
      nota.texto = t.value;
      await S.sb.from('notas').update({ texto: t.value }).eq('id', t.dataset.nota);
    };
    t.oninput = () => { clearTimeout(temporizador); temporizador = setTimeout(guardar, 1000); };
    t.onblur = () => { clearTimeout(temporizador); guardar(); };
  });

  document.querySelectorAll('[data-borrar-nota]').forEach(b => b.onclick = async () => {
    const nota = S.notas.find(n => n.id === b.dataset.borrarNota);
    if (nota?.texto.trim() && !(await confirmarAccion('¿Borrar esta nota?'))) return;
    await S.sb.from('notas').delete().eq('id', b.dataset.borrarNota);
    await cargarNotas();
    renderNotas();
  });
}

// ---------------------------------------------------------------- profesores (solo admin)

// Para elegir "por profesor" en un filtro o asignar quién da una clase: solo
// profesores que de verdad dan clase (algunos admins llevan la gestión pero
// no tienen asignaturas propias). La pestaña Profesores, que gestiona a todo
// el personal, no usa esta lista — usa S.profesores directamente.
function profesoresActivos() {
  return S.profesores.filter(p => p.estado !== 'baja' && p.da_clases !== false);
}

// Un profesor normal (no admin) también entra aquí, pero con una vista
// reducida: ve la lista de todos (para organizarse entre ellos: quién da
// qué), y solo puede editar SU PROPIA fila, y solo sus asignaturas — nada
// de crear profesores, tocar admin/contraseña/baja de nadie, ni ver la
// pestaña "Baja". modalEditarProfesor() recibe ese límite y ajusta lo que
// enseña y lo que deja guardar; la RLS (profesor_asignaturas_propias) es la
// que de verdad lo garantiza en el servidor.
function renderProfesores() {
  const esAdmin = S.profesor?.es_admin;
  const sub = esAdmin ? (S.vistaProfes || 'activos') : 'activos';
  if (sub === 'asignaturas') return renderAsignaturasSueltas();
  const lista = S.profesores.filter(p => (sub === 'baja' ? p.estado === 'baja' : p.estado !== 'baja'));
  const nBajas = S.profesores.filter(p => p.estado === 'baja').length;
  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    ${esAdmin ? `<div class="segmentos">
      <button class="seg ${sub === 'activos' ? 'activo' : ''}" data-sub-prof="activos">Activos</button>
      <button class="seg ${sub === 'baja' ? 'activo' : ''}" data-sub-prof="baja">Baja${nBajas ? ` (${nBajas})` : ''}</button>
      <button class="seg" data-sub-prof="asignaturas">Asignaturas</button>
    </div>` : ''}
    <p class="ayuda">${sub === 'baja'
      ? 'Sin acceso a la app. Sus recibos, clases y datos se conservan.'
      : esAdmin ? 'Profesores con acceso a la app. Cada uno ve solo sus asignaturas.'
      : 'Así se organiza toda la academia: qué asignaturas da cada profesor. Solo puedes editar las tuyas.'}</p>
    <span class="flex1"></span>
    ${esAdmin ? `<button class="btn primario" id="btn-nuevo-prof">+ Nuevo profesor</button>` : ''}
  </div>
  ${lista.length === 0 ? `<div class="vacio">${sub === 'baja' ? 'No hay profesores de baja.' : 'No hay profesores.'}</div>` : `
  <table>
    <thead><tr><th>Profesor</th><th>Email de acceso</th><th>Asignaturas</th><th></th></tr></thead>
    <tbody>
    ${lista.map(p => {
      const asigs = S.profAsig.filter(x => x.profesor_id === p.id)
        .map(x => S.asignaturas.find(a => a.id === x.asignatura_id))
        .filter(Boolean);
      return `<tr class="${p.estado === 'baja' ? 'apagado' : ''}">
      <td><strong>${e(p.nombre)}</strong>${p.es_desarrollador ? ' <span class="chip desarrollador">Desarrollador</span>' : (p.es_admin ? ' <span class="chip activo">admin</span>' : '')}
        ${p.estado === 'baja' ? ' <span class="chip baja">baja</span>' : ''}</td>
      <td>${e(p.email)}</td>
      <td>${asigs.length ? asigs.map(a => {
          const c = colorArea(a);
          return `<span class="chip-asig" style="background:${c.fondo}; border-left:3px solid ${c.borde}">${e(a.nombre)}</span>`;
        }).join(' ')
        : (p.es_admin ? '<small>Todas (administrador)</small>' : '<small>Sin asignaturas (ve todas)</small>')}</td>
      <td class="acciones">
        ${p.estado === 'baja'
          ? (esAdmin ? `<button class="btn chico" data-reactivar-prof="${p.id}">Reactivar</button>
             <button class="btn chico liso peligro" data-borrar-prof="${p.id}" title="Borrar ficha definitivamente (no afecta a sus recibos, clases ni movimientos ya registrados)">Borrar</button>` : '')
          : (p.id === S.profesor.id
            ? `<button class="btn chico liso" data-editar-mis-asig="${p.id}">Editar mis asignaturas</button>`
            : (esAdmin
              ? `<button class="btn chico liso" data-editar-prof="${p.id}">Editar</button>` : ''))}
      </td>
    </tr>`;
    }).join('')}
    </tbody>
  </table>`}`;

  document.querySelectorAll('[data-sub-prof]').forEach(b => b.onclick = () => {
    S.vistaProfes = b.dataset.subProf;
    renderProfesores();
  });
  const btnNuevo = document.getElementById('btn-nuevo-prof');
  if (btnNuevo) btnNuevo.onclick = () => modalNuevoProfesor();
  document.querySelectorAll('[data-editar-prof]').forEach(b =>
    b.onclick = () => modalEditarProfesor(S.profesores.find(p => p.id === b.dataset.editarProf)));
  document.querySelectorAll('[data-editar-mis-asig]').forEach(b =>
    b.onclick = () => modalEditarProfesor(S.profesores.find(p => p.id === b.dataset.editarMisAsig), true));
  document.querySelectorAll('[data-reactivar-prof]').forEach(b => b.onclick = async () => {
    const p = S.profesores.find(x => x.id === b.dataset.reactivarProf);
    if (!(await confirmarAccion(`¿Reactivar a ${p.nombre}? Recuperará su acceso a la app con su misma contraseña.`))) return;
    const { error } = await S.sb.rpc('cambiar_estado_profesor', { p_profesor: p.id, p_estado: 'activo' });
    if (error) return avisar('Error: ' + error.message, true);
    await cargarTodo();
    renderProfesores();
    avisar(`${p.nombre} reactivado: ya puede entrar de nuevo.`);
  });
  document.querySelectorAll('[data-borrar-prof]').forEach(b => b.onclick = async () => {
    const p = S.profesores.find(x => x.id === b.dataset.borrarProf);
    if (!(await confirmarAccion(`¿Borrar definitivamente la ficha de ${p?.nombre || 'este profesor'}? Sus recibos y movimientos de finanzas ya registrados se conservan (quedan como "profesor eliminado"), pero esta acción no se puede deshacer.`))) return;
    const { error } = await S.sb.rpc('borrar_profesor', { p_profesor: b.dataset.borrarProf });
    if (error) {
      return avisar(error.code === '23503'
        ? 'No se puede borrar: todavía tiene clases asignadas. Bórralas o reasígnalas a otro profesor primero.'
        : 'Error: ' + error.message, true);
    }
    await cargarTodo();
    renderProfesores();
    avisar('Profesor borrado definitivamente.');
  });
}

// Pestaña "Asignaturas" dentro de Profesores (solo admin): crearlas sueltas,
// sin tener que pasar por dar de alta o editar a un profesor concreto —
// así ya están listas para elegir tanto al crear un profesor nuevo como al
// editar las propias. Antes solo se podían crear desde dentro de esos dos
// sitios (bloqueAsignaturas(), que sigue existiendo para marcar/desmarcar
// cuáles imparte cada uno).
function filaAsignaturaSuelta(a) {
  const c = colorArea(a);
  const nUsan = S.profAsig.filter(x => x.asignatura_id === a.id).length;
  return `<tr>
    <td><span class="chip-asig" style="background:${c.fondo}; border-left:3px solid ${c.borde}">${e(a.nombre)}</span></td>
    <td><small class="ayuda">${nUsan ? `${nUsan} profesor${nUsan === 1 ? '' : 'es'}` : 'sin profesores todavía'}</small></td>
    <td class="acciones">
      <button class="btn chico liso" data-editar-asig-suelta="${a.id}">Editar</button>
      <button class="btn chico liso peligro" data-borrar-asig-suelta="${a.id}">Borrar</button>
    </td>
  </tr>`;
}
function listaAsignaturasSueltasHtml() {
  if (!S.asignaturas.length) return '<div class="vacio">Todavía no hay ninguna asignatura.</div>';
  return `<table>
    <thead><tr><th>Asignatura</th><th>La dan</th><th></th></tr></thead>
    <tbody id="asig-tbody">${S.asignaturas.map(filaAsignaturaSuelta).join('')}</tbody>
  </table>`;
}
function activarBorrarAsignaturaSuelta() {
  document.querySelectorAll('[data-editar-asig-suelta]').forEach(b => b.onclick = () =>
    modalEditarAsignatura(S.asignaturas.find(a => a.id === Number(b.dataset.editarAsigSuelta))));
  document.querySelectorAll('[data-borrar-asig-suelta]').forEach(b => b.onclick = async () => {
    const id = Number(b.dataset.borrarAsigSuelta);
    const asig = S.asignaturas.find(a => a.id === id);
    if (!(await confirmarAccion(`¿Borrar la asignatura "${asig?.nombre || ''}" de toda la academia? Solo se puede borrar si ningún alumno está matriculado en ella ni hay clases suyas.`))) return;
    const { error } = await S.sb.from('asignaturas').delete().eq('id', id);
    const $msg = document.getElementById('asig-msg');
    if (error) {
      $msg.textContent = error.code === '23503'
        ? 'No se puede borrar: todavía hay alumnos matriculados o clases con esta asignatura.'
        : 'Error al borrar la asignatura: ' + error.message;
      return;
    }
    $msg.textContent = '';
    S.asignaturas = S.asignaturas.filter(a => a.id !== id);
    S.profAsig = S.profAsig.filter(x => x.asignatura_id !== id);
    document.getElementById('asig-lista').innerHTML = listaAsignaturasSueltasHtml();
    activarBorrarAsignaturaSuelta();
    avisar(`Asignatura "${asig?.nombre || ''}" borrada.`);
  });
}

// Editar nombre y/o color de una asignatura ya existente — hasta ahora
// solo se podía elegir al crearla; si se ponía mal el nombre o el color no
// tocaba de gustar, la única forma de arreglarlo era borrarla y crearla de
// nuevo (perdiendo el "la dan X profesores" — de hecho no se podía borrar
// si algún profesor ya la tenía marcada). Cambia el nombre/color en
// `asignaturas` directamente: los chips en cualquier otro sitio de la app
// (matrículas, lista de profesores…) lo recogen solos en el próximo
// repintado, sin nada más que tocar.
function modalEditarAsignatura(asig) {
  abrirModal(`
  <h2>Editar asignatura</h2>
  <div class="fila-horario">
    <input id="ea-nombre" value="${e(asig.nombre)}" style="flex:1">
    <label class="color-swatch color-personalizado" title="Color de la asignatura">
      🎨<input type="color" id="ea-color" value="${asig.color || COLORES_CLASE[0]}">
    </label>
  </div>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="ea-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('ea-guardar').onclick = async () => {
    const nombre = document.getElementById('ea-nombre').value.trim();
    const color = document.getElementById('ea-color').value;
    const $msg = document.getElementById('m-msg');
    if (!nombre) { $msg.textContent = 'Escribe un nombre.'; return; }
    const { data, error } = await S.sb.from('asignaturas').update({ nombre, color }).eq('id', asig.id).select('*').single();
    if (error) {
      $msg.textContent = error.code === '23505' || /duplicate/.test(error.message)
        ? 'Ya existe una asignatura con ese nombre.'
        : 'Error al guardar: ' + error.message;
      return;
    }
    const i = S.asignaturas.findIndex(a => a.id === asig.id);
    if (i !== -1) S.asignaturas[i] = data;
    cerrarModal();
    renderAsignaturasSueltas();
    avisar('Asignatura actualizada.');
  };
}
function renderAsignaturasSueltas() {
  const nBajas = S.profesores.filter(p => p.estado === 'baja').length;
  const colorInicial = COLORES_CLASE[Math.floor(Math.random() * COLORES_CLASE.length)];
  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <div class="segmentos">
      <button class="seg" data-sub-prof="activos">Activos</button>
      <button class="seg" data-sub-prof="baja">Baja${nBajas ? ` (${nBajas})` : ''}</button>
      <button class="seg activo" data-sub-prof="asignaturas">Asignaturas</button>
    </div>
    <p class="ayuda">Se crean sueltas, listas para elegir al dar de alta un profesor o al editar tus propias asignaturas.</p>
  </div>
  <div id="asig-lista">${listaAsignaturasSueltasHtml()}</div>
  <div class="fila-horario" style="margin-top:12px">
    <input id="asig-nueva-nombre" placeholder="ej. Latín — clases particulares">
    <label class="color-swatch color-personalizado" title="Color de la asignatura">
      🎨<input type="color" id="asig-nueva-color" value="${colorInicial}">
    </label>
    <button type="button" class="btn chico" id="asig-crear">+ Crear asignatura</button>
  </div>
  <p id="asig-msg" class="error"></p>`;

  document.querySelectorAll('[data-sub-prof]').forEach(b => b.onclick = () => {
    S.vistaProfes = b.dataset.subProf;
    renderProfesores();
  });
  activarBorrarAsignaturaSuelta();
  const $nombre = document.getElementById('asig-nueva-nombre');
  const $color = document.getElementById('asig-nueva-color');
  const crear = async () => {
    const nombre = $nombre.value.trim();
    if (!nombre) return;
    const { data, error } = await S.sb.from('asignaturas').insert({ nombre, color: $color.value }).select('*').single();
    const $msg = document.getElementById('asig-msg');
    if (error) {
      $msg.textContent = error.code === '23505' || /duplicate/.test(error.message)
        ? 'Ya existe una asignatura con ese nombre.'
        : 'Error al crear la asignatura: ' + error.message;
      return;
    }
    $msg.textContent = '';
    S.asignaturas.push(data);
    document.getElementById('asig-lista').innerHTML = listaAsignaturasSueltasHtml();
    activarBorrarAsignaturaSuelta();
    $nombre.value = '';
    $color.value = COLORES_CLASE[Math.floor(Math.random() * COLORES_CLASE.length)];
    avisar(`Asignatura "${data.nombre}" creada.`);
  };
  document.getElementById('asig-crear').onclick = crear;
  $nombre.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); crear(); } };
}

function emailSugerido(nombre) {
  const limpio = String(nombre || '').trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');
  return limpio ? limpio + '@curiosamente.es' : '';
}

function passwordSugerida() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let p = '';
  const azar = new Uint32Array(10);
  crypto.getRandomValues(azar);
  for (const n of azar) p += letras[n % letras.length];
  return p + '!';
}

function checkboxesAsignaturas(marcadas = new Set(), puedeGestionar = true) {
  return S.asignaturas.map(a => {
    const c = colorArea(a);
    return `<label class="mes" style="border-left:3px solid ${c.borde}">
      <input type="checkbox" data-p-asig="${a.id}" ${marcadas.has(a.id) ? 'checked' : ''}> ${e(a.nombre)}
      ${puedeGestionar ? `<button type="button" class="btn chico liso peligro" data-borrar-asig="${a.id}" title="Borrar esta asignatura de la academia">✕</button>` : ''}</label>`;
  }).join('');
}

function asignaturasMarcadas() {
  return [...document.querySelectorAll('[data-p-asig]:checked')].map(ch => Number(ch.dataset.pAsig));
}

// Bloque de checkboxes + creación de asignaturas nuevas (para el alta/edición
// de profesores): así una materia nueva no tiene que "compartirse" con nadie.
// El color se elige al crearla (se usa luego en los chips de matrícula y en
// esta misma lista); por defecto sale uno al azar de la paleta de Clases,
// para no dejarlo siempre en negro.
// puedeGestionar=false (un profesor normal editando SUS PROPIAS asignaturas,
// ver modalEditarProfesor) quita el borrar y el crear — solo puede marcar o
// desmarcar entre las que ya existen; crear/borrar asignaturas de la
// academia entera sigue siendo cosa del admin.
function bloqueAsignaturas(marcadas = new Set(), puedeGestionar = true) {
  const colorInicial = COLORES_CLASE[Math.floor(Math.random() * COLORES_CLASE.length)];
  return `
  <div class="lista-alumnos" id="p-asigs">${checkboxesAsignaturas(marcadas, puedeGestionar)}</div>
  ${puedeGestionar ? `<div class="fila-horario" style="margin-top:8px">
    <input id="p-nueva-asig" placeholder="¿Materia nueva? ej. Latín — clases particulares">
    <label class="color-swatch color-personalizado" title="Color de la asignatura">
      🎨<input type="color" id="p-nueva-asig-color" value="${colorInicial}">
    </label>
    <button type="button" class="btn chico" id="p-crear-asig">+ Crear asignatura</button>
  </div>` : ''}`;
}

// Vuelve a pintar la lista de asignaturas conservando las que ya estuvieran
// marcadas, y reengancha tanto el checkbox como el botón de borrar de cada
// fila (hace falta llamarla cada vez que se repinta #p-asigs).
function repintarAsignaturas(marcadas, puedeGestionar = true) {
  document.getElementById('p-asigs').innerHTML = checkboxesAsignaturas(marcadas, puedeGestionar);
  activarBotonesBorrarAsignatura();
}

function activarBotonesBorrarAsignatura() {
  document.querySelectorAll('[data-borrar-asig]').forEach(b => b.onclick = async (ev) => {
    ev.preventDefault();
    const id = Number(b.dataset.borrarAsig);
    const asig = S.asignaturas.find(a => a.id === id);
    if (!(await confirmarAccion(`¿Borrar la asignatura "${asig?.nombre || ''}" de toda la academia? Solo se puede borrar si ningún alumno está matriculado en ella ni hay clases suyas.`))) return;
    const marcadasAhora = new Set(asignaturasMarcadas());
    const { error } = await S.sb.from('asignaturas').delete().eq('id', id);
    if (error) {
      document.getElementById('m-msg').textContent = error.code === '23503'
        ? 'No se puede borrar: todavía hay alumnos matriculados o clases con esta asignatura.'
        : 'Error al borrar la asignatura: ' + error.message;
      return;
    }
    document.getElementById('m-msg').textContent = '';
    S.asignaturas = S.asignaturas.filter(a => a.id !== id);
    marcadasAhora.delete(id);
    repintarAsignaturas(marcadasAhora);
    avisar(`Asignatura "${asig?.nombre || ''}" borrada.`);
  });
}

function activarCreacionAsignatura() {
  const $in = document.getElementById('p-nueva-asig');
  const $color = document.getElementById('p-nueva-asig-color');
  activarBotonesBorrarAsignatura();
  if (!$in) return; // modo restringido (profesor editando sus propias asignaturas): no hay bloque de crear
  const crear = async () => {
    const nombre = $in.value.trim();
    if (!nombre) return;
    const marcadasAhora = new Set(asignaturasMarcadas());
    const { data, error } = await S.sb.from('asignaturas').insert({ nombre, color: $color.value }).select('*').single();
    if (error) {
      document.getElementById('m-msg').textContent =
        error.code === '23505' || /duplicate/.test(error.message)
          ? 'Ya existe una asignatura con ese nombre.'
          : 'Error al crear la asignatura: ' + error.message;
      return;
    }
    document.getElementById('m-msg').textContent = '';
    S.asignaturas.push(data);
    marcadasAhora.add(data.id); // la nueva queda marcada para este profesor
    repintarAsignaturas(marcadasAhora);
    $in.value = '';
    $color.value = COLORES_CLASE[Math.floor(Math.random() * COLORES_CLASE.length)];
    avisar(`Asignatura "${data.nombre}" creada y marcada.`);
  };
  document.getElementById('p-crear-asig').onclick = crear;
  $in.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); crear(); } };
}

function modalNuevoProfesor() {
  abrirModal(`
  <h2>Nuevo profesor</h2>
  <p class="ayuda">Se crea su usuario con el email de la academia y su contraseña, y podrá entrar
  desde cualquier equipo. Solo verá los alumnos y clases de sus asignaturas.</p>
  <div class="grid2">
    <label>Nombre *<input id="p-nombre" placeholder="ej. Lucía"></label>
    <label>Email de acceso *<input id="p-email" placeholder="lucia@curiosamente.es"></label>
    <label>Contraseña * (mín. 8)<input id="p-pass" value="${e(passwordSugerida())}"></label>
  </div>
  <h3 class="seccion">Asignaturas que imparte *</h3>
  ${bloqueAsignaturas()}
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="p-crear">Crear profesor</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  activarCreacionAsignatura();
  const $nombre = document.getElementById('p-nombre');
  const $email = document.getElementById('p-email');
  let emailTocado = false;
  $email.oninput = () => { emailTocado = true; };
  $nombre.oninput = () => { if (!emailTocado) $email.value = emailSugerido($nombre.value); };

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('p-crear').onclick = async () => {
    const nombre = $nombre.value.trim();
    const email = $email.value.trim().toLowerCase();
    const pass = document.getElementById('p-pass').value;
    const asigs = asignaturasMarcadas();
    const btn = document.getElementById('p-crear');
    btn.disabled = true; btn.textContent = 'Creando…';
    const { error } = await S.sb.rpc('crear_profesor', {
      p_nombre: nombre, p_email: email, p_password: pass, p_asignaturas: asigs
    });
    if (error) {
      btn.disabled = false; btn.textContent = 'Crear profesor';
      document.getElementById('m-msg').textContent = error.message;
      return;
    }
    cerrarModal();
    await cargarTodo();
    renderMain();
    abrirModal(`
    <h2>Profesor creado ✓</h2>
    <p>Apunta y entrégale sus credenciales de acceso:</p>
    <p class="letras">Email: <strong>${e(email)}</strong><br>Contraseña: <strong>${e(pass)}</strong></p>
    <p class="ayuda">Podrá entrar desde cualquier equipo de la academia con estos datos.</p>
    <div class="pie-modal"><button class="btn primario" id="m-cancelar">Entendido</button></div>`);
    document.getElementById('m-cancelar').onclick = cerrarModal;
  };
}

// soloAsignaturas=true: un profesor normal editando SU PROPIA fila (desde
// "Editar mis asignaturas" en renderProfesores) — solo ve y puede tocar el
// bloque de asignaturas, nada de admin/contraseña/baja de nadie. La RLS
// (profesor_asignaturas_propias) es la que de verdad lo impide por la API
// directa; esto es solo para no enseñarle controles que igualmente le
// rechazaría el servidor.
function modalEditarProfesor(prof, soloAsignaturas = false) {
  const marcadas = new Set(S.profAsig.filter(x => x.profesor_id === prof.id).map(x => x.asignatura_id));
  abrirModal(`
  <h2>${soloAsignaturas ? 'Mis asignaturas' : `Editar — ${e(prof.nombre)}`}</h2>
  <p class="ayuda">${e(prof.email)}</p>
  <h3 class="seccion">Asignaturas que imparte</h3>
  ${bloqueAsignaturas(marcadas, !soloAsignaturas)}
  ${soloAsignaturas ? '' : `
  <h3 class="seccion">Permisos</h3>
  <p class="ayuda">${prof.es_admin
    ? 'Es <strong>administrador</strong>: ve y gestiona todo (alumnos, recibos, finanzas y profesores).'
    : 'Profesor normal: solo ve sus propias asignaturas y alumnos.'}</p>
  <button class="btn liso" id="p-admin">${prof.es_admin ? 'Quitar administrador' : 'Hacer administrador'}</button>
  <h3 class="seccion">Cambiar contraseña (opcional)</h3>
  <label>Nueva contraseña (mín. 8; en blanco = no cambiar)<input id="p-pass"></label>`}
  <div class="pie-modal">
    ${soloAsignaturas ? '' : '<button class="btn liso peligro" id="p-baja">Dar de baja</button>'}
    <span class="flex1"></span>
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="p-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  activarCreacionAsignatura();
  if (!soloAsignaturas) {
    document.getElementById('p-admin').onclick = async () => {
      const nuevo = !prof.es_admin;
      const msg = nuevo
        ? `¿Hacer administrador a ${prof.nombre}? Podrá ver y gestionar todo: alumnos, recibos, finanzas y profesores. Si tiene la app abierta, se le pedirá reiniciarla.`
        : `¿Quitar el admin a ${prof.nombre}? Dejará de ver finanzas y la gestión de profesores, y solo verá sus propias asignaturas. Si tiene la app abierta, se le pedirá reiniciarla.`;
      if (!(await confirmarAccion(msg))) return;
      const { error } = await S.sb.rpc('cambiar_admin_profesor', { p_profesor: prof.id, p_es_admin: nuevo });
      if (error) {
        document.getElementById('m-msg').textContent = 'Error: ' + error.message;
        return;
      }
      cerrarModal();
      await cargarTodo();
      renderProfesores();
      avisar(`${prof.nombre} ${nuevo ? 'ya es administrador' : 'ya no es administrador'}.`);
    };
    document.getElementById('p-baja').onclick = async () => {
      if (!(await confirmarAccion(`¿Dar de baja a ${prof.nombre}? No podrá volver a entrar en la app hasta que lo reactives. Sus recibos, clases y datos se conservan.`))) return;
      const { error } = await S.sb.rpc('cambiar_estado_profesor', { p_profesor: prof.id, p_estado: 'baja' });
      if (error) {
        document.getElementById('m-msg').textContent = 'Error: ' + error.message;
        return;
      }
      cerrarModal();
      await cargarTodo();
      S.vistaProfes = 'baja';
      renderProfesores();
      avisar(`${prof.nombre} dado de baja: su acceso queda bloqueado.`);
    };
  }

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('p-guardar').onclick = async () => {
    const asigs = asignaturasMarcadas();
    if (!asigs.length) {
      document.getElementById('m-msg').textContent = 'Elige al menos una asignatura.';
      return;
    }
    // Este modal carga las asignaturas marcadas UNA VEZ al abrirse y no se
    // entera si alguien más las cambia mientras tanto (dos admins editando
    // casi a la vez, o el mismo profesor en dos ventanas): Guardar borraba
    // y volvía a escribir todo según lo que hubiera en PANTALLA, así que el
    // segundo que guardaba pisaba sin avisar lo que el primero acababa de
    // guardar de verdad. Bug real, reportado en vivo (le pasó a Dani).
    // Arreglado con una comprobación de "sigue siendo lo mismo que había al
    // abrir": si no, no se guarda nada y se avisa a reabrir el modal.
    const { data: actuales, error: errActuales } = await S.sb.from('profesor_asignaturas')
      .select('asignatura_id').eq('profesor_id', prof.id);
    if (errActuales) {
      document.getElementById('m-msg').textContent = 'Error: ' + errActuales.message;
      return;
    }
    const idsActuales = new Set((actuales || []).map(x => x.asignatura_id));
    const cambiadoPorOtro = idsActuales.size !== marcadas.size || [...idsActuales].some(id => !marcadas.has(id));
    if (cambiadoPorOtro) {
      document.getElementById('m-msg').textContent =
        'Alguien más ha cambiado las asignaturas de este profesor mientras estaba abierto. Cierra y vuelve a abrir para verlas actualizadas y editarlas de nuevo.';
      return;
    }
    await S.sb.from('profesor_asignaturas').delete().eq('profesor_id', prof.id);
    const { error } = await S.sb.from('profesor_asignaturas')
      .insert(asigs.map(id => ({ profesor_id: prof.id, asignatura_id: id })));
    if (error) {
      document.getElementById('m-msg').textContent = 'Error: ' + error.message;
      return;
    }
    const pass = soloAsignaturas ? '' : document.getElementById('p-pass').value;
    if (pass) {
      const { error: ep } = await S.sb.rpc('cambiar_password_profesor', { p_profesor: prof.id, p_password: pass });
      if (ep) {
        document.getElementById('m-msg').textContent = 'Asignaturas guardadas, pero la contraseña falló: ' + ep.message;
        return;
      }
    }
    cerrarModal();
    await cargarTodo();
    renderProfesores();
    avisar(soloAsignaturas ? 'Tus asignaturas se han actualizado.' : 'Profesor actualizado.');
  };
}

// ---------------------------------------------------------------- ajustes

// Agrupa todas las matrículas de la academia por asignatura + tipo de tarifa,
// para poder cambiar el precio de todos los alumnos matriculados de una vez
// en lugar de editarlos uno a uno.
function gruposDeTarifa() {
  const mapa = new Map();
  for (const a of S.alumnos) {
    for (const m of a.matriculas || []) {
      const clave = m.asignatura_id + '|' + m.tipo_tarifa;
      if (!mapa.has(clave)) {
        mapa.set(clave, {
          asignatura_id: m.asignatura_id,
          asignatura: m.asignaturas?.nombre || S.asignaturas.find(x => x.id === m.asignatura_id)?.nombre || '',
          tipo_tarifa: m.tipo_tarifa,
          tarifas: []
        });
      }
      mapa.get(clave).tarifas.push(Number(m.tarifa));
    }
  }
  return [...mapa.values()].sort((a, b) =>
    a.asignatura.localeCompare(b.asignatura) || a.tipo_tarifa.localeCompare(b.tipo_tarifa));
}

function renderGruposTarifa() {
  const grupos = gruposDeTarifa();
  if (!grupos.length) return '<p class="ayuda">Todavía no hay alumnos matriculados.</p>';
  return `<div class="tabla-wrap"><table>
    <thead><tr><th>Asignatura</th><th>Tarifa</th><th>Alumnos</th><th>Precio actual</th><th></th></tr></thead>
    <tbody>
    ${grupos.map(g => {
      const min = Math.min(...g.tarifas), max = Math.max(...g.tarifas);
      const precio = min === max ? `${formatoImporte(min)}€` : `${formatoImporte(min)}–${formatoImporte(max)}€`;
      return `<tr>
        <td>${e(g.asignatura)}</td>
        <td>${g.tipo_tarifa === 'clase' ? '€/clase' : '€/mes'}</td>
        <td>${g.tarifas.length}</td>
        <td>${precio}</td>
        <td class="acciones"><button class="btn chico" data-cambiar-tarifa="${g.asignatura_id}|${g.tipo_tarifa}">Cambiar precio</button></td>
      </tr>`;
    }).join('')}
    </tbody>
  </table></div>`;
}

function modalCambiarTarifaAsignatura(asignaturaId, tipoTarifa) {
  const g = gruposDeTarifa().find(x => x.asignatura_id === asignaturaId && x.tipo_tarifa === tipoTarifa);
  if (!g) return;
  const n = g.tarifas.length;
  const min = Math.min(...g.tarifas), max = Math.max(...g.tarifas);
  const precioActual = min === max ? `${formatoImporte(min)}€` : `${formatoImporte(min)}–${formatoImporte(max)}€`;

  abrirModal(`
  <h2>Cambiar precio — ${e(g.asignatura)}</h2>
  <p class="ayuda">Afecta a los <strong>${n}</strong> alumno${n === 1 ? '' : 's'} matriculados en esta
  asignatura con tarifa ${g.tipo_tarifa === 'clase' ? 'por clase' : 'mensual'}.
  Precio actual: ${precioActual}.</p>
  <label>Nuevo precio (€)<input id="ct-precio" type="number" min="0" step="5"></label>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="ct-guardar">Aplicar a los ${n} alumnos</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('ct-guardar').onclick = async () => {
    const nuevo = Number(document.getElementById('ct-precio').value);
    if (!nuevo || nuevo <= 0) {
      document.getElementById('m-msg').textContent = 'Introduce un precio válido.';
      return;
    }
    if (!(await confirmarAccion(`¿Cambiar el precio de "${g.asignatura}" (${g.tipo_tarifa === 'clase' ? '€/clase' : '€/mes'}) a ${formatoImporte(nuevo)}€ para los ${n} alumnos matriculados? Los recibos ya generados no cambian, solo los que se generen a partir de ahora.`))) return;
    const btn = document.getElementById('ct-guardar');
    btn.disabled = true; btn.textContent = 'Aplicando…';
    const { error } = await S.sb.from('matriculas')
      .update({ tarifa: nuevo })
      .eq('asignatura_id', asignaturaId)
      .eq('tipo_tarifa', tipoTarifa);
    if (error) {
      btn.disabled = false; btn.textContent = `Aplicar a los ${n} alumnos`;
      document.getElementById('m-msg').textContent = 'Error: ' + error.message;
      return;
    }
    cerrarModal();
    await cargarAlumnos();
    renderAjustes();
    avisar(`Precio actualizado para ${n} alumno${n === 1 ? '' : 's'}.`);
  };
}

// ---------------------------------------------------------------- ingresos y gastos (solo admin)

function claveMesFecha(fechaIso) {
  return String(fechaIso || '').slice(0, 7);
}

// Curso académico "2025-2026": empieza en septiembre de 2025, termina en julio de 2026.
// Agosto se considera parte del curso que termina (mes de descanso, fuera de la rejilla anual).
function cursoDeClaveMes(claveMes) {
  const [anio, mes] = claveMes.split('-').map(Number);
  const inicio = mes >= 9 ? anio : anio - 1;
  return `${inicio}-${inicio + 1}`;
}

function cursoActual() {
  const hoy = new Date();
  return cursoDeClaveMes(`${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`);
}

// Las 12 claves 'YYYY-MM' del curso, en orden: septiembre → agosto. Incluye
// agosto (no solo hasta julio) porque cursoDeClaveMes() también lo cuenta
// como parte del curso que termina — si no, el dinero de agosto (recibos de
// julio que se cobran en agosto, gastos de agosto…) desaparecería del cierre
// de año, del Excel exportado y de las tarjetas de totales.
function mesesDelCurso(curso) {
  const inicio = Number(curso.split('-')[0]);
  const claves = [];
  for (let m = 9; m <= 12; m++) claves.push(`${inicio}-${String(m).padStart(2, '0')}`);
  for (let m = 1; m <= 8; m++) claves.push(`${inicio + 1}-${String(m).padStart(2, '0')}`);
  return claves;
}

function nombreCortoMes(claveMes) {
  return MESES[Number(claveMes.split('-')[1]) - 1].slice(0, 3);
}

// El mes "de verdad" de un movimiento de Ingresos y gastos ligado a un
// recibo (recibo_id, tanto si es el cobro entero como un pago parcial) es
// el periodo de facturación de ESE recibo, no el día en que entró el dinero
// — mismo criterio que se aplicó a la pestaña Recibos (ver reciboEsDelMes):
// así un recibo de septiembre se contabiliza en septiembre aunque se cobre
// más tarde. Sin recibo detrás (gastos sueltos, ajustes manuales…) se usa
// su propia fecha, que es lo único que hay.
function mesesDeMovimiento(m) {
  const recibo = m.recibo_id ? S.recibos.find(r => r.id === m.recibo_id) : null;
  return recibo ? mesesDeRecibo(recibo) : [claveMesFecha(m.fecha)];
}
function movimientoEsDelMes(m, mes) {
  return mesesDeMovimiento(m).includes(mes);
}

function totalCategoriaMes(tipo, categoria, claveMes, cuenta = null) {
  return S.finanzas
    .filter(m => m.tipo === tipo && m.categoria === categoria && movimientoEsDelMes(m, claveMes)
      && (!cuenta || m.cuenta === cuenta))
    .reduce((s, m) => s + Number(m.importe), 0);
}

function totalTipoEnMeses(tipo, clavesMes, cuenta = null) {
  const set = new Set(clavesMes);
  return S.finanzas
    .filter(m => m.tipo === tipo && mesesDeMovimiento(m).some(mm => set.has(mm)) && (!cuenta || m.cuenta === cuenta))
    .reduce((s, m) => s + Number(m.importe), 0);
}

// Saldo acumulado de una cuenta (Efectivo/Banco): el saldo de partida que
// fijó el admin más todo lo que se le haya sumado/restado desde siempre —
// no está acotado a un mes ni a un curso, es "cuánto hay ahora mismo".
function saldoCuenta(cuenta) {
  const inicial = Number(S.cuentasSaldoInicial.find(c => c.cuenta === cuenta)?.importe) || 0;
  return S.finanzas
    .filter(m => m.cuenta === cuenta)
    .reduce((s, m) => s + (m.tipo === 'ingreso' ? Number(m.importe) : -Number(m.importe)), inicial);
}

// Todas las categorías (ya no hay "fijas" protegidas en el código: el admin
// puede borrar o crear cualquiera) + cualquier categoría suelta que ya tenga
// movimientos (por ejemplo, datos antiguos) para no esconder dinero que no
// esté en la tabla. Con un filtro de cuenta (Efectivo/Banco), solo entran
// las categorías marcadas para esa cuenta o para "las dos" (cuenta null);
// las sueltas se muestran siempre, para no esconder dinero. En "Todo"
// (cuentaFiltro null) salen todas, sea cual sea su cuenta.
function categoriasConExtras(tipo, cuentaFiltro = null) {
  const propias = S.finanzasCategorias.filter(c => c.tipo === tipo);
  const cuentaDe = new Map(propias.map(c => [c.categoria, c.cuenta || null]));
  const usadas = [...new Set(S.finanzas.filter(m => m.tipo === tipo).map(m => m.categoria))];
  const todas = [...propias.map(c => c.categoria), ...usadas].filter((c, i, arr) => arr.indexOf(c) === i);
  if (!cuentaFiltro) return todas;
  return todas.filter(c => {
    const cta = cuentaDe.has(c) ? cuentaDe.get(c) : null;
    return !cta || cta === cuentaFiltro;
  });
}

function fechaPorDefectoParaMes(claveMes) {
  const hoy = new Date();
  return claveMes === claveMesFecha(hoy.toISOString()) ? hoy.toISOString().slice(0, 10) : `${claveMes}-01`;
}

// Exporta la rejilla categoría × mes del curso que se esté viendo (para guardar
// el cierre del año, por ejemplo antes de "Empezar año nuevo").
function escCsv(v) {
  const s = v == null ? '' : String(v);
  return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

async function exportarFinanzasAnualCsv(tipo) {
  const categorias = categoriasConExtras(tipo);
  const meses = mesesDelCurso(S.cursoFinanzas);
  const cabecera = ['Categoría', ...meses.map(mc => `${nombreCortoMes(mc)} ${mc.split('-')[0]}`), 'Total'];
  const filas = categorias.map(cat => {
    const valores = meses.map(mc => totalCategoriaMes(tipo, cat, mc));
    const total = valores.reduce((s, x) => s + x, 0);
    return [cat, ...valores.map(formatoImporte), formatoImporte(total)];
  });
  const totalPorMes = meses.map(mc => categorias.reduce((s, c) => s + totalCategoriaMes(tipo, c, mc), 0));
  filas.push(['Total', ...totalPorMes.map(formatoImporte), formatoImporte(totalPorMes.reduce((s, x) => s + x, 0))]);

  const csv = [cabecera, ...filas].map(fila => fila.map(escCsv).join(';')).join('\r\n');
  const nombreArchivo = `${tipo === 'gasto' ? 'gastos' : 'ingresos'}_curso_${S.cursoFinanzas}.csv`;
  const ruta = await window.api.saveCsv(csv, nombreArchivo);
  if (ruta) avisar('Excel guardado en ' + ruta);
}

// Todas las claves 'YYYY-MM' entre dos meses, ambos incluidos (para que no falten
// meses "vacíos" en medio y el mes actual siempre sea el límite de avance).
function mesesEntre(desde, hasta) {
  const claves = [];
  let [a, m] = desde.split('-').map(Number);
  const [aFin, mFin] = hasta.split('-').map(Number);
  while (a < aFin || (a === aFin && m <= mFin)) {
    claves.push(`${a}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) { m = 1; a++; }
  }
  return claves;
}

function renderFinanzas() {
  if (!S.profesor?.es_admin) return renderAjustes();
  const tipo = S.vistaFinanzas === 'gastos' ? 'gasto' : 'ingreso';
  const modo = S.modoFinanzas || 'mes';
  const cuenta = S.cuentaFinanzas || 'todo';
  // null = sin filtrar (vista "Todo", igual que siempre); si no, acota
  // categorías/totales a una sola cuenta.
  const filtroCuenta = cuenta === 'todo' ? null : cuenta;
  const categorias = categoriasConExtras(tipo, filtroCuenta);

  let cuerpoTabla, barraNav, periodoMeses;

  if (modo === 'anual') {
    const cursoAct = cursoActual();
    const cursosConDatos = S.finanzas.flatMap(mesesDeMovimiento).map(cursoDeClaveMes);
    const iniciosConDatos = cursosConDatos.map(c => Number(c.split('-')[0]));
    const inicioActual = Number(cursoAct.split('-')[0]);
    const primerInicio = iniciosConDatos.length ? Math.min(inicioActual, ...iniciosConDatos) : inicioActual;
    // El curso siguiente al actual siempre está disponible (aunque aún no tenga
    // datos), para poder adelantar la vista con "Empezar año nuevo"; y si hay
    // movimientos con fecha en un curso todavía más adelantado (p. ej. una
    // fecha mal escrita), ese también se incluye para no perderlo de vista.
    const inicioMax = Math.max(inicioActual + 1, ...iniciosConDatos);
    const cursosDisponibles = [];
    for (let i = inicioMax; i >= primerInicio; i--) cursosDisponibles.push(`${i}-${i + 1}`);
    if (!S.cursoFinanzas || !cursosDisponibles.includes(S.cursoFinanzas)) S.cursoFinanzas = cursoAct;
    const meses = mesesDelCurso(S.cursoFinanzas);
    const esElMasReciente = S.cursoFinanzas === cursosDisponibles[0];
    const esElMasAntiguo = S.cursoFinanzas === cursosDisponibles[cursosDisponibles.length - 1];
    const cursoSiguiente = `${inicioActual + 1}-${inicioActual + 2}`;
    periodoMeses = meses;

    const totalPorMes = meses.map(mc => categorias.reduce((s, c) => s + totalCategoriaMes(tipo, c, mc, filtroCuenta), 0));
    const totalGeneral = totalPorMes.reduce((s, x) => s + x, 0);

    barraNav = `
    <div class="mes-nav">
      <button class="btn chico liso" id="fin-curso-ant" ${esElMasAntiguo ? 'disabled' : ''}>‹</button>
      <select id="fin-curso">
        ${cursosDisponibles.map(c => `<option value="${c}" ${c === S.cursoFinanzas ? 'selected' : ''}>Curso ${c}</option>`).join('')}
      </select>
      <button class="btn chico liso" id="fin-curso-sig" ${esElMasReciente ? 'disabled' : ''}>›</button>
    </div>
    <button class="btn liso" id="fin-exportar-anual">⬇ Exportar a Excel</button>
    ${S.cursoFinanzas === cursoAct ? `<button class="btn" id="fin-nuevo-anio">Empezar año nuevo (${cursoSiguiente}) →</button>` : ''}`;

    cuerpoTabla = `
    <div class="tabla-wrap"><table class="tabla-finanzas">
      <thead><tr><th>Categoría</th>${meses.map(mc => `<th>${nombreCortoMes(mc)}</th>`).join('')}<th>Total</th></tr></thead>
      <tbody>
        ${categorias.map(cat => {
          const valores = meses.map(mc => totalCategoriaMes(tipo, cat, mc, filtroCuenta));
          const totalFila = valores.reduce((s, x) => s + x, 0);
          return `<tr>
            <td>${e(cat)}</td>
            ${valores.map((v, i) => `<td class="celda-fin ${v ? '' : 'vacia'}" data-cat="${e(cat)}" data-mes="${meses[i]}">${v ? formatoImporte(v) + '€' : '—'}</td>`).join('')}
            <td><strong>${formatoImporte(totalFila)}€</strong></td>
          </tr>`;
        }).join('')}
        <tr class="fila-total"><td>Total</td>${totalPorMes.map(v => `<td>${formatoImporte(v)}€</td>`).join('')}<td>${formatoImporte(totalGeneral)}€</td></tr>
      </tbody>
    </table></div>`;
  } else {
    const mesActual = claveMesFecha(new Date().toISOString());
    const mesesConDatos = S.finanzas.flatMap(mesesDeMovimiento).sort();
    const primerMes = mesesConDatos.length ? mesesConDatos[0] : mesActual;
    // El límite de avance normal es el mes actual, pero si hay algún movimiento
    // metido con fecha futura (p. ej. el alquiler de agosto apuntado en julio),
    // ese mes también tiene que poder verse, tocarse y borrarse.
    const ultimoMesConDatos = mesesConDatos.length ? mesesConDatos[mesesConDatos.length - 1] : mesActual;
    const mesHasta = ultimoMesConDatos > mesActual ? ultimoMesConDatos : mesActual;
    const meses = mesesEntre(primerMes, mesHasta).reverse();
    if (!S.mesFinanzas || !meses.includes(S.mesFinanzas)) S.mesFinanzas = mesActual;
    periodoMeses = [S.mesFinanzas];

    const totalGeneral = categorias.reduce((s, c) => s + totalCategoriaMes(tipo, c, S.mesFinanzas, filtroCuenta), 0);
    const esElMasReciente = S.mesFinanzas === meses[0];
    const esElMasAntiguo = S.mesFinanzas === meses[meses.length - 1];

    barraNav = `
    <div class="mes-nav">
      <button class="btn chico liso" id="fin-mes-ant" ${esElMasAntiguo ? 'disabled' : ''}>‹</button>
      <select id="fin-mes">
        ${meses.map(m => `<option value="${m}" ${m === S.mesFinanzas ? 'selected' : ''}>${tituloMes(m)}</option>`).join('')}
      </select>
      <button class="btn chico liso" id="fin-mes-sig" ${esElMasReciente ? 'disabled' : ''}>›</button>
    </div>`;

    cuerpoTabla = `
    <div class="tabla-wrap"><table class="tabla-finanzas">
      <thead><tr><th>Categoría</th><th>Total del mes</th></tr></thead>
      <tbody>
        ${categorias.map(cat => {
          const v = totalCategoriaMes(tipo, cat, S.mesFinanzas, filtroCuenta);
          return `<tr class="celda-fin" data-cat="${e(cat)}" data-mes="${S.mesFinanzas}">
            <td>${e(cat)}</td>
            <td>${v ? `<strong>${formatoImporte(v)}€</strong>` : '<span class="ayuda">— (toca para añadir)</span>'}</td>
          </tr>`;
        }).join('')}
        <tr class="fila-total"><td>Total</td><td>${formatoImporte(totalGeneral)}€</td></tr>
      </tbody>
    </table></div>`;
  }

  const totalIngresosPeriodo = totalTipoEnMeses('ingreso', periodoMeses, filtroCuenta);
  const totalGastosPeriodo = totalTipoEnMeses('gasto', periodoMeses, filtroCuenta);
  const etiquetaPeriodo = modo === 'anual' ? `Curso ${S.cursoFinanzas}` : tituloMes(S.mesFinanzas);

  // Solo con una cuenta concreta elegida (no en "Todo") tiene sentido un
  // saldo acumulado — es "cuánto hay ahora", no depende del mes/curso que
  // se esté mirando.
  const sinClasificar = filtroCuenta ? S.finanzas.filter(m => m.cuenta == null) : [];
  const totalSinClasificar = sinClasificar.reduce((s, m) => s + Number(m.importe), 0);
  const saldoInicialCuenta = filtroCuenta ? S.cuentasSaldoInicial.find(c => c.cuenta === filtroCuenta) : null;

  document.getElementById('contenido').innerHTML = `
  <div class="barra">
    <div class="segmentos">
      <button class="seg ${tipo === 'ingreso' ? 'activo' : ''}" data-tipo-fin="ingresos">Ingresos</button>
      <button class="seg ${tipo === 'gasto' ? 'activo' : ''}" data-tipo-fin="gastos">Gastos</button>
    </div>
    <div class="segmentos">
      <button class="seg ${modo === 'mes' ? 'activo' : ''}" data-modo-fin="mes">Mes</button>
      <button class="seg ${modo === 'anual' ? 'activo' : ''}" data-modo-fin="anual">Año completo</button>
    </div>
    <div class="segmentos">
      <button class="seg ${cuenta === 'todo' ? 'activo' : ''}" data-cuenta-fin="todo">Todo</button>
      <button class="seg ${cuenta === 'efectivo' ? 'activo' : ''}" data-cuenta-fin="efectivo">Efectivo</button>
      <button class="seg ${cuenta === 'banco' ? 'activo' : ''}" data-cuenta-fin="banco">Banco</button>
    </div>
    <button class="btn liso" id="fin-anadir-categoria">+ Añadir columna</button>
    <span class="flex1"></span>
    ${barraNav}
  </div>
  <div class="portada-cards" style="margin-bottom:22px">
    <div class="portada-card estatica">
      <div class="pc-num" style="color:var(--verde)">${formatoImporte(totalIngresosPeriodo)}€</div>
      <div class="pc-titulo">ingresos</div>
      <div class="pc-detalle">${etiquetaPeriodo}</div>
    </div>
    <div class="portada-card estatica">
      <div class="pc-num" style="color:var(--rojo)">${formatoImporte(totalGastosPeriodo)}€</div>
      <div class="pc-titulo">gastos</div>
      <div class="pc-detalle">${etiquetaPeriodo}</div>
    </div>
    <div class="portada-card estatica">
      <div class="pc-num">${formatoImporte(totalIngresosPeriodo - totalGastosPeriodo)}€</div>
      <div class="pc-titulo">balance</div>
      <div class="pc-detalle">${etiquetaPeriodo}</div>
    </div>
    ${filtroCuenta ? `
    <div class="portada-card estatica">
      <div class="pc-num">${formatoImporte(saldoCuenta(filtroCuenta))}€</div>
      <div class="pc-titulo">saldo actual</div>
      <div class="pc-detalle">
        <button class="btn chico liso" id="fin-saldo-inicial" style="margin:0">${saldoInicialCuenta ? 'Editar' : 'Fijar'} saldo inicial</button>
      </div>
    </div>` : ''}
  </div>
  ${filtroCuenta && sinClasificar.length ? `<p class="ayuda">⚠ ${sinClasificar.length} movimiento${sinClasificar.length === 1 ? '' : 's'} sin clasificar (${formatoImporte(totalSinClasificar)}€) de antes de esta función, no incluido${sinClasificar.length === 1 ? '' : 's'} en este saldo.</p>` : ''}
  <p class="ayuda">Toca cualquier categoría para ver sus movimientos de ese mes y añadir uno nuevo.</p>
  ${cuerpoTabla}`;

  document.querySelectorAll('[data-tipo-fin]').forEach(b => b.onclick = () => { S.vistaFinanzas = b.dataset.tipoFin; renderFinanzas(); });
  document.querySelectorAll('[data-modo-fin]').forEach(b => b.onclick = () => { S.modoFinanzas = b.dataset.modoFin; renderFinanzas(); });
  document.querySelectorAll('[data-cuenta-fin]').forEach(b => b.onclick = () => { S.cuentaFinanzas = b.dataset.cuentaFin; renderFinanzas(); });
  document.getElementById('fin-anadir-categoria').onclick = () => modalAnadirCategoriaFinanzas(tipo, cuenta);
  document.querySelectorAll('.celda-fin[data-cat]').forEach(el => el.onclick = () =>
    modalCategoriaMovimientos(tipo, el.dataset.cat, el.dataset.mes, filtroCuenta));
  const $fijarSaldo = document.getElementById('fin-saldo-inicial');
  if ($fijarSaldo) $fijarSaldo.onclick = () => modalFijarSaldoInicial(filtroCuenta);

  if (modo === 'anual') {
    document.getElementById('fin-curso').onchange = (ev) => { S.cursoFinanzas = ev.target.value; renderFinanzas(); };
    document.getElementById('fin-curso-ant').onclick = () => {
      const inicio = Number(S.cursoFinanzas.split('-')[0]);
      S.cursoFinanzas = `${inicio - 1}-${inicio}`;
      renderFinanzas();
    };
    document.getElementById('fin-curso-sig').onclick = () => {
      const inicio = Number(S.cursoFinanzas.split('-')[0]);
      S.cursoFinanzas = `${inicio + 1}-${inicio + 2}`;
      renderFinanzas();
    };
    document.getElementById('fin-exportar-anual').onclick = () => exportarFinanzasAnualCsv(tipo);
    const $nuevoAnio = document.getElementById('fin-nuevo-anio');
    if ($nuevoAnio) $nuevoAnio.onclick = () => {
      const inicio = Number(S.cursoFinanzas.split('-')[0]);
      S.cursoFinanzas = `${inicio + 1}-${inicio + 2}`;
      renderFinanzas();
    };
  } else {
    document.getElementById('fin-mes').onchange = (ev) => { S.mesFinanzas = ev.target.value; renderFinanzas(); };
    document.getElementById('fin-mes-ant').onclick = () => {
      const [a, m] = S.mesFinanzas.split('-').map(Number);
      const d = new Date(a, m - 2, 1);
      S.mesFinanzas = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      renderFinanzas();
    };
    document.getElementById('fin-mes-sig').onclick = () => {
      const [a, m] = S.mesFinanzas.split('-').map(Number);
      const d = new Date(a, m, 1);
      S.mesFinanzas = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      renderFinanzas();
    };
  }
}

// Nueva columna (categoría) para Ingresos o Gastos, a mano — se guarda en
// finanzas_categorias. `cuentaActual` es la pestaña (todo/efectivo/banco)
// desde la que se abrió el botón, solo para preseleccionar el radio de
// cuenta (si estás mirando Efectivo, lo lógico es que la nueva columna sea
// de Efectivo, pero se puede cambiar).
function modalAnadirCategoriaFinanzas(tipo, cuentaActual = 'todo') {
  abrirModal(`
  <h2>Añadir columna — ${tipo === 'gasto' ? 'Gastos' : 'Ingresos'}</h2>
  <p class="ayuda">Se añade como una categoría más, igual que las que ya hay, y aparecerá también en la vista de
  curso completo.</p>
  <label>Nombre de la categoría<input id="fc-nombre" placeholder="ej. Formación"></label>
  <label>¿Dónde se usa?</label>
  <label class="check-inline">
    <input type="checkbox" id="fc-cat-efectivo" ${cuentaActual !== 'banco' ? 'checked' : ''}> Efectivo
  </label>
  <label class="check-inline">
    <input type="checkbox" id="fc-cat-banco" ${cuentaActual !== 'efectivo' ? 'checked' : ''}> Banco
  </label>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="fc-guardar">Añadir</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('fc-guardar').onclick = async () => {
    const msg = document.getElementById('m-msg');
    const nombre = document.getElementById('fc-nombre').value.trim();
    if (!nombre) { msg.textContent = 'Escribe un nombre.'; return; }
    const yaExiste = categoriasConExtras(tipo).some(c => c.toLowerCase() === nombre.toLowerCase());
    if (yaExiste) { msg.textContent = 'Ya hay una categoría con ese nombre.'; return; }
    const marcaEfectivo = document.getElementById('fc-cat-efectivo').checked;
    const marcaBanco = document.getElementById('fc-cat-banco').checked;
    if (!marcaEfectivo && !marcaBanco) { msg.textContent = 'Marca al menos una cuenta (Efectivo o Banco).'; return; }
    const cuentaCat = marcaEfectivo && marcaBanco ? null : (marcaEfectivo ? 'efectivo' : 'banco');
    const { error } = await S.sb.from('finanzas_categorias').insert({ tipo, categoria: nombre, cuenta: cuentaCat });
    if (error) { msg.textContent = 'Error: ' + error.message; return; }
    await cargarFinanzasCategorias();
    cerrarModal();
    renderFinanzas();
    avisar('Columna añadida.');
  };
}

// Saldo de partida de Efectivo o Banco — se guarda en su propia tabla
// (cuentas_saldo_inicial, como mucho 2 filas) en vez de como un movimiento
// más, para que nunca aparezca colado como categoría en las tablas ni en
// el Excel anual, y no se pueda borrar sin querer con el botón de borrar
// movimiento de siempre.
function modalFijarSaldoInicial(cuenta) {
  const actual = S.cuentasSaldoInicial.find(c => c.cuenta === cuenta);
  const yaHabia = Boolean(actual);
  const movs = S.finanzas.filter(m => m.cuenta === cuenta);
  const totalMovs = movs.reduce((s, m) => s + (m.tipo === 'ingreso' ? Number(m.importe) : -Number(m.importe)), 0);
  const nombreCuenta = cuenta === 'banco' ? 'Banco' : 'Efectivo';

  abrirModal(`
  <h2>${yaHabia ? 'Editar' : 'Fijar'} saldo inicial — ${nombreCuenta}</h2>
  ${yaHabia ? `<p class="ayuda">⚠ Ya hay ${movs.length} movimiento${movs.length === 1 ? '' : 's'} registrado${movs.length === 1 ? '' : 's'}
    en ${nombreCuenta} desde que se fijó este saldo (${formatoImporte(totalMovs)}€ en total).
    Cambiarlo ahora recalcula el saldo actual, pero no toca esos movimientos.</p>` : ''}
  <div class="grid2">
    <label>Fecha<input id="si-fecha" type="date" value="${e(actual?.fecha || new Date().toISOString().slice(0, 10))}"></label>
    <label>Importe (€)<input id="si-importe" type="number" step="0.01" value="${actual?.importe ?? ''}"></label>
  </div>
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cancelar</button>
    <button class="btn primario" id="si-guardar">Guardar</button>
  </div>
  <p id="m-msg" class="error"></p>`);
  document.getElementById('m-cancelar').onclick = cerrarModal;
  document.getElementById('si-guardar').onclick = async () => {
    const importe = Number(document.getElementById('si-importe').value);
    const fecha = document.getElementById('si-fecha').value;
    if (Number.isNaN(importe)) return avisar('Pon un importe válido.', true);
    if (!fecha) return avisar('Elige una fecha.', true);
    const { error } = await S.sb.from('cuentas_saldo_inicial').upsert({
      cuenta, importe, fecha, actualizado_por: S.profesor.id, actualizado_en: new Date().toISOString()
    });
    if (error) return avisar('Error: ' + error.message, true);
    await cargarCuentasSaldoInicial();
    cerrarModal();
    renderFinanzas();
    avisar('Saldo inicial guardado.');
  };
}

// Movimientos de una categoría en un mes concreto: verlos, borrarlos, y añadir uno nuevo.
// filtroCuenta: la pestaña (Efectivo/Banco/Todo) desde la que se abrió —
// "Eliminar esta columna" la usa para no tocar la otra cuenta (ver abajo).
function modalCategoriaMovimientos(tipo, categoria, claveMes, filtroCuenta = null) {
  const lista = S.finanzas
    .filter(m => m.tipo === tipo && m.categoria === categoria && movimientoEsDelMes(m, claveMes))
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const total = lista.reduce((s, m) => s + Number(m.importe), 0);
  // Dónde está esta columna ahora mismo: reflejado con dos checkboxes
  // independientes (no un radio de 3 opciones) para poder marcar o
  // desmarcar cada cuenta por separado sin tocar la otra. Una categoría
  // "suelta" (sin fila propia en finanzas_categorias, solo con movimientos
  // antiguos) se trata como si estuviera en las dos, mismo criterio de "no
  // esconder dinero" que el resto de esta pantalla.
  const cat = S.finanzasCategorias.find(c => c.tipo === tipo && c.categoria === categoria);
  const scopeEfectivo = !cat || cat.cuenta === 'efectivo' || cat.cuenta == null;
  const scopeBanco = !cat || cat.cuenta === 'banco' || cat.cuenta == null;

  abrirModal(`
  <h2>${e(categoria)} — ${tituloMes(claveMes)}</h2>
  <p class="ayuda">Total del mes: <strong>${formatoImporte(total)}€</strong></p>
  <p class="ayuda">¿Dónde está esta columna?
    <label class="check-inline"><input type="checkbox" id="fc-scope-efectivo" ${scopeEfectivo ? 'checked' : ''}> Efectivo</label>
    <label class="check-inline"><input type="checkbox" id="fc-scope-banco" ${scopeBanco ? 'checked' : ''}> Banco</label>
  </p>
  ${lista.length === 0 ? '<p class="ayuda">Sin movimientos todavía.</p>' : `
  <div class="tabla-wrap"><table>
    <thead><tr><th>Fecha</th><th>Importe</th><th>Cuenta</th><th>Descripción</th><th></th></tr></thead>
    <tbody>
    ${lista.map(m => `<tr>
      <td>${e(fmtFecha(m.fecha))}</td>
      <td><strong>${formatoImporte(m.importe)}€</strong></td>
      <td>${m.cuenta ? `<span class="chip activo">${m.cuenta === 'banco' ? 'Banco' : 'Efectivo'}</span>` : '<small class="ayuda">sin clasificar</small>'}</td>
      <td><small>${e(m.descripcion || '')}</small></td>
      <td class="acciones">${m.origen !== 'manual'
        ? (m.taller_recibo_id
          ? '<small class="ayuda" title="Viene de un taller cobrado; para quitarlo, deja el cobro en pendiente en Talleres">ligado a un taller</small>'
          : '<small class="ayuda" title="Viene de un recibo cobrado (o de un pago parcial); para quitarlo, deshaz el cobro o quita el pago en Recibos">ligado a un recibo</small>')
        : `<button class="btn chico liso peligro" data-borrar-fin="${m.id}">✕</button>`}</td>
    </tr>`).join('')}
    </tbody>
  </table></div>`}
  <h3 class="seccion">Añadir a ${e(categoria)}</h3>
  <div class="grid2">
    <label>Fecha<input id="fc-fecha" type="date" value="${e(fechaPorDefectoParaMes(claveMes))}"></label>
    <label>Importe (€)<input id="fc-importe" type="number" min="0" step="0.01"></label>
    <label>Descripción<input id="fc-descripcion"></label>
  </div>
  ${scopeEfectivo && scopeBanco ? `
  <label class="check-inline">
    <input type="radio" name="fc-cuenta" id="fc-cuenta-efectivo" ${filtroCuenta !== 'banco' ? 'checked' : ''}> Efectivo
  </label>
  <label class="check-inline">
    <input type="radio" name="fc-cuenta" id="fc-cuenta-banco" ${filtroCuenta === 'banco' ? 'checked' : ''}> Banco
  </label>` : `
  <p class="ayuda">Se apunta en ${scopeBanco ? 'Banco' : 'Efectivo'} — esta columna solo está ahí.</p>`}
  <div class="pie-modal">
    <button class="btn liso" id="m-cancelar">Cerrar</button>
    <button class="btn primario" id="fc-guardar">Añadir</button>
  </div>
  <p id="m-msg" class="error"></p>`);

  document.getElementById('m-cancelar').onclick = () => { cerrarModal(); renderFinanzas(); };
  document.querySelectorAll('[data-borrar-fin]').forEach(b => b.onclick = async () => {
    if (!(await confirmarAccion('¿Eliminar este movimiento?'))) return;
    await S.sb.from('finanzas_movimientos').delete().eq('id', b.dataset.borrarFin);
    await cargarFinanzas();
    modalCategoriaMovimientos(tipo, categoria, claveMes, filtroCuenta);
  });
  // Marcar/desmarcar Efectivo o Banco para esta columna. Desmarcar borra de
  // verdad los movimientos de ESA cuenta (con aviso y el importe exacto) —
  // antes esto solo existía como "eliminar la categoría entera", que se
  // llevaba por delante el dinero de la OTRA cuenta aunque solo se
  // estuviera mirando una de las dos (bug real, ya corregido una vez;
  // ahora con checkboxes independientes queda claro cuál se toca). Si
  // queda la otra cuenta marcada, la columna se re-fija a ella (no
  // desaparece); si no queda ninguna, se borra la columna entera. Marcar
  // la cuenta que faltaba es lo contrario: no borra nada, solo hace que la
  // columna también aparezca ahí (de momento con 0€, hasta que se le meta
  // algún movimiento).
  async function cambiarScopeCuenta(cuentaCambiada, marcado) {
    const catActual = S.finanzasCategorias.find(c => c.tipo === tipo && c.categoria === categoria);
    const otraCuenta = cuentaCambiada === 'efectivo' ? 'banco' : 'efectivo';
    const otraMarcada = document.getElementById(otraCuenta === 'banco' ? 'fc-scope-banco' : 'fc-scope-efectivo').checked;
    const nombreCuenta = cuentaCambiada === 'banco' ? 'Banco' : 'Efectivo';
    const nombreOtra = otraCuenta === 'banco' ? 'Banco' : 'Efectivo';

    if (marcado) {
      const nuevaCuenta = otraMarcada ? null : cuentaCambiada;
      const { error } = catActual
        ? await S.sb.from('finanzas_categorias').update({ cuenta: nuevaCuenta }).eq('tipo', tipo).eq('categoria', categoria)
        : await S.sb.from('finanzas_categorias').insert({ tipo, categoria, cuenta: nuevaCuenta });
      if (error) return avisar('Error: ' + error.message, true);
      await cargarFinanzasCategorias();
      avisar(`"${categoria}" añadida también a ${nombreCuenta}.`);
      modalCategoriaMovimientos(tipo, categoria, claveMes, filtroCuenta);
      return;
    }

    // Desmarcar: si no queda ninguna cuenta marcada, es un borrado completo
    // de la columna (todos sus movimientos, de cualquier cuenta); si queda
    // la otra, solo se borra lo de esta cuenta.
    // Solo los manuales: los movimientos ligados a un recibo cobrado (o a un
    // pago parcial) no se borran desde aquí — se quitan deshaciendo el cobro
    // o quitando el pago en Recibos, si no el recibo seguiría cobrado sin
    // que ese dinero constara en Ingresos.
    const todos = (otraMarcada
      ? S.finanzas.filter(m => m.tipo === tipo && m.categoria === categoria && m.cuenta === cuentaCambiada)
      : S.finanzas.filter(m => m.tipo === tipo && m.categoria === categoria)).filter(m => m.origen === 'manual');
    const totalTodos = todos.reduce((s, m) => s + Number(m.importe), 0);
    const aviso = otraMarcada
      ? (todos.length
        ? `¿Seguro que quieres quitar "${categoria}" de ${nombreCuenta}? Se borrarán también sus ${todos.length} movimiento${todos.length === 1 ? '' : 's'} de ${nombreCuenta} de TODOS los meses (${formatoImporte(totalTodos)}€ en total). Se mantiene en ${nombreOtra}. Esta acción no se puede deshacer.`
        : `¿Quitar "${categoria}" de ${nombreCuenta}? No tiene ningún movimiento todavía ahí. Se mantiene en ${nombreOtra}.`)
      : (todos.length
        ? `¿Seguro que quieres eliminar del todo la columna "${categoria}"? Se borrarán también sus ${todos.length} movimiento${todos.length === 1 ? '' : 's'} de TODOS los meses y de las dos cuentas (${formatoImporte(totalTodos)}€ en total). Esta acción no se puede deshacer.`
        : `¿Eliminar del todo la columna "${categoria}"? No tiene ningún movimiento todavía.`);
    if (!(await confirmarAccion(aviso))) {
      document.getElementById(cuentaCambiada === 'banco' ? 'fc-scope-banco' : 'fc-scope-efectivo').checked = true;
      return;
    }
    if (todos.length) {
      let q = S.sb.from('finanzas_movimientos').delete().eq('tipo', tipo).eq('categoria', categoria).eq('origen', 'manual');
      if (otraMarcada) q = q.eq('cuenta', cuentaCambiada);
      const { error } = await q;
      if (error) return avisar('Error: ' + error.message, true);
    }
    if (otraMarcada) {
      const { error } = await S.sb.from('finanzas_categorias')
        .update({ cuenta: otraCuenta }).eq('tipo', tipo).eq('categoria', categoria);
      if (error) return avisar('Error: ' + error.message, true);
      await Promise.all([cargarFinanzas(), cargarFinanzasCategorias()]);
      avisar(`"${categoria}" ya no está en ${nombreCuenta}.`);
      modalCategoriaMovimientos(tipo, categoria, claveMes, filtroCuenta);
    } else {
      const { error } = await S.sb.from('finanzas_categorias').delete().eq('tipo', tipo).eq('categoria', categoria);
      if (error) return avisar('Error: ' + error.message, true);
      cerrarModal();
      await Promise.all([cargarFinanzas(), cargarFinanzasCategorias()]);
      renderFinanzas();
      avisar('Columna eliminada.');
    }
  }
  document.getElementById('fc-scope-efectivo').onchange = (ev) => cambiarScopeCuenta('efectivo', ev.target.checked);
  document.getElementById('fc-scope-banco').onchange = (ev) => cambiarScopeCuenta('banco', ev.target.checked);
  document.getElementById('fc-guardar').onclick = async () => {
    const importe = Number(document.getElementById('fc-importe').value);
    const fecha = document.getElementById('fc-fecha').value;
    if (!importe || importe <= 0) return avisar('El importe tiene que ser mayor que 0.', true);
    if (!fecha) return avisar('Elige una fecha.', true);
    // Con las dos cuentas marcadas arriba hay que elegir en cuál se apunta
    // este movimiento en concreto (son excluyentes: uno u otro, nunca los
    // dos); si la columna solo está en una, no hay nada que preguntar — se
    // apunta ahí directamente.
    const cuentaElegida = !scopeBanco ? 'efectivo' : !scopeEfectivo ? 'banco'
      : (document.getElementById('fc-cuenta-banco').checked ? 'banco' : 'efectivo');
    const { error } = await S.sb.from('finanzas_movimientos').insert({
      tipo, categoria, importe, fecha,
      descripcion: document.getElementById('fc-descripcion').value.trim() || null,
      origen: 'manual',
      creado_por: S.profesor.id,
      cuenta: cuentaElegida
    });
    if (error) return avisar('Error: ' + error.message, true);
    await cargarFinanzas();
    avisar('Movimiento añadido.');
    modalCategoriaMovimientos(tipo, categoria, claveMes, filtroCuenta);
  };
}

// ---------------------------------------------------------------- reestructuración de fin de curso (solo admin)

const PALABRA_REESTRUCTURAR = 'REESTRUCTURAR';

function renderReestructuracion() {
  if (!S.profesor?.es_admin) return renderAjustes();
  const nAlumnos = S.alumnos.filter(a => a.estado === 'activo').length;
  const nClases = S.clases.length;

  document.getElementById('contenido').innerHTML = `
  <div class="tarjeta">
    <h2>Reestructuración de fin de curso</h2>
    <p class="ayuda">Úsalo solo cuando termine el curso (normalmente después de julio). Esta acción:</p>
    <ul class="detalle-alumnos" style="columns:1">
      <li>Da de baja a <strong>los ${nAlumnos} alumnos activos</strong> de toda la academia (de todos los profesores).
      Cada profesor pasará a ver 0 alumnos hasta que se les vaya reactivando.</li>
      <li>Borra <strong>las ${nClases} clases</strong> existentes (con sus horarios, inscripciones y excepciones).
      Cada profesor tendrá que crear sus clases nuevas para el curso que empieza.</li>
    </ul>
    <p class="ayuda">Los recibos, ingresos/gastos y fichas de alumnos (nombre, precio, notas…) <strong>no se borran</strong>:
    cuando confirmes que un alumno sigue, lo buscas en el filtro "Bajas" de Alumnos, corriges lo que haga falta
    (nivel, precio, horas…) y lo reactivas — todo en un paso, desde su ficha.</p>
    <p class="ayuda">⚠ Esto no se puede deshacer. Escribe <strong>${PALABRA_REESTRUCTURAR}</strong> para poder confirmar.</p>
    <label>Palabra de confirmación<input id="re-confirmar" placeholder="${PALABRA_REESTRUCTURAR}"></label>
    <p><button class="btn liso peligro" id="re-ejecutar" disabled style="margin-top:10px">Dar de baja a todos y borrar todas las clases</button></p>
    <p id="re-msg" class="error"></p>
  </div>`;

  const $input = document.getElementById('re-confirmar');
  const $btn = document.getElementById('re-ejecutar');
  $input.oninput = () => { $btn.disabled = $input.value.trim() !== PALABRA_REESTRUCTURAR; };
  $btn.onclick = async () => {
    if (!(await confirmarAccion(`Última confirmación: se dará de baja a ${nAlumnos} alumnos y se borrarán ${nClases} clases de TODA la academia. ¿Seguro?`))) return;
    $btn.disabled = true;
    $btn.textContent = 'Reestructurando…';
    const { data, error } = await S.sb.rpc('reestructurar_academia');
    if (error) {
      document.getElementById('re-msg').textContent = 'Error: ' + error.message;
      $btn.disabled = false;
      $btn.textContent = 'Dar de baja a todos y borrar todas las clases';
      return;
    }
    await Promise.all([cargarAlumnos(), cargarClases()]);
    renderReestructuracion();
    avisar(`Reestructuración hecha: ${data.alumnos_dados_de_baja} alumnos dados de baja, ${data.clases_borradas} clases borradas.`);
  };
}

async function renderAjustes() {
  const dir = await window.api.getRecibosDir();
  document.getElementById('contenido').innerHTML = `
  <div class="tarjeta ajustes">
    <h2>Ajustes</h2>
    <h3>Carpeta de recibos</h3>
    <p class="ayuda">Los PDF se guardan en:<br><code>${e(dir)}</code></p>
    <button class="btn" id="aj-carpeta">Cambiar carpeta…</button>

    ${S.profesor?.es_admin ? `
    <h3>Copia de seguridad</h3>
    <p class="ayuda">Los datos viven en Supabase (nube), compartidos por todos los equipos de la academia.
    Además, cada día al abrir la app se guarda automáticamente una copia local en
    <code>Documentos\\Curiosamente\\Backups</code> (se conservan las 30 últimas), y puedes exportar
    un CSV cuando quieras desde las pestañas Alumnos y Recibos.</p>

    <h3>Envío por WhatsApp</h3>
    <p class="ayuda" id="aj-wa-estado">Comprobando…</p>
    <button class="btn chico" id="aj-wa-probar">Comprobar de nuevo</button>` : ''}

    <h3>${S.profesor?.es_admin ? 'Horario de trabajo' : 'Mi horario de trabajo'}</h3>
    <p class="ayuda">Indica qué días y horas ${S.profesor?.es_admin ? 'trabaja cada profesor' : 'trabajas'}.
    Con esto, "Huecos libres" en la pestaña Horario calculará los huecos dentro del horario real,
    en vez de un horario genérico. Si no se configura nada, se usará un horario por defecto (16:00–21:00).
    Cada día tiene su línea: si trabajas de mañana y de tarde, pon las dos franjas en la misma línea
    (ej. 10:00 a 14:00 y 17:00 a 21:00). Deja en blanco los días que no se trabaja. Al crear una clase,
    la app no deja ponerla fuera de este horario.</p>
    ${S.profesor?.es_admin ? `<label>Profesor
      <select id="aj-horario-profesor">
        ${S.profesores.filter(p => p.estado !== 'baja').map(p =>
          `<option value="${p.id}" ${p.id === S.profesor.id ? 'selected' : ''}>${e(p.nombre)}</option>`).join('')}
      </select></label>` : ''}
    <div id="aj-horario-trabajo"></div>
    <button class="btn chico liso" id="aj-copiar-lunes" title="Pone en martes, miércoles, jueves y viernes las mismas franjas que el lunes">Copiar el lunes a martes–viernes</button>
    <button class="btn primario chico" id="aj-guardar-horario" style="margin-left:8px">Guardar horario</button>

    ${S.profesor?.es_admin ? `
    <h3>Tarifas por asignatura (solo administrador)</h3>
    <p class="ayuda">Cambia el precio de todos los alumnos matriculados en una asignatura de una vez,
    en lugar de editarlos uno a uno.</p>
    ${renderGruposTarifa()}

    <h3>Conexión (solo administrador)</h3>
    <p class="ayuda">Proyecto: <code>${e(S.cfg.supabaseUrl || '')}</code></p>
    <button class="btn liso" id="aj-reconf">Cambiar datos de conexión…</button>` : ''}
  </div>`;
  document.getElementById('aj-carpeta').onclick = async () => {
    const nuevo = await window.api.chooseRecibosDir();
    if (nuevo) { avisar('Carpeta cambiada.'); renderAjustes(); }
  };

  // Estado del envío por WhatsApp: pregunta al servidor sin enviar nada real.
  const comprobarWhatsApp = async () => {
    const el = document.getElementById('aj-wa-estado');
    if (!el) return;
    el.textContent = 'Comprobando…';
    const { data, error } = await S.sb.functions.invoke('enviar-whatsapp', {
      body: { comprobar: true }
    });
    if (error) el.innerHTML = '⚠ No se pudo comprobar el estado del envío.';
    else if (data?.simulado) {
      el.innerHTML = '🟡 <strong>En simulación.</strong> Todo está preparado, pero aún faltan las credenciales de Meta: los envíos no salen de verdad.';
    } else {
      el.innerHTML = '🟢 <strong>Activo.</strong> Los recibos se envían por WhatsApp con el PDF adjunto.';
    }
  };
  comprobarWhatsApp();
  const btnWaProbar = document.getElementById('aj-wa-probar');
  if (btnWaProbar) btnWaProbar.onclick = comprobarWhatsApp;

  // Horario de trabajo en edición local: una línea por día con una o varias
  // franjas (mañana y tarde juntas). Una franja vacía se ignora al guardar; en
  // la base de datos sigue siendo una fila por franja (profesor_horario).
  // El admin puede elegir de quién lo edita; un profesor normal solo ve el suyo.
  let profesorHorarioId = S.profesor.id;
  const diasDe = (profesorId) => {
    const dias = {};
    for (let d = 1; d <= 7; d++) dias[d] = [];
    S.profesorHorario.filter(h => h.profesor_id === profesorId)
      .sort((a, b) => String(a.hora_inicio).localeCompare(String(b.hora_inicio)))
      .forEach(h => dias[h.dia_semana]?.push({ ini: horaCorta(h.hora_inicio), fin: horaCorta(h.hora_fin) }));
    for (let d = 1; d <= 7; d++) while (dias[d].length < 2) dias[d].push({ ini: '', fin: '' });
    return dias;
  };
  let dias = diasDe(profesorHorarioId);

  const pintarTramos = () => {
    const cont = document.getElementById('aj-horario-trabajo');
    cont.innerHTML = [1, 2, 3, 4, 5, 6, 7].map(d => `
      <div class="fila-horario fila-dia">
        <strong class="dia-nombre">${DIAS[d - 1]}</strong>
        ${dias[d].map((f, i) => `${i ? '<span class="ayuda">y</span>' : ''}
          <input type="time" data-f-ini="${d}|${i}" value="${e(f.ini)}">
          <span class="ayuda">a</span>
          <input type="time" data-f-fin="${d}|${i}" value="${e(f.fin)}">
          ${i >= 2 ? `<button class="btn chico liso" data-f-quitar="${d}|${i}" title="Quitar esta franja">✕</button>` : ''}`).join('')}
        <button class="btn chico liso" data-f-mas="${d}" title="Añadir otra franja este día">+</button>
      </div>`).join('');
    const pos = (v) => v.split('|').map(Number);
    cont.querySelectorAll('[data-f-ini]').forEach(x => x.onchange = () => { const [d, i] = pos(x.dataset.fIni); dias[d][i].ini = x.value; });
    cont.querySelectorAll('[data-f-fin]').forEach(x => x.onchange = () => { const [d, i] = pos(x.dataset.fFin); dias[d][i].fin = x.value; });
    cont.querySelectorAll('[data-f-mas]').forEach(b => b.onclick = () => { dias[Number(b.dataset.fMas)].push({ ini: '', fin: '' }); pintarTramos(); });
    cont.querySelectorAll('[data-f-quitar]').forEach(b => b.onclick = () => { const [d, i] = pos(b.dataset.fQuitar); dias[d].splice(i, 1); pintarTramos(); });
  };
  pintarTramos();
  const selectorProf = document.getElementById('aj-horario-profesor');
  if (selectorProf) selectorProf.onchange = () => {
    profesorHorarioId = selectorProf.value;
    dias = diasDe(profesorHorarioId);
    pintarTramos();
  };
  document.getElementById('aj-copiar-lunes').onclick = () => {
    for (let d = 2; d <= 5; d++) dias[d] = dias[1].map(f => ({ ...f }));
    pintarTramos();
  };
  document.getElementById('aj-guardar-horario').onclick = async () => {
    const tramos = [];
    for (let d = 1; d <= 7; d++) {
      const franjas = [];
      for (const f of dias[d]) {
        if (!f.ini && !f.fin) continue;
        if (!f.ini || !f.fin) return avisar(`${DIAS[d - 1]}: a una franja le falta la hora de inicio o la de fin.`, true);
        if (f.fin <= f.ini) return avisar(`${DIAS[d - 1]}: en ${f.ini}–${f.fin} la hora de fin debe ser posterior a la de inicio.`, true);
        franjas.push(f);
      }
      franjas.sort((a, b) => a.ini.localeCompare(b.ini));
      for (let i = 1; i < franjas.length; i++) {
        if (franjas[i].ini < franjas[i - 1].fin) {
          return avisar(`${DIAS[d - 1]}: las franjas ${franjas[i - 1].ini}–${franjas[i - 1].fin} y ${franjas[i].ini}–${franjas[i].fin} se solapan.`, true);
        }
      }
      franjas.forEach(f => tramos.push({ dia_semana: d, hora_inicio: f.ini, hora_fin: f.fin }));
    }
    // Se borra y se vuelve a insertar: si el insert falla, se restaura lo anterior
    // para no dejar al profesor sin horario.
    const previos = S.profesorHorario.filter(h => h.profesor_id === profesorHorarioId)
      .map(h => ({ profesor_id: h.profesor_id, dia_semana: h.dia_semana, hora_inicio: h.hora_inicio, hora_fin: h.hora_fin }));
    const { error: errBorrar } = await S.sb.from('profesor_horario').delete().eq('profesor_id', profesorHorarioId);
    if (errBorrar) return avisar('Error al guardar: ' + errBorrar.message, true);
    if (tramos.length) {
      const { error } = await S.sb.from('profesor_horario')
        .insert(tramos.map(t => ({ profesor_id: profesorHorarioId, ...t })));
      if (error) {
        if (previos.length) await S.sb.from('profesor_horario').insert(previos);
        await cargarHorarioTrabajo();
        return avisar('Error al guardar (se ha dejado el horario anterior): ' + error.message, true);
      }
    }
    // Para "Movimientos profesores": texto legible de antes/después, solo si
    // de verdad cambió algo (si se abre y se guarda sin tocar nada, no se
    // registra ruido).
    const resumenTramos = (lista) => {
      if (!lista.length) return '(sin horario)';
      const porDia = {};
      for (const t of lista) (porDia[t.dia_semana] ??= []).push(t);
      return Object.keys(porDia).map(Number).sort((x, y) => x - y)
        .map(d => `${DIAS[d - 1]} ${porDia[d].sort((x, y) => x.hora_inicio.localeCompare(y.hora_inicio))
          .map(t => `${horaCorta(t.hora_inicio)}–${horaCorta(t.hora_fin)}`).join(' y ')}`).join(' · ');
    };
    const resumenAntes = resumenTramos(previos);
    const resumenDespues = resumenTramos(tramos.map(t => ({ ...t })));
    if (resumenAntes !== resumenDespues) {
      await S.sb.from('profesor_horario_cambios').insert({
        profesor_id: profesorHorarioId, cambiado_por: S.profesor.id, resumen_antes: resumenAntes, resumen_despues: resumenDespues
      });
      await cargarMovimientosHorarioTrabajo();
    }
    await cargarHorarioTrabajo();
    // Clases de este profesor que con el horario nuevo quedan fuera: no se
    // tocan, pero se avisa (al cambiarles el día u hora ya no se dejará).
    const fuera = S.clases.filter(c => c.profesor_id === profesorHorarioId
      && (c.clase_horarios || []).some(h => !horarioDentroDeTrabajo(profesorHorarioId, h.dia_semana, horaCorta(h.hora), h.duracion_min)));
    renderAjustes();
    avisar(fuera.length
      ? `Horario guardado. ⚠ Con él, ${fuera.length === 1 ? 'esta clase queda' : 'estas clases quedan'} fuera de horario: ${fuera.map(c => c.nombre).join(', ')}.`
      : 'Horario de trabajo guardado.', fuera.length > 0);
  };

  const reconf = document.getElementById('aj-reconf');
  if (reconf) reconf.onclick = () => renderSetup();
  document.querySelectorAll('[data-cambiar-tarifa]').forEach(b => b.onclick = () => {
    const [asigId, tipo] = b.dataset.cambiarTarifa.split('|');
    modalCambiarTarifaAsignatura(Number(asigId), tipo);
  });
}

// Los buscadores en vivo reconstruyen toda la pantalla en cada letra (innerHTML),
// lo que sustituye el <input> por uno nuevo y le hace perder el foco: sin esto,
// solo se puede escribir una letra cada vez. Guarda qué campo y qué posición del
// cursor tenía el foco, ejecuta el re-render, y lo restaura después.
function conFocoPreservado(fn) {
  const activo = document.activeElement;
  const id = activo && activo.id;
  const inicio = activo && 'selectionStart' in activo ? activo.selectionStart : null;
  const fin = activo && 'selectionEnd' in activo ? activo.selectionEnd : null;
  fn();
  if (!id) return;
  const el = document.getElementById(id);
  if (!el) return;
  el.focus();
  if (inicio != null && 'setSelectionRange' in el) {
    try { el.setSelectionRange(inicio, fin); } catch { /* tipo de input sin selección de texto */ }
  }
}

// ---------------------------------------------------------------- modal y toast

// `avisoAbierto` (ver más abajo) recuerda qué aviso de Inicio está mostrado
// ahora mismo, para poder refrescarlo en vivo. Se limpia aquí, en el único
// sitio por el que pasan TODOS los modales de la app sin excepción: así,
// abra lo que abra un botón de un aviso ("Completar" → modalAlumno, "Editar
// ficha" → modalAlumno, "Generar recibo" → modalRecibo...), el aviso queda
// invalidado automáticamente sin tener que acordarse de limpiarlo a mano en
// cada sitio — y un modal de edición normal nunca puede confundirse con uno
// de aviso ni ser sustituido por un refresco en tiempo real de otro admin.
function abrirModal(html) {
  avisoAbierto = null;
  document.getElementById('modal-raiz').innerHTML =
    `<div class="velo"><div class="modal">${html}</div></div>`;
  document.querySelector('.velo').onclick = (ev) => { if (ev.target.classList.contains('velo')) cerrarModal(); };
}

function cerrarModal() {
  document.getElementById('modal-raiz').innerHTML = '';
  if (S.actualizacionPendiente) mostrarOReiniciar();
}

// Confirmación propia en vez del confirm() nativo del navegador — se ha
// visto en producción (y reproducido aparte, probando la app) que ese
// cuadro nativo puede dejar la ventana entera sin responder al ratón ni al
// teclado en Windows después de usarlo, sin ningún aviso visible de que ha
// pasado algo raro. Se pinta como una capa aparte por ENCIMA de todo,
// incluso con un modal ya abierto detrás (por eso no usa modal-raiz/
// abrirModal: si tocara modal-raiz y se cancelara, se perdería el modal de
// debajo entero) — al cancelar, esta capa simplemente desaparece y lo que
// hubiera debajo queda exactamente como estaba, intacto.
function confirmarAccion(mensaje) {
  return new Promise((resolve) => {
    const capa = document.createElement('div');
    capa.className = 'velo';
    capa.style.zIndex = '60';
    capa.innerHTML = `
      <div class="modal" style="width:min(440px,90vw)">
        <h2>¿Estás segura?</h2>
        <p class="ayuda">${e(mensaje)}</p>
        <div class="pie-modal">
          <button class="btn liso" id="ca-cancelar">Cancelar</button>
          <button class="btn liso peligro" id="ca-confirmar">Sí, continuar</button>
        </div>
      </div>`;
    document.body.appendChild(capa);
    const cerrar = (resultado) => { capa.remove(); resolve(resultado); };
    capa.querySelector('#ca-cancelar').onclick = () => cerrar(false);
    capa.querySelector('#ca-confirmar').onclick = () => cerrar(true);
    capa.onclick = (ev) => { if (ev.target === capa) cerrar(false); };
  });
}

let toastTimer;
function avisar(texto, esError = false) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = texto;
  t.className = 'visible' + (esError ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 4500);
}

init();








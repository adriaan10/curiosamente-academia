// Mensajes sueltos por WhatsApp (pestaña "Mensajes" de la app): felicitaciones,
// avisos de error en un justificante o un recibo... Va aparte de
// `enviar-whatsapp` (la de los recibos) a propósito: así lo que ya funciona no
// se toca.
//
// Qué plantilla se usa, con qué nombre en Meta y si está ACTIVA sale de la
// tabla `mensajes_plantillas`. Mientras una plantilla no esté marcada como
// activa (porque aún no está creada y aprobada en Meta), esta función NO
// envía nada. Tampoco hay modo simulación: o se envía de verdad o se dice por
// qué no.
//
// Credenciales: las mismas que `enviar-whatsapp` (WHATSAPP_TOKEN y
// WHATSAPP_PHONE_ID, en Supabase → Edge Functions → Secrets).

const API = 'https://graph.facebook.com/v21.0';

type Peticion = {
  accion?: 'plantillas';
  tipo?: string;
  telefono?: string;
  variables?: string[];
  pdfBase64?: string;
  nombreArchivo?: string;
};

const cabeceras = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

function respuesta(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), { status, headers: cabeceras });
}

// Solo el ADMINISTRADOR activo con sesión iniciada. Devuelve su token para
// poder leer la tabla de plantillas con sus propios permisos.
async function adminQueLlama(req: Request): Promise<{ id: string; token: string; url: string; anon: string } | null> {
  const auth = req.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anon) return null;

  const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: anon } });
  if (!r.ok) return null;
  const usuario = await r.json();
  if (!usuario?.id) return null;

  const p = await fetch(`${url}/rest/v1/profesores?id=eq.${usuario.id}&select=estado,es_admin`,
    { headers: { Authorization: `Bearer ${token}`, apikey: anon } });
  if (!p.ok) return null;
  const filas = await p.json();
  if (!Array.isArray(filas) || !filas.length) return null;
  if (filas[0].estado === 'baja' || !filas[0].es_admin) return null;
  return { id: usuario.id, token, url, anon };
}

function normalizarTelefono(tel: string): string | null {
  let t = String(tel || '').replace(/[^\d+]/g, '');
  if (t.startsWith('+')) t = t.slice(1);
  if (t.length === 9 && /^[679]/.test(t)) t = '34' + t;
  return t.length >= 10 && t.length <= 15 ? t : null;
}

// Meta no admite saltos de línea, tabuladores ni más de 4 espacios seguidos en
// un dato de plantilla, ni uno vacío.
function limpiarVariable(v: unknown): string {
  const t = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim();
  return t || '-';
}

async function subirPdf(token: string, phoneId: string, pdfBase64: string, nombreArchivo: string) {
  const binario = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([binario], { type: 'application/pdf' }), nombreArchivo);
  const r = await fetch(`${API}/${phoneId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const datos = await r.json();
  if (!r.ok) throw new Error(datos?.error?.message || 'No se pudo subir el PDF a WhatsApp');
  return datos.id as string;
}

// El vídeo de la cabecera (p. ej. la felicitación): está en el almacén privado
// "mensajes" y se sube a WhatsApp UNA vez; el identificador que devuelve Meta se
// guarda en la plantilla y sirve para todos los envíos (caduca a los 30 días,
// por eso se renueva a los 25). Subirlo así, en vez de pasar un enlace, hace que
// un vídeo que Meta no acepte falle aquí y se vea, y no en silencio al enviar.
type Video = { video_ruta: string | null; video_media_id: string | null; video_media_en: string | null };
async function videoDeCabecera(
  quien: { token: string; url: string; anon: string }, waToken: string, phoneId: string, tipo: string, v: Video
): Promise<string> {
  const reciente = v.video_media_en && Date.now() - Date.parse(v.video_media_en) < 25 * 24 * 3600 * 1000;
  if (v.video_media_id && reciente) return v.video_media_id;
  if (!v.video_ruta) throw new Error('Falta adjuntar el vídeo de este mensaje');
  const permisos = { Authorization: `Bearer ${quien.token}`, apikey: quien.anon };
  const bajada = await fetch(`${quien.url}/storage/v1/object/authenticated/mensajes/${encodeURI(v.video_ruta)}`, { headers: permisos });
  if (!bajada.ok) throw new Error('No se pudo leer el vídeo guardado: vuelve a adjuntarlo');
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'video/mp4');
  form.append('file', new Blob([await bajada.arrayBuffer()], { type: 'video/mp4' }), 'video.mp4');
  const r = await fetch(`${API}/${phoneId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${waToken}` }, body: form });
  const datos = await r.json();
  if (!r.ok) throw new Error(datos?.error?.message || 'No se pudo subir el vídeo a WhatsApp');
  // Si no se pudiera anotar, solo significa que el siguiente envío lo sube otra vez.
  await fetch(`${quien.url}/rest/v1/mensajes_plantillas?tipo=eq.${encodeURIComponent(tipo)}`, {
    method: 'PATCH', headers: { ...permisos, 'Content-Type': 'application/json' },
    body: JSON.stringify({ video_media_id: datos.id, video_media_en: new Date().toISOString() })
  });
  return datos.id as string;
}

async function consultarPlantillas() {
  const token = Deno.env.get('WHATSAPP_TOKEN');
  if (!token) return respuesta({ ok: false, error: 'WhatsApp no está configurado en el servidor' }, 503);
  const leer = async (ruta: string) => {
    const r = await fetch(`${API}/${ruta}`, { headers: { Authorization: `Bearer ${token}` } });
    return { ok: r.ok, datos: await r.json() };
  };
  // La cuenta de WhatsApp Business sale de los permisos del propio token.
  const info = await leer(`debug_token?input_token=${encodeURIComponent(token)}`);
  if (!info.ok) return respuesta({ ok: false, error: info.datos?.error?.message || 'Meta no deja consultar el token' }, 400);
  const permisos: { scope: string; target_ids?: string[] }[] = info.datos?.data?.granular_scopes || [];
  let cuentas = [...new Set(permisos.filter((s) => s.scope.startsWith('whatsapp_business')).flatMap((s) => s.target_ids || []))];
  // Con tokens de "usuario del sistema" Meta no siempre las indica ahí: se
  // pregunta al propio número de envío a qué cuenta pertenece (health_status),
  // y si no, las cuentas asignadas al token o las de sus negocios.
  const intentos: string[] = [];
  const phoneId = Deno.env.get('WHATSAPP_PHONE_ID');
  if (!cuentas.length && phoneId) {
    const salud = await leer(`${phoneId}?fields=health_status`);
    if (salud.ok) {
      cuentas = (salud.datos?.health_status?.entities || [])
        .filter((x: { entity_type?: string }) => x.entity_type === 'WABA').map((x: { id: string }) => x.id);
    } else intentos.push(salud.datos?.error?.message || 'el número no lo dice');
  }
  if (!cuentas.length) {
    const yo = await leer('me?fields=id');
    if (yo.ok) {
      const asignadas = await leer(`${yo.datos.id}/assigned_whatsapp_business_accounts?fields=id`);
      if (asignadas.ok) cuentas = (asignadas.datos?.data || []).map((c: { id: string }) => c.id);
      else intentos.push(asignadas.datos?.error?.message || 'sin cuentas asignadas');
    }
  }
  if (!cuentas.length) {
    const negocios = await leer('me/businesses?fields=owned_whatsapp_business_accounts{id}');
    if (negocios.ok) {
      cuentas = (negocios.datos?.data || []).flatMap((n: { owned_whatsapp_business_accounts?: { data?: { id: string }[] } }) =>
        (n.owned_whatsapp_business_accounts?.data || []).map((c) => c.id));
    } else intentos.push(negocios.datos?.error?.message || 'sin negocios');
  }
  if (!cuentas.length) {
    return respuesta({
      ok: false, error: 'El token no dice a qué cuenta de WhatsApp Business pertenece',
      permisos: info.datos?.data?.scopes || [], intentos
    }, 400);
  }

  const plantillas: unknown[] = [];
  for (const cuenta of cuentas) {
    const r = await leer(`${cuenta}/message_templates?fields=name,status,category,language,components&limit=100`);
    if (!r.ok) return respuesta({ ok: false, error: r.datos?.error?.message || 'Meta no deja leer las plantillas' }, 400);
    plantillas.push(...(r.datos?.data || []));
  }
  return respuesta({ ok: true, plantillas });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cabeceras });

  const quien = await adminQueLlama(req);
  if (!quien) return respuesta({ ok: false, error: 'Solo el administrador puede enviar mensajes por WhatsApp' }, 401);

  let p: Peticion;
  try {
    p = await req.json();
  } catch {
    return respuesta({ ok: false, error: 'Petición mal formada' }, 400);
  }
  // Modo consulta (solo lectura, no envía nada): las plantillas tal como están
  // en Meta — nombre, estado de aprobación, idioma y texto. Sirve para
  // comprobar qué dice cada una antes de usarla o activarla. El token no sale
  // nunca de aquí.
  if (p.accion === 'plantillas') return await consultarPlantillas();

  if (!p.tipo) return respuesta({ ok: false, error: 'Falta el tipo de mensaje' }, 400);

  // La plantilla: nombre en Meta, idioma, si lleva PDF o vídeo, cuántos datos y si está activa.
  const rp = await fetch(
    `${quien.url}/rest/v1/mensajes_plantillas?tipo=eq.${encodeURIComponent(p.tipo)}&select=nombre_meta,idioma,activa,lleva_pdf,variables,lleva_video,video_ruta,video_media_id,video_media_en`,
    { headers: { Authorization: `Bearer ${quien.token}`, apikey: quien.anon } }
  );
  if (!rp.ok) return respuesta({ ok: false, error: 'No se pudo leer la plantilla' }, 500);
  const plantillas = await rp.json();
  if (!Array.isArray(plantillas) || !plantillas.length) return respuesta({ ok: false, error: 'Ese tipo de mensaje no existe' }, 404);
  const plantilla = plantillas[0];

  // Interruptor de seguridad: sin plantilla aprobada en Meta y activada, nada sale.
  if (!plantilla.activa) {
    return respuesta({ ok: false, inactiva: true, error: 'Esta plantilla todavía no está activa (falta crearla y aprobarla en Meta).' }, 409);
  }

  const telefono = normalizarTelefono(p.telefono || '');
  if (!telefono) return respuesta({ ok: false, error: 'El teléfono no es válido para WhatsApp' }, 400);

  const esperadas = Array.isArray(plantilla.variables) ? plantilla.variables.length : 0;
  const variables = Array.isArray(p.variables) ? p.variables : [];
  if (variables.length !== esperadas) {
    return respuesta({ ok: false, error: `Esta plantilla lleva ${esperadas} dato(s) y se han mandado ${variables.length}` }, 400);
  }
  if (plantilla.lleva_pdf && !p.pdfBase64) {
    return respuesta({ ok: false, error: 'Esta plantilla necesita un PDF adjunto' }, 400);
  }

  const token = Deno.env.get('WHATSAPP_TOKEN');
  const phoneId = Deno.env.get('WHATSAPP_PHONE_ID');
  if (!token || !phoneId) return respuesta({ ok: false, error: 'WhatsApp no está configurado en el servidor' }, 503);

  try {
    const componentes: unknown[] = [];
    if (plantilla.lleva_pdf) {
      const nombreArchivo = p.nombreArchivo || 'documento.pdf';
      const mediaId = await subirPdf(token, phoneId, p.pdfBase64 as string, nombreArchivo);
      componentes.push({ type: 'header', parameters: [{ type: 'document', document: { id: mediaId, filename: nombreArchivo } }] });
    }
    if (plantilla.lleva_video) {
      const videoId = await videoDeCabecera(quien, token, phoneId, p.tipo, plantilla);
      componentes.push({ type: 'header', parameters: [{ type: 'video', video: { id: videoId } }] });
    }
    if (esperadas > 0) {
      componentes.push({ type: 'body', parameters: variables.map((v) => ({ type: 'text', text: limpiarVariable(v) })) });
    }

    const r = await fetch(`${API}/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: telefono,
        type: 'template',
        template: { name: plantilla.nombre_meta, language: { code: plantilla.idioma || 'es' }, components: componentes }
      })
    });
    const datos = await r.json();
    if (!r.ok) return respuesta({ ok: false, error: datos?.error?.message || 'WhatsApp rechazó el envío' }, 400);
    return respuesta({ ok: true, mensajeId: datos?.messages?.[0]?.id ?? null });
  } catch (err) {
    return respuesta({ ok: false, error: (err as Error).message }, 500);
  }
});

/* Interfaz del agendador: ingreso manual de pacientes y gestion de reservas sobre el motor (motor.js) y el modelo (modelo.json). */
(function () {
  'use strict';
  const CLAVE = 'agendador-quimio-v8';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  let COLORES = {};

  let datos, cfg, agenda, fechaInicio, diaVista = 0, resaltado = null, salaVista = 0;
  // Ingreso: propuesta, vistas previas de cada opcion y opcion seleccionada
  let prop = null, entradaActual = null, previas = {}, opcionSel = null, aviso = '';
  // Gestion de una reserva existente
  let gestion = null, previaGestion = null;
  const form = { cat: 1, kc: 1 };

  // ── Fechas: dias habiles desde el inicio de la agenda ──
  const fechas = [];
  function fecha(k) {
    while (fechas.length <= k) {
      const d = new Date(fechas.length ? fechas[fechas.length - 1] : fechaInicio);
      if (fechas.length) { do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6); }
      fechas.push(d);
    }
    return fechas[k];
  }
  const corta = k => { const d = fecha(k); return `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()}/${d.getMonth() + 1}`; };
  const larga = k => { const d = fecha(k); return `${DIAS[d.getDay()][0].toUpperCase() + DIAS[d.getDay()].slice(1)} ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`; };
  const corridos = (k0, k1) => Math.round((fecha(k1) - fecha(k0)) / 86400000);
  const hora = b => { const m = cfg.HORA_INI * 60 + b * cfg.BLOQUE_MIN; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const num = (v, d = 1) => v.toFixed(d).replace('.', ',');
  const plural = (n, s, p) => `${n} ${n === 1 ? s : (p || s + 's')}`;
  function inicioHoy() {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    return d;
  }
  const catNom = c => cfg.CAT_ORDER[c];
  const salaDe = l => agenda.srv.salaDe[l];
  const numEnSala = l => l - agenda.srv.salaDe.indexOf(salaDe(l)) + 1;
  const nomSillon = l => agenda.srv.K > 1 ? `Sala ${salaDe(l) + 1} · Sillón ${numEnSala(l)}` : 'Sillón ' + (l + 1);
  const verSala = l => { if (l != null && agenda.srv.K > 1) salaVista = salaDe(l); };
  const ag_expo = prot => cfg.PROTOCOLOS[prot].expo;
  const catCfg = c => cfg.CATEGORIAS[catNom(c)];
  const tipoNom = c => catCfg(c).nombre;
  const expoTxt = prot => { const p = cfg.PROTOCOLOS[prot]; return p.drogas_t1.length ? `${p.drogas_t1.length} droga${p.drogas_t1.length > 1 ? 's' : ''} de la Tabla 1 de NIOSH (${p.drogas_t1.join(', ')})` : 'sin drogas de la Tabla 1 de NIOSH'; };
  const agudezaTxt = (k, kc, e) => `agudeza ${k} (cuidado ${kc}, exposición ${e})`;
  const enVentana = (t, lim) => lim == null || t <= lim;
  const cumpleGes = p => corridos(p.a, p.inicio) <= catCfg(p.cat).plazo_corridos;
  const numSesion = (ag, p, id) => p.sesiones.indexOf(id) + 1 + (p.sesionesPrevias || 0);
  const totSesiones = p => p.sesiones.length + (p.sesionesPrevias || 0);
  // "esta sesión" / "esta sesión y la siguiente" / "esta sesión y las 3 siguientes"
  const yLasSiguientes = n => n <= 0 ? 'esta sesión' : n === 1 ? 'esta sesión y la siguiente' : `esta sesión y las ${n} siguientes`;
  const quien = id => { const q = agenda.pacientePorId(id); return `${esc(id)}${q && !q.previo ? ' · ' + esc(q.nombre) : ''}`; };

  // ── Persistencia en el navegador ──
  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify({ fechaInicio: fechaInicio.toISOString(), agenda: agenda.exportar(),
      semilla: +$('cfgSemilla').value })); } catch (e) { /* sin almacenamiento */ }
  }
  function recuperar() {
    try {
      const j = JSON.parse(localStorage.getItem(CLAVE) || 'null');
      if (!j || !j.agenda.opts.salas || !j.agenda.opts.exposicion || !j.agenda.opts.durEsquema) return false;
      agenda = Motor.Agenda.importar(datos, j.agenda); fechaInicio = new Date(j.fechaInicio); fechas.length = 0;
      $('cfgEnf1').value = j.agenda.opts.salas[0].enf; $('cfgEnf2').value = j.agenda.opts.salas[1].enf; $('cfgGamma').value = j.agenda.opts.gamma;
      $('cfgM').value = j.agenda.opts.iccMax; $('cfgPrioridad').value = j.agenda.opts.prioridad || 'enfermeria'; $('cfgLam').value = j.agenda.opts.lam != null ? j.agenda.opts.lam : '';
      $('cfgSemilla').value = j.semilla;
      return true;
    } catch (e) { return false; }
  }
  function nuevaAgenda() {
    const salas = [{ n: 7, enf: Math.max(1, +$('cfgEnf1').value || 1), tens: 1 }, { n: 12, enf: Math.max(1, +$('cfgEnf2').value || 2), tens: 1 }];
    const opts = { salas, gamma: +$('cfgGamma').value, m: cfg.M_AGUDEZA, exposicion: true, iccMax: +$('cfgM').value || cfg.ICC_NIVELES[2], durEsquema: durEsquemas(),
      prioridad: $('cfgPrioridad').value, lam: $('cfgLam').value === '' ? null : +$('cfgLam').value };
    agenda = new Motor.Agenda(datos, opts);
    // La agenda inicial se llena siempre con el regimen alternante y las reglas sin relajar
    agenda.generarInicial(+$('cfgSemilla').value || 42, 'alternante');
    fechaInicio = inicioHoy(); fechas.length = 0; diaVista = 0; limpiarPropuesta(); cerrarGestion();
    guardar();
  }

  // ── Formulario de ingreso ──
  function armarFormulario() {
    $('inCat').innerHTML = cfg.CAT_ORDER.map((k, c) => {
      const x = cfg.CATEGORIAS[k];
      return `<button type="button" class="cat" data-c="${c}" style="color:${COLORES[k]}"><b>${esc(x.nombre)}</b>` +
             `<span>${x.grupo}${x.urgente ? ' · no espera' : ''} · plazo GES ${x.plazo_corridos} días</span></button>`;
    }).join('');
    $('inCat').onclick = e => { const b = e.target.closest('.cat'); if (b) { form.cat = +b.dataset.c; actualizarFormulario(true); } };
    $('inDur').oninput = actualizarDurNota;
    $('inPrep').oninput = actualizarPrep;
    $('inProt').onchange = () => { aplicarDuracionEsquema(); actualizarExpo(); };
    actualizarFormulario(true);
  }
  function opcionesProtocolo(cat) {
    const probs = cfg.PROT_PROBS[cat];
    const hab = cfg.PROTOCOLOS.map((p, k) => k).filter(k => probs[k] > 0).sort((a, b) => probs[b] - probs[a]);
    const otros = cfg.PROTOCOLOS.map((p, k) => k).filter(k => probs[k] === 0);
    const op = k => { const p = cfg.PROTOCOLOS[k]; return `<option value="${k}">${esc(p.nombre)} · ${esc(p.esquema)} (${p.offsets.length} sesiones en 12 semanas) — ${esc(p.uso)} · ~${durStd(p.nombre).min} min</option>`; };
    return `<optgroup label="Habituales en ${esc(tipoNom(cat).toLowerCase())}">${hab.map(op).join('')}</optgroup><optgroup label="Otros protocolos">${otros.map(op).join('')}</optgroup>`;
  }
  function actualizarFormulario(reiniciarPrep) {
    [...$('inCat').children].forEach(b => b.classList.toggle('on', +b.dataset.c === form.cat));
    $('inProt').innerHTML = opcionesProtocolo(form.cat);
    if (reiniciarPrep) $('inPrep').value = catCfg(form.cat).listo[0];
    aplicarDuracionEsquema();
    actualizarPrep(); actualizarExpo();
  }
  // Duracion estandar en sillon del esquema (protocolos BC Cancer, ver drogas.js); se puede ajustar al paciente
  const durStd = nombre => window.DROGAS.DURACIONES[nombre];
  const durEsquemas = () => cfg.PROTOCOLOS.map(p => Math.ceil(Math.min(durStd(p.nombre).min, 235) / cfg.BLOQUE_MIN));
  function aplicarDuracionEsquema() {
    const p = cfg.PROTOCOLOS[+$('inProt').value], d = durStd(p.nombre);
    $('inDur').value = Math.min(d.min, 235); actualizarDurNota();
  }
  function actualizarDurNota() {
    const p = cfg.PROTOCOLOS[+$('inProt').value], d = durStd(p.nombre), v = +$('inDur').value;
    $('inDurTxt').textContent = `${v} min`;
    $('inDurNota').innerHTML = `Estándar del esquema: <b>${d.min} min</b> = ${d.partes.map(x => `${esc(x[0])} ${x[2]} min`).join(' + ')} + 15 min de instalación y premedicación ` +
      `(<a href="${d.url}" target="_blank" rel="noopener">protocolo BC Cancer ${d.protocolo}</a>, ${d.fecha}).` +
      (d.nota ? ` ${esc(d.nota)}` : '') +
      (!d.cabe ? ` <b class="alerta-txt">No cabe en un turno de 4 h: el modelo lo limita a 235 min.</b>` : '') +
      (v !== Math.min(d.min, 235) ? ` <b>Ajustado para este paciente: ${v} min.</b>` : '');
  }
  // Exposicion del personal: administraciones de citostaticos (drogas de la Tabla 1 de NIOSH por vena) de cada sesion
  function actualizarExpo() {
    const p = cfg.PROTOCOLOS[+$('inProt').value], n = p.drogas_t1.length, lim = agenda.opts.iccMax * 4;
    $('inExpo').innerHTML = n ? `Cada sesión suma <b>${plural(n, 'administración', 'administraciones')} de citostáticos</b> (${esc(p.drogas_t1.join(', '))}), ` +
      `que cuentan para el límite de ${num(lim, 0)} por profesional y turno (ICC ${num(agenda.opts.iccMax)} × 4 h efectivas).`
      : 'Este esquema no tiene drogas de la Tabla 1 de NIOSH por vena: no suma exposición del personal.';
  }
  function actualizarPrep() {
    const v = +$('inPrep').value;
    $('inPrepTxt').textContent = `${v} día${v === 1 ? '' : 's'} hábil${v === 1 ? '' : 'es'}`;
  }

  // ── Bloques comunes de las propuestas ──
  function htmlCambios(cambios, titulo) {
    if (!cambios.length) return '';
    const movidas = cambios.filter(x => x.de !== x.a), horas = cambios.filter(x => x.de === x.a);
    return `<div class="mov"><b>${titulo || 'Cambios propuestos a otros pacientes'}</b> (misma fecha y protocolo):<ul>` +
      movidas.map(x => `<li>${quien(x.pid)} · ${corta(x.dia)}: ${nomSillon(x.de)} → <b>${nomSillon(x.a)}</b>, ${hora(x.bloqueAntes)} → <b>${hora(x.bloque)}</b></li>`).join('') +
      horas.map(x => `<li>${quien(x.pid)} · ${corta(x.dia)}, ${nomSillon(x.a)}: hora ${hora(x.bloqueAntes)} → <b>${hora(x.bloque)}</b></li>`).join('') +
      '</ul></div>';
  }
  // Relajaciones que usa la opcion A (componentes no estrictos), en palabras
  function htmlRelaja(sol) {
    const v = sol && sol.viol; if (!v) return '';
    const r = [];
    if (v.sillon > 1e-9) r.push(`usa ${Math.round(v.sillon * cfg.BLOQUE_MIN)} min de la reserva para paliativos (γ) en total`);
    if (v.enfermeria > 0) r.push(`abre ${plural(v.enfermeria, 'sillón', 'sillones')} sobre la cobertura del personal de enfermería de la sala`);
    return r.length ? `<div class="ref relaja">Relaja: ${r.join('; ')}.</div>` : '';
  }
  const chipsSesiones = (ag, ids) => `<div class="chips">${ids.map((id, j) => `<span title="Sesión ${j + 1}">${corta(ag.sesiones[id].dia)}</span>`).join('')}</div>`;

  // ── Ingreso de un paciente ──
  function calcular(e) {
    e.preventDefault();
    cerrarGestion();
    entradaActual = { cat: form.cat, prot: +$('inProt').value, dur: Math.ceil(+$('inDur').value / cfg.BLOQUE_MIN), kc: form.kc,
      prep: +$('inPrep').value, turno: null, nombre: $('inNombre').value.trim() };
    prop = agenda.proponer(entradaActual);
    previas = {};
    for (const op of ['estandar', 'reacomodo']) if (prop[op]) {
      const copia = agenda.copia(), res = copia.aplicar(prop, op, entradaActual.nombre);
      previas[op] = { agenda: copia, ...res };
    }
    opcionSel = prop.estandar ? 'estandar' : prop.reacomodo ? 'reacomodo' : null;
    aviso = '';
    if (opcionSel) { diaVista = prop[opcionSel].t; verSala(prop[opcionSel].l); }
    $('cajaIngreso').open = false; $('popProp').classList.remove('min'); $('popMin').textContent = '–';
    render(); $('propuesta').scrollTop = 0; enfocarPropuesta();
  }
  // Lleva la vista a la sesion propuesta (centrada) y acopla la ventana flotante al lado opuesto
  function enfocarPropuesta() {
    const el = document.querySelector('#calendario .ses.nueva');
    if (!el) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const cs = document.querySelector('.cal-scroll');
    if (cs.scrollWidth > cs.clientWidth) {
      const r = el.getBoundingClientRect(), rc = cs.getBoundingClientRect();
      cs.scrollTo({ left: cs.scrollLeft + r.left - rc.left - (rc.width - r.width) / 2, behavior: 'smooth' });
    }
    const movil = window.matchMedia('(max-width: 700px)').matches, r = el.getBoundingClientRect();
    const meta = movil ? window.innerHeight * 0.24 : window.innerHeight * 0.42;   // en movil la ventana ocupa la parte baja
    window.scrollTo({ top: Math.max(0, window.scrollY + r.top + r.height / 2 - meta), behavior: 'smooth' });
    posicionarPop();
  }
  function posicionarPop() {
    const pop = $('popProp'), el = document.querySelector('#calendario .ses.nueva');
    if (pop.hidden || !el) return;
    const cal = $('calendario').getBoundingClientRect(), r = el.getBoundingClientRect();
    const izq = (r.left + r.right) / 2 > (Math.max(cal.left, 0) + Math.min(cal.right, window.innerWidth)) / 2;
    pop.style.left = izq ? Math.max(cal.left, 16) + 'px' : 'auto';
    pop.style.right = izq ? 'auto' : '16px';
  }
  function limpiarPropuesta() { prop = null; previas = {}; opcionSel = null; }
  function confirmar(op) {
    const res = agenda.aplicar(prop, op, entradaActual.nombre);
    const p = res.pac, movidas = res.cambios.filter(c => c.de !== c.a).length;
    aviso = `<div class="resumen"><b>${esc(p.pid)} · ${esc(p.nombre)} agendado.</b> Inicia el ${larga(p.inicio)} a las ${hora(agenda.sesiones[p.sesiones[0]].bloque)}, ` +
            `${nomSillon(p.sillon)}, ${p.sesiones.length} sesiones.` +
            (movidas ? ` Se reacomodaron ${movidas} sesión(es) de otros pacientes.` : '') + '</div>';
    resaltado = p.pid; diaVista = p.inicio; verSala(p.sillon); limpiarPropuesta();
    $('inNombre').value = '';
    guardar(); render();
  }
  function tarjetaOpcion(op) {
    const sol = prop[op], pr = previas[op], p = pr.pac, c = catCfg(prop.cat);
    const espera = sol.t - prop.a, ok = corridos(prop.a, sol.t) <= c.plazo_corridos;
    const exc = agenda.srv.conAgudeza ? agenda.srv.excesoIncremental(cfg.PROTOCOLOS[prop.prot].offsets.map(o => sol.t + o), prop.kappa, agenda.srv.salaDe[sol.l])[sol.s] : 0;
    const titulo = op === 'estandar' ? 'Opción A · Agenda estándar del modelo'
      : `Opción B · Empieza ${prop.estandar ? plural(prop.estandar.t - sol.t, 'día hábil', 'días hábiles') + ' antes' : 'antes'} con reacomodo`;
    return `<div class="opcion ${opcionSel === op ? 'sel' : ''}" data-op="${op}">
      <h4><span>${titulo}</span><span class="insignias">${op === 'estandar' ? '<span class="ges rec">Recomendada</span>' : ''}<span class="ges ${ok ? 'ok' : 'no'}">${ok ? 'Dentro de plazo GES' : 'Fuera de plazo GES'}</span>` +
      `<span class="ges ${enVentana(sol.t, prop.limVentana) ? 'ok' : 'no'}">${enVentana(sol.t, prop.limVentana) ? 'Dentro de los 7 días tras el control' : 'Fuera de los 7 días tras el control'}</span></span></h4>
      <div class="det">
        <div><b>Inicio:</b> ${larga(sol.t)}, ${hora(pr.agenda.sesiones[p.sesiones[0]].bloque)}</div>
        <div><b>${nomSillon(sol.l)}</b> · espera ${plural(espera, 'día hábil', 'días hábiles')}, ${corridos(prop.a, sol.t)} corridos (plazo ${c.plazo_corridos})</div>
        ${chipsSesiones(pr.agenda, p.sesiones)}
        ${exc > 0 ? `<div class="ref">Supera el límite de exposición (ICC) en ${plural(Math.round(exc), 'administración', 'administraciones')} de citostáticos en esas fechas.</div>` : ''}
        ${htmlRelaja(sol)}
      </div>${op === 'reacomodo' ? htmlCambios(pr.cambios) : ''}
      <div class="acciones"><button class="pri" data-confirmar="${op}">Agendar esta opción</button></div>
    </div>`;
  }
  function renderPropuesta() {
    const pop = $('popProp');
    pop.hidden = !prop && !aviso;
    $('popTit').textContent = prop ? `Propuesta de agenda · ${tipoNom(prop.cat)}` : 'Agenda actualizada';
    if (!prop) { $('propuesta').innerHTML = aviso; return; }
    const ref = prop.greedy ? `Regla de referencia (greedy, Pham et al.): inicio el ${corta(prop.greedy.t)} en ${nomSillon(prop.greedy.l)}.`
                            : 'Regla de referencia (greedy, Pham et al.): sin fecha disponible.';
    let html = '';
    if (prop.estandar) html += tarjetaOpcion('estandar');
    else html += `<div class="resumen"><b>Sin fecha disponible</b> en el horizonte de la agenda con estas condiciones. Revisa la configuración de la unidad.</div>`;
    if (prop.reacomodo) html += tarjetaOpcion('reacomodo');
    html += `<div class="ref">${ref}</div><div class="acciones"><button class="sec" id="btnCancelar">Descartar propuesta</button></div>`;
    $('propuesta').innerHTML = html;
  }

  // ── Gestion de una reserva existente ──
  // Abre el panel de una sesion. Al abrirlo desde el calendario se preselecciona (y se previsualiza) el cupo
  // sugerido; tras aplicar un cambio se reabre en el cupo actual, sin vista previa.
  function abrirGestion(sid, tab, sugerir) {
    const ses = agenda.sesiones[sid];
    if (!ses || ses.anulada) return;
    limpiarPropuesta(); aviso = '';
    gestion = { sid, tab: tab || 'hora', msg: '', reag: null, horaSel: null };
    previaGestion = null;
    if (ses.dia >= agenda.diaActual) {
      gestion.horas = agenda.opcionesHora(sid);
      const sug = gestion.horas.sugerida, actual = gestion.horas.opciones.findIndex(o => o.actual);
      gestion.horaSel = sugerir !== false && sug ? gestion.horas.opciones.indexOf(sug) : actual;
      if (gestion.tab === 'hora') previsualizarHora();
    }
    resaltado = ses.pid; diaVista = ses.dia; verSala(ses.l);
    $('cajaUnidad').open = false; $('cajaIngreso').open = false;      // la gestion ocupa el lugar de los desplegables
    render();
    if (sugerir !== false) $('cajaGestion').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function cerrarGestion() { gestion = null; previaGestion = null; }
  function previsualizarHora() {
    const o = gestion.horas.opciones[gestion.horaSel];
    if (!o || o.actual) { previaGestion = null; return; }
    const copia = agenda.copia(), res = copia.aplicarHora(gestion.sid, o.l, o.s, o.pos);
    previaGestion = { agenda: copia, foco: new Set([gestion.sid]), movidas: new Set(res.cambios.filter(x => x.id !== gestion.sid).map(x => x.id)),
      cambios: res.cambios.filter(x => x.id !== gestion.sid), texto: 'Vista previa del <b>cambio de hora</b>' };
  }
  function previsualizarReagenda(op) {
    const r = gestion.reag;
    r.opcionSel = op;
    if (!op) { previaGestion = null; return; }
    const pv = r.previas[op];
    previaGestion = { agenda: pv.agenda, foco: new Set(pv.pac.sesiones.slice(r.prop.k)), movidas: new Set(pv.cambios.map(x => x.id)),
      texto: `Vista previa del <b>reagendamiento (${op === 'reacomodo' ? 'opción B, con reacomodo' : 'opción A'})</b>` };
    diaVista = r.prop[op].t; verSala(r.prop[op].l);
  }
  function previsualizarToxicidad() {
    const tx = gestion.tox, pv = tx.previa;
    previaGestion = { agenda: pv.agenda, foco: new Set(pv.pac.sesiones.slice(tx.prop.k)), movidas: new Set(pv.cambios.map(x => x.id)),
      texto: 'Vista previa de la <b>reasignación por toxicidad o control</b>' };
    diaVista = tx.prop[tx.prop.opcion].t; verSala(tx.prop[tx.prop.opcion].l);
  }
  function buscarReagenda() {
    const noAntes = $('gNoAntes').value === '' ? null : +$('gNoAntes').value;
    const turno = null;
    const p = agenda.sesiones[gestion.sid], propR = agenda.proponerReagenda(gestion.sid, { noAntes, turno });
    const previasR = {};
    for (const op of ['estandar', 'reacomodo']) if (propR[op]) {
      const copia = agenda.copia(), res = copia.aplicarReagenda(propR, op);
      previasR[op] = { agenda: copia, ...res };
    }
    gestion.reag = { prop: propR, previas: previasR, noAntes, turno, opcionSel: null };
    previsualizarReagenda(propR.reacomodo ? 'reacomodo' : propR.estandar ? 'estandar' : null);
    render();
  }
  function tarjetaReagenda(op) {
    const r = gestion.reag, pr = r.prop, sol = pr[op], pv = r.previas[op], p = pv.pac;
    const ids = p.sesiones.slice(pr.k), mismo = sol.t === pr.original && sol.l === pr.origL && sol.s === pr.origS;
    const delta = sol.t - pr.original;
    const mov = delta === 0 ? 'misma fecha' : delta > 0 ? `se posterga ${plural(delta, 'día hábil', 'días hábiles')}` : `se adelanta ${plural(-delta, 'día hábil', 'días hábiles')}`;
    let ges = '';
    if (pr.completo) { const ok = corridos(p.a, sol.t) <= catCfg(p.cat).plazo_corridos; ges = `<span class="ges ${ok ? 'ok' : 'no'}">${ok ? 'Dentro de plazo GES' : 'Fuera de plazo GES'}</span>`; }
    const exc = agenda.srv.excesoIncremental(pr.rel.map(o => sol.t + o), pr.kappa, agenda.srv.salaDe[sol.l])[sol.s];
    const titulo = op === 'estandar' ? 'Opción A · Mejor cupo del modelo'
      : `Opción B · ${pr.estandar ? plural(pr.estandar.t - sol.t, 'día hábil', 'días hábiles') + ' antes' : 'Cupo'} con reacomodo`;
    return `<div class="opcion ${r.opcionSel === op ? 'sel' : ''}" data-rop="${op}">
      <h4><span>${titulo}</span>${ges}</h4>
      <div class="det">
        <div><b>Desde:</b> ${larga(sol.t)}, ${hora(pv.agenda.sesiones[ids[0]].bloque)} (${mov})</div>
        <div><b>${nomSillon(sol.l)}</b> · ${plural(ids.length, 'sesión', 'sesiones')} con el espaciado del protocolo</div>
        ${chipsSesiones(pv.agenda, ids)}
        ${mismo ? '<div class="ref">Es el mismo cupo que tiene hoy: no hay uno mejor con estas condiciones.</div>' : ''}
        ${exc > 0 ? `<div class="ref">Supera el límite de exposición (ICC) en ${plural(Math.round(exc), 'administración', 'administraciones')}.</div>` : ''}
        ${htmlRelaja(sol)}
      </div>${op === 'reacomodo' ? htmlCambios(pv.cambios) : ''}
      <div class="acciones"><button class="pri" data-reagendar="${op}" ${mismo ? 'disabled' : ''}>Reagendar con esta opción</button></div>
    </div>`;
  }
  function renderGestion() {
    const caja = $('cajaGestion');
    if (!gestion) { caja.hidden = true; caja.innerHTML = ''; return; }
    caja.hidden = false;
    const ses = agenda.sesiones[gestion.sid], p = agenda.pacientePorId(ses.pid), proto = cfg.PROTOCOLOS[p.prot];
    const n = numSesion(agenda, p, ses.id), tot = totSesiones(p), futura = ses.dia >= agenda.diaActual;
    const restantes = p.sesiones.slice(p.sesiones.indexOf(ses.id));
    let h = `<div class="ges-cab"><h2>Gestionar sesión</h2><button class="cerrar" id="gCerrar" aria-label="Cerrar">×</button></div>
      <div class="ficha"><span class="punto" style="background:${COLORES[catNom(p.cat)]}"></span><b>${esc(p.pid)} · ${esc(p.nombre)}</b>
        <div>${esc(tipoNom(p.cat))} (${catCfg(p.cat).grupo.toLowerCase()}) · exposición: ${plural(ses.kappa, 'administración', 'administraciones')} de citostáticos por sesión</div>
        <div>${esc(proto.nombre)} (${esc(proto.esquema)}) · sesión ${n} de ${tot}</div>
        <div><b>${larga(ses.dia)}</b> · ${hora(ses.bloque)}–${hora(ses.bloque + ses.dur)} · ${nomSillon(ses.l)}</div>
        ${p.previo ? `<div class="ref">Paciente en tratamiento al iniciar la agenda${p.sesionesPrevias ? ` (${p.sesionesPrevias} sesión(es) ya realizadas)` : ''}.</div>`
                   : `<div class="ref">Admitido el ${corta(p.a)} · inicio ${corta(p.inicio)} · ${cumpleGes(p) ? 'dentro' : 'fuera'} de plazo GES${p.reagendas ? ` · reagendado ${p.reagendas} vez/veces` : ''}</div>`}
        ${chipsSesiones(agenda, p.sesiones)}
      </div>`;
    if (!futura) { caja.innerHTML = h + '<div class="resumen">Sesión ya realizada: no se puede editar.</div>'; return; }
    const tabs = [['hora', 'Cambiar hora'], ['datos', 'Editar datos'], ['toxicidad', 'Toxicidad o control'], ['reagendar', 'Reagendar'], ['cancelar', 'Cancelar']];
    h += `<div class="seg tabs" id="gTabs">${tabs.map(([k, t]) => `<button type="button" data-tab="${k}" class="${gestion.tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    if (gestion.msg) h += gestion.msg;
    if (gestion.tab === 'hora') {
      const { opciones, sugerida } = gestion.horas;
      const etiqueta = o => `${hora(o.bloque)}–${hora(o.bloque + ses.dur)} · ${nomSillon(o.l)}` +
        (o.actual ? ' (actual)' : '') + (o === sugerida ? ' ★ sugerida' : '') +
        (o.desplaza ? ` · mueve la hora de ${plural(o.desplaza, 'sesión', 'sesiones')}` : '') +
        (o.sobrecarga ? ' · supera el límite de exposición (ICC)' : '');
      h += `<p class="nota">Cupos posibles el mismo día. La hora resulta del orden de las sesiones en el sillón durante el día; la fecha y el protocolo no cambian.</p>
        <label>Nuevo cupo <select id="gHora">${opciones.map((o, k) => `<option value="${k}" ${k === gestion.horaSel ? 'selected' : ''}>${etiqueta(o)}</option>`).join('')}</select></label>`;
      const o = opciones[gestion.horaSel];
      if (previaGestion && previaGestion.cambios) h += htmlCambios(previaGestion.cambios, 'Otras sesiones cuya hora cambia');
      h += `<div class="acciones"><button class="pri" id="gAplicarHora" ${!o || o.actual ? 'disabled' : ''}>Aplicar cambio de hora</button></div>`;
    } else if (gestion.tab === 'datos') {
      h += `${p.previo ? '' : `<label>Nombre <input id="gNombre" type="text" maxlength="40" value="${esc(p.nombre)}"></label>`}
        <div class="rango"><label for="gDur">Duración de la sesión <b id="gDurTxt">${ses.dur * cfg.BLOQUE_MIN} min</b></label>
          <input id="gDur" type="range" min="20" max="235" step="5" value="${ses.dur * cfg.BLOQUE_MIN}"></div>
        ${restantes.length > 1 ? `<label class="chk"><input type="checkbox" id="gTodas"> Aplicar también a ${restantes.length === 2 ? 'su sesión siguiente' : `sus ${restantes.length - 1} sesiones siguientes`}</label>`
                               : '<input type="checkbox" id="gTodas" hidden disabled><p class="nota">Es su última sesión agendada.</p>'}
        <p class="nota">La exposición del personal la fija el esquema: ${plural(ses.kappa, 'administración', 'administraciones')} de citostáticos por sesión. Una duración mayor solo se acepta si cabe en el sillón y turno de cada sesión; si no cabe, usa Cambiar hora o Reagendar.</p>
        <div class="acciones"><button class="pri" id="gGuardarDatos">Guardar cambios</button></div>`;
    } else if (gestion.tab === 'reagendar') {
      const completo = p.sesiones.indexOf(ses.id) === 0 && !p.previo, minimo = completo ? agenda.diaActual : ses.dia;
      const r = gestion.reag, sel = r ? r.noAntes : (completo ? null : ses.dia + 1);
      const dias = [];
      for (let t = minimo; t < Math.min(minimo + 45, agenda.T - 60); t++) dias.push(t);
      h += `<p class="nota">${completo
        ? 'El paciente aún no empieza: el modelo vuelve a decidir su inicio con la agenda de hoy (Algoritmo 2). Se mantiene su plazo GES desde la admisión.'
        : `Se reagenda ${yLasSiguientes(restantes.length - 1)}${restantes.length > 1 ? ', con el mismo espaciado del protocolo' : ''}. Las sesiones no se adelantan respecto de su fecha actual.`}</p>
        <label>No antes de <select id="gNoAntes">${completo ? `<option value="" ${sel == null ? 'selected' : ''}>Lo que sugiera el modelo</option>` : ''}${dias.map(t =>
          `<option value="${t}" ${t === sel ? 'selected' : ''}>${corta(t)}${t === ses.dia ? ' (fecha actual)' : t === agenda.diaActual ? ' (hoy)' : ''}</option>`).join('')}</select></label>
        <div class="acciones"><button class="pri" id="gBuscar">Buscar mejor cupo</button></div>`;
      if (r) {
        const pr = r.prop;
        h += `<div class="resumen">${pr.completo ? (pr.urgente ? `<b>Prioritario (paliativo):</b> primer cupo disponible desde que está listo.`
            : `<b>Programado:</b> el modelo predice una espera ideal de <b>${num(pr.w)} días hábiles</b> desde hoy, acotada a la ventana del control (w̄ = ${pr.wbar}); busca desde el ${corta(pr.desde)}.`)
            : `Busca el primer cupo desde el ${corta(pr.desde)} con sillón, personal de enfermería y la reserva γ = ${Math.round(pr.gamma * 100)}% para pacientes paliativos.`}
            <br><span class="ref">${plural(pr.rel.length, 'sesión', 'sesiones')} de ${pr.dur * cfg.BLOQUE_MIN} min · ${plural(pr.kappa, 'administración', 'administraciones')} de citostáticos</span></div>`;
        if (pr.reacomodo) h += tarjetaReagenda('reacomodo');
        if (pr.estandar) h += tarjetaReagenda('estandar');
        else h += '<div class="resumen"><b>Sin cupo</b> en el horizonte con estas condiciones.</div>';
        if (pr.completo) h += `<div class="ref">${pr.greedy ? `Regla de referencia (greedy, Pham et al.): ${corta(pr.greedy.t)} en ${nomSillon(pr.greedy.l)}.` : 'Regla de referencia (greedy): sin cupo.'}</div>`;
      }
    } else if (gestion.tab === 'toxicidad') {
      const dmax = cfg.DELTA_MAX, tx = gestion.tox;
      h += `<p class="nota">Si el control detecta toxicidad (por ejemplo, defensas bajas) o se cancela, ${yLasSiguientes(restantes.length - 1)} se posterga en bloque, con el mismo espaciado del protocolo. El sistema elige solo el mejor cupo dentro de la tolerancia, libera los cupos actuales y genera el aviso a farmacia.</p>
        <label>Postergar al menos <select id="gDelta">${Array.from({ length: dmax }, (_, k) => k + 1).map(v =>
          `<option value="${v}" ${tx && tx.delta === v ? 'selected' : ''}>${plural(v, 'día hábil', 'días hábiles')} (desde el ${corta(ses.dia + v)})</option>`).join('')}</select></label>
        <div class="acciones"><button class="pri" id="gToxBuscar">Reasignar automáticamente</button>
          <button class="sec" id="gOmitir">Omitir solo esta sesión</button></div>`;
      if (tx) {
        const pr = tx.prop, op = pr.opcion;
        if (!op) h += '<div class="resumen error-msg"><b>Sin cupo</b> en el horizonte de la agenda con esta postergación.</div>';
        else {
          const sol = pr[op], pv = tx.previa, primera = pv.agenda.sesiones[pv.pac.sesiones[pr.k]];
          h += `<div class="opcion sel"><h4><span>Reasignación propuesta${op === 'reacomodo' ? ' (con reacomodo)' : ''}</span>` +
            `<span class="ges ${pr.dentroTol ? 'ok' : 'no'}">${pr.dentroTol ? 'Dentro de la tolerancia' : 'Fuera de la tolerancia: avisar al oncólogo'}</span></h4>
            <div class="det"><div><b>Nuevo inicio:</b> ${larga(sol.t)}, ${hora(primera.bloque)} · ${nomSillon(sol.l)}</div>
              <div>Se posterga ${plural(sol.t - pr.original, 'día hábil', 'días hábiles')} (tolerancia: hasta el ${corta(pr.limiteTol)}, ${dmax} días hábiles ≈ 7 corridos)</div>
              ${chipsSesiones(pv.agenda, pv.pac.sesiones.slice(pr.k))}
              <div class="ref">Aviso a farmacia: no preparar las drogas del ${corta(pr.original)}.</div></div>
            ${op === 'reacomodo' ? htmlCambios(pv.cambios) : ''}
            <div class="acciones"><button class="pri" id="gToxConfirmar">Confirmar reasignación</button></div></div>`;
        }
      }
    } else if (gestion.tab === 'cancelar') {
      h += `<p class="nota">Se cancela ${yLasSiguientes(restantes.length - 1)} (${restantes.map(id => corta(agenda.sesiones[id].dia)).join(', ')}). Los cupos quedan libres para otros pacientes.</p>
        <div class="acciones"><button class="pri peligro" id="gCancelarSes">Cancelar ${plural(restantes.length, 'sesión', 'sesiones')}</button></div>`;
    }
    caja.innerHTML = h;
  }
  function eventosGestion(e) {
    const t = e.target;
    if (t.closest('#gCerrar')) { cerrarGestion(); render(); return; }
    const tab = t.closest('#gTabs button');
    if (tab) {
      gestion.tab = tab.dataset.tab; gestion.msg = '';
      if (gestion.tab === 'hora') previsualizarHora();
      else if (gestion.tab === 'reagendar' && gestion.reag) previsualizarReagenda(gestion.reag.opcionSel);
      else if (gestion.tab === 'toxicidad' && gestion.tox && gestion.tox.prop.opcion) previsualizarToxicidad();
      else previaGestion = null;
      if (previaGestion) diaVista = agenda.sesiones[gestion.sid].dia;
      render(); return;
    }
    const seg = t.closest('#gKappa button');
    if (seg) { [...seg.parentNode.children].forEach(x => x.classList.toggle('on', x === seg)); return; }
    if (t.closest('#gAplicarHora')) {
      const o = gestion.horas.opciones[gestion.horaSel], sid = gestion.sid, antes = agenda.sesiones[sid];
      const desc = `${nomSillon(antes.l)} ${hora(antes.bloque)}`;
      const res = agenda.aplicarHora(sid, o.l, o.s, o.pos), otras = res.cambios.filter(x => x.id !== sid).length;
      guardar(); const id = sid; abrirGestion(id, 'hora', false);
      gestion.msg = `<div class="resumen ok-msg">Cambio aplicado: de ${desc} a <b>${nomSillon(o.l)} ${hora(agenda.sesiones[id].bloque)}</b>${otras ? ` · se ajustó la hora de ${plural(otras, 'otra sesión', 'otras sesiones')}` : ''}.</div>`;
      render(); return;
    }
    if (t.closest('#gGuardarDatos')) {
      const ses = agenda.sesiones[gestion.sid], kb = document.querySelector('#gKappa button.on');
      const durNueva = Math.ceil(+$('gDur').value / cfg.BLOQUE_MIN);
      const res = agenda.editarDatos(gestion.sid, { dur: durNueva !== ses.dur || $('gTodas').checked ? durNueva : null, todas: $('gTodas').checked,
        kc: null, nombre: $('gNombre') ? $('gNombre').value.trim() : null });
      if (!res.ok) { gestion.msg = `<div class="resumen error-msg"><b>No cabe</b> en su sillón el ${res.fallas.map(corta).join(', ')}. Usa <i>Cambiar hora</i> o <i>Reagendar</i>.</div>`; render(); return; }
      guardar(); const id = gestion.sid; abrirGestion(id, 'datos', false);
      gestion.msg = `<div class="resumen ok-msg">Datos guardados.${res.cambios.length ? ` Se ajustó la hora de ${plural(res.cambios.length, 'sesión', 'sesiones')} del mismo sillón y día.` : ''}</div>`;
      render(); return;
    }
    if (t.closest('#gBuscar')) { buscarReagenda(); return; }
    if (t.closest('#gToxBuscar')) {
      const delta = +$('gDelta').value, pr = agenda.proponerToxicidad(gestion.sid, delta);
      gestion.tox = { delta, prop: pr, previa: null };
      if (pr.opcion) { const copia = agenda.copia(); gestion.tox.previa = { agenda: copia, ...copia.aplicarReagenda(pr, pr.opcion) }; previsualizarToxicidad(); }
      else previaGestion = null;
      render(); return;
    }
    if (t.closest('#gToxConfirmar')) {
      const pr = gestion.tox.prop, res = agenda.aplicarReagenda(pr, pr.opcion), p = res.pac, primera = agenda.sesiones[p.sesiones[pr.k]];
      guardar(); cerrarGestion(); resaltado = p.pid; diaVista = primera.dia; verSala(primera.l);
      aviso = `<div class="resumen ok-msg"><b>${esc(p.pid)} reasignado por toxicidad o control.</b> Desde el ${larga(primera.dia)} a las ${hora(primera.bloque)}, ` +
              `${nomSillon(primera.l)}${pr.dentroTol ? '' : ' (fuera de la tolerancia: avisar al oncólogo)'}. ` +
              `<b>Aviso a farmacia:</b> no preparar las drogas del ${corta(pr.original)}. El cupo liberado queda disponible para otros pacientes.` +
              (res.cambios.length ? ` Se ajustaron ${plural(res.cambios.length, 'sesión', 'sesiones')} de otros pacientes.` : '') + '</div>';
      render(); ($('cajaIngreso').open = true, $('cajaIngreso')).scrollIntoView({ behavior: 'smooth', block: 'start' }); return;
    }
    if (t.closest('#gOmitir')) {
      const ses = agenda.sesiones[gestion.sid];
      if (!confirm('¿Omitir solo esta sesión? Las demás sesiones del paciente no cambian.')) return;
      const pid = ses.pid, dia = ses.dia; agenda.omitirSesion(gestion.sid);
      guardar(); cerrarGestion();
      aviso = `<div class="resumen ok-msg">Se omitió la sesión del ${corta(dia)} de ${esc(pid)}. <b>Aviso a farmacia:</b> no preparar sus drogas para ese día.</div>`;
      render(); return;
    }
    const reag = t.closest('[data-reagendar]');
    if (reag) {
      const op = reag.dataset.reagendar, r = gestion.reag, res = agenda.aplicarReagenda(r.prop, op);
      const p = res.pac, primera = agenda.sesiones[p.sesiones[r.prop.k]], movidas = res.cambios.length;
      guardar(); cerrarGestion(); resaltado = p.pid; diaVista = primera.dia; verSala(primera.l);
      aviso = `<div class="resumen ok-msg"><b>${esc(p.pid)} reagendado.</b> Desde el ${larga(primera.dia)} a las ${hora(primera.bloque)}, ${nomSillon(primera.l)}.` +
              (movidas ? ` Se ajustaron ${plural(movidas, 'sesión', 'sesiones')} de otros pacientes.` : '') + '</div>';
      render(); ($('cajaIngreso').open = true, $('cajaIngreso')).scrollIntoView({ behavior: 'smooth', block: 'start' }); return;
    }
    const card = t.closest('.opcion[data-rop]');
    if (card && card.dataset.rop !== gestion.reag.opcionSel) { previsualizarReagenda(card.dataset.rop); render(); return; }
    if (t.closest('#gCancelarSes')) {
      const ses = agenda.sesiones[gestion.sid];
      if (!confirm('¿Cancelar esta sesión y las siguientes del paciente?')) return;
      const pid = ses.pid, res = agenda.cancelarDesde(gestion.sid);
      guardar(); cerrarGestion();
      aviso = `<div class="resumen ok-msg">Se cancelaron ${plural(res.n, 'sesión', 'sesiones')} de ${esc(pid)}. Los cupos quedaron libres.</div>`;
      render();
    }
  }

  // ── Vista: agenda mostrada (con vista previa si hay una propuesta seleccionada) ──
  function previa() {
    if (previaGestion) return previaGestion;
    if (prop && opcionSel && previas[opcionSel]) {
      const pv = previas[opcionSel];
      return { agenda: pv.agenda, foco: new Set(pv.pac.sesiones), movidas: new Set(pv.cambios.map(x => x.id)),
               texto: `Vista previa de la <b>${opcionSel === 'reacomodo' ? 'opción B (reacomodo)' : 'opción A'}</b> del ingreso` };
    }
    return null;
  }

  function renderCalendario() {
    const pv = previa(), ag = pv ? pv.agenda : agenda, srv = ag.srv, d = diaVista, pct = b => (b / cfg.CAP_DIA * 100) + '%';
    const foco = pv ? pv.foco : new Set(), movidas = pv ? pv.movidas : new Set(), editando = gestion ? gestion.sid : null;
    $('calFecha').textContent = larga(d);
    $('calSub').textContent = `Día hábil ${d + 1} de la agenda` + (d < agenda.diaActual ? ' · pasado' : d === agenda.diaActual ? ' · hoy' : ` · en ${d - agenda.diaActual} día(s) hábil(es)`);
    $('vistaPrevia').hidden = !pv;
    $('vistaPrevia').innerHTML = pv ? `${pv.texto}: borde punteado = sesión propuesta, contorno ámbar = otra sesión que cambia de sillón u hora. Aún no se ha aplicado.` : '';
    let h = '<div class="eje"><div></div><div class="pista">';
    for (let x = cfg.HORA_INI; x <= cfg.HORA_FIN; x++) h += `<span class="h" style="left:${(x - cfg.HORA_INI) / (cfg.HORA_FIN - cfg.HORA_INI) * 100}%">${String(x).padStart(2, '0')}:00</span>`;
    // Rotulo de los turnos del personal (informativo: el paciente no elige turno)
    h += '</div></div><div class="turnos-cab"><div></div><div class="pista">';
    cfg.TURNOS.forEach(([i, f], s) => {
      h += `<div class="turno-cab" style="left:${pct(i)};width:${pct(f - i)}"><b>Turno ${cfg.NOMBRES_TURNO[s]}</b></div>`;
    });
    h += '</div></div>';
    document.querySelectorAll('#salaSel button').forEach(b => b.classList.toggle('on', +b.dataset.sala === salaVista));
    for (let l = 0; l < srv.L; l++) {
      if (srv.K > 1 && srv.salaDe[l] !== salaVista) continue;
      let usado = 0; for (let s = 0; s < srv.S; s++) usado += srv.cap[s] - srv.libre[srv.i(l, d, s)];
      h += `<div class="fila"><div class="nombre">Sillón ${srv.K > 1 ? numEnSala(l) : l + 1}<small>${Math.round(usado / cfg.CAP_DIA * 100)}% ocupado</small></div><div class="pista">`;
      if (!srv.disp[srv.d(l, d)]) h += `<div class="bloqueo fuera" style="left:0;width:100%">Fuera de servicio</div>`;
      else cfg.TURNOS.forEach(([i, f], s) => {
        if (!srv.abierto[srv.i(l, d, s)] && srv.equiposLibres(d, s, srv.salaDe[l]) <= 0)
          h += `<div class="bloqueo sinenf" style="left:${pct(i)};width:${pct(f - i)}">Sin personal de enfermería para este sillón</div>`;
      });
      for (let s = 0; s < srv.S; s++) for (const id of ag.orden.get(srv.i(l, d, s)) || []) {
        const x = ag.sesiones[id], p = ag.pacientePorId(x.pid), col = COLORES[catNom(p.cat)];
        const cls = ['ses', p.previo ? 'previo' : '', d < agenda.diaActual ? 'pasada' : '', foco.has(id) ? 'nueva' : '',
                     movidas.has(id) ? 'movida' : '', x.pid === resaltado ? 'resaltada' : '', id === editando ? 'editando' : ''].join(' ');
        const n = numSesion(ag, p, id), tot = totSesiones(p);
        h += `<div class="${cls}" data-ses="${id}" style="left:${pct(x.bloque)};width:${pct(x.dur)};border-color:${col};background:${col}22;color:${col}" ` +
             `title="${esc(x.pid)} · ${esc(cfg.PROTOCOLOS[p.prot].nombre)} · sesión ${n} de ${tot} · ${hora(x.bloque)}–${hora(x.bloque + x.dur)}${d >= agenda.diaActual ? ' · clic para gestionar' : ''}">` +
             `<b>${catNom(p.cat)} · ${esc(x.pid)}</b>${hora(x.bloque)} · ${n}/${tot}</div>`;
      }
      h += '</div></div>';
    }
    $('calendario').innerHTML = h;
    $('leyenda').innerHTML = cfg.CAT_ORDER.map(k => `<span><i style="background:${COLORES[k]}22;border-color:${COLORES[k]}"></i>${k} · ${esc(cfg.CATEGORIAS[k].nombre)} (${cfg.CATEGORIAS[k].grupo.toLowerCase()})</span>`).join('') +
      '<span>Tono claro = en tratamiento (simulado) · tono fuerte = ingreso manual · clic en una sesión futura para cambiar hora, datos o reagendar</span>';
  }

  function renderFranja() {
    const pv = previa(), ag = pv ? pv.agenda : agenda, d0 = agenda.diaActual;
    const marcadas = new Set(pv ? [...pv.foco].map(id => ag.sesiones[id].dia) : []);
    let h = '';
    for (let t = d0; t < d0 + 60; t++) {
      const o = ag.srv.ocupacion(t), col = o >= 0.9 ? '#E63946' : o >= 0.7 ? '#E0A800' : '#2E9E6B';
      h += `<button data-dia="${t}" class="${t === diaVista ? 'sel' : ''} ${marcadas.has(t) ? 'nueva' : ''} ${fecha(t).getDay() === 1 ? 'lunes' : ''}" ` +
           `style="height:${Math.max(6, o * 100)}%;background:${col}" title="${corta(t)} · ${Math.round(o * 100)}% ocupado"></button>`;
    }
    $('franja').innerHTML = h;
  }

  // Exposicion del personal: ICC semanal (MINSAL, 2016), indicador de control (no restriccion)
  function renderIcc() {
    const pv = previa(), ag = pv ? pv.agenda : agenda, sem = ag.iccSemanas(agenda.diaActual, 6), [n1, n2, lim] = cfg.ICC_NIVELES;
    const nivel = v => v < n1 ? 1 : v < n2 ? 2 : v <= lim ? 3 : 4, col = ['#2E9E6B', '#E0A800', '#E08C56', '#E63946'];
    const max = Math.max(lim * 1.15, ...sem.map(w => w.icc));
    $('icc').innerHTML = sem.map(w => {
      const n = nivel(w.icc);
      return `<div class="icc-col" title="${w.adm} administraciones de drogas de la Tabla 1 · ${num(w.horas, 0)} horas de personal de enfermería">
        <div class="icc-barra"><i style="height:${w.icc / max * 100}%;background:${col[n - 1]}"></i><span class="icc-lim" style="bottom:${lim / max * 100}%"></span></div>
        <b>${num(w.icc, 2)}</b><small>${n <= 3 ? 'nivel ' + n : 'sobre el límite'}</small><small>semana del ${corta(w.t0)}</small></div>`;
    }).join('');
  }

  function renderTabla() {
    // Por defecto todos los pacientes (los ingresados a mano primero); marcando la casilla, solo los ingresados a mano
    const ag = agenda, solo = $('soloManuales').checked;
    const lista = ag.pacientes.filter(p => !solo || !p.previo).slice().reverse();
    if (!lista.length) { $('tabla').innerHTML = '<tr><td class="vacio">Aún no hay ingresos manuales. Usa el formulario “Ingresar paciente”.</td></tr>'; return; }
    let h = '<tr><th>ID</th><th>Nombre</th><th>Tipo</th><th>Esquema</th><th>Exposición</th><th>Admisión</th><th>Inicio</th><th>Espera</th><th>GES</th><th>Sillón</th><th>Próxima sesión</th><th>w̄</th><th>Estado</th></tr>';
    for (const p of lista) {
      const prox = p.sesiones.map(id => ag.sesiones[id]).find(x => x.dia >= ag.diaActual);
      const ok = p.previo || !p.sesiones.length ? null : cumpleGes(p);
      const estado = [p.previo ? 'previo' : p.opcion === 'reacomodo' ? 'B · reacomodo' : 'A · estándar',
        p.reagendas ? `reagendado ×${p.reagendas}` : '', p.canceladas ? `${p.canceladas} cancelada(s)` : '', p.omitidas ? `${p.omitidas} omitida(s)` : ''].filter(Boolean).join(' · ');
      h += `<tr class="fila-pac" data-pid="${esc(p.pid)}"><td>${esc(p.pid)}</td><td>${esc(p.nombre)}</td>` +
           `<td><span class="punto" style="background:${COLORES[catNom(p.cat)]}"></span>${esc(catCfg(p.cat).corto)}</td>` +
           `<td>${esc(cfg.PROTOCOLOS[p.prot].nombre)}</td><td title="administraciones de citostáticos por sesión: ${esc(cfg.PROTOCOLOS[p.prot].drogas_t1.join(', ') || 'ninguna')}">${p.kappa}</td><td>${p.previo ? '—' : corta(p.a)}</td><td>${p.inicio >= 0 ? corta(p.inicio) : 'antes del día 1'}</td>` +
           `<td>${p.previo ? '—' : (p.inicio - p.a) + ' d'}</td><td>${ok === null ? '—' : `<span class="ges ${ok ? 'ok' : 'no'}">${ok ? 'Cumple' : 'No cumple'}</span>`}</td>` +
           `<td>${nomSillon(p.sillon)}</td><td>${prox ? corta(prox.dia) + ' ' + hora(prox.bloque) : p.canceladas ? 'cancelado' : 'terminado'}</td>` +
           `<td>${p.previo || catCfg(p.cat).urgente ? '—' : num(p.w)}</td><td>${estado}</td></tr>`;
    }
    $('tabla').innerHTML = h;
  }

  // ── Vista Layout: plano de la sala, detalle del sillon y estado de las drogas ──
  let sillonLay = null;
  const DG = () => window.DROGAS;
  const dosDig = n => String(n).padStart(2, '0');
  const fechaHora = d => `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()}/${d.getMonth() + 1} ${dosDig(d.getHours())}:${dosDig(d.getMinutes())}`;
  const conMin = (d, m) => new Date(d.getTime() + m * 60000);
  function inicioSesion(x) { const d = new Date(fecha(x.dia)); d.setHours(0, cfg.HORA_INI * 60 + x.bloque * cfg.BLOQUE_MIN, 0, 0); return d; }
  function habilAnterior(d) { const r = new Date(d); r.setHours(0, 0, 0, 0); do r.setDate(r.getDate() - 1); while (r.getDay() === 0 || r.getDay() === 6); return r; }
  // "Ahora" de la agenda: el dia actual de la agenda con la hora real del reloj
  function ahoraAgenda() { const d = new Date(fecha(agenda.diaActual)), r = new Date(); d.setHours(r.getHours(), r.getMinutes(), 0, 0); return d; }
  const horasTxt = h => h == null ? '—' : h % 24 === 0 && h >= 48 ? `${h / 24} d` : `${h} h`;
  // Preparacion (supuesto): el dia habil anterior a las 15:00 si la estabilidad alcanza hasta el fin de la sesion;
  // si no, el mismo dia 1 h antes de la sesion. Caducidad = preparacion + estabilidad de la mezcla.
  function planDroga(clave, x) {
    const D = DG().DROGAS[clave], ini = inicioSesion(x), fin = conMin(ini, x.dur * cfg.BLOQUE_MIN);
    const ant = habilAnterior(ini); ant.setHours(15, 0, 0, 0);
    const sAnt = D.f != null ? D.f : D.rt;
    if (sAnt != null && conMin(ant, sAnt * 60) >= fin)
      return { prep: ant, cad: conMin(ant, sAnt * 60), alm: D.f != null ? 'refrigerada' : 'a temperatura ambiente', anticipada: true, fin };
    const tope = new Date(ini); tope.setHours(7, 0, 0, 0);
    const prep = new Date(Math.max(conMin(ini, -60).getTime(), tope.getTime())), s = D.rt != null ? D.rt : D.f;
    const cad = conMin(prep, s * 60);
    return { prep, cad, alm: D.rt != null ? 'a temperatura ambiente' : 'refrigerada', anticipada: false, fin, insuf: cad < fin };
  }
  function estadoDroga(pl) {
    const ahora = ahoraAgenda();
    if (pl.fin <= ahora) return ['adm', 'Administrada'];
    if (ahora < pl.prep) return ['pend', 'Por preparar'];
    if (ahora < pl.cad) return ['ok', 'Lista'];
    return ['cad', 'Caducada'];
  }
  function drogasSesion(ag, p, id) {
    const e = DG().ESQUEMAS[cfg.PROTOCOLOS[p.prot].nombre] || { iv: [] }, j = numSesion(ag, p, id) - 1;
    return { iv: e.iv.map(d => typeof d === 'string' ? d : (j % d.cada === 0 ? d.droga : null)).filter(Boolean), oral: e.oral };
  }
  function sesionesDia(l, d) {
    const srv = agenda.srv, r = [];
    for (let s = 0; s < srv.S; s++) for (const id of agenda.orden.get(srv.i(l, d, s)) || []) r.push(agenda.sesiones[id]);
    return r.sort((a, b) => a.bloque - b.bloque);
  }
  const sillonesSala = k => { const r = []; for (let l = 0; l < agenda.L; l++) if (agenda.srv.salaDe[l] === k) r.push(l); return r; };
  const ICONO_SILLON = '<svg viewBox="0 0 48 40" aria-hidden="true"><path class="resp" d="M9 4h14a4 4 0 0 1 4 4v14H9a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z"/>' +
    '<path class="asie" d="M7 22h30a5 5 0 0 1 5 5v1a3 3 0 0 1-3 3H10a5 5 0 0 1-5-5v-2a2 2 0 0 1 2-2z"/><path class="pata" d="M12 31v5M36 31v5M41 24l3-6"/></svg>';
  function renderLayout() {
    if ($('vista-layout').hidden) return;
    const srv = agenda.srv, d = diaVista, k = salaVista, lista = sillonesSala(k), ahora = ahoraAgenda();
    if (sillonLay == null || srv.salaDe[sillonLay] !== k) sillonLay = lista.find(l => sesionesDia(l, d).length) ?? lista[0];
    $('layFecha').textContent = larga(d);
    $('laySub').textContent = `Día hábil ${d + 1}` + (d < agenda.diaActual ? ' · pasado' : d === agenda.diaActual ? ' · hoy' : ` · en ${d - agenda.diaActual} día(s) hábil(es)`);
    document.querySelectorAll('#laySala button').forEach(b => b.classList.toggle('on', +b.dataset.sala === k));
    $('layIzq').disabled = k === 0; $('layDer').disabled = k === srv.K - 1;
    const silla = l => {
      const ses = sesionesDia(l, d), n = numEnSala(l);
      let usado = 0; for (let s = 0; s < srv.S; s++) usado += srv.cap[s] - srv.libre[srv.i(l, d, s)];
      const oc = usado / cfg.CAP_DIA, fuera = !srv.disp[srv.d(l, d)];
      const curso = d === agenda.diaActual && ses.some(x => inicioSesion(x) <= ahora && ahora < conMin(inicioSesion(x), x.dur * cfg.BLOQUE_MIN));
      const est = fuera ? 'fuera' : !ses.length ? 'libre' : oc >= 0.9 ? 'alta' : oc >= 0.7 ? 'media' : 'baja';
      return `<button type="button" class="silla ${est} ${l === sillonLay ? 'sel' : ''}" data-l="${l}" title="Sillón ${n} · ${fuera ? 'fuera de servicio' : Math.round(oc * 100) + '% ocupado'}">` +
        `${curso ? '<i class="en-curso" title="Sesión en curso"></i>' : ''}${ICONO_SILLON}<b>${n}</b>` +
        `<span class="oc"><i style="width:${fuera ? 0 : Math.round(oc * 100)}%"></i></span>` +
        `<small>${fuera ? 'fuera de servicio' : ses.length ? `${ses.length} pac. · ${Math.round(oc * 100)}%` : 'libre'}</small></button>`;
    };
    const arriba = lista.slice(0, Math.ceil(lista.length / 2)), abajo = lista.slice(Math.ceil(lista.length / 2));
    const x = agenda.opts.salas[k];
    const turnos = cfg.TURNOS.map((_, s) => { const p = srv.dot(d, s, k); return `<span class="${p ? '' : 'sin'}">${cfg.NOMBRES_TURNO[s]}: ${p ? plural(p, 'profesional', 'profesionales') : 'sin personal'}</span>`; }).join('');
    $('layPlano').className = 'plano sala' + (k + 1);
    $('layPlano').innerHTML = `<div class="muro">Sala ${k + 1} · ${x.n} sillones</div>
      <div class="fila-sillas">${arriba.map(silla).join('')}</div>
      <div class="pasillo"><div class="puerta">Puerta</div><div class="estacion"><b>Estación de enfermería</b>${turnos}<span>${plural(x.tens, 'TENS', 'TENS')}</span></div></div>
      <div class="fila-sillas">${abajo.map(silla).join('')}</div>`;
    $('layLeyenda').innerHTML = '<span><i class="ley libre"></i>libre</span><span><i class="ley baja"></i>menos de 70%</span><span><i class="ley media"></i>70–90%</span>' +
      '<span><i class="ley alta"></i>90% o más</span><span><i class="ley fuera"></i>fuera de servicio</span><span><i class="ley curso"></i>sesión en curso</span>';
    renderDetalleSillon();
  }
  function renderDetalleSillon() {
    const srv = agenda.srv, l = sillonLay, d = diaVista, ses = sesionesDia(l, d);
    const ocT = cfg.TURNOS.map(([i, f], s) => {
      const u = (srv.cap[s] - srv.libre[srv.i(l, d, s)]) / srv.cap[s];
      return `<div class="oc-turno"><span>Turno ${cfg.NOMBRES_TURNO[s]}</span><span class="oc"><i style="width:${Math.round(u * 100)}%"></i></span><b>${Math.round(u * 100)}%</b></div>`;
    }).join('');
    let h = `<div class="det-cab"><div><h3>${nomSillon(l)}</h3><span class="ref">${larga(d)}${srv.disp[srv.d(l, d)] ? '' : ' · fuera de servicio'}</span></div></div>${ocT}`;
    h += `<h4 class="det-sub">Pacientes del día</h4>`;
    if (!ses.length) h += '<p class="ref">Sin sesiones agendadas en este sillón este día.</p>';
    for (const x of ses) {
      const p = agenda.pacientePorId(x.pid), pr = cfg.PROTOCOLOS[p.prot], col = COLORES[catNom(p.cat)];
      const dr = drogasSesion(agenda, p, x.id), ini = inicioSesion(x);
      h += `<div class="pac" style="border-left-color:${col}">
        <div class="pac-cab"><b>${hora(x.bloque)}–${hora(x.bloque + x.dur)} · ${quien(x.pid)}</b><span class="tipo" style="color:${col};background:${col}1A">${esc(catCfg(p.cat).corto)}</span></div>
        <div class="ref">${esc(pr.nombre)} (${esc(pr.esquema)}) · ${esc(pr.uso)} · sesión ${numSesion(agenda, p, x.id)} de ${totSesiones(p)} · ${x.dur * cfg.BLOQUE_MIN} min · exposición: ${plural(x.kappa, 'administración', 'administraciones')} de citostáticos</div>
        <div class="drogas">` +
        dr.iv.map(c => {
          const D = DG().DROGAS[c], pl = planDroga(c, x), [ce, te] = estadoDroga(pl), F = DG().FUENTES[D.fuente];
          return `<div class="droga"><div class="droga-cab"><b>${esc(D.nombre)}</b><span class="est-droga ${ce}">${te}</span></div>` +
            `<div class="droga-t"><span>Preparación: <b>${fechaHora(pl.prep)}</b> (${pl.anticipada ? 'día anterior' : 'mismo día'}, ${pl.alm})</span>` +
            `<span class="${pl.insuf ? 'alerta' : ''}">Caduca: <b>${fechaHora(pl.cad)}</b>${pl.insuf ? ' · caduca antes de terminar la sesión: preparar justo antes' : ''}</span></div>` +
            `<small>${esc(D.mezcla)} · estable ${horasTxt(D.f)} refrigerada y ${horasTxt(D.rt)} a temperatura ambiente${D.nota ? ' · ' + esc(D.nota) : ''} · ` +
            `<a href="${F.url}" target="_blank" rel="noopener" title="${esc(F.txt)}">fuente: BC Cancer</a></small></div>`;
        }).join('') + `</div>
        ${dr.oral ? `<div class="ref">Parte oral del esquema: ${esc(dr.oral)} (la toma el paciente; farmacia no la prepara para el sillón).</div>` : ''}
        <button type="button" class="enlace" data-ir-ses="${x.id}">Ver en el calendario →</button>
      </div>`;
    }
    h += `<h4 class="det-sub">Próximos días en este sillón</h4><div class="proximos">`;
    for (let t = d + 1; t <= Math.min(d + 10, agenda.T - 1); t++) {
      const s2 = sesionesDia(l, t);
      h += `<button type="button" class="prox" data-dia="${t}"><b>${corta(t)}</b><span>${s2.length ? s2.map(y => `${hora(y.bloque)} ${esc(y.pid)} (${esc(cfg.PROTOCOLOS[agenda.pacientePorId(y.pid).prot].nombre)})`).join(' · ') : 'libre'}</span></button>`;
    }
    h += `</div><p class="ref nota-drogas">Estabilidades de la mezcla final según BC Cancer (2026). Supuesto de preparación: día hábil anterior a las 15:00 si la estabilidad alcanza hasta el fin de la sesión; si no, el mismo día 1 h antes. Estado calculado con la hora actual en el día de hoy de la agenda.</p>`;
    $('layDetalle').innerHTML = h;
  }
  function conectarLayout() {
    $('laySala').onclick = e => { const b = e.target.closest('button[data-sala]'); if (b) { salaVista = +b.dataset.sala; sillonLay = null; render(); } };
    $('layIzq').onclick = () => { salaVista = 0; sillonLay = null; render(); };
    $('layDer').onclick = () => { salaVista = agenda.srv.K - 1; sillonLay = null; render(); };
    $('layAnt').onclick = () => { diaVista = Math.max(0, diaVista - 1); render(); };
    $('laySig').onclick = () => { diaVista = Math.min(agenda.T - 1, diaVista + 1); render(); };
    $('layHoy').onclick = () => { diaVista = agenda.diaActual; render(); };
    $('layPlano').onclick = e => { const b = e.target.closest('.silla'); if (b) { sillonLay = +b.dataset.l; renderLayout(); if (window.matchMedia('(max-width: 1180px)').matches) $('layDetalle').scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
    $('layDetalle').onclick = e => {
      const pd = e.target.closest('[data-dia]'); if (pd) { diaVista = +pd.dataset.dia; render(); return; }
      const ir = e.target.closest('[data-ir-ses]');
      if (ir) { const x = agenda.sesiones[+ir.dataset.irSes]; diaVista = x.dia; verSala(x.l); resaltado = x.pid; irA('calendario'); render(); }
    };
  }


  // ── Paneles flotantes movibles y minimizables (pantallas anchas): para ver la vista previa del calendario detras ──
  const ASA_HTML = '<div class="asa" data-asa title="Arrastra para mover el panel"><span class="asa-txt">⠿ Arrastra para mover</span><span class="asa-btns"><button type="button" class="asa-min" title="Minimizar">–</button><button type="button" class="asa-rest" title="Volver a su lugar">↺</button></span></div>';
  let posPaneles = {};
  try { posPaneles = JSON.parse(localStorage.getItem(CLAVE + '-paneles') || '{}'); } catch (e) { posPaneles = {}; }
  function guardarPaneles() { try { localStorage.setItem(CLAVE + '-paneles', JSON.stringify(posPaneles)); } catch (e) { /* sin almacenamiento */ } }
  function aplicarPanel(el) {
    const st = posPaneles[el.dataset.movible] || {};
    el.style.transform = st.dx || st.dy ? `translate(${st.dx || 0}px, ${st.dy || 0}px)` : '';
    el.classList.toggle('min', !!st.min);
    const b = el.querySelector(':scope > .asa .asa-min'); if (b) { b.textContent = st.min ? '+' : '–'; b.title = st.min ? 'Mostrar' : 'Minimizar'; }
  }
  function prepararPaneles() {
    const g = $('cajaGestion');
    if (!g.hidden && !g.querySelector(':scope > .asa')) g.insertAdjacentHTML('afterbegin', ASA_HTML);
    document.querySelectorAll('[data-movible]').forEach(aplicarPanel);
  }
  function conectarPaneles() {
    document.addEventListener('click', e => {
      const asa = e.target.closest('[data-asa]'); if (!asa) return;
      const el = asa.closest('[data-movible]'), id = el.dataset.movible, st = posPaneles[id] = posPaneles[id] || {};
      if (e.target.closest('.asa-min')) { st.min = !st.min; e.stopPropagation(); }
      else if (e.target.closest('.asa-rest')) { posPaneles[id] = {}; e.stopPropagation(); }
      else return;
      guardarPaneles(); aplicarPanel(el);
    });
    document.addEventListener('pointerdown', e => {
      const asa = e.target.closest('[data-asa]');
      if (!asa || e.target.closest('button') || window.matchMedia('(max-width: 980px)').matches) return;
      const el = asa.closest('[data-movible]'), id = el.dataset.movible, st = posPaneles[id] = posPaneles[id] || {};
      const x0 = e.clientX, y0 = e.clientY, dx0 = st.dx || 0, dy0 = st.dy || 0, r0 = el.getBoundingClientRect();
      e.preventDefault(); asa.setPointerCapture(e.pointerId); el.classList.add('moviendo');
      const mover = ev => {
        // Que siempre quede a la vista al menos el asa del panel
        let dx = dx0 + ev.clientX - x0, dy = dy0 + ev.clientY - y0;
        const izq = r0.left + (dx - dx0), arr = r0.top + (dy - dy0);
        if (izq < 8 - r0.width + 80) dx += 8 - r0.width + 80 - izq;
        if (izq > window.innerWidth - 80) dx -= izq - (window.innerWidth - 80);
        if (arr < 56) dy += 56 - arr;
        if (arr > window.innerHeight - 40) dy -= arr - (window.innerHeight - 40);
        st.dx = Math.round(dx); st.dy = Math.round(dy); el.style.transform = `translate(${st.dx}px, ${st.dy}px)`;
      };
      const soltar = () => { asa.removeEventListener('pointermove', mover); asa.removeEventListener('pointerup', soltar); asa.removeEventListener('pointercancel', soltar);
        el.classList.remove('moviendo'); guardarPaneles(); };
      asa.addEventListener('pointermove', mover); asa.addEventListener('pointerup', soltar); asa.addEventListener('pointercancel', soltar);
    });
    // Doble clic en el asa: vuelve a su lugar
    document.addEventListener('dblclick', e => {
      const asa = e.target.closest('[data-asa]'); if (!asa || e.target.closest('button')) return;
      const el = asa.closest('[data-movible]'); posPaneles[el.dataset.movible] = {}; guardarPaneles(); aplicarPanel(el);
    });
  }
  function render() {
    $('hoyFecha').textContent = larga(agenda.diaActual);
    const met = datos.metricas[String(agenda.Lmodelo)];
    $('cfgModelo').textContent = `Modelo activo: XGBoost F3 entrenado para ${agenda.Lmodelo} sillones (${met.instancias} instancias del régimen alternante; ` +
      `R² ${num(met.R2, 2)}, error medio ${num(met.MAE)} días)` + (agenda.Lmodelo !== agenda.L ? `, con la capacidad libre escalada a los ${agenda.L} sillones de INCANCER.` : '.') +
      ` Pacientes nuevos por día en la simulación: ${num(agenda.tasaLlegadas(), 1)}${agenda.opts.lam == null ? ' (automático; escribe un valor para fijarlo)' : ''}.`;
    $('cfgLam').placeholder = `Automático: ${num(agenda.tasaLlegadas(), 1)}`;
    if (agenda.srv.K > 1) for (let k = 0; k < 2; k++) {
      const x = agenda.opts.salas[k];
      $('salaInfo' + k).textContent = `${x.n} sillones · ${x.enf} profesional${x.enf > 1 ? 'es' : ''} de enfermería y ${x.tens} TENS`;
    }
    document.querySelectorAll('.v-ratio').forEach(e => { e.textContent = agenda.opts.ratio; });
    const icc = agenda.opts.iccMax, lim = icc * 4, mTxt = `${num(lim, 0)}`;
    document.querySelectorAll('.v-m').forEach(e => { e.textContent = mTxt; });
    $('cfgPrioridadNota').textContent = {
      enfermeria: 'Nunca se usa un sillón que el personal de su sala no alcanza a atender. Si conviene, se puede usar parte del espacio reservado para paliativos o superar el límite de exposición del personal, con penalización.',
      sillon: 'Nunca se usa el espacio reservado para pacientes paliativos. Si conviene, se puede abrir 1 sillón extra por profesional o superar el límite de exposición del personal, con penalización.',
      carga: 'Nunca se supera el límite de exposición del personal (ICC). Si conviene, se puede usar parte del espacio reservado para paliativos o abrir 1 sillón extra por profesional, con penalización.'
    }[agenda.srv.prioridad] + ` La agenda inicial simulada no se ve afectada. Límite de exposición: ${num(lim, 0)} administraciones de citostáticos por profesional y turno (ICC ${num(icc)} × 4 h efectivas).`;
    renderGestion(); renderPropuesta(); renderCalendario(); renderFranja(); renderIcc(); renderTabla(); actualizarPrep(); actualizarExpo();
    posicionarPop(); renderLayout(); prepararPaneles();
  }

  function descargarCsv() {
    const ag = agenda, filas = [['id', 'nombre', 'tipo', 'esquema', 'administraciones_citostaticos', 'drogas_tabla1_niosh', 'sesion', 'fecha', 'hora_inicio', 'hora_fin', 'sala', 'sillon', 'tipo_ingreso']];
    for (const p of ag.pacientes) p.sesiones.forEach(id => {
      const x = ag.sesiones[id], f = fecha(x.dia);
      filas.push([p.pid, p.nombre, tipoNom(p.cat), cfg.PROTOCOLOS[p.prot].nombre, x.kappa, cfg.PROTOCOLOS[p.prot].drogas_t1.join(', '), numSesion(ag, p, id),
        `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`,
        hora(x.bloque), hora(x.bloque + x.dur), salaDe(x.l) + 1, numEnSala(x.l), p.previo ? 'en tratamiento' : 'ingreso manual']);
    });
    const csv = '﻿' + filas.map(f => f.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'agenda_quimioterapia.csv'; a.click(); URL.revokeObjectURL(a.href);
  }

  // ── Navegacion: barra lateral y vistas (calendario, estadisticas, como funciona) ──
  const VISTAS = ['calendario', 'layout', 'estadisticas', 'modelo', 'como-funciona'];
  function irA(vista, sinHash) {
    if (!VISTAS.includes(vista)) vista = 'calendario';
    for (const v of VISTAS) $('vista-' + v).hidden = v !== vista;
    document.querySelectorAll('.nav-lista a').forEach(a => a.classList.toggle('on', a.dataset.vista === vista));
    $('migaVista').textContent = $('vista-' + vista).dataset.titulo;
    if (!sinHash && location.hash !== '#' + vista) history.replaceState(null, '', '#' + vista);
    cerrarMenuMovil(); window.scrollTo(0, 0);
    if (vista === 'layout' && agenda) renderLayout();
    if (window.MODELO_MAT) { if (vista === 'modelo') window.MODELO_MAT.mostrar(); else window.MODELO_MAT.detener(); }
  }
  function cerrarMenuMovil() { $('app').classList.remove('movil-abierto'); $('velo').hidden = true; }
  // Desplegables de la vista calendario: uno a la vez; al abrir uno se cierra la gestion de una sesion
  function conectarDesplegables() {
    for (const id of ['cajaUnidad', 'cajaIngreso']) $(id).addEventListener('toggle', () => {
      if (!$(id).open) return;
      const otro = id === 'cajaUnidad' ? 'cajaIngreso' : 'cajaUnidad';
      $(otro).open = false;
      if (gestion) { cerrarGestion(); render(); }
    });
    // Clic fuera de los paneles (y fuera del calendario, que muestra la vista previa) los cierra en pantallas anchas
    document.addEventListener('click', e => {
      if (window.matchMedia('(max-width: 980px)').matches || !document.contains(e.target) || e.target.closest('.paneles, .principal, .nav, .top')) return;
      $('cajaUnidad').open = false; $('cajaIngreso').open = false;
    });
  }
  function conectarNavegacion() {
    conectarDesplegables();
    document.querySelector('.nav-lista').onclick = e => { const a = e.target.closest('a[data-vista]'); if (a) { e.preventDefault(); irA(a.dataset.vista); } };
    window.addEventListener('hashchange', () => irA(location.hash.slice(1), true));
    $('btnPlegar').onclick = () => {
      if (window.matchMedia('(max-width: 900px)').matches) { cerrarMenuMovil(); return; }
      const pl = $('app').classList.toggle('plegado');
      try { localStorage.setItem(CLAVE + '-plegado', pl ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
    };
    $('btnMenu').onclick = () => { $('app').classList.add('movil-abierto'); $('velo').hidden = false; };
    $('velo').onclick = cerrarMenuMovil;
    try { if (localStorage.getItem(CLAVE + '-plegado') === '1') $('app').classList.add('plegado'); } catch (e) { /* sin almacenamiento */ }
    irA(location.hash.slice(1) || 'calendario', true);
  }

  // ── Eventos ──
  function conectar() {
    conectarNavegacion(); conectarLayout(); conectarPaneles();
    $('formIngreso').onsubmit = calcular;
    $('propuesta').onclick = e => {
      const conf = e.target.closest('[data-confirmar]');
      if (conf) { confirmar(conf.dataset.confirmar); return; }
      if (e.target.id === 'btnCancelar') { limpiarPropuesta(); aviso = ''; render(); return; }
      const card = e.target.closest('.opcion');
      if (card && card.dataset.op !== opcionSel) { opcionSel = card.dataset.op; diaVista = prop[opcionSel].t; verSala(prop[opcionSel].l); render(); enfocarPropuesta(); }
    };
    $('popCerrar').onclick = e => { e.stopPropagation(); limpiarPropuesta(); aviso = ''; render(); };
    $('popMin').onclick = e => { e.stopPropagation(); const m = $('popProp').classList.toggle('min'); $('popMin').textContent = m ? '+' : '–'; $('popMin').title = m ? 'Mostrar' : 'Minimizar'; };
    document.querySelector('#popProp .pop-cab').onclick = () => { if ($('popProp').classList.contains('min')) $('popMin').click(); };
    window.addEventListener('resize', posicionarPop);
    $('cajaGestion').onclick = eventosGestion;
    $('cajaGestion').onchange = e => {
      if (e.target.id === 'gHora') { gestion.horaSel = +e.target.value; previsualizarHora(); render(); }
    };
    $('cajaGestion').oninput = e => { if (e.target.id === 'gDur') $('gDurTxt').textContent = `${e.target.value} min`; };
    $('btnAnt').onclick = () => { diaVista = Math.max(0, diaVista - 1); render(); };
    $('btnSig').onclick = () => { diaVista = Math.min(agenda.T - 1, diaVista + 1); render(); };
    $('btnHoy').onclick = () => { diaVista = agenda.diaActual; render(); };
    $('salaSel').onclick = e => { const b = e.target.closest('button[data-sala]'); if (b) { salaVista = +b.dataset.sala; render(); } };
    $('franja').onclick = e => { const b = e.target.closest('button'); if (b) { diaVista = +b.dataset.dia; irA('calendario'); render(); } };
    $('soloManuales').onchange = renderTabla;
    $('tabla').onclick = e => {
      const tr = e.target.closest('tr[data-pid]'); if (!tr) return;
      irA('calendario');
      const p = agenda.pacientePorId(tr.dataset.pid), prox = p.sesiones.find(id => agenda.sesiones[id].dia >= agenda.diaActual);
      if (prox != null) abrirGestion(prox);
      else { resaltado = p.pid; if (p.sesiones.length) diaVista = agenda.sesiones[p.sesiones[0]].dia; render(); }
    };
    $('calendario').onclick = e => {
      const s = e.target.closest('.ses'); if (!s) return;
      const id = +s.dataset.ses, ses = agenda.sesiones[id];
      if (!ses || ses.anulada) return;           // sesion que solo existe en la vista previa
      abrirGestion(id);
    };
    $('btnAvanzar').onclick = () => {
      if (agenda.diaActual >= agenda.T - cfg.MAX_SPAN - 2) return;
      agenda.diaActual++; diaVista = agenda.diaActual; limpiarPropuesta(); cerrarGestion(); aviso = ''; guardar(); render();
    };
    $('btnGenerar').onclick = () => {
      const hay = agenda.pacientes.some(p => !p.previo);
      if (hay && !confirm('Generar una nueva agenda inicial borra los pacientes ingresados. ¿Continuar?')) return;
      $('cargando').hidden = false; $('cargando').textContent = 'Generando la agenda inicial…';
      setTimeout(() => { nuevaAgenda(); aviso = ''; render(); $('cargando').hidden = true; }, 30);
    };
    // La reserva gamma y la carga maxima m se aplican sin regenerar; los sillones por profesional de enfermeria, al generar
    for (const id of ['cfgGamma', 'cfgM', 'cfgPrioridad']) $(id).onchange = () => {
      agenda.opts.gamma = +$('cfgGamma').value; agenda.opts.iccMax = +$('cfgM').value || agenda.opts.iccMax;
      agenda.opts.prioridad = $('cfgPrioridad').value;
      agenda.srv.iccMax = agenda.opts.iccMax; agenda.srv.prioridad = agenda.opts.prioridad;
      limpiarPropuesta(); cerrarGestion(); aviso = ''; guardar(); render();
    };
    $('btnCsv').onclick = descargarCsv;
  }

  // ── Inicio ──
  fetch('modelo.json?v=202612151200').then(r => r.json()).then(j => {
    datos = j; cfg = j.config;
    COLORES = Object.fromEntries(cfg.CAT_ORDER.map(k => [k, cfg.CATEGORIAS[k].color]));
    $('cfgM').value = cfg.ICC_NIVELES[2];
    if (!recuperar()) nuevaAgenda();
    diaVista = agenda.diaActual;
    armarFormulario(); conectar(); render();
    $('cargando').hidden = true;
  }).catch(err => { $('cargando').textContent = 'No se pudo cargar el modelo: ' + err; });
})();

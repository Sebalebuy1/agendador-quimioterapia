/* Vista "Modelo matematico": formulas (KaTeX), diagrama del proceso general y animacion paso a paso del algoritmo. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let listo = false;

  // ── Formulas ──
  function renderFormulas(raiz) {
    if (!window.katex) return false;
    raiz.querySelectorAll('.m').forEach(el => {
      if (el.dataset.tex) return;
      el.dataset.tex = el.textContent;
      try { window.katex.render(el.dataset.tex, el, { throwOnError: false }); } catch (e) { /* queda el texto */ }
    });
    if (window.renderMathInElement) raiz.querySelectorAll('.mm-eq').forEach(el => window.renderMathInElement(el, { delimiters: [{ left: '$$', right: '$$', display: true }], throwOnError: false }));
    return true;
  }

  // ── Utilidades SVG ──
  function texto(x, y, lineas, cls, ancla) {
    const ls = Array.isArray(lineas) ? lineas : [lineas];
    return `<text x="${x}" y="${y}" class="${cls || ''}" text-anchor="${ancla || 'middle'}">` +
      ls.map((l, k) => `<tspan x="${x}" dy="${k ? '1.25em' : 0}">${esc(l)}</tspan>`).join('') + '</text>';
  }
  function caja(x, y, w, h, lineas, cls) {
    const n = Array.isArray(lineas) ? lineas.length : 1;
    return `<g class="mm-caja ${cls || ''}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9"/>` +
      texto(x + w / 2, y + h / 2 - (n - 1) * 0.62 * 13 + 4.5, lineas) + '</g>';
  }
  function rombo(cx, cy, w, h, lineas, cls) {
    return `<g class="mm-caja mm-rombo ${cls || ''}"><path d="M${cx} ${cy - h / 2} L${cx + w / 2} ${cy} L${cx} ${cy + h / 2} L${cx - w / 2} ${cy} Z"/>` +
      texto(cx, cy - ((Array.isArray(lineas) ? lineas.length : 1) - 1) * 8 + 4, lineas) + '</g>';
  }
  const flecha = (d, cls) => `<path class="mm-flecha ${cls || ''}" d="${d}" marker-end="url(#mmPunta)"/>`;
  const etiqueta = (x, y, t, anc) => texto(x, y, t, 'mm-etq', anc || 'middle');
  const defs = `<defs><marker id="mmPunta" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0 0 L10 5 L0 10 z" class="mm-punta"/></marker>
    <pattern id="mmRayas" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" class="mm-raya-f"/><line x1="0" y1="0" x2="0" y2="8" class="mm-raya"/></pattern></defs>`;

  // ── Diagrama 1: proceso general ──
  function diagrama1() {
    let h = `<svg viewBox="0 0 1000 700" role="img" aria-label="Proceso general de agendamiento">${defs}`;
    // Carril A: agenda inicial
    h += `<rect class="mm-carril" x="8" y="10" width="984" height="214" rx="14"/>` + texto(24, 34, 'A · Antes del día 1: agenda inicial simulada (calentamiento)', 'mm-carril-t', 'start');
    h += `<rect class="mm-carril mm-carril-b" x="8" y="236" width="984" height="456" rx="14"/>`;
    h += caja(28, 82, 150, 62, ['Día simulado d', '(máx. 120 días)']);
    h += caja(208, 82, 160, 62, ['Llegadas', 'Poisson(λ ≈ 11/día)']);
    h += caja(398, 72, 190, 82, ['Sorteo por paciente:', 'tipo 20/40/40, esquema,', 'duración del esquema, listo r']);
    h += caja(618, 72, 180, 82, ['Greedy de referencia:', 'primera fecha elegible,', 'esquema en bloque, sin relajar']);
    h += rombo(890, 113, 170, 92, ['¿Algún día futuro', '≥ 90 % ocupado?']);
    h += flecha('M178 113 H204') + flecha('M368 113 H394') + flecha('M588 113 H614') + flecha('M798 113 H802');
    h += flecha('M890 67 V50 H103 V78', 'mm-loop') + etiqueta(560, 64, 'no: siguiente día (régimen alternante de ausencias y mantenciones)');
    // Carril B: agendamiento online (el fondo va antes de la caja de corte para no taparla)
    h = h.replace('<!--carrilB-->', '');
    h += flecha('M890 159 V240') + etiqueta(905, 205, 'sí', 'start');
    h += caja(764, 244, 222, 44, ['Corte: ese día pasa a ser «hoy»'], 'mm-acento');
    h += texto(24, 262, 'B · Cada ingreso manual (Algoritmo 2 adaptado)', 'mm-carril-t', 'start');
    h += caja(28, 300, 170, 70, ['Ingreso: tipo, esquema O,', 'duración p, exposición e,', 'admisión a, listo r']);
    h += flecha('M764 266 H450 V284 H113 V296', 'mm-tenue');
    h += rombo(290, 335, 130, 76, ['¿Paliativo?']);
    h += flecha('M198 335 H221');
    h += caja(234, 412, 112, 50, ['desde =', 'máx(a, r)'], 'mm-pal');
    h += flecha('M290 373 V408') + etiqueta(300, 396, 'sí', 'start');
    h += caja(390, 300, 170, 70, ['Estado F3: capacidad', 'efectiva 50 días + indicador', '⊕ plan del paciente']);
    h += flecha('M355 335 H386') + etiqueta(370, 326, 'no');
    h += caja(590, 300, 140, 70, ['XGBoost:', 'espera ideal ŵ']);
    h += caja(760, 300, 210, 70, ['w̄ = mín(redondear(ŵ), 5)', 'desde = máx(a + w̄, r)', '(ventana tras el control)']);
    h += flecha('M560 335 H586') + flecha('M730 335 H756');
    // Bus "desde" hacia las tres busquedas
    h += flecha('M865 370 V474 H178 V494') + flecha('M477 474 V494') + flecha('M706 474 V494') + `<path class="mm-flecha" d="M290 462 V474"/>`;
    h += etiqueta(560, 468, 'desde');
    h += caja(28, 498, 300, 82, ['Opción A: mín espera + 100·atraso', '+ 0,2·vS + 3·vE + 0,5·vC + 0,01·aperturas', 's.a. restricciones duras; v = 0 en lo protegido'], 'mm-a');
    h += caja(352, 498, 250, 82, ['Opción B: reacomodo antes de A', 'mueve sesiones de otros (misma sala,', 'día y turno); nunca relaja'], 'mm-b');
    h += caja(626, 498, 160, 82, ['Referencia greedy', '(Pham): primera fecha', 'elegible, solo compara'], 'mm-ref');
    h += caja(810, 498, 160, 82, ['Usuario elige A o B:', 'reserva p en (l, s)', 'los días t + O'], 'mm-acento');
    // Bus de eleccion: A y B hacia el usuario
    h += `<path class="mm-flecha" d="M178 580 V596 H890"/><path class="mm-flecha" d="M477 580 V596"/>` + flecha('M890 596 V584');
    // Eventos y bucle de reasignacion
    h += caja(28, 616, 640, 60, ['Eventos sobre la agenda: toxicidad (posterga el ciclo en bloque, Δ ≤ 5 días, y elige solo),', 'reagendar (nueva predicción si aún no empieza), cambiar hora, cancelar'], 'mm-ev');
    h += flecha('M970 560 H984 V646 H672');
    h += flecha('M28 646 H16 V539 H24', 'mm-loop') + etiqueta(700, 640, 'vuelven a la búsqueda (A y B)', 'start');
    h += '</svg>';
    document.getElementById('mmDiagrama1').innerHTML = h;
  }

  // ── Diagrama 2: animacion del algoritmo ──
  const X0 = 112, Y0 = 92, CW = 106, RH = 60, F = 4, C = 8;
  const celda = (r, c) => ({ x: X0 + c * CW + 5, y: Y0 + r * RH + 7, w: CW - 10, h: RH - 14 });
  const BASE = { 0: [0, 1, 2, 4, 5, 6], 1: [0, 3, 5, 7], 2: [3, 6], 3: [0, 3, 4, 5] };
  const PASOS = [
    { t: 'Agenda del día', d: 'Cuatro sillones de una sala durante 8 días hábiles. Gris = sesiones ya agendadas; achurado = sin personal de enfermería suficiente en ese turno. El día 0 es «hoy».' },
    { t: '1 · Ingreso manual', d: 'Llega un paciente de tratamiento primario con un esquema de 2 sesiones (día 0 y día +4), exposición e = 2 administraciones por sesión. Su control es hoy (a = 0) y está listo desde el día 1 (r = 1).' },
    { t: '2 · Predicción de la espera', d: 'El estado de la agenda (capacidad efectiva de los próximos días) y el plan del paciente entran al XGBoost, que predice ŵ ≈ 2,3. Se acota a la ventana tras el control: w̄ = 2, así que la búsqueda parte el día 2 y deja libres los días 0 y 1 para paliativos que aún no llegan.' },
    { t: '3 · Búsqueda: día 2', d: 'Se evalúan los 4 sillones. Sillones 1 y 2: sin cupo. Sillón 3: cabe el día 2, pero su 2.ª sesión (día 6) no. Sillón 4: cabe, pero no hay personal para abrirlo; relajar la cobertura cuesta λE·vE = 3 × 1. Mejor costo hasta ahora: 0 + 3 = 3.' },
    { t: '4 · Búsqueda: día 3 y poda', d: 'Día 3, sillón 1: caben ambas sesiones, pero la sala supera el límite ICC en 2 administraciones: costo = espera 1 + 0,5 × 2 = 2 < 3. Nuevo mejor. El día 4 la sola espera ya vale 2 ≥ 2: ninguna fecha posterior puede ser mejor y la búsqueda se detiene.' },
    { t: '5 · Opción A (recomendada)', d: 'Sillón 1, días 3 y 7, costo 2. Si en la configuración se protege la exposición, esta opción no se permite (vC debe ser 0) y la búsqueda sigue a días posteriores.' },
    { t: '6 · Opción B: reacomodo', d: 'Antes del día 3: el día 2 el sillón 2 está ocupado por E-201. Si E-201 pasa al sillón 3 (misma sala, mismo día y turno), el paciente empieza el día 2 en el sillón 2 (días 2 y 6): 1 día antes, sin relajar nada, pero moviendo a otro paciente.' },
    { t: '7 · El usuario confirma la opción A', d: 'Se reservan las dos sesiones en el sillón 1 (días 3 y 7). E-201 se queda donde estaba.' },
    { t: '8 · Toxicidad: reasignación automática', d: 'En el control previo, el paciente Q (sillón 3) tiene toxicidad. Su sesión del día 5 se posterga en bloque Δ = 2 días hábiles (≤ Δmáx = 5): el motor elige solo el inicio más temprano, el día 7. El cupo del día 5 queda libre y se avisa a farmacia para no preparar sus drogas.' },
    { t: '9 · Reasignación del cupo liberado', d: 'Llega un paciente paliativo listo el día 5. No espera ni usa predicción: va a la primera fecha elegible, el cupo que liberó la postergación.' },
  ];
  let paso = 0, timer = null;

  function diagrama2() {
    let h = `<svg viewBox="0 0 980 400" role="img" aria-label="Animación del algoritmo de agendamiento">${defs}`;
    for (let c = 0; c < C; c++) h += texto(X0 + c * CW + CW / 2, Y0 - 34, c === 0 ? 'Día 0 · hoy' : `Día ${c}`, 'mm-cab');
    for (let r = 0; r < F; r++) h += texto(X0 - 14, Y0 + r * RH + RH / 2 + 4, `Sillón ${r + 1}`, 'mm-cab', 'end');
    h += `<g id="mmEspera" class="mm-dyn" opacity="0"><rect x="${X0}" y="${Y0 - 22}" width="${CW * 2}" height="${RH * F + 22}" class="mm-espera"/>` +
      texto(X0 + CW, Y0 + RH * F + 18, 'espera sugerida w̄ = 2', 'mm-etq') + `<line x1="${X0 + CW * 2}" y1="${Y0 - 24}" x2="${X0 + CW * 2}" y2="${Y0 + RH * F + 6}" class="mm-desde"/>` +
      texto(X0 + CW * 2 + 6, Y0 + RH * F + 18, 'desde', 'mm-etq mm-etq-desde', 'start') + '</g>';
    h += `<rect id="mmScan" class="mm-scan mm-dyn" x="${X0}" y="${Y0 - 24}" width="${CW}" height="${RH * F + 30}" rx="8" opacity="0"/>`;
    for (let r = 0; r < F; r++) for (let c = 0; c < C; c++) { const q = celda(r, c); h += `<rect x="${q.x}" y="${q.y}" width="${q.w}" height="${q.h}" rx="7" class="mm-celda"/>`; }
    const q32 = celda(3, 2); h += `<rect x="${q32.x}" y="${q32.y}" width="${q32.w}" height="${q32.h}" rx="7" fill="url(#mmRayas)" class="mm-sinpers"/>`;
    for (const [r, cs] of Object.entries(BASE)) for (const c of cs) { const q = celda(+r, c); h += `<rect x="${q.x}" y="${q.y}" width="${q.w}" height="${q.h}" rx="7" class="mm-ses"/>`; }
    const bloque = (id, r, c, txt, cls) => { const q = celda(r, c);
      return `<g id="${id}" class="mm-dyn ${cls}"><rect x="${q.x}" y="${q.y}" width="${q.w}" height="${q.h}" rx="7"/>${texto(q.x + q.w / 2, q.y + q.h / 2 + 4, txt, 'mm-btxt')}</g>`; };
    h += bloque('mmM', 1, 2, 'E-201', 'mm-movil');
    h += bloque('mmQ1', 2, 1, 'Q', 'mm-q') + bloque('mmQ2', 2, 5, 'Q', 'mm-q');
    h += bloque('mmA1', 0, 3, 'Nuevo', 'mm-nuevo') + bloque('mmA2', 0, 7, 'Nuevo', 'mm-nuevo');
    h += bloque('mmB1', 1, 2, 'Nuevo (B)', 'mm-nuevob') + bloque('mmB2', 1, 6, 'Nuevo (B)', 'mm-nuevob');
    h += bloque('mmPal', 2, 5, 'Paliativo', 'mm-palb');
    const q25 = celda(2, 5); h += `<rect id="mmLibre" class="mm-dyn mm-libre" x="${q25.x - 3}" y="${q25.y - 3}" width="${q25.w + 6}" height="${q25.h + 6}" rx="9" opacity="0"/>`;
    h += `<g id="mmMarcas"></g>`;
    h += `<g id="mmTarjeta" class="mm-dyn" opacity="0"><rect x="${X0}" y="10" width="${CW * C}" height="30" rx="8" class="mm-tarjeta"/>` +
      texto(X0 + CW * C / 2, 30, 'Ingreso: tratamiento primario · 2 sesiones (día 0 y +4) · e = 2 adm./sesión · a = 0 · r = 1 · plazo GES 21 días hábiles', 'mm-tarjeta-t') + '</g>';
    h += `<g id="mmCosto" class="mm-dyn" opacity="0">${texto(X0 + CW * C / 2, Y0 + RH * F + 48, '', 'mm-costo')}</g>`;
    h += '</svg>';
    document.getElementById('mmDiagrama2').innerHTML = h;
    document.getElementById('mmPuntos').innerHTML = PASOS.map((_, k) => `<button type="button" data-k="${k}" aria-label="Paso ${k}"></button>`).join('');
  }

  const $ = id => document.getElementById(id);
  function marca(r, c, tipo, txt) {
    const q = celda(r, c), cx = q.x + q.w / 2, cy = q.y + q.h / 2;
    if (tipo === 'x') return `<g class="mm-x"><line x1="${cx - 11}" y1="${cy - 11}" x2="${cx + 11}" y2="${cy + 11}"/><line x1="${cx + 11}" y1="${cy - 11}" x2="${cx - 11}" y2="${cy + 11}"/>${txt ? texto(cx, q.y + q.h + 11, txt, 'mm-mini') : ''}</g>`;
    return `<g class="mm-cand ${tipo}"><rect x="${q.x - 3}" y="${q.y - 3}" width="${q.w + 6}" height="${q.h + 6}" rx="9"/>${texto(cx, q.y + q.h + 11, txt, 'mm-mini')}</g>`;
  }
  function mover(id, dr, dc) { $(id).setAttribute('transform', `translate(${dc * CW} ${dr * RH})`); }
  function ver(id, v) { $(id).setAttribute('opacity', v ? 1 : 0); }
  function aplicar(k) {
    paso = k;
    for (const id of ['mmEspera', 'mmScan', 'mmA1', 'mmA2', 'mmB1', 'mmB2', 'mmPal', 'mmLibre', 'mmTarjeta', 'mmCosto']) ver(id, false);
    ['mmM', 'mmQ1', 'mmQ2'].forEach(id => ver(id, true));
    ['mmM', 'mmQ2', 'mmScan'].forEach(id => $(id).setAttribute('transform', ''));
    ['mmA1', 'mmA2'].forEach(id => $(id).classList.remove('firme'));
    let marcas = '', costo = '';
    if (k >= 1 && k <= 6) ver('mmTarjeta', true);
    if (k >= 2 && k <= 6) ver('mmEspera', true);
    if (k === 3) { ver('mmScan', true); mover('mmScan', 0, 2);
      marcas = marca(0, 2, 'x', 'sin cupo') + marca(1, 2, 'x', 'sin cupo') + marca(2, 2, 'x', '2.ª sesión no cabe') + marca(3, 2, 'mm-amb', 'vE = 1 → costo 3');
      costo = 'Mejor costo: espera 0 + 3 × vE = 3  (sillón 4, día 2)'; }
    if (k === 4) { ver('mmScan', true); mover('mmScan', 0, 3);
      marcas = marca(0, 3, 'mm-ok', 'espera 1 + 0,5 × 2 = 2') + marca(1, 3, 'x', 'sin cupo') + marca(2, 3, 'x', 'sin cupo') + marca(3, 3, 'x', 'sin cupo') +
        texto(X0 + 4.5 * CW, Y0 + RH * F + 18, 'día 4: espera 2 ≥ 2 → se detiene', 'mm-etq mm-poda');
      costo = 'Nuevo mejor: 2 < 3  (sillón 1, día 3)'; }
    if (k === 5) { ver('mmA1', true); ver('mmA2', true); costo = 'Opción A: sillón 1, días 3 y 7 · costo 2'; }
    if (k === 6) { ver('mmA1', true); ver('mmA2', true); mover('mmM', 1, 0); ver('mmB1', true); ver('mmB2', true);
      marcas = marca(2, 2, 'mm-amb', 'E-201 se mueve aquí'); costo = 'Opción B: sillón 2, días 2 y 6 · 1 día antes · mueve 1 sesión'; }
    if (k >= 7) { ver('mmA1', true); ver('mmA2', true); $('mmA1').classList.add('firme'); $('mmA2').classList.add('firme'); }
    if (k === 7) costo = 'Agendado: sillón 1, días 3 y 7';
    if (k >= 8) { mover('mmQ2', 0, 2); ver('mmLibre', true); costo = k === 8 ? 'Q: sesión del día 5 → día 7 (Δ = 2) · cupo del día 5 liberado · aviso a farmacia' : ''; }
    if (k === 9) { ver('mmPal', true); ver('mmLibre', false); costo = 'Paliativo: primera fecha elegible = día 5, sillón 3'; }
    $('mmMarcas').innerHTML = marcas;
    if (costo) { ver('mmCosto', true); $('mmCosto').querySelector('tspan').textContent = costo; }
    $('mmPaso').innerHTML = `<b>${esc(PASOS[k].t)}.</b> ${esc(PASOS[k].d)}`;
    document.querySelectorAll('#mmPuntos button').forEach((b, j) => b.classList.toggle('on', j === k));
  }
  function detener() { if (timer) { clearInterval(timer); timer = null; } $('mmPlay').textContent = '▶ Reproducir'; }
  function reproducir() {
    if (timer) { detener(); return; }
    if (paso >= PASOS.length - 1) aplicar(0);
    $('mmPlay').textContent = '❚❚ Pausa';
    timer = setInterval(() => { if (paso >= PASOS.length - 1) detener(); else aplicar(paso + 1); }, 4200);
  }

  function mostrar() {
    if (!listo) {
      diagrama1(); diagrama2(); aplicar(0);
      $('mmPlay').onclick = reproducir;
      $('mmAnt').onclick = () => { detener(); aplicar(Math.max(0, paso - 1)); };
      $('mmSig').onclick = () => { detener(); aplicar(Math.min(PASOS.length - 1, paso + 1)); };
      $('mmPuntos').onclick = e => { const b = e.target.closest('button'); if (b) { detener(); aplicar(+b.dataset.k); } };
      listo = true;
    }
    const raiz = document.getElementById('vista-modelo');
    if (!renderFormulas(raiz)) { let n = 0; const iv = setInterval(() => { if (renderFormulas(raiz) || ++n > 40) clearInterval(iv); }, 150); }
  }
  window.MODELO_MAT = { mostrar, detener };
})();

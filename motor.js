/*
 * Motor del agendador de quimioterapia (port de modelo/ en Python a JavaScript).
 *
 *  - Servidor tripartito: sillon x enfermeria x carga de enfermeria (Karakaya, Gul y Celik, 2023).
 *  - Agenda inicial: calentamiento greedy hasta 90% de ocupacion (Pham et al., 2023, sec. 4.2).
 *  - Ingreso: Algoritmo 2 de Pham et al. con el regresor XGBoost F3 exportado (cuidados paliativos,
 *    prioritarios: primera fecha elegible; tratamiento primario y adyuvante, programados: espera predicha por
 *    el modelo, acotada a la ventana de 7 dias corridos tras el control, y primera fecha elegible desde ahi).
 *  - Agudeza = el mayor nivel entre el cuidado de enfermeria y la exposicion del personal a drogas de la
 *    Tabla 1 de NIOSH (2024) del esquema; ICC semanal (MINSAL, 2016) como indicador de control.
 *  - Toxicidad o control cancelado: posterga el resto del ciclo en bloque y lo reasigna automaticamente.
 *  - Reacomodo: busca una fecha anterior moviendo sesiones futuras de otros pacientes a otro sillon
 *    del mismo dia y turno (sin cambiar sus fechas, turno ni protocolo).
 *
 * Funciona en el navegador (window.Motor) y en Node (module.exports) para las pruebas de paridad.
 */
(function (global) {
  'use strict';

  // ── Aleatoriedad reproducible (solo para la agenda inicial) ─────────────────────────────────
  function crearRng(semilla) {
    let a = (semilla >>> 0) || 1;
    const random = () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const elegir = (valores, probs) => {
      let u = random(), acc = 0;
      for (let i = 0; i < valores.length; i++) { acc += probs[i]; if (u < acc) return valores[i]; }
      return valores[valores.length - 1];
    };
    const poisson = lam => { const L = Math.exp(-lam); let k = 0, p = 1; do { k++; p *= random(); } while (p > L); return k - 1; };
    const entero = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));
    const binomial = (n, p) => { let k = 0; for (let i = 0; i < n; i++) if (random() < p) k++; return k; };
    return { random, elegir, poisson, entero, binomial };
  }

  // ── Servidor ────────────────────────────────────────────────────────────────────────────────
  // Sillones agrupados en salas (por defecto una sola). Para agendar, todos los sillones forman un solo bloque;
  // el personal de enfermeria es fijo en cada sala: cubre solo los sillones de su sala, y la carga de enfermeria
  // (suma de agudezas) se mide por sala y turno. dotacion[(t * S + s) * K + k] = profesionales presentes en la sala k.
  class Servidor {
    constructor(cfg, L, T, opts) {
      this.cfg = cfg; this.L = L; this.T = T; this.S = cfg.TURNOS.length;
      this.cap = cfg.TURNOS.map(([i, f]) => f - i);
      this.ratio = opts.ratio; this.m = opts.m; this.conAgudeza = opts.conAgudeza !== false;
      // Con salas, la capacidad de carga se calibra por sillon atendido (mSillon): por profesional = mSillon x sus sillones.
      // 'prioridad' = componente estricto en la asignacion manual ('sillon', 'enfermeria' o 'carga').
      this.mSillon = opts.mSillon != null ? opts.mSillon : null; this.prioridad = opts.prioridad || 'enfermeria';
      // Exposicion del personal (MINSAL, 2016): si se da iccMax, la capacidad de cada sala y turno es
      // iccMax x horas efectivas del turno x profesionales presentes (administraciones de citostaticos permitidas).
      this.iccMax = opts.iccMax != null ? opts.iccMax : null;
      this.horasTurno = cfg.HORAS_TURNO || this.cap.map(c => c * cfg.BLOQUE_MIN / 60);
      // Salas: tamano y sillones por profesional (cobertura). Sin salas: una sola, con la razon opts.ratio.
      const salas = opts.salas && opts.salas.length ? opts.salas : [{ n: L, enf: Math.ceil(L / opts.ratio), ratio: opts.ratio }];
      this.K = salas.length; this.salas = salas;
      this.salaDe = new Int32Array(L); this.ratioSala = salas.map(x => x.ratio != null ? x.ratio : x.n / Math.max(x.enf, 1));
      let l0 = 0; salas.forEach((x, k) => { for (let l = l0; l < l0 + x.n && l < L; l++) this.salaDe[l] = k; l0 += x.n; });
      const n = L * T * this.S;
      this.libre = new Float64Array(n); this.abierto = new Uint8Array(n); this.carga = new Float64Array(n);
      for (let l = 0; l < L; l++) for (let t = 0; t < T; t++) for (let s = 0; s < this.S; s++) this.libre[this.i(l, t, s)] = this.cap[s];
      this.disp = new Uint8Array(L * T).fill(1);
      this.dotacion = new Int32Array(T * this.S * this.K);
    }
    i(l, t, s) { return (l * this.T + t) * this.S + s; }
    d(l, t) { return l * this.T + t; }
    di(t, s, k) { return (t * this.S + s) * this.K + (k || 0); }
    sillonesSala(k) { const r = []; for (let l = 0; l < this.L; l++) if (this.salaDe[l] === k) r.push(l); return r; }
    // Sin 'k' se suma sobre todas las salas (indicadores); las decisiones siempre se toman por sala
    abiertos(t, s, k) { let c = 0; for (let l = 0; l < this.L; l++) if (k == null || this.salaDe[l] === k) c += this.abierto[this.i(l, t, s)]; return c; }
    dot(t, s, k) { if (k != null) return this.dotacion[this.di(t, s, k)]; let c = 0; for (let q = 0; q < this.K; q++) c += this.dotacion[this.di(t, s, q)]; return c; }
    cubribles(t, s, k) {
      if (k == null) { let c = 0; for (let q = 0; q < this.K; q++) c += this.cubribles(t, s, q); return c; }
      const n = this.K === 1 ? Infinity : this.salas[k].n;
      return Math.min(n, Math.floor(this.dot(t, s, k) * this.ratioSala[k] + 1e-9));
    }
    equiposLibres(t, s, k) { return this.cubribles(t, s, k) - this.abiertos(t, s, k); }
    cargaTurno(t, s, k) { let c = 0; for (let l = 0; l < this.L; l++) if (k == null || this.salaDe[l] === k) c += this.carga[this.i(l, t, s)]; return c; }
    capCarga(t, s, k) {
      if (k == null) { let c = 0; for (let q = 0; q < this.K; q++) c += this.capCarga(t, s, q); return c; }
      if (this.iccMax != null) return this.iccMax * this.horasTurno[s] * this.dot(t, s, k);
      return (this.mSillon != null ? this.mSillon * this.ratioSala[k] : this.m) * this.dot(t, s, k);
    }
    mProfesional(k) { return this.mSillon != null ? this.mSillon * this.ratioSala[k || 0] : this.m; }
    cargaPorEnf(t, s, k) { return this.cargaTurno(t, s, k) / Math.max(this.dot(t, s, k), 1); }
    ocupacion(t, k) {
      let u = 0, n = 0;
      for (let l = 0; l < this.L; l++) {
        if (k != null && this.salaDe[l] !== k) continue;
        n++; for (let s = 0; s < this.S; s++) u += this.cap[s] - this.libre[this.i(l, t, s)];
      }
      return u / (Math.max(n, 1) * this.cap.reduce((a, b) => a + b, 0));
    }
    // Exceso de carga que agrega 'kappa' en la sala k (por turno)
    excesoIncremental(dias, kappa, k) {
      const r = new Array(this.S).fill(0);
      for (const t of dias) for (let s = 0; s < this.S; s++) {
        const ct = this.cargaTurno(t, s, k || 0), cap = this.capCarga(t, s, k || 0);
        r[s] += Math.max(ct + kappa - cap, 0) - Math.max(ct - cap, 0);
      }
      return r;
    }
    // Sillon-turno utilizable el dia t: abierto con espacio, o cerrado en servicio y con personal libre en su sala
    ok(l, t, s, dur, reserva, kEq) {
      const q = this.i(l, t, s);
      if (this.abierto[q]) return (this.libre[q] - reserva) >= dur;
      return !!this.disp[this.d(l, t)] && (this.equiposLibres(t, s, this.salaDe[l]) - 1) >= kEq && (this.cap[s] - reserva) >= dur;
    }
    // Primera fecha elegible desde 'desde': {t, l, s} o null. 'turnos' restringe los turnos posibles.
    primerDiaElegible(desde, offs, dur, gamma, kEq, kappa, turnos) {
      const ultimo = offs[offs.length - 1], hasta = this.T - ultimo - 1;
      if (desde > hasta) return null;
      const reserva = this.cap.map(c => gamma * c);
      for (let t = desde; t <= hasta; t++) {
        let mejor = null, mejorCosto = Infinity;
        const exc = new Array(this.K).fill(null);
        for (let l = 0; l < this.L; l++) for (let s = 0; s < this.S; s++) {
          if (turnos && !turnos.includes(s)) continue;
          let fact = true, nuevas = 0;
          for (const o of offs) {
            if (!this.ok(l, t + o, s, dur, reserva[s], kEq)) { fact = false; break; }
            if (!this.abierto[this.i(l, t + o, s)]) nuevas++;
          }
          if (!fact) continue;
          let costo = nuevas;
          if (this.conAgudeza && kappa) {
            const k = this.salaDe[l];
            if (!exc[k]) exc[k] = this.excesoIncremental(offs.map(o => t + o), kappa, k);
            costo += 1000 * exc[k][s];
          }
          if (costo < mejorCosto) { mejorCosto = costo; mejor = { t, l, s }; }
        }
        if (mejor) return mejor;
      }
      return null;
    }
    // Asignacion manual con prioridad de estrictez. Cada componente del servidor tiene una parte dura (nunca se relaja)
    // y una parte relajable; el componente prioritario es estricto (su parte relajable tambien es dura) y los otros dos
    // se relajan con penalizacion. Minimiza  espera + 100 atraso GES + lambda_S vS + lambda_E vE + lambda_C vC:
    //   vS = bloques de 5 min de la reserva gamma (para paliativos) ocupados             (sillon)
    //   vE = sillones abiertos sobre la cobertura del personal de su sala, max +1 por profesional (enfermeria)
    //   vC = puntos de agudeza sobre la capacidad de carga de la sala y turno           (carga)
    // Devuelve {t, l, s, costo, viol} o null.
    mejorInicio(desde, offs, dur, gamma, kappa, turnos, d) {
      const P = Servidor.PENAL, pri = this.prioridad, ultimo = offs[offs.length - 1], hasta = this.T - ultimo - 1;
      const reserva = this.cap.map(c => gamma * c);
      let mejor = null;
      for (let t = desde; t <= hasta; t++) {
        const espera = t - desde, atraso = d == null ? 0 : Math.max(0, t - d);
        const base = P.espera * espera + P.atraso * atraso;
        if (mejor && base >= mejor.costo) break;          // ninguna fecha posterior puede costar menos
        const exc = new Array(this.K).fill(null);
        for (let l = 0; l < this.L; l++) for (let s = 0; s < this.S; s++) {
          if (turnos && !turnos.includes(s)) continue;
          const k = this.salaDe[l];
          let vS = 0, vE = 0, nuevas = 0, fact = true;
          for (const o of offs) {
            const u = t + o, q = this.i(l, u, s);
            // Partes duras: sillon en servicio y con tiempo libre real
            if (!this.disp[this.d(l, u)] || this.libre[q] < dur) { fact = false; break; }
            const res = Math.max(0, dur + reserva[s] - this.libre[q]);
            if (res > 1e-9) { if (pri === 'sillon') { fact = false; break; } vS += res; }
            if (!this.abierto[q]) {
              nuevas++;
              const libres = this.equiposLibres(u, s, k), pres = this.dot(u, s, k);
              // Parte dura: la sala tiene al menos un profesional; relajable: hasta 1 sillon extra por profesional
              if (libres < 1) {
                if (pri === 'enfermeria' || pres < 1 || libres < 1 - pres) { fact = false; break; }
                vE++;
              }
            }
          }
          if (!fact) continue;
          let vC = 0;
          if (this.conAgudeza && kappa) {
            if (!exc[k]) exc[k] = this.excesoIncremental(offs.map(o => t + o), kappa, k);
            vC = exc[k][s];
            if (pri === 'carga' && vC > 1e-9) continue;
          }
          const costo = base + P.sillon * vS + P.enfermeria * vE + P.carga * vC + P.apertura * nuevas;
          if (!mejor || costo < mejor.costo - 1e-9) mejor = { t, l, s, costo, espera, atraso, viol: { sillon: vS, enfermeria: vE, carga: vC } };
        }
      }
      return mejor;
    }
    reservar(t, l, s, offs, dur, kappa) {
      for (const o of offs) {
        const q = this.i(l, t + o, s);
        this.libre[q] -= dur; this.abierto[q] = 1; if (kappa) this.carga[q] += kappa;
      }
    }
    // Tras recortar el calentamiento, la dotacion de cada sala alcanza para los sillones que ya estan abiertos
    ajustarDotacion() {
      for (let t = 0; t < this.T; t++) for (let s = 0; s < this.S; s++) for (let k = 0; k < this.K; k++) {
        const nec = Math.ceil(this.abiertos(t, s, k) / this.ratioSala[k] - 1e-9), q = this.di(t, s, k);
        if (nec > this.dotacion[q]) this.dotacion[q] = nec;
      }
    }
    // Estado F3 (Pham et al. adaptado): capacidad efectiva por dia + indicador del componente que limita
    estadoF3(dia) {
      const V = this.cfg.VENTANA, efe = new Array(V).fill(0), ind = new Array(V).fill(0);
      const capTot = this.cap.reduce((a, b) => a + b, 0);
      for (let j = 0; j < V; j++) {
        const t = dia + j;
        if (t >= this.T) { efe[j] = this.L * capTot; ind[j] = 0; continue; }
        let enMant = 0;
        for (let l = 0; l < this.L; l++) enMant += this.disp[this.d(l, t)] ? 0 : 1;
        for (let s = 0; s < this.S; s++) for (let k = 0; k < this.K; k++) {
          let libAb = 0, cerrados = 0;
          for (let l = 0; l < this.L; l++) {
            if (this.salaDe[l] !== k) continue;
            const q = this.i(l, t, s);
            if (this.abierto[q]) libAb += this.libre[q]; else if (this.disp[this.d(l, t)]) cerrados++;
          }
          const libres = Math.max(this.equiposLibres(t, s, k), 0);
          efe[j] += libAb + Math.min(cerrados, libres) * this.cap[s];
          ind[j] = Math.max(ind[j], libres < cerrados ? 2 : (enMant > 0 ? 1 : 0));
        }
      }
      return efe.concat(ind);
    }
  }

  // Pesos de la asignacion manual, en dias habiles de espera equivalentes (supuestos de la tesis; ver ayuda)
  Servidor.PENAL = { espera: 1, atraso: 100, sillon: 0.2, enfermeria: 3, carga: 0.5, apertura: 0.01 };

  // ── Regresor XGBoost exportado ──────────────────────────────────────────────────────────────
  function predecir(modelo, x) {
    let tot = modelo.base;
    const x32 = x.map(v => Math.fround(v));
    for (const a of modelo.arboles) {
      let k = 0;
      while (a.f[k] >= 0) k = x32[a.f[k]] < Math.fround(a.t[k]) ? a.s[k] : a.n[k];
      tot += a.v[k];
    }
    return tot;
  }

  // ── Agenda: servidor + pacientes + sesiones con su hora ────────────────────────────────────
  class Agenda {
    constructor(datos, opts) {
      this.datos = datos; this.cfg = datos.config; this.opts = opts;
      this.L = opts.salas && opts.salas.length ? opts.salas.reduce((a, x) => a + x.n, 0) : opts.sillones; this.T = this.cfg.T_ONLINE;
      // Regresor: el entrenado para este numero de sillones o, si no existe, el del mayor numero disponible con el
      // estado escalado a esa capacidad (aproximacion declarada en la ayuda)
      const tam = Object.keys(datos.modelos).map(Number).sort((a, b) => a - b);
      this.Lmodelo = tam.includes(this.L) ? this.L : tam.filter(n => n <= this.L).pop() || tam[0];
      this.modelo = datos.modelos[String(this.Lmodelo)];
      if (opts.salas && opts.mSillon == null) opts.mSillon = this.cfg.M_AGUDEZA / this.cfg.SILLONES_POR_ENF;
      if (opts.exposicion && opts.iccMax == null) opts.iccMax = (this.cfg.ICC_NIVELES || [1, 3, 4.5])[2];
      this.srv = new Servidor(this.cfg, this.L, this.T, { ratio: opts.ratio, m: opts.m, salas: opts.salas, mSillon: opts.mSillon, prioridad: opts.prioridad, iccMax: opts.exposicion ? opts.iccMax : null });
      this.pacientes = []; this.sesiones = []; this.orden = new Map(); this.diaActual = 0; this.contador = 0;
    }
    get cat() { return this.cfg.CATEGORIAS; }
    // Espera predicha por el regresor; con mas sillones que los de entrenamiento, la capacidad libre se escala
    predecirEspera(x) {
      if (this.Lmodelo === this.L) return predecir(this.modelo, x);
      const f = this.Lmodelo / this.L, V = this.cfg.VENTANA;
      return predecir(this.modelo, x.map((v, j) => j < V ? v * f : v));
    }
    // Pacientes nuevos por dia en la simulacion: la del modelo (carga ~95%) escalada a los sillones que el personal
    // alcanza a cubrir en promedio, dadas sus ausencias (q medio del regimen alternante). Se puede fijar con opts.lam.
    coberturaEsperada() {
      if (!this.opts.salas) return 1;
      const reg = this.cfg.REGIMENES, q = (reg.sillon_limitante.q_ausencia + reg.enfermeria_limitante.q_ausencia) / 2;
      const comb = (n, k) => { let c = 1; for (let i = 1; i <= k; i++) c = c * (n - k + i) / i; return c; };
      let cub = 0;
      this.opts.salas.forEach((x, k) => {
        const r = this.srv.ratioSala[k];
        for (let j = 0; j <= x.enf; j++) cub += comb(x.enf, j) * Math.pow(1 - q, j) * Math.pow(q, x.enf - j) * Math.min(x.n, Math.floor(j * r + 1e-9));
      });
      return cub / this.L;
    }
    tasaLlegadas() { return this.opts.lam != null ? this.opts.lam : this.modelo.lam * this.L / this.Lmodelo * this.coberturaEsperada(); }
    esUrgente(cat) { return this.cat[this.cfg.CAT_ORDER[cat]].urgente; }
    offs(prot) { return this.cfg.PROTOCOLOS[prot].offsets; }
    // Exposicion del personal: drogas de la Tabla 1 de NIOSH por vena en cada sesion del esquema
    nT1(prot) { return (this.cfg.PROTOCOLOS[prot].drogas_t1 || []).length; }
    expo(prot) { const e = this.cfg.PROTOCOLOS[prot].expo; return e == null ? 1 : e; }
    // Con opts.exposicion, el tercer componente es la exposicion: administraciones de citostaticos (drogas de la
    // Tabla 1 de NIOSH por vena, una por droga) en la sesion; el cuidado de enfermeria (kc) deja de usarse.
    agudeza(kc, prot) { return this.opts.exposicion ? this.nT1(prot) : Math.max(kc, this.expo(prot)); }
    // ICC semanal (MINSAL, 2016): administraciones de drogas de la Tabla 1 / horas efectivas del personal de enfermeria
    iccSemanas(desde, nSem) {
      const S = this.srv.S, horas = this.cfg.HORAS_TURNO || this.cfg.TURNOS.map(() => 4), r = [];
      const prot = new Map(this.pacientes.map(p => [p.pid, p.prot]));
      for (let w = 0; w < nSem; w++) {
        const t0 = desde + 5 * w, t1 = Math.min(t0 + 5, this.T);
        let adm = 0, h = 0;
        for (const x of this.sesiones) if (!x.anulada && x.dia >= t0 && x.dia < t1) adm += this.nT1(prot.get(x.pid));
        for (let t = t0; t < t1; t++) for (let s = 0; s < S; s++) h += this.srv.dot(t, s) * horas[s];
        r.push({ t0, adm, horas: h, icc: h ? adm / h : 0 });
      }
      return r;
    }
    inicioGreedy(cat, a, r) {
      const c = this.cat[this.cfg.CAT_ORDER[cat]];
      return c.urgente ? Math.max(a, r) : Math.max(r, a + c.mirada);
    }
    // Hora (bloque) de cada sesion: se apilan en orden dentro de su sillon-turno-dia
    reapilar(key) {
      const lista = this.orden.get(key) || [], s = key % this.srv.S;
      let b = this.cfg.TURNOS[s][0];
      for (const id of lista) { this.sesiones[id].bloque = b; b += this.sesiones[id].dur; }
    }
    agregarSesion(pid, dia, l, s, dur, kappa) {
      const id = this.sesiones.length, key = this.srv.i(l, dia, s);
      this.sesiones.push({ id, pid, dia, l, s, dur, kappa, bloque: 0 });
      if (!this.orden.has(key)) this.orden.set(key, []);
      this.orden.get(key).push(id); this.reapilar(key);
      return id;
    }
    // Reserva todas las sesiones del protocolo (servidor + registro de sesiones)
    agendar(p, t, l, s) {
      const offs = this.offs(p.prot);
      this.srv.reservar(t, l, s, offs, p.dur, p.kappa);
      p.sesiones = offs.map(o => this.agregarSesion(p.pid, t + o, l, s, p.dur, p.kappa));
      p.inicio = t; p.sillon = l; p.turno = s;
      this.pacientes.push(p);
    }

    // ── Agenda inicial por calentamiento (Pham et al., sec. 4.2) ──
    generarInicial(semilla, regimen) {
      const cfg = this.cfg, rng = crearRng(semilla), L = this.L, S = this.srv.S;
      const largo = cfg.MAX_DIAS_CALENT + this.T + cfg.VENTANA + cfg.MAX_SPAN;
      const w = new Servidor(cfg, L, largo, { ratio: this.opts.ratio, m: this.opts.m, salas: this.opts.salas, mSillon: this.opts.mSillon, iccMax: this.opts.exposicion ? this.opts.iccMax : null });
      const nominalBase = Math.ceil(L / (this.opts.ratio || 1)), K = w.K;
      for (let t = 0; t < largo; t++) {
        const nombre = regimen === 'alternante' ? (Math.floor(t / 5) % 2 === 0 ? 'sillon_limitante' : 'enfermeria_limitante') : regimen;
        const par = cfg.REGIMENES[nombre];
        const nominal = this.opts.dotacion || (nominalBase + par.holgura_enf);
        const q = this.opts.ausencia != null ? this.opts.ausencia : par.q_ausencia;
        const mant = this.opts.fueraServicio != null ? this.opts.fueraServicio : par.tasa_mant;
        // Con salas, cada una parte de su dotacion fija (sin holgura) y cada profesional puede faltar con prob. q
        for (let s = 0; s < S; s++) for (let k = 0; k < K; k++)
          w.dotacion[w.di(t, s, k)] = rng.binomial(this.opts.salas ? this.opts.salas[k].enf : nominal, 1 - q);
        for (let l = 0; l < L; l++) w.disp[w.d(l, t)] = rng.random() >= mant ? 1 : 0;
      }
      const lam = this.tasaLlegadas(), mezcla = cfg.MEZCLA.map(v => v / 100), cats = cfg.CAT_ORDER.map((_, k) => k);
      const previos = [];
      let fin = cfg.MAX_DIAS_CALENT - 1;
      for (let dia = 0; dia < cfg.MAX_DIAS_CALENT; dia++) {
        const n = rng.poisson(lam);
        for (let j = 0; j < n; j++) {
          const cat = rng.elegir(cats, mezcla), c = this.cat[cfg.CAT_ORDER[cat]];
          const prot = rng.elegir(cfg.PROTOCOLOS.map((_, k) => k), cfg.PROT_PROBS[cat]);
          // Duracion: la estandar del esquema (protocolos BC Cancer) si la interfaz la entrega; si no, el sorteo de Karakaya et al.
          const durSorteo = rng.elegir(cfg.DUR_BLOQUES, cfg.DUR_PROBS), dur = this.opts.durEsquema ? this.opts.durEsquema[prot] : durSorteo;
          const r = dia + rng.entero(c.listo[0], c.listo[1]);
          const kc = rng.elegir(cfg.AGUDEZA_VALORES, cfg.AGUDEZA_PROBS), kappa = this.agudeza(kc, prot);
          const offs = this.offs(prot);
          const sol = w.primerDiaElegible(this.inicioGreedy(cat, dia, r), offs, dur, c.urgente ? 0 : cfg.GAMMA, 0, kappa);
          if (sol) { w.reservar(sol.t, sol.l, sol.s, offs, dur, kappa); previos.push({ cat, prot, dur, kc, kappa, a: dia, r, d: dia + c.plazo_habiles, ...sol }); }
        }
        let max = 0;
        for (let t = dia + 1; t < largo; t++) max = Math.max(max, w.ocupacion(t));
        if (max >= cfg.UMBRAL_CALENT) { fin = dia; break; }
      }
      // Recorte: el dia fin + 1 del calentamiento es el dia 0 de la agenda
      const t0 = fin + 1;
      for (let l = 0; l < L; l++) for (let t = 0; t < this.T; t++) {
        this.srv.disp[this.srv.d(l, t)] = w.disp[w.d(l, t + t0)];
        for (let s = 0; s < S; s++) {
          const a = this.srv.i(l, t, s), b = w.i(l, t + t0, s);
          this.srv.libre[a] = w.libre[b]; this.srv.abierto[a] = w.abierto[b]; this.srv.carga[a] = w.carga[b];
        }
      }
      for (let t = 0; t < this.T; t++) for (let s = 0; s < S; s++) for (let k = 0; k < K; k++) this.srv.dotacion[this.srv.di(t, s, k)] = w.dotacion[w.di(t + t0, s, k)];
      this.srv.ajustarDotacion();
      for (const p of previos) {
        const offs = this.offs(p.prot), futuras = offs.filter(o => p.t + o >= t0);
        if (!futuras.length) continue;
        const pid = 'E-' + String(++this.contador).padStart(3, '0');
        const pac = { pid, nombre: 'En tratamiento', previo: true, cat: p.cat, prot: p.prot, dur: p.dur, kc: p.kc, kappa: p.kappa,
          a: p.a - t0, r: p.r - t0, d: p.d - t0, inicio: p.t - t0, sillon: p.l, turno: p.s,
          sesionesPrevias: offs.length - futuras.length };
        pac.sesiones = futuras.map(o => this.agregarSesion(pid, p.t + o - t0, p.l, p.s, p.dur, p.kappa));
        this.pacientes.push(pac);
      }
      this.contador = 0;
      return { diasCalentamiento: t0, previos: this.pacientes.length };
    }

    // ── Ingreso de un paciente: Algoritmo 2 + referencia greedy + reacomodo ──
    proponer(entrada) {
      const cfg = this.cfg, cat = entrada.cat, c = this.cat[cfg.CAT_ORDER[cat]], urgente = c.urgente;
      const a = this.diaActual, r = a + entrada.prep, d = a + c.plazo_habiles;
      const prot = entrada.prot, offs = this.offs(prot), dur = entrada.dur;
      // Agudeza: el mayor nivel entre cuidado (kc) y exposicion del esquema; 'kappa' directo se acepta tal cual
      const kc = entrada.kc != null ? entrada.kc : entrada.kappa;
      const kappa = this.opts.exposicion ? this.nT1(prot) : entrada.kc != null ? this.agudeza(entrada.kc, prot) : entrada.kappa;
      const gamma = urgente ? 0 : this.opts.gamma, turnos = entrada.turno == null ? null : [entrada.turno];
      // Ventana de inicio tras el control (directriz D1): el control es el dia de ingreso
      const vent = cfg.VENTANA_CONTROL == null ? Infinity : cfg.VENTANA_CONTROL, limVentana = a + vent;
      let w = 0, wbar = 0, wbarModelo = 0, desde;
      if (urgente) desde = Math.max(a, r);
      else {
        const x = this.srv.estadoF3(a).concat([r - a, offs.length, d - a, dur, offs[offs.length - 1] + 1, kappa]);
        w = this.predecirEspera(x); wbarModelo = Math.max(0, Math.floor(w + 0.5)); wbar = Math.min(wbarModelo, vent);
        desde = Math.max(a + wbar, r);
      }
      const base = { cat, prot, dur, kc, kappa, expo: this.expo(prot), a, r, d, urgente, w, wbar, wbarModelo, desde, gamma, limVentana };
      const estandar = this.srv.mejorInicio(desde, offs, dur, gamma, kappa, turnos, d);
      const gr = this.srv.primerDiaElegible(this.inicioGreedy(cat, a, r), offs, dur, gamma, 0, kappa, turnos);
      const limite = estandar ? estandar.t - 1 : Math.min(desde + 60, this.T - offs[offs.length - 1] - 1);
      const reacomodo = this.buscarReacomodo(desde, limite, offs, dur, kappa, gamma, turnos);
      return { ...base, estandar, greedy: gr, reacomodo };
    }

    // Busca la primera fecha en [desde, limite] en que el paciente cabe en un sillon-turno si se mueven
    // sesiones futuras de otros pacientes a otro sillon del mismo dia y turno.
    buscarReacomodo(desde, limite, offs, dur, kappa, gamma, turnos) {
      const srv = this.srv;
      for (let t = desde; t <= limite; t++) {
        let mejor = null;
        for (let l = 0; l < srv.L; l++) for (let s = 0; s < srv.S; s++) {
          if (turnos && !turnos.includes(s)) continue;
          const plan = this.planReacomodo(t, l, s, offs, dur, gamma);
          if (!plan) continue;
          const exc = srv.conAgudeza && kappa ? srv.excesoIncremental(offs.map(o => t + o), kappa, srv.salaDe[l])[s] : 0;
          if (srv.prioridad === 'carga' && exc > 1e-9) continue;
          const costo = plan.movidas.length * 100 + exc * 1000 + plan.aperturas;
          if (!mejor || costo < mejor.costo) mejor = { t, l, s, costo, ...plan };
        }
        if (mejor && mejor.movidas.length) return mejor;
        if (mejor) return null;           // cabe sin mover a nadie: lo cubre la opcion estandar
      }
      return null;
    }
    planReacomodo(t, l, s, offs, dur, gamma) {
      const srv = this.srv, movidas = []; let aperturas = 0;
      for (const o of offs) {
        const u = t + o, k = srv.i(l, u, s), reserva = gamma * srv.cap[s];
        if (!srv.disp[srv.d(l, u)]) return null;
        // Estado local del (dia, turno): bloques libres y apertura de cada sillon
        const libre = [], abierto = [];
        for (let q = 0; q < srv.L; q++) { libre.push(srv.libre[srv.i(q, u, s)]); abierto.push(srv.abierto[srv.i(q, u, s)]); }
        const sala = srv.salaDe[l]; let cupoApertura = srv.equiposLibres(u, s, sala);
        if (!abierto[l]) { if (cupoApertura - 1 < 0) return null; cupoApertura--; abierto[l] = 1; aperturas++; }
        let deficit = dur + reserva - libre[l];
        if (deficit <= 1e-9) continue;
        // Sesiones movibles del sillon l ese dia y turno (de otros pacientes, todas futuras)
        const lista = (this.orden.get(k) || []).map(id => this.sesiones[id]);
        const destino = ses => {
          const pac = this.pacientePorId(ses.pid), res = this.esUrgente(pac.cat) ? 0 : this.opts.gamma * srv.cap[s];
          let elegido = -1, holgura = Infinity;
          for (let q = 0; q < srv.L; q++) {
            if (q === l || srv.salaDe[q] !== sala || !srv.disp[srv.d(q, u)]) continue;
            if (abierto[q] && libre[q] - res >= ses.dur && libre[q] - ses.dur < holgura) { elegido = q; holgura = libre[q] - ses.dur; }
          }
          if (elegido < 0 && cupoApertura > 0)
            for (let q = 0; q < srv.L; q++) if (q !== l && srv.salaDe[q] === sala && srv.disp[srv.d(q, u)] && !abierto[q] && srv.cap[s] - res >= ses.dur) { elegido = q; break; }
          return elegido;
        };
        const mover = (ses, q) => {
          if (!abierto[q]) { abierto[q] = 1; cupoApertura--; aperturas++; }
          libre[q] -= ses.dur; libre[l] += ses.dur; deficit -= ses.dur;
          movidas.push({ sesion: ses.id, pid: ses.pid, dia: u, turno: s, de: l, a: q });
        };
        // 1) una sola sesion que libere el deficit (la mas corta posible)
        const unica = lista.filter(x => x.dur >= deficit).sort((x, y) => x.dur - y.dur);
        let hecho = false;
        for (const ses of unica) { const q = destino(ses); if (q >= 0) { mover(ses, q); hecho = true; break; } }
        // 2) si no, varias sesiones, de la mas larga a la mas corta
        if (!hecho) {
          for (const ses of lista.slice().sort((x, y) => y.dur - x.dur)) {
            if (deficit <= 1e-9) break;
            const q = destino(ses); if (q >= 0) mover(ses, q);
          }
          if (deficit > 1e-9) return null;
        }
      }
      return { movidas, aperturas };
    }
    pacientePorId(pid) { return this.pacientes.find(p => p.pid === pid); }

    // ── Contabilidad comun de las ediciones ──
    // Foto de sillon, turno y hora de cada sesion vigente, para informar despues que cambio
    snapshot() {
      return new Map(this.sesiones.filter(x => !x.anulada).map(x => [x.id, { l: x.l, s: x.s, bloque: x.bloque, dur: x.dur }]));
    }
    diferencias(antes, excluirPid) {
      return this.sesiones.filter(x => !x.anulada && antes.has(x.id) && x.pid !== excluirPid &&
          (antes.get(x.id).l !== x.l || antes.get(x.id).s !== x.s || antes.get(x.id).bloque !== x.bloque))
        .map(x => ({ id: x.id, pid: x.pid, dia: x.dia, turno: x.s, turnoAntes: antes.get(x.id).s, de: antes.get(x.id).l,
                     a: x.l, bloqueAntes: antes.get(x.id).bloque, bloque: x.bloque }));
    }
    // Saca una sesion de su sillon-turno (sin tocar la lista de sesiones del paciente)
    desmontar(ses) {
      const k = this.srv.i(ses.l, ses.dia, ses.s);
      this.srv.libre[k] += ses.dur; this.srv.carga[k] -= ses.kappa;
      this.orden.set(k, (this.orden.get(k) || []).filter(id => id !== ses.id));
      if (!this.orden.get(k).length) this.srv.abierto[k] = 0;
      this.reapilar(k);
    }
    // Pone una sesion en (l, s) de su mismo dia, en la posicion 'pos' (al final si se omite)
    montar(ses, l, s, pos) {
      const k = this.srv.i(l, ses.dia, s);
      this.srv.libre[k] -= ses.dur; this.srv.carga[k] += ses.kappa; this.srv.abierto[k] = 1;
      if (!this.orden.has(k)) this.orden.set(k, []);
      const lista = this.orden.get(k);
      lista.splice(pos == null ? lista.length : pos, 0, ses.id);
      ses.l = l; ses.s = s;
      this.reapilar(k);
    }
    aplicarMovidas(movidas) {
      for (const mv of movidas) { const ses = this.sesiones[mv.sesion]; this.desmontar(ses); this.montar(ses, mv.a, mv.turno); }
    }
    // Anula las sesiones del paciente desde la k-esima (todas futuras) y libera sus cupos
    quitarSesiones(pid, k) {
      const p = this.pacientePorId(pid), ids = p.sesiones.slice(k);
      for (const id of ids) { const ses = this.sesiones[id]; this.desmontar(ses); ses.anulada = true; }
      p.sesiones = p.sesiones.slice(0, k);
      return ids;
    }

    // Aplica una propuesta ('estandar' o 'reacomodo'); retorna el paciente y los cambios de hora
    aplicar(prop, opcion, nombre) {
      const sol = prop[opcion], antes = this.snapshot();
      if (opcion === 'reacomodo') this.aplicarMovidas(sol.movidas);
      const pid = 'N-' + String(++this.contador).padStart(3, '0');
      const pac = { pid, nombre: nombre || `Paciente ${this.contador}`, previo: false, cat: prop.cat, prot: prop.prot,
        dur: prop.dur, kc: prop.kc, kappa: prop.kappa, a: prop.a, r: prop.r, d: prop.d, w: prop.w, wbar: prop.wbar,
        control: prop.a, limVentana: prop.limVentana,
        opcion, sesionesPrevias: 0 };
      this.agendar(pac, sol.t, sol.l, sol.s);
      return { pac, cambios: this.diferencias(antes, pid) };
    }

    // ── Edicion de una reserva existente ──
    // Cupos posibles el mismo dia para la sesion 'sid': cada sillon-turno en servicio y cada posicion
    // dentro de su orden. La hora resulta de apilar las sesiones del sillon-turno desde el inicio del turno.
    opcionesHora(sid) {
      const srv = this.srv, ses = this.sesiones[sid], pac = this.pacientePorId(ses.pid), u = ses.dia;
      const k0 = srv.i(ses.l, u, ses.s), lista0 = this.orden.get(k0) || [], pos0 = lista0.indexOf(sid);
      const opciones = [];
      for (let s = 0; s < srv.S; s++) for (let l = 0; l < srv.L; l++) {
        if (!srv.disp[srv.d(l, u)]) continue;
        const mismo = l === ses.l && s === ses.s, k = srv.i(l, u, s);
        const lista = (this.orden.get(k) || []).filter(id => id !== sid);
        const usado = lista.reduce((a, id) => a + this.sesiones[id].dur, 0);
        if (usado + ses.dur > srv.cap[s] + 1e-9) continue;
        if (!mismo && !lista.length) {                      // hay que abrir el sillon-turno: cobertura de enfermeria
          const libera = s === ses.s && srv.salaDe[l] === srv.salaDe[ses.l] && lista0.length === 1 ? 1 : 0;
          if (srv.equiposLibres(u, s, srv.salaDe[l]) + libera < 1) continue;
        }
        const kd = srv.salaDe[l], sobre = (s !== ses.s || kd !== srv.salaDe[ses.l]) && srv.cargaTurno(u, s, kd) + ses.kappa > srv.capCarga(u, s, kd);
        let b = this.cfg.TURNOS[s][0];
        for (let pos = 0; pos <= lista.length; pos++) {
          const actual = mismo && pos === pos0;
          const desplaza = (lista.length - pos) + (mismo ? 0 : lista0.length - 1 - pos0);
          const desplazaReal = mismo ? Math.abs(pos - pos0) : desplaza;
          opciones.push({ l, s, pos, bloque: b, actual, desplaza: actual ? 0 : desplazaReal, sobrecarga: sobre, cambiaSillon: l !== ses.l, cambiaTurno: s !== ses.s });
          if (pos < lista.length) b += this.sesiones[lista[pos]].dur;
        }
      }
      // Sugerencia: no mover a otros, mismo turno, mismo sillon y la hora mas cercana a la actual
      const peso = o => (o.actual ? 1e6 : 0) + o.desplaza * 1000 + (o.sobrecarga ? 500 : 0) + (o.cambiaTurno ? 200 : 0) +
                        (o.cambiaSillon ? 50 : 0) + Math.abs(o.bloque - ses.bloque) / 10;
      const sugerida = opciones.filter(o => !o.actual).sort((x, y) => peso(x) - peso(y))[0] || null;
      opciones.sort((x, y) => x.bloque - y.bloque || x.s - y.s || x.l - y.l);
      return { opciones, sugerida };
    }
    aplicarHora(sid, l, s, pos) {
      const ses = this.sesiones[sid], antes = this.snapshot();
      this.desmontar(ses); this.montar(ses, l, s, pos);
      return { cambios: this.diferencias(antes, null) };
    }
    // Duracion (solo esta sesion o tambien las siguientes), agudeza (sesiones futuras) y nombre
    editarDatos(sid, cambios) {
      const ses = this.sesiones[sid], p = this.pacientePorId(ses.pid), srv = this.srv, antes = this.snapshot();
      const desde = p.sesiones.indexOf(sid);
      const objetivo = cambios.dur == null ? [] : (cambios.todas ? p.sesiones.slice(desde) : [sid]);
      const fallas = [];
      for (const id of objetivo) {
        const x = this.sesiones[id], delta = cambios.dur - x.dur;
        if (delta > srv.libre[srv.i(x.l, x.dia, x.s)] + 1e-9) fallas.push(x.dia);
      }
      if (fallas.length) return { ok: false, fallas };
      for (const id of objetivo) {
        const x = this.sesiones[id], k = srv.i(x.l, x.dia, x.s);
        srv.libre[k] -= cambios.dur - x.dur; x.dur = cambios.dur; this.reapilar(k);
      }
      if (cambios.todas && cambios.dur != null) p.dur = cambios.dur;
      if (cambios.kc != null) { cambios.kappa = this.agudeza(cambios.kc, p.prot); p.kc = cambios.kc; }
      if (cambios.kappa != null && cambios.kappa !== p.kappa) {
        for (const id of p.sesiones) {
          const x = this.sesiones[id];
          if (x.dia >= this.diaActual) { srv.carga[srv.i(x.l, x.dia, x.s)] += cambios.kappa - x.kappa; x.kappa = cambios.kappa; }
        }
        p.kappa = cambios.kappa;
      }
      if (cambios.nombre) p.nombre = cambios.nombre;
      return { ok: true, cambios: this.diferencias(antes, null) };
    }
    cancelarDesde(sid) {
      const ses = this.sesiones[sid], p = this.pacientePorId(ses.pid), k = p.sesiones.indexOf(sid), antes = this.snapshot();
      const n = this.quitarSesiones(p.pid, k).length;
      p.canceladas = (p.canceladas || 0) + n;
      return { n, cambios: this.diferencias(antes, p.pid) };
    }
    // Omite solo esta sesion (por ejemplo, un dia del ciclo suspendido por toxicidad); el resto no cambia
    omitirSesion(sid) {
      const ses = this.sesiones[sid], p = this.pacientePorId(ses.pid), antes = this.snapshot();
      this.desmontar(ses); ses.anulada = true;
      p.sesiones = p.sesiones.filter(id => id !== sid); p.omitidas = (p.omitidas || 0) + 1;
      return { cambios: this.diferencias(antes, p.pid) };
    }
    // Toxicidad o control cancelado (directriz D11): el resto del ciclo se posterga en bloque 'delta' dias
    // habiles y el motor elige solo el mejor cupo (el inicio mas temprano; ante empate, sin mover a otros).
    proponerToxicidad(sid, delta) {
      const ses = this.sesiones[sid], prop = this.proponerReagenda(sid, { noAntes: ses.dia + delta });
      const ops = ['estandar', 'reacomodo'].filter(o => prop[o]);
      ops.sort((x, y) => prop[x].t - prop[y].t || (x === 'estandar' ? -1 : 1));
      const opcion = ops[0] || null, dmax = this.cfg.DELTA_MAX == null ? Infinity : this.cfg.DELTA_MAX;
      return { ...prop, delta, opcion, limiteTol: ses.dia + dmax, dentroTol: opcion ? prop[opcion].t - ses.dia <= dmax : false };
    }
    // Reagenda las sesiones desde 'sid' hasta el final del protocolo, manteniendo su espaciado.
    //  - Paciente que aun no empieza: el modelo recalcula su fecha hoy (Algoritmo 2: urgentes a la primera
    //    fecha disponible; programados con la espera que predice el regresor) y se compara con el greedy.
    //  - Paciente en tratamiento: primer cupo desde la fecha 'noAntes' (por defecto, la fecha actual de la sesion).
    proponerReagenda(sid, opciones) {
      opciones = opciones || {};
      const ses = this.sesiones[sid], p = this.pacientePorId(ses.pid), k = p.sesiones.indexOf(sid);
      const ids = p.sesiones.slice(k), rel = ids.map(id => this.sesiones[id].dia - ses.dia);
      const dur = Math.max(...ids.map(id => this.sesiones[id].dur)), kappa = p.kappa, cat = p.cat;
      const urgente = this.esUrgente(cat), gamma = urgente ? 0 : this.opts.gamma;
      const turnos = opciones.turno == null ? null : [opciones.turno];
      const completo = k === 0 && !p.previo;
      const copia = this.copia(); copia.quitarSesiones(p.pid, k);
      const a = this.diaActual, noAntes = Math.max(a, opciones.noAntes == null ? (completo ? a : ses.dia) : opciones.noAntes);
      let w = null, wbar = null, desde, greedy = null;
      if (completo) {
        const r = Math.max(p.r, a);
        if (urgente) desde = r;
        else {
          const x = copia.srv.estadoF3(a).concat([r - a, rel.length, p.d - a, dur, rel[rel.length - 1] + 1, kappa]);
          const vent = this.cfg.VENTANA_CONTROL == null ? Infinity : this.cfg.VENTANA_CONTROL;
          w = this.predecirEspera(x); wbar = Math.min(Math.max(0, Math.floor(w + 0.5)), vent); desde = Math.max(a + wbar, r);
        }
        desde = Math.max(desde, noAntes);
        greedy = copia.srv.primerDiaElegible(Math.max(this.inicioGreedy(cat, a, r), noAntes), rel, dur, gamma, 0, kappa, turnos);
      } else desde = noAntes;
      const estandar = copia.srv.mejorInicio(desde, rel, dur, gamma, kappa, turnos, completo ? p.d : null);
      const limite = estandar ? estandar.t - 1 : Math.min(desde + 60, this.T - rel[rel.length - 1] - 1);
      const reacomodo = copia.buscarReacomodo(desde, limite, rel, dur, kappa, gamma, turnos);
      return { sid, pid: p.pid, k, rel, dur, kappa, cat, urgente, completo, original: ses.dia, origL: ses.l, origS: ses.s,
               a, d: p.d, w, wbar, desde, gamma, estandar, greedy, reacomodo };
    }
    aplicarReagenda(prop, opcion) {
      const sol = prop[opcion], p = this.pacientePorId(prop.pid), antes = this.snapshot();
      this.quitarSesiones(p.pid, prop.k);
      if (opcion === 'reacomodo') this.aplicarMovidas(sol.movidas);
      this.srv.reservar(sol.t, sol.l, sol.s, prop.rel, prop.dur, prop.kappa);
      p.sesiones = p.sesiones.concat(prop.rel.map(o => this.agregarSesion(p.pid, sol.t + o, sol.l, sol.s, prop.dur, prop.kappa)));
      if (prop.k === 0) p.inicio = sol.t;
      p.sillon = sol.l; p.turno = sol.s; p.reagendas = (p.reagendas || 0) + 1;
      return { pac: p, cambios: this.diferencias(antes, p.pid) };
    }

    // Vista previa: aplica la propuesta sobre una copia y entrega los cambios, sin tocar la agenda
    previsualizar(prop, opcion) { return this.copia().aplicar(prop, opcion, 'Vista previa'); }
    copia() {
      const o = new Agenda(this.datos, this.opts);
      for (const k of ['libre', 'abierto', 'carga', 'disp', 'dotacion']) o.srv[k] = this.srv[k].slice();
      o.pacientes = this.pacientes.map(p => ({ ...p, sesiones: p.sesiones.slice() }));
      o.sesiones = this.sesiones.map(x => ({ ...x }));
      o.orden = new Map([...this.orden].map(([k, v]) => [k, v.slice()]));
      o.diaActual = this.diaActual; o.contador = this.contador;
      return o;
    }
    // Serializacion para guardar en el navegador
    exportar() {
      const s = this.srv;
      return { opts: this.opts, diaActual: this.diaActual, contador: this.contador, pacientes: this.pacientes,
        sesiones: this.sesiones, orden: [...this.orden],
        srv: { libre: [...s.libre], abierto: [...s.abierto], carga: [...s.carga], disp: [...s.disp], dotacion: [...s.dotacion] } };
    }
    static importar(datos, j) {
      const o = new Agenda(datos, j.opts);
      o.srv.libre = Float64Array.from(j.srv.libre); o.srv.abierto = Uint8Array.from(j.srv.abierto);
      o.srv.carga = Float64Array.from(j.srv.carga); o.srv.disp = Uint8Array.from(j.srv.disp);
      o.srv.dotacion = Int32Array.from(j.srv.dotacion);
      o.pacientes = j.pacientes; o.sesiones = j.sesiones; o.orden = new Map(j.orden);
      // Agendas guardadas antes de registrar la agudeza por sesion
      for (const x of o.sesiones) if (x.kappa == null) x.kappa = (o.pacientePorId(x.pid) || {}).kappa || 0;
      o.diaActual = j.diaActual; o.contador = j.contador;
      return o;
    }
  }

  const Motor = { crearRng, Servidor, Agenda, predecir };
  if (typeof module !== 'undefined' && module.exports) module.exports = Motor; else global.Motor = Motor;
})(typeof window !== 'undefined' ? window : globalThis);

/* Drogas por esquema y estabilidad de la mezcla final (bolsa o jeringa ya diluida) para la vista Layout.
   Fuente de las estabilidades: BC Cancer, Chemotherapy Preparation and Stability Chart, version 2.00,
   revisada el 1 de noviembre de 2026 (columna "Product Stability", fila de la bolsa de infusion habitual).
   rt = horas a temperatura ambiente; f = horas refrigerada (2-8 °C); null = el cuadro no la informa. */
(function () {
  'use strict';
  const FUENTES = {
    bcAK: { txt: 'BC Cancer, Chemotherapy Preparation and Stability Chart (A–K), rev. 1-nov-2026',
            url: 'https://www.bccancer.bc.ca/drug-database-site/Documents/Chemo%20Stability%20Chart_AtoK.pdf' },
    bcLZ: { txt: 'BC Cancer, Chemotherapy Preparation and Stability Chart (L–Z), rev. 1-nov-2026',
            url: 'https://www.bccancer.bc.ca/drug-database-site/Documents/Chemo%20Stability%20Chart_LtoZ.pdf' },
  };
  const DROGAS = {
    bleomicina:     { nombre: 'Bleomicina',     mezcla: '50 mL NS',                    rt: 4,   f: null, fuente: 'bcAK', nota: '' },
    carboplatino:   { nombre: 'Carboplatino',   mezcla: '50–250 mL NS o D5W',          rt: 8,   f: 24,   fuente: 'bcAK', nota: 'Sin agujas ni equipos con aluminio.' },
    cisplatino:     { nombre: 'Cisplatino',     mezcla: '100–500 mL NS',               rt: 24,  f: null, fuente: 'bcAK', nota: 'El cuadro solo informa temperatura ambiente.' },
    ciclofosfamida: { nombre: 'Ciclofosfamida', mezcla: '100–250 mL NS, D5W o D5NS',   rt: 24,  f: 72,   fuente: 'bcAK', nota: '' },
    dacarbazina:    { nombre: 'Dacarbazina',    mezcla: '500–1000 mL NS o D5W',        rt: null, f: 24,  fuente: 'bcAK', nota: 'Proteger de la luz, también durante la infusión.' },
    doxorrubicina:  { nombre: 'Doxorrubicina',  mezcla: 'NS 0,01–2 mg/mL',             rt: 24,  f: null, fuente: 'bcAK', nota: '' },
    etoposido:      { nombre: 'Etopósido',      mezcla: '100–1000 mL NS, 0,2–0,3 mg/mL', rt: 48, f: 168, fuente: 'bcAK', nota: 'La estabilidad depende de la concentración; bolsa y equipo sin DEHP, filtro 0,2 µm.' },
    fluorouracilo:  { nombre: 'Fluorouracilo',  mezcla: '500 mL D5W o infusor ambulatorio', rt: 96, f: null, fuente: 'bcAK', nota: 'En infusor continuo: completar dentro de 8 días.' },
    gemcitabina:    { nombre: 'Gemcitabina',    mezcla: '50–250 mL NS o D5W',          rt: 24,  f: 240,  fuente: 'bcAK', nota: '' },
    leucovorina:    { nombre: 'Leucovorina',    mezcla: '50–250 mL NS o D5W',          rt: 24,  f: null, fuente: 'bcLZ', nota: '' },
    oxaliplatino:   { nombre: 'Oxaliplatino',   mezcla: '100–500 mL D5W',              rt: 24,  f: 48,   fuente: 'bcLZ', nota: 'Solo D5W: no usar NS ni soluciones con cloruro.' },
    paclitaxel:     { nombre: 'Paclitaxel',     mezcla: '50–500 mL NS o D5W',          rt: 27,  f: null, fuente: 'bcLZ', nota: 'Completar la administración dentro de 27 h; sin DEHP, filtro 0,2 µm.' },
    pembrolizumab:  { nombre: 'Pembrolizumab',  mezcla: '50 mL NS o D5W',              rt: 96,  f: 240,  fuente: 'bcLZ', nota: 'Llevar a temperatura ambiente antes de usar.' },
    rituximab:      { nombre: 'Rituximab',      mezcla: '250–500 mL NS',               rt: 24,  f: 240,  fuente: 'bcLZ', nota: '10 días refrigerado más 24 h a temperatura ambiente.' },
    trastuzumab:    { nombre: 'Trastuzumab',    mezcla: '250 mL NS',                   rt: 24,  f: 24,   fuente: 'bcLZ', nota: 'Solo NS: no usar soluciones con dextrosa.' },
    vinblastina:    { nombre: 'Vinblastina',    mezcla: '25–50 mL NS o D5W',           rt: 4,   f: null, fuente: 'bcLZ', nota: 'Usar dentro de 4 h desde la punción del vial.' },
    vincristina:    { nombre: 'Vincristina',    mezcla: '25–50 mL NS o D5W',           rt: 24,  f: 24,   fuente: 'bcLZ', nota: 'Solo por vía intravenosa: mortal por otra vía.' },
  };
  // Drogas que se administran en el sillon en cada sesion del esquema; 'cada' = solo en la 1.a sesion de cada
  // ciclo de ese largo. 'oral' = parte oral del esquema (no la prepara farmacia para el sillon).
  const ESQUEMAS = {
    'R-CHOP':                  { iv: ['rituximab', 'ciclofosfamida', 'doxorrubicina', 'vincristina'], oral: 'prednisona' },
    'ABVD':                    { iv: ['doxorrubicina', 'bleomicina', 'vinblastina', 'dacarbazina'] },
    'BEP':                     { iv: ['etoposido', 'cisplatino', { droga: 'bleomicina', cada: 5 }] },
    'AC':                      { iv: ['doxorrubicina', 'ciclofosfamida'] },
    'Paclitaxel semanal':      { iv: ['paclitaxel'] },
    'FOLFOX':                  { iv: ['oxaliplatino', 'leucovorina', 'fluorouracilo'] },
    'CAPOX':                   { iv: ['oxaliplatino'], oral: 'capecitabina' },
    'Carboplatino-paclitaxel': { iv: ['paclitaxel', 'carboplatino'] },
    'Gemcitabina-cisplatino':  { iv: ['gemcitabina', 'cisplatino'] },
    'Cisplatino semanal':      { iv: ['cisplatino'] },
    'Trastuzumab':             { iv: ['trastuzumab'] },
    'Pembrolizumab':           { iv: ['pembrolizumab'] },
  };
  window.DROGAS = { FUENTES, DROGAS, ESQUEMAS };
})();

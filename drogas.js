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

  // Tiempo estandar en sillon por esquema (minutos) = suma de los tiempos de administracion del protocolo BC Cancer
  // (extremo superior de cada rango; IV push = 5 min) + 15 min de instalacion y premedicacion (supuesto de la tesis,
  // el mismo de Karakaya et al.). 'cabe' = false si supera un turno de 4 h (240 min): el modelo la limita a 235 min.
  const P = 'https://www.bccancer.bc.ca/chemotherapy-protocols-site/Documents/';
  const DURACIONES = {
    'R-CHOP': { min: 185, protocolo: 'LYCHOPR', fecha: 'rev. 1-ago-2026', url: P + 'Lymphoma-Myeloma/LYCHOPR_Protocol.pdf',
      partes: [['Doxorrubicina', 'IV push', 5], ['Vincristina', 'IV en 25–50 mL NS en 15 min', 15], ['Ciclofosfamida', 'IV en 100–250 mL NS en 20–60 min', 60],
               ['Rituximab', 'IV en 90 min (ciclos siguientes)', 90]],
      nota: 'La primera dosis de rituximab parte a 50 mg/h y puede tardar hasta 8 h: el ciclo 1 no cabe en un turno.' },
    'ABVD': { min: 170, protocolo: 'LYABVD', fecha: 'rev. 1-ago-2026', url: P + 'Lymphoma-Myeloma/LYABVD_Protocol.pdf',
      partes: [['Doxorrubicina', 'IV push', 5], ['Vinblastina', 'IV en 50 mL NS en 15 min', 15], ['Bleomicina', 'IV en 50 mL NS en 15 min', 15],
               ['Dacarbazina', 'IV en 500 mL NS en 1 a 2 h', 120]], nota: '' },
    'BEP': { min: 255, protocolo: 'GUBEP', fecha: 'rev. 1-feb-2026', url: P + 'Genitourinary/GUBEP_Protocol.pdf',
      partes: [['Prehidratación', '1000 mL NS en 60 min', 60], ['Etopósido', 'IV en 250–1000 mL NS en 45–90 min', 90], ['Cisplatino', 'IV en 100 mL NS en 30 min', 30],
               ['Poshidratación', '500 mL NS en 30–60 min', 60]],
      nota: 'Los días con bleomicina (10 min) e hidrocortisona suman 15 min más. Supera un turno de 4 h.' },
    'AC': { min: 80, protocolo: 'BRAJAC', fecha: 'rev. 1-jun-2026', url: P + 'Breast/BRAJAC_Protocol.pdf',
      partes: [['Doxorrubicina', 'IV push', 5], ['Ciclofosfamida', 'IV en 100–250 mL NS en 20–60 min', 60]], nota: '' },
    'Paclitaxel semanal': { min: 75, protocolo: 'BRAJACTW', fecha: 'rev. 1-may-2025', url: P + 'Breast/BRAJACTW_Protocol.pdf',
      partes: [['Paclitaxel', 'IV en 100–500 mL NS en 1 h', 60]],
      nota: 'La premedicación (difenhidramina y famotidina, 30 min antes) cabe en los 15 min de instalación solo si se da en paralelo.' },
    'FOLFOX': { min: 140, protocolo: 'GIAJFFOX', fecha: 'rev. 1-may-2026', url: P + 'Gastrointestinal/GIAJFFOX_Protocol.pdf',
      partes: [['Oxaliplatino + leucovorina', 'IV en D5W en 2 h, a la vez por Y', 120], ['Fluorouracilo', 'IV push', 5]],
      nota: 'El fluorouracilo continuo de 46 h va en infusor a domicilio: no ocupa sillón.' },
    'CAPOX': { min: 135, protocolo: 'GIAJCAPOX', fecha: 'rev. 1-may-2026', url: P + 'Gastrointestinal/GIAJCAPOX_Protocol.pdf',
      partes: [['Oxaliplatino', 'IV en 250–500 mL D5W en 2 h', 120]], nota: 'La capecitabina es oral, en casa (días 1 a 14).' },
    'Carboplatino-paclitaxel': { min: 225, protocolo: 'LUAVPC', fecha: 'rev. 1-ago-2025', url: P + 'Lung/LUAVPC_Protocol.pdf',
      partes: [['Paclitaxel', 'IV en 250–500 mL NS en 3 h', 180], ['Carboplatino', 'IV en 100–250 mL NS en 30 min', 30]],
      nota: 'La dexametasona va 45 min antes del paclitaxel: si se da en el sillón, la sesión llega a 255 min.' },
    'Gemcitabina-cisplatino': { min: 165, protocolo: 'LUAVPG', fecha: 'rev. 1-nov-2026', url: P + 'Lung/LUAVPG_Protocol.pdf',
      partes: [['Prehidratación', '1000 mL NS en 60 min', 60], ['Cisplatino', 'IV en 500 mL NS en 60 min (día 1)', 60], ['Gemcitabina', 'IV en 250 mL D5W en 30 min', 30]],
      nota: 'El día 8 solo lleva gemcitabina (45 min); el modelo usa la duración del día 1 en ambas sesiones.' },
    'Cisplatino semanal': { min: 75, protocolo: 'GOCXCRT', fecha: 'rev. 1-ago-2026', url: P + 'Gynecology/GOCXCRT_Protocol.pdf',
      partes: [['Cisplatino', 'IV en 500 mL NS en 60 min', 60]], nota: 'Con la prehidratación opcional (1000 mL en 2 h) llega a 195 min.' },
    'Trastuzumab': { min: 75, protocolo: 'BRAVTR', fecha: 'rev. 1-dic-2026', url: P + 'Breast/BRAVTR_Protocol.pdf',
      partes: [['Trastuzumab', 'IV en 250 mL NS en 30 min (dosis siguientes)', 30], ['Observación', '30 min después de la infusión', 30]],
      nota: 'La primera dosis va en 90 min con 1 h de observación (165 min) y la segunda en 60 min con 30 min (105 min).' },
    'Pembrolizumab': { min: 25, protocolo: 'LUAVPMB', fecha: 'rev. 1-nov-2026', url: P + 'Lung/LUAVPMB_Protocol.pdf',
      partes: [['Pembrolizumab', 'IV en 50 mL NS en 10 min', 10]], nota: '' },
  };
  for (const d of Object.values(DURACIONES)) d.cabe = d.min <= 235;
  window.DROGAS = { FUENTES, DROGAS, ESQUEMAS, DURACIONES, MIN_INSTALACION: 15 };
})();

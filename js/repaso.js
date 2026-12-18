// Motor de repaso de HSK Trainer (fase 1 de ROADMAP_HSK_TRAINER.md, 2-dic-2026).
// Lógica pura, sin pantalla ni almacenamiento: la usa index.html y la prueba pruebas/banco.html.
//
// - Cada palabra tiene un registro por habilidad (reconocimiento, producción, pinyin, oído…).
// - El calendario lo calcula FSRS con la librería ts-fsrs 6.0.1 (lib/, MIT), que deja la global FSRS.
//   Si la librería no cargara, se usa el algoritmo anterior de la app (legado) para no bloquear el estudio.
// - Registro de una habilidad: los contadores de siempre (seen, ok, fail, pct, streak, state, interval,
//   nextReview, lastReview, ease) la tarjeta FSRS en `f` ({due, s, d, st, ls, reps, lapses, sd, lr})
//   y, si hay, las recaídas en `caidas`.
(function (G) {
  'use strict';

  // Habilidades. `ej`: si ya hay un ejercicio que la mide (las que no, quedan preparadas).
  var HAB = [
    { id: 'rec', nombre: 'Reconocimiento', corto: 'Reconocer', desc: 'ver el carácter y recordar el significado', ej: true },
    { id: 'prod', nombre: 'Producción', corto: 'Producir', desc: 'ver el español y recordar la palabra en chino', ej: true },
    { id: 'pin', nombre: 'Pinyin', corto: 'Pinyin', desc: 'ver el carácter y recordar el pinyin con tonos', ej: true },
    { id: 'oido', nombre: 'Oído', corto: 'Oído', desc: 'oír la palabra y recordar el significado', ej: true },
    { id: 'escr', nombre: 'Escritura', corto: 'Escribir', desc: 'escribir los caracteres', ej: false },
    { id: 'ctx', nombre: 'Uso en contexto', corto: 'Contexto', desc: 'recordar la palabra que falta en una frase', ej: true }
  ];
  var IDS = HAB.map(function (h) { return h.id; });
  // Dirección de estudio → habilidad que mide
  var DIR = { chi2esp: 'rec', esp2chi: 'prod', pinyin: 'pin', oido: 'oido', frase: 'ctx' };

  var RATING = { again: 1, hard: 2, good: 3, easy: 4 };
  var ST = { New: 0, Learning: 1, Review: 2, Relearning: 3 };
  var MIN = 60000, DIA = 864e5;

  // Umbrales de las fases que ve el usuario (estabilidad FSRS en días; documentado en ROADMAP, 1.5).
  // 21 días es el umbral de «madura» de Anki; 7 días separa lo reciente de lo que ya aguanta una semana.
  var UMBRAL = { consolidacion: 7, consolidada: 21 };

  // Retención que se busca: 0,90 salvo que se elija otro ritmo en Ajustes (17-dic-2026). Solo cambia los plazos de las
  // respuestas siguientes: las fechas ya puestas no se mueven.
  var retencion = 0.9, fsrsInst = null;
  function ritmo(r) {
    r = r >= 0.8 && r <= 0.95 ? r : 0.9;
    if (r !== retencion) { retencion = r; fsrsInst = null; }
    return retencion;
  }
  function motor() {
    if (fsrsInst) return fsrsInst;
    var F = G.FSRS;
    if (!F || typeof F.fsrs !== 'function') return null;
    fsrsInst = F.fsrs(F.generatorParameters({
      request_retention: retencion, maximum_interval: 365, enable_fuzz: false, enable_short_term: true,
      learning_steps: ['10m'], relearning_steps: ['10m']
    }));
    return fsrsInst;
  }
  function hayFSRS() { return !!motor(); }

  function vacio() {
    return { seen: 0, ok: 0, fail: 0, pct: 0, state: 'new', interval: 0, nextReview: 0, lastReview: 0, ease: 2.0, streak: 0 };
  }
  function num(x, d) { var n = Number(x); return isFinite(n) ? n : d; }

  // Tarjeta FSRS guardada (números) ↔ objeto de ts-fsrs (fechas)
  function aCard(f, now) {
    return {
      due: new Date(num(f.due, now)), stability: num(f.s, 0), difficulty: num(f.d, 0),
      scheduled_days: num(f.sd, 0), reps: num(f.reps, 0), lapses: num(f.lapses, 0),
      learning_steps: num(f.ls, 0), state: num(f.st, 0), last_review: f.lr ? new Date(f.lr) : undefined
    };
  }
  function deCard(c) {
    return {
      due: +c.due, s: Math.round(c.stability * 10000) / 10000, d: Math.round(c.difficulty * 10000) / 10000,
      sd: c.scheduled_days, reps: c.reps, lapses: c.lapses, ls: c.learning_steps, st: c.state,
      lr: c.last_review ? +c.last_review : 0
    };
  }

  // Registro de la versión anterior (SM-2 propio) → tarjeta FSRS. Se conserva la fecha de repaso.
  // Estabilidad = intervalo (con retención 0,9, FSRS programa a los días de estabilidad);
  // dificultad: facilidad 2,8 → 1 (fácil) … 1,3 → 10 (difícil).
  function desdeLegado(p, now) {
    var ivDias = num(p.interval, 0) / 1440;
    var e = Math.min(2.8, Math.max(1.3, num(p.ease, 2)));
    var d = Math.round((1 + (2.8 - e) / 1.5 * 9) * 100) / 100;
    var st = ivDias >= 1 ? ST.Review : (p.fail > 0 && p.ok > 0 ? ST.Relearning : ST.Learning);
    return {
      due: num(p.nextReview, 0) || now, s: Math.max(ivDias, 0.1), d: d, sd: Math.round(ivDias),
      reps: num(p.seen, 0), lapses: num(p.fail, 0), ls: 0, st: st, lr: num(p.lastReview, 0) || now
    };
  }

  // Deja un registro dentro de lo que la app sabe manejar (también los que vienen de una copia)
  var ESTADOS = ['new', 'learning', 'review', 'hard', 'done'];
  function sanear(p, now) {
    var d = vacio();
    ['seen', 'ok', 'fail', 'pct', 'interval', 'nextReview', 'lastReview', 'streak'].forEach(function (k) {
      var n = Number(p[k]); p[k] = isFinite(n) && n >= 0 ? n : d[k];
    });
    ['seen', 'ok', 'fail', 'streak'].forEach(function (k) { p[k] = Math.floor(p[k]); });
    if (p.ok + p.fail > p.seen) p.seen = p.ok + p.fail;
    p.pct = p.seen > 0 ? Math.round(p.ok / p.seen * 100) : 0;
    var e = Number(p.ease); p.ease = isFinite(e) ? Math.min(2.8, Math.max(1.3, e)) : d.ease;
    if (ESTADOS.indexOf(p.state) < 0) p.state = p.seen > 0 ? 'learning' : 'new';
    if (p.seen === 0 && !p.conocida) { p.state = 'new'; delete p.f; delete p.caidas; return p; }
    var f = p.f;
    var valida = f && typeof f === 'object' && isFinite(f.due) && isFinite(f.s) && f.s > 0 && isFinite(f.d) &&
      [1, 2, 3].indexOf(Number(f.st)) >= 0;
    if (!valida) p.f = desdeLegado(p, now || Date.now());
    else p.f.d = Math.min(10, Math.max(1, Number(f.d)));
    p.nextReview = p.f.due;
    var ca = Math.floor(Number(p.caidas)); if (ca > 0 && isFinite(ca)) p.caidas = ca; else delete p.caidas;
    return p;
  }

  // Algoritmo anterior (minutos), solo si FSRS no está disponible
  var INTS = { again: 10, hard: 1440, good: 4320, easy: 10080 };
  function intervaloLegado(p, r) {
    var iv = p.interval || 0, e = p.ease || 2;
    if (r === 'again') return INTS.again;
    if (r === 'hard') return Math.round(Math.max(INTS.hard, iv * 0.5));
    if (iv <= 0) return r === 'good' ? INTS.good : INTS.easy;
    if (iv < INTS.hard) return r === 'good' ? INTS.hard : INTS.good;
    var g = Math.min(iv * e, 259200);
    return Math.round(r === 'good' ? g : Math.min(Math.max(iv * e * 1.3, g + 1440), 525600));
  }

  // ¿Ya toca? Un repaso a días vista toca desde las 00:00 (hora local) de su día: si se estudia de noche,
  // sale a la mañana siguiente. El aprendizaje y el reaprendizaje (10 min) van por hora exacta.
  // Es la única comparación de «ya toca» de la app; nextReview sigue guardando la hora que da FSRS.
  function vence(p, now) {
    if (!p) return false;
    var f = p.f, due = p.nextReview === undefined && f ? f.due : p.nextReview;
    if (due <= now) return true;
    if (!(due - now < DIA + 2 * 3600000)) return false; // más de un día (con margen por el cambio de hora): ni se mira la fecha
    // Sin FSRS (legado) la tarjeta `f` no se actualiza: entonces manda el intervalo
    var dias = f && f.due === due ? Number(f.st) === ST.Review && f.sd >= 1 : p.interval >= 1440;
    if (!dias) return false;
    return new Date(due).setHours(0, 0, 0, 0) <= now;
  }

  // Lo que haría cada respuesta: {again: {f, due}, …}
  function previsualizar(p, now) {
    var m = motor(), out = {};
    // Reloj atrasado respecto al último repaso: ts-fsrs lanzaría «Invalid delta_t»; se cuenta desde ese repaso
    if (p.f && p.f.lr > now) now = p.f.lr;
    if (!m) {
      Object.keys(RATING).forEach(function (r) { var iv = intervaloLegado(p, r); out[r] = { f: null, due: now + iv * MIN }; });
      return out;
    }
    var card = p.f ? aCard(p.f, now) : G.FSRS.createEmptyCard(new Date(now));
    var res = m.repeat(card, new Date(now));
    Object.keys(RATING).forEach(function (r) { var c = res[RATING[r]].card; out[r] = { f: deCard(c), due: +c.due }; });
    // Justo después de un fallo, FSRS puede dar el mismo plazo a «Bien» y a «Fácil» (1 día los dos).
    // «Fácil» tiene que alejarla más (prueba P10): como mínimo un día más que «Bien».
    if (out.easy.due < out.good.due + DIA && out.good.due - now >= DIA) {
      out.easy.due = out.good.due + DIA;
      out.easy.f.due = out.easy.due;
      out.easy.f.sd = Math.round((out.easy.due - now) / DIA);
    }
    return out;
  }

  // ¿Esta respuesta mueve el calendario?
  // Práctica libre (D3 b, OK de Eva 2-dic-2026): con una tarjeta que aún no toca, solo un fallo la adelanta;
  // Difícil, Bien y Fácil no alargan el intervalo. Si la tarjeta es nueva o ya tocaba, cuenta como un repaso normal.
  function mueveCalendario(p, r, now, libre) {
    if (!libre) return true;
    if (!p.f || p.seen === 0) return true;
    if (vence(p, now)) return true;
    return r === 'again';
  }

  // Recaídas: veces que se ha olvidado una palabra que ya estaba en repaso a días vista. Se cuentan en `caidas` desde el
  // 17-dic-2026 y no en f.lapses, que en el progreso migrado lleva los fallos de antes, también los del primer día.
  // «Se te resiste»: 5 o más (en Anki son 8), mientras no llegue a consolidada.
  var CAIDAS = 5;
  function resiste(p) { return !!p && p.caidas >= CAIDAS && !(p.f && p.f.st === ST.Review && p.f.s >= UMBRAL.consolidada); }
  // Al menos en consolidación, aunque hoy toque repasarla (la fase diría «Necesita repaso»)
  function firme(p) { return !!p && !!p.f && p.f.st === ST.Review && p.f.s >= UMBRAL.consolidacion; }

  // Aplica una respuesta. opts: {libre, repeticion}
  //  - repeticion: la palabra vuelve en la misma sesión tras un fallo; ajusta el calendario pero no los contadores.
  // Devuelve {calendario: bool}
  function responder(p, r, now, opts) {
    opts = opts || {};
    if (p.conocida) delete p.conocida;
    var mueve = opts.repeticion ? true : mueveCalendario(p, r, now, opts.libre);
    if (!opts.repeticion) {
      p.seen++;
      if (r === 'again') { p.fail++; p.streak = 0; } else { p.ok++; p.streak++; }
      p.pct = Math.round(p.ok / p.seen * 100);
      // Estado interno (lo usa «Difíciles»; reglas de antes, A1 y F9)
      if (r === 'again') p.state = p.state === 'done' ? 'hard' : p.seen <= 2 ? 'learning' : 'hard';
      else {
        if (p.streak >= 4 && p.pct >= 85) p.state = 'done';
        else if (p.streak >= 2) p.state = 'review';
        else p.state = 'learning';
        if (r === 'hard' && p.state !== 'done') p.state = 'hard';
      }
      if (r === 'again') p.ease = Math.max(1.3, p.ease - 0.2);
      else if (r === 'hard') p.ease = Math.max(1.3, p.ease - 0.15);
      else if (r === 'easy') p.ease = Math.min(2.8, p.ease + 0.15);
    }
    if (r === 'again' && mueve && !opts.repeticion && p.f && p.f.st === ST.Review) p.caidas = (p.caidas || 0) + 1;
    p.lastReview = now;
    if (mueve) {
      var pre = previsualizar(p, now)[r];
      if (pre.f) p.f = pre.f;
      p.interval = Math.max(1, Math.round((pre.due - now) / MIN));
      p.nextReview = pre.due;
    }
    return { calendario: mueve };
  }

  // «Ya la conozco» en una habilidad: repaso a los 30 días (solo esa habilidad; §22 del encargo)
  function conocida(now) {
    var p = vacio();
    p.seen = 1; p.ok = 1; p.pct = 100; p.state = 'done'; p.streak = 4; p.ease = 2.5; p.conocida = 1;
    p.interval = 43200; p.lastReview = now; p.nextReview = now + 30 * DIA;
    p.f = { due: p.nextReview, s: 30, d: 3, sd: 30, reps: 1, lapses: 0, ls: 0, st: ST.Review, lr: now };
    return p;
  }

  // Fase que ve el usuario. 'sin' | 'nueva' | 'aprendiendo' | 'consolidacion' | 'consolidada' | 'repaso'
  function fase(p, now) {
    if (!p || (p.seen === 0 && !p.conocida) || !p.f) return 'sin';
    if (p.f.st === ST.Learning) return 'nueva';
    if (vence(p, now) || p.f.st === ST.Relearning) return 'repaso';
    if (p.f.s < UMBRAL.consolidacion) return 'aprendiendo';
    if (p.f.s < UMBRAL.consolidada) return 'consolidacion';
    return 'consolidada';
  }
  var FASES = {
    sin: 'Sin estudiar', nueva: 'Nueva', aprendiendo: 'En aprendizaje', consolidacion: 'En consolidación',
    consolidada: 'Consolidada', repaso: 'Necesita repaso'
  };

  // Migración del progreso v2 (un registro por palabra) al v3 (por habilidad). D2 (a), OK de Eva 2-dic-2026:
  // el registro pasa entero a «reconocimiento»; el resto de habilidades empieza sin estudiar.
  function migrarV2(v2, now) {
    var v3 = {}, n = 0;
    Object.keys(v2 || {}).forEach(function (k) {
      var p = v2[k];
      if (!p || typeof p !== 'object' || Array.isArray(p)) return;
      if (!(Number(p.seen) > 0) && !p.conocida) return;
      var c = JSON.parse(JSON.stringify(p));
      delete c.f;
      sanear(c, now);
      v3[k] = { rec: c }; n++;
    });
    return { v3: v3, n: n };
  }

  G.HSKRepaso = {
    HAB: HAB, IDS: IDS, DIR: DIR, FASES: FASES, UMBRAL: UMBRAL, ST: ST,
    hayFSRS: hayFSRS, vacio: vacio, sanear: sanear, desdeLegado: desdeLegado,
    previsualizar: previsualizar, responder: responder, mueveCalendario: mueveCalendario,
    conocida: conocida, fase: fase, vence: vence, ritmo: ritmo, resiste: resiste, firme: firme, CAIDAS: CAIDAS, migrarV2: migrarV2
  };
})(typeof window !== 'undefined' ? window : globalThis);

// Cálculos de «cómo voy» de HSK Trainer (fase 3 de ROADMAP_HSK_TRAINER.md, 17-dic-2026).
// Lógica pura, sin pantalla ni almacenamiento: la usan el inicio («Qué te falta») y la pestaña Progreso de index.html.
// Necesita js/repaso.js (las fases salen de ahí: es el mismo criterio que en el resto de la app).
(function (G) {
  'use strict';

  function estudiada(p) { return !!p && (p.seen > 0 || !!p.conocida); }

  // Respuestas de los últimos n días, del más antiguo a hoy: [{t: las 00:00 de ese día, n: respuestas}].
  // Cuenta todas, también las repeticiones (rep) de la misma sesión, como el Historial.
  function porDias(hist, now, n) {
    var r = [], en = {}, i, d;
    for (i = n - 1; i >= 0; i--) {
      // Con setDate y no restando 24 h: los días del cambio de hora no duran 24
      d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
      en[+d] = r.length; r.push({ t: +d, n: 0 });
    }
    (hist || []).forEach(function (e) {
      var x = new Date(e.ts).setHours(0, 0, 0, 0);
      if (en.hasOwnProperty(x)) r[en[x]].n++;
    });
    return r;
  }

  // Palabras `ks` en las habilidades `sks`. Con una, la fase de esa habilidad; con varias (Mixto), una palabra está
  // consolidada si lo están todas las que tiene estudiadas, como en las estadísticas.
  //  total = sin + vistas;  vistas = consolidada + consolidacion + resto (en aprendizaje o que necesitan repaso)
  function resumen(ks, prog, sks, now) {
    var r = { total: ks.length, vistas: 0, consolidacion: 0, consolidada: 0, sin: 0 };
    ks.forEach(function (k) {
      var o = prog[k] || {}, f = sks.filter(function (s) { return estudiada(o[s]); }).map(function (s) { return G.HSKRepaso.fase(o[s], now); });
      if (!f.length) { r.sin++; return; }
      r.vistas++;
      var firmes = f.filter(function (x) { return x === 'consolidada'; }).length;
      if (firmes === f.length) r.consolidada++;
      else if (f.every(function (x) { return x === 'consolidada' || x === 'consolidacion'; })) r.consolidacion++;
    });
    return r;
  }

  // Palabras de `ks` estudiadas en alguna habilidad
  function vistas(ks, prog) {
    return ks.filter(function (k) { var o = prog[k] || {}; return Object.keys(o).some(function (s) { return estudiada(o[s]); }); }).length;
  }

  // Repasos vencidos en todo el vocabulario. ps: [{k, n}] (clave y nivel); sks: habilidades que se pueden preguntar.
  // x.no: habilidades que esa palabra no puede preguntar ({ctx: 1}: sin frase para «Completar»).
  // hecho(x, sks vencidas): la habilidad de esa palabra que ya cuenta la tarjeta «Hoy» (o null).
  // Devuelve {n: repasos, palabras, resto: los que no están en la tarjeta, palabrasResto: palabras con algo de ese resto
  // (18-dic-2026: lo que abre «Lo pendiente», una tarjeta por palabra), niveles, habs (de ese resto)}
  function pendientes(ps, prog, sks, now, hecho) {
    var r = { n: 0, palabras: 0, resto: 0, palabrasResto: 0, niveles: {}, habs: {} };
    ps.forEach(function (x) {
      var o = prog[x.k]; if (!o) return;
      var v = sks.filter(function (s) { return !(x.no && x.no[s]) && estudiada(o[s]) && G.HSKRepaso.vence(o[s], now); });
      if (!v.length) return;
      r.palabras++; r.n += v.length;
      var ya = hecho ? hecho(x, v) : null;
      if (v.some(function (s) { return s !== ya; })) r.palabrasResto++;
      v.forEach(function (s) {
        if (s === ya) return;
        r.resto++; r.niveles[x.n] = (r.niveles[x.n] || 0) + 1; r.habs[s] = (r.habs[s] || 0) + 1;
      });
    });
    return r;
  }

  // Repasos programados (pr) de los últimos 30 días: {n, ok}. Sin práctica libre, palabras nuevas ni repeticiones de la
  // misma sesión: nada de eso lleva pr.
  function retencion(hist, now) {
    var r = { n: 0, ok: 0 }, lim = now - 30 * 864e5;
    (hist || []).forEach(function (e) { if (!e.pr || e.rep || e.libre || e.ts < lim) return; r.n++; if (e.rating !== 'again') r.ok++; });
    return r;
  }

  G.HSKProgreso = { porDias: porDias, resumen: resumen, vistas: vistas, pendientes: pendientes, retencion: retencion };
})(typeof window !== 'undefined' ? window : globalThis);

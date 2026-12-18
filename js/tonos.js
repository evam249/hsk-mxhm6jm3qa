// Tonos de HSK Trainer (17-dic-2026): partir el pinyin en sílabas, comparar los tonos escritos u oídos con los buenos
// y elegir las palabras del juego «¿Qué tono oyes?». Lógica pura, sin pantalla ni almacenamiento.
// herramientas/generar_frases.py lee de aquí la tabla SILABAS: si se cambia, hay que volver a lanzarlo.
(function (G) {
  'use strict';

  // Sílabas del mandarín: inicial:finales. La primera entrada, sin inicial.
  var SILABAS = ':a ai an ang ao e ei en eng er o ou|b:a ai an ang ao ei en eng i ian iao ie in ing o u|' +
    'p:a ai an ang ao ei en eng i ian iao ie in ing o ou u|m:a ai an ang ao e ei en eng i ian iao ie in ing iu o ou u|' +
    'f:a an ang ei en eng o ou u|d:a ai an ang ao e ei en eng i ia ian iao ie ing iu ong ou u uan ui un uo|' +
    't:a ai an ang ao e eng i ian iao ie ing ong ou u uan ui un uo|' +
    'n:a ai an ang ao e ei en eng i ian iang iao ie in ing iu ong ou u uan uo ü üe|' +
    'l:a ai an ang ao e ei eng i ia ian iang iao ie in ing iu ong ou u uan un uo ü üe|' +
    'g:a ai an ang ao e ei en eng ong ou u ua uai uan uang ui un uo|k:a ai an ang ao e en eng ong ou u ua uai uan uang ui un uo|' +
    'h:a ai an ang ao e ei en eng ong ou u ua uai uan uang ui un uo|j:i ia ian iang iao ie in ing iong iu u uan ue un|' +
    'q:i ia ian iang iao ie in ing iong iu u uan ue un|x:i ia ian iang iao ie in ing iong iu u uan ue un|' +
    'zh:a ai an ang ao e ei en eng i ong ou u ua uai uan uang ui un uo|ch:a ai an ang ao e en eng i ong ou u uai uan uang ui un uo|' +
    'sh:a ai an ang ao e ei en eng i ou u ua uai uan uang ui un uo|r:an ang ao e en eng i ong ou u uan ui un uo|' +
    'z:a ai an ang ao e ei en eng i ong ou u uan ui un uo|c:a ai an ang ao e en eng i ong ou u uan ui un uo|' +
    's:a ai an ang ao e en eng i ong ou u uan ui un uo|y:a an ang ao e i in ing o ong ou u uan ue un|w:a ai an ang ei en eng o u';
  var VALE = {};
  SILABAS.split('|').forEach(function (g) { var p = g.split(':'); p[1].split(' ').forEach(function (f) { VALE[p[0] + f] = 1; }); });
  var MARCA = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };

  // Texto → letras sin tildes (con ü), tono de cada letra, cifras (posición → tono) y cortes (espacio, apóstrofo, guion).
  // null si hay algo que no es pinyin.
  function leer(txt) {
    var r = { l: [], t: [], cifra: {}, corte: {} }, mal = false;
    String(txt).toLowerCase().normalize('NFD').split('').forEach(function (ch) {
      var n = r.l.length;
      if (ch === 'v') r.l.push('ü');
      else if (/[a-z]/.test(ch)) r.l.push(ch);
      else if (ch === '\u0308' && r.l[n - 1] === 'u') r.l[n - 1] = 'ü';
      else if (MARCA[ch] && n && !r.t[n - 1]) r.t[n - 1] = MARCA[ch];
      else if (/[0-5]/.test(ch) && n && !(n in r.cifra)) r.cifra[n] = +ch || 5;
      else if (/[\s'’\-]/.test(ch)) r.corte[n] = 1;
      else mal = true;
    });
    return mal || !r.l.length ? null : r;
  }

  // Pinyin con tildes → [{l: letras, t: 1-5 (5 = neutro), a, b: dónde empieza y acaba, er: 1 si acaba en 儿}].
  // n: número de caracteres de la palabra. null si no se puede partir o hay más de una forma.
  function silabas(pin, n) {
    var r = leer(pin), sol = [];
    if (!r || Object.keys(r.cifra).length) return null;
    var N = r.l.length;
    (function sigue(i, hechas, chars) {
      if (chars > n) return;
      if (i === N) { if (chars === n) sol.push(hechas); return; }
      for (var j = i + 1; j <= Math.min(N, i + 6); j++) {
        if (j > i + 1 && r.corte[j - 1]) break;
        var s = r.l.slice(i, j).join('');
        // Dentro de una palabra, una sílaba que empieza por a, e u o lleva apóstrofo (nǚ'ér)
        if (!VALE[s] || (i && !r.corte[i] && /^[aeo]/.test(s))) continue;
        var ts = []; for (var x = i; x < j; x++) if (r.t[x]) ts.push(r.t[x]);
        if (ts.length > 1) continue;
        var sil = { l: s, t: ts[0] || 5, a: i, b: j };
        sigue(j, hechas.concat(sil), chars + 1);
        if (r.l[j] === 'r' && !r.corte[j] && (j + 1 === N || r.corte[j + 1])) sigue(j + 1, hechas.concat({ l: s, t: sil.t, a: i, b: j + 1, er: 1 }), chars + 2);
      }
    })(0, [], 0);
    return sol.length === 1 ? sol[0] : null;
  }

  // Tonos escritos frente a los buenos: [[bueno, escrito], …], solo de las sílabas en las que se sabe.
  // null si las letras no coinciden o no está claro a qué sílaba va un tono. No se apuntan:
  //  - una sílaba con tono escrita sin él (se lo ha dejado: no es una confusión);
  //  - el 3.º escrito como 2.º delante de otro 3.º (así es como se pronuncia).
  function comparar(escrito, pin, n) {
    var ss = silabas(pin, n), r = leer(escrito);
    if (!ss || !r || r.l.join('') !== leer(pin).l.join('')) return null;
    var usadas = 0, hay = false, mal = false, pares = [];
    var ts = ss.map(function (s) {
      var m = []; for (var x = s.a; x < s.b; x++) if (r.t[x]) m.push(r.t[x]);
      [s.b].concat(s.er ? [s.b - 1] : []).forEach(function (p) { if (p in r.cifra) { m.push(r.cifra[p]); usadas++; } });
      if (m.length > 1) mal = true;
      if (m.length) hay = true;
      return m[0];
    });
    if (mal || !hay || usadas !== Object.keys(r.cifra).length) return null;
    ss.forEach(function (s, i) {
      var d = ts[i] || 5;
      if (!ts[i] && s.t !== 5) return;
      if (s.t === 3 && d === 2 && ss[i + 1] && ss[i + 1].t === 3) return;
      pares.push([s.t, d]);
    });
    return pares.length ? pares : null;
  }

  // ── Recuento: {v: 1, esc: {'3>4': veces}, oido: {…}}. El primer número es el tono bueno; también cuenta los aciertos ──
  function vacio() { return { v: 1, esc: {}, oido: {} }; }
  function sanear(d) {
    var r = vacio();
    ['esc', 'oido'].forEach(function (q) {
      var o = d && d[q]; if (!o || typeof o !== 'object') return;
      Object.keys(o).forEach(function (k) { var x = Math.floor(Number(o[k])); if (/^[1-5]>[1-5]$/.test(k) && x > 0 && isFinite(x)) r[q][k] = x; });
    });
    return r;
  }
  function sumar(m, pares, signo) {
    (pares || []).forEach(function (p) { var k = p[0] + '>' + p[1], x = (m[k] || 0) + (signo || 1); if (x > 0) m[k] = x; else delete m[k]; });
  }
  // Por tono bueno: [{t, n: veces, ok}], y las confusiones de más a menos: [{e: bueno, d: elegido, n, de: veces que salió e}]
  function resumen(m) {
    var por = {}, conf = [], con = 0;
    Object.keys(m).forEach(function (k) { var e = +k.charAt(0), x = por[e] = por[e] || { t: e, n: 0, ok: 0 }; x.n += m[k]; if (k.charAt(0) === k.charAt(2)) x.ok += m[k]; if (e < 5) con += m[k]; });
    Object.keys(m).forEach(function (k) { var e = +k.charAt(0), d = +k.charAt(2); if (e !== d) conf.push({ e: e, d: d, n: m[k], de: por[e].n }); });
    conf.sort(function (a, b) { return b.n - a.n || a.e - b.e || a.d - b.d; });
    return { conTono: con, tonos: Object.keys(por).sort().map(function (t) { return por[t]; }), conf: conf };
  }

  // ── Juego «¿Qué tono oyes?» ──
  // Palabras de dos caracteres y dos sílabas cuyo tono escrito es el que suena: sin 一 ni 不 (cambian de tono) ni 3.º+3.º
  // (el primero suena como 2.º), y sin las que se escriben igual con otra lectura.
  // FUERA (18-dic-2026, revisión de contenido): lo que suena no es el tono escrito. 耳朵 ěrduo suele sonar érduo (3.º ante un
  // neutro que viene de 3.º), y 这里, 那里, 心里 y 学生 se dicen a menudo con la segunda sílaba neutra, y el juego la pide plena.
  var FUERA = { '耳朵': 1, '这里': 1, '那里': 1, '心里': 1, '学生': 1 };
  function jugables(V) {
    var lect = {};
    V.forEach(function (w) { (lect[w.C] = lect[w.C] || {})[String(w.P).toLowerCase()] = 1; });
    var ya = {};
    return V.filter(function (w) {
      if (w.N === 'Extra' || w.C.length !== 2 || /[一不]/.test(w.C) || FUERA[w.C] || ya[w.C] || Object.keys(lect[w.C]).length > 1) return false;
      var s = silabas(w.P, 2);
      if (!s || s.length !== 2 || (s[0].t === 3 && s[1].t === 3)) return false;
      ya[w.C] = 1; return true;
    }).map(function (w) { return { w: w, s: silabas(w.P, 2) }; });
  }
  function mezclar(a, rnd) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
  // n palabras; la mitad lleva un tono que se confunde (en proporción a las veces), si hay confusiones
  function ronda(js, m, n, rnd) {
    rnd = rnd || Math.random;
    var todas = {}; ['esc', 'oido'].forEach(function (q) { Object.keys(m[q]).forEach(function (k) { todas[k] = (todas[k] || 0) + m[q][k]; }); });
    var conf = resumen(todas).conf, tot = conf.reduce(function (a, c) { return a + c.n; }, 0), cola = mezclar(js, rnd), r = [];
    for (var i = 0; tot && i < Math.floor(n / 2); i++) {
      var x = rnd() * tot, j = 0; while (j < conf.length - 1 && (x -= conf[j].n) >= 0) j++;
      for (var h = 0; h < cola.length; h++) if (cola[h].s.some(function (s) { return s.t === conf[j].e; })) { r.push(cola.splice(h, 1)[0]); break; }
    }
    return mezclar(r.concat(cola.slice(0, n - r.length)), rnd);
  }
  // Palabra del libro con las mismas sílabas y los tonos elegidos, o null
  function conTonos(js, s, ts) {
    return (js.filter(function (x) { return x.s.every(function (y, i) { return y.l === s[i].l && y.t === ts[i]; }); })[0] || {}).w || null;
  }

  G.HSKTonos = { silabas: silabas, comparar: comparar, vacio: vacio, sanear: sanear, sumar: sumar, resumen: resumen, jugables: jugables, ronda: ronda, conTonos: conTonos, SILABAS: SILABAS };
})(typeof window !== 'undefined' ? window : globalThis);

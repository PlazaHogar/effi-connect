/* Puente del módulo de compras dentro de Effi Connect.
 * El módulo se escribió para correr como tablero de Claude (claude.use("db" | "user" | "downloads" | "mcp")).
 * Aquí esas mismas llamadas van a la base de datos del panel y a Effi a través de window.parent.__comprasBridge
 * (sesión de quien abre el panel). No guarda llaves ni datos en este archivo. */
(function () {
  "use strict";
  function B() { try { return window.parent && window.parent.__comprasBridge; } catch (e) { return null; } }
  function rpc(fn, args) {
    var b = B();
    if (!b) return Promise.reject({ code: "unavailable", message: "Abre el módulo de compras desde el panel." });
    return b.rpc(fn, args || {});
  }
  function copia(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }

  /* ---------- base de datos (documentos con la misma ruta del tablero anterior) ---------- */
  function ruta(path) {
    var p = String(path).split("/");
    if (p[0] === "data" && p[1] === "users") return { col: "notif", id: "me" };
    return { col: p[0], id: p.slice(1).join("/") };
  }
  function snapDoc(id, data) {
    return { id: id, exists: data != null, data: function () { return data == null ? undefined : copia(data); } };
  }
  var subs = [], sello = {}, nSub = 0;
  function leer(s) {
    if (s.id != null) {
      return rpc("compras_doc_get", { p_col: s.col, p_id: s.id })
        .then(function (d) { if (s.vivo) s.cb(snapDoc(s.id, d)); })
        .catch(function (e) { if (s.vivo && s.err) s.err(e); });
    }
    return rpc("compras_doc_list", { p_col: s.col, p_orden: s.orden || null, p_desc: s.desc !== false, p_limite: s.limite || 1000 })
      .then(function (l) { l = l || []; if (s.vivo) s.cb({ empty: !l.length, size: l.length, docs: l.map(function (x) { return snapDoc(x.id, x.data); }) }); })
      .catch(function (e) { if (s.vivo && s.err) s.err(e); });
  }
  function refrescar(col) { subs.forEach(function (s) { if (s.col === col) leer(s); }); }
  function suscribir(s, cb, err) {
    s.cb = cb; s.err = err; s.vivo = true; s.n = ++nSub; subs.push(s); leer(s);
    return function () { s.vivo = false; subs = subs.filter(function (x) { return x !== s; }); };
  }
  var revisando = false;
  function revisarCambios() {
    if (revisando || !subs.length || document.hidden) return;
    revisando = true;
    rpc("compras_cambios", {}).then(function (m) {
      revisando = false; m = m || {};
      Object.keys(m).forEach(function (c) { if (sello[c] != null && sello[c] !== m[c]) refrescar(c); sello[c] = m[c]; });
    }).catch(function () { revisando = false; });
  }
  setInterval(revisarCambios, 5000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) revisarCambios(); });

  function docRef(path) {
    var r = ruta(path);
    return {
      id: r.id,
      set: function (data) { return rpc("compras_doc_set", { p_col: r.col, p_id: r.id, p_data: copia(data), p_merge: false }).then(function () { refrescar(r.col); }); },
      update: function (data) { return rpc("compras_doc_set", { p_col: r.col, p_id: r.id, p_data: copia(data), p_merge: true }).then(function () { refrescar(r.col); }); },
      onSnapshot: function (cb, err) { return suscribir({ col: r.col, id: r.id }, cb, err); }
    };
  }
  function colRef(col, q) {
    q = q || {};
    return {
      orderBy: function (campo, dir) { return colRef(col, { orden: campo, desc: dir === "desc", limite: q.limite }); },
      limit: function (n) { return colRef(col, { orden: q.orden, desc: q.desc, limite: n }); },
      doc: function (id) { return docRef(col + "/" + id); },
      add: function (data) { return rpc("compras_doc_add", { p_col: col, p_data: copia(data) }).then(function (id) { refrescar(col); return { id: id }; }); },
      onSnapshot: function (cb, err) { return suscribir({ col: col, orden: q.orden, desc: q.desc, limite: q.limite }, cb, err); }
    };
  }
  var db = Object.freeze({ collection: function (c) { return colRef(c); }, doc: docRef });

  /* ---------- usuario ---------- */
  var usuarios = null;
  function listaUsuarios() {
    if (!usuarios) usuarios = rpc("compras_usuarios", {}).then(function (l) { return l || []; }).catch(function () { usuarios = null; return []; });
    return usuarios;
  }
  var user = Object.freeze({
    me: function () {
      var b = B();
      return listaUsuarios().then(function (l) {
        var u = l.filter(function (x) { return b && x.id === b.userId; })[0];
        return { id: b ? b.userId : null, name: u ? u.name : "Yo" };
      });
    },
    profiles: function (ids) {
      return listaUsuarios().then(function (l) {
        var out = {};
        (ids || []).forEach(function (id) { var u = l.filter(function (x) { return x.id === id; })[0]; out[id] = { name: u ? u.name : "Alguien" }; });
        return out;
      });
    },
    isOwner: function () { var b = B(); return Promise.resolve(!!(b && b.esDueno)); },
    can: function () { return Promise.resolve(true); },
    search: function (q) {
      var b = B(), t = String(q || "").toLowerCase();
      return listaUsuarios().then(function (l) {
        return l.filter(function (x) { return !/^u_/.test(x.id) && String(x.name || "").toLowerCase().indexOf(t) > -1; })
          .map(function (x) { return { id: x.id, name: x.name, isMe: !!(b && x.id === b.userId) }; });
      });
    }
  });

  /* ---------- descargas ---------- */
  var downloads = Object.freeze({
    save: function (o) {
      try {
        var a = document.createElement("a"), url = URL.createObjectURL(o.data);
        a.href = url; a.download = o.filename || "archivo"; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        return Promise.resolve();
      } catch (e) { return Promise.reject(e); }
    }
  });

  /* ---------- Effi (función compras-effi del panel) ---------- */
  // La API de Effi devuelve las listas internas sin el prefijo "lista_" que usaba el conector de Claude: se agregan
  // los dos nombres para que el módulo funcione igual.
  function normalizar(x) {
    if (Array.isArray(x)) { x.forEach(normalizar); return x; }
    if (x && typeof x === "object") {
      Object.keys(x).forEach(function (k) {
        var v = x[k];
        if (Array.isArray(v) && k.indexOf("lista_") !== 0 && !("lista_" + k in x)) x["lista_" + k] = v;
        normalizar(v);
      });
    }
    return x;
  }
  var mcp = Object.freeze({
    callTool: function (server, tool, input) {
      var b = B();
      if (!b) return Promise.reject({ code: "capability_disabled", message: "Abre el módulo de compras desde el panel." });
      input = input || {};
      if (tool === "consultar_recurso") {
        return b.effi(Object.assign({}, input, { accion: "consultar" })).then(function (r) {
          return { payload: normalizar({ data: r.data, paginacion: r.paginacion, resumen: r.resumen }) };
        });
      }
      if (tool === "crear_recurso" && input.recurso === "orden_c") {
        return b.effi({ accion: "crear_orden_c", datos: input.datos }).then(function (r) { return { payload: { data: normalizar(r.data) } }; });
      }
      return Promise.reject({ code: "tool_error", message: "Acción de Effi no disponible en el panel." });
    }
  });

  var caps = { db: db, user: user, downloads: downloads, mcp: mcp };
  window.claude = Object.freeze({
    use: function (nombre) { return Promise.resolve(B() && caps[nombre] ? caps[nombre] : null); }
  });
})();

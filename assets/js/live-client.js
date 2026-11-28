// Shared Supabase client for the live features (shared qubit, wavepackets).
// Resolves to null when the site has no Supabase keys or the project can't be reached,
// so callers fall back to a local, single-visitor mode.
(function () {
  if (window.SASLive) return;

  var LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";
  var SRI = "sha384-0w2KAL2YHP6wKOkUDzkCDGgVvfmHnj02DHeQ6XcHOgTfFsGyonKOpShMH1x6nk9o";

  var tag = document.currentScript;
  var url = ((tag && tag.dataset.url) || "").trim().replace(/\/+$/, "");
  var key = ((tag && tag.dataset.key) || "").trim();
  var configured = /^https:\/\/[^\s]+$/.test(url) && key.length > 20;
  var pending = null;

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  var id = null;
  function clientId() {
    if (id) return id;
    try {
      id = localStorage.getItem("sas-live-id");
      if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
        id = uuid();
        localStorage.setItem("sas-live-id", id);
      }
    } catch (e) {
      id = id || uuid();
    }
    return id;
  }

  function loadLib() {
    return new Promise(function (resolve, reject) {
      if (window.supabase && window.supabase.createClient) return resolve();
      var s = document.createElement("script");
      s.src = LIB;
      s.integrity = SRI;
      s.crossOrigin = "anonymous";
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("supabase-js failed to load")); };
      document.head.appendChild(s);
    });
  }

  function healthy() {
    var ctl = "AbortController" in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 4000);
    return fetch(url + "/auth/v1/health", { headers: { apikey: key }, signal: ctl ? ctl.signal : undefined })
      .then(function (r) { clearTimeout(timer); return r.ok; })
      .catch(function () { clearTimeout(timer); return false; });
  }

  function client() {
    if (pending) return pending;
    if (!configured) return (pending = Promise.resolve(null));
    pending = healthy()
      .then(function (ok) { return ok ? loadLib() : Promise.reject(new Error("offline")); })
      .then(function () {
        return window.supabase.createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          realtime: { params: { eventsPerSecond: 15 } },
        });
      })
      .catch(function () { return null; });
    return pending;
  }

  window.SASLive = { client: client, clientId: clientId, configured: configured };
})();

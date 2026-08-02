/* ═══════════════════════════════════════════════════════════════
   PIRADEX MASTERING SUITE — PATCH v4.2 (ficheiro único, autónomo)

   Corrige o bug em que NENHUM knob/preset/módulo afectava o som e
   acrescenta os presets ROCK e HEAVY METAL.

   Não é preciso alterar o app.js: este patch actua em runtime, por
   cima do que já lá está. Basta carregá-lo DEPOIS do app.js.

   ── O BUG ──
   O playAudio ligava a source a UM caminho (dry OU processado)
   conforme o modo no instante do play. O setMode "suave" nunca
   religava a source — só mexia em valores de nós. Quem tocava em
   ORIGINAL e passava a PROCESSADO continuava a ouvir a rota dry:
   a cadeia de mastering processava silêncio.

   ── O FIX ── topologia fixa + crossfade (prática de mesa analógica)
   source → dryGain ─┬─ dryRouteGain → analyser        (ORIGINAL)
                     └─ procInGain   → eqSub → cadeia  (PROCESSADO)
   A source liga sempre às duas rotas; o setMode só cruza os ganhos
   (rampa 20 ms): sem click, sem parar a música, A/B verdadeiro, e a
   cadeia mantém o estado nos dois modos.
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var TAG = '[PIRADEX v4.2]';

  // ── 1. PRESETS NOVOS ────────────────────────────────────────────
  function addPresets() {
    if (typeof PRESETS === 'undefined' || !PRESETS) return false;
    if (!PRESETS.rock) {
      PRESETS.rock = {
        name: 'ROCK', refs: 'Foo Fighters · Queens of the Stone Age',
        desc: 'Guitarras com presença, bateria com punch, low-end firme — energia orgânica',
        knobs: { CLEAN: 58, BASS: 45, LOUD: 64, WIDE: 55, PUNCH: 68, FOCUS: 62 },
        eq: { sub: -1.5, bass: 1.0, low: 0.5, mid: 1.5, high: 1.2, air: 0.8 },
        sugs: [['Guitar presence @ 3kHz', '+1.5 dB', 'c2'], ['Drum punch', '+68%', 'c5'], ['Air nos pratos', '+0.8 dB', 'c3']]
      };
    }
    if (!PRESETS.metal) {
      PRESETS.metal = {
        name: 'HEAVY METAL', refs: 'Metallica · Gojira · Pantera',
        desc: 'Parede de som: mids agressivos, low-mid controlado, punch rápido e alto',
        knobs: { CLEAN: 55, BASS: 50, LOUD: 72, WIDE: 50, PUNCH: 74, FOCUS: 66 },
        eq: { sub: 1.0, bass: 1.5, low: -1.5, mid: 1.8, high: 1.5, air: 0.5 },
        sugs: [['Corte de mud @ 500Hz', '−1.5 dB', 'c2'], ['Presença agressiva @ 1.2k–3k', '+1.8 dB', 'c3'], ['Wall of sound punch', '+74%', 'c5']]
      };
    }
    return true;
  }

  // ── 2. CHIPS NA UI ──────────────────────────────────────────────
  function addChips() {
    var chips = document.querySelectorAll('.preset-chip');
    if (!chips.length) return false;
    if (document.getElementById('preset-chip-rock')) return true;
    var ref = null;
    for (var i = 0; i < chips.length; i++) {
      var t = (chips[i].textContent || '').trim().toLowerCase();
      if (t === 'house') { ref = chips[i]; break; }
    }
    if (!ref) ref = chips[chips.length - 1];
    var mk = function (id, key, label) {
      var d = document.createElement('div');
      d.className = 'preset-chip'; d.id = 'preset-chip-' + id;
      d.textContent = label;
      d.setAttribute('onclick', "setPreset('" + key + "',this)");
      return d;
    };
    var rock = mk('rock', 'rock', 'Rock');
    var metal = mk('metal', 'metal', 'Heavy Metal');
    ref.parentNode.insertBefore(rock, ref.nextSibling);
    rock.parentNode.insertBefore(metal, rock.nextSibling);
    return true;
  }

  // ── 3. FIX DE ROTAS ─────────────────────────────────────────────
  var routesReady = false;

  function installRoutes() {
    if (routesReady) return true;
    if (typeof audioCtx === 'undefined' || !audioCtx) return false;
    if (typeof dryGain === 'undefined' || !dryGain) return false;
    if (typeof analyserNode === 'undefined' || !analyserNode) return false;
    if (typeof eqSub === 'undefined' || !eqSub) return false;

    // desfaz a ligação directa dry → analyser (passa a ser via porta de rota)
    try { dryGain.disconnect(analyserNode); } catch (e) { }

    var after = (typeof playMode !== 'undefined' && playMode === 'after');
    var dr = audioCtx.createGain(); dr.gain.value = after ? 0 : 1;
    var pi = audioCtx.createGain(); pi.gain.value = after ? 1 : 0;

    dryGain.connect(dr); dr.connect(analyserNode);   // rota ORIGINAL
    dryGain.connect(pi); pi.connect(eqSub);          // rota PROCESSADO

    window.dryRouteGain = dr;
    window.procInGain = pi;
    routesReady = true;
    console.log(TAG + ' rotas A/B instaladas (crossfade)');
    return true;
  }

  // buildChain corre em initAudio (no 1.º carregamento de áudio) — embrulhamos
  // para instalar as rotas logo a seguir, e a cada reconstrução da cadeia.
  if (typeof window.buildChain === 'function') {
    var origBuild = window.buildChain;
    window.buildChain = function () {
      var r = origBuild.apply(this, arguments);
      routesReady = false;
      try { installRoutes(); } catch (e) { console.warn(TAG + ' rotas:', e); }
      return r;
    };
  }

  // ── 4. playAudio: ligação única ao trim de entrada ───────────────
  if (typeof window.playAudio === 'function') {
    window.playAudio = function () {
      if (typeof audioCtx === 'undefined' || !audioCtx || !audioBuffer) return;
      if (audioCtx.state === 'suspended') audioCtx.resume();
      stopSource();
      installRoutes();

      sourceNode = audioCtx.createBufferSource();
      sourceNode.buffer = audioBuffer;

      // topologia fixa: a source liga SEMPRE ao trim de entrada.
      // As duas rotas partem daí; o modo é decidido por crossfade.
      if (routesReady) sourceNode.connect(dryGain);
      else sourceNode.connect(playMode === 'after' ? eqSub : dryGain); // fallback

      try { if (window.__papInputTap) sourceNode.connect(window.__papInputTap); } catch (e) { }

      sourceNode.onended = function () {
        if (isPlaying) { isPlaying = false; pauseOffset = 0; updatePlayBtn(); stopProgress(); }
        window.AudioManager.ended('master');
      };
      var offset = Math.min(pauseOffset, audioBuffer.duration - 0.01);
      sourceNode.start(0, offset);
      startTime = audioCtx.currentTime - offset;
      window.AudioManager.play('master',
        function () { try { stopSource(); } catch (e) { } isPlaying = false; pauseOffset = 0; updatePlayBtn(); stopProgress(); },
        function () { }
      );
      isPlaying = true; updatePlayBtn(); startProgress();
    };
  }

  // ── 5. setMode: crossfade em vez de reset ───────────────────────
  if (typeof window.setMode === 'function') {
    window.setMode = function (mode) {
      if (typeof audioBuffer === 'undefined' || !audioBuffer) {
        playMode = mode;
        if (typeof updateModeUI === 'function') updateModeUI(mode);
        return;
      }
      var hb = document.getElementById('headroom-btn');
      if (hb) {
        if (mode === 'after') {
          hb.style.borderColor = 'rgba(255,227,53,0.5)'; hb.style.background = 'rgba(255,227,53,0.08)';
          hb.style.color = 'var(--c3)'; hb.style.cursor = 'pointer'; hb.style.pointerEvents = 'auto';
          hb.style.animation = 'headroom-pulse 1.2s ease-in-out 3';
        } else {
          hb.style.borderColor = 'rgba(255,227,53,0.15)'; hb.style.background = 'rgba(255,227,53,0.03)';
          hb.style.color = 'rgba(255,227,53,0.25)'; hb.style.cursor = 'default';
          hb.style.pointerEvents = 'none'; hb.style.animation = 'none';
        }
      }
      playMode = mode;
      installRoutes();

      if (routesReady && audioCtx) {
        var t = audioCtx.currentTime, tc = 0.02; // 20 ms — sem click
        if (mode === 'before') {
          window.dryRouteGain.gain.setTargetAtTime(1, t, tc);
          window.procInGain.gain.setTargetAtTime(0, t, tc);
        } else {
          window.dryRouteGain.gain.setTargetAtTime(0, t, tc);
          window.procInGain.gain.setTargetAtTime(1, t, tc);
          if (typeof applyDSP === 'function') applyDSP();
        }
      } else {
        if (mode === 'before') { if (typeof resetAllDSP === 'function') resetAllDSP(); if (typeof resetModuleBypasses === 'function') resetModuleBypasses(); }
        else if (typeof applyDSP === 'function') applyDSP();
      }

      if (typeof updateModeUI === 'function') updateModeUI(mode);
      if (typeof updateLUFSDisplay === 'function') updateLUFSDisplay();
    };
  }

  // ── 6. Arranque ─────────────────────────────────────────────────
  function boot() {
    var okP = addPresets();
    var okC = addChips();
    // rótulo de versão visível (confirmação imediata de que o patch entrou)
    var lg = document.querySelector('.logo-engine');
    if (lg) lg.textContent = 'ENGINE v4.2.0';
    console.log(TAG + ' activo · presets ' + (okP ? 'OK' : 'pendente') + ' · chips ' + (okC ? 'OK' : 'pendente'));
    if (!okP || !okC) setTimeout(boot, 400);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // diagnóstico rápido: PIRADEX_FIX_STATUS() na consola
  window.PIRADEX_FIX_STATUS = function () {
    var s = {
      patch: 'v4.2 activo',
      rotas: routesReady ? 'instaladas' : 'ainda não (carrega uma música)',
      modo: (typeof playMode !== 'undefined' ? playMode : '?'),
      rotaOriginal: window.dryRouteGain ? +window.dryRouteGain.gain.value.toFixed(2) : null,
      rotaProcessado: window.procInGain ? +window.procInGain.gain.value.toFixed(2) : null,
      presetRock: (typeof PRESETS !== 'undefined' && !!PRESETS.rock),
      presetMetal: (typeof PRESETS !== 'undefined' && !!PRESETS.metal)
    };
    console.table(s); return s;
  };
})();

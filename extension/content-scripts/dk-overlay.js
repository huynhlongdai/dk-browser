/**
 * DK Browser — content-scripts/dk-overlay.js
 *
 * Cursor simulation: exact port of Codex extension's spring physics system.
 *
 * Constants reverse-engineered from Codex:
 *   W=24 (container px), U=W/2=12 (hotspot), B=1/240 (physics dt), L=1/60 (min frame dt)
 *   on=196 (scoot threshold), en=70 (scootRotation amp), rn=0.15 (scootStretch)
 *   Kt=0.4 (min scale), Xt=5 (max blur px), ct=0 (scootStretch min)
 *   Ht=12, Wt=-2.5 (inner div offset), qt=44 (img initial rotation)
 *   $t=24, Yt=23 (img display height/width)
 *
 * Motion modes:
 *   scoot  — dist <= 196px: quick directional slide with axis-rotation stretch
 *   bezier — dist > 196px:  smooth arc path driven by cubic Bezier + spring progress
 *
 * Think animation: cursor wobbles in place after arriving at target.
 *
 * Message protocol (same as Codex):
 *   IN:  AGENT_CURSOR_STATE  → { state: CursorOverlayState }
 *   OUT: AGENT_CURSOR_ARRIVED → { moveSequence, sessionId, turnId }
 *   IN:  GET_AGENT_CURSOR_STATE → returns current state (sendResponse)
 *   IN:  CONTENT_PING → pong
 *   NEW: dk_cursor_move → { x, y, animate? } (simplified API for bridge)
 *   NEW: dk_cursor_hide
 *   NEW: dk_click_effect → { x, y }
 *   NEW: dk_highlight → { selector, duration }
 *   AGNT: data-dk-tab-id injection (Antigravity-inspired)
 *   AGNT: RPC bridge window.postMessage ↔ chrome.runtime
 */

(function () {
  if (window.__dkOverlayInit) return;
  window.__dkOverlayInit = true;

  // ─── Antigravity-inspired: inject data-dk-tab-id on document root ───────────
  chrome.runtime.sendMessage({ action: "getCurrentTabId" }).then((res) => {
    document.documentElement.setAttribute("data-dk-tab-id", String(res?.tabId ?? ""));
  }).catch(() => {
    document.documentElement.setAttribute("data-dk-tab-id", "error");
  });

  // ─── Antigravity RPC bridge: extension → page ────────────────────────────────
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const RPC_TYPES = ["RPC_RESULT", "RPC_ERROR", "EXTENSION_ERROR", "EXTENSION_READY"];
    if (msg.type && RPC_TYPES.includes(msg.type)) {
      window.postMessage(msg, window.location.origin);
      sendResponse({ success: true });
      return true;
    }
  });

  // ─── Antigravity RPC bridge: page → extension ────────────────────────────────
  window.addEventListener("message", (ev) => {
    if (ev.origin !== window.location.origin || ev.source !== window) return;
    const d = ev.data;
    if (!d || typeof d !== "object") return;
    if (d.action === "rpcCall") chrome.runtime.sendMessage(d).catch(() => {});
    else if (d.action === "proxyRpcCall" && d.method && d.requestId) chrome.runtime.sendMessage(d).catch(() => {});
    else if (d.action === "registerTargetID" && d.targetId) chrome.runtime.sendMessage({ action: "registerTargetID", targetId: d.targetId }).catch(() => {});
    else if (d.action === "startScreenRecording") chrome.runtime.sendMessage(d).catch(() => {});
    else if (d.action === "stopScreenRecording") chrome.runtime.sendMessage(d).catch(() => {});
  });

  // Only run in top frame (same as Codex: Ln=window.top===window.self)
  const IS_TOP = window.top === window.self;

  // ═══════════════════════════════════════════════════════════════
  //  CODEX CONSTANTS (exact values)
  // ═══════════════════════════════════════════════════════════════
  const W    = 24;          // cursor container size (px)
  const U    = W / 2;       // hotspot = 12 (transform-origin offset)
  const B    = 1 / 240;     // physics fixed timestep (240 Hz)
  const L    = 1 / 60;      // min frame dt cap
  const on_  = 196;         // distance threshold: scoot vs bezier
  const en_  = 70;          // scoot rotation amplitude (deg)
  const rn_  = 0.15;        // scootStretch blend factor
  const Kt   = 0.4;         // min visibility scale
  const Xt   = 5;           // max blur (px)
  const ct_  = 0;           // scootStretch min
  const Ht   = 12;          // inner div offset X
  const Wt   = -2.5;        // inner div offset Y
  const qt   = 44;          // cursor img initial rotation (deg)
  const imgH = 24;          // img display height
  const imgW_ = 23;         // img display width
  const SETTLE_DIST = 0.85; // position settle threshold (nn)
  const SETTLE_VEL  = 12;   // velocity settle threshold (at)
  const lt_  = 0.001;       // spring force/velocity threshold (mt)

  // Spring configs
  const SP_POS  = { dampingFraction: 0.9,  response: 0.19  }; // G  position
  const SP_ROT  = { dampingFraction: 0.9,  response: 0.12  }; // ut rotation, scootAxis
  const SP_SROT = { dampingFraction: 0.82, response: 0.055 }; // un scootRotation
  const SP_SSTR = { dampingFraction: 0.86, response: 0.12  }; // Sn scootStretch
  const SP_STR  = { dampingFraction: 0.85, response: 0.2   }; // an stretch
  const SP_VIS  = { dampingFraction: 0.86, response: 0.42  }; // cn visibility
  const SP_BEZ  = { dampingFraction: 0.86, response: 0.42  }; // cn bezier progress
  const SP_SCO  = { dampingFraction: 0.94, response: 0.19  }; // ln scoot progress

  // Think wobble (Mn)
  const THINK_DELAY   = 0;    // zt
  const THINK_RISE    = 1.41; // jt
  const THINK_PERIOD  = 0.66; // Zt
  const THINK_AMP     = 12.5; // Jt

  // ═══════════════════════════════════════════════════════════════
  //  SPRING: symplectic Euler, 240 Hz fixed timestep (exact Codex _())
  // ═══════════════════════════════════════════════════════════════

  function makeSpring(value, cfg) {
    return {
      dampingFraction: cfg.dampingFraction,
      force: 0, response: cfg.response,
      simulationTime: 0, scriptTime: 0,
      target: value, value, velocity: 0,
    };
  }

  function snapSpring(s, value) {
    s.force = 0; s.simulationTime = 0; s.scriptTime = 0;
    s.target = value; s.value = value; s.velocity = 0;
  }

  function springStep(s, dt) {
    const resp  = Math.max(0.001, s.response);
    const maxK  = (Math.PI * 2) * (Math.PI * 2) / (B * B);
    const k     = Math.min((2 * Math.PI) * (2 * Math.PI) / (resp * resp), maxK);
    const damp  = Math.sqrt(k) * 2 * s.dampingFraction;
    s.scriptTime += Math.max(0, dt);
    if (s.scriptTime - s.simulationTime > 1) s.simulationTime = s.scriptTime - L;
    while (s.simulationTime < s.scriptTime) {
      const h2 = B / 2;
      const vHalf = s.velocity + s.force * h2;
      s.value    += vHalf * B;
      s.force     = vHalf * (-damp) + (s.target - s.value) * k;
      s.velocity  = vHalf + s.force * h2;
      s.simulationTime += B;
    }
    if (springSettled(s)) s.value = s.target;
  }

  function springSettled(s) {
    if (Math.max(s.velocity * s.velocity, s.force * s.force) > lt_ * lt_) return false;
    const t = Math.abs(s.target);
    return Math.abs(s.value - s.target) / Math.max(1, t) < 0.002;
  }

  // Angle-aware spring target (shortest arc)
  function springTargetAngle(s, deg) {
    let delta = deg - s.value;
    while (delta > 180)  delta -= 360;
    while (delta < -180) delta += 360;
    s.target = s.value + delta;
  }

  // Normalize angle [0, 360)
  function normAngle(a) { const n = a % 360; return n < 0 ? n + 360 : n; }

  // ═══════════════════════════════════════════════════════════════
  //  BEZIER PATH (Codex wt/Pt/Ft/Z/J system)
  // ═══════════════════════════════════════════════════════════════

  const ARC_CFG = {
    arcFlow: 0.5783555327868779,
    arcSize: 0.2765523188064277,
    boundsMargin: 20,
    candidateCount: 20,
    clickAngleDegrees: -44,
    endpointHandle: 0.15,
    startHandle: 0.4196029503157663,
  };

  function ptDist(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function ptNorm(v) {
    const l = Math.sqrt(v.x * v.x + v.y * v.y);
    return l < 1e-6 ? { x: 1, y: 0 } : { x: v.x / l, y: v.y / l };
  }
  function ptMid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  function ptAdd(a, b) { return { x: a.x + b.x, y: a.y + b.y }; }
  function ptScale(v, s) { return { x: v.x * s, y: v.y * s }; }
  function ptLerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }

  function degToVec(deg) {
    const r = deg * Math.PI / 180;
    return { x: Math.sin(r), y: -Math.cos(r) };
  }

  // Clamp a control-point direction so it stays within bounds
  function clampDir(bounds, pt, dir, dist) {
    // Project dir until hitting bounds with margin
    const m = ARC_CFG.boundsMargin;
    const b = { xMin: m, yMin: m, xMax: bounds.width - m, yMax: bounds.height - m };
    let maxD = dist;
    if (dir.x > 0.001) maxD = Math.min(maxD, (b.xMax - pt.x) / dir.x);
    if (dir.x < -0.001) maxD = Math.min(maxD, (b.xMin - pt.x) / dir.x);
    if (dir.y > 0.001) maxD = Math.min(maxD, (b.yMax - pt.y) / dir.y);
    if (dir.y < -0.001) maxD = Math.min(maxD, (b.yMin - pt.y) / dir.y);
    return Math.max(0, maxD);
  }

  // Build one cubic bezier from start→end with given control arms
  function makeCubicSeg(start, end, cp1, cp2) {
    return { start, cp1, cp2, end };
  }

  // Split cubic bezier into N segments for the path structure Codex uses
  function buildBezierPath(start, end, bounds) {
    const d = ptDist(start, end);
    const dir = ptNorm({ x: end.x - start.x, y: end.y - start.y });
    const clickDir = degToVec(ARC_CFG.clickAngleDegrees);
    const perp = { x: -dir.y, y: dir.x };

    const startHandleDist = clamp(d * ARC_CFG.startHandle, 48, 640);
    const endHandleDist   = clamp(d * ARC_CFG.endpointHandle, 48, 640);

    const cp1 = ptAdd(start, ptScale(clickDir, startHandleDist));
    const cp2 = ptAdd(end,   ptScale({ x: -clickDir.x, y: -clickDir.y }, endHandleDist));

    // Arc offset for a natural curve
    const arcH = clamp(d * ARC_CFG.arcSize, 50, 520);
    const mid  = ptMid(start, end);
    const perpSign = (perp.x * clickDir.x + perp.y * clickDir.y) >= 0 ? 1 : -1;
    const arcPeak  = ptAdd(mid, ptScale(perp, perpSign * arcH));
    const arcFlow  = clamp(d * ARC_CFG.arcFlow, 38, 440);
    const acp1 = ptAdd(start, ptScale(ptNorm({ x: arcPeak.x - start.x, y: arcPeak.y - start.y }), arcFlow));
    const acp2 = ptAdd(end,   ptScale(ptNorm({ x: arcPeak.x - end.x,   y: arcPeak.y - end.y   }), arcFlow));

    // Use arc path for longer distances
    const seg = d > 100 ? makeCubicSeg(start, end, acp1, acp2)
                        : makeCubicSeg(start, end, cp1, cp2);
    return { segments: [seg], start, end };
  }

  // Evaluate path at progress t ∈ [0,1]
  function evalPath(path, t) {
    t = clamp(t, 0, 1);
    const seg = path.segments[0];
    const mt  = 1 - t;
    const point = {
      x: mt*mt*mt*seg.start.x + 3*mt*mt*t*seg.cp1.x + 3*mt*t*t*seg.cp2.x + t*t*t*seg.end.x,
      y: mt*mt*mt*seg.start.y + 3*mt*mt*t*seg.cp1.y + 3*mt*t*t*seg.cp2.y + t*t*t*seg.end.y,
    };
    const tangent = {
      x: 3*(mt*mt*(seg.cp1.x-seg.start.x) + 2*mt*t*(seg.cp2.x-seg.cp1.x) + t*t*(seg.end.x-seg.cp2.x)),
      y: 3*(mt*mt*(seg.cp1.y-seg.start.y) + 2*mt*t*(seg.cp2.y-seg.cp1.y) + t*t*(seg.end.y-seg.cp2.y)),
    };
    return { point, tangent };
  }

  // Angle from tangent vector (Codex J())
  function tangentAngle(tang) {
    if (ptDist({ x: 0, y: 0 }, tang) < 0.001) return normAngle(-44);
    const n = ptNorm(tang);
    return normAngle(Math.atan2(n.y, n.x) * 180 / Math.PI + 90);
  }

  // Bezier path response (Nt/Lt)
  function pathResponse(path) {
    const d = ptDist(path.start, path.end);
    return clamp(d * 0.18, 0.035, 0.12);
  }

  // ═══════════════════════════════════════════════════════════════
  //  CURSOR STATE
  // ═══════════════════════════════════════════════════════════════

  function makeCursorState(pt, visible) {
    const vis = visible ? 1 : 0;
    const rot = normAngle(-44);
    return {
      motion: null,
      point: { ...pt },
      positionXSpring:    makeSpring(pt.x, SP_POS),
      positionYSpring:    makeSpring(pt.y, SP_POS),
      rotation: rot,
      rotationSpring:     makeSpring(rot, SP_ROT),
      scootAxisRotation:  0,
      scootAxisSpring:    makeSpring(0, SP_ROT),
      scootRotationSpring: makeSpring(0, SP_SROT),
      scootStretchSpring:  makeSpring(1, SP_SSTR),
      stretchSpring:       makeSpring(1, SP_STR),
      thinkStartedAt:      null,
      visibilitySpring:    makeSpring(vis, SP_VIS),
    };
  }

  function snapPoint(st, pt) {
    st.point = { ...pt };
    snapSpring(st.positionXSpring, pt.x);
    snapSpring(st.positionYSpring, pt.y);
  }

  function resetScoot(st) {
    snapSpring(st.scootAxisSpring, 0);
    snapSpring(st.scootRotationSpring, 0);
    snapSpring(st.scootStretchSpring, 1);
    st.scootAxisRotation = 0;
  }

  function snapFull(st, pt) {
    st.motion = null;
    snapPoint(st, pt);
    snapSpring(st.rotationSpring, normAngle(-44));
    st.rotation = st.rotationSpring.value;
    resetScoot(st);
    snapSpring(st.stretchSpring, 1);
  }

  // ── scoot setup (fn) ──────────────────────────────────────────
  function setupScoot(st, from, to) {
    const delta = { x: to.x - from.x, y: to.y - from.y };
    const n = ptNorm(delta);
    const len = ptDist(from, to);
    const axisRot = len < 0.001 ? 0
      : Math.atan2(n.y, n.x) * 180 / Math.PI;
    const rotTarget = clamp(n.x * 0.75 + -n.y * 0.62, -1, 1) * en_;
    // Adjust position spring to G config
    st.positionXSpring.response      = SP_POS.response;
    st.positionYSpring.response      = SP_POS.response;
    st.positionXSpring.dampingFraction = SP_POS.dampingFraction;
    st.positionYSpring.dampingFraction = SP_POS.dampingFraction;
    st.positionXSpring.target = to.x;
    st.positionYSpring.target = to.y;
    springTargetAngle(st.rotationSpring, normAngle(-44));
    springTargetAngle(st.scootAxisSpring, axisRot);
    st.motion = {
      mode: "scoot",
      axisRotation: axisRot,
      end: { ...to },
      start: { ...from },
      rotationTarget: rotTarget,
      progressSpring: makeSpring(0, SP_SCO),
    };
    st.motion.progressSpring.target = 1;
  }

  // ── bezier setup (pn) ─────────────────────────────────────────
  function setupBezier(st, to, viewport) {
    st.thinkStartedAt = null;
    const from = { ...st.point };
    const dist_ = ptDist(from, to);
    if (dist_ <= on_) { setupScoot(st, from, to); return; }
    const path = buildBezierPath(from, to, viewport);
    const resp = pathResponse(path);
    st.positionXSpring.response = resp;
    st.positionYSpring.response = resp;
    st.positionXSpring.dampingFraction = SP_POS.dampingFraction * 0.9;
    st.positionYSpring.dampingFraction = SP_POS.dampingFraction * 0.9;
    st.motion = {
      mode: "bezier",
      path,
      progressSpring: makeSpring(0, SP_BEZ),
    };
    st.motion.progressSpring.target = 1;
  }

  // ─── current position+speed (dt) ─────────────────────────────
  function updatePosition(st, dt) {
    const old = { ...st.point };
    springStep(st.positionXSpring, dt);
    springStep(st.positionYSpring, dt);
    springStep(st.rotationSpring, dt);
    springStep(st.scootAxisSpring, dt);
    const newPt = { x: st.positionXSpring.value, y: st.positionYSpring.value };
    const moved = ptDist(old, newPt);
    const speed = moved / Math.max(dt, 1 / 240);
    st.point = newPt;
    st.rotation = st.rotationSpring.value;
    st.scootAxisRotation = st.scootAxisSpring.value;
    return speed;
  }

  // settled check
  function positionSettled(st) {
    return ptDist(st.point, { x: st.positionXSpring.target, y: st.positionYSpring.target }) <= SETTLE_DIST
      && Math.abs(st.positionXSpring.velocity) <= SETTLE_VEL
      && Math.abs(st.positionYSpring.velocity) <= SETTLE_VEL;
  }

  // stretch from speed (An)
  function stretchFromSpeed(speed) {
    return clamp(1 - speed / 5500, 0.65, 1);
  }

  // scootStretch from progress (wn)
  function scootStretchAtProgress(t) {
    // k(1, k(1, ct=0, sin(t*π)), rn=0.15) = lerp(1, lerp(1, 0, sin(t*π)), 0.15)
    const inner = 1 + (0 - 1) * Math.sin(clamp(t, 0, 1) * Math.PI); // = 1 - sin(t*π)
    return 1 + (inner - 1) * rn_;
  }

  // progress along scoot path (Pn)
  function scootProgress(pt, from, to) {
    const d = { x: to.x - from.x, y: to.y - from.y };
    const d2 = d.x * d.x + d.y * d.y;
    if (d2 < 0.001) return 1;
    return clamp(((pt.x - from.x) * d.x + (pt.y - from.y) * d.y) / d2, 0, 1);
  }

  // ═══════════════════════════════════════════════════════════════
  //  THINK WOBBLE ANIMATION (Mn)
  // ═══════════════════════════════════════════════════════════════

  function thinkRotation(st, nowSec) {
    if (st.thinkStartedAt === null) return st.rotation;
    const elapsed = nowSec - st.thinkStartedAt - THINK_DELAY;
    if (elapsed < 0) return st.rotation;
    const rise = Math.min(1, elapsed / THINK_RISE);
    const wave = Math.sin(elapsed / THINK_PERIOD * Math.PI * 2) * rise;
    if (rise >= 1) st.thinkStartedAt = null;
    return st.rotation + wave * THINK_AMP;
  }

  // ═══════════════════════════════════════════════════════════════
  //  FRAME UPDATE
  // ═══════════════════════════════════════════════════════════════

  function frameUpdate(st, dt, nowSec) {
    const m = st.motion;
    let arrived = false;

    if (m === null) {
      // No motion — settle to rest
      st.stretchSpring.target = 1;
      st.scootStretchSpring.target = 1;
      st.scootRotationSpring.target = 0;
    } else if (m.mode === "bezier") {
      st.scootStretchSpring.target = 1;
      st.scootRotationSpring.target = 0;
      springStep(m.progressSpring, dt);
      const t = clamp(m.progressSpring.value, 0, 1);
      const ev = evalPath(m.path, t);
      const ang = tangentAngle(ev.tangent);
      st.positionXSpring.target = ev.point.x;
      st.positionYSpring.target = ev.point.y;
      springTargetAngle(st.rotationSpring, ang);
      springTargetAngle(st.scootAxisSpring, 0);
      const speed = updatePosition(st, dt);
      st.stretchSpring.target = stretchFromSpeed(speed);
      // Arrival check
      if (t >= 0.999 && Math.abs(m.progressSpring.velocity) < 0.01 && positionSettled(st)) {
        const endEv = evalPath(m.path, 1);
        const endAng = tangentAngle(endEv.tangent);
        snapPoint(st, m.path.end);
        snapSpring(st.rotationSpring, endAng);
        st.rotation = endAng;
        snapSpring(st.scootAxisSpring, 0);
        st.scootAxisRotation = 0;
        snapSpring(st.stretchSpring, 1);
        st.motion = null;
        st.thinkStartedAt = nowSec;
        arrived = true;
      }
    } else if (m.mode === "scoot") {
      springStep(m.progressSpring, dt);
      st.positionXSpring.target = m.end.x;
      st.positionYSpring.target = m.end.y;
      springTargetAngle(st.scootAxisSpring, m.axisRotation);
      springTargetAngle(st.rotationSpring, normAngle(-44));
      const prog = scootProgress(st.point, m.start, m.end);
      const wave = Math.sin(Math.min(1, prog) * Math.PI);
      st.stretchSpring.target = 1;
      st.scootStretchSpring.target = scootStretchAtProgress(prog);
      st.scootRotationSpring.target = m.rotationTarget * wave;
      updatePosition(st, dt);
      // Arrival
      if (prog >= 0.999 && Math.abs(m.progressSpring.velocity) < 0.01 && positionSettled(st)) {
        snapPoint(st, m.end);
        snapSpring(st.rotationSpring, normAngle(-44));
        st.rotation = st.rotationSpring.value;
        resetScoot(st);
        snapSpring(st.stretchSpring, 1);
        st.motion = null;
        st.thinkStartedAt = nowSec;
        arrived = true;
      }
    }

    // Step remaining springs
    springStep(st.visibilitySpring, dt);
    springStep(st.stretchSpring, dt);
    springStep(st.scootStretchSpring, dt);
    springStep(st.scootRotationSpring, dt);
    if (st.motion === null) updatePosition(st, dt);

    return arrived;
  }

  function anythingMoving(st) {
    return st.motion !== null
      || st.thinkStartedAt !== null
      || !springSettled(st.positionXSpring)
      || !springSettled(st.positionYSpring)
      || !springSettled(st.rotationSpring)
      || !springSettled(st.visibilitySpring)
      || !springSettled(st.stretchSpring)
      || !springSettled(st.scootStretchSpring)
      || !springSettled(st.scootRotationSpring);
  }

  // ═══════════════════════════════════════════════════════════════
  //  CSS TRANSFORM (exact In() from Codex)
  // ═══════════════════════════════════════════════════════════════

  function R3(n) { return Math.round(n * 1000) / 1000; }
  function lerpV(a, b, t) { return a + (b - a) * t; }

  function computeTransform(st, nowSec) {
    const vis  = clamp(st.visibilitySpring.value, 0, 1);
    const c    = lerpV(Kt, 1, vis);          // scale: 0.4→1
    const blur = lerpV(Xt, 0, vis);          // blur: 5→0
    const u    = clamp(st.scootStretchSpring.value, ct_, 1);
    const rot  = thinkRotation(st, nowSec);
    const scootRot = st.scootRotationSpring.value;
    const stretch  = st.stretchSpring.value;
    const x = st.point.x, y = st.point.y;
    const axisRot = st.scootAxisRotation;

    const parts = [`translate3d(${R3(x - U)}px, ${R3(y - U)}px, 0)`];

    if (Math.abs(axisRot) > 0.001 || Math.abs(u - 1) > 0.001) {
      parts.push(
        `rotate(${R3(axisRot)}deg)`,
        `scale(1, ${R3(u)})`,
        `rotate(${R3(-axisRot)}deg)`
      );
    }
    parts.push(
      `rotate(${R3(normAngle(rot + scootRot))}deg)`,
      `scale(${R3(stretch * c)}, ${R3(c)})`
    );

    return {
      transform: parts.join(" "),
      opacity: R3(vis),
      filter: blur > 0.01 ? `blur(${R3(blur)}px)` : "",
    };
  }

  // ═══════════════════════════════════════════════════════════════
  //  CURSOR DOM
  // ═══════════════════════════════════════════════════════════════

  let cursorEl = null;  // the W×W container div
  let rafId = null;
  let lastTime = null;

  function buildCursorDom() {
    if (cursorEl) return;

    // Outer wrapper (fills page, overflow hidden)
    const layer = document.createElement("div");
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText = "position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483646;";

    // Cursor container: W×W, transform-origin at (U, U)
    cursorEl = document.createElement("div");
    cursorEl.style.cssText = [
      `width:${W}px`, `height:${W}px`,
      "position:absolute", "left:0", "top:0",
      `transform-origin:${U}px ${U}px`,
      "will-change:transform",
    ].join(";");

    // Inner offset div (Ht=12, Wt=-2.5)
    const inner = document.createElement("div");
    inner.style.transform = `translate3d(${Ht}px, ${Wt}px, 0)`;

    // Cursor image
    const img = document.createElement("img");
    img.src = chrome.runtime.getURL("images/cursor.png");
    img.alt = "";
    img.draggable = false;
    img.height = imgH;
    img.width  = imgW_;
    img.style.cssText = `display:block;transform:rotate(${qt}deg) scale(1);transform-origin:0 0;pointer-events:none;user-select:none;-webkit-user-drag:none;filter:drop-shadow(0 2px 6px rgba(0,0,0,.4));`;

    inner.appendChild(img);
    cursorEl.appendChild(inner);
    layer.appendChild(cursorEl);
    document.body.appendChild(layer);
  }

  function renderCursor(st, nowSec) {
    buildCursorDom();
    const css = computeTransform(st, nowSec);
    cursorEl.style.transform = css.transform;
    cursorEl.style.opacity   = css.opacity;
    cursorEl.style.filter    = css.filter;
  }

  // ═══════════════════════════════════════════════════════════════
  //  RAF LOOP
  // ═══════════════════════════════════════════════════════════════

  let cursorSt = null;
  let onArrivedCb = null;  // called when cursor arrives (for moveSequence tracking)

  function startRaf() {
    if (rafId !== null) return;
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function tick(now) {
    rafId = null;
    const dt = Math.min((now - lastTime) / 1000, L * 4);
    lastTime = now;
    if (!cursorSt) return;
    const nowSec = now / 1000;
    const arrived = frameUpdate(cursorSt, dt, nowSec);
    renderCursor(cursorSt, nowSec);
    if (arrived && onArrivedCb) onArrivedCb();
    if (anythingMoving(cursorSt)) {
      rafId = requestAnimationFrame(tick);
      lastTime = now;
    }
  }

  function getViewport() {
    return {
      width:  window.visualViewport?.width  ?? window.innerWidth,
      height: window.visualViewport?.height ?? window.innerHeight,
    };
  }

  // ═══════════════════════════════════════════════════════════════
  //  STATE API
  // ═══════════════════════════════════════════════════════════════

  // Full setState compatible with Codex protocol
  // state = { cursor: {x,y,visible,animateMovement?,moveSequence?}, isVisible, sessionId, turnId, turnKey? }
  let overlayState = { cursor: null, isVisible: false, sessionId: null, turnId: null };

  function applyOverlayState(raw) {
    if (!raw || typeof raw !== "object") return;
    const sessionId = typeof raw.sessionId === "string" ? raw.sessionId : null;
    const turnId    = typeof raw.turnId    === "string" ? raw.turnId    : null;
    const isVisible = raw.isVisible === true && sessionId !== null;
    const cursor    = parseCursor(raw.cursor);
    overlayState = { cursor, isVisible, sessionId, turnId };
    pushState();
  }

  function parseCursor(c) {
    if (!c || typeof c !== "object") return null;
    if (typeof c.visible !== "boolean" || typeof c.x !== "number" || typeof c.y !== "number") return null;
    if (!isFinite(c.x) || !isFinite(c.y)) return null;
    return {
      visible: c.visible,
      x: c.x, y: c.y,
      animateMovement: typeof c.animateMovement === "boolean" ? c.animateMovement : true,
      moveSequence: Number.isInteger(c.moveSequence) ? c.moveSequence : null,
    };
  }

  function pushState() {
    if (!IS_TOP) return;
    const { cursor, isVisible } = overlayState;
    const vis = isVisible && cursor !== null && cursor.visible !== false;
    const vp  = getViewport();
    const tx  = clamp(cursor?.x ?? Math.round(vp.width * 0.5),  0, vp.width);
    const ty  = clamp(cursor?.y ?? Math.round(vp.height * 0.5), 0, vp.height);
    const target = { x: tx, y: ty };

    if (!cursorSt) {
      cursorSt = makeCursorState(target, vis);
    }
    cursorSt.visibilitySpring.target = vis ? 1 : 0;

    if (cursor === null) { startRaf(); return; }

    const animate = cursor.animateMovement !== false;
    const d = ptDist(cursorSt.point, target);

    if (!animate || d < 0.5) {
      snapFull(cursorSt, target);
    } else {
      setupBezier(cursorSt, target, vp);
    }
    startRaf();
  }

  // ═══════════════════════════════════════════════════════════════
  //  CLICK RIPPLE + HIGHLIGHT
  // ═══════════════════════════════════════════════════════════════

  function ensureStyles() {
    if (document.getElementById("dk-css")) return;
    const s = document.createElement("style");
    s.id = "dk-css";
    s.textContent = `
      @keyframes dkRipple { 0%{width:0;height:0;opacity:.8} 100%{width:48px;height:48px;opacity:0} }
      @keyframes dkHlFade { 0%,70%{opacity:1} 100%{opacity:0} }
      @keyframes dkBadgeIn  { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
      @keyframes dkBadgeOut { from{opacity:1;transform:translateY(0)} to{opacity:0;transform:translateY(6px)} }
      #dk-badge {
        position: fixed;
        bottom: 16px;
        right: 16px;
        z-index: 2147483646;
        display: flex;
        align-items: center;
        gap: 6px;
        background: #18181b;
        color: #fff;
        font: 600 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        padding: 5px 10px 5px 8px;
        border-radius: 20px;
        pointer-events: none;
        box-shadow: 0 2px 12px rgba(0,0,0,.35);
        letter-spacing: .01em;
        animation: dkBadgeIn .2s ease-out forwards;
        opacity: 0;
      }
      #dk-badge.hiding {
        animation: dkBadgeOut .2s ease-in forwards;
      }
      #dk-badge-dot {
        width: 6px; height: 6px;
        border-radius: 50%;
        background: #6366f1;
        box-shadow: 0 0 0 2px rgba(99,102,241,.35);
        flex-shrink: 0;
      }
    `;
    document.head.appendChild(s);
  }

  // ── Badge ──────────────────────────────────────────────────────
  let badgeEl = null;
  let badgeHideTimer = null;

  function showBadge() {
    ensureStyles();
    if (!badgeEl) {
      badgeEl = document.createElement("div");
      badgeEl.id = "dk-badge";
      badgeEl.innerHTML = '<div id="dk-badge-dot"></div>DK';
      document.body.appendChild(badgeEl);
    }
    clearTimeout(badgeHideTimer);
    badgeEl.classList.remove("hiding");
    badgeEl.style.display = "flex";
  }

  function hideBadge(delayMs = 1200) {
    if (!badgeEl) return;
    clearTimeout(badgeHideTimer);
    badgeHideTimer = setTimeout(() => {
      if (!badgeEl) return;
      badgeEl.classList.add("hiding");
      setTimeout(() => {
        badgeEl?.remove();
        badgeEl = null;
      }, 220);
    }, delayMs);
  }

  function showClickRipple(x, y) {
    ensureStyles();
    const d = document.createElement("div");
    d.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:0;height:0;border:2px solid rgba(99,102,241,.75);border-radius:50%;pointer-events:none;z-index:2147483645;transform:translate(-50%,-50%);animation:dkRipple .45s ease-out forwards;`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 500);
  }

  function highlightElement(selector, ms = 1500) {
    document.getElementById("dk-hl-box")?.remove();
    const el = selector ? document.querySelector(selector) : null;
    if (!el) return;
    ensureStyles();
    const r = el.getBoundingClientRect();
    const b = document.createElement("div");
    b.id = "dk-hl-box";
    b.style.cssText = `position:fixed;left:${r.left-3}px;top:${r.top-3}px;width:${r.width+6}px;height:${r.height+6}px;border:2px solid rgba(99,102,241,.9);border-radius:4px;pointer-events:none;z-index:2147483644;background:rgba(99,102,241,.07);box-shadow:0 0 0 4px rgba(99,102,241,.15),0 4px 16px rgba(99,102,241,.2);animation:dkHlFade ${ms}ms ease-out forwards;`;
    document.body.appendChild(b);
    setTimeout(() => b.remove(), ms + 50);
  }

  // ═══════════════════════════════════════════════════════════════
  //  MESSAGE LISTENER
  // ═══════════════════════════════════════════════════════════════

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    // ── Codex protocol ──────────────────────────────────────────
    if (msg.type === "AGENT_CURSOR_STATE") {
      applyOverlayState(msg.state);
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === "GET_AGENT_CURSOR_STATE") {
      sendResponse({ ok: true, state: overlayState });
      return;
    }
    if (msg.type === "CONTENT_PING") {
      sendResponse({ ok: true });
      return;
    }

    // ── Simplified bridge API ────────────────────────────────────
    if (msg.type === "dk_cursor_move") {
      showBadge();
      applyOverlayState({
        cursor: { x: msg.x, y: msg.y, visible: true, animateMovement: msg.animate !== false },
        isVisible: true,
        sessionId: "dk",
        turnId: String(Date.now()),
      });
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === "dk_cursor_show") {
      showBadge();
      applyOverlayState({
        cursor: { x: msg.x ?? 100, y: msg.y ?? 100, visible: true, animateMovement: false },
        isVisible: true,
        sessionId: "dk",
        turnId: String(Date.now()),
      });
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === "dk_cursor_hide") {
      hideBadge(400);
      applyOverlayState({ cursor: null, isVisible: false, sessionId: null, turnId: null });
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === "dk_click_effect") {
      showBadge();
      showClickRipple(msg.x, msg.y);
      if (cursorSt) { snapSpring(cursorSt.stretchSpring, 0.7); startRaf(); }
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === "dk_highlight") {
      highlightElement(msg.selector, msg.duration);
      sendResponse({ ok: true });
      return;
    }

    // ── Mouse hold / drag ────────────────────────────────────────
    if (msg.type === "dk_mouse_hold") {
      const el = document.elementFromPoint(msg.x, msg.y);
      const target = el ?? document.body;
      const opts = { bubbles: true, cancelable: true, clientX: msg.x, clientY: msg.y };
      target.dispatchEvent(new MouseEvent("mousedown", opts));
      setTimeout(() => {
        target.dispatchEvent(new MouseEvent("mouseup", opts));
        target.dispatchEvent(new MouseEvent("click",   opts));
      }, msg.holdMs ?? 1000);
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "dk_drag") {
      const steps = msg.steps ?? 10;
      const dx = (msg.toX - msg.fromX) / steps;
      const dy = (msg.toY - msg.fromY) / steps;
      const startEl = document.elementFromPoint(msg.fromX, msg.fromY) ?? document.body;
      startEl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: msg.fromX, clientY: msg.fromY }));
      let step = 0;
      function moveStep() {
        if (step >= steps) {
          const endEl = document.elementFromPoint(msg.toX, msg.toY) ?? document.body;
          endEl.dispatchEvent(new MouseEvent("mouseup",  { bubbles: true, cancelable: true, clientX: msg.toX, clientY: msg.toY }));
          endEl.dispatchEvent(new MouseEvent("click",    { bubbles: true, cancelable: true, clientX: msg.toX, clientY: msg.toY }));
          sendResponse({ ok: true });
          return;
        }
        const cx = msg.fromX + dx * step;
        const cy = msg.fromY + dy * step;
        const curEl = document.elementFromPoint(cx, cy) ?? document.body;
        curEl.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
        step++;
        setTimeout(moveStep, 30);
      }
      moveStep();
      return true;
    }

    // ── File upload (DataTransfer trick) ─────────────────────────
    if (msg.type === "dk_file_upload") {
      (async () => {
        const input = document.querySelector(msg.selector ?? "input[type='file']");
        if (!input) { sendResponse({ ok: false, reason: "input not found" }); return; }
        try {
          const dt = new DataTransfer();
          for (const f of (msg.fileData ?? [])) {
            const bytes = Uint8Array.from(atob(f.base64), c => c.charCodeAt(0));
            const blob = new Blob([bytes], { type: f.type ?? "application/octet-stream" });
            dt.items.add(new File([blob], f.name ?? "file", { type: f.type ?? "application/octet-stream" }));
          }
          Object.defineProperty(input, "files", { value: dt.files, writable: false });
          input.dispatchEvent(new Event("change", { bubbles: true }));
          input.dispatchEvent(new Event("input",  { bubbles: true }));
          sendResponse({ ok: true, count: dt.files.length });
        } catch (e) {
          sendResponse({ ok: false, reason: e.message });
        }
      })();
      return true;
    }
  });

  // Request initial state on mount
  if (IS_TOP) {
    chrome.runtime.sendMessage({ type: "GET_AGENT_CURSOR_STATE" })
      .then(r => { if (r?.ok) applyOverlayState(r.state); })
      .catch(() => {});
  }

  // Re-push on viewport resize
  window.addEventListener("resize", pushState);
  window.visualViewport?.addEventListener("resize", pushState);

})();

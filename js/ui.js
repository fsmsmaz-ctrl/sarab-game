// Arabic UI: menu, settings, modals, HUD (minimap, speedometer, zone, clock, prompts), big map with GPS routing.
import { coastDist, regionMasks, biomeWeights, HALF, N, RES, DOWNTOWN, OASIS, oasisRadius } from './world/worldgen.js';
import { isTouch, isIOS } from './controls.js';

const KEY = 'sarab.settings.v1';
export function loadSettings() {
  const d = { vol: 0.8, sens: 1, fov: 65, inv: false, fps: isIOS, quality: isIOS ? 1 : 2, light: 'auto', char: 'michelle', ver: 2 };
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); if (s.ver !== 2) { delete s.quality; } Object.assign(d, s, { ver: 2 }); } catch (e) { /* private mode */ }
  return d; // الإصدار ٢: الجودة الافتراضية صارت «عالية» للحاسوب والهاتف، فلا يبقى اختيار قديم منخفض مثبّتًا
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }

const $ = id => document.getElementById(id);
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class UI {
  constructor(settings) {
    this.s = settings; this.onSettings = () => {}; this.onStart = () => {};
    this.modalStack = [];
    // character + quality pickers
    const chars = [...document.querySelectorAll('#chars .char')];
    const selChar = c => { chars.forEach(b => b.classList.toggle('sel', b.dataset.c === c)); this.s.char = c; saveSettings(this.s); };
    chars.forEach(b => b.addEventListener('click', () => selChar(b.dataset.c))); selChar(this.s.char);
    // الهاتف قليل الذاكرة وحده لا يعرض «فائقة 4K» (٣٨٤٠ بكسلًا تحتاج ذاكرة كبيرة)
    if (isTouch && (isIOS || (!!navigator.deviceMemory && navigator.deviceMemory <= 3))) { document.querySelector('#qualitySeg [data-q="3"]')?.remove(); if (this.s.quality > 2) this.s.quality = 2; }
    const qs = [...document.querySelectorAll('#qualitySeg button')];
    const selQ = q => { qs.forEach(b => b.classList.toggle('sel', +b.dataset.q === q)); this.s.quality = q; saveSettings(this.s); };
    qs.forEach(b => b.addEventListener('click', () => selQ(+b.dataset.q))); selQ(this.s.quality);
    this.s.light = 'auto'; // الوضع الخفيف حُذف: اللعبة ثابتة على وضع واحد يحدده الجهاز
    // modals
    document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => this.openModal(b.dataset.open)));
    document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => this.closeModal()));
    // Esc or a click on the dimmed backdrop closes the top window (the pause menu itself is not on the stack)
    addEventListener('keydown', e => { if (e.code === 'Escape' && this.modalStack.length) { e.preventDefault(); e.stopImmediatePropagation(); this.closeModal(); } }, true);
    document.querySelectorAll('.modal').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m && this.modalStack[this.modalStack.length - 1] === m.id) this.closeModal(); }));
    // settings controls
    const bind = (id, out, key, fmt) => {
      const el = $(id), o = $(out);
      el.value = this.s[key]; if (o) o.textContent = fmt(this.s[key]);
      el.addEventListener('input', () => { this.s[key] = +el.value; if (o) o.textContent = fmt(this.s[key]); saveSettings(this.s); this.onSettings(this.s); });
    };
    bind('sVol', 'oVol', 'vol', v => Math.round(v * 100) + '٪');
    bind('sSens', 'oSens', 'sens', v => v.toFixed(2));
    bind('sFov', 'oFov', 'fov', v => v + '°');
    for (const [id, key] of [['sInv', 'inv'], ['sFps', 'fps']]) { const el = $(id); el.checked = !!this.s[key]; el.addEventListener('change', () => { this.s[key] = el.checked; saveSettings(this.s); this.onSettings(this.s); }); }
    $('startBtn').addEventListener('click', () => {
      if ($('startBtn').disabled) return;
      if (isTouch) { // الهاتف: ملء الشاشة بالعرض إن سمحت الصفحة (داخل بعض الإطارات لا يُسمح)
        try { const r = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen({ navigationUI: 'hide' });
          if (r && r.then) r.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {}); } catch (e) { /* not allowed */ }
      }
      this.onStart();
    });
    if (isTouch) {
      const n = $('mobileNote'); n.classList.remove('hidden');
      // الآيفون لا يسمح للصفحة بملء الشاشة: نرشد اللاعب إلى «إضافة إلى الشاشة الرئيسية» ليختفي شريط المتصفح
      if (!document.documentElement.requestFullscreen) n.textContent = 'للعب بملء الشاشة: اضغط «مشاركة» ثم «إضافة إلى الشاشة الرئيسية» وافتح اللعبة منها. وأدر الهاتف بالعرض.';
      if (isIOS) n.textContent = 'الجودة: «منخفضة» أعلى إطارات وأبسط صورة · «متوسطة» الأفضل توازنًا (موصى بها) · «عالية» أوضح صورة وإطارات أقل. أدر الشاشة بالعرض، وفعّل «إظهار عدد الإطارات» من الإعدادات لقياس الأداء.';
      n.addEventListener('pointerdown', () => n.classList.add('hidden'));
    }
    this.toastT = 0; this.zoneName = ''; this.miniCtx = $('minimap').getContext('2d');
  }
  openModal(id) { const m = $(id); if (!m) return; m.classList.remove('hidden'); this.modalStack.push(id); }
  closeModal() { const id = this.modalStack.pop(); if (id === 'tintShop' && this.tintClose) { this.tintClose(); return; } if (id) $(id).classList.add('hidden'); }
  // window-tint workshop: cur = film per window [windscreen, rear, left front, right front, left rear, right rear]
  openTint(cur, preview, done) {
    const LV = [0.35, 0.55, 0.75, 0.93], orig = cur.slice(), sel = cur.map(v => v > 0.01);
    let lvl = Math.max(...cur); lvl = lvl > 0.01 ? LV.reduce((a, b) => Math.abs(b - lvl) < Math.abs(a - lvl) ? b : a) : 0.55;
    const wins = [...document.querySelectorAll('#tintShop [data-w]')], lv = [...document.querySelectorAll('#tintLevel button')];
    const vals = () => sel.map(b => b ? lvl : 0);
    const draw = () => { wins.forEach(b => b.classList.toggle('sel', sel[+b.dataset.w])); lv.forEach(b => b.classList.toggle('sel', +b.dataset.l === lvl)); preview(vals()); };
    wins.forEach(b => { b.onclick = () => { const i = +b.dataset.w; sel[i] = !sel[i]; draw(); }; });
    lv.forEach(b => { b.onclick = () => { lvl = +b.dataset.l; draw(); }; });
    $('tintAll').onclick = () => { sel.fill(true); draw(); };
    $('tintSides').onclick = () => { [false, true, true, true, true, true].forEach((v, i) => { sel[i] = v; }); draw(); };
    $('tintNone').onclick = () => { sel.fill(false); draw(); };
    let closed = false;
    const close = ok => { if (closed) return; closed = true; this.tintClose = null; $('tintShop').classList.add('hidden'); this.modalStack = this.modalStack.filter(x => x !== 'tintShop'); done(ok ? vals() : orig, ok); };
    $('tintApply').onclick = () => close(true); $('tintCancel').onclick = () => close(false);
    this.tintClose = () => close(false);
    draw(); this.openModal('tintShop');
  }
  get modalOpen() { return this.modalStack.length > 0; }
  progress(p, got, total) {
    $('loadBar').style.width = (p * 100).toFixed(1) + '%';
    $('loadTxt').textContent = `جاري تحميل الخامات والنماذج والأصوات… ${Math.round(p * 100)}٪ (${(got / 1048576).toFixed(1)} من ${(total / 1048576).toFixed(1)} ميغابايت)`;
  }
  ready() { const b = $('startBtn'); b.disabled = false; b.textContent = 'ابدأ اللعب'; $('loadBar').style.width = '100%'; $('loadTxt').textContent = 'اكتمل التحميل. اختر شخصيتك وابدأ.'; }
  error(msg) { $('loadTxt').textContent = msg; $('loadTxt').style.color = '#ff9c8a'; }
  showBuild(t) { try { localStorage.setItem('sarab.step', t); } catch (_) { /* ignore */ } $('menu').classList.add('hidden'); $('mobileNote').classList.add('hidden'); $('build').classList.remove('hidden'); $('buildTxt').textContent = t; }
  hideBuild() { $('build').classList.add('hidden'); }
  clickToPlay(on) { $('clickPlay').classList.toggle('hidden', !on); }
  showHud(on) { $('hud').classList.toggle('hidden', !on); }
  showPause(on) { $('pause').classList.toggle('hidden', !on); if (!on) while (this.modalStack.length) this.closeModal(); }
  toast(text, ms = 2600) { const t = $('toast'); t.textContent = text; t.classList.remove('hidden'); t.style.opacity = 1; this.toastT = ms / 1000; }
  prompt(text) { const p = $('prompt'); if (!text) { p.classList.add('hidden'); return; } if (p.textContent !== text) p.textContent = text; p.classList.remove('hidden'); }
  tick(dt) { if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) { $('toast').style.opacity = 0; setTimeout(() => { if (this.toastT <= 0) $('toast').classList.add('hidden'); }, 400); } } }
  setZone(z) { if (z === this.zoneName) return; this.zoneName = z; $('zone').textContent = z; this.toast(z, 2200); }
  setClock(h) { const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60); $('clock').textContent = `الساعة ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; }
  speedo(car) {
    const el = $('speedo');
    if (!car) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const v = car.veh; $('spdNum').textContent = Math.round(Math.abs(v.speed) * 3.6);
    $('gear').textContent = !v.engineOn ? 'P' : v.gear < 0 ? 'R' : Math.abs(v.speed) < 0.5 && Math.abs(v.input.throttle) < 0.05 ? 'N' : String(v.gear + 1);
    $('rpmBar').firstElementChild.style.width = Math.min(100, v.rpm / 70) + '%';
    // نوع السطح ونوع الدفع وحالة الإطارات، وشريط الغرز
    const four = ((car.veh.eff || car.spec).offroad || 0) >= 0.9, soft = v.surf && v.surf.rr > 0.02;
    // السيارة ذات الأنظمة يظهر نظامها بعد السطح، فلا نكرره هنا
    const gear = v.deflated ? 'إطارات منفّسة' : !soft || car.spec.modes ? '' : four ? 'دبل ثقيل' : 'دفع ثنائي';
    let text = v.surf ? v.surf.label + (gear ? ' · ' + gear : '') : '';
    const mt = car.spec.modes ? (v.mode === 'sport' ? 'سبورت · دفع خلفي' : v.mode === 'light' ? 'دبل خفيف' : 'دبل ثقيل أوفرود · ' + ({ awd: 'أمامي وخلفي', fwd: 'دفع أمامي', rwd: 'دفع خلفي' }[v.dt || 'awd'])) + ' (V)' : '';
    if (mt) text = (text ? text + ' · ' : '') + mt;
    if ($('terr').textContent !== text) $('terr').textContent = text;
    $('sinkBar').classList.toggle('hidden', !(v.sink > 0.08));
    $('sinkBar').querySelector('i').style.width = Math.round(v.sink * 100) + '%';
  }
  fps(on, v) { const e = $('fps'); e.classList.toggle('hidden', !on); if (on) e.textContent = v; }

  // ---------- maps ----------
  initMap(world, city, net, places, villages = []) {
    this.net = net; this.places = places;
    // القرى تُسمّى على الخريطة الكبيرة دون أن تُضاف إلى أزرار الانتقال
    this.villages = villages.map(p => ({ name: 'قرية', x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2 }));
    const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
    const ctx = c.getContext('2d'), img = ctx.createImageData(S, S), H = world.height;
    const col = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const h = H[j * N + i], x = -HALF + i * RES, z = -HALF + j * RES, o = (j * S + i) * 4;
      let rgb;
      if (h < 0) { rgb = col([86, 176, 196], [14, 52, 86], Math.min(1, -h / 26)); }
      else {
        const w = biomeWeights(x, z, h);
        rgb = [0, 0, 0]; const pal = [[118, 138, 84], [176, 154, 112], [226, 207, 160], [212, 148, 92]];
        const sw = w[0] + w[1] + w[2] + w[3] || 1;
        for (let k = 0; k < 4; k++) for (let q = 0; q < 3; q++) rgb[q] += pal[k][q] * w[k] / sw;
        const hx = H[j * N + Math.min(N - 1, i + 1)] - H[j * N + Math.max(0, i - 1)], hz = H[Math.min(N - 1, j + 1) * N + i] - H[Math.max(0, j - 1) * N + i];
        const slope = Math.hypot(hx, hz) / (2 * RES);
        if (slope > 0.45 && w[3] / sw < 0.5) rgb = col(rgb, [128, 112, 98], sm(0.45, 0.9, slope)); // لا صخر في الرمل
        const shade = Math.min(1.35, Math.max(0.55, 1 + (-hx - hz) * 0.045));
        rgb = rgb.map(v => v * shade);
      }
      img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const u = x => (x + HALF) / RES;
    ctx.fillStyle = 'rgba(214, 208, 196, 0.9)';
    for (const b of city.blocks) ctx.fillRect(u(b.x0), u(b.z0), (b.x1 - b.x0) / RES, (b.z1 - b.z0) / RES);
    // بحيرة الواحة
    const land = ctx.fillStyle; ctx.fillStyle = '#3f93ad'; ctx.beginPath();
    for (let a = 0; a < 6.29; a += 0.2) ctx.lineTo(u(OASIS.x + Math.cos(a) * oasisRadius(a)), u(OASIS.z + Math.sin(a) * oasisRadius(a)));
    ctx.fill(); ctx.fillStyle = land;
    // ساحات القرى بحدّ داكن لتبرز على العشب والرمل
    ctx.strokeStyle = 'rgba(70, 52, 34, 0.9)'; ctx.lineWidth = 1.5;
    for (const p of villages) { const a = [u(p.x0), u(p.z0), (p.x1 - p.x0) / RES, (p.z1 - p.z0) / RES]; ctx.fillRect(...a); ctx.strokeRect(...a); }
    ctx.fillStyle = 'rgba(150, 142, 130, 0.95)';
    // الخريطة بعد حذف المباني القديمة: لا تُرسم بصمات المباني المستبدلة، وتُرسم بدلها بصمات المباني الجديدة (مصادمها) والقلعة
    const solid = (city.colliders || []).filter(c => c.x1 - c.x0 > 4 && c.z1 - c.z0 > 4 && (c.y1 ?? 0) > 6).map(c => ({ tiers: [c] }));
    const fortB = city.blocks.find(k => k.fort);
    if (fortB) solid.push({ tiers: [{ x0: fortB.fort.x - 37, x1: fortB.fort.x + 37, z0: fortB.fort.z - 37, z1: fortB.fort.z + 37 }] });
    for (const bd of [...city.buildings.filter(o => !o.replaced), ...solid, ...(city.houses || []).map(h => ({ tiers: [h] }))]) { const t = bd.tiers[0]; ctx.fillRect(u(t.x0), u(t.z0), (t.x1 - t.x0) / RES, (t.z1 - t.z0) / RES); }
    const order = ['mountain', 'street', 'connector', 'highway'];
    for (const pass of [0, 1]) for (const type of order) for (const e of net.edges) {
      if (e.type !== type) continue;
      ctx.beginPath(); e.pts.forEach((p, k) => k ? ctx.lineTo(u(p.x), u(p.z)) : ctx.moveTo(u(p.x), u(p.z)));
      const w = type === 'highway' ? 4.6 : type === 'connector' ? 3.6 : type === 'street' ? 3 : 2.6;
      ctx.lineWidth = pass ? w : w + 1.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = pass ? (type === 'highway' ? '#f2c46b' : type === 'mountain' ? '#efe3c8' : '#fbfaf6') : 'rgba(40,34,28,0.55)';
      ctx.stroke();
    }
    this.mapCanvas = c;
    // big map
    const bm = $('bigmapCanvas');
    bm.addEventListener('click', e => { const r = bm.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width * S, py = (e.clientY - r.top) / r.height * S; this.onWaypoint && this.onWaypoint(px * RES - HALF, py * RES - HALF); });
    // على اللمس الضغط المطوّل لا يُلغي الوجهة التي حُدِّدت للتو (يوجد زر «إلغاء الوجهة»)
    bm.addEventListener('contextmenu', e => { e.preventDefault(); if (!isTouch) this.onWaypoint && this.onWaypoint(null); });
    // routing graph
    this.adj = net.nodes.map(() => []);
    for (const e of net.edges) { let L = 0; for (let k = 1; k < e.pts.length; k++) L += Math.hypot(e.pts[k].x - e.pts[k - 1].x, e.pts[k].z - e.pts[k - 1].z); this.adj[e.a].push({ to: e.b, e, L, rev: false }); this.adj[e.b].push({ to: e.a, e, L, rev: true }); }
  }
  // أقرب نقطة على أي طريق: الحافة وموضعها فيها
  nearestRoad(x, z) {
    let best = null, bd = 1e18;
    for (const e of this.net.edges) for (let k = 1; k < e.pts.length; k++) {
      const p = e.pts[k - 1], q = e.pts[k], dx = q.x - p.x, dz = q.z - p.z;
      const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1)));
      const px = p.x + dx * t, pz = p.z + dz * t, d = (x - px) ** 2 + (z - pz) ** 2;
      if (d < bd) { bd = d; best = { e, k, x: px, z: pz }; }
    }
    if (!best) return null;
    const E = best.e.pts, len = (i, j) => { let L = 0; for (let k = i + 1; k <= j; k++) L += Math.hypot(E[k].x - E[k - 1].x, E[k].z - E[k - 1].z); return L; };
    best.toA = len(0, best.k - 1) + Math.hypot(best.x - E[best.k - 1].x, best.z - E[best.k - 1].z);
    best.toB = len(best.k, E.length - 1) + Math.hypot(E[best.k].x - best.x, E[best.k].z - best.z);
    return best;
  }
  // المسار يبدأ من أقرب نقطة على الطريق وينتهي عند أقربها إلى الوجهة (كان يمر إلى أقرب تقاطع ثم يعود أدراجه)
  route(fx, fz, tx, tz) {
    const nodes = this.net.nodes, S = this.nearestRoad(fx, fz), G = this.nearestRoad(tx, tz);
    if (!S || !G) return null;
    const on = r => ({ x: r.x, z: r.z });
    const gs = new Float64Array(nodes.length).fill(Infinity), prev = new Array(nodes.length).fill(null), done = new Uint8Array(nodes.length);
    gs[S.e.a] = S.toA; gs[S.e.b] = Math.min(gs[S.e.b], S.toB);
    const open = [S.e.a, S.e.b];
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (gs[open[k]] < gs[open[bi]]) bi = k;
      const cur = open.splice(bi, 1)[0]; if (done[cur]) continue; done[cur] = 1;
      for (const a of this.adj[cur]) { const ng = gs[cur] + a.L; if (ng < gs[a.to]) { gs[a.to] = ng; prev[a.to] = { from: cur, a }; open.push(a.to); } }
    }
    const viaA = gs[G.e.a] + G.toA, viaB = gs[G.e.b] + G.toB;
    // على الحافة نفسها: قطعة مباشرة بين النقطتين
    if (S.e === G.e && Math.abs(S.toA - G.toA) <= Math.min(viaA, viaB)) {
      const mid = S.k <= G.k ? S.e.pts.slice(S.k, G.k) : S.e.pts.slice(G.k, S.k).reverse();
      return [{ x: fx, z: fz }, on(S), ...mid, on(G), { x: tx, z: tz }];
    }
    const end = viaA <= viaB ? G.e.a : G.e.b;
    if (!isFinite(gs[end])) return null;
    const segs = []; let c = end; while (prev[c]) { segs.push(prev[c].a); c = prev[c].from; }
    segs.reverse();
    const pts = [{ x: fx, z: fz }, on(S)];
    pts.push(...(c === S.e.a ? S.e.pts.slice(0, S.k).reverse() : S.e.pts.slice(S.k)));
    for (const a of segs) { const p = a.rev ? [...a.e.pts].reverse() : a.e.pts; for (const q of p) pts.push(q); }
    pts.push(...(end === G.e.a ? G.e.pts.slice(0, G.k) : G.e.pts.slice(G.k).reverse()));
    pts.push(on(G), { x: tx, z: tz });
    return pts;
  }
  drawMinimap(px, pz, heading, camYaw, speed, route, wp) {
    const ctx = this.miniCtx, W = ctx.canvas.width, R = W / 2;
    const radiusM = 150 + Math.min(200, Math.abs(speed) * 5), scale = R / radiusM; // px per metre
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#163a54'; ctx.fillRect(0, 0, W, W);
    ctx.save(); ctx.translate(R, R); ctx.rotate(camYaw - Math.PI); ctx.scale(scale * RES, scale * RES); ctx.translate(-(px + HALF) / RES, -(pz + HALF) / RES);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(this.mapCanvas, 0, 0);
    if (route) { ctx.beginPath(); route.forEach((p, k) => { const x = (p.x + HALF) / RES, y = (p.z + HALF) / RES; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.strokeStyle = '#b44dff'; ctx.lineWidth = 7 / (scale * RES); ctx.lineJoin = 'round'; ctx.stroke(); }
    ctx.restore();
    if (wp) { // waypoint marker, clamped to the rim
      const dx = wp.x - px, dz = wp.z - pz, f = [Math.sin(camYaw), Math.cos(camYaw)], r = [-Math.cos(camYaw), Math.sin(camYaw)];
      let sx = (dx * r[0] + dz * r[1]) * scale, sy = -(dx * f[0] + dz * f[1]) * scale; const l = Math.hypot(sx, sy); if (l > R - 16) { sx *= (R - 16) / l; sy *= (R - 16) / l; }
      ctx.beginPath(); ctx.arc(R + sx, R + sy, 11, 0, 7); ctx.fillStyle = '#b44dff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    ctx.save(); ctx.translate(R, R); ctx.rotate(camYaw - heading);
    ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(12, 13); ctx.lineTo(0, 6); ctx.lineTo(-12, 13); ctx.closePath(); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#1b1b1b'; ctx.stroke();
    ctx.restore();
    const nx = R + (R - 22) * -Math.sin(camYaw), ny = R + (R - 22) * Math.cos(camYaw);
    ctx.beginPath(); ctx.arc(nx, ny, 15, 0, 7); ctx.fillStyle = 'rgba(20,20,20,0.75)'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 18px Tahoma, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('ش', nx, ny + 1);
  }
  showBigMap(on) { $('bigmap').classList.toggle('hidden', !on); }
  drawBigMap(px, pz, heading, route, wp) {
    const c = $('bigmapCanvas'), ctx = c.getContext('2d'), S = c.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.mapCanvas, 0, 0, S, S);
    const u = x => (x + HALF) / RES * S / 1024;
    if (route) { ctx.beginPath(); route.forEach((p, k) => k ? ctx.lineTo(u(p.x), u(p.z)) : ctx.moveTo(u(p.x), u(p.z))); ctx.strokeStyle = '#b44dff'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke(); }
    // place labels: each on a dark pill, at the first spot (above / below / beside its dot) that hits no other label,
    // no other dot and not the player arrow
    ctx.font = 'bold 19px Tahoma, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const taken = [{ x0: u(px) - 20, y0: u(pz) - 20, x1: u(px) + 20, y1: u(pz) + 20 }];
    const named = [...this.places, ...this.villages];
    for (const p of named) taken.push({ x0: u(p.x) - 7, y0: u(p.z) - 7, x1: u(p.x) + 7, y1: u(p.z) + 7 });
    const hit = r => taken.some(t => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0);
    for (const p of named) {
      const x = u(p.x), y = u(p.z), w = ctx.measureText(p.name).width + 18, h = 28;
      const cands = [[0, -24], [0, 24], [w / 2 + 12, 0], [-w / 2 - 12, 0], [0, -54], [0, 54], [w / 2 + 12, -30], [-w / 2 - 12, 30]];
      if (p.below) cands.unshift(cands.splice(1, 1)[0]);
      let box = null;
      for (const [dx, dy] of cands) { const r = { x0: x + dx - w / 2, y0: y + dy - h / 2, x1: x + dx + w / 2, y1: y + dy + h / 2 }; if (!hit(r)) { box = r; break; } }
      if (!box) box = { x0: x - w / 2, y0: y - 24 - h / 2, x1: x + w / 2, y1: y - 24 + h / 2 };
      taken.push(box);
      ctx.fillStyle = 'rgba(14,16,20,0.78)'; ctx.beginPath(); ctx.roundRect(box.x0, box.y0, w, h, 9); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(p.name, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2 + 1);
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fillStyle = '#ffd36a'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#1a1a1a'; ctx.stroke();
    }
    if (wp) { ctx.beginPath(); ctx.arc(u(wp.x), u(wp.z), 10, 0, 7); ctx.fillStyle = '#b44dff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke(); }
    ctx.save(); ctx.translate(u(px), u(pz)); ctx.rotate(Math.PI - heading);
    ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(11, 12); ctx.lineTo(0, 6); ctx.lineTo(-11, 12); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#111'; ctx.stroke(); ctx.restore();
  }
  buildTravel(places, go) {
    const box = $('travel'); box.innerHTML = '';
    for (const p of places) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = p.name; b.addEventListener('click', () => go(p)); box.appendChild(b); }
  }
}

export function zoneName(x, z, y, ctx) {
  if (ctx.gas && Math.hypot(x - ctx.gas.x, z - ctx.gas.z) < 45) return 'محطة وقود الطريق ٧';
  if (ctx.pier && x > ctx.pier.x0 && x < ctx.pier.x1 + 5 && Math.abs(z - 200) < 8) return 'الرصيف البحري';
  const d = coastDist(x, z);
  if (d < -15) return 'بحر سراب';
  const m = regionMasks(x, z);
  if (m.city > 0.5) { if (Math.hypot(x - DOWNTOWN.x, z - DOWNTOWN.z) < 280) return 'وسط المدينة'; if (d < 230) return 'كورنيش سراب'; return 'أحياء المدينة'; }
  if (d < 112) return x < -900 ? 'شاطئ الكورنيش' : 'شاطئ سراب';
  if (Math.hypot(x - 1250, z - 520) < 150) return 'واحة النخيل';
  if (m.mountain > 0.45) return y > 250 ? 'قمة جبل سراب' : 'جبال سراب';
  if (m.desert > 0.5) return 'صحراء الكثبان';
  if (m.south > 0.5) return 'تلال الجنوب';
  return 'ضواحي سراب';
}

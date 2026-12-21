// لوحة تشخيص صغيرة للآيفون: تظهر مع «إظهار عدد الإطارات». أزرار لإيقاف أجزاء العالم، وزر «قياس» يجرّب كل جزء تلقائيًا
// ويكتب النتيجة (عدد الإطارات مع إيقاف كل جزء) لتعرف أيها الأثقل دون ضغط الأزرار يدويًا.
export function createDiag({ scene, renderer, kenney, nature, cars, grass }) {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;top:92px;left:12px;z-index:60;display:none;flex-wrap:wrap;gap:6px;max-width:320px;direction:rtl;font:12px system-ui;';
  document.body.appendChild(box);
  const st = { nosim: false };
  let sun = null; scene.traverse(o => { if (o.isDirectionalLight && o.castShadow && !sun) sun = o; });
  const parts = [
    ['الظلال', on => { if (sun) sun.castShadow = on; }],
    ['المباني', on => { if (kenney) kenney.group.visible = on; }],
    ['الطبيعة', on => { nature.group.visible = on; }],
    ['السيارات', on => { for (const n in cars.meshes) for (const k in cars.meshes[n]) { const v = cars.meshes[n][k]; if (v && v.isObject3D) v.visible = on; } }],
    ['العشب', on => { (grass.parts || []).forEach(m => { if (!on) m.visible = false; }); }],
    ['المحاكاة', on => { st.nosim = !on; }],
  ];
  const btns = [];
  for (const [name, fn] of parts) {
    const b = document.createElement('button'); let on = true;
    b.style.cssText = 'padding:6px 10px;border-radius:8px;border:1px solid #fff6;background:#0a7a3a;color:#fff;font:12px system-ui;';
    const paint = () => { b.textContent = name + (on ? ': يعمل' : ': مُوقَف'); b.style.background = on ? '#0a7a3a' : '#9a2a2a'; };
    paint();
    b.addEventListener('click', e => { e.stopPropagation(); on = !on; fn(on); paint(); });
    b.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    box.appendChild(b); btns.push({ fn, set(v) { on = v; paint(); } });
  }
  // القياس التلقائي: ٣ ثوانٍ لكل حالة، والحاكم موقوف كي لا تتغير الدقة أثناء القياس
  const out = document.createElement('pre');
  out.style.cssText = 'width:100%;margin:0;padding:8px;border-radius:8px;background:#000c;color:#9f9;font:12px/1.5 system-ui;white-space:pre-wrap;display:none;';
  const go = document.createElement('button');
  go.textContent = 'قياس تلقائي (٣٠ ثانية)';
  go.style.cssText = 'padding:6px 10px;border-radius:8px;border:1px solid #fff6;background:#1c4f9c;color:#fff;font:12px system-ui;';
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const fpsFor = ms => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 >= ms) r(n * 1000 / (performance.now() - t0)); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
  go.addEventListener('click', async e => {
    e.stopPropagation(); go.disabled = true; out.style.display = 'block'; window.__noGov = true;
    const lines = [], pr0 = renderer.getPixelRatio();
    const say = t => { lines.push(t); out.textContent = lines.join('\n'); };
    const run = async (label, off, on) => { off(); await wait(700); const f = await fpsFor(3000); on(); say(label + ': ' + f.toFixed(0) + ' إطار'); };
    out.textContent = 'جاري القياس… لا تحرّك الشاشة'; await wait(500);
    say('الأساس: ' + (await fpsFor(3000)).toFixed(0) + ' إطار');
    for (const [i, [name]] of parts.entries()) await run('بلا ' + name, () => btns[i].fn(false), () => btns[i].fn(true));
    await run('نصف الدقة', () => { renderer.setPixelRatio(pr0 * 0.5); renderer.setSize(innerWidth, innerHeight); }, () => { renderer.setPixelRatio(pr0); renderer.setSize(innerWidth, innerHeight); });
    await run('بلا أي مشهد', () => { scene.visible = false; }, () => { scene.visible = true; });
    say('أرسل لي هذه الأسطر كما هي.'); window.__noGov = false; go.disabled = false;
  });
  box.appendChild(go); box.appendChild(out);
  return { st, show(v) { box.style.display = v ? 'flex' : 'none'; } };
}

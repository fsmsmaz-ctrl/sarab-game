// لوحة تشخيص صغيرة للآيفون: تظهر مع «إظهار عدد الإطارات» وتتيح إيقاف أجزاء العالم واحدًا واحدًا لمعرفة الأثقل
export function createDiag({ scene, renderer, kenney, nature, cars, grass }) {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;top:92px;left:12px;z-index:60;display:none;flex-wrap:wrap;gap:6px;max-width:300px;direction:rtl;font:12px system-ui;';
  document.body.appendChild(box);
  const st = { nosim: false };
  let sun = null; scene.traverse(o => { if (o.isDirectionalLight && o.castShadow && !sun) sun = o; });
  const parts = [
    ['الظلال', on => { if (sun) sun.castShadow = on; }],
    ['المباني', on => { if (kenney) kenney.group.visible = on; }],
    ['الطبيعة', on => { nature.group.visible = on; }],
    ['السيارات', on => { for (const n in cars.meshes) for (const k in cars.meshes[n]) { const v = cars.meshes[n][k]; if (v && v.isObject3D) v.visible = on; } }],
    ['العشب', on => { (grass.parts || []).forEach(m => { m.userData.off = !on; if (!on) m.visible = false; }); }],
    ['المحاكاة', on => { st.nosim = !on; }],
  ];
  for (const [name, fn] of parts) {
    const b = document.createElement('button'); let on = true;
    b.style.cssText = 'padding:6px 10px;border-radius:8px;border:1px solid #fff6;background:#0a7a3a;color:#fff;font:12px system-ui;';
    const paint = () => { b.textContent = name + (on ? ': يعمل' : ': مُوقَف'); b.style.background = on ? '#0a7a3a' : '#9a2a2a'; };
    paint();
    b.addEventListener('click', e => { e.stopPropagation(); on = !on; fn(on); paint(); });
    b.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    box.appendChild(b);
  }
  return { st, show(v) { box.style.display = v ? 'flex' : 'none'; } };
}

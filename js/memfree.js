// تحرير نسخ الرؤوس الكبيرة من ذاكرة الصفحة بعد رفعها إلى كرت الرسوميات (للآيفون: سفاري يغلق الصفحة عند امتلاء الذاكرة).
// لا يلمس المصفوفات الديناميكية ولا المجسّمات المتحركة بالهياكل أو المورفات.
import * as THREE from 'three';

export const memFree = { on: false };
const MIN_BYTES = 65536; // الصغير لا يستحق

Object.defineProperty(THREE.BufferAttribute.prototype, 'onUploadCallback', {
  configurable: true,
  get() { return uploaded; },
  set(f) { this._upcb = f; },
});

function uploaded() {
  if (this._upcb) this._upcb.call(this);
  this._up = true;
  if (memFree.on) release(this);
}

function freeable(a) {
  return a.array && a._up && !a.isInstancedBufferAttribute && !a.isInterleavedBufferAttribute
    && a.usage === THREE.StaticDrawUsage && a.array.byteLength >= MIN_BYTES;
}

function release(a) {
  if (!freeable(a) || a.userData?.keep) return;
  a.array = null;
}

// يمرّ على كل المجسّمات: يحسب حدودها أولًا (لازمة للقص) ثم يحرّر ما رُفع
export function sweep(scene) {
  const seen = new Set(); let bytes = 0;
  scene.traverse(o => {
    const g = o.geometry; if (!g || seen.has(g)) return; seen.add(g);
    if (o.isSkinnedMesh || (g.morphAttributes && Object.keys(g.morphAttributes).length)) return;
    if (!g.attributes.position?.array) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    for (const a of [...Object.values(g.attributes), g.index]) {
      if (a && freeable(a) && !a.userData?.keep) { bytes += a.array.byteLength; a.array = null; }
    }
  });
  return bytes;
}

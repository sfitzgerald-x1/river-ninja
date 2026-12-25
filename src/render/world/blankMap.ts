import * as T from 'three';

const blanks=new WeakSet<T.Texture>();

/** A white texel until the atlas loads: the same pixels as no map, and already the finished program. */
export function blankMap() {
  const map=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);
  map.colorSpace=T.SRGBColorSpace; map.needsUpdate=true;
  blanks.add(map);
  return map;
}

/** The material's real atlas, or null while it still wears the placeholder. */
export function paintedMap(material?:{map:T.Texture|null}) {
  const map=material?.map;
  return map && !blanks.has(map) ? map : null;
}

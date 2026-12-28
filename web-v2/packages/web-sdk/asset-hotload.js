/**
 * @arena/web-sdk Asset Hot-Load Framework v2.2.8
 * Supports hot-swapping .glb 3D models (zero external CDN loader needed!)
 * and PNG/JPG/WebP textures/sprites in sandboxed browser games, with IndexedDB caching.
 */
(function initArenaAssetLoader() {
  if (window.ArenaAssetLoader) return;

  const DB_NAME = 'arena_hotload_assets_v1';
  const STORE_NAME = 'assets';
  const memCache = new Map();

  function openDb() {
    return new Promise((resolve) => {
      try {
        if (!window.indexedDB) return resolve(null);
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function saveAsset(key, blobOrBuffer, meta = {}) {
    const rec = { data: blobOrBuffer, meta, savedAt: Date.now() };
    memCache.set(key, rec);
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(rec, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  async function loadAsset(key) {
    if (memCache.has(key)) return memCache.get(key);
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => {
          if (req.result) memCache.set(key, req.result);
          resolve(req.result || null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async function clearAsset(key) {
    memCache.delete(key);
    const db = await openDb();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  function fileToDataUrl(fileOrBlob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ''));
      fr.onerror = () => reject(new Error('FILE_READ_FAILED'));
      fr.readAsDataURL(fileOrBlob);
    });
  }

  function loadHtmlImage(srcOrBlob) {
    return new Promise(async (resolve, reject) => {
      try {
        const src = (srcOrBlob instanceof Blob) ? await fileToDataUrl(srcOrBlob) : String(srcOrBlob);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
        img.src = src;
      } catch (e) {
        reject(e);
      }
    });
  }

  async function loadThreeTexture(srcOrBlob, THREE, opts = {}) {
    const img = await loadHtmlImage(srcOrBlob);
    const tex = new THREE.Texture(img);
    tex.needsUpdate = true;
    tex.colorSpace = THREE.SRGBColorSpace || tex.colorSpace;
    if (opts.repeatX || opts.repeatY) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(opts.repeatX || 1, opts.repeatY || 1);
    }
    if (opts.flipY === false) tex.flipY = false;
    return tex;
  }

  // Native Zero-Dependency glTF 2.0 Binary (.glb) Parser -> THREE.Group
  const COMP_SIZES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const TYPE_COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

  function readAccessorArray(gltf, binBuf, accIndex) {
    const acc = gltf.accessors?.[accIndex];
    if (!acc) return null;
    const bv = gltf.bufferViews?.[acc.bufferView];
    if (!bv) return null;
    const numComp = TYPE_COUNTS[acc.type] || 1;
    const compSize = COMP_SIZES[acc.componentType] || 4;
    const count = acc.count || 0;
    const byteOff = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const stride = bv.byteStride || (numComp * compSize);
    const dv = new DataView(binBuf, byteOff);

    const out = (acc.componentType === 5125) ? new Uint32Array(count * numComp)
      : (acc.componentType === 5123) ? new Uint16Array(count * numComp)
      : new Float32Array(count * numComp);

    const normScale = acc.normalized
      ? (acc.componentType === 5121 ? 255 : acc.componentType === 5123 ? 65535 : acc.componentType === 5120 ? 127 : 32767)
      : 1;

    for (let i = 0; i < count; i++) {
      const base = i * stride;
      for (let c = 0; c < numComp; c++) {
        const p = base + c * compSize;
        let v = 0;
        switch (acc.componentType) {
          case 5126: v = dv.getFloat32(p, true); break;
          case 5125: v = dv.getUint32(p, true); break;
          case 5123: v = dv.getUint16(p, true); break;
          case 5122: v = dv.getInt16(p, true); break;
          case 5121: v = dv.getUint8(p); break;
          case 5120: v = dv.getInt8(p); break;
        }
        out[i * numComp + c] = acc.normalized ? (v / normScale) : v;
      }
    }
    return { array: out, itemSize: numComp };
  }

  async function parseGlbToThreeGroup(arrayBuffer, THREE, opts = {}) {
    if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 20) {
      throw new Error('INVALID_GLB_BUFFER');
    }
    const dv = new DataView(arrayBuffer);
    const magic = dv.getUint32(0, true);
    const version = dv.getUint32(4, true);
    if (magic !== 0x46546c67 || version !== 2) {
      throw new Error('NOT_GLB_V2_FILE');
    }

    let offset = 12;
    let gltf = null;
    let binBuf = null;
    while (offset + 8 <= arrayBuffer.byteLength) {
      const chunkLen = dv.getUint32(offset, true);
      const chunkType = dv.getUint32(offset + 4, true);
      offset += 8;
      if (chunkType === 0x4e4f534a) {
        const jsonStr = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer, offset, chunkLen));
        gltf = JSON.parse(jsonStr);
      } else if (chunkType === 0x004e4942) {
        binBuf = arrayBuffer.slice(offset, offset + chunkLen);
      }
      offset += chunkLen;
    }
    if (!gltf || !binBuf) throw new Error('GLB_MISSING_JSON_OR_BIN');

    // Decode embedded images -> THREE.Texture
    const texCache = new Map();
    async function getTexture(texIdx) {
      if (texCache.has(texIdx)) return texCache.get(texIdx);
      const texDef = gltf.textures?.[texIdx];
      const imgDef = texDef !== undefined ? gltf.images?.[texDef.source] : null;
      if (!imgDef || imgDef.bufferView === undefined) return null;
      const bv = gltf.bufferViews[imgDef.bufferView];
      const slice = binBuf.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
      const blob = new Blob([slice], { type: imgDef.mimeType || 'image/png' });
      try {
        const t = await loadThreeTexture(blob, THREE, { flipY: false });
        texCache.set(texIdx, t);
        return t;
      } catch {
        return null;
      }
    }

    // Build materials
    const materials = [];
    for (const mDef of (gltf.materials || [])) {
      const pbr = mDef.pbrMetallicRoughness || {};
      const bc = Array.isArray(pbr.baseColorFactor) ? pbr.baseColorFactor : [1, 1, 1, 1];
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(bc[0], bc[1], bc[2]),
        metalness: pbr.metallicFactor !== undefined ? pbr.metallicFactor : 0.35,
        roughness: pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 0.55,
        side: mDef.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });
      if (bc[3] !== undefined && bc[3] < 0.99) { mat.transparent = true; mat.opacity = bc[3]; }
      if (Array.isArray(mDef.emissiveFactor)) {
        mat.emissive = new THREE.Color(mDef.emissiveFactor[0], mDef.emissiveFactor[1], mDef.emissiveFactor[2]);
      }
      if (pbr.baseColorTexture?.index !== undefined) {
        const tex = await getTexture(pbr.baseColorTexture.index);
        if (tex) mat.map = tex;
      }
      materials.push(mat);
    }
    const fallbackMat = new THREE.MeshStandardMaterial({ color: opts.fallbackColor || 0x38bdf8, roughness: 0.38, metalness: 0.45 });

    function buildNode(nodeIdx) {
      const nDef = gltf.nodes?.[nodeIdx];
      const grp = new THREE.Group();
      if (!nDef) return grp;
      if (Array.isArray(nDef.matrix) && nDef.matrix.length === 16) {
        const m = new THREE.Matrix4().fromArray(nDef.matrix);
        m.decompose(grp.position, grp.quaternion, grp.scale);
      } else {
        if (Array.isArray(nDef.translation)) grp.position.set(nDef.translation[0], nDef.translation[1], nDef.translation[2]);
        if (Array.isArray(nDef.rotation)) grp.quaternion.set(nDef.rotation[0], nDef.rotation[1], nDef.rotation[2], nDef.rotation[3]);
        if (Array.isArray(nDef.scale)) grp.scale.set(nDef.scale[0], nDef.scale[1], nDef.scale[2]);
      }

      if (nDef.mesh !== undefined) {
        const meshDef = gltf.meshes?.[nDef.mesh];
        for (const prim of (meshDef?.primitives || [])) {
          if (prim.mode !== undefined && prim.mode !== 4) continue; // TRIANGLES
          const pos = readAccessorArray(gltf, binBuf, prim.attributes?.POSITION);
          if (!pos) continue;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(pos.array, 3));
          const norm = prim.attributes?.NORMAL !== undefined ? readAccessorArray(gltf, binBuf, prim.attributes.NORMAL) : null;
          if (norm) geo.setAttribute('normal', new THREE.BufferAttribute(norm.array, 3));
          const uv = prim.attributes?.TEXCOORD_0 !== undefined ? readAccessorArray(gltf, binBuf, prim.attributes.TEXCOORD_0) : null;
          if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv.array, 2));
          if (prim.indices !== undefined) {
            const idx = readAccessorArray(gltf, binBuf, prim.indices);
            if (idx) geo.setIndex(new THREE.BufferAttribute(idx.array, 1));
          }
          if (!norm) geo.computeVertexNormals();
          const mat = (prim.material !== undefined && materials[prim.material]) ? materials[prim.material] : fallbackMat;
          grp.add(new THREE.Mesh(geo, mat));
        }
      }
      for (const childIdx of (nDef.children || [])) {
        grp.add(buildNode(childIdx));
      }
      return grp;
    }

    const root = new THREE.Group();
    const sceneDef = gltf.scenes?.[gltf.scene ?? 0] || gltf.scenes?.[0];
    const rootNodes = sceneDef?.nodes || (gltf.nodes ? [0] : []);
    for (const ni of rootNodes) root.add(buildNode(ni));

    // Auto-normalize scale & center to fit kart footprint cleanly
    if (opts.autoFit !== false) {
      const targetLen = opts.targetLength || 4.2;
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxSpan = Math.max(size.x, size.y, size.z, 0.001);
      const scale = targetLen / maxSpan;
      const wrapper = new THREE.Group();
      root.scale.setScalar(scale);
      root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
      if (opts.rotateY) root.rotation.y += opts.rotateY;
      wrapper.add(root);
      return wrapper;
    }
    return root;
  }

  window.ArenaAssetLoader = {
    version: '2.2.8',
    saveAsset,
    loadAsset,
    clearAsset,
    fileToDataUrl,
    loadHtmlImage,
    loadThreeTexture,
    parseGlbToThreeGroup,
  };
})();

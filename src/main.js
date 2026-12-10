// Despise Reborn: the game itself.
// Sections: renderer, ASCII post-processing, scene pieces, level building, player,
// enemies and bosses, particles, combat, specials, runs and floors, input, game loop.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL as S, WALL_H as WH, SINS, SPELLS, WEAPONS, ENCOUNTERS, ENDINGS, FACTION_CODA } from './config.js';
import { generate, WALKABLE } from './dungeon.js';
import { profile, saveProfile } from './save.js';
import * as UI from './ui.js';

const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const LAST_FLOOR = SINS.length - 1;

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;   // shadows are drawn once per frame, in the world pass
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x000000, 18, 44);
const NEAR = 0.1, FAR = 90;
// camera: 16 up and 6 back = 17 units from the player, looking down at about 70 degrees
const CAM_UP = 16, CAM_BACK = 6;
const cam = new THREE.PerspectiveCamera(48, 1, NEAR, FAR);
const hemi = new THREE.HemisphereLight(0xc8d8ff, 0x3a3020, 1.35); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 90 });
sun.shadow.bias = -0.0015; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
[hemi, sun].forEach(l => l.layers.enableAll());
// characters (player, NPCs, enemies) also live on layer 1, so they can be drawn again on their own crisp ASCII layer
const CHAR_LAYER = 1;
const markChar = o => o.traverse(c => c.layers.enable(CHAR_LAYER));

// ---------- ASCII post-processing ----------
// 1. The scene renders into a small image: 2x2 pixels per character cell.
// 2. The glyph pass looks at those 4 pixels and picks the printable ASCII character whose
//    shape matches best (bright top-left picks a different symbol than a bright bottom edge).
//    Where depth jumps (the silhouette of a tree, a wall, a monster) it draws an outline | - / \ instead.
// 3. A glow pass blurs the brightest light, and the final pass draws each cell's character.
const GLYPHS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''); // every printable ASCII symbol
const NG = GLYPHS.length, AC = 16, AR = Math.ceil(NG / AC), AW = 30, AH = 48;
const fc = document.createElement('canvas'); fc.width = AC * AW; fc.height = AR * AH;
const fctx = fc.getContext('2d', { willReadFrequently: true });
const fontTex = new THREE.CanvasTexture(fc); fontTex.minFilter = THREE.LinearFilter; fontTex.generateMipmaps = false;
const coverage = Array.from({ length: NG }, () => new THREE.Vector4());
function drawFont() {
  fctx.clearRect(0, 0, fc.width, fc.height); fctx.fillStyle = '#fff';
  fctx.font = '700 40px "JetBrains Mono",monospace'; fctx.textAlign = 'center'; fctx.textBaseline = 'middle';
  [...GLYPHS].forEach((ch, i) => fctx.fillText(ch, (i % AC) * AW + AW / 2, Math.floor(i / AC) * AH + AH / 2 + 2));
  fontTex.needsUpdate = true;
  // measure how much ink each glyph has in each quarter: top-left, top-right, bottom-left, bottom-right
  const px = fctx.getImageData(0, 0, fc.width, fc.height).data;
  let maxMean = 0;
  coverage.forEach((v, i) => {
    const ox = (i % AC) * AW, oy = Math.floor(i / AC) * AH, q = [0, 0, 0, 0];
    for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) q[(y < AH / 2 ? 0 : 2) + (x < AW / 2 ? 0 : 1)] += px[((oy + y) * fc.width + ox + x) * 4 + 3] / 255;
    const area = AW * AH / 4; v.set(q[0] / area, q[1] / area, q[2] / area, q[3] / area);
    maxMean = Math.max(maxMean, (v.x + v.y + v.z + v.w) / 4);
  });
  coverage.forEach(v => v.multiplyScalar(1 / maxMean));
  const at = c => GLYPHS.indexOf(c);
  [glyphPass, charPass].forEach(g => g.uniforms.edges.value.set(at('|'), at('-'), at('/'), at('\\')));
}

const FULL_VERT = `void main(){gl_Position=vec4(position.xy,0.,1.);}`;
// letters and digits cost a little more than symbols, so surfaces read as texture, not as text
const glyphBias = [...GLYPHS].map(c => /[A-Za-z0-9]/.test(c) ? 0.02 : '-_=~'.includes(c) ? 0.012 : 0);   // flat dashes would read as scanlines
function makeGlyphPass(char) {
  return new THREE.ShaderMaterial({
    defines: char ? { CHAR: 1 } : {},
    uniforms: { tScene: { value: null }, tDepth: { value: null }, grid: { value: new THREE.Vector2() }, cov: { value: coverage }, bias: { value: glyphBias }, edges: { value: new THREE.Vector4() } },
    vertexShader: FULL_VERT,
    fragmentShader: `
  uniform sampler2D tScene,tDepth;uniform vec2 grid;uniform vec4 cov[${NG}];uniform float bias[${NG}];uniform vec4 edges;
  float lin(float d){float z=d*2.-1.;return 2.*${NEAR.toFixed(2)}*${FAR.toFixed(1)}/(${FAR.toFixed(1)}+${NEAR.toFixed(2)}-z*(${FAR.toFixed(1)}-${NEAR.toFixed(2)}));}
  float L(vec3 c){return clamp(pow(dot(c,vec3(.3,.59,.11))*2.6,.45)*1.1,0.,1.);}
  float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
  float D(vec2 c){vec2 q=1./(grid*2.),b=(c*2.+.5)*q;return lin(max(max(texture2D(tDepth,b).r,texture2D(tDepth,b+vec2(q.x,0.)).r),max(texture2D(tDepth,b+vec2(0.,q.y)).r,texture2D(tDepth,b+q).r)));}
  void main(){
    vec2 c=floor(gl_FragCoord.xy);vec2 px=1./(grid*2.);vec2 b=(c*2.+.5)*px;
    vec4 bl=texture2D(tScene,b),br=texture2D(tScene,b+vec2(px.x,0.)),tl=texture2D(tScene,b+vec2(0.,px.y)),tr=texture2D(tScene,b+px);
    #ifdef CHAR
      float mask=(bl.a+br.a+tl.a+tr.a)*.25;
      if(mask<.2){gl_FragColor=vec4(0.,0.,0.,-1.);return;}
      vec3 col=(bl.rgb*bl.a+br.rgb*br.a+tl.rgb*tl.a+tr.rgb*tr.a)/max(mask*4.,1e-3);
      vec4 t=vec4(L(tl.rgb)*tl.a,L(tr.rgb)*tr.a,L(bl.rgb)*bl.a,L(br.rgb)*br.a);
      t=max(t,vec4(tl.a,tr.a,bl.a,br.a)*.3);   // dark armour still shows as ink, never as a hole
    #else
      vec3 col=(bl.rgb+br.rgb+tl.rgb+tr.rgb)*.25;
      vec4 t=vec4(L(tl.rgb),L(tr.rgb),L(bl.rgb),L(br.rgb));
    #endif
    t=max(t-.1,0.)*1.11;   // a black point: the darkest areas stay empty instead of filling with dashes
    float m=(t.x+t.y+t.z+t.w)*.25;
    t=clamp(m+(t-m)*1.6,0.,1.);
    float best=1e9,bi=0.;
    for(int i=0;i<${NG};i++){vec4 d=cov[i]-t;float e=dot(d,d)+bias[i]+h(c+float(i)*7.31)*.006;if(e<best){best=e;bi=float(i);}}
    vec3 hue=col/max(max(col.r,col.g),max(col.b,1e-4));
    #ifdef CHAR
      vec3 ink=hue*(.6+1.2*m);
    #else
      vec3 ink=m<.02?vec3(0.):hue*(.2+1.4*m);
    #endif
    // outlines on the near side of every depth jump
    float d0=D(c),dl=D(c-vec2(1.,0.)),dr=D(c+vec2(1.,0.)),dd=D(c-vec2(0.,1.)),du=D(c+vec2(0.,1.));
    float th=max(.9,d0*.07);
    if(d0<${(FAR * 0.9).toFixed(1)}&&(dl-d0>th||dr-d0>th||du-d0>th||dd-d0>th)){
      float gx=dr-dl,gy=du-dd;
      bi=abs(gx)>2.2*abs(gy)?edges.x:abs(gy)>2.2*abs(gx)?edges.y:(gx*gy>0.?edges.w:edges.z);
      ink=hue*max(m,.42)*1.35;
    }
    gl_FragColor=vec4(ink,bi);
  }`,
    depthTest: false, depthWrite: false,
  });
}
const glyphPass = makeGlyphPass(false), charPass = makeGlyphPass(true);
const glowPass = new THREE.ShaderMaterial({
  uniforms: { tScene: { value: null }, grid: { value: new THREE.Vector2() } },
  vertexShader: FULL_VERT,
  fragmentShader: `
  uniform sampler2D tScene;uniform vec2 grid;
  void main(){vec2 uv=(floor(gl_FragCoord.xy)+.5)/grid;vec3 g=vec3(0.);
    for(int j=-3;j<=3;j++)for(int i=-3;i<=3;i++){vec2 o=vec2(i,j);g+=max(texture2D(tScene,uv+o*1.4/grid).rgb-2.1,0.)*exp(-dot(o,o)*.22);}
    gl_FragColor=vec4(g*.05,1.);}`,
  depthTest: false, depthWrite: false,
});
const finalPass = new THREE.ShaderMaterial({
  uniforms: { tGlyph: { value: null }, tGlyphC: { value: null }, tGlow: { value: null }, tFont: { value: fontTex }, grid: { value: new THREE.Vector2() }, cellSz: { value: new THREE.Vector2() }, hurt: { value: 0 }, slow: { value: 0 } },
  vertexShader: FULL_VERT,
  fragmentShader: `
  uniform sampler2D tGlyph,tGlyphC,tGlow,tFont;uniform vec2 grid,cellSz;uniform float hurt,slow;
  void main(){
    vec2 f=gl_FragCoord.xy;vec2 c=floor(f/cellSz);vec4 gp=texture2D(tGlyph,(c+.5)/grid);
    vec4 gc=texture2D(tGlyphC,(c+.5)/grid);
    float fill=.04;
    if(gc.a>-.5){gp=gc;fill=.1;}
    else{
      // a dark rim around every character so it stands out from the ground
      float near=step(-.5,texture2D(tGlyphC,(c+vec2(1.5,.5))/grid).a)+step(-.5,texture2D(tGlyphC,(c+vec2(-.5,.5))/grid).a)+step(-.5,texture2D(tGlyphC,(c+vec2(.5,1.5))/grid).a)+step(-.5,texture2D(tGlyphC,(c+vec2(.5,-.5))/grid).a);
      if(near>0.)gp.rgb*=.2;
    }
    float gi=floor(gp.a+.5);vec2 lp=fract(f/cellSz);
    float gx=mod(gi,${AC}.),gy=floor(gi/${AC}.);
    float g=texture2D(tFont,vec2((gx+lp.x)/${AC}.,1.-(gy+1.-lp.y)/${AR}.)).a;
    vec3 o=gp.rgb*g+gp.rgb*fill+texture2D(tGlow,f/(cellSz*grid)).rgb+vec3(.004,.005,.012);
    o=mix(o,o*vec3(1.6,.4,.35),hurt);
    o=mix(o,o*vec3(.55,.85,1.6),slow);
    gl_FragColor=vec4(pow(max(o,0.),vec3(.4545)),1.);
  }`,
  depthTest: false, depthWrite: false,
});
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const passScene = mat => { const s = new THREE.Scene(), m = new THREE.Mesh(tri, mat); m.frustumCulled = false; s.add(m); return s; };
const glyphScene = passScene(glyphPass), charScene = passScene(charPass), glowScene = passScene(glowPass), finalScene = passScene(finalPass);
const passCam = new THREE.Camera();

let sceneRT = null, charRT = null, glyphRT = null, glyphCRT = null, glowRT = null, camDist = 1;
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr); renderer.setSize(innerWidth, innerHeight, false);
  // small cells = more, finer characters. Cells are taller than wide, like real letters.
  const ch = Math.max(6, Math.round((innerWidth < 600 ? 6 : 7) * dpr)), cw = Math.max(4, Math.round(ch * 0.6));
  const cols = Math.ceil(innerWidth * dpr / cw), rows = Math.ceil(innerHeight * dpr / ch);
  [sceneRT, charRT, glyphRT, glyphCRT, glowRT].forEach(r => r?.dispose());
  sceneRT = new THREE.WebGLRenderTarget(cols * 2, rows * 2, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  sceneRT.depthTexture = new THREE.DepthTexture(cols * 2, rows * 2);
  charRT = new THREE.WebGLRenderTarget(cols * 2, rows * 2, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  charRT.depthTexture = new THREE.DepthTexture(cols * 2, rows * 2);
  glyphCRT = new THREE.WebGLRenderTarget(cols, rows, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  glyphRT = new THREE.WebGLRenderTarget(cols, rows, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  glowRT = new THREE.WebGLRenderTarget(cols, rows, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  glyphPass.uniforms.tScene.value = sceneRT.texture; glyphPass.uniforms.tDepth.value = sceneRT.depthTexture; glyphPass.uniforms.grid.value.set(cols, rows);
  charPass.uniforms.tScene.value = charRT.texture; charPass.uniforms.tDepth.value = charRT.depthTexture; charPass.uniforms.grid.value.set(cols, rows);
  finalPass.uniforms.tGlyphC.value = glyphCRT.texture;
  glowPass.uniforms.tScene.value = sceneRT.texture; glowPass.uniforms.grid.value.set(cols, rows);
  finalPass.uniforms.tGlyph.value = glyphRT.texture; finalPass.uniforms.tGlow.value = glowRT.texture;
  finalPass.uniforms.grid.value.set(cols, rows); finalPass.uniforms.cellSz.value.set(cw, ch);
  cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
  camDist = cam.aspect < 1 ? 1.45 : 1;
  pts.material.size = 2.2;
}
function render() {
  cam.layers.set(0); renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(sceneRT); renderer.render(scene, cam);
  // characters again, alone, on a transparent background: their own sharp ASCII layer
  const bg = scene.background; scene.background = null; renderer.setClearColor(0x000000, 0);
  cam.layers.set(CHAR_LAYER); renderer.setRenderTarget(charRT); renderer.render(scene, cam);
  scene.background = bg; cam.layers.set(0);
  renderer.setRenderTarget(glyphCRT); renderer.render(charScene, passCam);
  renderer.setRenderTarget(glyphRT); renderer.render(glyphScene, passCam);
  renderer.setRenderTarget(glowRT); renderer.render(glowScene, passCam);
  renderer.setRenderTarget(null); renderer.render(finalScene, passCam);
}

// ---------- Scene pieces: small helpers to build detailed shapes from simple ones ----------
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();
function at(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  tmpM.compose(tmpP.set(x, y, z), tmpQ.setFromEuler(tmpE.set(rx, ry, rz)), tmpS.set(sx, sy, sz));
  return g.applyMatrix4(tmpM);
}
function paint(geo, color, jitter = 0.08) {
  const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (Math.random() - 0.5) * jitter * 2;   // per-face shading noise gives the symbols more variety
    for (let v = 0; v < 3 && i + v < n; v++) { a[(i + v) * 3] = c.r * k; a[(i + v) * 3 + 1] = c.g * k; a[(i + v) * 3 + 2] = c.b * k; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  return geo;
}
const merge = parts => mergeGeometries(parts.map(p => { if (p.attributes.uv) p.deleteAttribute('uv'); return p; }));
const lumpy = (geo, amt) => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (Math.sin(p.getX(i) * 9.1 + p.getY(i) * 5.3) * 0.5 + Math.cos(p.getZ(i) * 7.7) * 0.5) * amt; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } geo.computeVertexNormals(); return geo; };

const G = {
  box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 9), cone: new THREE.ConeGeometry(0.5, 1, 9),
  ball: new THREE.IcosahedronGeometry(0.5, 1), sph: new THREE.SphereGeometry(0.5, 12, 9), rock: new THREE.DodecahedronGeometry(0.5, 0),
};
const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });

function hsl(h, s, l) { return new THREE.Color().setHSL(h, s, l); }
function treeGeo(type, sin) {
  const bark = 0x6b4a32, h = sin.grassHue;
  if (type === 'pine') {
    const p = [paint(at(G.cyl, 0, 0.6, 0, 0, 0, 0, 0.32, 1.2, 0.32), bark)];
    for (let k = 0; k < 4; k++) p.push(paint(at(G.cone, 0, 1.3 + k * 0.62, 0, 0, k * 0.7, 0, 1.9 - k * 0.38, 1.1, 1.9 - k * 0.38), hsl(h + 0.02, 0.45, 0.22 + k * 0.03), 0.18));
    return merge(p);
  }
  if (type === 'willow') {
    // a drooping willow: a thick leaning trunk and long hanging curtains of leaves
    const p = [paint(at(G.cyl, 0, 0.9, 0, 0.1, 0, 0.08, 0.5, 1.8, 0.5), 0x4a3a2c)];
    p.push(paint(lumpy(at(G.ball, 0, 2.2, 0, 0, 0, 0, 2.0, 0.9, 2.0), 0.12), hsl(h, 0.35, 0.2), 0.2));
    for (let k = 0; k < 10; k++) { const a = k / 10 * 6.28, r = rand(0.6, 0.95); p.push(paint(at(G.box, Math.cos(a) * r, 1.35, Math.sin(a) * r, rand(-0.1, 0.1), -a, rand(-0.1, 0.1), 0.35, rand(1.0, 1.6), 0.05), hsl(h + 0.02, 0.35, rand(0.18, 0.28)), 0.2)); }
    return merge(p);
  }
  if (type === 'dead') {
    const p = [paint(at(G.cyl, 0, 1.1, 0, 0.05, 0, 0.06, 0.28, 2.2, 0.28), 0x5a5048)];
    for (let k = 0; k < 5; k++) { const a = k * 1.3, y = 1.2 + k * 0.28; p.push(paint(at(G.cyl, Math.cos(a) * 0.35, y + 0.25, Math.sin(a) * 0.35, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9, 0.09, 1.0, 0.09), 0x4a4038)); }
    return merge(p);
  }
  // round: a twisting trunk carrying a cloud of leafy clumps
  const p = [paint(at(G.cyl, 0, 0.7, 0, 0.06, 0, -0.05, 0.36, 1.4, 0.36), bark), paint(at(G.cyl, 0.25, 1.35, 0, 0, 0, -0.7, 0.14, 0.8, 0.14), bark)];
  const clumps = [[0, 2.3, 0, 1.5], [0.6, 2.0, 0.3, 1.0], [-0.55, 2.05, -0.2, 1.05], [0.1, 2.9, -0.2, 1.0], [-0.2, 2.2, 0.6, 0.9], [0.35, 2.4, -0.55, 0.85]];
  clumps.forEach(([x, y, z, s], k) => p.push(paint(lumpy(at(G.ball, x, y, z, k, k * 2, 0, s, s * 0.85, s), 0.12), hsl(h + (k % 3) * 0.015, 0.5, 0.22 + (k % 3) * 0.05), 0.22)));
  return merge(p);
}
function propGeo(type, sin) {
  const acc = new THREE.Color(sin.wall);
  switch (type) {
    case 'bones': return merge([paint(at(G.sph, 0, 0.14, 0, 0, 0, 0, 0.28, 0.24, 0.3), 0xe8e0c8), paint(at(G.cyl, 0.3, 0.05, 0.1, 0, 0.4, Math.PI / 2, 0.06, 0.6, 0.06), 0xd8d0b8), paint(at(G.cyl, -0.2, 0.05, 0.3, 0, -0.9, Math.PI / 2, 0.06, 0.5, 0.06), 0xd8d0b8), paint(at(G.cyl, 0.05, 0.05, -0.3, 0, 1.6, Math.PI / 2, 0.05, 0.4, 0.05), 0xcfc8b0)]);
    case 'lantern': return merge([paint(at(G.cyl, 0, 0.8, 0, 0, 0, 0, 0.08, 1.6, 0.08), 0x3a3430), paint(at(G.box, 0, 1.7, 0, 0, 0.5, 0, 0.32, 0.4, 0.32), 0x2a2420), paint(at(G.cone, 0, 1.98, 0, 0, 0.5, 0, 0.45, 0.2, 0.45), 0x2a2420)]);
    case 'rock': return merge([paint(lumpy(at(G.rock, 0, 0.35, 0, 0.3, 0.5, 0, 1.1, 0.75, 0.9), 0.15), 0x7a7670, 0.2), paint(lumpy(at(G.rock, 0.55, 0.15, 0.3, 1, 0, 0, 0.45), 0.2), 0x6a6660, 0.2), paint(at(G.rock, -0.5, 0.1, -0.2, 0, 1, 0, 0.3), 0x8a8680, 0.2)]);
    case 'barrel': return merge([paint(at(G.cyl, 0, 0.5, 0, 0, 0, 0, 0.7, 1, 0.7), 0x7a5232, 0.15), paint(at(G.cyl, 0, 0.2, 0, 0, 0, 0, 0.74, 0.07, 0.74), 0x3a3028), paint(at(G.cyl, 0, 0.8, 0, 0, 0, 0, 0.74, 0.07, 0.74), 0x3a3028)]);
    case 'crate': return merge([paint(at(G.box, 0, 0.4, 0, 0, 0.3, 0, 0.8, 0.8, 0.8), 0x8a6a42, 0.15), paint(at(G.box, 0.3, 1.0, 0.1, 0, 0.9, 0, 0.45, 0.4, 0.45), 0x7a5a38, 0.15)]);
    case 'mushroom': return merge([paint(at(G.cyl, 0, 0.3, 0, 0, 0, 0, 0.16, 0.6, 0.16), 0xd8d0c0), paint(at(G.sph, 0, 0.62, 0, 0, 0, 0, 0.7, 0.32, 0.7), hsl(sin.grassHue + 0.5, 0.5, 0.45), 0.25), paint(at(G.cyl, 0.4, 0.15, 0.2, 0, 0, 0, 0.1, 0.3, 0.1), 0xd8d0c0), paint(at(G.sph, 0.4, 0.32, 0.2, 0, 0, 0, 0.35, 0.18, 0.35), hsl(sin.grassHue + 0.5, 0.5, 0.5))]);
    case 'statue': return merge([paint(at(G.box, 0, 0.3, 0, 0, 0, 0, 0.9, 0.6, 0.9), acc, 0.15), paint(at(G.cyl, 0, 1.2, 0, 0, 0, 0, 0.42, 1.3, 0.36), 0xe0dcd0, 0.12), paint(at(G.sph, 0, 2.05, 0, 0, 0, 0, 0.36), 0xe8e4d8), paint(at(G.box, 0.35, 1.5, 0.15, 0, 0, -0.6, 0.15, 0.7, 0.15), 0xd8d4c8)]);
    case 'banner': return merge([paint(at(G.cyl, 0, 1.2, 0, 0, 0, 0, 0.07, 2.4, 0.07), 0x3a3028), paint(at(G.box, 0.36, 1.7, 0, 0, 0, 0, 0.7, 1.1, 0.04), new THREE.Color(...sin.accent.map(c => Math.min(1, c / 4))), 0.2), paint(at(G.sph, 0, 2.45, 0, 0, 0, 0, 0.14), 0xd9a94a)]);
    case 'gold': return merge([paint(at(G.sph, 0, 0.12, 0, 0, 0, 0, 0.9, 0.3, 0.8), 0xd8a830, 0.25), paint(at(G.cyl, 0.3, 0.3, 0.1, 0.4, 0, 0.3, 0.2, 0.06, 0.2), 0xf0c040), paint(at(G.cyl, -0.2, 0.28, -0.1, -0.3, 0, 0.2, 0.2, 0.06, 0.2), 0xf0c040), paint(at(G.box, 0, 0.35, 0.35, 0, 0.4, 0, 0.5, 0.35, 0.35), 0x6a4a28)]);
    case 'bush': return merge([0, 1, 2, 3].map(k => paint(lumpy(at(G.ball, Math.cos(k * 1.7) * 0.35, 0.35 + (k === 3 ? 0.25 : 0), Math.sin(k * 1.7) * 0.35, k, k, 0, 0.7), 0.15), hsl(sin.grassHue, 0.5, 0.24 + k * 0.03), 0.25)));
    case 'log': return merge([paint(at(G.cyl, 0, 0.28, 0, 0, 0, Math.PI / 2, 0.55, 2.2, 0.55), 0x5a4030, 0.2), paint(at(G.cyl, 1.12, 0.28, 0, 0, 0, Math.PI / 2, 0.5, 0.04, 0.5), 0x9a7a52), paint(at(G.cyl, 0.3, 0.55, 0.1, 0.6, 0, 0.3, 0.07, 0.5, 0.07), 0x4a3424), paint(lumpy(at(G.ball, -0.5, 0.5, 0, 0, 0, 0, 0.5, 0.25, 0.5), 0.2), hsl(sin.grassHue, 0.5, 0.3), 0.3)]);
    case 'stump': return merge([paint(at(G.cyl, 0, 0.25, 0, 0, 0, 0, 0.8, 0.5, 0.8), 0x5a4030, 0.2), paint(at(G.cyl, 0, 0.505, 0, 0, 0, 0, 0.72, 0.02, 0.72), 0x9a7a52), paint(at(G.cyl, 0.4, 0.06, 0.2, 0, 0, 1.3, 0.12, 0.5, 0.12), 0x4a3424), paint(at(G.cyl, -0.35, 0.06, -0.25, 0.4, 0, -1.4, 0.1, 0.45, 0.1), 0x4a3424)]);
    case 'reeds': return merge(Array.from({ length: 14 }, (_, k) => paint(at(G.cyl, rand(-0.5, 0.5), 0.6, rand(-0.5, 0.5), rand(-0.15, 0.15), 0, rand(-0.15, 0.15), 0.04, rand(0.8, 1.4), 0.04), hsl(sin.grassHue + 0.04, 0.4, rand(0.3, 0.45)), 0.2)).concat([paint(at(G.cyl, 0.1, 1.2, 0.1, 0, 0, 0, 0.08, 0.25, 0.08), 0x5a3a20), paint(at(G.cyl, -0.2, 1.1, -0.1, 0, 0, 0, 0.08, 0.25, 0.08), 0x5a3a20)]));
    case 'pond': return merge([paint(at(new THREE.CylinderGeometry(1, 1, 0.04, 20), 0, 0.03, 0, 0, 0, 0, 1.8, 1, 1.3), 0x1a2a3a, 0.05), paint(at(new THREE.TorusGeometry(0.95, 0.08, 4, 20), 0, 0.05, 0, Math.PI / 2, 0, 0, 1.8, 1.3, 1), 0x4a4a42, 0.2), paint(at(G.cyl, 0.6, 0.06, 0.3, 0, 0, 0, 0.35, 0.02, 0.35), hsl(sin.grassHue, 0.5, 0.35)), paint(at(G.cyl, -0.5, 0.06, -0.2, 0, 0, 0, 0.28, 0.02, 0.28), hsl(sin.grassHue, 0.5, 0.35))]);
    case 'web': return merge([paint(at(G.cyl, -0.7, 0.9, 0, 0, 0, 0, 0.12, 1.8, 0.12), 0x5a5048), paint(at(G.cyl, 0.7, 0.75, 0, 0, 0, 0, 0.12, 1.5, 0.12), 0x5a5048), ...[0, 1, 2, 3].map(k => paint(at(G.box, 0, 0.6 + k * 0.28, 0, 0, 0, (k - 1.5) * 0.12, 1.4, 0.015, 0.015), 0xe8e8f0)), ...[-0.4, 0, 0.4].map(x => paint(at(G.box, x, 1.0, 0, 0, 0, x * 0.4, 0.015, 0.9, 0.015), 0xe8e8f0))]);
    case 'tent': return merge([paint(at(new THREE.ConeGeometry(1.1, 1.4, 4), 0, 0.7, 0, 0, Math.PI / 4, 0, 1.2, 1, 0.9), 0x8a7a5a, 0.2), paint(at(G.box, 0, 0.45, 0.62, 0, 0, 0, 0.35, 0.9, 0.04), 0x2a2018), paint(at(G.cyl, 1.4, 0.12, 0.4, 0, 0, 0, 0.6, 0.12, 0.6), 0x3a3430), paint(at(G.cyl, 1.4, 0.2, 0.4, 0, 0, Math.PI / 2, 0.06, 0.5, 0.06), 0x4a3424), paint(at(G.box, -1.3, 0.25, 0.5, 0, 0.4, 0, 0.6, 0.5, 0.4), 0x7a5a38)]);
    case 'sleeper': return merge([paint(at(G.box, 0, 0.15, 0, 0, 0, 0, 1.0, 0.3, 2.0), acc, 0.15), paint(at(G.cyl, 0, 0.45, 0.05, Math.PI / 2, 0, 0, 0.5, 1.2, 0.35), 0xd8d4c8, 0.12), paint(at(G.sph, 0, 0.45, 0.85, 0, 0, 0, 0.36), 0xe0dcd0), paint(lumpy(at(G.ball, 0.3, 0.35, -0.6, 0, 0, 0, 0.6, 0.3, 0.6), 0.2), hsl(sin.grassHue, 0.45, 0.3), 0.3)]);
    case 'ember': return merge([paint(lumpy(at(G.rock, 0, 0.25, 0, 0, 0.4, 0, 0.9, 0.5, 0.8), 0.2), 0x2a1a14, 0.2), paint(at(G.rock, 0.3, 0.45, 0.1, 1, 0, 0, 0.3), 0xff6a20, 0.3)]);
  }
  return paint(at(G.box, 0, 0.3, 0, 0, 0, 0, 0.6), 0x777777);
}
const GLOWS = { lantern: [0, 1.7, 0], gold: [0, 0.35, 0], ember: [0.3, 0.45, 0.1] };
function ruinGeo(sin) {
  // a broken stone pillar with fallen blocks, for outdoor clearings
  const st = new THREE.Color(sin.wall).lerp(new THREE.Color(0x8a8680), 0.5), h = rand(0.8, 2.4);
  return merge([paint(at(G.box, 0, 0.12, 0, 0, 0, 0, 1.2, 0.24, 1.2), st, 0.2), paint(at(G.cyl, 0, 0.24 + h / 2, 0, 0.04, 0, 0.05, 0.8, h, 0.8), st, 0.22),
    paint(at(G.box, 0.9, 0.2, 0.4, 0.2, 0.5, 0.1, 0.55, 0.4, 0.5), st, 0.22), paint(at(G.box, -0.6, 0.15, 0.8, 0, 1.1, 0.2, 0.45, 0.3, 0.4), st, 0.22)]);
}
const pillarGeo = merge([paint(at(G.box, 0, 0.15, 0, 0, 0, 0, 1.3, 0.3, 1.3), 0xffffff, 0.1), paint(at(G.cyl, 0, WH / 2, 0, 0, 0, 0, 0.95, WH - 0.5, 0.95), 0xffffff, 0.12), paint(at(G.box, 0, WH - 0.15, 0, 0, 0, 0, 1.3, 0.3, 1.3), 0xffffff, 0.1)]);
const brazierGeo = merge([paint(at(G.cyl, 0, 0.75, 0, 0, 0, 0, 0.95, 0.35, 0.95), 0x3a3530, 0.1), ...[0, 1, 2].map(k => paint(at(G.cyl, Math.cos(k * 2.1) * 0.3, 0.3, Math.sin(k * 2.1) * 0.3, Math.sin(k * 2.1) * 0.3, 0, -Math.cos(k * 2.1) * 0.3, 0.07, 0.7, 0.07), 0x2a2622))]);

// floor textures: drawn once, with cracks and stone edges for the symbols to pick up
function tex(draw, s = 128) {
  const c = document.createElement('canvas'); c.width = c.height = s; draw(c.getContext('2d'), s);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX = {
  brick: tex((g, s) => { g.fillStyle = '#5a5654'; g.fillRect(0, 0, s, s); for (let y = 0; y < 5; y++) for (let x = -1; x < 4; x++) { const v = 120 + Math.random() * 70; g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.92})`; g.fillRect(x * 40 + (y % 2) * 20 + 2, y * 26 + 2, 36, 22); } }),
  stone: tex((g, s) => { g.fillStyle = '#8a8a90'; g.fillRect(0, 0, s, s); for (let i = 0; i < 900; i++) { const v = 100 + Math.random() * 90; g.fillStyle = `rgb(${v},${v},${v + 6})`; g.fillRect(Math.random() * s, Math.random() * s, 3, 3); } g.strokeStyle = 'rgba(20,20,26,.7)'; g.lineWidth = 2; g.beginPath(); let x = Math.random() * s, y = 0; g.moveTo(x, y); while (y < s) { x += rand(-14, 14); y += rand(8, 18); g.lineTo(x, y); } g.stroke(); g.lineWidth = 4; g.strokeRect(0, 0, s, s); }),
  dirt: tex((g, s) => { g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, s, s); for (let i = 0; i < 1400; i++) { const v = 60 + Math.random() * 80; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * s, Math.random() * s, 2, 2); } }),
};

// grass blades sway in the GPU, so thousands of them cost almost nothing
const windTime = { value: 0 };
const bladeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
bladeMat.onBeforeCompile = sh => {
  sh.uniforms.uTime = windTime;
  sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vec4 ip = instanceMatrix * vec4(0., 0., 0., 1.);
    transformed.x += sin(uTime * 1.6 + ip.x * 0.6 + ip.z * 0.3) * 0.25 * position.y;
    transformed.z += cos(uTime * 1.3 + ip.z * 0.5) * 0.15 * position.y;`);
};
const bladeGeo = merge([at(new THREE.PlaneGeometry(0.07, 0.55), 0, 0.27, 0), at(new THREE.PlaneGeometry(0.07, 0.45), 0, 0.22, 0, 0, Math.PI / 2, 0.15)]);
const flame = { mat: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0.35) }), geo: new THREE.ConeGeometry(0.32, 0.9, 7) };
const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const MAT = {
  wall: new THREE.MeshStandardMaterial({ map: TEX.brick, roughness: 0.9 }),
  floor: new THREE.MeshStandardMaterial({ map: TEX.stone, roughness: 1 }),
  moss: new THREE.MeshStandardMaterial({ map: TEX.dirt, roughness: 1 }),
  grass: new THREE.MeshStandardMaterial({ map: TEX.dirt, roughness: 1 }),
  pillar: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
  portal: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.4, 3.2) }),
  shard: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.3, 0.6) }),
  shot: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1, 2.6) }),
};
const ring = new THREE.TorusGeometry(0.85, 0.07, 6, 28);
const dm = new THREE.Object3D();
const fireLights = [...Array(4)].map(() => { const l = new THREE.PointLight(0xff9a40, 0, 16, 1.6); l.layers.enableAll(); scene.add(l); return l; });

function themeScene(sin) {
  scene.fog.color.setHex(sin.fog); scene.fog.near = sin.fogNear + 18; scene.fog.far = sin.fogFar + 26;   // fog starts past the camera's distance
  scene.background = new THREE.Color(sin.fog).multiplyScalar(0.5);
  hemi.color.setHex(sin.sky); hemi.groundColor.setHex(sin.ground);
  sun.color.setHex(sin.sky).lerp(new THREE.Color(0xfff0d8), 0.5);
  MAT.wall.color.setHex(sin.wall); MAT.floor.color.setHex(sin.floor);
  MAT.moss.color.copy(hsl(sin.grassHue, sin.grassSat * 0.7, 0.22));
  MAT.grass.color.copy(hsl(sin.grassHue, sin.grassSat, 0.14));
  MAT.pillar.color.setHex(sin.wall);
  flame.mat.color.setRGB(...sin.accent);
  fireLights.forEach(l => l.color.setRGB(...sin.accent.map(c => c / 4)));
}

// ---------- Level building ----------
let L = null;
function solidAt(x, z) {
  const r = L.g[Math.round(z / S)]; if (!r) return true;
  const c = r[Math.round(x / S)];
  return c === undefined || !WALKABLE.includes(c);
}
const blocked = (x, z, r) => solidAt(x - r, z - r) || solidAt(x + r, z - r) || solidAt(x - r, z + r) || solidAt(x + r, z + r);

function instanced(geo, mat, n, shadow = true) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.count = 0;
  m.castShadow = shadow; m.receiveShadow = true; return m;
}
function put(m, x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, color = null, rx = 0, rz = 0) {
  dm.position.set(x, y, z); dm.rotation.set(rx, ry, rz); dm.scale.set(sx, sy, sz); dm.updateMatrix();
  m.setMatrixAt(m.count, dm.matrix); if (color) m.setColorAt(m.count, color); m.count++;
}

function buildLevel(data, sin) {
  if (L) { scene.remove(L.group); L.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
  const group = new THREE.Group(); scene.add(group);
  const lists = { wall: [], tree: [], floor: [], moss: [], grass: [], pillar: [], T: [], R: [] };
  const isOpen = c => c && c !== '#', indoor = c => c && '.,~PB'.includes(c);
  for (let j = 0; j < data.H; j++) for (let i = 0; i < data.W; i++) {
    const c = data.g[j][i];
    if (c === '#') {
      // walls next to clearings become thick tree lines; everything else is stone wall
      let edge = false, nearIn = false, nearOut = false;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const n = data.g[j + b]?.[i + a]; if (isOpen(n)) edge = true; if (indoor(n)) nearIn = true; if (n === 'g' || n === 'T' || n === 'R') nearOut = true; }
      if (edge) (nearOut && !nearIn ? lists.tree : lists.wall).push([i, j]);
      continue;
    }
    (c === '~' ? lists.moss : 'gTR'.includes(c) ? lists.grass : lists.floor).push([i, j]);
    if (c === 'P') lists.pillar.push([i, j]);
    if (c === 'T') lists.T.push([i, j]);
    if (c === 'R') lists.R.push([i, j]);
  }
  const col = new THREE.Color();
  // stone walls: uneven heights, some with battlements, every block a slightly different shade
  const walls = instanced(G.box, MAT.wall, lists.wall.length * 2);
  lists.wall.forEach(([i, j]) => {
    const h = WH + rand(-0.3, 0.9), v = rand(0.8, 1.15);
    put(walls, i * S, h / 2, j * S, 0, S, h, S, col.setRGB(v, v, v));
    if (Math.random() < 0.35) put(walls, i * S + rand(-0.4, 0.4), h + 0.25, j * S + rand(-0.4, 0.4), 0, 0.7, 0.5, 0.7, col.setRGB(v * 0.9, v * 0.9, v * 0.9));
  });
  // floor tiles with thin gaps and tiny height steps, so the floor reads as laid stone
  const tileGeo = new THREE.PlaneGeometry(S * 0.95, S * 0.95).rotateX(-Math.PI / 2);
  const groundGeo = new THREE.PlaneGeometry(S, S).rotateX(-Math.PI / 2);
  [['floor', tileGeo, MAT.floor], ['moss', groundGeo, MAT.moss], ['grass', groundGeo, MAT.grass]].forEach(([k, geo, mat]) => {
    const m = instanced(geo, mat, lists[k].length, false);
    lists[k].forEach(([i, j]) => { const v = rand(0.82, 1.12); put(m, i * S, k === 'floor' ? rand(0, 0.04) : 0, j * S, Math.floor(Math.random() * 4) * Math.PI / 2, 1, 1, 1, col.setRGB(v, v, v)); });
    group.add(m);
  });
  group.add(walls);
  // dark grout under the tiles, so the gaps between stones read as joints instead of holes
  const under = new THREE.Mesh(new THREE.PlaneGeometry(data.W * S, data.H * S).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(sin.floor).multiplyScalar(0.25), roughness: 1 }));
  under.position.set((data.W - 1) * S / 2, -0.04, (data.H - 1) * S / 2); under.receiveShadow = true; group.add(under);
  const pil = instanced(pillarGeo, MAT.pillar, lists.pillar.length);
  lists.pillar.forEach(([i, j]) => put(pil, i * S, 0, j * S, rand(0, 6)));
  group.add(pil);

  // trees: several kinds per sin, each one sized, turned and tinted differently
  const kinds = sin.trees.map(t => ({ t, m: instanced(treeGeo(t, sin), vcMat, lists.tree.length * 2 + lists.T.length) }));
  const plant = (x, z, big) => {
    const k = pick(kinds), sc = (big ? 1.15 : 0.95) * rand(0.8, 1.25), v = rand(0.8, 1.2);
    put(k.m, x, 0, z, rand(0, 6.28), sc, sc * rand(0.85, 1.25), sc, col.setRGB(v, v * rand(0.92, 1.08), v), rand(-0.07, 0.07), rand(-0.07, 0.07));
  };
  lists.tree.forEach(([i, j]) => { plant(i * S + rand(-0.5, 0.5), j * S + rand(-0.5, 0.5), true); if (Math.random() < 0.6) plant(i * S + rand(-0.9, 0.9), j * S + rand(-0.9, 0.9), false); });
  lists.T.forEach(([i, j]) => plant(i * S, j * S, true));
  kinds.forEach(k => group.add(k.m));
  // rocks and broken ruins inside clearings
  const ruins = [0, 1, 2].map(() => instanced(ruinGeo(sin), vcMat, lists.R.length)), rocks = instanced(propGeo('rock', sin), vcMat, lists.R.length + 40);
  lists.R.forEach(([i, j]) => { if (Math.random() < 0.55) put(pick(ruins), i * S, 0, j * S, rand(0, 6.28)); else put(rocks, i * S, 0, j * S, rand(0, 6.28), rand(0.9, 1.4)); });
  group.add(...ruins);
  // scattered pebbles on the grass edges add small detail
  lists.grass.forEach(([i, j]) => { if (Math.random() < 0.05 && rocks.count < lists.R.length + 40) put(rocks, i * S + rand(-0.8, 0.8), -0.05, j * S + rand(-0.8, 0.8), rand(0, 6), rand(0.2, 0.4)); });
  group.add(rocks);

  // decor: clusters of small scenes in the clearings (ponds with reeds, logs, camps, webs)
  if (sin.decor) {
    const nz = (i, j) => Math.sin(i * 0.55 + data.W) * Math.cos(j * 0.47 - data.H) + Math.sin((i + j) * 0.31);
    lists.grass.forEach(([i, j]) => {
      if (Math.hypot(i - data.start[0], j - data.start[1]) < 2.5) return;
      if (data.g[j][i] !== 'g' || Math.random() > sin.decorDensity * (nz(i, j) > 0.4 ? 2.2 : 0.5)) return;
      data.props.push({ type: pick(sin.decor), i, j, out: true });
    });
  }
  // props: one instanced mesh per kind; glowing bits (lamps, gold, embers) get their own glow mesh
  const glowPos = [];
  const byType = {};
  data.props.forEach(p => (byType[p.type] ||= []).push(p));
  Object.entries(byType).forEach(([type, list]) => {
    const m = instanced(propGeo(type, sin), vcMat, list.length);
    list.forEach(p => {
      const x = p.i * S + rand(-0.5, 0.5), z = p.j * S + rand(-0.5, 0.5), ry = rand(0, 6.28);
      put(m, x, 0, z, ry, rand(0.85, 1.15));
      if (GLOWS[type]) { const [gx, gy, gz] = GLOWS[type]; glowPos.push([x + Math.cos(-ry) * gx - Math.sin(-ry) * gz, gy, z + Math.sin(-ry) * gx + Math.cos(-ry) * gz, type]); }
    });
    group.add(m);
  });
  const glows = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 8, 6), glowMat, Math.max(1, glowPos.length));
  glowPos.forEach(([x, y, z, type], k) => { dm.position.set(x, y, z); dm.rotation.set(0, 0, 0); dm.scale.setScalar(type === 'lantern' ? 1.3 : 0.8); dm.updateMatrix(); glows.setMatrixAt(k, dm.matrix); glows.setColorAt(k, col.setRGB(...(type === 'gold' ? [3.4, 2.6, 0.8] : type === 'ember' ? [4, 1.4, 0.3] : sin.accent))); });
  glows.count = glowPos.length; group.add(glows);

  const braziers = data.braziers.map(([i, j]) => {
    const x = i * S, z = j * S, bowl = new THREE.Mesh(brazierGeo, vcMat); bowl.position.set(x, 0, z); bowl.castShadow = true;
    const f = new THREE.Mesh(flame.geo, flame.mat); f.position.set(x, 1.35, z);
    group.add(bowl, f); return { x, z, flame: f, d: 0 };
  });
  glowPos.forEach(([x, , z, type]) => { if (type === 'lantern') braziers.push({ x, z, flame: null, d: 0 }); });

  // grass: dense blades in clearings, a few on moss, white and coloured flowers sprinkled in
  const bl = [];
  lists.grass.forEach(([i, j]) => { for (let k = 0; k < 26; k++) bl.push([i, j, 1]); });
  lists.moss.forEach(([i, j]) => { for (let k = 0; k < 7; k++) bl.push([i, j, 0]); });
  if (bl.length > 24000) { bl.sort(() => Math.random() - 0.5); bl.length = 24000; }
  const blades = new THREE.InstancedMesh(bladeGeo, bladeMat, Math.max(1, bl.length)); blades.count = bl.length; blades.receiveShadow = true;
  bl.forEach(([i, j, out], k) => {
    dm.position.set(i * S + rand(-1, 1), 0, j * S + rand(-1, 1)); dm.rotation.set(0, rand(0, 3), 0);
    const fl = out && Math.random() < 0.07;   // little white flowers, a few coloured ones
    dm.scale.set(1, fl ? 0.55 : out ? rand(0.6, 1.5) : rand(0.4, 1), 1); dm.updateMatrix(); blades.setMatrixAt(k, dm.matrix);
    if (fl) col.setRGB(...(Math.random() < 0.8 ? [1.4, 1.4, 1.3] : pick([[1.4, 0.8, 1.1], [0.9, 1.1, 1.5], [1.5, 1.3, 0.6]])));
    else col.copy(hsl(sin.grassHue + rand(-0.04, 0.05), sin.grassSat, out ? rand(0.16, 0.36) : rand(0.14, 0.26)));
    blades.setColorAt(k, col);
  });
  group.add(blades);

  // the portal down: hidden until this floor's boss has been dealt with
  const [si, sj] = data.stairs;
  const portal = new THREE.Group(); portal.position.set(si * S, 0, sj * S); portal.visible = false;
  const ringA = new THREE.Mesh(ring, MAT.portal); ringA.rotation.x = -Math.PI / 2; ringA.position.y = 0.08;
  const ringB = new THREE.Mesh(ring, MAT.portal); ringB.position.y = 1.1;
  portal.add(ringA, ringB); group.add(portal);

  L = { ...data, sin, group, braziers, portal, ringB, enemies: [], shards: [], npcs: [], boss: null, open: false, seen: new Uint8Array(data.W * data.H) };
  data.spawns.forEach(s => spawnEnemy(s.tier, s.i * S, s.j * S));
  data.npcs.forEach(n => spawnNpc(n.i * S, n.j * S));
  spawnBoss(si * S, sj * S);
}

// ---------- Player: a knight with a helm, plume, cape, tabard, shield and sword ----------
const player = new THREE.Group(); scene.add(player);
const pMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
const STEEL = 0xc8ccd6, STEEL_D = 0x8a8f9c, RED = 0xb8262a, RED_D = 0x7a1418, GOLD = 0xe0b040, LEATHER = 0x5a3a24;
const part = (parts, mat = pMat) => { const m = new THREE.Mesh(merge(parts), mat); m.castShadow = true; return m; };
const rig = new THREE.Group(); rig.scale.setScalar(1.5); player.add(rig);   // drawn larger than the world, so he reads at a distance
const torso = part([
  paint(at(new THREE.CylinderGeometry(0.27, 0.22, 0.55, 10), 0, 1.12, 0), STEEL, 0.12),            // breastplate
  paint(at(G.cyl, 0, 1.42, 0, 0, 0, 0, 0.36, 0.1, 0.36), STEEL_D),                                  // gorget
  paint(at(G.sph, -0.3, 1.36, 0, 0, 0, 0.3, 0.44, 0.32, 0.48), STEEL, 0.1),                         // pauldrons
  paint(at(G.sph, 0.3, 1.36, 0, 0, 0, -0.3, 0.44, 0.32, 0.48), STEEL, 0.1),
  paint(at(G.box, 0, 0.84, 0, 0, 0, 0, 0.5, 0.12, 0.32), LEATHER),                                  // belt
  paint(at(G.box, 0, 0.84, 0.165, 0, 0, 0, 0.09, 0.09, 0.02), GOLD),                                // buckle
  paint(at(G.box, 0, 0.62, 0.17, 0, 0, 0, 0.42, 0.5, 0.04), RED, 0.1),                              // tabard
  paint(at(G.box, 0, 1.08, 0.235, 0, 0, 0, 0.36, 0.42, 0.02), RED, 0.1),
  paint(at(G.box, 0, 0.85, 0.25, 0, 0, 0, 0.07, 0.95, 0.02), GOLD),                                 // gold cross on the chest
  paint(at(G.box, 0, 1.12, 0.25, 0, 0, 0, 0.3, 0.06, 0.02), GOLD),
]);
const head = new THREE.Group(); head.position.y = 1.5;
head.add(part([
  paint(at(G.cyl, 0, 0.12, 0, 0, 0, 0, 0.38, 0.32, 0.38), STEEL, 0.1),                              // great helm
  paint(at(G.sph, 0, 0.28, 0, 0, 0, 0, 0.38, 0.24, 0.38), STEEL),
  paint(at(G.box, 0, 0.14, 0.185, 0, 0, 0, 0.28, 0.04, 0.03), 0x101014),                            // visor slit
  paint(at(G.box, 0, 0.06, 0.19, 0, 0, 0, 0.04, 0.16, 0.02), 0x101014),
  paint(at(new THREE.TorusGeometry(0.19, 0.02, 4, 14), 0, 0.27, 0, Math.PI / 2, 0, 0), GOLD),       // crown band
  paint(at(G.cone, 0, 0.5, -0.06, -0.5, 0, 0, 0.16, 0.42, 0.16), RED, 0.2),                         // plume
  paint(at(G.cone, 0, 0.42, -0.2, -1.1, 0, 0, 0.13, 0.36, 0.13), RED_D, 0.2),
]));
const cape = new THREE.Group(); cape.position.set(0, 1.42, -0.17);
cape.add(part([paint(at(G.box, 0, -0.46, 0, 0, 0, 0, 0.56, 0.92, 0.035), RED_D, 0.15), paint(at(G.box, 0, -0.9, 0.0, 0, 0, 0, 0.58, 0.05, 0.04), GOLD)]));
const limb = (x, y, parts) => { const g = new THREE.Group(); g.position.set(x, y, 0); g.add(part(parts)); return g; };
const legL = limb(-0.13, 0.78, [paint(at(G.cyl, 0, -0.17, 0, 0, 0, 0, 0.24, 0.34, 0.24), STEEL_D), paint(at(G.sph, 0, -0.34, 0.03, 0, 0, 0, 0.17), STEEL), paint(at(G.cyl, 0, -0.5, 0, 0, 0, 0, 0.2, 0.32, 0.2), STEEL), paint(at(G.box, 0, -0.71, 0.05, 0, 0, 0, 0.2, 0.14, 0.32), LEATHER)]);
const legR = legL.clone(); legR.position.x = 0.13;
const armGeo = [paint(at(G.cyl, 0, -0.14, 0, 0, 0, 0, 0.17, 0.28, 0.17), STEEL_D), paint(at(G.sph, 0, -0.3, 0, 0, 0, 0, 0.15), STEEL), paint(at(G.cyl, 0, -0.44, 0, 0, 0, 0, 0.18, 0.26, 0.18), STEEL), paint(at(G.sph, 0, -0.6, 0.02, 0, 0, 0, 0.15), LEATHER)];
const armL = limb(-0.36, 1.32, armGeo.map(g => g.clone())), armR = limb(0.36, 1.32, armGeo);
// heater shield: red field, steel rim, gold cross
const heater = new THREE.Shape(); heater.moveTo(-0.26, 0.3); heater.lineTo(0.26, 0.3); heater.lineTo(0.26, 0.02); heater.quadraticCurveTo(0.22, -0.26, 0, -0.4); heater.quadraticCurveTo(-0.22, -0.26, -0.26, 0.02); heater.closePath();
const shieldGeo = (sc, depth) => new THREE.ExtrudeGeometry(heater, { depth, bevelEnabled: false }).scale(sc, sc, 1);
const shieldMesh = part([paint(at(shieldGeo(1.08, 0.04), 0, 0, -0.02), STEEL_D), paint(at(shieldGeo(0.95, 0.05), 0, 0, 0.0), RED, 0.1), paint(at(G.box, 0, -0.03, 0.055, 0, 0, 0, 0.07, 0.6, 0.02), GOLD), paint(at(G.box, 0, 0.1, 0.055, 0, 0, 0, 0.42, 0.07, 0.02), GOLD)]);
shieldMesh.position.set(-0.1, -0.42, 0.08); shieldMesh.rotation.y = -1.25; armL.add(shieldMesh);
rig.add(torso, head, cape, legL, legR, armL, armR);
const steel = (geo, c = STEEL) => paint(geo, c, 0.08);
const WEAPON_MESH = {
  sword: () => part([steel(at(G.cyl, 0, 0, 0.0, Math.PI / 2, 0, 0, 0.06, 0.18, 0.06), LEATHER), steel(at(G.box, 0, 0, 0.1, 0, 0, 0, 0.26, 0.05, 0.05), GOLD), steel(at(G.box, 0, 0, 0.56, 0, 0, 0, 0.07, 0.025, 0.86), 0xe8eef8), steel(at(G.cone, 0, 0, 1.03, Math.PI / 2, 0, 0, 0.07, 0.1, 0.025), 0xe8eef8), steel(at(G.sph, 0, 0, -0.1, 0, 0, 0, 0.07), GOLD)]),
  hooked: () => part([-0.12, 0.12].flatMap(x => [steel(at(G.cyl, x, 0, 0, Math.PI / 2, 0, 0, 0.05, 0.16, 0.05), LEATHER), steel(at(new THREE.TorusGeometry(0.32, 0.03, 4, 12, Math.PI * 1.3), x, 0, 0.42, Math.PI / 2, 0, 0), 0x9ad8b0)])),
  hammer: () => part([steel(at(G.cyl, 0, 0, 0.35, Math.PI / 2, 0, 0, 0.06, 1.1, 0.06), LEATHER), steel(at(G.box, 0, 0, 0.92, 0, 0, 0, 0.5, 0.3, 0.3), 0x6a6a74), steel(at(G.box, 0, 0, 0.92, 0, 0, 0, 0.52, 0.06, 0.32), GOLD)]),
  whip: () => part([steel(at(G.cyl, 0, 0, 0, Math.PI / 2, 0, 0, 0.05, 0.2, 0.05), LEATHER), steel(at(G.cone, 0.12, 0, 0.18, 0, 0, -1.2, 0.08, 0.34, 0.03), 0xd0d4e0), ...[0, 1, 2, 3, 4, 5].map(k => steel(at(new THREE.TorusGeometry(0.05, 0.015, 4, 8), 0, 0, 0.2 + k * 0.12, 0, k % 2 ? Math.PI / 2 : 0, 0), STEEL_D))]),
  oathblade: () => part([steel(at(G.cyl, 0, 0, 0, Math.PI / 2, 0, 0, 0.06, 0.24, 0.06), 0xf0e0b0), steel(at(G.box, 0, 0, 0.13, 0, 0, 0, 0.36, 0.06, 0.06), GOLD), steel(at(G.box, 0, 0, 0.78, 0, 0, 0, 0.12, 0.03, 1.2), 0xfaf4e0)]),
};
let weaponMesh = null;
markChar(rig);
const plight = new THREE.PointLight(0xffe0b0, 5, 11, 1.5); plight.position.y = 2.4; plight.layers.enableAll(); player.add(plight);
const P = {
  hp: 100, hpMax: 100, mp: 60, mpMax: 60, dash: 2, dashMax: 2, dashT: 0, dashRate: 1.2, dmgMul: 1, spellMul: 1, luck: 0,
  inv: 0, flash: 0, cd: 0, combo: 0, lastHit: 0, dashing: 0, face: new THREE.Vector3(0, 0, 1), aim: new THREE.Vector3(0, 0, 1), dashDir: new THREE.Vector3(),
  block: false, spCd: {}, walk: 0, swing: 0, swingY: 0,
};
function setWeapon(id) {
  if (weaponMesh) armR.remove(weaponMesh);
  weaponMesh = WEAPON_MESH[id](); weaponMesh.position.set(0, -0.6, 0.04); armR.add(weaponMesh); markChar(weaponMesh);
  shieldMesh.visible = !WEAPONS[id].twoHanded;
}
function derive() {
  const s = profile.stats;
  P.hpMax = 100 + s.vigor * 20; P.mpMax = 60 + s.mind * 10;
  P.dashMax = 2 + Math.floor(s.endurance / 4); P.dashRate = 1.2 - s.endurance * 0.05;
  P.dmgMul = 1 + s.strength * 0.12; P.spellMul = 1 + s.intel * 0.12; P.luck = s.luck;
  setWeapon(profile.weapon);
}

// ---------- Creatures: enemy shapes from the sin data ----------
function creatureGeo(shape, color) {
  const c = new THREE.Color(color), dk = c.clone().multiplyScalar(0.6);
  switch (shape) {
    case 'orb': return merge([paint(lumpy(at(G.ball, 0, 1.1, 0, 0, 0, 0, 0.9), 0.1), c, 0.2), paint(at(new THREE.TorusGeometry(0.62, 0.05, 4, 16), 0, 1.1, 0, Math.PI / 2.4, 0, 0), dk), paint(at(G.cone, 0, 0.45, 0, Math.PI, 0, 0, 0.35, 0.6, 0.35), dk)]);
    case 'rat': return merge([paint(at(G.sph, 0, 0.42, 0, 0, 0, 0, 0.9, 0.65, 1.4), c, 0.2), paint(at(G.sph, 0, 0.5, 0.75, 0, 0, 0, 0.5, 0.42, 0.6), c), paint(at(G.cone, 0, 0.5, 1.1, Math.PI / 2, 0, 0, 0.2, 0.3, 0.2), dk), paint(at(G.cyl, 0, 0.3, -0.95, 1.2, 0, 0, 0.06, 0.9, 0.06), dk), paint(at(G.cone, -0.18, 0.78, 0.7, 0, 0, 0, 0.16, 0.25, 0.16), dk), paint(at(G.cone, 0.18, 0.78, 0.7, 0, 0, 0, 0.16, 0.25, 0.16), dk)]);
    case 'imp': return merge([paint(at(G.cyl, 0, 0.6, 0, 0, 0, 0, 0.5, 0.75, 0.42), c, 0.2), paint(at(G.sph, 0, 1.18, 0, 0, 0, 0, 0.55), c), paint(at(G.cone, -0.32, 1.42, 0, 0, 0, 0.8, 0.12, 0.45, 0.12), dk), paint(at(G.cone, 0.32, 1.42, 0, 0, 0, -0.8, 0.12, 0.45, 0.12), dk), paint(at(G.box, 0.38, 0.7, 0.2, 0.4, 0, 0, 0.1, 0.6, 0.1), 0x5a4a3a)]);
    case 'chest': return merge([paint(at(G.box, 0, 0.35, 0, 0, 0, 0, 1.1, 0.7, 0.8), c, 0.15), paint(at(G.box, 0, 0.85, -0.15, -0.5, 0, 0, 1.12, 0.22, 0.82), dk), paint(at(G.box, 0, 0.35, 0, 0, 0, 0, 1.14, 0.12, 0.84), 0xd9a94a), ...[-0.35, -0.12, 0.12, 0.35].map(x => paint(at(G.cone, x, 0.72, 0.36, Math.PI, 0, 0, 0.1, 0.18, 0.1), 0xf0e8d8))]);
    case 'statue': return merge([paint(at(G.box, 0, 0.2, 0, 0, 0, 0, 0.9, 0.4, 0.9), dk, 0.1), paint(at(G.cyl, 0, 1.0, 0, 0, 0, 0, 0.6, 1.3, 0.5), c, 0.15), paint(at(G.sph, 0, 1.85, 0, 0, 0, 0, 0.45), c), paint(at(G.box, 0, 1.2, 0, 0, 0, 0, 1.3, 0.2, 0.25), c)]);
  }
  // robe: a hooded figure with sleeves and a ragged hem
  return merge([paint(at(new THREE.ConeGeometry(0.55, 1.7, 10, 1, true), 0, 0.95, 0), c, 0.2), paint(at(G.sph, 0, 1.85, 0, 0, 0, 0, 0.66), c), paint(at(G.cone, 0, 2.15, -0.12, -0.4, 0, 0, 0.3, 0.4, 0.3), dk),
    paint(at(G.cyl, -0.42, 1.25, 0.1, 0.5, 0, 0.3, 0.16, 0.8, 0.16), dk), paint(at(G.cyl, 0.42, 1.25, 0.1, 0.5, 0, -0.3, 0.16, 0.8, 0.16), dk), paint(at(G.box, 0, 1.85, 0.2, 0, 0, 0, 0.42, 0.3, 0.1), 0x0a0a0e)]);
}
const EYE = { robe: [1.88, 0.27, 0.11], orb: [1.18, 0.42, 0.13], rat: [0.58, 0.95, 0.12], imp: [1.22, 0.24, 0.12], chest: [0.68, 0.42, 0.25], statue: [1.88, 0.22, 0.11] };
const eyeGeo = new THREE.SphereGeometry(0.07, 6, 6), geoCache = new Map();
function makeCreature(def, scale) {
  const key = def.shape + def.color;
  if (!geoCache.has(key)) geoCache.set(key, creatureGeo(def.shape, def.color));
  const g = new THREE.Group(), body = new THREE.Mesh(geoCache.get(key), vcMat); body.castShadow = true;
  const eyeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(...def.eye) });
  const [ey, ez, ex] = EYE[def.shape] || EYE.robe;
  const e1 = new THREE.Mesh(eyeGeo, eyeM), e2 = new THREE.Mesh(eyeGeo, eyeM);
  e1.position.set(-ex, ey, ez); e2.position.set(ex, ey, ez);
  g.add(body, e1, e2); g.scale.setScalar(scale * 1.3);   // creatures are drawn a bit larger, like the knight
  markChar(g);
  return { g, eyeM };
}
const crown = merge([paint(at(G.cyl, 0, 0, 0, 0, 0, 0, 0.62, 0.18, 0.62), 0xffd060), ...[0, 1, 2, 3, 4].map(k => paint(at(G.cone, Math.cos(k * 1.256) * 0.27, 0.2, Math.sin(k * 1.256) * 0.27, 0, 0, 0, 0.12, 0.3, 0.12), 0xffd060))]);

const TIER = [
  { hp: 14, speed: 4.4, r: 0.3, dmg: 6, scale: 0.65, shards: 1, reach: 0.8 },
  { hp: 30, speed: 3.0, r: 0.4, dmg: 10, scale: 1, shards: 1, reach: 1.0 },
  { hp: 80, speed: 2.0, r: 0.6, dmg: 18, scale: 1.45, shards: 3, reach: 1.3 },
];
function spawnEnemy(tier, x, z, awake = false) {
  const def = L.sin.mobs[tier], T = TIER[tier], c = makeCreature(def, T.scale);
  c.g.position.set(x, 0, z); L.group.add(c.g);
  const hp = Math.ceil(T.hp * (1 + run.floor * 0.28));
  const e = { tier, def, T, ...c, hp, max: hp, hurt: 0, wind: 0, atk: Math.random() + 0.5, kx: 0, kz: 0, awake, bob: Math.random() * 6, slow: 0, stun: 0, charm: 0, ranged: !!def.ranged };
  L.enemies.push(e); return e;
}
function spawnBoss(x, z) {
  const def = L.sin.boss, c = makeCreature(def, 2.1);
  if (def.king) { const cr = new THREE.Mesh(crown, vcMat); cr.position.y = 2.3; c.g.add(cr); markChar(cr); }
  c.g.position.set(x, 0, z); L.group.add(c.g);
  const hp = Math.round(380 * (1 + run.floor * 0.3) * (def.king ? 1.4 : 1));
  L.boss = { boss: true, def, T: { r: 0.9, dmg: 22, speed: 2.6, reach: 2.4, shards: 0 }, ...c, hp, max: hp, hurt: 0, wind: 0, atk: 1, kx: 0, kz: 0, awake: false, bob: 0, slow: 0, stun: 0, charm: 0, slam: 4, adds: 0, beaten: false };
  L.enemies.push(L.boss);
}
// strangers: hooded travellers with a cloak, a satchel and a lantern on a staff
const CLOAK = 0x6a5a48, CLOAK_D = 0x4a3a2a;
const npcGeo = merge([
  paint(at(new THREE.ConeGeometry(0.5, 1.5, 12), 0, 0.75, 0), CLOAK, 0.2),                         // robe
  paint(at(G.sph, 0, 1.38, 0, 0, 0, 0, 0.78, 0.4, 0.7), CLOAK_D, 0.15),                           // shoulder cloak
  paint(at(G.sph, 0, 1.68, 0, 0, 0, 0, 0.52, 0.56, 0.52), CLOAK_D, 0.15),                         // hood
  paint(at(G.cone, 0, 1.82, -0.24, -1.2, 0, 0, 0.22, 0.45, 0.22), CLOAK_D),                       // hood tip
  paint(at(G.sph, 0, 1.64, 0.16, 0, 0, 0, 0.32, 0.34, 0.2), 0x1a1410),                             // shadowed face
  paint(at(G.cyl, -0.33, 1.1, 0.08, 0.3, 0, 0.25, 0.16, 0.6, 0.16), CLOAK),                       // sleeves
  paint(at(G.cyl, 0.33, 1.15, 0.12, 0.6, 0, -0.3, 0.16, 0.55, 0.16), CLOAK),
  paint(at(G.box, -0.28, 0.85, 0.12, 0, 0, 0.2, 0.26, 0.3, 0.14), 0x8a6a3a),                      // satchel
  paint(at(G.box, 0, 1.0, 0.0, 0, 0, 0.9, 0.06, 1.1, 0.06), 0x3a2a1a),                            // strap
  paint(at(G.cyl, 0.48, 1.0, 0.35, 0, 0, 0, 0.06, 2.0, 0.06), 0x3a3028),                          // staff
  paint(at(G.box, 0.48, 1.98, 0.35, 0, 0, 0, 0.12, 0.05, 0.12), 0x2a2420),
]);
function spawnNpc(x, z) {
  const g = new THREE.Group(), m = new THREE.Mesh(npcGeo, vcMat); m.castShadow = true;
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.6, 1.2) })); lamp.position.set(0.48, 1.85, 0.35);
  g.add(m, lamp); g.position.set(x, 0, z); g.scale.setScalar(1.35); markChar(g); L.group.add(g);
  // each stranger on a floor is a different encounter, so its name can float over them before you talk
  const all = ENCOUNTERS[L.sin.id].map((_, i) => i), taken = L.npcs.map(n => n.idx);
  const free = all.filter(i => !taken.includes(i) && !run.met.has(L.sin.id + i));
  const idx = pick(free.length ? free : all.filter(i => !taken.includes(i)).length ? all.filter(i => !taken.includes(i)) : all);
  L.npcs.push({ g, x, z, met: false, idx, name: ENCOUNTERS[L.sin.id][idx].who });
}

// ---------- Shards, particles, projectiles, fields ----------
const shardGeo = new THREE.OctahedronGeometry(0.16);
function dropShards(pos, n) {
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(shardGeo, MAT.shard); m.position.set(pos.x + rand(-0.5, 0.5), 0.6, pos.z + rand(-0.5, 0.5));
    L.group.add(m); L.shards.push({ m, t: Math.random() * 6 });
  }
}
const N = 2400, ppos = new Float32Array(N * 3), pcol = new Float32Array(N * 3), pd = [];
for (let i = 0; i < N; i++) { pd.push({ life: 0 }); ppos[i * 3 + 1] = -99; }
const pg = new THREE.BufferGeometry();
pg.setAttribute('position', new THREE.BufferAttribute(ppos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(pcol, 3));
const pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
pts.frustumCulled = false; scene.add(pts);
let pi = 0;
function emit(x, y, z, vx, vy, vz, life, r, g, b, drag = 1) { const p = pd[pi]; pi = (pi + 1) % N; Object.assign(p, { x, y, z, vx, vy, vz, life, max: life, r, g, b, drag }); }
function puff(v, n, spd, life, r, g, b, up = 0) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, e = Math.random() * 2 - 1, s = spd * (0.3 + Math.random()), q = Math.sqrt(1 - e * e);
    emit(v.x, v.y, v.z, Math.cos(a) * s * q, e * s + up, Math.sin(a) * s * q, life * (0.5 + Math.random() * 0.7), r, g, b);
  }
}
function ringFx(x, z, r, n, c, y = 0.3, life = 0.6) { for (let i = 0; i < n; i++) { const a = i / n * 6.283; emit(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 0, 0.4, 0, life, ...c); } }
const shots = [], fields = [];
const shotGeo = new THREE.SphereGeometry(0.18, 8, 6);
function fireShot(from, dir, dmg, speed = 7) {
  const m = new THREE.Mesh(shotGeo, MAT.shot); m.position.set(from.x, 1.1, from.z); L.group.add(m);
  shots.push({ m, vx: dir.x * speed, vz: dir.z * speed, dmg, life: 3, mine: false });
}

// ---------- Run state ----------
const run = { floor: 0, time: 0, kills: 0, shards: 0, sinPts: {}, sinTotal: 0, faction: { kingdom: 0, rebels: 0 }, killed: [], spared: [], met: new Set(), over: true, sel: 0 };
let mode = 'camp', shake = 0, hitStop = 0, slowFx = 0, decoy = null;
const pending = [];
const fmt = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ---------- Spells (Q) ----------
function spells() {
  return Object.entries(SPELLS).filter(([, s]) => s.sin && run.sinPts[s.sin] > 0).map(([id, s]) => ({ id, ...s, pts: run.sinPts[s.sin] }));
}
function curSpell() { const l = spells(); if (!l.length) return null; run.sel = Math.max(0, Math.min(run.sel, l.length - 1)); return l[run.sel]; }
function cycleSpell(d) { const l = spells(); if (!l.length) { UI.toast('No spells yet'); return; } run.sel = (run.sel + d + l.length) % l.length; UI.toast(`${l[run.sel].icon} ${l[run.sel].name}`); }

// ---------- Combat ----------
function hurtEnemy(e, d, from, push = 1.2) {
  if (e.hp <= 0 || e.beaten) return;
  e.hp -= d; e.hurt = 0.18; e.awake = true; if (!e.boss) e.wind = 0;
  const v = e.g.position.clone(); v.y = 1.1;
  puff(v, 16, 4, 0.45, ...e.def.eye.map(c => c * 0.8));
  const dir = e.g.position.clone().sub(from).setY(0).normalize(), k = push / (e.boss ? 6 : e.tier === 2 ? 2.5 : 1);
  e.kx = dir.x * k * 9; e.kz = dir.z * k * 9;
  if (e.hp > 0) return;
  if (e.boss) { e.hp = 0; e.beaten = true; e.wind = 0; hitStop = 0.25; shake = 0.5; puff(v, 160, 5, 1.4, ...e.def.eye, 1); UI.bossBar(null); bossBeaten(); return; }
  puff(v, 80, 5, 1.1, ...e.def.eye, 0.8);
  e.g.visible = false; run.kills++;
  P.mp = Math.min(P.mpMax, P.mp + 4);
  dropShards(e.g.position, e.T.shards + (Math.random() < P.luck * 0.08 ? 1 : 0));
  hitStop = Math.max(hitStop, 0.05); shake = Math.max(shake, 0.12);
}
function hurtPlayer(d, from, src = null) {
  if (P.inv > 0 || run.over || mode !== 'play') return;
  const toSrc = from.clone().sub(player.position).setY(0);
  if (P.block && (toSrc.lengthSq() < 0.01 || toSrc.normalize().dot(P.face) > 0.1)) {
    // a hit from the front lands on the shield: no damage, a small shove back
    puff(player.position.clone().addScaledVector(P.face, 0.7).setY(1.1), 24, 3, 0.35, 2.2, 2.2, 2.4);
    const push = P.face.clone().multiplyScalar(-0.3);
    if (!blocked(player.position.x + push.x, player.position.z + push.z, 0.38)) player.position.add(push);
    P.inv = 0.2; shake = Math.max(shake, 0.1); return 'blocked';
  }
  P.hp -= d; P.inv = 0.5; P.flash = 0.35; shake = Math.max(shake, 0.25);
  puff(player.position.clone().setY(1), 25, 3, 0.5, 4, 0.4, 0.3);
  const dir = player.position.clone().sub(from).setY(0).normalize().multiplyScalar(0.6);
  if (!blocked(player.position.x + dir.x, player.position.z + dir.z, 0.38)) player.position.add(dir);
  if (P.hp <= 0) { puff(player.position.clone().setY(1), 220, 5, 1.4, 3, 2.5, 2, 1); player.visible = false; endRun(); }
}
function strike() {
  if (P.cd > 0 || P.block) return;
  const w = WEAPONS[profile.weapon], now = clock.elapsedTime;
  P.combo = now - P.lastHit < 0.65 ? (P.combo % 3) + 1 : 1; P.lastHit = now;
  const big = P.combo === 3;
  P.cd = w.cd * (big ? 1.6 : 1);
  P.face.copy(P.aim);
  const o = player.position, f = P.face, arc = w.arc * (big ? 1.4 : 1), range = w.range * (big ? 1.2 : 1);
  const n = big ? 110 : 55, a0 = Math.atan2(f.z, f.x);
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n - 0.5) * arc, r = range * rand(0.55, 0.85);
    emit(o.x + Math.cos(a) * r, 0.9 + Math.random() * 0.3, o.z + Math.sin(a) * r, Math.cos(a) * 1.6, 0, Math.sin(a) * 1.6, 0.28, big ? 3 : 1.5, big ? 2.6 : 2.4, big ? 1.2 : 4);
  }
  P.swingY = P.combo === 2 ? 1.3 : -1.3; P.swing = 0.22;
  let hit = false;
  L.enemies.forEach(e => {
    if (e.hp <= 0 || e.beaten || e.charm > 0) return;
    const to = e.g.position.clone().sub(o).setY(0), d = to.length();
    if (d < range + e.T.r && (d < 0.7 || to.normalize().dot(f) > Math.cos(arc / 2))) { hurtEnemy(e, w.dmg * P.dmgMul * (big ? 2 : 1), o.clone(), big ? 1.8 : 1); hit = true; }
  });
  if (hit) { hitStop = Math.max(hitStop, big ? 0.07 : 0.03); shake = Math.max(shake, big ? 0.18 : 0.08); }
}
function dash() {
  if (P.dash < 1 || P.dashing > 0) return;
  P.dash--; P.dashing = 0.18; P.inv = Math.max(P.inv, 0.25);
  const m = moveInput();
  P.dashDir.copy(m.lengthSq() > 0.01 ? m.normalize() : P.face);
}
const living = () => L.enemies.filter(e => e.hp > 0 && !e.beaten);
function aimPoint(maxD) { const d = Math.min(maxD, mouse.has ? Math.hypot(mouse.wx - player.position.x, mouse.wz - player.position.z) : maxD * 0.6); return player.position.clone().addScaledVector(P.aim, d); }
// right click: block with the shield. Two-handed weapons have no shield, so right click uses the weapon's art instead
function block(down) {
  if (!WEAPONS[profile.weapon].twoHanded) { P.block = down; return; }
  if (down) cast({ id: 'art', name: WEAPONS[profile.weapon].art, mana: 20, cd: 3 });
}
function cast(sp = curSpell()) {
  if (!sp) { UI.toast('No spells yet. Sin to gain one.'); return; }
  const o = player.position.clone();
  if ((P.spCd[sp.id] || 0) > 0) return;
  if (P.mp < sp.mana) { UI.toast('Not enough mana', 900); return; }
  P.mp -= sp.mana; P.spCd[sp.id] = sp.cd;
  const pow = P.spellMul * (1 + 0.25 * ((sp.pts || 1) - 1));
  const near = (p, r) => living().filter(e => e.g.position.distanceTo(p) < r);
  switch (sp.id) {
    case 'time':
      near(o, 9).forEach(e => e.slow = 4 * pow); slowFx = 1;
      ringFx(o.x, o.z, 3, 60, [1.2, 1.8, 3.2]); ringFx(o.x, o.z, 6, 90, [1, 1.4, 2.8]); break;
    case 'void': { const p = aimPoint(7); fields.push({ type: 'void', x: p.x, z: p.z, life: 3, r: 4.5, dmg: 14 * pow }); break; }
    case 'mind': {
      const p = aimPoint(8), t = living().filter(e => !e.boss).sort((a, b) => a.g.position.distanceTo(p) - b.g.position.distanceTo(p))[0];
      if (t && t.g.position.distanceTo(o) < 11) { t.charm = 6 * pow; puff(t.g.position.clone().setY(1.5), 50, 2, 1, 3, 1, 2.4, 1); } else { P.mp += sp.mana; P.spCd[sp.id] = 0; UI.say('No one to charm', 700); }
      break;
    }
    case 'mimic':
      decoy = { x: o.x, z: o.z, life: 4, dmg: 30 * pow };
      decoyMesh.position.set(o.x, 0, o.z); decoyMesh.rotation.y = player.rotation.y; decoyMesh.visible = true;
      puff(o.clone().setY(1), 60, 3, 0.6, 1, 3, 1.4); break;
    case 'gravity': { const p = aimPoint(8); fields.push({ type: 'gravity', x: p.x, z: p.z, life: 0.7, r: 5, dmg: 28 * pow }); break; }
    case 'fire':
      for (let i = 0; i < 240; i++) { const a = i / 240 * 6.283, s = rand(8, 9.5); emit(o.x, rand(0.4, 0.8), o.z, Math.cos(a) * s, rand(0.3, 1.1), Math.sin(a) * s, rand(0.9, 1.2), 3.8, 1.6, 0.3, 0.93); }
      plight.intensity = 40; shake = Math.max(shake, 0.2);
      near(o, 6.5).forEach(e => { const d = e.g.position.distanceTo(o); pending.push({ t: d / 9, fn: () => hurtEnemy(e, 28 * pow, o, 2) }); });
      break;
    case 'light': {
      const f = P.aim.clone();
      for (let k = 0; k < 160; k++) { const d = k / 160 * 13; emit(o.x + f.x * d, 1 + rand(-0.1, 0.1), o.z + f.z * d, rand(-0.3, 0.3), rand(0, 1.5), rand(-0.3, 0.3), rand(0.4, 0.7), 3.6, 3.4, 2.4); }
      living().forEach(e => { const to = e.g.position.clone().sub(o).setY(0), along = to.dot(f), side = Math.abs(to.x * f.z - to.z * f.x); if (along > 0 && along < 13 && side < 1.2 + e.T.r) hurtEnemy(e, 35 * pow, o, 1.4); });
      shake = Math.max(shake, 0.15); break;
    }
    case 'art': artMove(profile.weapon, o); break;
  }
}
function artMove(id, o) {
  const f = P.aim.clone(), dmg = P.dmgMul;
  if (id === 'hooked') {
    const t = living().filter(e => { const to = e.g.position.clone().sub(o).setY(0); return to.length() < 9 && to.normalize().dot(f) > 0.7; }).sort((a, b) => a.g.position.distanceTo(o) - b.g.position.distanceTo(o))[0];
    if (!t) { P.mp += 20; P.spCd.art = 0; UI.say('Nothing to hook', 600); return; }
    const end = o.clone().addScaledVector(f, 1.4);
    for (let k = 0; k < 40; k++) { const p = o.clone().lerp(t.g.position, k / 40); emit(p.x, 1, p.z, 0, 0, 0, 0.35, 1, 3, 1.4); }
    if (!t.boss && !blocked(end.x, end.z, t.T.r)) t.g.position.set(end.x, 0, end.z);
    t.stun = 0.7; hurtEnemy(t, 10 * dmg, o, 0);
  } else if (id === 'hammer') {
    const p = o.clone().addScaledVector(f, 2);
    ringFx(p.x, p.z, 1.5, 40, [3.4, 1.6, 0.4]); ringFx(p.x, p.z, 3.2, 70, [3, 1.2, 0.3]); puff(p.clone().setY(0.3), 80, 4, 0.7, 2.6, 1.6, 0.6, 1);
    living().forEach(e => { if (e.g.position.distanceTo(p) < 3.5) { e.stun = 1; hurtEnemy(e, 45 * dmg, p, 2.4); } });
    shake = 0.4; hitStop = 0.08;
  } else if (id === 'whip') {
    [0, 0.25].forEach(t => pending.push({ t, fn: () => { ringFx(player.position.x, player.position.z, 3.6, 80, [2.6, 1.4, 2.8], 1); living().forEach(e => { if (e.g.position.distanceTo(player.position) < 4.2) hurtEnemy(e, 20 * dmg, player.position, 1.4); }); } }));
  } else if (id === 'oathblade') {
    for (let k = 0; k < 9; k++) pending.push({ t: k * 0.05, fn: () => { const r = 1 + k; for (let i = 0; i < 24; i++) { const a = Math.atan2(f.z, f.x) + (i / 24 - 0.5) * 1.6; emit(o.x + Math.cos(a) * r, 1, o.z + Math.sin(a) * r, 0, 0.5, 0, 0.5, 3.4, 3.2, 2.2); } } });
    living().forEach(e => { const to = e.g.position.clone().sub(o).setY(0), d = to.length(); if (d < 10 && to.normalize().dot(f) > 0.6) pending.push({ t: d * 0.05, fn: () => hurtEnemy(e, 40 * dmg, o, 1.6) }); });
  }
}
const decoyMesh = rig.clone(true);
const decoyMat = new THREE.MeshStandardMaterial({ color: 0x60e090, emissive: 0x104020, roughness: 0.6 });
decoyMesh.traverse(o => { if (o.isMesh) o.material = decoyMat; });
decoyMesh.visible = false; scene.add(decoyMesh);

// ---------- Floors, bosses, choices, endings ----------
function enterFloor(f) {
  run.floor = f;
  const sin = SINS[f];
  themeScene(sin);
  buildLevel(generate(f, sin), sin);
  shots.forEach(s => s.m.parent?.remove(s.m)); shots.length = 0; fields.length = 0; decoy = null; decoyMesh.visible = false; pending.length = 0;
  player.position.set(L.start[0] * S, 0, L.start[1] * S); player.visible = true;
  cam.position.set(player.position.x, CAM_UP * camDist, player.position.z + CAM_BACK * camDist);
  UI.bossBar(null);
  UI.say(`${sin.name} · ${sin.place}`, 2200);
}
function newRun() {
  derive();
  Object.assign(run, { floor: 0, time: 0, kills: 0, shards: 0, sinPts: {}, sinTotal: 0, faction: { kingdom: 0, rebels: 0 }, killed: [], spared: [], met: new Set(), over: false, sel: 0 });
  Object.assign(P, { hp: P.hpMax, mp: P.mpMax, dash: P.dashMax, dashT: 0, inv: 1, cd: 0, combo: 0, dashing: 0, block: false, spCd: {}, flash: 0, swing: 0, swingY: 0 });
  UI.hideCamp(); UI.hideOver(); UI.resetHUD(); lastShards = 0;
  document.body.classList.add('playing');
  mode = 'play';
  enterFloor(0);
}
function bankRun() {
  profile.shards += run.shards; profile.runs++;
  profile.best = Math.max(profile.best, run.floor + 1);
  saveProfile();
}
function endRun() {
  if (run.over) return;
  run.over = true; bankRun();
  setTimeout(() => {
    mode = 'over'; document.body.classList.remove('playing');
    UI.showOver({ title: `You fell in ${SINS[run.floor].name}`, text: 'The sins take back what you borrowed. Your shards are safe at camp.',
      stats: `Floor     ${run.floor + 1}/7\nTime      ${fmt(run.time)}\nKills     ${run.kills}\nSin       ${run.sinTotal}\nShards    +${run.shards}  (bank ${profile.shards})` }, toCamp);
  }, 1300);
}
function toCamp() {
  UI.hideOver(); UI.closeDialog(); UI.closeMap(); UI.bossBar(null); UI.prompt(null);
  document.body.classList.remove('playing');
  mode = 'camp'; run.over = true;
  UI.showCamp(profile, {
    buy: id => { const lvl = profile.stats[id], cost = 12 + lvl * 10; if (lvl < 10 && profile.shards >= cost) { profile.shards -= cost; profile.stats[id]++; saveProfile(); } },
    equip: id => { if (profile.weapons.includes(id)) { profile.weapon = id; saveProfile(); setWeapon(id); } },
    mana: style => { profile.manaStyle = style; saveProfile(); },
    descend: newRun,
  });
}
function bossBeaten() {
  const b = L.boss, sin = L.sin;
  if (b.def.king) { setTimeout(kingChoice, 900); return; }
  setTimeout(() => {
    mode = 'dialog';
    UI.dialog({ who: b.def.name, text: `${b.def.name} kneels in the dust. "Finish it, and my sin is yours. Or let me live, and learn to master me without becoming me."`,
      options: [
        { label: `Kill them. Take the magic of ${sin.name}.`, note: `+2 ${sin.name} sin · unlocks ${SPELLS[sin.element].name}`, onPick: () => resolveBoss(true) },
        { label: 'Spare them.', note: 'Heal 30% · sparing sins unlocks two-handed weapons at camp', onPick: () => resolveBoss(false) },
      ] });
  }, 900);
}
function resolveBoss(kill) {
  UI.closeDialog(); mode = 'play';
  const b = L.boss, sin = L.sin;
  if (kill) {
    run.sinPts[sin.id] = (run.sinPts[sin.id] || 0) + 2; run.sinTotal += 2; run.killed.push(sin.id);
    puff(b.g.position.clone().setY(1.5), 200, 6, 1.4, ...sin.accent, 1); b.g.visible = false;
    UI.say(`You gained ${SPELLS[sin.element].name}`, 2200);
    run.sel = Math.max(0, spells().findIndex(s => s.id === sin.element));
  } else {
    run.spared.push(sin.id); P.hp = Math.min(P.hpMax, P.hp + P.hpMax * 0.3);
    if (!profile.spared.includes(sin.id)) profile.spared.push(sin.id);
    const fresh = Object.entries(WEAPONS).filter(([id, w]) => w.needs && !profile.weapons.includes(id) && w.needs.every(n => profile.spared.includes(n)));
    fresh.forEach(([id]) => profile.weapons.push(id));
    saveProfile();
    puff(b.g.position.clone().setY(1.5), 120, 3, 1.4, 2.6, 2.6, 2.6, 1);
    pending.push({ t: 1.2, fn: () => { b.g.visible = false; } });
    UI.say(fresh.length ? `Unlocked: ${fresh.map(([, w]) => w.name).join(', ')}` : `You spared ${b.def.name}`, 2600);
  }
  L.open = true; L.portal.visible = true;
}
function kingChoice() {
  mode = 'dialog';
  UI.dialog({ who: 'King Aurel the Undying', text: '"A hundred years I have ruled on borrowed sin. Take my crown, and every debt comes with it. Or walk away, and let the kingdom find its own way."',
    options: [
      { label: 'End the King.', onPick: () => ending(true) },
      { label: 'Let him wither on his throne.', onPick: () => ending(false) },
    ] });
}
function ending(killedKing) {
  UI.closeDialog();
  const k = run.sinTotal === 0 ? 'B' : killedKing && run.sinTotal >= 6 ? 'A' : 'C';
  const f = run.faction.kingdom > run.faction.rebels ? 'kingdom' : run.faction.rebels > run.faction.kingdom ? 'rebels' : 'none';
  if (!profile.endings.includes(k)) profile.endings.push(k);
  run.shards += 20; run.over = true; bankRun();
  mode = 'over'; document.body.classList.remove('playing');
  UI.showOver({ title: ENDINGS[k].title, text: `${ENDINGS[k].text} ${FACTION_CODA[f]}`,
    stats: `Time      ${fmt(run.time)}\nKills     ${run.kills}\nSin       ${run.sinTotal}\nCrown ${run.faction.kingdom} · Rebels ${run.faction.rebels}\nShards    +${run.shards}  (bank ${profile.shards})` }, toCamp);
}
function talk(npc) {
  UI.npcLabel(null);
  const idx = npc.idx, enc = ENCOUNTERS[L.sin.id][idx];
  run.met.add(L.sin.id + idx); npc.met = true; mode = 'dialog';
  const note = o => [o.sin ? `+${o.sin} ${L.sin.name} sin` : 'no sin', o.faction === 'kingdom' ? 'Crown' : 'Rebels', o.shards ? `+${o.shards} shards` : '', o.heal > 0 ? 'heal' : o.heal < 0 ? 'hurts' : '', o.mana ? '+mana' : ''].filter(Boolean).join(' · ');
  UI.dialog({ who: enc.who, text: enc.text, options: enc.options.map(o => ({ label: o.label, note: note(o), onPick: () => {
    if (o.sin) { run.sinPts[L.sin.id] = (run.sinPts[L.sin.id] || 0) + o.sin; run.sinTotal += o.sin; }
    run.faction[o.faction]++;
    if (o.shards) run.shards += o.shards;
    if (o.heal) P.hp = Math.max(1, Math.min(P.hpMax, P.hp + P.hpMax * o.heal));
    if (o.mana) P.mp = Math.min(P.mpMax, P.mp + o.mana);
    UI.dialog({ who: enc.who, text: o.result + (o.sin ? `\n\nYou feel the magic of ${L.sin.name}: ${SPELLS[L.sin.element].name} is yours this run.` : ''), options: [{ label: 'Continue', onPick: () => { UI.closeDialog(); mode = 'play'; } }] });
  } })) });
}

// ---------- Map ----------
function openMap() {
  if (mode !== 'play') return;
  mode = 'map'; lmb = false;
  const marks = L.npcs.filter(n => !n.met).map(n => ({ i: n.x / S, j: n.z / S, ch: '?', color: '#ffd27a' }));
  if (L.seen[L.stairs[1] * L.W + L.stairs[0]]) marks.push({ i: L.stairs[0], j: L.stairs[1], ch: L.open ? 'O' : '!', color: L.open ? '#7fe8ff' : '#ff6a5a' });
  UI.openMap({ g: L.g, W: L.W, H: L.H, seen: L.seen, marks, player: [player.position.x / S, player.position.z / S], title: `${L.sin.name} · ${L.sin.place}` });
}
function closeMap() { UI.closeMap(); if (mode === 'map') mode = 'play'; }
$('mapClose').onclick = closeMap;

// ---------- Input ----------
const keys = new Set(), stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 }, mouse = { x: 0, y: 0, wx: 0, wz: 0, has: false };
let lmb = false, touchAttack = false;
const setInput = touch => { document.body.classList.toggle('touch', touch); document.body.classList.toggle('desktop', !touch); };
setInput(!matchMedia('(pointer:fine)').matches);
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'tab') e.preventDefault();
  if (mode === 'dialog') { if (/^[1-9]$/.test(k)) UI.pickOption(+k - 1); return; }
  if (mode === 'map') { if (k === 'm' || k === 'tab' || k === 'escape') closeMap(); return; }
  if (mode !== 'play') return;
  keys.add(k);
  if (k === 'shift') dash();
  if (k === 'q') cast();
  if (k === 'e') { const n = nearNpc(); if (n) talk(n); }
  if (k === 'm' || k === 'tab') openMap();
  if (/^[1-7]$/.test(k)) { const l = spells(); if (+k <= l.length) { run.sel = +k - 1; UI.toast(`${l[run.sel].icon} ${l[run.sel].name}`); } }
  if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => { keys.clear(); lmb = false; P.block = false; });
const cv = renderer.domElement, stEl = $('stick'), knob = $('knob');
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') {
    setInput(true);
    if (stick.id !== null || e.clientX > innerWidth * 0.55) return;
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0;
    stEl.style.display = 'block'; stEl.style.left = e.clientX + 'px'; stEl.style.top = e.clientY + 'px';
    return;
  }
  setInput(false); mouseMove(e);
  if (mode !== 'play') return;
  if (e.button === 0) lmb = true;
  if (e.button === 2) block(true);
});
addEventListener('pointerup', e => {
  if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; stEl.style.display = 'none'; knob.style.transform = ''; }
  if (e.pointerType !== 'touch') { if (e.button === 0) lmb = false; if (e.button === 2) block(false); }
});
addEventListener('pointercancel', e => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; stEl.style.display = 'none'; } });
function mouseMove(e) { mouse.x = e.clientX; mouse.y = e.clientY; mouse.has = true; }
addEventListener('pointermove', e => {
  if (e.pointerId === stick.id) {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const d = Math.hypot(dx, dy), m = 50;
    if (d > m) { dx *= m / d; dy *= m / d; }
    stick.x = dx / m; stick.y = dy / m; knob.style.transform = `translate(${dx}px,${dy}px)`;
  } else if (e.pointerType !== 'touch') mouseMove(e);
});
cv.addEventListener('wheel', e => { if (mode === 'play') cycleSpell(e.deltaY > 0 ? 1 : -1); }, { passive: true });
const hold = (id, down, up) => { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (mode === 'play') down(); }); if (up) ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, () => up())); };
hold('tAttack', () => touchAttack = true, () => touchAttack = false);
hold('tBlock', () => block(true), () => block(false));
hold('tSpell', () => cast());
hold('tSwap', () => cycleSpell(1));
hold('tDash', dash);
hold('tMap', openMap);
function nearNpc() { return L.npcs.find(n => !n.met && Math.hypot(n.x - player.position.x, n.z - player.position.z) < 2.4); }

// ---------- Game loop ----------
const clock = new THREE.Clock(), v3 = new THREE.Vector3(), mv = new THREE.Vector3(), ray = new THREE.Raycaster(), aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.9), ndc = new THREE.Vector2();
function moveInput() {
  let mx = stick.x, mz = stick.y;
  if (keys.has('a') || keys.has('arrowleft')) mx -= 1; if (keys.has('d') || keys.has('arrowright')) mx += 1;
  if (keys.has('w') || keys.has('arrowup')) mz -= 1; if (keys.has('s') || keys.has('arrowdown')) mz += 1;
  return mv.set(mx, 0, mz);
}
function slide(obj, dx, dz, r) {
  const p = obj.position;
  if (!blocked(p.x + dx, p.z, r)) p.x += dx;
  if (!blocked(p.x, p.z + dz, r)) p.z += dz;
}
function updateAim() {
  const pp = player.position;
  if (document.body.classList.contains('desktop') && mouse.has) {
    ndc.set(mouse.x / innerWidth * 2 - 1, -(mouse.y / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    if (ray.ray.intersectPlane(aimPlane, v3)) { mouse.wx = v3.x; mouse.wz = v3.z; v3.sub(pp).setY(0); if (v3.lengthSq() > 0.01) P.aim.copy(v3.normalize()); }
  } else {
    // touch: aim at the nearest enemy in range, else where you are walking
    let best = null, bd = 8;
    living().forEach(e => { if (e.charm > 0) return; const d = e.g.position.distanceTo(pp); if (d < bd) { bd = d; best = e; } });
    if (best) P.aim.copy(best.g.position).sub(pp).setY(0).normalize(); else P.aim.copy(P.face);
  }
}

function loop() {
  requestAnimationFrame(loop);
  let dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;
  windTime.value = t;
  if (mode === 'camp' || !L) { cam.position.set(L ? L.start[0] * S + Math.sin(t * 0.1) * 6 : 0, CAM_UP, (L ? L.start[1] * S : 0) + CAM_BACK); cam.lookAt(cam.position.x, 0, cam.position.z - CAM_BACK); render(); return; }
  if (mode === 'map' || mode === 'dialog') { render(); return; }
  if (hitStop > 0) { hitStop -= dt; dt *= 0.15; }
  const pp = player.position;
  const playing = !run.over;
  if (playing) run.time += dt;
  updateAim();

  // player
  const m = moveInput(), ml = m.length();
  if (playing) {
    if (P.dashing > 0) {
      P.dashing -= dt; slide(player, P.dashDir.x * 17 * dt, P.dashDir.z * 17 * dt, 0.38);
      emit(pp.x, 0.8, pp.z, 0, 0.3, 0, 0.35, 1.2, 2, 3.5);
    } else if (ml > 0.1) {
      if (ml > 1) m.divideScalar(ml);
      const sp = P.block ? 2.4 : 5.5;
      slide(player, m.x * sp * dt, m.z * sp * dt, 0.38);
      P.face.set(m.x, 0, m.z).normalize();
      P.walk += dt * (P.block ? 6 : 11);
    }
    if (document.body.classList.contains('desktop') && mouse.has) P.face.copy(P.aim);
    if (lmb || touchAttack || keys.has('j')) strike();
    if (P.dash < P.dashMax) { P.dashT += dt; if (P.dashT >= P.dashRate) { P.dashT = 0; P.dash++; } } else P.dashT = 0;
  }
  player.rotation.y += ((Math.atan2(P.face.x, P.face.z) - player.rotation.y + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 16);
  // knight animation: walk cycle, cape, sword swing, shield raised while blocking
  const moving = playing && ml > 0.1 && P.dashing <= 0, sw = moving ? Math.sin(P.walk) : 0;
  legL.rotation.x += (sw * 0.7 - legL.rotation.x) * Math.min(1, dt * 14); legR.rotation.x += (-sw * 0.7 - legR.rotation.x) * Math.min(1, dt * 14);
  rig.position.y = moving ? Math.abs(Math.cos(P.walk)) * 0.05 : 0;
  cape.rotation.x += ((moving || P.dashing > 0 ? 0.45 : 0.08) + Math.sin(t * 3) * 0.04 - cape.rotation.x) * Math.min(1, dt * 6);
  P.swing -= dt; P.swingY *= Math.pow(0.002, dt);
  armR.rotation.set(P.swing > 0 ? -1.3 : -0.25 - sw * 0.4, P.swingY, 0);
  if (P.block) armL.rotation.set(-1.35, 0.9, 0.2); else armL.rotation.set(sw * 0.4, 0, 0.1);
  P.cd -= dt; P.inv -= dt; P.flash = Math.max(0, P.flash - dt);
  for (const k in P.spCd) P.spCd[k] -= dt;
  P.mp = Math.min(P.mpMax, P.mp + dt * 2);
  plight.intensity += (5 - plight.intensity) * Math.min(1, dt * 4);
  if (playing) player.visible = !(P.inv > 0 && P.dashing <= 0 && Math.floor(t * 20) % 2);

  // what the player has seen, for the map
  const ci = Math.round(pp.x / S), cj = Math.round(pp.z / S);
  for (let j = cj - 7; j <= cj + 7; j++) for (let i = ci - 8; i <= ci + 8; i++) if (i >= 0 && j >= 0 && i < L.W && j < L.H) L.seen[j * L.W + i] = 1;

  // enemies
  const edt = dt;
  const live = living();
  L.enemies.forEach(e => {
    if (e.hp <= 0 && !e.beaten) return;
    const g = e.g;
    e.hurt = Math.max(0, e.hurt - dt); e.slow = Math.max(0, e.slow - dt); e.stun = Math.max(0, e.stun - dt); e.charm = Math.max(0, e.charm - dt);
    const sdt = edt * (e.slow > 0 ? 0.3 : 1);
    g.position.x += e.kx * dt; g.position.z += e.kz * dt;
    if (blocked(g.position.x, g.position.z, e.T.r)) { g.position.x -= e.kx * dt; g.position.z -= e.kz * dt; }
    e.kx *= Math.pow(0.002, dt); e.kz *= Math.pow(0.002, dt);
    if (e.beaten) { g.rotation.x = Math.min(0.5, g.rotation.x + dt); return; }
    // who to chase: charmed enemies hunt their friends, everyone else hunts you (or your decoy)
    let target = pp, tgtEnemy = null;
    if (e.charm > 0) { let bd = 1e9; live.forEach(o => { if (o !== e && o.charm <= 0) { const d = o.g.position.distanceTo(g.position); if (d < bd) { bd = d; tgtEnemy = o; } } }); target = tgtEnemy ? tgtEnemy.g.position : pp; }
    else if (decoy) target = v3.set(decoy.x, 0, decoy.z).clone();
    const to = target.clone().sub(g.position).setY(0), d = to.length();
    e.atk -= sdt;
    if (!e.boss && d < 9) e.awake = true;
    if (e.boss && !e.awake && L.bossRoom && Math.hypot(pp.x / S - L.bossRoom.cx, pp.z / S - L.bossRoom.cy) < Math.max(L.bossRoom.w, L.bossRoom.h) / 2) { e.awake = true; UI.say(e.def.name, 2000); }
    if (e.awake && playing && e.stun <= 0) {
      if (e.boss) bossAI(e, sdt, d, to);
      else if (e.ranged && e.charm <= 0) {
        if (d > 7) slide(g, to.x / d * e.T.speed * sdt, to.z / d * e.T.speed * sdt, e.T.r);
        else if (d < 4.5) slide(g, -to.x / d * e.T.speed * 0.7 * sdt, -to.z / d * e.T.speed * 0.7 * sdt, e.T.r);
        if (e.atk <= 0 && d < 11) { e.atk = 2.2; fireShot(g.position, to.normalize(), e.T.dmg * (1 + run.floor * 0.15)); }
      } else {
        const reach = e.T.r + e.T.reach;
        if (e.wind > 0) {
          e.wind -= sdt;
          if (e.wind <= 0 && d < reach + 0.4) { if (tgtEnemy) hurtEnemy(tgtEnemy, e.T.dmg, g.position); else if (decoy && e.charm <= 0) decoy.life = Math.min(decoy.life, 0.01); else hurtPlayer(e.T.dmg * (1 + run.floor * 0.15), g.position, e); }
        } else if (d < reach && e.atk <= 0) { e.wind = e.tier === 2 ? 0.45 : 0.3; e.atk = 1.0; }
        else if (d > reach * 0.8) {
          to.normalize();
          live.forEach(o => { if (o !== e) { const dx = g.position.x - o.g.position.x, dz = g.position.z - o.g.position.z, dd = Math.hypot(dx, dz); if (dd < 1.1 && dd > 0.001) { to.x += dx / dd * 0.8; to.z += dz / dd * 0.8; } } });
          to.normalize().multiplyScalar(e.T.speed * sdt);
          slide(g, to.x, to.z, e.T.r);
        }
      }
    }
    const fly = e.def.shape === 'orb';
    g.position.y = fly ? 0.3 + Math.sin(t * 5 + e.bob) * 0.15 : Math.sin(t * 3 + e.bob) * 0.04;
    g.lookAt(target.x, g.position.y, target.z);
    const fl = e.hurt > 0 ? 8 : e.wind > 0 ? 2.4 : 1;
    if (e.charm > 0) e.eyeM.color.setRGB(3.4, 1, 2.6); else if (e.slow > 0) e.eyeM.color.setRGB(1.2, 2, 3.6); else e.eyeM.color.setRGB(...(e.hurt > 0 ? [8, 8, 8] : e.def.eye.map(c => c * fl)));
    if (e.stun > 0 && Math.random() < dt * 10) emit(g.position.x + rand(-0.3, 0.3), 2.2 * g.scale.y, g.position.z + rand(-0.3, 0.3), 0, 0.5, 0, 0.5, 3, 3, 1.2);
    if (Math.random() < dt * 3) emit(g.position.x + rand(-0.3, 0.3), 0.2, g.position.z + rand(-0.3, 0.3), 0, 0.6, 0, 1, ...e.def.eye.map(c => c * 0.2));
  });
  if (L.boss && L.boss.awake && !L.boss.beaten) UI.bossBar(L.boss.def.name, L.boss.hp / L.boss.max);
  for (let i = pending.length - 1; i >= 0; i--) if ((pending[i].t -= dt) <= 0) { const p = pending.splice(i, 1)[0]; p.fn(); }

  // enemy shots
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i]; s.life -= dt;
    s.m.position.x += s.vx * dt; s.m.position.z += s.vz * dt;
    emit(s.m.position.x, 1.1, s.m.position.z, 0, 0, 0, 0.3, ...(s.mine ? [1.4, 2.4, 3.4] : [2.4, 0.8, 2]));
    let gone = s.life <= 0 || solidAt(s.m.position.x, s.m.position.z);
    if (!gone && !s.mine && s.m.position.distanceTo(v3.set(pp.x, 1.1, pp.z)) < 0.7) {
      hurtPlayer(s.dmg, s.m.position); gone = true;
    }
    if (!gone && s.mine) for (const e of live) if (e.g.position.distanceTo(v3.set(s.m.position.x, 0, s.m.position.z)) < e.T.r + 0.5) { hurtEnemy(e, s.dmg * 2.5, s.m.position); gone = true; break; }
    if (gone) { L.group.remove(s.m); shots.splice(i, 1); }
  }
  // spell fields
  for (let i = fields.length - 1; i >= 0; i--) {
    const f = fields[i]; f.life -= dt;
    if (f.type === 'void') {
      for (let k = 0; k < 6; k++) { const a = Math.random() * 6.28, r = rand(0.5, f.r); emit(f.x + Math.cos(a) * r, rand(0.2, 1.4), f.z + Math.sin(a) * r, -Math.cos(a) * r * 1.5, 0, -Math.sin(a) * r * 1.5, 0.5, 1.4, 0.5, 2.6); }
      living().forEach(e => { const dx = f.x - e.g.position.x, dz = f.z - e.g.position.z, d = Math.hypot(dx, dz); if (d < f.r) { if (!e.boss) slide(e.g, dx / d * 3 * dt, dz / d * 3 * dt, e.T.r); e.hp > 0 && (e.hurtTick = (e.hurtTick || 0) - dt) <= 0 && (e.hurtTick = 0.25, hurtEnemy(e, f.dmg * 0.25, v3.set(f.x, 0, f.z).clone(), 0)); } });
    } else if (f.type === 'gravity') {
      ringFx(f.x, f.z, f.r * Math.max(0.1, f.life / 0.7), 12, [3.2, 2.4, 0.6], 0.4, 0.2);
      living().forEach(e => { const dx = f.x - e.g.position.x, dz = f.z - e.g.position.z, d = Math.hypot(dx, dz); if (d < f.r && d > 0.3 && !e.boss) slide(e.g, dx / d * 9 * dt, dz / d * 9 * dt, e.T.r); });
      if (f.life <= 0) { puff(v3.set(f.x, 0.4, f.z).clone(), 120, 5, 0.7, 3.2, 2.4, 0.6, 1); shake = 0.35; living().forEach(e => { if (e.g.position.distanceTo(v3.set(f.x, 0, f.z)) < f.r * 0.6) { e.stun = 0.8; hurtEnemy(e, f.dmg, v3.set(f.x, 0, f.z).clone(), 0.5); } }); }
    }
    if (f.life <= 0) fields.splice(i, 1);
  }
  if (decoy) {
    decoy.life -= dt;
    if (Math.random() < dt * 20) emit(decoy.x + rand(-0.4, 0.4), rand(0.2, 1.8), decoy.z + rand(-0.4, 0.4), 0, 0.5, 0, 0.6, 0.6, 2.4, 1);
    if (decoy.life <= 0) {
      const p = new THREE.Vector3(decoy.x, 1, decoy.z);
      puff(p, 140, 5, 0.8, 1, 3, 1.4); living().forEach(e => { if (e.g.position.distanceTo(p) < 3.5) hurtEnemy(e, decoy.dmg, p, 2); });
      decoy = null; decoyMesh.visible = false;
    }
  }

  // shards fly to you
  for (let i = L.shards.length - 1; i >= 0; i--) {
    const s = L.shards[i]; s.t += dt; s.m.rotation.y += dt * 3;
    const d = s.m.position.distanceTo(v3.set(pp.x, 0.6, pp.z));
    if (playing && d < 4) s.m.position.lerp(v3, Math.min(1, dt * (10 / Math.max(d, 0.4))));
    else s.m.position.y = 0.6 + Math.sin(s.t * 3) * 0.12;
    if (playing && d < 0.6) { run.shards++; L.group.remove(s.m); L.shards.splice(i, 1); puff(s.m.position, 8, 1.5, 0.4, 3, 2.3, 0.6); }
  }

  // strangers: a floating marker until you talk to them
  let np = null;
  L.npcs.forEach(n => {
    n.g.lookAt(pp.x, 0, pp.z);
    if (!n.met && Math.random() < dt * 14) emit(n.x + rand(-0.15, 0.15), 2.7 + rand(0, 0.3), n.z + rand(-0.15, 0.15), 0, 0.3, 0, 0.5, 3.4, 2.6, 1);
  });
  if (playing) np = nearNpc();
  UI.prompt(np ? (document.body.classList.contains('touch') ? 'Tap to talk' : 'E · talk') : null, np ? () => { if (mode === 'play') talk(np); } : null);

  // the portal down
  const sx = L.stairs[0] * S, sz = L.stairs[1] * S;
  if (L.open) {
    L.ringB.rotation.y += dt * 1.5; L.ringB.position.y = 1.1 + Math.sin(t * 2) * 0.1;
    if (Math.random() < dt * 20) { const a = Math.random() * 6.28; emit(sx + Math.cos(a) * 0.8, 0.1, sz + Math.sin(a) * 0.8, 0, rand(1.2, 2.2), 0, 1.2, 0.4, 2, 2.8); }
    if (playing && run.floor < LAST_FLOOR && Math.hypot(pp.x - sx, pp.z - sz) < 1.1) { P.hp = Math.min(P.hpMax, P.hp + P.hpMax * 0.15); enterFloor(run.floor + 1); }
  }

  // braziers and lanterns share a pool of four lights
  L.braziers.forEach(b => {
    b.d = Math.hypot(b.x - pp.x, b.z - pp.z);
    if (b.flame) { b.flame.scale.y = 1 + Math.sin(t * 14 + b.z) * 0.15; if (b.d < 22 && Math.random() < dt * 12) emit(b.x + rand(-0.2, 0.2), 1.5, b.z + rand(-0.2, 0.2), rand(-0.2, 0.2), rand(1.6, 2.6), rand(-0.2, 0.2), 1.2, ...L.sin.accent); }
  });
  const near = [...L.braziers].sort((a, b) => a.d - b.d);
  fireLights.forEach((l, k) => { const b = near[k]; if (b && b.d < 30) { l.position.set(b.x, 2, b.z); l.intensity = 14 + Math.sin(t * 11 + b.x) * 2 + Math.random() * 2; } else l.intensity = 0; });

  // ambient: low mist on misty floors, fireflies over grass, dust motes indoors
  if (L.sin.mist) for (let k = 0; k < 4; k++) if (Math.random() < dt * 30) emit(pp.x + rand(-18, 18), rand(0.1, 0.6), pp.z + rand(-12, 12), rand(0.1, 0.4), 0.02, rand(-0.1, 0.1), rand(3, 5), 0.32, 0.36, 0.36);
  for (let k = 0; k < 3; k++) {
    const fx = pp.x + rand(-13, 13), fz = pp.z + rand(-10, 10), c = L.g[Math.round(fz / S)]?.[Math.round(fx / S)];
    if (c === 'g' && Math.random() < dt * 6) emit(fx, rand(0.4, 1.8), fz, rand(-0.25, 0.25), 0.15, rand(-0.25, 0.25), 2.5, ...L.sin.accent.map(v => v * 0.6));
    else if ((c === '.' || c === ',') && Math.random() < dt * 3) emit(fx, rand(0.5, 2.5), fz, rand(-0.1, 0.1), 0.05, rand(-0.1, 0.1), 3, 0.5, 0.5, 0.55);
  }

  // particles
  for (let i = 0; i < N; i++) {
    const p = pd[i];
    if (p.life > 0) {
      p.life -= dt; const dr = Math.pow(p.drag, dt * 60); p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const a = Math.max(0, p.life / p.max);
      ppos[i * 3] = p.x; ppos[i * 3 + 1] = p.y; ppos[i * 3 + 2] = p.z; pcol[i * 3] = p.r * a; pcol[i * 3 + 1] = p.g * a; pcol[i * 3 + 2] = p.b * a;
    } else if (ppos[i * 3 + 1] !== -99) { ppos[i * 3 + 1] = -99; pcol[i * 3] = pcol[i * 3 + 1] = pcol[i * 3 + 2] = 0; }
  }
  pg.attributes.position.needsUpdate = true; pg.attributes.color.needsUpdate = true;

  // camera and the sun's shadow box follow the player
  shake = Math.max(0, shake - dt);
  cam.position.lerp(v3.set(pp.x, CAM_UP * camDist, pp.z + CAM_BACK * camDist), Math.min(1, dt * 6));
  cam.lookAt(cam.position.x, 0, cam.position.z - CAM_BACK * camDist);
  if (shake > 0) { cam.position.x += rand(-0.5, 0.5) * shake; cam.position.z += rand(-0.5, 0.5) * shake; }
  sun.position.set(pp.x + 16, 14, pp.z + 9);   // a low sun for long shadows sun.target.position.set(pp.x, 0, pp.z);

  slowFx = Math.max(0, slowFx - dt * 0.8);
  finalPass.uniforms.hurt.value = P.flash * 2;
  finalPass.uniforms.slow.value = slowFx * 0.6;
  render();

  // HUD: hearts and mana; shards pop up for a moment when they change
  if (run.shards !== lastShards) { if (run.shards > lastShards) UI.toast(`◆ ${run.shards}`, 900); lastShards = run.shards; }
  const acc = L.sin.accent, mx = Math.max(...acc);
  UI.updateHUD({ hp: Math.max(0, P.hp), hpMax: P.hpMax, mp: P.mp, mpMax: P.mpMax, hurt: P.flash, manaStyle: profile.manaStyle || 'vial',
    manaColor: `rgb(${acc.map(c => Math.round(90 + 165 * c / mx)).join(',')})` });
  // the name of a stranger floats over them when you are close
  const nn = L.npcs.find(n => !n.met && Math.hypot(n.x - pp.x, n.z - pp.z) < 7);
  if (nn) { v3.set(nn.x, 3.4, nn.z).project(cam); UI.npcLabel(nn.name || 'A stranger', (v3.x + 1) / 2 * innerWidth, (1 - v3.y) / 2 * innerHeight); } else UI.npcLabel(null);
}
let lastShards = 0;

function bossAI(b, dt, d, to) {
  b.slam -= dt;
  if (b.adds === 0 && b.hp < b.max * 0.6 || b.adds === 1 && b.hp < b.max * 0.3) {
    b.adds++; UI.say(`${b.def.name} calls for help`, 1200);
    for (let k = 0; k < 3; k++) { const a = k * 2.1, x = b.g.position.x + Math.cos(a) * 2.5, z = b.g.position.z + Math.sin(a) * 2.5; if (!blocked(x, z, 0.3)) spawnEnemy(0, x, z, true); }
  }
  if (b.wind > 0) {
    b.wind -= dt;
    if (b.slamming) { ringFx(b.g.position.x, b.g.position.z, 4.2 * (1 - b.wind / 0.9), 20, [4, 1, 0.4], 0.15, 0.15); ringFx(b.g.position.x, b.g.position.z, 4.2, 10, [3, 0.6, 0.3], 0.15, 0.1); }
    if (b.wind <= 0) {
      if (b.slamming) {
        b.slamming = false; shake = 0.45; puff(b.g.position.clone().setY(0.3), 140, 6, 0.8, ...L.sin.accent, 1);
        if (d < 4.2) hurtPlayer(30 * (1 + run.floor * 0.15), b.g.position, b);
      } else if (d < b.T.reach + 0.6) hurtPlayer(b.T.dmg * (1 + run.floor * 0.15), b.g.position, b);
    }
    return;
  }
  if (b.slam <= 0) { b.slam = b.def.king ? 4 : 6; b.wind = 0.9; b.slamming = true; return; }
  if (d < b.T.reach && b.atk <= 0) { b.wind = 0.5; b.atk = 1.2; return; }
  if (d > b.T.reach * 0.8) slide(b.g, to.x / d * b.T.speed * dt, to.z / d * b.T.speed * dt, b.T.r);
}

// ---------- Start ----------
addEventListener('resize', resize); resize();
document.fonts.load('700 40px "JetBrains Mono"').catch(() => {}).finally(() => {
  drawFont();
  $('load')?.remove();
  run.floor = 0; themeScene(SINS[0]); buildLevel(generate(0, SINS[0]), SINS[0]);
  toCamp();
  loop();
});

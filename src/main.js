// Despise Reborn: game code
// Sections: map, renderer and scene, world building, player, enemy,
// particles, ASCII post-processing, input, combat, game loop.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
{
const $=id=>document.getElementById(id);
const M=[
"######################",
"#.....#..............#",
"#..B..#....P....P....#",
"#................B...#",
"#..P..#....P....P....#",
"#.....#..............#",
"###.#####....#########",
"#.......#....#.......#",
"#..~~~~......#..~~~..#",
"#..~~~~~..........~~.#",
"#...~~~.#....#..B....#",
"#..B....#....#.......#",
"######################"];
const S=2,WH=3;
const solidCell=(i,j)=>{const r=M[j];if(!r)return true;const c=r[i];return c===undefined||c==='#'||c==='P'||c==='B'};
const solid=(x,z)=>solidCell(Math.round(x/S),Math.round(z/S));
const blocked=(x,z,r)=>solid(x-r,z-r)||solid(x+r,z-r)||solid(x-r,z+r)||solid(x+r,z+r);

const renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'high-performance'});
document.body.prepend(renderer.domElement);
const scene=new THREE.Scene();scene.background=new THREE.Color(0,0,0);
const cam=new THREE.PerspectiveCamera(50,1,0.1,80);

function tex(draw,s=128){const c=document.createElement('canvas');c.width=c.height=s;draw(c.getContext('2d'),s);const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;return t}
const brick=tex((g,s)=>{g.fillStyle='#8c7c68';g.fillRect(0,0,s,s);for(let y=0;y<4;y++)for(let x=0;x<3;x++){g.fillStyle=`hsl(30,${12+Math.random()*10}%,${32+Math.random()*22}%)`;g.fillRect(x*44+(y%2)*22-22+3,y*32+3,38,26)}});
const stone=tex((g,s)=>{for(let i=0;i<1600;i++){const v=30+Math.random()*40;g.fillStyle=`rgb(${v},${v},${v+8})`;g.fillRect(Math.random()*s,Math.random()*s,4,4)}g.strokeStyle='#1a1a22';g.lineWidth=3;g.strokeRect(0,0,s,s)});
const moss=tex((g,s)=>{for(let i=0;i<1600;i++){g.fillStyle=`hsl(${120+Math.random()*25},45%,${12+Math.random()*25}%)`;g.fillRect(Math.random()*s,Math.random()*s,4,4)}});

const wallMat=new THREE.MeshStandardMaterial({map:brick,roughness:.9});
const floorMat=new THREE.MeshStandardMaterial({map:stone,roughness:1});
const mossMat=new THREE.MeshStandardMaterial({map:moss,roughness:1});
const boxG=new THREE.BoxGeometry(S,WH,S),tileG=new THREE.PlaneGeometry(S,S).rotateX(-Math.PI/2);
const pillarG=new THREE.CylinderGeometry(.55,.65,WH,10);
const lights=[],braziers=[],floors=[],mossCells=[];
M.forEach((row,j)=>[...row].forEach((c,i)=>{
  const x=i*S,z=j*S;
  if(c==='#'){const m=new THREE.Mesh(boxG,wallMat);m.position.set(x,WH/2,z);scene.add(m);return}
  const f=new THREE.Mesh(tileG,c==='~'?mossMat:floorMat);f.position.set(x,0,z);scene.add(f);
  if(c==='~')mossCells.push([x,z]);
  if(c==='P'){const p=new THREE.Mesh(pillarG,wallMat);p.position.set(x,WH/2,z);scene.add(p)}
  else if(c==='B'){
    const b=new THREE.Mesh(new THREE.CylinderGeometry(.5,.35,.9,10),new THREE.MeshStandardMaterial({color:0x3a3530}));b.position.set(x,.45,z);scene.add(b);
    const fl=new THREE.Mesh(new THREE.ConeGeometry(.35,.9,8),new THREE.MeshBasicMaterial({color:new THREE.Color(4,1.6,.35)}));fl.position.set(x,1.3,z);scene.add(fl);
    const l=new THREE.PointLight(0xff9a40,30,16,1.6);l.position.set(x,2,z);scene.add(l);braziers.push({x,z,l,fl});
  }else floors.push([x,z]);
}));
scene.add(new THREE.HemisphereLight(0x5060a0,0x201810,.35));

// swaying moss blades
const bladeG=new THREE.BoxGeometry(.05,.5,.05).translate(0,.25,0);
const blades=new THREE.InstancedMesh(bladeG,new THREE.MeshStandardMaterial({color:0x4fc46a,roughness:.8}),mossCells.length*40);
const bladeData=[];const dm=new THREE.Object3D();
mossCells.forEach(([x,z])=>{for(let k=0;k<40;k++)bladeData.push({x:x+(Math.random()-.5)*S,z:z+(Math.random()-.5)*S,h:.5+Math.random(),p:Math.random()*6})});
scene.add(blades);

// player
const player=new THREE.Group();
const body=new THREE.Mesh(new THREE.CapsuleGeometry(.32,.8,4,10),new THREE.MeshStandardMaterial({color:0xe8e2d4,roughness:.5,metalness:.3}));body.position.y=.75;
const head=new THREE.Mesh(new THREE.SphereGeometry(.24,12,10),body.material);head.position.y=1.5;
const sword=new THREE.Mesh(new THREE.BoxGeometry(.06,.06,1.1),new THREE.MeshBasicMaterial({color:new THREE.Color(1.2,1.8,3)}));sword.position.set(.42,.9,.45);
player.add(body,head,sword);player.position.set(3*S,0,3*S);scene.add(player);
const plight=new THREE.PointLight(0x9fb8ff,10,9,1.5);plight.position.y=2.2;player.add(plight);
const P={hp:10,max:10,mp:10,mmax:10,hurt:0,cd:0,face:new THREE.Vector3(0,0,1)};

// enemy
const foe=new THREE.Group();
const robe=new THREE.Mesh(new THREE.ConeGeometry(.55,1.7,10,1,true),new THREE.MeshStandardMaterial({color:0x4a3a66,roughness:.7,side:THREE.DoubleSide}));robe.position.y=.95;
const hood=new THREE.Mesh(new THREE.SphereGeometry(.32,10,8),robe.material);hood.position.y=1.85;
const eyeM=new THREE.MeshBasicMaterial({color:new THREE.Color(5,.5,.3)});
const e1=new THREE.Mesh(new THREE.SphereGeometry(.07,6,6),eyeM),e2=e1.clone();e1.position.set(-.11,1.88,.27);e2.position.set(.11,1.88,.27);
foe.add(robe,hood,e1,e2);scene.add(foe);
const F={hp:6,max:6,alive:true,t:0,hurt:0,respawn:0,kills:0};
foe.position.set(16*S,0,3*S);

// particles
const N=1400,pos=new Float32Array(N*3),col=new Float32Array(N*3),pd=[];
for(let i=0;i<N;i++){pd.push({life:0});pos[i*3+1]=-99}
const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pos,3));pg.setAttribute('color',new THREE.BufferAttribute(col,3));
const pts=new THREE.Points(pg,new THREE.PointsMaterial({size:1.5,sizeAttenuation:false,vertexColors:true,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true}));
pts.frustumCulled=false;scene.add(pts);
let pi=0;
function emit(x,y,z,vx,vy,vz,life,r,g,b,drag=1){const p=pd[pi];pi=(pi+1)%N;Object.assign(p,{x,y,z,vx,vy,vz,life,max:life,r,g,b,drag})}
function puff(v,n,spd,life,r,g,b,up=0){for(let i=0;i<n;i++){const a=Math.random()*6.28,e=Math.random()*2-1,s=spd*(.3+Math.random());emit(v.x,v.y,v.z,Math.cos(a)*s*Math.sqrt(1-e*e),e*s+up,Math.sin(a)*s*Math.sqrt(1-e*e),life*(.5+Math.random()*.7),r,g,b)}}

// ASCII post pass
const GLYPHS=" .:-=+*%#@",NG=GLYPHS.length;
const fc=document.createElement('canvas');fc.width=64*NG;fc.height=64;
const fg=fc.getContext('2d');
function drawFont(){fg.clearRect(0,0,fc.width,64);fg.fillStyle='#fff';fg.font='800 60px "JetBrains Mono",monospace';fg.textAlign='center';fg.textBaseline='middle';[...GLYPHS].forEach((ch,i)=>fg.fillText(ch,i*64+32,34));fontTex.needsUpdate=true}
const fontTex=new THREE.CanvasTexture(fc);fontTex.minFilter=THREE.LinearFilter;fontTex.generateMipmaps=false;
let rt=null;
const post=new THREE.ShaderMaterial({
  uniforms:{tScene:{value:null},tFont:{value:fontTex},grid:{value:new THREE.Vector2()},cell:{value:8},hurt:{value:0}},
  vertexShader:`void main(){gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`
  uniform sampler2D tScene,tFont;uniform vec2 grid;uniform float cell,hurt;
  void main(){
    vec2 fcd=gl_FragCoord.xy;vec2 c=floor(fcd/cell);vec2 uv=(c+.5)/grid;vec2 suv=fcd/(cell*grid);
    vec3 col=texture2D(tScene,uv).rgb;
    vec3 glow=vec3(0.);
    for(int j=-3;j<=3;j++)for(int i=-3;i<=3;i++){vec2 o=vec2(i,j);float w=exp(-dot(o,o)*.22);glow+=max(texture2D(tScene,suv+o*1.3/grid).rgb-.55,0.)*w;}
    glow*=.07;
    float lum=dot(col,vec3(.3,.59,.11));
    float l=clamp(pow(lum,.55)*1.05,0.,.999);
    float gi=floor(l*${NG}.);
    vec2 lp=fract(fcd/cell);
    float g=texture2D(tFont,vec2((gi+lp.x)/${NG}.,lp.y)).r;
    vec3 hue=col/max(max(col.r,col.g),max(col.b,1e-4));
    vec3 o=hue*g*(.3+1.4*l)+glow+vec3(.006,.008,.02);
    o=mix(o,o*vec3(1.6,.4,.35),hurt);
    gl_FragColor=vec4(pow(max(o,0.),vec3(.4545)),1.);
  }`,depthTest:false,depthWrite:false});
const postScene=new THREE.Scene();
const tri=new THREE.BufferGeometry();tri.setAttribute('position',new THREE.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));
const triMesh=new THREE.Mesh(tri,post);triMesh.frustumCulled=false;postScene.add(triMesh);
const postCam=new THREE.Camera();

let camDist=1;
function resize(){
  const dpr=Math.min(devicePixelRatio||1,2);
  renderer.setPixelRatio(dpr);renderer.setSize(innerWidth,innerHeight,false);
  const cell=Math.round((innerWidth<600?7:9)*dpr);
  const cols=Math.ceil(innerWidth*dpr/cell),rows=Math.ceil(innerHeight*dpr/cell);
  rt?.dispose();
  rt=new THREE.WebGLRenderTarget(cols,rows,{type:THREE.HalfFloatType,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:true});
  post.uniforms.tScene.value=rt.texture;post.uniforms.grid.value.set(cols,rows);post.uniforms.cell.value=cell;
  cam.aspect=cols/rows;cam.updateProjectionMatrix();
  camDist=cam.aspect<1?1.45:1;
  pts.material.size=1.6/dpr;
}
addEventListener('resize',resize);resize();

// input
const keys=new Set();const stick={id:null,ox:0,oy:0,x:0,y:0};
addEventListener('keydown',e=>{const k=e.key.toLowerCase();keys.add(k);if(k===' '){e.preventDefault();cast()}if(k==='j'||k==='enter')strike();if(k.startsWith('arrow'))e.preventDefault()});
addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));
const cv=renderer.domElement,stEl=$('stick'),knob=$('knob');
cv.addEventListener('pointerdown',e=>{if(stick.id!==null||e.clientX>innerWidth*.6)return;stick.id=e.pointerId;stick.ox=e.clientX;stick.oy=e.clientY;stick.x=stick.y=0;stEl.style.display='block';stEl.style.left=e.clientX+'px';stEl.style.top=e.clientY+'px';$('hint').style.display='none'});
addEventListener('pointermove',e=>{if(e.pointerId!==stick.id)return;let dx=e.clientX-stick.ox,dy=e.clientY-stick.oy;const d=Math.hypot(dx,dy),m=50;if(d>m){dx*=m/d;dy*=m/d}stick.x=dx/m;stick.y=dy/m;knob.style.transform=`translate(${dx}px,${dy}px)`});
const endStick=e=>{if(e.pointerId!==stick.id)return;stick.id=null;stick.x=stick.y=0;stEl.style.display='none';knob.style.transform=''};
addEventListener('pointerup',endStick);addEventListener('pointercancel',endStick);
$('fire').addEventListener('pointerdown',e=>{e.preventDefault();cast()});
$('strike').addEventListener('pointerdown',e=>{e.preventDefault();strike()});

function say(t,ms=1500){$('msg').textContent=t;$('msg').style.opacity=1;clearTimeout(say.t);say.t=setTimeout(()=>$('msg').style.opacity=0,ms)}
const pending=[];
function hurtFoe(d,from){
  if(!F.alive)return;F.hp-=d;F.hurt=.2;
  const v=foe.position.clone();v.y=1.2;puff(v,30,4,.5,4,1,.6);
  const push=foe.position.clone().sub(from).setY(0).normalize().multiplyScalar(1.2);
  if(!blocked(foe.position.x+push.x,foe.position.z+push.z,.4))foe.position.add(push);
  if(F.hp<=0){F.alive=false;foe.visible=false;F.respawn=3;F.kills++;puff(v,220,6,1.3,4,.6,1.2,1);say('Hollow banished')}
}
function cast(){
  if(P.hp<=0)return;
  if(P.mp<4){say('Not enough ember',800);return}
  P.mp-=4;const o=player.position;
  for(let i=0;i<220;i++){const a=i/220*6.283,s=7+Math.random()*1.5;emit(o.x,.4+Math.random()*.4,o.z,Math.cos(a)*s,.3+Math.random()*.8,Math.sin(a)*s,.9+Math.random()*.3,3.5,2,.5,.93)}
  puff(o.clone().setY(1),80,2.5,1.1,4,2.6,1,1.5);
  plight.intensity=120;
  const d=foe.position.distanceTo(o);
  if(F.alive&&d<6.5)pending.push({t:d/7,fn:()=>hurtFoe(3,o.clone())});
}
function strike(){
  if(P.hp<=0||P.cd>0)return;P.cd=.35;
  const o=player.position,f=P.face;
  for(let i=0;i<60;i++){const a=Math.atan2(f.z,f.x)+(i/60-.5)*2.2,r=1.1+Math.random()*.3;emit(o.x+Math.cos(a)*r,.9+Math.random()*.3,o.z+Math.sin(a)*r,Math.cos(a)*1.5,0,Math.sin(a)*1.5,.3,1.5,2.4,4)}
  sword.rotation.y=-1.2;
  const to=foe.position.clone().sub(o).setY(0);
  if(F.alive&&to.length()<2.1&&to.normalize().dot(f)>.2)hurtFoe(1,o.clone());
}

const clock=new THREE.Clock(),v3=new THREE.Vector3();
function loop(){
  const dt=Math.min(.05,clock.getDelta()),t=clock.elapsedTime;
  // move
  let mx=stick.x,mz=stick.y;
  if(keys.has('a')||keys.has('arrowleft'))mx-=1;if(keys.has('d')||keys.has('arrowright'))mx+=1;
  if(keys.has('w')||keys.has('arrowup'))mz-=1;if(keys.has('s')||keys.has('arrowdown'))mz+=1;
  const ml=Math.hypot(mx,mz);
  if(ml>.1&&P.hp>0){
    if(ml>1){mx/=ml;mz/=ml}
    const sp=5*dt,p=player.position;
    if(!blocked(p.x+mx*sp,p.z,.38))p.x+=mx*sp;
    if(!blocked(p.x,p.z+mz*sp,.38))p.z+=mz*sp;
    P.face.set(mx,0,mz).normalize();
    body.position.y=.75+Math.abs(Math.sin(t*10))*.06;
  }
  player.rotation.y+=((Math.atan2(P.face.x,P.face.z)-player.rotation.y+Math.PI*3)%(Math.PI*2)-Math.PI)*Math.min(1,dt*12);
  sword.rotation.y*=Math.pow(.001,dt);
  P.cd-=dt;P.mp=Math.min(P.mmax,P.mp+dt*.9);plight.intensity+=(10-plight.intensity)*Math.min(1,dt*4);
  // foe
  F.hurt=Math.max(0,F.hurt-dt);P.hurt=Math.max(0,P.hurt-dt);
  if(F.alive){
    const to=v3.copy(player.position).sub(foe.position).setY(0),d=to.length();
    foe.position.y=Math.sin(t*3)*.08;
    if(d<14&&d>.9&&P.hp>0){to.normalize().multiplyScalar(2.3*dt);if(!blocked(foe.position.x+to.x,foe.position.z,.4))foe.position.x+=to.x;if(!blocked(foe.position.x,foe.position.z+to.z,.4))foe.position.z+=to.z}
    foe.lookAt(player.position.x,foe.position.y,player.position.z);
    eyeM.color.setRGB(F.hurt?8:5,F.hurt?8:.5,F.hurt?8:.3);
    F.t-=dt;
    if(d<1.1&&F.t<=0&&P.hp>0){F.t=.9;P.hp--;P.hurt=.3;puff(player.position.clone().setY(1),25,3,.5,4,.4,.3);
      if(P.hp<=0){puff(player.position.clone().setY(1),200,5,1.4,3,2.5,2,1);player.visible=false;say('You fell…',2200);setTimeout(()=>{P.hp=P.max;P.mp=P.mmax;player.position.set(3*S,0,3*S);player.visible=true;foe.position.set(16*S,0,3*S)},2200)}}
    if(Math.random()<dt*6)emit(foe.position.x+(Math.random()-.5)*.6,.2,foe.position.z+(Math.random()-.5)*.6,0,.6,0,1,.9,.4,1.6);
  }else if((F.respawn-=dt)<=0){
    let best=floors[0],bd=0;floors.forEach(f=>{const d=Math.hypot(f[0]-player.position.x,f[1]-player.position.z);if(d>bd&&d<26){bd=d;best=f}});
    foe.position.set(best[0],0,best[1]);F.alive=true;foe.visible=true;F.hp=F.max=6+F.kills*2;
  }
  for(let i=pending.length-1;i>=0;i--)if((pending[i].t-=dt)<=0){pending[i].fn();pending.splice(i,1)}
  // braziers
  braziers.forEach(b=>{b.l.intensity=26+Math.sin(t*11+b.x)*4+Math.random()*4;b.fl.scale.y=1+Math.sin(t*14+b.z)*.15;if(Math.random()<dt*14)emit(b.x+(Math.random()-.5)*.4,1.5,b.z+(Math.random()-.5)*.4,(Math.random()-.5)*.4,1.6+Math.random(),(Math.random()-.5)*.4,1.2,3.5,1.4+Math.random(),.3)});
  // moss sway
  bladeData.forEach((b,i)=>{dm.position.set(b.x,0,b.z);dm.rotation.set(Math.sin(t*1.6+b.x*.6+b.p*.3)*.35,0,Math.cos(t*1.3+b.z*.5)*.2);dm.scale.set(1,b.h,1);dm.updateMatrix();blades.setMatrixAt(i,dm.matrix)});
  blades.instanceMatrix.needsUpdate=true;
  // particles
  for(let i=0;i<N;i++){const p=pd[i];
    if(p.life>0){p.life-=dt;const dr=Math.pow(p.drag,dt*60);p.vx*=dr;p.vy*=dr;p.vz*=dr;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;const a=Math.max(0,p.life/p.max);
      pos[i*3]=p.x;pos[i*3+1]=p.y;pos[i*3+2]=p.z;col[i*3]=p.r*a;col[i*3+1]=p.g*a;col[i*3+2]=p.b*a}
    else if(pos[i*3+1]!==-99){pos[i*3+1]=-99;col[i*3]=col[i*3+1]=col[i*3+2]=0}}
  pg.attributes.position.needsUpdate=true;pg.attributes.color.needsUpdate=true;
  // camera
  const tp=player.position;
  cam.position.lerp(v3.set(tp.x,9.5*camDist,tp.z+7.5*camDist),Math.min(1,dt*5));
  cam.lookAt(cam.position.x,0,cam.position.z-7.5*camDist);
  post.uniforms.hurt.value=P.hurt*1.5;
  renderer.setRenderTarget(rt);renderer.render(scene,cam);
  renderer.setRenderTarget(null);renderer.render(postScene,postCam);
  // HUD
  const bar=(v,m)=>'█'.repeat(Math.max(0,Math.round(v)))+'░'.repeat(Math.max(0,m-Math.round(v)));
  $('hud').innerHTML=`<span class="hp">HP ${bar(P.hp,P.max)}</span>\n<span class="mp">EM ${bar(P.mp,P.mmax)}</span>\n<span class="ok">Banished ${F.kills}</span>`;
  const tag=$('tag');
  if(F.alive){v3.set(foe.position.x,2.5,foe.position.z).project(cam);tag.style.display=v3.z<1?'block':'none';tag.style.left=(v3.x+1)/2*innerWidth+'px';tag.style.top=(1-v3.y)/2*innerHeight+'px';tag.textContent=`Hollow\n${'▮'.repeat(Math.max(0,F.hp))}${'▯'.repeat(Math.max(0,F.max-F.hp))}`}else tag.style.display='none';
  requestAnimationFrame(loop);
}
document.fonts.load('800 60px "JetBrains Mono"').catch(()=>{}).finally(()=>{drawFont();$('load').remove();say('A Hollow stirs in the hall');loop()});
}

/* 主程式：等上面那些 defer 的腳本（three.js、各作品的模型）都執行完才開始，所以它們不必擋住開場畫面 */
document.addEventListener('DOMContentLoaded',()=>{
'use strict';
const $=s=>document.querySelector(s);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

/* ---------- persisted state (prototype: this browser only) ---------- */
const KEY='innerRoom.v1';
const DEF={fire:50,timeMode:'real',hour:17.5,weather:'auto',owner:false,lamp:null,blamp:null,guestbook:[
  {id:'ex1',name:'（範例）路過的人',text:'這裡的光好溫柔。坐在沙發上聽海，想起很久沒有好好呼吸了。',date:'2026.10.26',hidden:false}
]};
let S;try{S=Object.assign({},DEF,JSON.parse(localStorage.getItem(KEY)||'{}'));}catch(e){S=Object.assign({},DEF);}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S));}catch(e){}};

/* ---------- renderer ---------- */
const canvas=$('#c');
// phones and tablets get a lighter room (fewer pixels, coarser shadows refreshed a few times a second, a thinner forest and
// fewer cherry blossoms): the same room, sized for a phone's GPU so it turns smoothly
const MOBILE=/iP(hone|ad|od)|Android/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const renderer=new THREE.WebGLRenderer({canvas,antialias:!MOBILE,powerPreference:'high-performance'});   // phones: no multisample buffers (a large slice of graphics memory; at a phone's pixel density the edges hardly show)
// computers with a built-in graphics chip (Intel UHD / Iris and the like) get the same lighter room as phones
const GPU_NAME=(()=>{try{const gl=renderer.getContext(),d=gl.getExtension('WEBGL_debug_renderer_info');return d?String(gl.getParameter(d.UNMASKED_RENDERER_WEBGL)):'';}catch(e){return '';}})();
const LOW=MOBILE||/Intel|SwiftShader|llvmpipe|Mali|Adreno|PowerVR/i.test(GPU_NAME)||(navigator.hardwareConcurrency||8)<=4;
// pictures are never uploaded larger than the screen can use: phones and light computers 1280 px on the long side, others 2048
const TEXMAX=MOBILE?1024:LOW?1280:2048;
function capCanvas(im){const k=Math.min(1,TEXMAX/Math.max(im.width||1,im.height||1)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.width*k));c.height=Math.max(1,Math.round(im.height*k));return c;}
{const _load=THREE.TextureLoader.prototype.load;THREE.TextureLoader.prototype.load=function(url,onLoad,onProg,onErr){
  return _load.call(this,url,t=>{const im=t.image;if(im&&im.width&&Math.max(im.width,im.height)>TEXMAX){const c=capCanvas(im);c.getContext('2d').drawImage(im,0,0,c.width,c.height);t.image=c;t.needsUpdate=true;}if(onLoad)onLoad(t);},onProg,onErr);};}
renderer.setPixelRatio(Math.min(devicePixelRatio,LOW?1.6:1.75));   // the same ceiling adaptRes walks with
renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.05;
renderer.useLegacyLights=true;
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFShadowMap;   // filtered over a wider footprint (shadow.radius) so edges are soft instead of stair-stepped
renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;   // (the very first render, whichever it is, makes the shadow maps) redrawn from the frame loop: 10 times a second on computers, 4 on phones (the sun moves slowly; nothing in the room moves fast)
/* soft shadow edges: three's PCF takes 17 fixed taps, which turns into a dotted pattern when spread wide. Instead sample a dense grid
   over the radius, nudged per pixel by a little noise, so the penumbra is a smooth gradient (lighter grid on phones and tablets). */
{const lo=/iP(hone|ad|od)|Android/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),N=lo?3:7;
 const a=THREE.ShaderChunk.shadowmap_pars_fragment,i=a.indexOf('#if defined( SHADOWMAP_TYPE_PCF )'),j=a.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
 if(i>0&&j>i&&a.slice(i,j).includes('dx0'))THREE.ShaderChunk.shadowmap_pars_fragment=a.slice(0,i)+`#if defined( SHADOWMAP_TYPE_PCF )
      vec2 texelSize=vec2(1.)/shadowMapSize;float stp=2.*shadowRadius/${N-1}.;
      vec2 jit=vec2(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))),fract(52.9829189*fract(dot(gl_FragCoord.yx,vec2(.06711056,.00583715)))))-.5;
      vec2 o0=shadowCoord.xy+texelSize*(jit*stp-shadowRadius);
      shadow=0.;
      for(int y=0;y<${N};y++)for(int x=0;x<${N};x++)shadow+=texture2DCompare(shadowMap,o0+vec2(float(x),float(y))*stp*texelSize,shadowCoord.z);
      shadow*=${(1/(N*N)).toFixed(6)};
    `+a.slice(j);}
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(70,1,0.05,1500);
camera.rotation.order='YXZ';
const player={x:-0.9,z:2.7,y:1.6,yaw:0,pitch:-0.05};

/* ---------- canvas textures ---------- */
function ctex(w,h,draw,rep){const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');draw(g,w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=renderer.capabilities.getMaxAnisotropy();if(rep)t.repeat.set(rep[0],rep[1]);return t;}
/* hand-painted (gouache-like) textures: neutral warm tones, tinted by each material's colour */
const R0=rng(7);
const tone=(v,a=1)=>`rgba(${v|0},${(v*.975)|0},${(v*.93)|0},${a})`;
function strokes(g,w,h,o){ // o: {n,base,vary,len,wid,ang,jit,alpha}
  for(let i=0;i<o.n;i++){
    const x=R0()*w,y=R0()*h,len=o.len[0]+R0()*(o.len[1]-o.len[0]),wid=o.wid[0]+R0()*(o.wid[1]-o.wid[0]);
    const ang=o.ang+(R0()-.5)*o.jit,v=o.base+(R0()-.5)*2*o.vary,a=o.alpha*(.5+R0()*.5);
    for(const [dx,dy] of [[0,0],[w,0],[-w,0],[0,h],[0,-h]]){
      g.save();g.translate(x+dx,y+dy);g.rotate(ang);g.fillStyle=tone(v,a);
      g.beginPath();g.ellipse(0,0,len/2,wid/2,0,0,Math.PI*2);g.fill();
      g.globalAlpha=.7;for(let k=0;k<4;k++){g.fillStyle=tone(v+(R0()-.5)*30,a*.8);g.fillRect(-len/2+R0()*len*.25,-wid/2+R0()*wid,len*(.55+R0()*.4),.7+R0());}
      g.restore();}
  }
}
const paintTex=(o,rep,size=512)=>ctex(size,size,(g,w,h)=>{g.fillStyle=tone(o.base);g.fillRect(0,0,w,h);strokes(g,w,h,o);if(o.after)o.after(g,w,h);},rep);
const brushTex=paintTex({n:520,base:236,vary:18,len:[30,110],wid:[8,22],ang:.5,jit:1.2,alpha:.28},[1,1]);
/* clay surfaces: barely-there speckle and soft grain; UVs are projected per metre, so repeats stay 1 */
const speckleTex=(seed,n,dot,alpha,blot=.04,size=256,blobs=40,rmin=30,rmax=80)=>ctex(size,size,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);const R=rng(seed);
  for(let i=0;i<blobs;i++){const x=R()*w,y=R()*h,r=rmin+R()*(rmax-rmin),a=blot*(.5+R()*.5);
    for(const [ox,oy] of [[0,0],[w,0],[-w,0],[0,h],[0,-h],[w,h],[-w,-h],[w,-h],[-w,h]]){   // wrap so tiles meet without a seam
      const gr=g.createRadialGradient(x+ox,y+oy,0,x+ox,y+oy,r);gr.addColorStop(0,`rgba(175,152,125,${a})`);gr.addColorStop(.6,`rgba(175,152,125,${a*.45})`);gr.addColorStop(1,'rgba(175,152,125,0)');g.fillStyle=gr;g.fillRect(0,0,w,h);}}
  for(let i=0;i<n;i++){g.fillStyle=`rgba(${dot},${alpha*(.4+R()*.6)})`;g.beginPath();g.arc(R()*w,R()*h,.5+R()*.9,0,7);g.fill();}},[1,1]);
// walls & ceiling: one big tile (~6 m) with a few broad, faint patches and an even fine speckle
const plasterTex=MOBILE?speckleTex(201,6500,'150,128,105',.11,.028,1024,9,130,310):speckleTex(201,26000,'150,128,105',.11,.028,2048,9,260,620);   // phones: a quarter of the memory (the same speckle, a little coarser)plasterTex.repeat.set(1/12,1/12);
const fabricTex=speckleTex(202,2800,'140,118,95',.12,.015,512,6,90,200);fabricTex.repeat.set(1/2,1/2);
const speckTex=speckleTex(203,1100,'110,88,64',.32,.0);
const rugTex=speckleTex(204,3600,'150,125,95',.16,.02,512,6,90,200);rugTex.repeat.set(1/2,1/2);
const woodTex=ctex(512,512,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);const R=rng(205);
  for(let k=0;k<22;k++){g.strokeStyle=`rgba(150,100,55,${.05+R()*.07})`;g.lineWidth=2+R()*4;g.beginPath();const y0=R()*h,amp=8+R()*22,fr=.005+R()*.006,ph=R()*6;
    for(let x=0;x<=w;x+=8)g.lineTo(x,y0+Math.sin(x*fr+ph)*amp+Math.sin(x*fr*3.1)*amp*.25);g.stroke();}},[1,1]);
const gradMap=new THREE.DataTexture(new Uint8Array([150,150,150,255,178,178,178,255,202,202,202,255,222,222,222,255,238,238,238,255,250,250,250,255,255,255,255,255]),7,1);
gradMap.minFilter=gradMap.magFilter=THREE.LinearFilter;gradMap.generateMipmaps=false;gradMap.needsUpdate=true;
const puffTex=ctex(128,128,(g,w,h)=>{const gr=g.createRadialGradient(64,64,0,64,64,64);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.5,'rgba(255,255,255,.45)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,w,h);});
puffTex.wrapS=puffTex.wrapT=THREE.ClampToEdgeWrapping;

/* ---------- materials ---------- */
const mat=(color,_r,o={})=>new THREE.MeshToonMaterial(Object.assign({color,map:null,gradientMap:gradMap,fog:false},o));
const M={
  wall:mat(0xF3E8D5,.95,{map:plasterTex}),
  ceil:mat(0xF7EFE3,.95,{map:plasterTex}),
  floor:mat(0xE6CDA6,.55,{map:woodTex}),
  trim:mat(0xF6EEE1,.6),
  oak:mat(0xEAD7B6,.55,{map:woodTex}),
  oakDark:mat(0xBF9C72,.6,{map:woodTex}),
  sofa:mat(0xEADFCB,.95,{map:fabricTex}),
  sofa2:mat(0xDCCDB3,.95,{map:fabricTex}),
  linen:mat(0xF8F4EC,.92,{map:fabricTex}),
  khaki:mat(0xCDB792,.95,{map:fabricTex}),
  white:mat(0xF6F3EC,.45),
  ceramic:mat(0xEDE4D5,.7,{map:speckTex}),
  ceramicBack:mat(0xDCCDB6,.85,{map:speckTex}),
  rug:mat(0xEFE6D6,1,{map:rugTex}),
  clay:mat(0xC79F7C,.85),
  stone:mat(0x9C9184,.9),
  log:mat(0x5B4232,.95),
  metal:mat(0xBFA685),
  glass:new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.04,metalness:0,transmission:0,transparent:true,opacity:.12,depthWrite:false}),
  cupGlass:new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.05,transparent:true,opacity:.25,depthWrite:false,side:THREE.DoubleSide}),
  hit:new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false,colorWrite:false}),
};

/* ---------- geometry helpers ---------- */
function rbox(w,h,d,r,n=10){
  r=Math.max(0.001,Math.min(r,w/2,h/2,d/2)*0.999);
  const inR=1/n,g=new THREE.BoxGeometry(1,1,1,n,n,n);
  const P=g.attributes.position,N=g.attributes.normal,half=[w/2,h/2,d/2];
  const v=[0,0,0],inner=[0,0,0],off=[0,0,0];
  for(let i=0;i<P.count;i++){
    v[0]=P.getX(i);v[1]=P.getY(i);v[2]=P.getZ(i);
    for(let a=0;a<3;a++){const t=v[a],s=t<0?-1:1,at=Math.abs(t);
      if(at<=inR+1e-6){inner[a]=t/inR*(half[a]-r);off[a]=0;}
      else{inner[a]=s*(half[a]-r);off[a]=s*((at-inR)/(.5-inR))*r;}}
    const L=Math.hypot(off[0],off[1],off[2])||1;
    const dx=off[0]/L,dy=off[1]/L,dz=off[2]/L;
    P.setXYZ(i,inner[0]+dx*r,inner[1]+dy*r,inner[2]+dz*r);N.setXYZ(i,dx,dy,dz);
  }
  return planarUV(g,2);
}
const targets=[];
function add(geo,material,x,y,z,parent=scene,o={}){
  const m=new THREE.Mesh(geo,material);m.position.set(x,y,z);
  m.castShadow=o.cast!==false;m.receiveShadow=o.receive!==false;
  if(o.ry)m.rotation.y=o.ry;if(o.rx)m.rotation.x=o.rx;if(o.rz)m.rotation.z=o.rz;
  if(o.act)m.userData.act=o.act;
  parent.add(m);if(o.ray!==false)targets.push(m);return m;
}
// walls and ceiling cast their shadow from the side facing the sun, so their inner faces are properly shaded when the sun is behind them
// (the soft toon ramp never goes fully dark, so an unshadowed back face would otherwise glow as if sunlit)
M.wall.shadowSide=THREE.FrontSide;M.ceil.shadowSide=THREE.FrontSide;
const box=(x1,x2,y1,y2,z1,z2,material,o={})=>{const w=x2-x1,h=y2-y1,d=z2-z1,mn=Math.min(w,h,d);
  // walls and ceiling meet each other: square edges, so their joints close without a rounded groove that catches the light as a white line
  const geo=(material===M.wall||material===M.ceil)?planarUV(new THREE.BoxGeometry(w,h,d),2):rbox(w,h,d,Math.min(.045,mn*.32),mn>.3?4:6);
  return add(geo,material,(x1+x2)/2,(y1+y2)/2,(z1+z2)/2,o.parent||scene,o);};
function group(x,y,z,ry=0,act){const g=new THREE.Group();g.position.set(x,y,z);g.rotation.y=ry;if(act)g.userData.act=act;scene.add(g);return g;}
function ellipseShape(rx,ry,seg){const s=new THREE.Shape();s.absellipse(0,0,rx,ry,0,Math.PI*2,false,0);return s;}

/* ============================================================
   ROOM SHELL  (x: west→east −5..5, z: north→south −3.5..3.5)
   ============================================================ */
const W=0.08;
// floor & ceiling/roof
{const R=rng(321),fm=[mat(0xE9D0A8,0,{map:woodTex}),mat(0xE3C79C,0,{map:woodTex}),mat(0xEDD6B2,0,{map:woodTex})];
 const rowW=.5;for(let zi=0;zi<14;zi++){const z0=-3.5+zi*rowW;let x=-5-R()*1.2;
   while(x<5){const len=1.3+R()*1.1,x1=Math.max(-5,x),x2=Math.min(5,x+len);
     if(x2-x1>.05)add(rbox(x2-x1-.012,.07,rowW-.012,.028,4),fm[Math.floor(R()*3)],(x1+x2)/2,-.035,z0+rowW/2,scene,{cast:false,ray:false});
     x+=len;}}}
// ceiling and roof in one thick slab, with a round skylight over the ring sofa (the slab is thick so the sun's shadow can never leak through elsewhere)
const SKY_HOLE={x:0,z:.2,r:.95};
{const sh=new THREE.Shape();sh.moveTo(-5.35,-3.85);sh.lineTo(5.35,-3.85);sh.lineTo(5.35,3.85);sh.lineTo(-5.35,3.85);sh.closePath();
 const hole=new THREE.Path();hole.absarc(SKY_HOLE.x,SKY_HOLE.z,SKY_HOLE.r,0,Math.PI*2,true);sh.holes.push(hole);
 const g=new THREE.ExtrudeGeometry(sh,{depth:.4,bevelEnabled:false,curveSegments:64});g.rotateX(Math.PI/2);g.translate(0,3.3,0);g.computeVertexNormals();planarUV(g,2);
 add(g,M.ceil,0,0,0,scene,{ray:false});
 // the skylight: a pane of glass at the top of the shaft, a slim oak ring where the shaft meets the ceiling
 add(new THREE.CircleGeometry(SKY_HOLE.r,64).rotateX(Math.PI/2),M.glass,SKY_HOLE.x,3.27,SKY_HOLE.z,scene,{cast:false,receive:false,ray:false});
 add(new THREE.TorusGeometry(SKY_HOLE.r+.012,.022,10,96).rotateX(Math.PI/2),M.oak,SKY_HOLE.x,2.9,SKY_HOLE.z,scene,{cast:false,ray:false});
 // rain on the skylight, seen from below: drops of every size sitting on the glass like little lenses (a faint dark rim where they bend
 // the sky, one small highlight), gathered in patches; each lands with a tiny splash, sits a while, slides a little and runs off.
 // Only when it rains; more drops in heavier rain, the highlights warm at night (the room's light).
 {const m=new THREE.Mesh(new THREE.CircleGeometry(SKY_HOLE.r,64).rotateX(Math.PI/2),new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
   uniforms:{uT:{value:0},uRain:{value:0},uDay:{value:1}},
   vertexShader:`varying vec2 vP;void main(){vP=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`uniform float uT,uRain,uDay;varying vec2 vP;
     float h1(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
     vec2 h2(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
     float vn(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),u.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),u.x),u.y);}
     void drops(vec2 uv,float cell,float seed,float chance,float rmin,float rmax,inout vec4 acc){
       vec2 g=uv/cell,id=floor(g),f=fract(g);
       for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 o=vec2(i,j),cid=id+o+seed;
         float clump=vn((id+o)*cell*9.+seed);
         if(h1(cid*1.7)>chance*(.35+.9*clump))continue;
         float per=5.+h1(cid+3.)*9.,life=fract(uT/per+h1(cid+7.));
         vec2 c=o+.25+.5*h2(cid);c.y+=life*life*.6;
         float r=mix(rmin,rmax,pow(h1(cid+11.),2.2))/cell;
         float d=length(f-c)/r;if(d>1.3)continue;
         float fade=smoothstep(0.,.04,life)*(1.-smoothstep(.8,1.,life));
         float body=smoothstep(1.,.8,d),rim=smoothstep(.55,.95,d)*body;
         float hi=smoothstep(.32,.0,length(f-c+vec2(.32,.36)*r)/r);
         float sp=smoothstep(.06,0.,life)*smoothstep(1.3,.2,d)*.5;
         acc+=vec4(rim*.3,hi*.85+sp,body*.08,0.)*fade;}}
     void main(){vec4 a=vec4(0.);
       drops(vP,.09,0.,uRain*.65,.006,.017,a);
       drops(vP,.035,17.,uRain*.9,.0025,.006,a);
       drops(vP,.016,31.,uRain*.8,.001,.0025,a);
       float edge=smoothstep(${(SKY_HOLE.r).toFixed(2)},${(SKY_HOLE.r-.04).toFixed(2)},length(vP))*smoothstep(.03,.25,uRain);
       vec3 light=mix(vec3(1.,.85,.68),vec3(.9,.93,.97),uDay)*(.55+.45*uDay),dark=vec3(.05,.06,.08);
       float ra=min(a.x,.35),ha=min(a.y,.8),ba=min(a.z,.2),al=ra+ha+ba;
       vec3 col=(dark*ra+light*ha+light*.6*ba)/max(al,1e-4);
       gl_FragColor=vec4(col,clamp(al,0.,1.)*edge);}`}));
  m.position.set(SKY_HOLE.x,3.262,SKY_HOLE.z);m.renderOrder=3;m.frustumCulled=false;scene.add(m);window.__skyRain=m.material.uniforms;window.__skyRainMesh=m;}
 add(new THREE.TorusGeometry(SKY_HOLE.r-.004,.012,8,96).rotateX(Math.PI/2),M.trim,SKY_HOLE.x,3.26,SKY_HOLE.z,scene,{cast:false,ray:false});}
// house body below (seen from balcony)
box(-5.22,5.22,-6.2,-0.01,-3.72,3.72,M.wall,{ray:false});   // casts: otherwise the sun through the skylight goes on down through the floor and lights its outside face below the balcony
// north wall: balcony opening x −4.0..−1.6, h 2.4
box(-5.22,-4.0,0,3.06,-3.72,-3.42,M.wall);
box(-4.0,-1.6,2.4,3.06,-3.72,-3.42,M.wall);
// north wall, east part: mountain window over the bed, x 2.85..4.75 (as wide as the bed), y 1.0..2.35
const MW={x1:2.8,x2:4.6,y1:.7,y2:2.35};
box(-1.6,MW.x1,0,3.06,-3.72,-3.42,M.wall);
box(MW.x1,MW.x2,0,MW.y1-.05,-3.72,-3.42,M.wall);
box(MW.x1,MW.x2,MW.y2,3.06,-3.72,-3.42,M.wall);
box(MW.x2,5.22,0,3.06,-3.72,-3.42,M.wall);
// east wall: solid
box(4.92,5.22,0,3.06,-3.72,3.72,M.wall);
// south wall: door x −1.45..−0.45, h 2.15
box(-5.22,-1.45,0,3.06,3.42,3.72,M.wall);
box(-1.45,-0.45,2.15,3.06,3.42,3.72,M.wall);
box(-0.45,5.22,0,3.06,3.42,3.72,M.wall);
// west wall: the white wall
box(-5.22,-4.92,0,3.06,-3.72,3.72,M.wall,{act:{type:'whitewall',label:'白牆'}});
// baseboards
[[-4.92,-4.0,-3.42,-3.405],[-1.6,4.92,-3.42,-3.405],[-4.92,-1.45,3.405,3.42],[-0.45,4.92,3.405,3.42]].forEach(b=>box(b[0],b[1],0,.08,b[2],b[3],M.trim,{ray:false}));
[[-4.92,-4.905],[4.905,4.92]].forEach(b=>box(b[0],b[1],0,.08,-3.42,3.42,M.trim,{ray:false}));

/* ---------- entrance door (south, centre-left) ---------- */
box(-1.45,-1.4,0,2.15,3.36,3.44,M.trim);box(-0.5,-0.45,0,2.15,3.36,3.44,M.trim);box(-1.45,-0.45,2.1,2.15,3.36,3.44,M.trim);
// the door gets its own oak with the walls' shadow setting: the sun outside must not light its inner face through the door itself
const doorMat=M.oak.clone();doorMat.shadowSide=THREE.FrontSide;
const door=add(rbox(.98,2.13,.05,.01),doorMat,-0.95,1.07,3.45,scene,{act:{type:'door',label:'房門'}});
add(new THREE.SphereGeometry(.03,16,12),M.metal,-0.55,1.0,3.41,scene,{ray:false});

/* ---------- balcony (north-west) ---------- */
// straight sides out from the wall, then the outer edge sweeps out in an arc (2026-11-24: pushed out, its rail curved): 2.2 m deep at the middle
const BAL={x1:-4.45,x2:-1.15,zw:-3.58,zs:-4.75,dz:1.0};BAL.cx=(BAL.x1+BAL.x2)/2;BAL.a=(BAL.x2-BAL.x1)/2;
{const sh=new THREE.Shape();sh.moveTo(BAL.x1,BAL.zw);sh.lineTo(BAL.x1,BAL.zs);
 for(let i=1;i<=48;i++){const t=Math.PI-i/48*Math.PI;sh.lineTo(BAL.cx+BAL.a*Math.cos(t),BAL.zs-BAL.dz*Math.sin(t));}
 sh.lineTo(BAL.x2,BAL.zw);sh.closePath();
 const g=new THREE.ExtrudeGeometry(sh,{depth:.12,bevelEnabled:false,curveSegments:48});g.rotateX(Math.PI/2);g.computeVertexNormals();add(g,M.white,0,0,0,scene);}   // the slab (shape drawn in x/z, extruded downward)
{const ri=.03,path=new THREE.CurvePath(),in_=BAL.x1+ri,ix=BAL.x2-ri,ia=BAL.a-ri,id=BAL.dz-ri;   // the rail's line, just inside the slab's edge
 const arc=new THREE.Curve();arc.getPoint=(t,o=new THREE.Vector3())=>{const u=Math.PI*(1-t);return o.set(BAL.cx+ia*Math.cos(u),0,BAL.zs-id*Math.sin(u));};
 path.add(new THREE.LineCurve3(new THREE.Vector3(in_,0,BAL.zw),new THREE.Vector3(in_,0,BAL.zs)));path.add(arc);path.add(new THREE.LineCurve3(new THREE.Vector3(ix,0,BAL.zs),new THREE.Vector3(ix,0,BAL.zw)));
 const pts=path.getSpacedPoints(160);
 const top=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(p.x,.98,p.z))),320,.025,10,false);add(top,M.white,0,0,0,scene);   // round handrail along the sides and the arc
 const L=path.getLength(),n=Math.round(L/.75);for(let i=0;i<=n;i++){const p=path.getPointAt(i/n);add(new THREE.CylinderGeometry(.018,.018,.98,10),M.white,p.x,.49,p.z,scene,{ray:false});}   // posts, evenly along it
 const gp=[],gi=[];pts.forEach((p,i)=>{gp.push(p.x,.06,p.z,p.x,.94,p.z);if(i)gi.push(2*i-2,2*i-1,2*i,2*i-1,2*i+1,2*i);});   // glass between, following the curve
 const gg=new THREE.BufferGeometry();gg.setAttribute('position',new THREE.Float32BufferAttribute(gp,3));gg.setIndex(gi);gg.computeVertexNormals();add(gg,M.glass,0,0,0,scene,{cast:false,ray:false});}
// sliding glass doors
box(-4.0,-3.95,0,2.4,-3.6,-3.4,M.trim);box(-1.65,-1.6,0,2.4,-3.6,-3.4,M.trim);
function glassPanel(cx,z){const g=new THREE.Group();g.position.set(cx,0,z);scene.add(g);
  const act={type:'glassdoor',label:'落地窗'};
  const f=(x1,x2,y1,y2)=>{const m=box(x1,x2,y1,y2,-.025,.025,M.white,{parent:g,act});};
  f(-.6,-.56,0,2.38);f(.56,.6,0,2.38);f(-.6,.6,0,.06);f(-.6,.6,2.32,2.38);
  add(new THREE.PlaneGeometry(1.12,2.26),M.glass,0,1.19,0,g,{cast:false,act});
  return g;}
const fixedPanel=glassPanel(-2.2,-3.46);
const slidePanel=glassPanel(-3.4,-3.54);
let doorOpen=0,doorTarget=0;
// table, chairs, drinks
function chair(x,z,ry,parent=scene){const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=ry;parent.add(g);
  const act={type:'chair',label:'白色椅子・坐下看海',x,z,ry};
  add(rbox(.44,.05,.42,.02),M.white,0,.45,0,g,{act});
  add(rbox(.44,.42,.04,.02),M.white,0,.7,-.2,g,{rx:-.08,act});
  for(const sx of[-.19,.19])for(const sz of[-.18,.18])add(new THREE.CylinderGeometry(.014,.012,.45,10),M.white,sx,.225,sz,g,{act});
  return g;}
const balT={x:-2.8,z:-4.55};
add(new THREE.CylinderGeometry(.34,.34,.03,40),M.white,balT.x,.72,balT.z,scene,{act:{type:'btable',label:'白色小圓桌'}});
add(new THREE.CylinderGeometry(.03,.03,.7,12),M.white,balT.x,.36,balT.z);
add(new THREE.CylinderGeometry(.2,.22,.02,32),M.white,balT.x,.01,balT.z);
chair(-3.45,-4.33,Math.PI*.78);chair(-2.15,-4.33,-Math.PI*.78);
function drink(x,z,liquid,idx){const g=new THREE.Group();g.position.set(x,.735,z);scene.add(g);
  const act={type:'drink',idx,label:idx===0?'夏日特調・柚子氣泡':'夏日特調・百香果冰茶'};
  add(new THREE.CylinderGeometry(.036,.03,.13,24,1,true),M.cupGlass,0,.065,0,g,{cast:false,act});
  add(new THREE.CylinderGeometry(.03,.026,.002,24),M.cupGlass,0,.001,0,g,{cast:false,ray:false});
  add(new THREE.CylinderGeometry(.033,.028,.1,24),mat(liquid,.2,{transparent:true,opacity:.82}),0,.052,0,g,{cast:false,act});
  for(let i=0;i<3;i++)add(new THREE.BoxGeometry(.018,.018,.018),mat(0xffffff,.05,{transparent:true,opacity:.5}),(i-1)*.012,.095+i*.006,(i%2)*.01,g,{cast:false,ray:false,ry:i});
  add(new THREE.CylinderGeometry(.004,.004,.2,8),mat(0xF2E9D8,.5),.012,.12,0,g,{rz:.22,ray:false});
  add(new THREE.CylinderGeometry(.03,.03,.005,20),mat(idx===0?0xF4D35E:0xE9B44C,.6),.034,.12,0,g,{rz:Math.PI/2.3,ray:false});
  return g;}
drink(-2.92,-4.47,0xF2B98A,0);drink(-2.66,-4.65,0xE88A6A,1);

/* ---------- bookshelf (north wall, centre) ---------- */
const JOURNAL_CATS=[
  {key:'dream',name:'夢境紀錄',colors:[0xB8BCCB,0x9EA3B8,0xCFC7D6,0xA89DB3,0xC4CAD3]},
  {key:'aware',name:'覺察筆記',colors:[0xB9C2A5,0x9EAA8A,0xD6DCC8,0x8C977A,0xC7CBB4]},
  {key:'mood',name:'心情日記',colors:[0xE8D7BF,0xD9B99B,0xC9A27E,0xF0E4D0,0xBFA48A]},
  {key:'mood',name:'心情日記',colors:[0xE8D7BF,0xD9B99B,0xC9A27E,0xF0E4D0,0xBFA48A]},
];
const KC_BOX={W:.27,D:.2,H:.045,T:.008,FLOOR:.0085};
const PH_BOX={W:.25,D:.185,H:.055,T:.006,FLOOR:.006};   // 攝影作品的盒子（書桌櫃最下層最右邊）：寬、深、高、壁、底的厚度   // the keychain box: width, depth, height, wall, floor thickness
let KCBOX=null;   // where the open box of keychains stands on the desk: {x, y (desk top), z}
let HUTCH=null;   // the hutch's shelves, for the dream books: {zB, rows:[[y, xFrom, xTo]], height:[clear height per row]}
function buildHutch(){   // (built after the clay materials exist) a clay hutch desk: turned legs and two drawers below, a wavy-sided hutch of shelves above, a little flower on the crest
  const act={type:'shelf',label:'書桌櫃'};
  const W=1.6,cx=.125,X1=cx-W/2,X2=cx+W/2,zB=-3.41;
  const bodyM=clay(0xD8A06C,grain),innerM=clay(0xC58C5B,grain),knobM=clay(0xE8C072),D=(g)=>planarUV(g,2);
  const put=(g,m,x,y,z,o={})=>{const r=add(g,m,x,y,z,scene,Object.assign({act},o));r.userData.noInk=true;return r;};
  // desk
  const DT=.8,DD=.6;
  put(D(rbox(W+.1,.06,DD+.03,.028,6)),bodyM,cx,DT-.03,zB+DD/2+.01);
  put(D(rbox(W-.06,.14,DD-.08,.02,4)),bodyM,cx,DT-.13,zB+DD/2-.02);
  const fz=zB+DD-.06-.015;   // drawer fronts flush with the apron
  const drawer=(x,w,out)=>{put(D(rbox(w,.105,.03,.018,4)),bodyM,x,DT-.13,fz+out);
    if(out>0){put(D(rbox(w-.04,.07,out+.02,.008,3)),innerM,x,DT-.14,fz+out/2-.01);}
    put(new THREE.SphereGeometry(.022,16,12),knobM,x,DT-.13,fz+out+.025);};
  drawer(cx-.36,.66,0);drawer(cx+.35,.7,0);
  const leg=new THREE.LatheGeometry([[0,0],[.02,0],[.024,.03],[.02,.06],[.026,.1],[.036,.4],[.04,.5],[.046,.53],[.044,.56],[.046,.6],[.046,DT-.2],[0,DT-.2]].map(p=>new THREE.Vector2(p[0],p[1])),24);
  for(const lx of[X1+.07,X2-.07])for(const lz of[zB+.08,zB+DD-.1])put(leg,bodyM,lx,0,lz);
  // hutch
  const HB=DT,HT=2.25,HD=.3;
  put(D(new THREE.BoxGeometry(W-.12,HT-HB,.02)),innerM,cx,(HB+HT)/2,zB+.01);
  const side=(s)=>{const sh=new THREE.Shape(),H=HT-HB,N=40;sh.moveTo(0,0);sh.lineTo(0,H);
    for(let i=0;i<=N;i++){const t=i/N,y=H-t*H,wv=.055+.02*Math.sin(t*Math.PI*4.5+.6)+(t<.06?.015*Math.sin(t/.06*Math.PI):0);sh.lineTo(-wv,y);}
    sh.lineTo(0,0);
    const g=D(new THREE.ExtrudeGeometry(sh,{depth:HD-.03,bevelEnabled:true,bevelSize:.012,bevelThickness:.015,bevelSegments:4,curveSegments:24}));
    const m=put(g,bodyM,s<0?X1+.1:X2-.1,HB,zB+.015);if(s>0)m.scale.x=-1;return m;};
  side(-1);side(1);
  const inX1=X1+.1,inX2=X2-.1,inW=inX2-inX1;
  // first tier: two little drawers on the left, an open cubby on the right
  const T1=1.22,dw=.46;
  put(D(rbox(.02,T1-HB,HD-.04,.008,3)),bodyM,inX1+dw+.01,(HB+T1)/2,zB+HD/2);
  for(const k of[0,1]){const y=HB+.02+.095+k*.195;
    put(D(rbox(dw-.02,.17,.04,.016,4)),bodyM,inX1+dw/2,y,zB+HD-.055);
    put(D(rbox(.1,.034,.012,.008,3)),knobM,inX1+dw/2,y+.01,zB+HD-.03);
    put(D(rbox(.07,.014,.014,.005,3)),innerM,inX1+dw/2,y+.01,zB+HD-.023,{ray:false});}
  put(D(rbox(W-.02,.055,HD+.05,.025,5)),bodyM,cx,T1,zB+HD/2+.02);           // the thick ledge
  const shelfY=[1.575,1.925];
  for(const y of shelfY)put(D(rbox(inW+.02,.038,HD-.02,.017,4)),bodyM,cx,y,zB+HD/2);
  put(D(rbox(inW+.06,.045,HD,.02,4)),bodyM,cx,HT,zB+HD/2);
  // crest with a little clay flower
  {const sh=new THREE.Shape(),hw=inW/2+.02,N=48;sh.moveTo(-hw,0);
    for(let i=0;i<=N;i++){const x=-hw+i/N*2*hw,u=x/hw;const y=.07+.13*Math.exp(-u*u*4.5)-.025*Math.exp(-Math.pow((Math.abs(u)-.6)/.15,2))+.03*Math.exp(-Math.pow((Math.abs(u)-.95)/.06,2));sh.lineTo(x,y);}
    sh.lineTo(hw,0);sh.lineTo(-hw,0);
    put(D(new THREE.ExtrudeGeometry(sh,{depth:.025,bevelEnabled:true,bevelSize:.012,bevelThickness:.012,bevelSegments:4,curveSegments:24})),bodyM,cx,HT+.01,zB+.02);
    const fy=HT+.13,fzz=zB+.065,petal=clay(0xD9714F),leafM=clay(0x87965F);
    for(let i=0;i<5;i++){const an=i/5*Math.PI*2;const p=put(new THREE.SphereGeometry(.022,14,10),petal,cx+Math.cos(an)*.026,fy+Math.sin(an)*.026,fzz);p.scale.z=.45;}
    put(new THREE.SphereGeometry(.014,12,8),knobM,cx,fy,fzz+.008).scale.z=.6;
    for(const s of[-1,1]){const st=put(new THREE.CylinderGeometry(.005,.005,.15,6),leafM,cx+s*.12,fy-.01,fzz-.004,{rz:Math.PI/2+s*.12});
      for(const k of[0,1,2]){const l=put(new THREE.SphereGeometry(.016,10,8),leafM,cx+s*(.08+k*.04),fy-.01+(k%2?.016:-.014)+s*.004*k,fzz);l.scale.set(1.2,.6,.4);l.rotation.z=s*(k%2?.6:-.6);}}}
  // the three upper shelves are kept for the dream books (one book for each dream, filled in from Notion); the ceramic vase stays
  const R=rng(42);
  HUTCH={zB,rows:[[T1+.0275,inX1+.03,inX2-.03],[shelfY[0]+.019,inX1+.03,inX2-.24],[shelfY[1]+.019,inX1+.42,inX2-.42]],fx:inX2-.03,gx:inX1+.03,height:[shelfY[0]-.019-(T1+.0275),shelfY[1]-.019-(shelfY[0]+.019),HT-.0225-(shelfY[1]+.019)]};
  put(new THREE.CylinderGeometry(.05,.065,.2,24),M.ceramic,inX2-.12,shelfY[0]+.019+.1,zB+.17,{act:{type:'shelf',label:'陶瓶'}});
  // the cubby: an open box (no lid) on the desk, holding three keychains the owner designed (models/keychains); each can be picked up
  KCBOX={x:inX1+dw+.04+(inW-dw)/2,y:HB,z:zB+.14};   // the box itself is picked up as a whole (see kcBoxObj)
  // matching clay chair beside the desk, between the hutch and the bed, angled toward the desk
  {const CH={x:1.3,z:-3.0},dx=-.8,dz=.6,cg=new THREE.Group();cg.position.set(CH.x,0,CH.z);cg.rotation.y=Math.atan2(dx,dz);scene.add(cg);
   const ca={type:'hchair',label:'書桌椅'},cp=(g,m,x,y,z,o={})=>{const r=add(g,m,x,y,z,cg,Object.assign({act:ca},o));r.userData.noInk=true;return r;};
   const SH=.46,SW=.44,SD=.42;
   const cleg=new THREE.LatheGeometry([[0,0],[.016,0],[.019,.025],[.016,.05],[.021,.08],[.028,.3],[.031,.36],[.034,.38],[.032,.4],[.034,SH-.03],[0,SH-.03]].map(p=>new THREE.Vector2(p[0],p[1])),20);
   for(const lx of[-SW/2+.04,SW/2-.04])for(const lz of[-SD/2+.04,SD/2-.04])cp(cleg,bodyM,lx,0,lz);
   cp(D(rbox(SW-.04,.06,SD-.04,.02,4)),bodyM,0,SH-.06,0);                    // apron
   cp(D(rbox(SW+.03,.05,SD+.03,.024,6)),bodyM,0,SH,.005);                    // thick rounded seat
   cp(D(rbox(SW-.06,.03,SD-.06,.015,4)),innerM,0,SH+.03,.01);               // a soft cushion pad
   // back: two posts, a slat, and a wavy crest rail with a little flower
   for(const s of[-1,1]){const p=cp(new THREE.CapsuleGeometry(.022,.42,6,14),bodyM,s*(SW/2-.04),SH+.24,-SD/2+.03);p.rotation.x=-.08;
     cp(new THREE.SphereGeometry(.03,14,10),bodyM,s*(SW/2-.04),SH+.47,-SD/2+.01);}
   cp(D(rbox(SW-.1,.05,.025,.012,4)),bodyM,0,SH+.2,-SD/2+.02,{rx:-.08});
   {const sh=new THREE.Shape(),hw=SW/2-.04,N=32;sh.moveTo(-hw,0);
    for(let i=0;i<=N;i++){const x=-hw+i/N*2*hw,u=x/hw;sh.lineTo(x,.06+.05*Math.exp(-u*u*4)-.012*Math.exp(-Math.pow((Math.abs(u)-.6)/.15,2)));}
    sh.lineTo(hw,0);sh.lineTo(-hw,0);
    cp(D(new THREE.ExtrudeGeometry(sh,{depth:.02,bevelEnabled:true,bevelSize:.01,bevelThickness:.01,bevelSegments:4,curveSegments:16})),bodyM,0,SH+.37,-SD/2,{rx:-.08});
    const petal=clay(0xD9714F),fy=SH+.455,fz=-SD/2+.035;
    for(let i=0;i<5;i++){const an=i/5*Math.PI*2;const p=cp(new THREE.SphereGeometry(.011,10,8),petal,Math.cos(an)*.013,fy+Math.sin(an)*.013,fz);p.scale.z=.45;}
    cp(new THREE.SphereGeometry(.007,10,8),knobM,0,fy,fz+.004);}
   (window.PENDING_SOLIDS=window.PENDING_SOLIDS||[]).push([CH.x-.3,CH.x+.3,CH.z-.3,CH.z+.3]);
   window.HCHAIR={x:CH.x,z:CH.z,fx:dx,fz:dz};}
}

/* ---------- bed (north-east), window sill ---------- */
const bedAct={type:'bed',label:'雙人床'};
const BZ=-2.3; // bed centre: the 220 cm-wide bed's long side sits against the north wall (its north edge stays at z -3.4)
/* ---------- clay-style bed, built from the owner's three-view reference ----------
   honey-wood headboard with big round top corners, thin rounded platform on four stubby legs,
   cream sheet at the head, a fat oatmeal duvet over the foot, two big pillows, a small one, a terracotta knit cushion */
// same toon lighting family as the rest of the room, with more and gentler steps so the clay stays soft and round
const clayGrad=new THREE.DataTexture(new Uint8Array([150,150,150,255,178,178,178,255,202,202,202,255,222,222,222,255,238,238,238,255,250,250,250,255,255,255,255,255]),7,1);
clayGrad.minFilter=clayGrad.magFilter=THREE.LinearFilter;clayGrad.generateMipmaps=false;clayGrad.needsUpdate=true;
const clay=(color,map)=>new THREE.MeshToonMaterial({color,map:map||null,gradientMap:clayGrad,fog:false});
// project UVs from position by the dominant normal axis, so dots and grain never smear around rounded edges
function planarUV(g,scale){const P=g.attributes.position,N=g.attributes.normal,uv=new Float32Array(P.count*2);
  for(let i=0;i<P.count;i++){const nx=Math.abs(N.getX(i)),ny=Math.abs(N.getY(i)),nz=Math.abs(N.getZ(i));let u,v;
    if(ny>=nx&&ny>=nz){u=P.getX(i);v=P.getZ(i);}else if(nx>=nz){u=P.getZ(i);v=P.getY(i);}else{u=P.getX(i);v=P.getY(i);}
    uv[i*2]=u*scale;uv[i*2+1]=v*scale;}
  g.setAttribute('uv',new THREE.BufferAttribute(uv,2));return g;}
const speckle=ctex(256,256,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);const R=rng(91);
  for(let i=0;i<900;i++){g.fillStyle=`rgba(${150+R()*30},${120+R()*25},${90},${.18+R()*.25})`;g.beginPath();g.arc(R()*w,R()*h,.5+R()*.9,0,7);g.fill();}});
const grain=ctex(512,512,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);const R=rng(92);
  for(let k=0;k<26;k++){g.strokeStyle=`rgba(150,90,40,${.06+R()*.07})`;g.lineWidth=2+R()*4;g.beginPath();const y0=R()*h,amp=10+R()*30,fr=.004+R()*.006,ph=R()*6;
    for(let x=0;x<=w;x+=8)g.lineTo(x,y0+Math.sin(x*fr+ph)*amp+Math.sin(x*fr*3.1)*amp*.25);g.stroke();}});
const knitTex=ctex(256,256,(g,w,h)=>{g.fillStyle='#f3e6dc';g.fillRect(0,0,w,h);
  const cols=8,rows=12,cw=w/cols,rh=h/rows;g.lineCap='round';
  for(let c=0;c<cols;c++){g.fillStyle='rgba(150,95,70,.18)';g.fillRect(c*cw-1,0,2,h);   // purl ditch between stitch columns
    for(let r=0;r<rows;r++){const x=c*cw+cw/2,y=r*rh+rh*.15;
      g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=cw*.3;g.beginPath();g.moveTo(x-cw*.3,y);g.lineTo(x,y+rh*.75);g.lineTo(x+cw*.3,y);g.stroke();
      g.strokeStyle='rgba(150,95,70,.22)';g.lineWidth=1.5;g.beginPath();g.moveTo(x-cw*.42,y+2);g.lineTo(x,y+rh*.9);g.lineTo(x+cw*.42,y+2);g.stroke();}}},[3,3]);
const CL={wood:clay(0xE0BE92,grain),sheet:clay(0xEADCC6),duvet:clay(0xE2D1B4,speckle),pillow:clay(0xFBF8F2),knit:clay(0xCF9877,knitTex)};
buildHutch();
// ---- on the right of the desk: a glass dome over a tiny cherry tree on a round grassy plinth, a sword stuck in the grass with a gourd and a red ribbon ----
const unb64=t=>{const bin=atob(t),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u.buffer;};
// figurines and the cherry tree: decimated meshes (quantized positions, normals, uvs) wearing their original colours baked into a small JPEG
const figGeo=(D,idx,big)=>{const pos=new Uint16Array(unb64(D.pos)),n=pos.length/3,P=new Float32Array(n*3);for(let i=0;i<n*3;i++){const a=i%3;P[i]=D.mn[a]+pos[i]/65535*(D.mx[a]-D.mn[a]);}
  const nb=new Int8Array(unb64(D.nrm)),N=new Float32Array(nb.length);for(let i=0;i<nb.length;i++)N[i]=nb[i]/127;
  const ub=new Uint16Array(unb64(D.uv)),U=new Float32Array(ub.length);for(let i=0;i<ub.length;i++)U[i]=ub[i]/65535;
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(P,3));g.setAttribute('normal',new THREE.BufferAttribute(N,3));g.setAttribute('uv',new THREE.BufferAttribute(U,2));
  g.setIndex(new THREE.BufferAttribute(big?new Uint32Array(unb64(D[idx])):new Uint16Array(unb64(D[idx])),1));return g;};
const figTex=(D)=>{const t=new THREE.Texture();t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;const im=new Image();
  {const c0=document.createElement('canvas');c0.width=c0.height=1;const g0=c0.getContext('2d');g0.fillStyle='#8f8178';g0.fillRect(0,0,1,1);t.image=c0;t.needsUpdate=true;}   /* a quiet bark-brown until the picture is decoded, never black */
  im.onload=()=>{const c=capCanvas(im);const g=c.getContext('2d');g.drawImage(im,0,0,c.width,c.height);
    t.dispose();t.image=c;t.needsUpdate=true;};im.src=D.tex;return t;};   // dispose first: the brown 1-px stand-in may already be on the graphics card, and a bigger picture does not fit in its slot (on phones the animals stayed brown)
// the figurines' colour harmony (less saturated, a touch of warm cream, softer contrast), done by the GPU as it draws, not pixel by pixel at load
const figHarm=m=>{m.onBeforeCompile=sh=>{sh.fragmentShader=sh.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
  { vec3 c=diffuseColor.rgb; float l=dot(c,vec3(.3,.55,.15)); vec3 v=vec3(l)+(c-vec3(l))*.72; v=v*.86+vec3(.62,.55,.46)*.14; diffuseColor.rgb=pow(max(v,vec3(0.)),vec3(.94)); }`);};m.customProgramCacheKey=()=>'figHarm';return m;};
// the heavier model data (the cherry tree in full, the clay animals, the Buddha, the Pocky box) arrives in the background after the
// page opens; whatever needs it waits here and is built the moment it lands. The room itself never waits for it.
let modelsReady=false;const _mq=[];
function whenModels(fn){if(modelsReady){try{fn();}catch(e){console.warn(e);}}else _mq.push(fn);}
function loadModels(){if(loadModels.s)return;const sc=document.createElement('script');sc.src='data/models.js?v=2026-11-18a';sc.async=true;
  sc.onload=()=>{modelsReady=true;for(const f of _mq.splice(0)){try{f();}catch(e){console.warn('模型建立失敗',e);}}setTimeout(prewarm,400);};
  sc.onerror=()=>{loadModels.s=null;setTimeout(loadModels,4000);};document.head.appendChild(sc);loadModels.s=sc;}
const SKU={};
// cherry blossom shapes for the dome: a single petal (rounded, narrowing to its base, a small notch at the tip), and five of them as a flower
SKU.petalOutline=(w,l,n=14)=>{const pts=[];for(let i=0;i<=n;i++){const t=i/n,a=Math.PI*t;   // around from one side of the base to the other
    const x=Math.sin(a)*.5*w*(.55+.45*Math.sin(a)),y=l*(.5-.5*Math.cos(a));pts.push([x,y]);}
  const L=pts.map(([x,y])=>[x,y]),Rt=pts.slice().reverse().map(([x,y])=>[-x,y]);
  const out=[...L.slice(0,-1),[w*.12,l*.93],[0,l*.84],[-w*.12,l*.93],...Rt.slice(1)];return out;};   // the notch
SKU.petalGeo=(w,l)=>{const sh=new THREE.Shape(SKU.petalOutline(w,l).map(([x,y])=>new THREE.Vector2(x,y-l/2)));return new THREE.ShapeGeometry(sh);};
SKU.flowerGeo=(n=14)=>{const parts=[];for(let k=0;k<5;k++){const sh=new THREE.Shape(SKU.petalOutline(.62,1,n).map(([x,y])=>new THREE.Vector2(x,y+.08)));
    const g=new THREE.ShapeGeometry(sh);g.rotateZ(k/5*Math.PI*2);parts.push(g);}
  const P=[],I=[];let o=0;for(const g of parts){const a=g.attributes.position;for(let i=0;i<a.count;i++)P.push(a.getX(i),a.getY(i),(k=>0)(i));g.index.array.forEach(v=>I.push(v+o));o+=a.count;}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g.setIndex(I);g.computeVertexNormals();return g;};
(function sakuraDome(){
  const act={type:'sakura',label:'玻璃罩・微縮櫻花'},G=new THREE.Group();G.position.set(.655,.8,-2.94);G.scale.setScalar(1.27);scene.add(G);SKU.G=G;   // dome and plinth 1.27x; tree and sword keep their size
  const put=(g,m,x,y,z,o={})=>{const r=add(g,m,x,y,z,o.parent||G,Object.assign({act},o));r.userData.noInk=true;return r;};
  const u8=t=>{const b=atob(t),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u;};
  const woodM=clay(0xC48E5E,grain);
  // plinth and grass
  put(new THREE.LatheGeometry([[0,0],[.1,0],[.106,.006],[.106,.026],[.1,.034],[0,.034]].map(p=>new THREE.Vector2(p[0],p[1])),48),woodM,0,0,0);
  const GY=.04;put(new THREE.CylinderGeometry(.09,.093,.012,40),clay(0x8FA765),0,GY-.006,0);
  {const R=rng(61),m4=new THREE.Matrix4(),q=new THREE.Quaternion(),e=new THREE.Euler(),c=new THREE.Color();
   // ground: mottled moss and soil painted on the top of the plinth
   const gt=ctex(256,256,(g,w,hh)=>{g.fillStyle='#9AA273';g.fillRect(0,0,w,hh);for(let i=0;i<2200;i++){const v=R();g.fillStyle=v<.35?'rgba(120,128,84,.55)':v<.7?'rgba(170,176,128,.5)':v<.9?'rgba(140,116,88,.3)':'rgba(196,198,150,.5)';const r=.6+R()*2.4;g.beginPath();g.arc(R()*w,R()*hh,r,0,7);g.fill();}});
   put(new THREE.CircleGeometry(.091,48),mat(0xffffff,.9,{map:gt}),0,GY+.0005,0,{rx:-Math.PI/2});
   // blades: thin, tapered, slightly curved
   const bg=new THREE.BufferGeometry(),bp=[0,0,0, .0011,0,0, .0002,.006,.0006, .0009,.006,.0006, .0006,.011,.0018];
   bg.setAttribute('position',new THREE.Float32BufferAttribute(bp,3));bg.setIndex([0,1,2,1,3,2,2,3,4]);bg.computeVertexNormals();
   const NB=1400,bm=new THREE.InstancedMesh(bg,new THREE.MeshToonMaterial({color:0xffffff,gradientMap:gradMap,side:THREE.DoubleSide}),NB);
   const greens=[0x98A272,0xA7AE7E,0x8A9566,0xB3B689,0x949E6A,0xBEBF94];
   for(let i=0;i<NB;i++){const r=Math.sqrt(R())*.088,an=R()*6.28;e.set((R()-.5)*.7,R()*6.28,(R()-.5)*.7);q.setFromEuler(e);
     const s=.55+R()*.9;m4.compose(new THREE.Vector3(Math.cos(an)*r,GY,Math.sin(an)*r),q,new THREE.Vector3(1,s,1));bm.setMatrixAt(i,m4);bm.setColorAt(i,c.setHex(greens[Math.floor(R()*greens.length)]));}
   bm.receiveShadow=true;G.add(bm);
   // tiny white and pink flowers, and fallen petals lying in the grass
   const fm=new THREE.InstancedMesh(new THREE.CircleGeometry(.0016,5),new THREE.MeshToonMaterial({color:0xffffff,gradientMap:gradMap,side:THREE.DoubleSide}),70);
   for(let i=0;i<70;i++){const r=Math.sqrt(R())*.086,an=R()*6.28;e.set(-Math.PI/2+(R()-.5)*.6,0,R()*6);q.setFromEuler(e);
     m4.compose(new THREE.Vector3(Math.cos(an)*r,GY+.002+R()*.005,Math.sin(an)*r),q,new THREE.Vector3(1,1,1).multiplyScalar(i<40?.8+R()*.5:1.2));fm.setMatrixAt(i,m4);fm.setColorAt(i,c.setHex(i<25?0xFBF7EE:i<40?0xF2E6B8:0xE8B4B6));}
   G.add(fm);}
  // the tree (owner's model, heavily simplified): bark, branches and mossy rock as one mesh; blossoms as little clusters
  const D0=SAKURA_LITE,S=.0306,T=new THREE.Group();   /* largest size that still clears the glass */
  T.position.set(-.00066*S,GY+.002-D0.mn[1]*S,.02486*S);   /* rock centred on the grass */T.scale.setScalar(S);G.add(T);SKU.T=T;SKU.S=S;
  // the tree: a light version (trunk and main limbs, a quarter of the blossoms) is there from the start; the full one replaces it when its data lands
  const buildTree=D=>{for(const o of [...T.children]){T.remove(o);const i=targets.indexOf(o);if(i>=0)targets.splice(i,1);if(o.geometry)o.geometry.dispose();}
   put(figGeo(D,D.lite?'idx':'idx32',!D.lite),mat(0xffffff,.9,{map:figTex(D),side:THREE.DoubleSide}),0,0,0,{parent:T});
   const bl=new Uint16Array(u8(D.bl).buffer),bs=u8(D.bs),nb=bl.length/3,R=rng(17);
   const fg=SKU.flowerGeo(3);   // each flower is a few millimetres across: a coarse outline is plenty   // a five-petalled cherry blossom, each petal with the little notch at its tip (a coarser outline on phones: each flower is a few millimetres across)
   const im=new THREE.InstancedMesh(fg,new THREE.MeshToonMaterial({color:0xBEBEBE,gradientMap:gradMap,side:THREE.DoubleSide}),nb),m4=new THREE.Matrix4(),q=new THREE.Quaternion(),e=new THREE.Euler(),c=new THREE.Color();
   const pinks=[0xD89A9F,0xE0A9A8,0xCB8B90,0xE4B6B0,0xD59496];SKU.bl=[]; /* dusty pinks, a little muted so they sit with the room's creams in daylight */
   let kept=0;
   for(let i=0;i<nb;i++){const p=[0,1,2].map(a=>D.mn[a]+bl[i*3+a]/65535*(D.mx[a]-D.mn[a]));SKU.bl.push(p);
     const s=.05*bs[i]/100*(.75+R()*.5)*(D.lite?1.55:LOW?1.3:1.14);e.set(R()*6.28,R()*6.28,R()*6.28);q.setFromEuler(e);   /* the light version has a quarter of the flowers, each larger; phones: fewer blossoms, each a little bigger */
     m4.compose(new THREE.Vector3(p[0]+(R()-.5)*.04,p[1]+(R()-.5)*.04,p[2]+(R()-.5)*.04),q,new THREE.Vector3(s,s,s));const col=pinks[Math.floor(R()*pinks.length)];
     if(!D.lite&&(LOW?i%5>1:i%3===2))continue;   /* desktop keeps two in three, phones two in five: each a little bigger, so the crown stays as full */im.setMatrixAt(kept,m4);im.setColorAt(kept,c.setHex(col));kept++;}
   im.count=kept;
   im.userData.act=act;targets.push(im);T.add(im);SKU.blMat=im.material;};
  buildTree(D0);whenModels(()=>buildTree(SAKURA));
  // sword stuck in the grass, leaning a little; a gourd tied below the guard, its red ribbon streaming out
  {const sw=new THREE.Group();sw.position.set(.055,GY,.03);sw.rotation.set(.05,-.4,-.12);sw.scale.setScalar(.6/1.27);G.add(sw);
   const steel=mat(0xDDE1E4,.3),brass=mat(0xC4A15E,.4),black=mat(0x2A2420,.6);
   put(new THREE.BoxGeometry(.0055,.1,.0012),steel,0,.044,0,{parent:sw});
   put(new THREE.ConeGeometry(.0039,.008,4),steel,0,-.01,0,{parent:sw,rx:Math.PI}).scale.z=.3;
   put(new THREE.BoxGeometry(.014,.004,.005),brass,0,.096,0,{parent:sw});
   put(new THREE.CylinderGeometry(.0022,.0022,.026,10),black,0,.111,0,{parent:sw});
   put(new THREE.SphereGeometry(.0035,10,8),brass,0,.126,0,{parent:sw});
   const gourdM=mat(0xA9603A,.5),red=mat(0xB4574A,.7,{side:THREE.DoubleSide});
   put(new THREE.CylinderGeometry(.0006,.0006,.012,4),red,.0045,.088,0,{parent:sw,rz:.3});
   put(new THREE.SphereGeometry(.0052,12,10),gourdM,.007,.077,.002,{parent:sw});
   put(new THREE.SphereGeometry(.0072,12,10),gourdM,.0075,.066,.002,{parent:sw});
   put(new THREE.TorusGeometry(.0042,.0011,6,14),red,.007,.072,.002,{parent:sw,rx:Math.PI/2});
   const rg=new THREE.PlaneGeometry(.046,.0045,16,1);rg.translate(.023,0,0);
   const rb=put(rg,red,.011,.072,.002,{parent:sw,ry:.3,rz:-Math.PI/2+.12});SKU.rib=rb;SKU.ribBase=Float32Array.from(rg.attributes.position.array);} /* hangs down from the gourd */
  // falling petals inside the dome
  {const N=34,pg=SKU.petalGeo(.0032,.0026);const pm=new THREE.InstancedMesh(pg,new THREE.MeshToonMaterial({color:0xB98C8D,gradientMap:gradMap,side:THREE.DoubleSide}),N);
   pm.frustumCulled=false;G.add(pm);SKU.pm=pm;SKU.pet=[];const R=rng(23);
   for(let i=0;i<N;i++)SKU.pet.push({ph:R(),sp:.045+R()*.035,sw:R()*6.28,spin:new THREE.Vector3(R()*3,R()*3,R()*3),src:SKU.bl[Math.floor(R()*SKU.bl.length)]});}
  // the glass dome: clear in the middle, brighter toward its edges
  {const gm=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
     vertexShader:`varying vec3 vN;varying vec3 vV;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,
     fragmentShader:`varying vec3 vN;varying vec3 vV;void main(){float f=1.-abs(dot(normalize(vN),vV));float a=.02+.26*pow(f,3.);gl_FragColor=vec4(vec3(1.),a*(gl_FrontFacing?1.:.5));}`});
   const R0=.098,H0=.17;
   const cyl=put(new THREE.CylinderGeometry(R0,R0,H0,56,1,true),gm,0,.034+H0/2,0,{cast:false});cyl.renderOrder=5;
   const cap=put(new THREE.SphereGeometry(R0,56,18,0,Math.PI*2,0,Math.PI/2),gm,0,.034+H0,0,{cast:false});cap.renderOrder=5;
   put(new THREE.SphereGeometry(.007,12,10),woodM,0,.034+H0+R0+.004,0);}   // little wooden knob on top
})();
const _pm4=new THREE.Matrix4(),_pq=new THREE.Quaternion(),_pe=new THREE.Euler(),_pv=new THREE.Vector3(),_ps=new THREE.Vector3(1,1,1);
function sakuraTick(now){if(!SKU.pm)return;const t=now/1000,S=SKU.S,T=SKU.T.position,GY=.04;
  SKU.pet.forEach((p,i)=>{const life=(t*p.sp+p.ph)%1;const sx=T.x+p.src[0]*S,sy=T.y+p.src[1]*S,sz=T.z+p.src[2]*S;
    const y=lerp(sy,GY+.002,Math.min(1,life*1.15));const drift=life*.02;
    _pv.set(sx+Math.sin(t*1.3+p.sw)*.008+drift,y,sz+Math.cos(t*1.1+p.sw)*.006);
    const r=Math.hypot(_pv.x,_pv.z);if(r>.09){_pv.x*=.09/r;_pv.z*=.09/r;}
    _pe.set(p.spin.x*t,p.spin.y*t,p.spin.z*t);if(life>.87){_pe.set(-Math.PI/2,p.sw,0);}_pq.setFromEuler(_pe);
    const s=life>.97?(1-life)/.03:1;_ps.set(s,s,s);_pm4.compose(_pv,_pq,_ps);SKU.pm.setMatrixAt(i,_pm4);});
  SKU.pm.instanceMatrix.needsUpdate=true;
  const P=SKU.rib.geometry.attributes.position,B=SKU.ribBase;
  for(let i=0;i<P.count;i++){const x=B[i*3],k=x/.046;P.setY(i,B[i*3+1]+Math.sin(t*1.5-x*60)*.0012*k*k);P.setZ(i,Math.sin(t*1.1-x*45+1.)*.0016*k*k);}   // a gentle sway
  P.needsUpdate=true;}
CL.pillow.vertexColors=true;CL.knit.vertexColors=true;   // tuned to the room: oak trim, cream walls, muted terracotta
const clayParts=[];
const cAdd=(geo,m,x,y,z,o={})=>{const mesh=add(geo,m,x,y,z,o.parent||scene,Object.assign({act:bedAct},o));clayParts.push(mesh);return mesh;};
function pillowGeo(w,h,d,seed){const g=new THREE.SphereGeometry(1,64,48),P=g.attributes.position,R=rng(seed),ph=R()*6;
  const sq=(v,e)=>Math.sign(v)*Math.pow(Math.abs(v),e);
  for(let i=0;i<P.count;i++){const x=P.getX(i),y=P.getY(i),z=P.getZ(i);const ex=sq(x,.5),ey=sq(y,.5);
    const edge=Math.max(Math.abs(ex),Math.abs(ey)),thick=.42+.58*(1-Math.pow(edge,5));
    const wob=1+.025*Math.sin(ex*4+ph)*Math.cos(ey*3+ph);
    P.setXYZ(i,ex*w/2,ey*h/2,sq(z,.8)*d/2*thick*wob);}
  g.computeVertexNormals();
  // flat front projection for the fabric pattern, and a soft darkening toward the seam so the puff reads
  const uv=g.attributes.uv,col=new Float32Array(P.count*3);
  for(let i=0;i<P.count;i++){const x=P.getX(i)/(w/2),y=P.getY(i)/(h/2);uv.setXY(i,x*.5+.5,y*.5+.5);
    const e=Math.min(1,Math.max(Math.abs(x),Math.abs(y))),k=1-.16*Math.pow(e,3)-.06*(1-y)*.5;col[i*3]=k;col[i*3+1]=k*.985;col[i*3+2]=k*.965;}
  g.setAttribute('color',new THREE.BufferAttribute(col,3));return g;}
const BED_LEN=2.5,BED_W=2.2,X_HEAD=4.8,X_FOOT=X_HEAD-BED_LEN;   // bed runs along x, headboard at the east wall
// four stubby round legs and a thin rounded platform
for(const lx of[X_FOOT+.16,X_HEAD-.22])for(const lz of[-(BED_W/2-.2),BED_W/2-.2])cAdd(new THREE.CapsuleGeometry(.055,.05,6,16),CL.wood,lx,.075,BZ+lz);
cAdd(planarUV(rbox(BED_LEN,.075,BED_W,.037),2),CL.wood,X_FOOT+BED_LEN/2,.155,BZ);
const PLAT=.19;
// headboard: thick slab, big round top corners, puffy bevelled edges
{const W=BED_W+.06,H=1.0,r=.26,sh=new THREE.Shape();
 sh.moveTo(-W/2+.06,0);sh.lineTo(W/2-.06,0);sh.quadraticCurveTo(W/2,0,W/2,.06);sh.lineTo(W/2,H-r);sh.quadraticCurveTo(W/2,H,W/2-r,H);
 sh.lineTo(-W/2+r,H);sh.quadraticCurveTo(-W/2,H,-W/2,H-r);sh.lineTo(-W/2,.06);sh.quadraticCurveTo(-W/2,0,-W/2+.06,0);
 const g=new THREE.ExtrudeGeometry(sh,{depth:.06,bevelEnabled:true,bevelThickness:.045,bevelSize:.045,bevelSegments:8,curveSegments:24});
 g.computeVertexNormals();planarUV(g,1.2);
 cAdd(g,CL.wood,X_HEAD+.03,.06,BZ,{ry:-Math.PI/2});}
// cream mattress/sheet: visible as the head third
cAdd(planarUV(rbox(BED_LEN-.12,.27,BED_W-.06,.12),2),CL.sheet,X_FOOT+(BED_LEN-.12)/2+.02,PLAT+.135,BZ);
// fat oatmeal duvet over the foot two-thirds, a little taller than the sheet, very rounded all round
const DUV_L=1.42*BED_LEN/2.1,DUV_X1=X_FOOT+DUV_L-.12;   // the duvet keeps covering the foot two-thirds
cAdd(planarUV(rbox(DUV_L,.34,BED_W+.04,.17),2.2),CL.duvet,X_FOOT+DUV_L/2-.02,PLAT+.17,BZ);
// pillows: two big ones leaning on the headboard, a small one in front, the knit cushion tipped on the right
const pillowPose=(geo,m,x,y,z,lean,yaw=0,roll=0)=>{const g=new THREE.Group();g.rotation.order='YXZ';g.rotation.set(-lean,-Math.PI/2+yaw,roll);g.position.set(x,y,z);scene.add(g);cAdd(geo,m,0,0,0,{parent:g});return g;};
const MT_TOP=PLAT+.27;
pillowPose(pillowGeo(.8,.5,.3,71),CL.pillow,X_HEAD-.33,MT_TOP+.2,BZ-.52,.38,.03,.02);
pillowPose(pillowGeo(.8,.5,.3,72),CL.pillow,X_HEAD-.33,MT_TOP+.2,BZ+.52,.38,-.04,-.02);
pillowPose(pillowGeo(.6,.32,.22,74),CL.pillow,X_HEAD-.6,MT_TOP+.13,BZ-.08,.62,.02,0);
pillowPose(pillowGeo(.42,.42,.16,73),CL.knit,X_HEAD-.55,MT_TOP+.14,BZ+.47,.7,-.5,.35);
clayParts.forEach(m=>{m.userData.noInk=true;m.castShadow=m.receiveShadow=true;});
// mountain window on the north wall: the opening is cut into the wall; the sill is the wall's own thickness
const ewAct={type:'eastwindow',label:'山景窗'};
const SILL_Y=MW.y1,GLASS_Z=-3.69;
box(MW.x1,MW.x2,SILL_Y-.05,SILL_Y,-3.72,-3.4,M.oak,{act:ewAct});                       // sill: wall-thick, with a 2 cm lip
box(MW.x1,MW.x1+.03,SILL_Y,MW.y2,-3.69,-3.43,M.white,{act:ewAct});box(MW.x2-.03,MW.x2,SILL_Y,MW.y2,-3.69,-3.43,M.white,{act:ewAct});
box(MW.x1,MW.x2,MW.y2-.03,MW.y2,-3.69,-3.43,M.white,{act:ewAct});
const mwSpan=MW.x2-MW.x1;
for(const k of[1,2]){const x=MW.x1+mwSpan*k/3;box(x-.022,x+.022,SILL_Y,MW.y2,GLASS_Z-.012,GLASS_Z+.012,M.white,{act:ewAct});}
box(MW.x1,MW.x2,SILL_Y,SILL_Y+.035,GLASS_Z-.012,GLASS_Z+.012,M.white,{act:ewAct});
const mwGlass=add(new THREE.PlaneGeometry(mwSpan,MW.y2-SILL_Y),M.glass,(MW.x1+MW.x2)/2,(SILL_Y+MW.y2)/2,GLASS_Z,scene,{cast:false,act:ewAct});
// stencil mask: everything seen through this pane is the mountain world
const mountainMask=new THREE.Mesh(new THREE.PlaneGeometry(mwSpan,MW.y2-SILL_Y),new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false,
  stencilWrite:true,stencilRef:1,stencilFunc:THREE.AlwaysStencilFunc,stencilZPass:THREE.ReplaceStencilOp}));
mountainMask.position.set((MW.x1+MW.x2)/2,(SILL_Y+MW.y2)/2,GLASS_Z+.004);mountainMask.renderOrder=-.5;scene.add(mountainMask);
const ONLY_MOUNTAIN={stencilWrite:true,stencilRef:1,stencilFunc:THREE.EqualStencilFunc};
const NOT_MOUNTAIN={stencilWrite:true,stencilRef:1,stencilFunc:THREE.NotEqualStencilFunc};
// sill plants: a golden pothos in a cream ceramic pot (vines trailing over the sill's edge) and a pot of white marguerites.
// Each plant is built from many small parts (leaves, petals, stems) merged into one geometry per material, so it costs only a few draw calls.
const PL={V:(x,y,z)=>new THREE.Vector3(x,y,z),
  // one geometry from many [geometry, matrix, color?] parts; vertex colours come from the part's colour or the geometry's own
  merge(parts){const qs=parts.map(([g,m,c])=>{const q=g.index?g.toNonIndexed():g.clone();q.applyMatrix4(m);const k=q.attributes.position.count;
      if(c||!q.attributes.color){const a=new Float32Array(k*3),cc=c||new THREE.Color(1,1,1);for(let n=0;n<k;n++){a[n*3]=cc.r;a[n*3+1]=cc.g;a[n*3+2]=cc.b;}q.setAttribute('color',new THREE.BufferAttribute(a,3));}return q;});
    let n=0;qs.forEach(q=>n+=q.attributes.position.count);const P=new Float32Array(n*3),N=new Float32Array(n*3),C=new Float32Array(n*3);let o=0;
    for(const q of qs){const k=q.attributes.position.count;P.set(q.attributes.position.array,o*3);N.set(q.attributes.normal.array,o*3);C.set(q.attributes.color.array,o*3);o+=k;q.dispose();}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(P,3));g.setAttribute('normal',new THREE.BufferAttribute(N,3));g.setAttribute('color',new THREE.BufferAttribute(C,3));g.computeBoundingSphere();return g;},
  // a leaf / petal: grows along +y from its base, faces +z. w(v) is the half-width along its length; the blade folds along the midrib and droops
  leaf(L,W,o={}){const nu=o.nu||8,nv=o.nv||12,pos=[],col=[],idx=[];
    for(let j=0;j<=nv;j++){const v=j/nv;let w=W*Math.sin(Math.PI*Math.pow(v,o.pw||.55))*(1-.12*v);if(o.lobes)w*=.5+.5*Math.pow(Math.abs(Math.sin(v*o.lobes*Math.PI)),.6);if(o.serr)w*=1-o.serr*Math.abs(Math.sin(v*Math.PI*o.serr2));
      for(let i=0;i<=nu;i++){const u=i/nu*2-1,x=u*w,y=v*L-(o.notch||0)*L*Math.abs(u)*Math.pow(1-v,2.2),z=(o.fold||0)*Math.abs(x)-(o.droop||0)*v*v*L;pos.push(x,y,z);
        const c=o.col?o.col(u,v):[1,1,1];col.push(c[0],c[1],c[2]);}}
    for(let j=0;j<nv;j++)for(let i=0;i<nu;i++){const a=j*(nu+1)+i,b=a+1,c=a+nu+1,d=c+1;idx.push(a,b,c,b,d,c);}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);g.computeVertexNormals();return g;},
  // where a part sits: base at p, its +y along dir, its face (+z) turned toward `face`
  at(p,dir,face,s,sy){const Y=dir.clone().normalize(),X=new THREE.Vector3().crossVectors(Y,face).normalize(),Z=new THREE.Vector3().crossVectors(X,Y);
    return new THREE.Matrix4().makeBasis(X.multiplyScalar(s),Y.multiplyScalar(sy||s),Z.multiplyScalar(s)).setPosition(p);},
  tube(pts,r,seg){return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),seg||pts.length*8,r,5,false);},
  I:new THREE.Matrix4(),
  mat:(o={})=>mat(0xffffff,.8,Object.assign({vertexColors:true},o)),
};
// golden pothos: heart-shaped leaves marbled with cream-yellow, a few standing up from the pot and three vines arching over the rim,
// two of them running along the sill and one hanging over its front edge
function pothosPot(x,z){const g=group(x,SILL_Y,z,0,{type:'pothos',label:'窗台・黃金葛'}),a=g.userData.act,R=rng(52),V=PL.V;
  // the pot: cream glazed ceramic with a rolled lip, dark soil a little below the rim
  add(new THREE.LatheGeometry([[0,0],[.05,0],[.053,.004],[.064,.09],[.068,.104],[.071,.11],[.068,.114],[.062,.112],[.06,.1],[0,.1]].map(([r,y])=>new THREE.Vector2(r,y)),32),M.ceramic,0,0,0,g,{act:a});
  add(new THREE.CircleGeometry(.06,24),mat(0x4a3a2c,1),0,.099,0,g,{rx:-Math.PI/2,act:a});
  const green=new THREE.Color(0x58833f),cream=new THREE.Color(0xd8d07a),stemC=new THREE.Color(0x7a9150);
  const leafCol=(seed)=>(u,v)=>{const s=Math.max(0,Math.sin((u*2.6+v*4.2+seed)*2.1)*Math.sin(v*7+seed*1.7+u*1.3));const k=Math.min(1,Math.pow(s,1.6)*1.6+(Math.abs(u)<.08?.25:0));
    const c=green.clone().lerp(cream,k).multiplyScalar(.92+.12*v);return [c.r,c.g,c.b];};
  const leaves=[],stems=[],up=V(0,1,0);
  const addLeaf=(p,dir,face,size)=>{const L=.055*size;leaves.push([PL.leaf(L,L*.42,{notch:.22,fold:.35,droop:.18,col:leafCol(R()*9)}),PL.at(p.clone().addScaledVector(dir,.008),dir,face,1)]);
    stems.push([new THREE.CylinderGeometry(.0013,.0013,.01,4),PL.at(p.clone().addScaledVector(dir,.004),dir,face,1),stemC]);};
  // standing stems from the middle of the pot
  for(let k=0;k<7;k++){const an=k/7*6.28+R()*.5,h=.06+R()*.07,r0=.012+R()*.02,top=V(Math.cos(an)*(r0+.03),.1+h,Math.sin(an)*(r0+.03));
    stems.push([PL.tube([V(Math.cos(an)*r0,.1,Math.sin(an)*r0),V(Math.cos(an)*(r0+.01),.1+h*.6,Math.sin(an)*(r0+.01)),top],.0018,10),PL.I,stemC]);
    const out=V(Math.cos(an),0,Math.sin(an));addLeaf(top,out.clone().multiplyScalar(.75).add(V(0,.55+R()*.3,0)),out.clone().add(V(0,1.2,0)),.85+R()*.35);}
  // three vines over the rim: two along the sill to the sides, one over the sill's front edge (the sill ends 14 cm in front of the pot)
  const vines=[[V(-.03,.1,.03),V(-.07,.115,.05),V(-.1,.06,.07),V(-.13,.01,.08),V(-.2,.005,.09),V(-.28,.005,.07)],
               [V(.03,.1,.035),V(.07,.115,.06),V(.08,.07,.09),V(.07,.02,.12),V(.06,.006,.138),V(.055,-.03,.152),V(.05,-.11,.155),V(.045,-.19,.152)],
               [V(.035,.1,-.01),V(.072,.112,-.005),V(.11,.05,.01),V(.15,.008,.03),V(.22,.005,.02),V(.26,.005,-.02)]];
  for(const pts of vines){const cv=new THREE.CatmullRomCurve3(pts);stems.push([PL.tube(pts,.0017,40),PL.I,stemC]);
    const n=Math.round(cv.getLength()/.035);for(let k=1;k<=n;k++){const t=k/(n+.3),p=cv.getPointAt(t),tan=cv.getTangentAt(t),side=(k%2?1:-1);
      const hang=p.y<-.01,horiz=V(-tan.z,0,tan.x).normalize().multiplyScalar(side);
      const dir=hang?V(horiz.x*.6,-.5,.55).normalize():horiz.clone().add(V(0,.35,0)).addScaledVector(tan,.4).normalize();
      addLeaf(p,dir,hang?V(0,0,1):up,(1-.45*t)*(.8+R()*.3));}}
  add(PL.merge(leaves),PL.mat({side:THREE.DoubleSide}),0,0,0,g,{act:a});add(PL.merge(stems),PL.mat(),0,0,0,g,{act:a});
  return g;}
pothosPot(3.12,-3.54);
// a single powder-blue hydrangea in a terracotta pot on a saucer: one round head of four-petalled florets (blue, some paler or a little lilac),
// big serrated leaves in opposite pairs up the stem
function hydrangeaPot(x,z){const g=group(x,SILL_Y,z,0,{type:'plant',label:'窗台・繡球花'}),a=g.userData.act,R=rng(7),V=PL.V;
  add(new THREE.LatheGeometry([[0,0],[.06,0],[.066,.004],[.07,.012],[.064,.012],[.06,.004],[0,.004]].map(([r,y])=>new THREE.Vector2(r,y)),32),M.clay,0,0,0,g,{act:a});   // saucer
  add(new THREE.LatheGeometry([[0,.005],[.043,.005],[.045,.008],[.055,.078],[.062,.08],[.063,.1],[.06,.103],[.055,.1],[.053,.09],[0,.09]].map(([r,y])=>new THREE.Vector2(r,y)),32),M.clay,0,0,0,g,{act:a});   // the pot with its collar
  add(new THREE.CircleGeometry(.052,24),mat(0x4a3a2c,1),0,.091,0,g,{rx:-Math.PI/2,act:a});
  const stemC=new THREE.Color(0x6d8b4e),leafC=new THREE.Color(0x4f7d3c),up=V(0,1,0),leaves=[],stems=[],petals=[],eyes=[];
  const blues=[0x86ade8,0x95baf0,0x7ea3e2,0xa6c4f0,0x9aa6e6,0xb6cff2].map(c=>new THREE.Color(c));
  // the stem leans a little toward the room; the head sits on top of it
  const s0=V(0,.091,0),s1=V(.004,.16,.008),top=V(.006,.205,.014);stems.push([PL.tube([s0,s1,top],.0035,16),PL.I,stemC]);
  for(const [h,an,L] of [[.12,.3,.075],[.12,.3+Math.PI,.07],[.165,1.9,.062],[.165,1.9+Math.PI,.06],[.195,.9,.045],[.195,.9+Math.PI,.042]]){   // opposite pairs, each pair turned a quarter
    const out=V(Math.cos(an),0,Math.sin(an)),p=V(.004*(h-.09)/.11,h,.008*(h-.09)/.11);
    leaves.push([PL.leaf(L,L*.42,{pw:.62,fold:.3,droop:.45,serr:.06,serr2:11,nu:8,nv:14,col:(u,v)=>{const c=leafC.clone().multiplyScalar(.82+.3*v+(Math.abs(u)<.1?.12:0));return [c.r,c.g,c.b];}}),
      PL.at(p.clone().addScaledVector(out,.006),out.clone().add(V(0,.55,0)).normalize(),up,1)]);
    stems.push([new THREE.CylinderGeometry(.0018,.0018,.012,5),PL.at(p.clone().addScaledVector(out,.003),out,up,1),stemC]);}
  // the head: florets spread evenly over a dome (golden-angle spiral), each facing outward
  const C=V(.008,.25,.018),RAD=.056,N=86,petalG=PL.leaf(.014,.0085,{pw:.75,fold:.12,droop:-.12,nu:4,nv:5});
  for(let k=0;k<N;k++){const yk=1-k/(N-1)*1.55;if(yk<-.55)break;const rr=Math.sqrt(Math.max(0,1-yk*yk)),th=k*2.39996;
    const n=V(Math.cos(th)*rr,yk,Math.sin(th)*rr).normalize(),p=C.clone().addScaledVector(n,RAD*(.94+R()*.1));
    const X=new THREE.Vector3().crossVectors(n,Math.abs(n.y)>.9?V(1,0,0):up).normalize(),Z=new THREE.Vector3().crossVectors(X,n),rot=R()*1.57,col=blues[Math.floor(R()*blues.length)].clone().multiplyScalar(.95+R()*.1);
    for(let q=0;q<4;q++){const an=rot+q*Math.PI/2,rd=X.clone().multiplyScalar(Math.cos(an)).addScaledVector(Z,Math.sin(an)).addScaledVector(n,.18).normalize(),sz=.85+R()*.3;
      petals.push([petalG,PL.at(p.clone().addScaledVector(rd,.0015),rd,n,sz),col]);}
    eyes.push([new THREE.SphereGeometry(.0018,6,4),new THREE.Matrix4().setPosition(p.clone().addScaledVector(n,.0015)),new THREE.Color(0x5f82c4)]);}
  eyes.push([new THREE.SphereGeometry(RAD*.86,16,12),new THREE.Matrix4().setPosition(C),new THREE.Color(0x6f92d0)]);   // inside the head, so no gaps show between the florets
  add(PL.merge(leaves),PL.mat({side:THREE.DoubleSide}),0,0,0,g,{act:a});add(PL.merge(stems),PL.mat(),0,0,0,g,{act:a});
  add(PL.merge(petals),PL.mat({side:THREE.DoubleSide}),0,0,0,g,{act:a});add(PL.merge(eyes),PL.mat(),0,0,0,g,{act:a});
  return g;}
hydrangeaPot(3.72,-3.55);
// bedside lamp on the sill by the headboard: a round chrome foot, a slim chrome stem, and a frosted-glass shade of two soft stacked rings, like a macaron
const BL={x:4.45,z:-3.56},blAct={type:'blamp',label:'床頭燈'};
{const chrome=mat(0xE2E4E6,.18);
 add(new THREE.CylinderGeometry(.072,.076,.01,48),chrome,BL.x,SILL_Y+.005,BL.z,scene,{act:blAct});          // the round foot
 add(new THREE.CylinderGeometry(.006,.007,.15,16),chrome,BL.x,SILL_Y+.08,BL.z,scene,{act:blAct});          // the stem
 add(new THREE.CylinderGeometry(.022,.01,.012,24),chrome,BL.x,SILL_Y+.156,BL.z,scene,{act:blAct});}       // the little cup that holds the glass
const blShadeMat=new THREE.MeshToonMaterial({color:0xF7F1E4,gradientMap:gradMap,emissive:0xffd9a6,emissiveIntensity:0,fog:false});
{const prof=[],lobe=(yc,h,r0,r1,a0,a1)=>{for(let i=0;i<=16;i++){const t=a0+(a1-a0)*i/16;prof.push(new THREE.Vector2(r0+r1*Math.cos(t),yc+h*Math.sin(t)));}};
 prof.push(new THREE.Vector2(0,0));
 lobe(.034,.034,.028,.058,-Math.PI/2,1.05);    // the lower, wider ring
 lobe(.096,.032,.026,.054,-1.05,Math.PI/2);    // the upper ring, a touch smaller, pinched in between
 prof.push(new THREE.Vector2(0,.128));
 const m=add(new THREE.LatheGeometry(prof,48),blShadeMat,BL.x,SILL_Y+.158,BL.z,scene,{act:blAct,cast:false});m.userData.noInk=true;}
const blLight=new THREE.PointLight(0xffc98a,0,3.2,1.8);blLight.position.set(BL.x,SILL_Y+.22,BL.z+.1);scene.add(blLight);
let blampOn=false;
// sheer curtains on the mountain window: a dark iron rod, two gauzy panels swept aside, and strings of tiny warm lights running down them
const CUR={x1:MW.x1-.1,x2:MW.x2+.1,top:MW.y2+.13,bot:SILL_Y-.05,z:-3.335},curAct={type:'curtain',label:'薄紗窗簾'};
{const rodM=mat(0xF6F2EA,.5);   // white rod, rings and brackets
 add(new THREE.CylinderGeometry(.011,.011,CUR.x2-CUR.x1+.14,16),rodM,(CUR.x1+CUR.x2)/2,CUR.top+.02,CUR.z,scene,{rz:Math.PI/2,act:curAct});
 for(const x of[CUR.x1-.07,CUR.x2+.07])add(new THREE.SphereGeometry(.018,14,10),rodM,x,CUR.top+.02,CUR.z,scene,{act:curAct});
 for(const x of[CUR.x1-.02,CUR.x2+.02]){add(new THREE.BoxGeometry(.016,.016,.07),rodM,x,CUR.top+.02,CUR.z-.035,scene,{act:curAct});}
 for(let i=0;i<14;i++){const x=CUR.x1+.02+i*(CUR.x2-CUR.x1-.04)/13;const r=add(new THREE.TorusGeometry(.016,.003,6,16),rodM,x,CUR.top+.02,CUR.z,scene,{ry:Math.PI/2,cast:false,ray:false});}}
const curMid=(MW.x1+MW.x2)/2;
function curPt(s,u,v,out){   // s=-1 left panel, +1 right; u 0 (wall side) .. 1 (inner edge); v 0 top .. 1 hem
  const outer=s<0?CUR.x1:CUR.x2,inner=curMid-s*.015,vt=.52;
  const f=v<vt?lerp(1,.26,smooth(0,vt,v)):lerp(.26,.36,smooth(vt,1,v));   // gathered and swept aside about half-way down
  const amp=.006+.02*(1-f)+.006*v;
  out.set(outer+(inner-outer)*f*u, lerp(CUR.top,CUR.bot,v) - .03*Math.sin(u*Math.PI)*v*v, CUR.z+Math.sin(u*Math.PI*7+s)*amp+.012*(1-f)*Math.sin(u*Math.PI));
  return out;}
const curMat=mat(0xFBF5EC,0,{transparent:true,opacity:.48,side:THREE.DoubleSide,depthWrite:false});
const curPanels=[];
for(const s of[-1,1]){const gg=new THREE.PlaneGeometry(1,1,28,48),P=gg.attributes.position,uvA=gg.attributes.uv,t=new THREE.Vector3();
  for(let i=0;i<P.count;i++){const u=uvA.getX(i),v=1-uvA.getY(i);curPt(s,u,v,t);P.setXYZ(i,t.x,t.y,t.z);}
  gg.computeVertexNormals();const m=add(gg,curMat,0,0,0,scene,{cast:false,receive:false,ray:false});m.renderOrder=3;curPanels.push(m);}
// fairy lights: copper wire with tiny warm bulbs, two strands down each panel
const FL=[],flWire=[],tq=new THREE.Vector3();{const RL=rng(31);
  for(const s of[-1,1])for(const u of[.93,.5]){const n=15,pts=[];
    for(let k=0;k<n;k++){const v=.04+k*(.92/(n-1))+(RL()-.5)*.02;curPt(s,u+(RL()-.5)*.06,v,tq);tq.z+=.014;pts.push(tq.clone());FL.push({p:tq.clone(),ph:RL()*6.28,sp:.6+RL()*.9});}
    flWire.push(...pts.slice(0,-1).flatMap((p,k)=>[p,pts[k+1]]));}}
scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(flWire),new THREE.LineBasicMaterial({color:0x9A7A58,transparent:true,opacity:.55})));
const flBulbM=new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false});
const flBulbs=new THREE.InstancedMesh(new THREE.SphereGeometry(.0045,8,6),flBulbM,FL.length);
FL.forEach((b,i)=>{flBulbs.setMatrixAt(i,new THREE.Matrix4().makeTranslation(b.p.x,b.p.y,b.p.z));flBulbs.setColorAt(i,new THREE.Color(.5,.45,.38));});
flBulbs.userData.act=curAct;targets.push(flBulbs);scene.add(flBulbs);
// soft halo around each bulb
const flHaloG=new THREE.BufferGeometry().setFromPoints(FL.map(b=>b.p));flHaloG.setAttribute('ph',new THREE.BufferAttribute(new Float32Array(FL.map(b=>b.ph)),1));
const flU={uOn:{value:0},uTime:{value:0},uPR:{value:renderer.getPixelRatio()}};
const flHalo=new THREE.Points(flHaloG,new THREE.ShaderMaterial({uniforms:flU,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  vertexShader:`attribute float ph;uniform float uOn,uTime,uPR;varying float vB;void main(){vB=uOn*(.8+.2*sin(uTime*1.3+ph));vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=uPR*26./max(-mv.z,.3);}`,
  fragmentShader:`varying float vB;void main(){float r=length(gl_PointCoord-.5);if(r>.5||vB<.003)discard;float a=(exp(-r*r*120.)*.9+.25*exp(-r*r*22.))*(1.-smoothstep(.3,.5,r));gl_FragColor=vec4(vec3(1.,.82,.55)*a*vB,1.);}`}));
flHalo.frustumCulled=false;flHalo.renderOrder=4;scene.add(flHalo);
let flOn=0;const flC=new THREE.Color();
function fairyTick(now,want){flOn=lerp(flOn,want?1:0,.06);flU.uOn.value=flOn;flU.uTime.value=now/1000;
  FL.forEach((b,i)=>{const tw=.82+.18*Math.sin(now/1000*b.sp+b.ph);flC.setRGB(lerp(.5,2.2*tw,flOn),lerp(.45,1.75*tw,flOn),lerp(.38,1.05*tw,flOn));flBulbs.setColorAt(i,flC);});
  flBulbs.instanceColor.needsUpdate=true;}
// sill: a little standing photo frame with the owner's picture (where the water glass used to be), leaning back on its easel leg, turned a little toward the room
{const act={type:'sillphoto',label:'窗台・相框'},G=group(4.1,SILL_Y,-3.52,-.35,act);
 const PW=.11,PH=PW*1672/941,F=.013,D=.012,W=PW+2*F,H=PH+2*F,tilt=.16;   // the picture 11 cm wide (its own portrait shape), a 1.3 cm honey-wood frame
 const fr=new THREE.Group();fr.rotation.x=-tilt;G.add(fr);   // leans back from its bottom edge
 add(planarUV(rbox(W,H,D,.0045,4),6),CL.wood,0,H/2,0,fr,{act});
 const tex=new THREE.TextureLoader().load('assets/sill-photo.jpg?v=2026-12-24a');tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;
 add(new THREE.PlaneGeometry(PW,PH),new THREE.MeshLambertMaterial({map:tex,emissive:0xffffff,emissiveMap:tex,emissiveIntensity:.3}),0,H/2,D/2+.0008,fr,{cast:false,act});
 const hy=H*.62,ty=hy*Math.cos(tilt),tz=-hy*Math.sin(tilt)-D/2,fz=-.075,L=Math.hypot(ty,tz-fz);   // easel leg: from the back of the frame down to the sill behind it
 add(new THREE.BoxGeometry(.022,L,.005),CL.wood,0,ty/2,(tz+fz)/2,G,{rx:Math.atan2(tz-fz,ty),act});}

/* ---------- east low cabinet (empty for now) + oval table with fire ---------- */
const ecAct={type:'emptycab',label:'矮櫃'};
// a real cupboard now: top, base, back, ends and a middle divider; two doors on hinges at the outer ends. Inside, the team T-shirts
// the owner designed lie folded in two neat stacks (models/shirts); click a door to open both, then a shirt to take it out
const CAB={x:4.69,front:4.465,floor:.06,secs:[-.08,.88]},inM=mat(0xE9DCC6,.95);
// the four stacks in the cupboard (two in each half), bottom to top: [model, colour, name]
const SHIRTS=[   // lvl 0: the cupboard floor, 1: the shelf above it
  {lvl:0,sec:0,dz:-.2,name:'RIDE 團服',items:[['ride','white','RIDE 團服・白'],['ride','black','RIDE 團服・黑'],['ride','grey','RIDE 團服・灰綠']]},
  {lvl:0,sec:0,dz:.2,name:'6543N1 團服',items:[['n1','white','6543N1 團服・白'],['n1','black','6543N1 團服・黑'],['n1','grey','6543N1 團服・灰綠']]},
  {lvl:0,sec:1,dz:0,name:'IN TORQUE WE TRUST 團服',items:[['faith','white','IN TORQUE WE TRUST・白'],['faith','black','IN TORQUE WE TRUST・黑'],['faithplain','white','IN TORQUE WE TRUST・沒有金魚・白'],['faithplain','black','IN TORQUE WE TRUST・沒有金魚・黑']]},
  {lvl:1,sec:0,dz:-.2,name:'戰損系列團服',items:[['battle','white','BORN TO RIDE・白'],['battle','black','BURNING FUEL・黑']]},
  {lvl:1,sec:1,dz:0,name:'RIDER 帽T',items:[['hoodorange','hood','RIDER 帽T・橘'],['hoodpink','hood','RIDER 帽T・粉']]}];
const CAB_SHELF=.38;   // the top of the shelf inside the cupboard
const shirtThick=m=>m.startsWith('hood')?.108:.047;   // measured: a folded tee is about 4.7 cm with its folds, a hoodie (hood folded over) about 11
add(rbox(.45,.04,2.0,.012),M.oak,4.69,.71,.4,scene,{act:ecAct});                    // top (the diorama stands on it)
add(rbox(.45,.06,2.0,.012),M.oak,4.69,.03,.4,scene,{act:ecAct});                    // base
add(rbox(.02,.72,2.0,.008),M.oak,4.91,.37,.4,scene,{act:ecAct});                    // back
for(const z of[-.59,1.39,.4])add(rbox(.45,.62,.02,.006),M.oak,4.69,.37,z,scene,{act:ecAct});   // the two ends and the divider
for(const z of[-.08,.88])add(rbox(.42,.02,.94,.004),M.oak,4.7,CAB_SHELF-.01,z,scene,{act:ecAct});   // a shelf in each half: clothes below and above
add(new THREE.PlaneGeometry(1.96,.6),inM,4.895,.38,.4,scene,{ry:-Math.PI/2,act:ecAct,cast:false});   // the inside, a little lighter
const DOORS=[],doorAct={type:'cabdoor',label:'矮櫃的門'};let doorsOpen=false;
for(const [z,s] of [[-.08,-1],[.88,1]]){   // each door hangs from its outer edge
  // the doors lie over the front of the shell (overlay doors): they cover the end, top, base and half the divider, so no gaps show
  const g=new THREE.Group();g.position.set(4.4545,.38,z+s*.51);scene.add(g);   // hinged at the end panel's outer face
  add(rbox(.02,.66,.983,.003),M.trim,0,0,-s*.4915,g,{act:doorAct});
  add(new THREE.CylinderGeometry(.008,.008,.08,8),M.metal,-.025,.04,-s*.92,g,{act:doorAct});
  DOORS.push({g,s,a:0});}
function doorsTick(dt){for(const d of DOORS){d.a+=((doorsOpen?1:0)-d.a)*(1-Math.exp(-dt*5));d.g.rotation.y=d.s*d.a*1.75;}}
let tvScreen=null;
/* ---------- miniature diorama on the low cabinet: reclining Buddha watching TV with a little snack table ----------
   local axes: +z points back toward the room (viewer), the TV sits at the wall end */
(function diorama(){
  const G=new THREE.Group();G.position.set(4.69,.73,.45);G.rotation.y=-Math.PI/2;scene.add(G);
  const stone=mat(0xDCD7CF,.9,{map:speckTex}),stoneDk=mat(0xC9C3BA,.9,{map:speckTex});
  const A={buddha:{type:'buddha',label:'微縮模型・臥佛'},tv:{type:'tv',label:'微縮模型・電視'},cocoa:{type:'cocoa',label:'微縮模型・熱可可'},
    pudding:{type:'pudding',label:'微縮模型・布丁'},pocky:{type:'pocky',label:'微縮模型・Pocky'},table:{type:'minitable',label:'微縮模型・小桌'},stand:{type:'tvstand',label:'微縮模型・電視櫃'},
    speaker:{type:'speaker',label:'微縮模型・音響'},console:{type:'console',label:'微縮模型・遊戲主機'},pad:{type:'gamepad',label:'微縮模型・搖桿'}};
  // display board
  add(rbox(.74,.012,.42,.006),mat(0xEFE6D6,.9,{map:speckTex}),0,.006,0,G,{act:A.stand});
  // reclining Buddha (based on the owner's figure)
  const B=new THREE.Group();B.position.set(0,.012,.115);G.add(B);
  // grey-green sandstone with tiny glints, like the real figure; head of snail-shell curls
  const sandTex=ctex(256,256,(g,w,h)=>{g.fillStyle='#e6e9e6';g.fillRect(0,0,w,h);const RS=rng(808);
    for(let i=0;i<2600;i++){const v=RS();g.fillStyle=v<.5?`rgba(70,82,76,${.15+RS()*.3})`:v<.9?`rgba(255,255,255,${.2+RS()*.4})`:'rgba(255,255,250,.95)';g.fillRect(RS()*w,RS()*h,v>.9?1.6:1.1,v>.9?1.6:1.1);}},[2,2]);
  const curlTex=ctex(256,256,(g,w,h)=>{g.fillStyle='#d9ddd9';g.fillRect(0,0,w,h);
    for(let y=0;y<12;y++)for(let x=0;x<12;x++){const cx=(x+.5+(y%2)*.5)*w/12,cy=(y+.5)*h/12,r=w/26;
      const gr=g.createRadialGradient(cx-r*.3,cy-r*.3,r*.1,cx,cy,r*1.1);gr.addColorStop(0,'#eef0ee');gr.addColorStop(.7,'#d3d8d4');gr.addColorStop(1,'#b5beb9');
      g.fillStyle=gr;g.beginPath();g.arc(cx,cy,r,0,7);g.fill();}},[4,2]);
  const stoneG=mat(0x9AAAA1,.9,{map:sandTex}),stoneGd=mat(0x84968D,.9,{map:sandTex}),hair=mat(0x8FA097,.9,{map:curlTex});
  const blob=(sx,sy,sz,x,y,z,m=stoneG,o={})=>{const mm=add(new THREE.IcosahedronGeometry(1,2),m,x,y,z,B,Object.assign({act:A.buddha},o));mm.scale.set(sx,sy,sz);return mm;};
  // the owner's reclining Buddha model: head to the left, back toward the room, facing the TV
  const HARM=(Cf)=>{for(let i=0;i<Cf.length;i+=3){const r=Cf[i],g=Cf[i+1],b=Cf[i+2],l=.3*r+.55*g+.15*b;   // figurines: less saturated, a touch of warm cream, softer contrast, so they sit in the room
    for(let k=0;k<3;k++){let v=l+(Cf[i+k]-l)*.72;v=v*.86+[.62,.55,.46][k]*.14;Cf[i+k]=Math.pow(Math.max(v,0),.94);}}return Cf;};
   whenModels(()=>{   // the reclining Buddha waits for the model data
  {const D=MODEL_DATA.buddha,g=new THREE.BufferGeometry();
   g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(unb64(D.pos)),3));
   g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(unb64(D.uv)),2));
   g.setIndex(new THREE.BufferAttribute(new Uint16Array(unb64(D.idx)),1));g.computeVertexNormals();
   // sage clay, with the scan's fold shading as a light/dark map plus its carved relief as a normal map.
   // 細節值 BUDDHA_DETAIL (0-10): 0 = the old soft look, 10 = the scan at full sharpness. The maps are baked offline at this level; the relief strength follows it here.
   const BUDDHA_DETAIL=5;   // 深色濃度 55%: shadowed parts of the shade map lightened (baked)
     // rescaled: blur 16*(1-d/10)^2 px, relief .6*(d/10)^2   // dark specks and dirt stains cleaned out of the shade map
   const sh=new THREE.TextureLoader().load(D.shade);sh.flipY=false;sh.colorSpace=THREE.SRGBColorSpace;sh.anisotropy=4;
   const bn=new THREE.TextureLoader().load(D.nrm);bn.flipY=false;bn.anisotropy=4;
   // extra form: faces turned up catch more light, the underside and the parts near the base fall into shade
   g.computeBoundingBox();{const P=g.attributes.position,N=g.attributes.normal,c=new Float32Array(P.count*3),y0=g.boundingBox.min.y,hgt=g.boundingBox.max.y-y0;
     for(let i=0;i<P.count;i++){const up=N.getY(i)*.5+.5,ht=(P.getY(i)-y0)/hgt;const k=(.86+.14*up)*(.9+.1*smooth(0,.3,ht));c[i*3]=k;c[i*3+1]=k;c[i*3+2]=k;}
     g.setAttribute('color',new THREE.BufferAttribute(c,3));}
   const bm=add(g,mat(0xD2CFC2,0,{map:sh,normalMap:bn,normalScale:new THREE.Vector2(.6*(BUDDHA_DETAIL/10)**2,-.6*(BUDDHA_DETAIL/10)**2),vertexColors:true,side:THREE.DoubleSide}),0,0,0,B,{act:A.buddha});
   bm.rotation.y=-Math.PI/2;g.computeBoundingBox();const bb=g.boundingBox,len=bb.max.z-bb.min.z,k=.3/len;bm.scale.setScalar(k);
   // centre it on the display board, resting on its base
   const cx=(bb.min.z+bb.max.z)/2,cz=(bb.min.x+bb.max.x)/2;bm.position.set(cx*k,-bb.min.y*k,-cz*k);
   const shadowTex=ctex(128,64,(c,w,h)=>{c.clearRect(0,0,w,h);const gr=c.createRadialGradient(w/2,w/2,0,w/2,w/2,w/2);gr.addColorStop(0,'rgba(60,45,30,.35)');gr.addColorStop(.6,'rgba(60,45,30,.15)');gr.addColorStop(1,'rgba(60,45,30,0)');
     c.save();c.scale(1,h/w);c.fillStyle=gr;c.fillRect(0,0,w,w);c.restore();});
   const cs=new THREE.Mesh(new THREE.PlaneGeometry(.36,.11),new THREE.MeshBasicMaterial({map:shadowTex,transparent:true,depthWrite:false,fog:false}));
   cs.rotation.x=-Math.PI/2;cs.position.set(0,.0015,0);cs.renderOrder=1;B.add(cs);}
   });
  // snack table
  const T=new THREE.Group();T.position.set(-.02,.012,-.035);G.add(T);
  const wood=mat(0xD9B78A,.8,{map:woodTex});
  add(new THREE.ExtrudeGeometry(ellipseShape(.075,.04),{depth:.006,bevelEnabled:true,bevelSize:.002,bevelThickness:.002,bevelSegments:2,curveSegments:32}),wood,0,.046,0,T,{rx:-Math.PI/2,act:A.table});
  for(const [x,z] of[[-.055,-.025],[.055,-.025],[-.055,.025],[.055,.025]])add(new THREE.CylinderGeometry(.003,.0025,.046,6),wood,x,.023,z,T,{act:A.table});
  const top=.056;
  // pudding on a plate with a tiny spoon
  add(new THREE.CylinderGeometry(.014,.012,.002,24),M.white,-.045,top+.001,.008,T,{act:A.pudding});
  add(new THREE.CylinderGeometry(.0065,.0085,.009,20),mat(0xEDCF8E,.7),-.045,top+.0065,.008,T,{act:A.pudding});
  add(new THREE.CylinderGeometry(.0058,.0066,.0028,20),mat(0x9A6038,.4),-.045,top+.012,.008,T,{act:A.pudding});
  add(new THREE.BoxGeometry(.016,.0008,.0022),mat(0xD8D3CA,.3),-.032,top+.0025,.017,T,{ry:-.5,act:A.pudding});
  // hot cocoa in a heart mug
  const mugM=mat(0xF1EADF,.6,{side:THREE.DoubleSide});
  add(new THREE.CylinderGeometry(.0085,.0078,.015,20,1,true),mugM,0,top+.0075,-.008,T,{act:A.cocoa});          // open-topped mug wall
  add(new THREE.CircleGeometry(.0078,20),mugM,0,top+.0003,-.008,T,{rx:-Math.PI/2,act:A.cocoa});
  add(new THREE.CircleGeometry(.0079,20),mat(0x7A5440,.3),0,top+.0118,-.008,T,{rx:-Math.PI/2,act:A.cocoa});   // cocoa surface sits 3 mm below the rim
  add(new THREE.TorusGeometry(.0048,.0014,6,14),mat(0xEDEAE4,.6),.0095,top+.0075,-.008,T,{act:A.cocoa});
  for(const [dy,dx] of[[.004,-.003],[.0095,.0025]])add(new THREE.CircleGeometry(.0022,10),mat(0xCF9877,.7),dx,top+dy,-.008+.0087,T,{act:A.cocoa});
  // TV remote lying by the mug
  {const rm=new THREE.Group();rm.position.set(.018,top+.0022,.022);rm.rotation.y=.35;T.add(rm);const ra={type:'remote',label:'微縮模型・遙控器'};
   add(rbox(.03,.0042,.0085,.002),mat(0x4A423B,.6),0,0,0,rm,{act:ra});
   add(new THREE.CircleGeometry(.0013,12),mat(0xC9866A,.6),-.0105,.00215,0,rm,{rx:-Math.PI/2,act:ra});
   for(let i=0;i<3;i++)for(let j=-1;j<=1;j+=2)add(new THREE.CircleGeometry(.0008,10),mat(0x8C8277,.6),-.002+i*.005,.00215,j*.0018,rm,{rx:-Math.PI/2,act:ra});}
  // Pocky box from the owner's model, simplified to a box wearing its six baked faces
   whenModels(()=>{   // the Pocky box waits for the model data
  {const D=MODEL_DATA.pocky,k=.17,tl=new THREE.TextureLoader();
   const soften=(src)=>{const t=new THREE.Texture();t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;const im=new Image();
     im.onload=()=>{const c=capCanvas(im);const g=c.getContext('2d');
       if(typeof g.filter==='string'){g.filter='saturate(.6)';g.drawImage(im,0,0,c.width,c.height);g.filter='none';g.fillStyle='rgba(240,226,205,.06)';g.fillRect(0,0,c.width,c.height);}   // 40% desaturate, warm cream veil (done by the canvas: no pixel loop)
       else{g.drawImage(im,0,0,c.width,c.height);const id=g.getImageData(0,0,c.width,c.height),px=id.data;
         for(let i=0;i<px.length;i+=4){const r=px[i],gg=px[i+1],b=px[i+2],l=.3*r+.59*gg+.11*b;px[i]=(r*.6+l*.4)*.94+240*.06;px[i+1]=(gg*.6+l*.4)*.94+226*.06;px[i+2]=(b*.6+l*.4)*.94+205*.06;}
         g.putImageData(id,0,0);}
       t.dispose();t.image=c;t.needsUpdate=true;};im.src=src;return t;};
   const mats=D.faces.map(u=>mat(0xffffff,.6,{map:soften(u)}));
   const m=new THREE.Mesh(new THREE.BoxGeometry(D.size[0]*k,D.size[1]*k,D.size[2]*k),mats);
   m.position.set(.045,top+D.size[1]*k/2,.002);m.rotation.y=-.35;m.castShadow=m.receiveShadow=true;m.userData.act=A.pocky;T.add(m);targets.push(m);}
   });
  // TV stand: light oak, slatted doors left and right, open two-shelf niche in the middle, splayed tapered legs
  const S2=new THREE.Group();S2.position.set(0,.012,-.165);G.add(S2);
  const oak=mat(0xE0BE92,.7,{map:woodTex}),oakIn=mat(0xD2AE82,.8,{map:woodTex});
  const LEG=.024,BH=.05,BW=.52,BD=.056,y0=LEG;            // body from y0 to y0+BH
  add(new THREE.BoxGeometry(BW,.004,BD),oak,0,y0+BH-.002,0,S2,{act:A.stand});           // top
  add(new THREE.BoxGeometry(BW,.004,BD),oak,0,y0+.002,0,S2,{act:A.stand});              // bottom
  add(new THREE.BoxGeometry(.004,BH,BD),oak,-BW/2+.002,y0+BH/2,0,S2,{act:A.stand});add(new THREE.BoxGeometry(.004,BH,BD),oak,BW/2-.002,y0+BH/2,0,S2,{act:A.stand});
  add(new THREE.BoxGeometry(BW,BH,.003),oakIn,0,y0+BH/2,-BD/2+.0015,S2,{act:A.stand});  // back
  const NW=.11;                                            // open niche width
  for(const sx of[-1,1]){
    add(new THREE.BoxGeometry(.004,BH,BD),oak,sx*NW/2,y0+BH/2,0,S2,{act:A.stand});     // niche walls
    const dw=(BW-NW)/2-.004,dx=sx*(NW/2+dw/2);
    add(new THREE.BoxGeometry(dw,BH-.008,.004),oakIn,dx,y0+BH/2,BD/2-.004,S2,{act:A.stand});   // door panel
    for(let i=0;i<9;i++)add(new THREE.BoxGeometry(dw,.0032,.003),oak,dx,y0+.007+i*.0045,BD/2-.0005,S2,{act:A.stand}); // horizontal slats
  }
  add(new THREE.BoxGeometry(NW,.003,BD-.004),oak,0,y0+BH/2,0,S2,{act:A.stand});          // niche shelf
  for(const [x,z] of[[-BW/2+.03,-.018],[BW/2-.03,-.018],[-BW/2+.03,.018],[BW/2-.03,.018]]){                 // splayed legs
    const lg=add(new THREE.CylinderGeometry(.0045,.0025,LEG,4),oak,x+Math.sign(x)*.003,LEG/2,z+Math.sign(z)*.002,S2,{ry:Math.PI/4,act:A.stand});
    lg.rotation.set(Math.sign(z)*.18,Math.PI/4,-Math.sign(x)*.18);}
  const stTop=y0+BH;
  // flat TV on a slim silver stand
  const silver=mat(0xD6CFC4,.4);
  add(new THREE.BoxGeometry(.2,.0025,.012),silver,0,stTop+.0013,.004,S2,{act:A.tv});
  add(new THREE.BoxGeometry(.012,.026,.004),silver,0,stTop+.015,-.004,S2,{act:A.tv});
  const TW=.31,TH=.175,tvY=stTop+.028+TH/2;
  add(rbox(TW+.008,TH+.008,.006,.002),new THREE.MeshToonMaterial({color:0x4A423B,gradientMap:gradMap,fog:false}),0,tvY,-.004,S2,{act:A.tv});   // thin black frame
  const screenTex=ctex(512,288,(g,w,h)=>{const gr=g.createLinearGradient(0,0,w,h);gr.addColorStop(0,'#7d7670');gr.addColorStop(.6,'#68625c');gr.addColorStop(1,'#59544f');g.fillStyle=gr;g.fillRect(0,0,w,h);
    g.fillStyle='rgba(255,240,220,.55)';g.font='28px "LXGW WenKai TC","Kaiti TC",serif';g.textAlign='center';g.fillText('等待播放',w/2,h/2+10);});
  tvScreen=add(new THREE.PlaneGeometry(TW,TH),new THREE.MeshBasicMaterial({map:screenTex,fog:false}),0,tvY,-.0005,S2,{cast:false,act:A.tv});
  // tall black speaker on the left of the stand
  const blk=mat(0x50473F,.6);
  add(rbox(.032,.07,.032,.003),blk,-.218,stTop+.035,.004,S2,{act:A.speaker});
  add(new THREE.CircleGeometry(.009,20),mat(0x3E3630,.8),-.218,stTop+.062,.0205,S2,{act:A.speaker});
  // game console lying in the open niche (generic, not a specific brand)
  add(rbox(.078,.011,.042,.003),mat(0xF2EBE0,.5),0,y0+BH/2+.0015+.0055,.002,S2,{act:A.console});
  add(new THREE.BoxGeometry(.078,.002,.04),mat(0x5A5049,.5),0,y0+BH/2+.0015+.0055,.002,S2,{act:A.console});
  add(new THREE.CircleGeometry(.0012,10),new THREE.MeshBasicMaterial({color:0xBFD3E6,fog:false}),.03,y0+BH/2+.0075,.0232,S2,{act:A.console});
  // game controller on the stand top, just in front of the TV (generic two-grip pad)
  const pad=new THREE.Group();pad.position.set(.11,stTop+.0045,.022);pad.rotation.y=-.35;S2.add(pad);
  const padM=mat(0xF2EBE0,.5),padD=mat(0x5A5049,.5);
  add(rbox(.03,.008,.016,.004),padM,0,0,0,pad,{act:A.pad});
  for(const sx of[-1,1]){const gp=add(new THREE.IcosahedronGeometry(1,2),padM,sx*.013,-.001,.008,pad,{act:A.pad});gp.scale.set(.0065,.0045,.01);
    add(new THREE.CylinderGeometry(.0028,.0028,.003,12),padD,sx*.006,.005,.003,pad,{act:A.pad});}
  add(new THREE.BoxGeometry(.012,.0006,.006),padD,0,.0042,-.003,pad,{act:A.pad});
  // ---- four little clay cats, built in real-cat metres and shrunk to the diorama's scale ----
  {const SC=.21,UNIT=new THREE.SphereGeometry(1,28,20);
   const stripes=(base,dark,rows,wob)=>ctex(256,256,(g,w,h)=>{g.fillStyle=base;g.fillRect(0,0,w,h);g.fillStyle=dark;const R=rng(rows*7+3);
     for(let i=0;i<rows;i++){const y0=(i+.5)/rows*h,th=h/rows*(.28+R()*.18);g.beginPath();g.moveTo(0,y0);
       for(let x=0;x<=w;x+=8)g.lineTo(x,y0+Math.sin(x/w*Math.PI*2*(2+i%3)+i)*wob*h/rows);
       for(let x=w;x>=0;x-=8)g.lineTo(x,y0+th+Math.sin(x/w*Math.PI*2*(2+i%3)+i+.8)*wob*h/rows);g.closePath();g.fill();}});
   const FUR={orange:mat(0xE29A5A,.9,{map:stripes('#ffffff','#e2c0a0',9,.35)}),tabby:mat(0xA59A8C,.9,{map:stripes('#ffffff','#6f675e',10,.45)})};
   const CREAM=mat(0xF6E8D4,.9),PINK=mat(0xF0BDB4,.8),NOSE=mat(0xD98B88,.6),EYE=mat(0x3A3029,.5),EARIN=mat(0xE9B3A8,.8);
   const cat=(parent,x,y,z,ry,act)=>{const g=new THREE.Group();g.position.set(x,y,z);g.rotation.y=ry;g.scale.setScalar(SC);parent.add(g);
     const el=(m,px,py,pz,sx,sy,sz,rx=0,ryy=0,rz=0)=>{const o=add(UNIT,m,px,py,pz,g,{act});o.scale.set(sx,sy,sz);o.rotation.set(rx,ryy,rz);return o;};
     const ear=(m,px,py,pz,rz,rx=0)=>{const o=add(new THREE.ConeGeometry(.03,.055,12),m,px,py,pz,g,{act});o.rotation.set(rx,0,rz);
       const inn=add(new THREE.ConeGeometry(.018,.035,10),EARIN,0,-.004,.008,o,{act});return o;};
     const tail=(m,pts,r)=>add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p))),24,r,10,false),m,0,0,0,g,{act});
     return {g,el,ear,tail};};
   // sculpted animals: smooth single-piece bodies (built offline from blended soft shapes) with fur colour painted in; eyes and noses added here
   const sdfAnimal=(D,parent,x,y,z,ry,sc,act)=>{const geo=figGeo(D,'idx'),tex=figTex(D);
     const g=new THREE.Group();g.position.set(x,y,z);g.rotation.y=ry;g.scale.setScalar(sc);parent.add(g);
     add(geo,figHarm(mat(0xffffff,.9,{map:tex})),0,0,0,g,{act});
     const Z=new THREE.Vector3(0,0,1),sph=new THREE.SphereGeometry(1,18,12);
     const put=(m,p,nv,sx,sy,sz,lift=0)=>{const o=add(sph,m,p[0]+nv[0]*lift,p[1]+nv[1]*lift,p[2]+nv[2]*lift,g,{act});o.scale.set(sx,sy,sz);o.quaternion.setFromUnitVectors(Z,new THREE.Vector3(...nv).normalize());return o;};
     for(const f of D.feats){const s_=f.s;
       if(f.k==='eye'){const half=f.half?.62:1;put(mat(0xB59A4E,.5),f.p,f.n,s_,s_*.85*half,s_*.45,-.004);put(mat(0x2E2924,.4),f.p,f.n,s_*.42,s_*.62*half,s_*.3,-.001);
         put(mat(0xffffff,.3),[f.p[0]+s_*.3,f.p[1]+s_*.3*half,f.p[2]],f.n,s_*.17,s_*.17,s_*.12,.002);
         if(f.half)put(mat(0x6E5640,.8),[f.p[0],f.p[1]+s_*.55,f.p[2]],f.n,s_*1.05,s_*.28,s_*.5,0);}   // heavy upper lid for the sleepy look
       else if(f.k==='lid')put(mat(0x3A2C22,.6),f.p,f.n,s_,s_*.11,s_*.25,-.001);
       else if(f.k==='nose')put(mat(f.c||0xE29A92,.6),f.p,f.n,s_,s_*.7,s_*.55,-.002);
       else if(f.k==='nostril')put(mat(0x0E0B0A,.6),f.p,f.n,s_,s_*.7,s_*.4,-.001);
       else if(f.k==='pad'){put(mat(0x6E5444,.7),f.p,f.n,s_*.62,s_*.5,s_*.18,0);for(const o of[-.6,-.2,.2,.6])put(mat(0x6E5444,.7),[f.p[0]+o*s_*.9,f.p[1]+s_*.75-Math.abs(o)*s_*.25,f.p[2]],f.n,s_*.2,s_*.22,s_*.12,0);}}   // paw pads on the upturned hind foot
     return g;};
   // beside the TV, on the stand: a ginger cat sitting up straight, turned to look at the Buddha
   whenModels(()=>{   // the four little clay animals wait for the model data
   sdfAnimal(SDFM.sit,S2,.205,stTop,-.004,Math.atan2(-.25,.284),.079,{type:'cat1',label:'微縮模型・打哈欠的橘貓'});   // the owner's yawning orange tabby model: grey patches toned back to orange, stripes (strength 0.5, density 2.2), light ginger-to-cream palette from the owner's fur photo
   // by the Buddha's head: the owner's sleeping tabby model (grey patches filled from the surrounding fur, toned to the photos), curled with its head toward the Buddha
   sdfAnimal(SDFM.curl,G,-.205,.012,.118,.2,.075,{type:'cat3',label:'微縮模型・蜷著睡的虎斑貓'});
   // tucked behind the Buddha's knees: a chubby brown tabby in a loaf, paws crossed, half-closed eyes
   sdfAnimal(SDFM.loaf,G,.08,.012,.18,-.7,.08,{type:'cat4',label:'微縮模型・窩在膝後的虎斑貓'});   // the owner's sleeping tabby (soft-blend version): grey patches repainted with tabby rings that follow the body, toned to match the tabby by the Buddha's head, belly filled out a little, face turned toward the room
   // right of the snack table: the owner's sleeping-dog model (grey patches blended into the fur, head 15% smaller, white tail tip), head on its paws
   sdfAnimal(SDFM.dog,G,.2,.012,-.062,.08,.27,{type:'dog1',label:'微縮模型・趴著睡的狗狗'});
   });
   // 2) on the floor in front of the speaker: a chubby ginger cat flopped on its side, cheek on one paw, the other paw on its pink tummy.
   //    One smooth sculpted body (built offline from blended soft shapes), with its stripes and belly painted into the surface.
   whenModels(()=>{   // the fat cat waits for the model data (loaded in the background)
   {const D=FATCAT,geo=figGeo(D,'idx'),tex=figTex(D);
    const g=new THREE.Group();g.position.set(-.21,.012,-.075);g.scale.setScalar(.112);G.add(g);const A2={type:'cat2',label:'微縮模型・翻肚的胖橘貓'};
    add(geo,figHarm(mat(0xffffff,.9,{map:tex})),0,0,0,g,{act:A2});
    // the owner's sleeping orange tabby model, styled like the yawning cat: two thin closed-eye lines and a small coral nose
    const lidM=mat(0x5A3420,.6);
    for(const pts of D.eyes){const cur=new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p)));
      add(new THREE.TubeGeometry(cur,16,.0028,6,false),lidM,0,0,0,g,{act:A2});}
    {const ns=D.nose,sh=new THREE.Shape();sh.moveTo(-.011,.004);sh.quadraticCurveTo(0,.0062,.011,.004);sh.quadraticCurveTo(.007,-.003,0,-.009);sh.quadraticCurveTo(-.007,-.003,-.011,.004);
     const nm=add(new THREE.ShapeGeometry(sh,8),mat(0xD75F50,.6,{side:THREE.DoubleSide}),...ns.p,g,{act:A2});
     nm.matrixAutoUpdate=true;nm.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...ns.u),new THREE.Vector3(...ns.v),new THREE.Vector3(...ns.n)));}}
   });
  }
  G.traverse(o=>{o.userData.noInk=true;});whenModels(()=>G.traverse(o=>{o.userData.noInk=true;}));
})();
const tblAct={type:'otable',label:'水滴茶几'};
// clay-style coffee table: a teardrop top (broad round end, softly tapered tip) with fat rounded edges and a gently swelling underside,
// three tapered legs splayed outward with pale toe caps. Top keeps the room's wood grain; legs a soft walnut.
{const A_=.74,B_=.43,K_=.3;
 const egg=(sc)=>{const s=new THREE.Shape();for(let i=0;i<=96;i++){const t=i/96*Math.PI*2,al=A_*Math.cos(t),ac=B_*Math.sin(t)*(1-K_*Math.cos(t));
   const p=[ac*sc,al*sc-.06];i?s.lineTo(...p):s.moveTo(...p);}return s;};          // shape y = along the table (narrow tip toward -z in the room)
 const topM=clay(0xDDB287,grain),legM=clay(0xA07A5C,grain),capM=clay(0xEADCC6);
 const parts=[];
 parts.push(add(planarUV(new THREE.ExtrudeGeometry(egg(1),{depth:.02,bevelEnabled:true,bevelSize:.045,bevelThickness:.03,bevelSegments:12,curveSegments:96}),2),topM,3.0,.43,.3,scene,{rx:-Math.PI/2,act:tblAct}));
 parts.push(add(planarUV(new THREE.ExtrudeGeometry(egg(.78),{depth:.01,bevelEnabled:true,bevelSize:.05,bevelThickness:.028,bevelSegments:10,curveSegments:72}),2),topM,3.0,.395,.3,scene,{rx:-Math.PI/2,act:tblAct}));   // underside swell
 const up=new THREE.Vector3(0,1,0);
 for(const [al,ac] of [[-.48,-.24],[-.48,.24],[.5,0]]){            // two legs under the broad end, one under the tip
   const ox=ac,oz=-(al*A_),tx=3.0+ox,tz=.36+oz,topY=.385;             // leg head under the top (table centre sits at z .36)
   const fx=tx+ox*.38,fz=tz+oz*.3,fy=.015;                             // splay outward from the middle
   const vx=fx-tx,vy=fy-topY,vz=fz-tz,len=Math.hypot(vx,vy,vz),ux=vx/len,uy=vy/len,uz=vz/len;
   const lg=add(new THREE.CylinderGeometry(.03,.017,len,20,1),legM,(tx+fx)/2,(topY+fy)/2,(tz+fz)/2,scene,{act:tblAct});
   lg.quaternion.setFromUnitVectors(up,new THREE.Vector3(-ux,-uy,-uz));parts.push(lg);
   parts.push(add(new THREE.SphereGeometry(.03,16,12),legM,tx,topY,tz,scene,{act:tblAct}));
   const cap=add(new THREE.CapsuleGeometry(.0175,.025,6,14),capM,fx-ux*.012,fy-uy*.012,fz-uz*.012,scene,{act:tblAct});
   cap.quaternion.copy(lg.quaternion);parts.push(cap);}
 parts.forEach(m=>{m.userData.noInk=true;});}
// bean bag on the edge of the fire rug, facing the fire table: one soft clay lump with a sunken seat and a slumped back
const BB=(()=>{const x=2.544,z=1.497,fx=3.0-x,fz=.36-z,l=Math.hypot(fx,fz);return {x,z,fx:fx/l,fz:fz/l,ry:Math.atan2(fz/l,-fx/l)};})(),bbAct={type:'beanbag',label:'懶骨頭'};
{const g=new THREE.SphereGeometry(1,56,36),P=g.attributes.position,R=rng(52);
 for(let i=0;i<P.count;i++){const vx=P.getX(i),vy=P.getY(i),vz=P.getZ(i);
   const yb=vy*.5+.5;                                              // 0 bottom .. 1 top
   const H=.3+.2*smooth(-.3,1,vx);                                // taller at the back (+x, away from the table)
   let y=yb*H;
   y-=.11*Math.exp(-((vx+.2)*(vx+.2)+vz*vz)/.18)*smooth(.45,1,yb); // the sunken seat
   const sw=1+.14*(1-yb)*(1-yb);                                   // fat, slumped bottom
   const wr=1+.018*Math.sin(vx*9+vz*7)*Math.sin(vz*11-vy*5)*yb;    // a few soft fabric wrinkles
   P.setXYZ(i,vx*.46*sw*wr,Math.max(y,0)+(y<.02?0:0),vz*.43*sw*wr);}
 g.computeVertexNormals();
 const bm=add(g,mat(0xD3A07C,.95,{map:fabricTex}),BB.x,.004,BB.z,scene,{act:bbAct});bm.rotation.y=BB.ry;bm.userData.noInk=true;}   // back (+x) faces away from the table
// fire
const fireG=group(3.0,.48,.3,0,{type:'fire',label:'初心之火'});
const fireAct=fireG.userData.act;
// tabletop fireplace: cream stone drum with horizontal grooves, inset top plate, brass burner, glass cylinder
const BASE_R=.15,BASE_H=.1,GLASS_R=.112,GLASS_H=.3;
{const pts=[new THREE.Vector2(0,0),new THREE.Vector2(BASE_R-.004,0),new THREE.Vector2(BASE_R,.004)];
 const n=11;for(let i=0;i<n;i++){const y0=.004+i*(BASE_H-.008)/n,y1=y0+(BASE_H-.008)/n;
   pts.push(new THREE.Vector2(BASE_R,y0+.0015),new THREE.Vector2(BASE_R-.0045,y0+.0035),new THREE.Vector2(BASE_R,y0+.0055),new THREE.Vector2(BASE_R,y1));}
 pts.push(new THREE.Vector2(BASE_R-.004,BASE_H),new THREE.Vector2(0,BASE_H));
 add(new THREE.LatheGeometry(pts,72),mat(0xF1E8DA,.9,{map:speckTex}),0,0,0,fireG,{act:fireAct});}
add(new THREE.CylinderGeometry(GLASS_R-.004,GLASS_R-.004,.01,64),mat(0xF6EFE4,.9,{map:speckTex}),0,BASE_H+.005,0,fireG,{act:fireAct});
add(new THREE.CylinderGeometry(.046,.048,.012,48),mat(0xC9A266),0,BASE_H+.012,0,fireG,{act:fireAct});
add(new THREE.CylinderGeometry(.03,.03,.002,32),mat(0x2E241D),0,BASE_H+.0185,0,fireG,{ray:false});
const ember=add(new THREE.SphereGeometry(.028,16,10),new THREE.MeshStandardMaterial({color:0x331100,emissive:0xff7a26,emissiveIntensity:1.2}),0,BASE_H+.018,0,fireG,{cast:false,ray:false});
ember.scale.y=.2;
// glass: clear in the middle, brighter toward its edges, one soft vertical highlight
const glassMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
  uniforms:{uC:{value:new THREE.Color(0xFFFFFF)}},
  vertexShader:`varying vec3 vN;varying vec3 vV;varying vec2 vUv;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,
  fragmentShader:`uniform vec3 uC;varying vec3 vN;varying vec3 vV;varying vec2 vUv;void main(){
  float f=1.-abs(dot(normalize(vN),vV));float a=.035+.42*pow(f,3.);
  float hl=smoothstep(.06,.0,abs(vUv.x-.37))*.22+smoothstep(.025,.0,abs(vUv.x-.41))*.18;
  float rim=smoothstep(.97,1.,vUv.y)*.25;a+=hl*(gl_FrontFacing?1.:.35)+rim;
  gl_FragColor=vec4(uC,a);
  #include <colorspace_fragment>
  }`});
const glassCyl=add(new THREE.CylinderGeometry(GLASS_R,GLASS_R,GLASS_H,64,1,true),glassMat,0,BASE_H+GLASS_H/2,0,fireG,{cast:false,receive:false,act:fireAct});
glassCyl.renderOrder=3;
// cartoon flame: one solid amber shape with a lighter inner tongue, painted speckles, tongues that split at the top, and small flames drifting up
const FLAME_NOISE=`float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*vn(p);p*=2.1;a*=.5;}return v;}`;
const flameMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
  uniforms:{uTime:{value:0},uSpeed:{value:1},uOuter:{value:new THREE.Color(0xE9A03A)},uInner:{value:new THREE.Color(0xF8D27C)},uCore:{value:new THREE.Color(0xFFF0C4)},uRim:{value:new THREE.Color(0xC8702B)}},
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`uniform float uTime,uSpeed;uniform vec3 uOuter,uInner,uCore,uRim;varying vec2 vUv;
${FLAME_NOISE}
float body(vec2 p,float t,float wMul,float yMul,float seed){
  float y=p.y*yMul;
  float sway=(sin(y*3.1-t*3.6+seed)*.11+sin(y*6.3-t*5.9+seed*2.)*.05)*y;
  float x=p.x-sway;
  float wid=.62*pow(clamp(y,0.,1.),.45)*pow(clamp(1.-y,0.,1.),.9)*1.9*wMul;
  float n=fbm(vec2(x*2.3+seed,y*2.6-t*1.9));
  float e=wid*(.82+.38*n)-abs(x);
  float cut=n-smoothstep(.42,1.05,y)*.66;
  return min(e,cut*.25);
}
void main(){
  vec2 p=vec2((vUv.x-.5)*2.,vUv.y*1.6);float t=uTime*uSpeed;
  float o=body(p,t,1.,1.,0.);
  float i=body(p+vec2(0.,-.02),t*1.15,.56,1.45,3.7);
  float aa=fwidth(o)*1.6+.01;
  float a=smoothstep(0.,aa,o);
  vec3 col=mix(uRim,uOuter,smoothstep(.0,.035,o));
  float ia=smoothstep(0.,fwidth(i)*1.2+.002,i);
  col=mix(col,uInner,ia);
  col=mix(col,uCore,ia*smoothstep(.35,.0,p.y)*.7);
  for(int k=0;k<3;k++){float fk=float(k);float ph=fract(t*.42+fk*.37);
    vec2 c=vec2(sin(t*1.7+fk*2.9)*.1+sin(ph*5.+fk)*.07,.82+ph*.62);
    float s=.075*(1.-ph)*(.7+.3*sin(fk*4.1));
    float d=length((p-c)/vec2(s,s*1.9));float ba=(1.-smoothstep(.9,1.,d))*step(ph,.93);
    a=max(a,ba);col=mix(col,uOuter,ba*(1.-a+ba));}
  float sp=h2(floor((p+vec2(0.,-t*.25))*38.));col*=1.-.1*step(.86,sp)-.05*step(.6,fbm(p*6.+t*.3));
  a*=.58+.3*ia;              // see-through flame, the inner tongue a little denser
  if(a<.01)discard;
  gl_FragColor=vec4(col,a);
  #include <colorspace_fragment>
}`});
const flame=add(new THREE.PlaneGeometry(1,1.6).translate(0,.8,0),flameMat,0,BASE_H+.016,0,fireG,{cast:false,receive:false,act:fireAct});
flame.renderOrder=2;
const glowMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{uA:{value:.5},uC:{value:new THREE.Color(0xFFB459)}},
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`uniform float uA;uniform vec3 uC;varying vec2 vUv;void main(){vec2 c=(vUv-vec2(.5,.42))*vec2(1.,.8);float d=length(c)*2.;float a=pow(max(0.,1.-d),2.2)*uA;gl_FragColor=vec4(uC*a,a);
  #include <colorspace_fragment>
  }`});
const glow=add(new THREE.PlaneGeometry(1,1).translate(0,.5,0),glowMat,0,BASE_H-.04,0,fireG,{cast:false,receive:false,ray:false});
glow.renderOrder=1;
const fireLight=new THREE.PointLight(0xff9a4a,1,6,2);fireLight.position.set(3.0,.75,.3);fireLight.castShadow=false;scene.add(fireLight);

/* ---------- central ring sofa + rug ---------- */
add(new THREE.ShapeGeometry(ellipseShape(1.55,2.4),64),M.rug,0,.006,.2,scene,{rx:-Math.PI/2,cast:false,ray:false});
const sofaAct={type:'sofa',label:'環坐沙發'};
add(new THREE.ExtrudeGeometry(ellipseShape(.86,1.66),{depth:.1,bevelEnabled:false,curveSegments:64}),M.oakDark,0,0,.2,scene,{rx:-Math.PI/2,act:sofaAct});
add(new THREE.ExtrudeGeometry(ellipseShape(.9,1.7),{depth:.2,bevelEnabled:true,bevelSize:.06,bevelThickness:.07,bevelSegments:5,curveSegments:72}),M.sofa,0,.17,.2,scene,{rx:-Math.PI/2,act:sofaAct});
add(new THREE.ExtrudeGeometry(ellipseShape(.16,1.08),{depth:.36,bevelEnabled:true,bevelSize:.08,bevelThickness:.08,bevelSegments:5,curveSegments:48}),M.sofa2,0,.5,.2,scene,{rx:-Math.PI/2,act:sofaAct});
// puffy cushions: square-ish outline, thick soft middle, edges pinched into a seam; they lean back against the backrest
function cushionGeo(w,h,d,seed){
  const g=new THREE.SphereGeometry(1,56,40),P=g.attributes.position,R=rng(seed);
  const sq=v=>Math.sign(v)*Math.pow(Math.abs(v),.42);
  const ph=R()*6;
  for(let i=0;i<P.count;i++){let x=P.getX(i),y=P.getY(i),z=P.getZ(i);
    const ex=sq(x),ey=sq(y);
    const edge=Math.max(Math.abs(ex),Math.abs(ey));
    const puff=Math.pow(Math.max(0,1-Math.pow(edge,3.2)),.55);   // fat centre, thin seam
    const corner=1+.06*Math.pow(Math.abs(ex*ey),2);               // corners poke out a little
    const wob=1+.035*Math.sin(ex*5+ph)*Math.cos(ey*4+ph)+.02*Math.sin(ex*11-ey*7);
    P.setXYZ(i,ex*w/2*corner,ey*h/2*corner,z*d/2*(.18+.82*puff)*wob);}
  g.computeVertexNormals();return g;}
const pillowMats=[mat(0xCDB792,.95,{map:fabricTex}),mat(0xF4EEE3,.95,{map:fabricTex}),mat(0xD9C6A6,.95,{map:fabricTex})];
const backHalf=dz=>.16*Math.sqrt(Math.max(0,1-Math.pow(dz/1.08,2)))+.08;
[[1,-.42,0,.08,7],[1,.48,1,-.12,8],[-1,.62,2,.1,9],[-1,-.3,0,-.06,10]].forEach(([side,dz,mi,yaw,seed])=>{
  const w=.44,h=.4,d=.2,lean=.38;
  const grp=new THREE.Group();grp.rotation.order='YXZ';
  grp.rotation.y=side*Math.PI/2+yaw;grp.rotation.x=-lean;grp.rotation.z=(seed%2?1:-1)*.06;
  const x=side*(backHalf(dz)+d*.42+Math.sin(lean)*h/2);
  grp.position.set(x,.44+Math.cos(lean)*h/2-.035,dz+.2);
  scene.add(grp);
  add(cushionGeo(w,h,d,seed),pillowMats[mi],0,0,0,grp,{act:sofaAct});
});

/* ---------- west: armchair, floor lamp ---------- */
const acG=group(-3.3,0,-.1,Math.atan2(-2.8-(-3.3),-3.5-(-.1)),{type:'armchair',label:'單人沙發'});
const aA=acG.userData.act;
add(rbox(.8,.2,.78,.04),M.oakDark,0,.12,0,acG,{act:aA});
add(rbox(.62,.16,.66,.06),M.sofa,0,.3,.04,acG,{act:aA});
add(rbox(.8,.5,.16,.06),M.sofa,0,.55,-.32,acG,{rx:-.12,act:aA});
add(rbox(.14,.36,.78,.06),M.sofa,-.34,.4,0,acG,{act:aA});add(rbox(.14,.36,.78,.06),M.sofa,.34,.4,0,acG,{act:aA});
// a knitted throw left over the armchair's back: a short flap in front, over the top, a longer fall behind with a slanting hem,
// soft folds, and a fringe along the hem. Cream chunky knit with terracotta bands, like the cushion on the bed.
{const tex=ctex(256,512,(g,w,h)=>{g.fillStyle='#C27D5C';g.fillRect(0,0,w,h);   // warm terracotta, well apart from the cream sofa
   for(const [y0,y1,c] of [[.05,.1,'#EFE3CC'],[.12,.135,'#9A5233'],[.155,.18,'#EFE3CC'],[.82,.845,'#EFE3CC'],[.865,.88,'#9A5233'],[.9,.95,'#EFE3CC']]){g.fillStyle=c;g.fillRect(0,y0*h,w,(y1-y0)*h);}   // cream and rust bands near each end
   for(let x=0;x<w;x+=8)for(let y=0;y<h;y+=10){g.fillStyle='rgba(80,40,20,.14)';g.beginPath();g.ellipse(x+2,y+5,1.6,4.2,.35,0,7);g.fill();g.beginPath();g.ellipse(x+6,y+5,1.6,4.2,-.35,0,7);g.fill();}   // knit stitches: little Vs in columns
   for(let x=8;x<w;x+=16){g.fillStyle='rgba(255,255,255,.18)';g.fillRect(x,0,1.5,h);}});
 const mt=new THREE.MeshToonMaterial({map:tex,gradientMap:gradMap,side:THREE.DoubleSide});
 // the path the throw follows over the back cushion (local y,z; the cushion leans back .12 rad, front face z≈-.24, back face z≈-.40, top y≈.81)
 // <throw-shape>
 const tilt=y=>-(y-.55)*.12,PATH=[];
 PATH.push([.395,-.1],[.398,-.17],[.405,-.215]);                                                       // a corner lying on the seat cushion
 for(let i=1;i<=8;i++){const y=.405+i/8*.385;PATH.push([y,-.225+tilt(y)]);}                              // up the front face
 for(let i=1;i<8;i++){const a=i/8*Math.PI;PATH.push([.81+.022*Math.sin(a),-.32+tilt(.81)+.095*Math.cos(Math.PI-a)]);}   // over the rounded top
 for(let i=0;i<=10;i++){const y=.79-i/10*.5;PATH.push([y,-.415+tilt(Math.max(y,.3))]);}                  // down the back
 for(let i=1;i<=3;i++){const y=.29-i/3*.08;PATH.push([y,-.42+tilt(.3)-.01*i]);}                             // hanging free below the cushion
 const cum=[0];for(let i=1;i<PATH.length;i++)cum.push(cum[i-1]+Math.hypot(PATH[i][0]-PATH[i-1][0],PATH[i][1]-PATH[i-1][1]));const TL=cum[cum.length-1];
 const at=d=>{d=Math.max(0,Math.min(TL,d));let i=1;while(i<cum.length-1&&cum[i]<d)i++;const f=(d-cum[i-1])/(cum[i]-cum[i-1]);const a=PATH[i-1],b=PATH[i];
   const y=a[0]+(b[0]-a[0])*f,z=a[1]+(b[1]-a[1])*f,ty=b[0]-a[0],tz=b[1]-a[1],tl=Math.hypot(ty,tz);return {y,z,ny:-tz/tl,nz:ty/tl};};   // normal pointing away from the cushion
 const NU=26,NV=80,X0=-.22,X1=.25,pos=[],uv=[],idx=[];
 for(let j=0;j<=NV;j++)for(let i=0;i<=NU;i++){const u=i/NU,x=X0+(X1-X0)*u;
   const len=TL-.12*u;                                  // the hem slants: shorter on one side
   const d=j/NV*len,P=at(d),hang=Math.max(0,(d-.85)/(TL-.85));
   const fold=(.006+.016*hang)*Math.sin(u*Math.PI*3.2+hang*1.5)+.004*Math.sin(u*Math.PI*9+j*.2);   // soft folds, deeper where it hangs free
   const sag=.025*hang*hang*Math.sin(u*Math.PI);           // the middle of the fall bellies out a little
   pos.push(x+.01*hang*Math.sin(u*7),P.y,P.z);const k=pos.length-3;pos[k+1]+=P.ny*(.018+fold+sag);pos[k+2]+=P.nz*(.018+fold+sag);
   uv.push(u,1-j/NV);}
 for(let j=0;j<NV;j++)for(let i=0;i<NU;i++){const a=j*(NU+1)+i,b=a+1,c=a+NU+1,dd=c+1;idx.push(a,c,b,b,c,dd);}
 // </throw-shape>
 /* the cloth simulation that lets the throw settle over the chair (gravity, the knit's stretch, shear and bend, the cushions as solid
    rounded boxes, friction) is run once ahead of time by tools/bake-throw.mjs, which reads it from between the <throw-sim> marks below;
    the page only reads the settled shape (THROW_BAKE). Running it at load took several seconds on a phone and froze the page.
 <throw-sim>
 /* let it settle like real cloth: a short cloth simulation at load time — gravity, the knit's own stretch, shear and bend,
    the chair's cushions as solid rounded boxes, and friction where it rests on them — so it hangs and folds instead of keeping its starting shape *\/
 {const RW=NU+1,N=pos.length/3,P=Float32Array.from(pos),Q=Float32Array.from(pos),pin=new Uint8Array(N);
  const CA=[],CB=[],CL=[],CK=[];
  const link=(a,b,k)=>{CA.push(a);CB.push(b);CL.push(Math.hypot(P[a*3]-P[b*3],P[a*3+1]-P[b*3+1],P[a*3+2]-P[b*3+2]));CK.push(k);};
  for(let j=0;j<=NV;j++)for(let i=0;i<=NU;i++){const a=j*RW+i;
    if(i<NU)link(a,a+1,1);if(j<NV)link(a,a+RW,1);
    if(i<NU&&j<NV){link(a,a+RW+1,.5);link(a+1,a+RW,.5);}
    if(i<NU-1)link(a,a+2,.12);if(j<NV-1)link(a,a+2*RW,.12);}                       // a soft knit: it bends easily
  // the row along the very top of the back is held, so the throw can't slide off
  {let jt=0,best=1e9;for(let j=0;j<=NV;j++){const y=pos[(j*RW+Math.round(NU/2))*3+1];if(-y<best){best=-y;jt=j;}}for(let i=0;i<=NU;i++)pin[jt*RW+i]=1;}
  const BOX=[[0,.12,0,.4,.1,.39,.04,0],[0,.3,.04,.31,.08,.33,.06,0],[0,.55,-.32,.4,.25,.08,.06,-.12],[-.34,.4,0,.07,.18,.39,.06,0],[.34,.4,0,.07,.18,.39,.06,0]];   // base, seat, back, arms (as built above)
  const sdf=(x,y,z,B)=>{let px=x-B[0],py=y-B[1],pz=z-B[2];if(B[7]){const c=Math.cos(B[7]),s_=Math.sin(B[7]),yy=py*c+pz*s_;pz=-py*s_+pz*c;py=yy;}
    const r=B[6],qx=Math.abs(px)-(B[3]-r),qy=Math.abs(py)-(B[4]-r),qz=Math.abs(pz)-(B[5]-r);
    return Math.hypot(Math.max(qx,0),Math.max(qy,0),Math.max(qz,0))+Math.min(Math.max(qx,qy,qz),0)-r;};
  const TH=.011,G=.3*9.8/3600;   // gentle gravity: enough to drape it, not enough to stretch the knit
  for(let step=0;step<100;step++){
    for(let n=0;n<N;n++){if(pin[n])continue;const k=n*3;for(let c=0;c<3;c++){const v=(P[k+c]-Q[k+c])*.96;Q[k+c]=P[k+c];P[k+c]+=v;}P[k+1]-=G;}
    for(let it=0;it<14;it++){
      for(let c=0;c<CA.length;c++){const a=CA[c]*3,b=CB[c]*3,dx=P[b]-P[a],dy=P[b+1]-P[a+1],dz=P[b+2]-P[a+2],d=Math.hypot(dx,dy,dz)||1e-6;
        const pa=pin[CA[c]],pb=pin[CB[c]];if(pa&&pb)continue;const f=(d-CL[c])/d*CK[c]*(pa||pb?1:.5);
        if(!pa){P[a]+=dx*f;P[a+1]+=dy*f;P[a+2]+=dz*f;}if(!pb){P[b]-=dx*f;P[b+1]-=dy*f;P[b+2]-=dz*f;}}
      for(let n=0;n<N;n++){if(pin[n])continue;const k=n*3;let hit=false;
        for(const B of BOX){const d=sdf(P[k],P[k+1],P[k+2],B);if(d<TH){const e=.002;
          let gx=sdf(P[k]+e,P[k+1],P[k+2],B)-sdf(P[k]-e,P[k+1],P[k+2],B),gy=sdf(P[k],P[k+1]+e,P[k+2],B)-sdf(P[k],P[k+1]-e,P[k+2],B),gz=sdf(P[k],P[k+1],P[k+2]+e,B)-sdf(P[k],P[k+1],P[k+2]-e,B);
          const gl=Math.hypot(gx,gy,gz)||1;P[k]+=gx/gl*(TH-d);P[k+1]+=gy/gl*(TH-d);P[k+2]+=gz/gl*(TH-d);hit=true;}}
        if(P[k+1]<.006){P[k+1]=.006;hit=true;}
        if(hit)for(let c=0;c<3;c++)Q[k+c]=P[k+c]-(P[k+c]-Q[k+c])*.15;}}}   // friction: resting on the cushion it barely slides
  for(let n=0;n<pos.length;n++)pos[n]=P[n];}
 </throw-sim> */
 const THROW_BAKE={"mn":[-0.22685649991035461,0.006000000052154064,-0.47760215401649475],"sc":[0.499341756105423,0.8366678180173039,0.3811679780483246],"d":"AADNdbX2uAnNdf32AhPNdUz3WxzNdYj3tiXNdb339C7Ndfn3TTjNdTP4i0HNdYD49UrNddn4xFTNdSL5Sl7NdWT5hGfNdZv56XDNdcT5MnrNdQH6a4PNdUf6tIzNdYf65ZXNddH6aJ/NdRn7F6nNdWX7V7LNddD7krvNdUj8+8TNddH8N87NdXr9eNfNdRv+vODNdbn+CerNdWP/u/PNdf//XADNderoAArNdT3pQxPNdZXpohzNddrp8yXNdRvqOC/NdV7qlDjNdaDqzkHNdfnqS0vNdV7rHFXNdbHrjV7Ndf/rzmfNdTvsNHHNdWzsdHrNdbTst4PNdQXtAY3NdVHtPZbNdabt3Z/NdfTtiqnNdUvuxbLNdcDuEbzNdT7vdMXNddPvqs7NdYzw8tfNdTXxMOHNdd/xiurNdZbyS/TNdTvzuQDNdR/bRwrNdXzbiBPNdd7b6RzNdS7cMibNdXncgC/NdcDc3DjNdQndFULNdXDdqEvNdeLddFXNdUXe1F7NdZ3eHWjNddnef3HNdRDfuXrNdWXfBoTNdcPfTo3NdR7gmZbNdX3gUqDNdc7g9KnNdS3hLLPNdarhgrzNdS7i2sXNdc7iEc/NdZ/jYNjNdVDkmuHNdQblCOvNdcvl0vTMdXvmEQHNdV3NjArNdcHN0xPNdSzONR3NdYjOdSbNdd3Oyi/NdSjPIjnNdXfPY0LNdenPD0zNdWjQzVXNdd7QGV/NdUDRaWjNdXnRx3HNdbPRA3vNdRLSWYTNdYHSmo3NdfHS9pbNdVbTvqDNdazTUqrNdRXUj7PNdZfU7rzNdRnVMMbNdcDVbc/NdbnWxNjNdW7XA+LNdSzYi+vNdQHZVvXLdcLZcAHadfPAyQrrdajBERTRdRHCcR3NdVTCuibTdZbCGzARdg3DXzkidpvDoELedQDEZ0zNdT/EFVbNdWPET1/NdazEpmjNdQvFA3LPdXbFT3vndd/FsoQJdjLG5Y3kdZrGS5fNdT7HI6HNderHnarjda7I3LPTdTzJUr3NdYPJiMbNdfPJv8/NdWzLENnNdVXMU+LNdQ7N+OvNdZjNw/XJde/NsQHqeae2BAtsekO4TRTreeS3jB1geVy3zCa+eUm4KTC6emO6tzkNe5u7LEMteo66kEyQeF24HVaCd2+3jl9Xd6O34mjMd4G4HHJFeG+5ansYeIW59ITfd3a5fo7Ad+m5/JdieHy7V6HIeYe+uqp2epfAI7QLelbAib0beSK/B8dteHO+MtDTdzy/Udm5dou/iOLidTDAR+zNddrA//VzdkzBxAHNdVi0CwvNdU60ZxTNdUi0uR3hdUO0+SbSdYa0UzDNdbO0hDnNdXm08ULNdUi0vUzedUS0P1bNdUy0hl/NdU60+mjNdXK0WHLNdY+0snvNdca0C4XNdQy1N47NdWC1wZfNdb61gqHNddC1xarNdbG16rPNdYu1Dr3NdRe1DMbNdUi0A9K1fPm3a9qGerW18uI4eGm0ZeyfdjK08/XKdUm0oAHAeTC/3wqeeTW/MBSGeV6/cR1ZecK/xSYleSzAMTD6eGHAajnieD/A5ELdeArAp0yueGfAEFZ7eIvAVl9TeLTAuGg+eN3A/nEtePbAXnseeC/BvIQTeHbBEo4LeNnB05cfeBnCkKFbeKPB4qpdeITBQLRneD7BqL1TeOvAs8a/eNq+ts+Rd1/AyNiFdsPBD+IGdty/j+v5dXG8FfXMdTS7ngHKgOzD3QqhgCTEKhRwfzPEax1If1vEyyYOf9LELzDTfkzFZjmofnrF9kKcflHFs0yKfuDECFZffq3ESl8ufgDFl2gFfoDF1HHofcHFPXvffbvFk4TYfcLF7I3EfVfGvJe1fV3HdqGjfRnI0aqRfTfIQLSQfQjIqb18fcLH9MY/fZXHVtDGfBHHedk/fGXFpOLHe5fCTOyGe4zAwPVKe6m/uAGVhnW++Qpiho2+RBQmhn++fx3whZS+7ibWhee+UzDDhVu/kTmYhbS/NUNPha+/30zshFG/HVaWhCO/XV99hKS/n2h2hFrA3XFKhJnASnsPhJHAjYTeg3XA6I3xg0rBspcyhHXCUKFphHbDqKpnhNvDH7RGhMnDhL0ShHjD6sbeg/LCPdBfg2nBVdnLgpy/wuJEgvO9c+y+gV68yfVFgRu7vAGyivOzAwuJiii0TxRiili0lh04ipO0Ficbiuq0cTABil+1tDnkieK1ZEPBiTm2AU2ViW62PFZsicG2gF9XiVi3sWhSiTe473EGiRm4WnvViEW4k4StiEy4+42eiNm4wpebiGy5OqGUiP25eap8iEC60rNViDG6Eb0liPq5Zcbjh2K5sM9th/e32tjyhm22c+KThii1MOxHhjK0gvX7hXezxQFakM6tEAsukAquVhQBkDyuqB3Tj3euMyetj7quhzCGjxGv2zljj5GvlUNMjySwG00yj8awUlYUj1yxmF8EjyeyymjPjiuyG3Kxjgezcnu4jvK0fYRCjvCy+o0djjyzu5fqjRWzGaGyjQizVKp8jfayobNIjc2y17wKjYSyMsbHjPOxgs9/jDuxw9g0jImweOL3i++vLOzBi46vdvWGi0yvxwGVlpyrFQthlqyrVhQslr2rtx32lc+rRifIleerjzCXlQus9jlrlU+stENMlbqsJk0qlUCtYVYHlbatpl/zlIuu3Wi1lEuuIHKylGuwgHujlNuxcIQelCSvAo7pk0Cvt5eok+2uBKFlk8OuRKolk4uujLPnklKux7ykkgmuMcZnkrWtfc8rknitztjvkV6tkuK7kTmtMeyGkSKtdPVNkRCtywHbnPKpGAujnAGqVxRnnBGqyR0tnCGqVif6my+qlzDDmz+qEDqSm1CqykNqm3KqKk0/m7SqaFYYmwyrrF/4mpqr6Gi/moCrJHK/mjOug3uamgqvb4QUmiGsEY7UmSOstpePmeur96BHmdGrPaoDmaGrf7PAmH+rxLx8mF2rOMZCmFerfM8EmE+r3tjHl1irqOKTl2CrMOxcl2urcPUil3irzwElo0ioGgvnolioWhSkomqo3h1nonqoZCcuoomoojDzoZmoLTrAoaeo20OTobWoKk1iocmobFY4oe6oq18PoTmp7mjYoECpLHLToCmsgHudoISseIQZoKSpJY7Tn6WptZeJn5qp7qA7n5CpN6r0nn6pdLOtnoGpx7xnno+pPcYqnp2pe8/ona2p8Nipnb2pueJyncupKuw2ndupa/X6nOqp1AFyqZ2mGQstqa+mYBTjqMOm9R2iqNSmcSdkqOWmsDAkqPWmSjrwpwOn50PApxCnK02Npx+nb1Zgpy+np18xp0Gn9Wj7plSnNXLvplCqeHuopieqi4QppounO47dpaOnspeNpbmn6KA7pcKnMarwpNGnarOhpOSnzLxXpPenQMYUpAmoes/NoxuoA9mNoy2oxeJSozyoIewSo02oZPXUol2o2AHCr/GkFwt1rwalaxQkrxulDR7dri6leyeZrkClwjBXrlGlZToirl+l7kPurW2lLE26rXulclaOrYelo19crZSl/2glraKlQHITrZOoa3u3rMKnpYRCrN6lUI7wq/Wlr5eYqw6m46BBqyOmKKruqjmmYbOYqk+m07xJqmSmQMYBqneme8+1qYumFtlzqZ2myuI0qa2mFuzwqL+mXfWwqNCm2wEWtkSjFQvAtVujehRntXOjJB4ZtYejhCfPtJuj1jCLtK2jfjpUtLuj80MdtMqjME3ps9ijdFa+s+OjpF+Ls/GjD2lUs/+jUXI7s9CmY3vMslmlv4RgskCkX44HslekqJensXGk3qBJsYqkHarusKKkXLOQsLuk3Lw8sNGkP8btr+akgM+er/ukKtlbrw2lyuIYrx6lC+zSrjGlVfWPrkOl3gFwvJahFQsNvLChjRSqu8uhOh5Vu+GhjicGu/ah7jDBugiilDqJuhei90NOuieiNk0bujSieFbwuUCiq1+/uU2iJGmJuVuiY3JoufykZXvquB2j14SBuKGiaI4huLqioJe6t9Wi2KBVt/CiEarvtgujWbOJtiaj5Lwvtj6jPMbatVSjiM+JtWqjO9lFtXyjxuL+tI+jAOy1tKKjTPVvtLSj4QHQwuafGAtdwgWgpRTtwSKgTx6QwTugmSc8wVGgCDH4wGOgpjq+wHKg+UOAwIOgPU1OwJCgfFYkwJugt1/3v6egO2nEv7WgcXKbvxqjb3sRvxmh74SmvgChbI49vhyhmZfQvTmh0aBkvVahA6ryvHShW7ODvJGh7LwivKuhOMbIu8OhlM92u9ihStkwu+uhveLmuv6h9uucuhKiQPVTuiWi6gE5yTSeIwuwyFiexBQwyHyeZB7Ix5eeqCdyx6yeIzExx72esjr1xs2e+kO0xt+eRU2BxuyegFZaxvaeyF81xgCfUGkHxgyfe3LTxSehgXtBxUefB4XOxF+fbY5dxH2fk5fqw5yfyaB1w7qf9qn3wtyfYLN9wvyf8rwUwhigNca1wTGgos9kwUagVNkewVmgsuLRwG2g7OuFwIGgMvU5wJagAgKsz3+cQQsFz6uc7xRzzuqceh4AzhWdvCeozQidPTFszRedtzovzSid+UPozDqdSk2yzEmdhlaQzFGd3l95zFidZGlTzGKdgHISzBafmHt4y5ydH4X4yr6dcI5/yt6dkpcJyv2dwaCLyR6e7an9yESeabN2yGee9rwFyIWeNcaix5+ess9Ux7SeV9kOx8eeo+K+xtye4OtxxvCeIfUhxgWfPAIr1seahgtd1f2aMhW51Gucox4/1GidyCfd02ObTDGq03CbsDpt04Gb70Mc05abSE3f0qabjFbE0q2b+l/F0q2bdWmt0rObgnJb0uKcr3u00fWbNYUg0Rycdo6i0D6cmJcu0F2cvaCnz4Cc6qkFz6ucdrNvztOc+bzxzfScN8aOzQ6dwc9GzSGdVNkBzTSdkeKuzEqd0etfzF6dDfUNzHSdsgK73AqZAgy021CZeRX92oyc5h582iyeyCcY2luaUDHs2ciZmDqy2diZ2UNS2fGZOU0C2QaakFbx2AuaGGAW2QGagmkZ2QCagHKy2J6aw3vy106aSIVD132ahY7D1p6aqpdZ1rqawaDK1eCa+akP1RKbi7Nl1D+b/Lzb03CbPMZ4036bzc85046bRtn50p+beeKh0rebvOtO0s2b9PT90eKbegNA41CX7Az+4aaXixa74PuX4R624LWd8CdJ4PuaNDEp4CKYfjoF4CuYvUOC306YEE0d33mYe1YR32yYKWBw31OYiWmg30aYf3Ij32eY0Hs13qaYVoVa3eCYoI7f3ACZz5eP3BaZ3aD82z2ZHKoV23qZx7Nd2rOZCr3K2dCbOMZg2e2ZzM8v2fqZKNn52AmaV+KW2COanus72Dua0vTw10+aYAM67SuP8gxq7eGOKxa67iiRUR/77jSSUSi67WKRZTFq7FeQiTrx6/iQk0Nc7P6S4kwg5dyaH1YO5diYv1+Y5XeWWGkh5jCWn3Kf5XOWDHxi5PmWbIVJ406XqY7e4mqX85fG4nGXHqE14peXkKoU4eSX47NE4BebI72x35ScF8ZK3/2YvM8p32WY99gI326YIuKQ3o6Ydusj3quYsPTs3bmYrwIU8haFbQwL8i+FCRb98WOFNB/N8dyFdSiT8XiGrTFB8UuHxjrm8CqI8kOO8PaIFk0l8N6JX1aM7x2L41/I7pWMLmkb7sSNfnLG7VCOEHzH7U+Ob4W77WGOnI5m7eiO1Zfy7JaPH6Gw7PWPrKrY7AmQ0LNF7uuSA72v7oGUacYc5U2bZs/15MCWuNgQ5bWW7+Fy5POWLevb4yaXdvTd4yWXhwJF9XV4Xwww9fF4/hUd9Vx5OB8B9fV5kSje9Kt60DGv9Jl78Tp19Kh8MUQ39Lp9Vk3q8/Z+oVaI822ADWAX8/iBIGmu8k2DUHJp8h+E2XtK8nyELoUl8uaEVY7p8Y+Fcpej8UyGpKBt8dmGPapZ8Q6HybMv8XWH4ryK8f+IHcaJ8AKJeM/+7zSKpNiA7zaL5eE178mLFOvo7lmMUfRk7kaNlAKX9oNqdQyR9kVrAhaM9tdrRB+F9n5spyh89j1t4DFu9jpuCjta9mRvQ0RB9qRwX00g9gxyulb29ZFzJmDG9Rh1K2mU9X52WHJs9YZ3xXtP9Tl4/YQw9e94Jo4M9bt5R5fk9I96h6C/9El7NKqk9Mp7vrOB9G987bxN9Fh9RsYN9Gl+jc+786t/qthq89eA6+Eo872BGuvl8p6CcvSQ8qmDvgIq93lcnAwS92JdERa39vNdWh+z9pteuyi+9lRf6THD9lFgFzvL9oNhRETe9txiXk3b9lBkz1aZ9rRlOWCe9iNnOWmf9oZoanKb9qlpvnuW9phq5ISP9oVrE46G9mpsNZd79llthKBu9jxuPKpi9vVut7NS9sxv57w89tpwS8Yg9gVyjs/99VJzrNjX9Zd05uGx9bR1EeuI9dB2g/Rb9fN3CAMw+J9O0gyZ+OtPKRb891VQcx+b99BQzSiF93RR8TGW93JSHzvN97xTPEQW+D9VYE3s96hW41Zk9+RXRmAe9zFZSWki94taf3JK98FbwHtq99tc4IRu9+pdEY4L98heNZcL981fjqBz9+tgSKp998hhqLM396di27zu9rRjR8bY9uVkgs++9ilmpNi99nRn1+G49q1oBOuc9uNpkPST9hBrdgOo+Q9BCQ2s+tNCWBZR+mxDkR9v+W9D1ijL+LND+DHM+KREHztF+RtGL0Su+cpHYk0u+Q9J7FZO+B5KRmDd91RLVGnu96pMlHI6+PFNxHt9+DVP54Sa+GhQF47x90BRQZcB+GBSoKC/+LhTTqoN+c1UlrO/+L5Vz7xJ+MVWPMb/9+lXcc/p9yxZmdgE+H1axeEU+M9b9+rV9wtdkvRU9w5euAO4+wQ0Hw0h/RM2jhYz/Qk35R9b/Ak31iis+js2/DFa+u82Ezsg+6c4HkSI+3Q6XU2d+og75FZr+XI8OGDe+JU9WWn8+Og+oHJl+URA0XvP+ahB9IQN+gNDII4n+d9DWJdL+R5Fu6BP+qZGTKrz+vxHgLO9+hNJwLwj+h1KKsao+TRLYM+D+WtMj9iu+bxNteHI+SBP8eph+V5Qk/SU+EZRswNk/aYmCg2//qsoZxaz/qEp3h/N/TUp3ijh/PEoGzIX/BwpAztK/VUrC0ST/S8tPU0o/BcuwVan+t0uFWAR+vovUmk/+kExn3LL+q8yzHtM+1U0J4UD/MM1NI6I+qI2dJfY+hE42qAn/L45RKoi/U47YbMj/bE8r7x5/N49EsbH++g+UM+K+wZAjti9+z1BqeHW+7BCA+tj+wVEp/Rx+t9EhAOV80cjyAwl8voiDRYL8qghUR+p8ssfliij/ggc2jE7/5EdHzv//ygfY0Ss/2EgqE3+/SYh7FYH/NEhMWAn+9sidWmm+1skuXJ//Pkl/nuG/FEnQoWu+10oh44V+38py5fH+xArEKGK/f0sVKoG/9MumbMe/zAw3bwJ/igxIsYJ/ScyZs8N/X0zq9it/Qg17+Gq/Vw2NOtT/D43ePRa+uk3iwLE7rAc3Quu7xwZjBWy8K4WLB/p8TYVqCgU8hMXzDE08vkatToU8sEerkOr8sUhGU0+9JsgtlZ89RkhWmDu9WUh6GmZ9VkfdHP49D0d+Xz+9AsexYNA9MMp+47V96ceTpiy+CogV6GY+pohI6oF/DkjLbPe+8skb7yj+g8m3cXj+RcnI89a+gooa9gK+9cofuGZ+nEqE+mU94AusfFC9eMx2wNw6FMctQxV6ekX6RVa6lwVOB9l67sUMyhS7DMXjDHH7IsZvDoi7ekb30PI7Z4dS02b7toelVZT7/wfvV+479IgDGnL7+EhVnLi76QiKHzo7x0jbYXX78YgXY6I8GIj0pdc8DglJaFi7yQoK6qO7tsqWbO57lors7xh77UqEcaG76IqS8+/7gIrM9jZ7ZAp5uI1+Uoe8Op59moiEPPN8/klZwTD4tUbLg2p418YMRaY5DkWQx+H5akVVShh5pcWoDH85mEYqTp45/Aaw0MF6BAdQk0K6GoefFa46Akfil8j6WgfxWhO6dsfEXJ66VIgbXvD6XYgrIRB6jAgoI3G6h4hEZf96p8hsaDh6swi2KnO6kUk8LIu6wwkHLym60YjLcUF7L4ibc5h7LIhCte768wdU+Bp7N4dp+gj7Xsk5PEI7rQnqgT73KUbgg0u3bEYdhYX3rkWcB8D3/MViCjT39AVzTFw4OEWoTrt4NMZrUN54YYcLE0I4uUdX1aO4gweaV/74jEem2hI404ewnGV424eA3vq45QeL4RY5MkeMI3d5BEfsZZE5U4fQKDO5AgfdakF5SgfpLJh5V8f4bvD5Z8fCMUZ5tofTs5q5s4fO9f15rUcbuCY56Udvuk76AYhG/MU6YIi5QSO1sQbuQ1X1ygZsBYq2CsXoh8O2RYWuSjr2QkV+zGl2mcVqTof298YtEOI2yAcJk3p2wMeQlZe3IgdR19y3FYdaWjK3JsceHEa3WMdr3qF3b0d0oML3qYd6IyT3pcdfZb23pAdDaBI340dNqmm344ddbIF4JIdtrtm4Jkd5cTO4KUdMM4z4bYdVdey4XcdquA84u4dVOrU4iMet/M740keBwXb0BMc8g2Q0cgZ4RZO0qYX0h+P0iAW5Chw0yMUIzIw1JATqTqZ1MsXqkMA1bIbDE1d1egdGFbY1dwcLV9O1oYcPWjB1iAbRnES1x8cdnpx1wodjIP/16AdtYyh2KQdWZYt2XMd3J+r2VAdDqkd2v0cSbLh2YgchbtW2mQcxcTC2u4cFs4i2/YdR9ei2xEeu+Au3BEecerC3OodxvNx3cAdFAVaygkdHA4Ny6MaGBfAyyUY/R+rzOIVICm3zUoTVTKgzqYRkjr8zvsWpUMtzz8b9ExLz6Md6VW+zzAcC19S0LcbEWhP0LYZJ3Ga0KYaR3r70DUcSYOo0XAdi4xd0mcdPpbo0i8dsJ9s0wEd3qjo01YcKrJY1IsbYrvW1CAbr8RX1csb7s3I1cIdJtdI1n4eu+Cz1skec+oY15weuvOj1wYe0wV4xsUjiw6DxhwfUhe2xmAafCCfx3wXvSkJydcUujIFyvkPkzq/yQcVhkOryFEa0UylyF4drlUeyVYb017Wyd0a4GdzykcYI3GWykMZJnrSymMbGYOgyxsdeIySzBYdKpZUzQIdlJ8AzuUc0ah5zu4bGbLizrUaO7vGzqoZlMRXzyIaps29z1Ed4NZB0N4ejeCp0I8fO+oL0UsfcPOG0SoeewRLvC8Zow3/vAsXvRaevawURh9TvZgPjSc0vOMJ9C89u64FEEClx6UKK0Ujxa0TR0xtw54bbFWzwyUbm16mxN4aWGdkxU8XyXATxb4XKHqgxFwa44KmxcAcgoxQxvkcLZYKxxodfp/Ox0YdwqhGyNMbBLKyyPoZK7tRyU8Yq8QVyigYRM2Tyk0dktYUyzkfWuBEy2Mg+elqywMgFvPLy04eswQUtgAe1g3Wtikc8haQt0saPSA0uGsYhim4uJAVOTJouYwSqjsqujsPiUQcu+kUa038u+4YulaavDsZvV8GvUgWsmisvVUTp3GMvmQWUXnZvrMdzoSgwAEYb4zZwUYg8JUkw90iYp/bw1wir6jlw1gf+rHww8kbXLuNxBUZ0cS/xXIWes0MxiYai9YvxT0c9N8oxU8gjulTxRohl/KgxV0ehQSFr0setA1VsJQczBYhsSsaRiDRsaEYuilwsgMXzzIcs7sU5TvIs7QQJEWatNcTrk1RtTkY01bxtawY6V+CtiIX1Wg3t9QUJXL/t4cV+nrRuJUY5oN/uW0csI2OuRMdT5YkuTsXXp9RuckUeqgVugcUjLGMulISNbrquUYOxMJDuAcKntDlxTAOtdjHwwQTUOCGwYwZb+hDwCcg2/F/wEUgbgTvqMUepg3XqTwduha1qkUaSiByq6kYwSkZrDoXvjLDrHoUDzxsrX8Rd0UmrlITC07Lrk4XG1dsr60XEGAOsAYW+WjGsPATIHKKsWcUvnpRsl0XTYP7stUby4xjs0IfTpb1s4QedJ+ytK8duah2tfoc/LEqttcbXLuxtsgZcMQkt9wWpc1ut/oSy9VBuGkadt+AuSwd9eiNupIe5PHrumcadQRTokYfsQ1Zo/sdsRZSpEIaXCAcpccY0SnIpbQX1DJtpsAUOzwNp8URskW4p7YSV05SqFQWXlfwqKkWPGCVqQcVG2lMqvUSNHIPqyYTxHrcqx0WBYOVrJUbjowxrXseCpbereYeO5+irkcegKhmr4gdw7EdsIIcO7u5sJQb2sRMsbEahM2IsS0VJ9eBsnwWc+B3s4kaFOlbtHUfRfJVtbofqwSxm80f5w3ZnLoesRb2ne8ZdSDRnu0Y6il+n2kY/DIZoFQVXzysoOIR00VOoSUSkU7koUMVlFd8oo0VaGAbowkUSWnJo/4RU3KPpAISznpqpScV4YI6pjwbYIz8phMewZXCp5ke8p6PqAUeOqhYqY4dhbERqp8cD7uvqrIbnsROqyscn83Fq1IYa9eCrDMX3+BlrUgafulIruEes/JBr+wfJQUMlVMgWQ5TljEfvxailzkZhiCVmJMY+Sk3mREZNDPMmUUWdzxLmhQS20XmmrMRuU5/myEUu1cSnFMUlGCgnAcTf2k9nSYRc3IGnh0R1Hr1nngU1oLln9caPozLoMcdhJWnoSoesp5+op4d9qdPo6odU7EOpE0d6LqqpPYbacRSpe0cxM3opZkakdeDphsYM+FYpwYa3Ok4qHoeD/MrqSAg6gVnjsggJw/DjyQfGxdMkS4YdyCfks4UsSn+kogXYzN9k1QXgTzsk5USxkV/lHgRxk4klfwS0Ve0lfoSvGAnlvcRuGmnlnQQkHJyl4oQ23p9mAsU6oKVmWsaMIyhmo4dX5WQm9cdf55wnLYcuadKnXkdHrEUnoAevLqvngcdN8Rbnzod0c37nykcpdeFoDYZW+FLoQcaJOoqohgeU/MXozIg3AYEiDAhMBBjiVke0Bcti0UWOiDjjBsQsymvjbMQzTJEjfYVdDyDjZYTkEUPjoQRqU7QjtsRyldpj5QR4WCwj8wQ82kCkNgPr3LRkFAQ83r9kdwTJYNOk/EZP4yClGwdW5V+lecdVp5ilqMbiKdKl8Yc3rAZmEIfkLrMmCsfCsRymZIexc0ImkEdqteFmmIaXeE+mz8aTeoenNEdffMFnScgxgcLe9IhrRGJe7kg0RlCe64Y9CDgemUPPirQe3kMVDPMfTQOizyDh/YVWEW+h8sRYE6qiL4QdVdZiVUQvmBdiYAPIGpJiSQP4nITikYQQ3tti8sTooMNjYQZa4xzjrEdfpVwj3geOZ5GkBIbR6dGkaIcvLAmks4dTrrYkgwf0MOJk+gfv80dlMIendeClIMbP+EulZ4aU+oUlrUdj/P4lgEgSgd7dJ4hPxETdd4ixhpidekdHiJMdRsVbCt3dg8TpjSAeHEVDj42eu8Uekaqe60QVE/TfFcOOVgEfoENLmFvf0kNMmrHgL4NhnOqg/4PKHwOhfsTV4QWhzoafoyviBcgrZWNicAfeJ41iuQbg6dsi1sZtbAKjRgXFbpbjekZUcPLjcAccs0ljuUegdd6jr4cCOEXjxgbO+oOkMsdifPwkL0fAQf8bQ0h9hCYbkUjGhsubxYhMiN8b48ZiizVcIEYKjZrcn0YFj/hc9IUFEdOdXgP4U+JdhMNwFjCdxAMwmEJebwLwmo1ejsMjHMKezUOqnxRexISS4UTe1oYXI0Ce/Mek5acexkgyJ9JfB4eXamgfHAd5LDkh7IQWLpIiXgQvsOPiaMTxczNiA8a49ZwiIocp+D4iAIcCuoJivgdfvPsilofzQaJZ08g6xApaHEiQRvQaIEiPCSaaZ4dqS3Paq8bOTckbAkZhz+VbY0Thkf9bkgOL1A/cKIL/Fh3cW0KBWKlchIK22q4c3cKdnOKdGMMnnz1dK8PRIX7dKsVEo0MdXsc7JWVdbEfJZ85dmYeZKi1dmgbJLIWdyMZ1Lo1dwUTc8SXeAAUas0Ne58Y2dYSfd8bXuBpfkUb7ul5hCUhafMXhRcfnwYfYZcf+hDOYc8gVRt0YrEh4iRoY1kfRy6SZAEcjzfgZcAXpz9TZ9YRyEexaO0MWFD0aQ4KKVkna70IPGJFbGUIAGtObacIlHMebsIK1Hylbp4NloXkbv8SII0LbxsafJWFbzUfp55BcG0gGajScGAeZLEZcfIZ/brQcWAY68Pec/Mb5c2TdQIetdcNdwYdJOFveBkcleqweZkdA/TzesUedAa7Wt0e+BB5WxofRBswXJwf3SQsXcAdWi5YXk4afzepX5cVqz8VYfIP6EdrYloLclCrY2wIV1nXZBkHdmLrZc8GKmvwZvEGw3PBZ0wJEn1caOcL9oXKaG0QnI0WaSIXfJV+aW4dVp4xaish8af6arghd7F9a3YeyrrGbDYff8RAbkogrs6jbwofNtgTcQ8ct+Ftct8bE+u3c/0dlvQAdZ0eSgZdVP4d5hAnVXYdHRvxVVsdtyT1Vo4bQy4lWAUYVjd4WTkToD/aWvgN9kcoXKkJiVBkXdEGi1mJXpMFrWKWX10FU2ubYHIF/HNuYe4HTX0YYnoKQIarYjUOKo4fYykU6JWNY7Eabp4qZM8f7KfuZNsiprHfZQwjHrsGZ30iEMVSaDkhGc+yaVceq9gaa4QbNuJybPQbl+vCbRgeNfUPb2IeIAYETs8cyBDYTrsb5Rq2TwQbhyTBUDIZHS72UY8VJDdIU9IQiz+hVPIL+kfnVfQHo1AdV04FxFk8WDQE4GJHWRcEeGtMWjgEO3QkW6kGh33aWzQJdYaIXFUMm44eXYARaZafXdEX0p43XmMdMqjwXk4h0bHjXwgjYbsSYcYiacViYqcgfM/BY9MdHNkmZVMbreJ9ZjAcHuzSZz0e2PUiaRMe8AWzRy4bmxCSSKoZoBp+SZwYUSSOSsUW7i3HSw4T7DYaTXAOcD9qTu0J+0eoT0sGwlDYUO8D/1nyUQUDC2P8UgQDm2sBVEsDfnTfVIkFvn2hVQQInoZkVrcK9I4VVyYP35aqVyMVOZ9BWAIbh6j6WD0f/LHtWZkhnbsfW+Yh1sVwXFAg5M/SXXMdjNk1XzQbIeOMYIgcqezkYWMef/Y4Y7kdtAVrQQkZWBBYQh0XUBpKQxoWGCRcRFEUty2aRY4QsDbsRhYMUj8zSPQH/EdqScAE6FCUSr4CO1qqSwwCMGO2TCECvGu8TawCv3SfTp0E8n1tT+4GwYZAUEwJOI8HURYNT5exUZ4SpJ9IUr4Y16gAU2MdLLL5Uwwg5LstVbcgQ8Z+VsYfSNDkV+sc/9lHWRkblOOfWu8cOe36W4MeKPdRXWQdaQUvO1oW/g8qPCcU9BkbPXUT2SMtPs4Rdi1wPwgOcza+QMsJNT/9QRYGAUgsQ2UDFVFSRMQBdVplRU4BT2N1Rm4B3Wt7R1MC+nRiSO8DHH48Sf8F3YYeSg4IbI/2SkcLs5eyS1MQG6BOTH4WJ6kETZMbYLIDTpYeNbw8T3YfrMaNUO0erND5UUscdNpcU/4aB+S0VEcdzu0RVpUe1PdsVyEdCwUANTITlA8DNgIRjRnyNpsQkCMDOCYPKC1KOWgLPDaROp8HHj/GO2UEDUjvPFECR1EQPgEBrFokP8kAaWM3QOgA/Ws+QS8CLXUpQoADO34PQ0YF8Yb8QwcHk4/jRK8JCZitRUYOlKBRRlcUfKkLR7EZnbIOSBQdkrxJSTYeFMefSukdEtEPTJkb5tp0TdQafeTLTnAdaO4rUJIehfiKUfgcowTYLssPIA/eL80NGxnWMGgNOyPhMUAMziwrM50IETZgNLwFED+ONfkCIkiyNp8BflHRN3UA3FrmOH4AgGP9OY0AHmwFOzICVXX1O0YDS37kPMgE94bbPUsGrI/OPlgIVpilP28MBqFRQFMS0KkTQcwX5rIbQnEb+rxYQ+ocf8eyRMMcetEoRsUaWNuPR3Ya+eTkSE0dCe9GSnEePPmrS+wcPgSwKGgMrA67KZQKrBi+KhkK1yLNKwsJiSwGLSAG9TUrLkoECz9TL/cBPEh3MFgBtVGUMSQAAlusMmMAkmPHM1wAPWzRNFUCcnXENToDUH69NncE8Ia8N+cFs4+3OFsHmZiZOdUKdKFQOm0QIKobO/UVPLMqPLEZa71nPYEb7MfHPnYb5dFDQMEZzNutQb8Ze+UAQ8wcsO9jRCse9fnQRfYc5gOCIkUJRw6RI68HVxiaJEUHiCKxJR8GZSzSJqgE2TX0JzIDCz8XKYUBWUg+KmYB6VFbKxcAHVt3LGoAoWOULVkAWWyfLpkCg3WYL14DS36ZMEIE3oaeMcoFqo+fMssGz5iKM4cJ2aFONKQOa6okNS0UnbM7Nt4X4716N/MZW8jgOP8ZU9JgOoUYRNzOO64YCeYgPekbXfCEPrcdrvr3PwMdoANKHKIG/A1aHXUFIRhoHjsFYSJ8H38ERyyYIPoDvzW7IYICCT/fIrUBdUgHJJ0BGFIlJVcALVtGJnkAr2NkJ4QAc2xxKPcCinVwKbgDPX54KiMExIaEK8kFmI+JLKoG+Jh4LY0IL6JLLgQNsaouL3gSBrRPMPwVYL6QMTYYysj8MlUYw9KANBgXwNzyNWYXpeZGN7MaEvGnOBMdY/sgOvYcagMIFrEEwg0bF+4D/RcrGPQDQyJAGcwDJixeGpEDqzWCG10CBT+qHFACkEjUHc0BQVL0Hv4AMlsZIG0At2M4IeAAimxGIlkDh3VMI0UEKH5aJDAErIZrJbYFh49zJtwGFZlmJ+QHdKJIKIkL8qo5Kc8QdLRlKgwU3b6rKzsWOMkeLWkWONOjLoIVQ90ZMPUVUudwMTgZzfHNMjQcFPxNNLEcOgPHD+cCjw3ZENsC2xftEQUDIiICE2EDAywkFCwDkzVMFWkC/j53FpsCr0ijF/QBZVLIGN4BLFvvGWwAtmMRG2oBn2wfHJ8DfHUsHc8EDH4/HoMEmYZWH4sFgI9fIBsHLplTIX8HqqJIIiEKN6tFIxsP5bR8JBoSW7/OJfwTpslGJzUUsNPJKMgTzt1CKmEUEuihK3MXkfL5LBEbxPx/LgocCgOICcIAXA2lCqkAuRe/C9wA+CHWDHIB2iv1DZ4BczUaD8EB9D5HEBYCykh2EQYCeFKdEkACH1vJE6EAt2PsFNgBrWz6FbsDbnUNFwUF730pGBAFhoZDGXQFho9LGjUHR5lCG14Hz6JJHMkIhKtXHT0NW7WVHhkQ1b/0H6ERFMpwIfgRKtTwIgQSYt5sJMsS5+jWJXMVXfMqJ6gZef22KP8a1wJ8A/oEJQ1wBD0Dixd0BcUByCGQBrgAsCu7ByEAVDXrCAAA8D4jCkgA5EhRC74AdlJ6DK4BEFulDbEAvmPJDuoBumzaD2kDYnXzEJcE1H0UEmUFcYYzE3kFnY85FO8GaZkyFX0H36JKFqMH06tuFz0L1rW1GNQNTcAaGlcPg8qcG60PpdQXHVkQ+96VHl4RvukHILMTN/RhIQoYKP7tImYauwIHAKIQAw1CAKoNYhehALsKliE/AS0IgCscAlEGJjUOA84E3j4RBGgD6kglBVkCYVJKBo4B/Fp8BwgB1GOjCDgB0WzCCRcCY3XkCgoDx30JDCQEaYYmDfMEw48vDsUFkpkqD6kG6KJKELMGJ6yOEdwIUrboEukKwcBUFFMM9crOFUMNJ9VIFzsOm9+/GA8QkOoyGnISH/WdG0QW6/4qHToZxQIAAHQeDQ0BAH0bURchAI0YYCEAAKwVRSsAADAT5TQEAMkQsz4tACcOwkicAL4LDVJDAYgJnloWAp8Hk2PnAj4Gl2zKA2YFLXXTBO4EoX3vBd4EXYYOBygF4I8YCK0FrZkaCR0G8aJDCnEGaqyhC94GvrYcDcQHK8GZDsgIZssOEAsKstV+EbULXuDxEgUOeuteFCcRDfbQFdoUm/9jF7AYEgPPAK8rIQ0dAtonDxexAzwjViHYAiEh/CrtAKwgtjRYAHcemD6KANQbg0hDAGkZhlEBAM8W/1kAAEQU7WIAABES1msKAAkQbHR3AFcO93wgASIN5IXvAX4MkY/IAk4MVZmoAwAMkKKdBAYLWqzDBSMKurZKB/MKHcHFCOULQ8tFCloNitXCCx0PXeA2DUURruuaDuoTZfYDEO4W//+aEWAazgGuBPI1dQzfBMwz4hYBBf8wJCG9BGYuASvVAx8s4zRdAtEqZz5JBFkmkkiTA7gkI1HaAaAjWFmZALAhJGIAAGwf22oAAEodS3MAAHcbz3sAABca24QAABcZs44xAG8YVZifAIEXgaEIAboVOatiAg4Vh7X3A9IVh7+/BQ0Xick7B2cY1tOPCNkZ1t65CX4bUOqnCj8dK/VqC44ePv+ADJ0gnwJwBFY5EA0MBpY3QhYAALo4hyBcAd05dyocA7Q5BzT1BDQ3Nz7jBc4zlkgPBl0xwFEFBY8vpFnAAkguS2EAAJcszmkAAAoqIXIAABwoj3oAADgnwoMAAG0mjo0AAMElBZcRANwk15+nAdciOKjmBAUgmbLHBAoiFrxuB6QiRcaLCGUk8tAYCVomc9wfCT0oOeiiCFopIvMZCCspZv2zB90nxgE2AMUuKgw5AAMyhRZVAKk1gSAFAnY4eiq2A+A5sDT6BCs6Vj6JAPY6k0fuAnY9dVBXBCA9A1qcA0Y8k2AAADs65GgAAJE333AAADk1OHkAAOMzdYIAAB0zrow6AKcyjZX2AaMwmZu5Bf8o4qRoByUrHa9SB5wtO7nLBo8vgMP1BfsvSM4GBZsv79nxAzcukeXyAqorNPBrAs0oWvojAtwl+wEAAPUcagwAAGkgmxYAAPQjoSAAAE8nJSoMAJ4uCzQAAN8xOz4AAGE1r0cAAMw46E9zAJk8B1gFAglA6GBzADg/imf3BLA+rG+fAxZAYXdYAaZAfYAxAgw/r4g9BJo7pZBcBhY6AJmSBxg1u6GoBJw1m6vDAh00oLV2AYIx3b+fADIuj8oBABgqKNYAAN0lmOEAAMohF+wAAHAeRvYAADcbVwIAACkP1QwAAK0SLRcBADYWUyEAALAZLysAAGcdODUAAHQhZD8BANsluEgAAAoqUVEBAFAvtVfWA/Yy619pBUA3QGhcBSU7rG8iA50+mnexAPxAbIEAABlBqoLoB7szu4uOB8ouLJPYA8EuRpzSAEQui6YAAKIqrrAAAMYmEbsAAPsiK8YAAOwe79EAAGYaVN0AADoWxucAAOYSCfIAALAPuQIAAGABRA0AAPMEtBcAAIYI+iEAAA0MBywAANIPVDYAAOwTiUAAAFUYnkkAAJkcKFIAAHcgaFniAuojpmC1BVwnaWhYBPcqG22JAFgvznZuAHYzJYCPAvM0vIdDBYc6uo/YBzw565ebBek16Z/MAZEzp6EAAFwfyKsAAHUbVLYAAJkXssEAAGATpM0AAMEOA9kAAKcKdeMAAGEHx+0AACwE"};// </throw-bake>
 {const B=THROW_BAKE,b=atob(B.d),u8=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u8[i]=b.charCodeAt(i);const u16=new Uint16Array(u8.buffer);
  if(u16.length===pos.length)for(let n=0;n<pos.length;n++)pos[n]=B.mn[n%3]+u16[n]/65535*B.sc[n%3];}
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();
 add(geo,mt,0,0,0,acG,{act:aA});
 // the fringe: little tassels along the hem
 const fm=new THREE.MeshToonMaterial({color:0xB8714F,gradientMap:gradMap}),fg=new THREE.CylinderGeometry(.004,.002,.045,3).translate(0,-.022,0);
 for(let i=0;i<=NU;i++){const k=(NV*(NU+1)+i)*3;add(fg,fm,pos[k],pos[k+1],pos[k+2],acG,{act:aA,ray:false,rx:(i%3-1)*.15,rz:(i%2-.5)*.2,cast:false});}}
const lampAct={type:'lamp',label:'落地燈'};
add(new THREE.CylinderGeometry(.15,.17,.025,32),M.metal,-4.55,.012,-3.05,scene,{act:lampAct});
add(new THREE.CylinderGeometry(.012,.012,1.45,10),M.metal,-4.55,.73,-3.05,scene,{act:lampAct});
const shadeMat=new THREE.MeshToonMaterial({color:0xF6EBD6,map:fabricTex,gradientMap:gradMap,side:THREE.DoubleSide,emissive:0xffd29a,emissiveIntensity:0,fog:false});
add(new THREE.CylinderGeometry(.14,.22,.26,32,1,true),shadeMat,-4.55,1.5,-3.05,scene,{act:lampAct,cast:false});
const lampLight=new THREE.PointLight(0xffcf96,0,3.8,2);   // a floor lamp lights its own corner, not the whole wall
lampLight.position.set(-4.55,1.45,-3.05);scene.add(lampLight);
// the lamp's glow on the two corner walls: a soft pool around the shade, light fanning up from its open top and down from its rim
// (the clay shading flattens a point light's falloff, so the gradient is painted on)
const lampGlowMat=new THREE.ShaderMaterial({uniforms:{uA:{value:0},uL:{value:new THREE.Vector3(-4.55,1.5,-3.05)}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  polygonOffset:true,polygonOffsetFactor:-2,
  vertexShader:`varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader:`uniform float uA;uniform vec3 uL;varying vec3 vW;void main(){vec3 d=vW-uL;float h2=d.x*d.x+d.z*d.z;
    float pool=exp(-h2/.42-d.y*d.y/.55);                       // soft pool around the shade, continuous across the corner
    float up=exp(-h2/.6-pow(max(d.y-.1,0.),2.)/1.4)*smoothstep(-.05,.25,d.y)*.45;   // a gentle wash up toward the ceiling
    float dn=exp(-h2/.7-pow(min(d.y+.1,0.),2.)/.9)*smoothstep(.05,-.25,d.y)*.3;
    float a=uA*(pool*.8+up+dn);gl_FragColor=vec4(vec3(1.,.84,.62)*a,1.);}`});
add(new THREE.PlaneGeometry(2.0,3.0),lampGlowMat,-4.915,1.53,-2.415,scene,{ry:Math.PI/2,cast:false,receive:false,ray:false});   // west wall, from the corner outward
add(new THREE.PlaneGeometry(.915,3.0),lampGlowMat,-4.4575,1.53,-3.415,scene,{cast:false,receive:false,ray:false});              // north wall, corner to the balcony door

/* ---------- rugs, and a little round table with a mug beside the armchair ---------- */
// a flat rug with a soft rounded edge; uv spans the rug once, so the woven border sits around its rim
function rugGeo(shape,W,D,t=.012){const g=new THREE.ExtrudeGeometry(shape,{depth:t,bevelEnabled:true,bevelThickness:.004,bevelSize:.012,bevelSegments:3,curveSegments:48});
  g.rotateX(-Math.PI/2);const P=g.attributes.position,uv=g.attributes.uv;for(let i=0;i<P.count;i++)uv.setXY(i,P.getX(i)/W+.5,-P.getZ(i)/D+.5);uv.needsUpdate=true;g.computeVertexNormals();return g;}
function rugPaint(draw){const t=ctex(512,512,(g,w,h)=>{draw(g,w,h);const R=rng(77),id=g.getImageData(0,0,w,h),d=id.data;   // woven grain
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,n=(R()-.5)*16+((x+y)%4<2?4:-4);d[i]+=n;d[i+1]+=n;d[i+2]+=n*.9;}g.putImageData(id,0,0);});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;return t;}
// under the fire table: an oval wool rug, oatmeal with a terracotta and sand border
(function fireRug(){const W=2.3,D=2.9,sh=new THREE.Shape();sh.absellipse(0,0,W/2,D/2,0,Math.PI*2,false,0);
  const tex=rugPaint((g,w,h)=>{g.fillStyle='#E9DCC6';g.fillRect(0,0,w,h);const ring=(r,c,lw)=>{g.strokeStyle=c;g.lineWidth=lw;g.beginPath();g.ellipse(w/2,h/2,w/2*r,h/2*r,0,0,Math.PI*2);g.stroke();};
    ring(.93,'#C98F6C',16);ring(.86,'#DCC4A2',6);ring(.82,'#C98F6C',3);
    for(let i=0;i<10;i++){const a=i/10*Math.PI*2;g.fillStyle='rgba(201,143,108,.55)';g.beginPath();g.ellipse(w/2+Math.cos(a)*w*.34,h/2+Math.sin(a)*h*.34,7,7,0,0,Math.PI*2);g.fill();}});
  add(rugGeo(sh,W,D),mat(0xffffff,1,{map:tex}),3.0,.001,.3,scene,{cast:false,act:{type:'rug',label:'地毯'}});})();
// under the armchair: a round rug, cream with a soft olive edge
const acRot=acG.rotation.y,acLocal=(lx,lz)=>({x:acG.position.x+lx*Math.cos(acRot)+lz*Math.sin(acRot),z:acG.position.z-lx*Math.sin(acRot)+lz*Math.cos(acRot)});
(function chairRug(){const R=1.23,sh=new THREE.Shape();sh.absarc(0,0,R,0,Math.PI*2,false);
  const tex=rugPaint((g,w,h)=>{g.fillStyle='#F1E8D8';g.fillRect(0,0,w,h);const ring=(r,c,lw)=>{g.strokeStyle=c;g.lineWidth=lw;g.beginPath();g.arc(w/2,h/2,w/2*r,0,Math.PI*2);g.stroke();};
    ring(.92,'#A9B49A',18);ring(.83,'#D9C6A6',5);ring(.4,'#E4D6BE',40);});
  const c=acLocal(0,.12);add(rugGeo(sh,2*R,2*R),mat(0xffffff,1,{map:tex}),c.x,.001,c.z,scene,{cast:false,act:{type:'rug',label:'地毯'}});})();
// copper arc floor lamp: to the armchair's right, behind the little round table; its arm leans out over the seat
const RL={on:null,light:null};
(function readingLamp(){const p=acLocal(-.74,-.44),c=acLocal(0,.05),ang=Math.atan2(c.x-p.x,c.z-p.z);
  const g=new THREE.Group();g.position.set(p.x,0,p.z);g.rotation.y=ang;scene.add(g);   // local +z points toward the chair
  const act={type:'rlamp',label:'銅色立燈'},cu=M.metal,cuD=mat(0xA88E6E,.5);   /* same finish as the corner floor lamp's stand, joints a shade deeper */
  const put=(geo,m,x,y,z,o={})=>{const r=add(geo,m,x,y,z,o.parent||g,Object.assign({act},o));r.userData.noInk=true;return r;};
  put(new THREE.CylinderGeometry(.13,.145,.03,40),cu,0,.015,0);put(new THREE.CylinderGeometry(.05,.07,.012,24),cuD,0,.036,0);
  const PH=1.32;put(new THREE.CylinderGeometry(.0085,.0085,PH,14),cu,0,PH/2+.03,0);
  put(new THREE.CylinderGeometry(.013,.013,.03,14),cuD,0,.06,0);
  put(new THREE.SphereGeometry(.018,16,12),cuD,0,PH+.03,0);                                   // the pivot knob
  // the boom: a long arm tilted up toward the chair, a short counterweight end behind
  const arm=new THREE.Group();arm.position.set(0,PH+.03,0);arm.rotation.x=-.32;g.add(arm);    // tips the front end upward
  const fw=.82,bk=.22;put(new THREE.CylinderGeometry(.0075,.0075,fw+bk,12),cu,0,0,(fw-bk)/2,{parent:arm,rx:Math.PI/2});
  put(new THREE.CylinderGeometry(.011,.011,.03,12),cuD,0,0,-bk,{parent:arm,rx:Math.PI/2});
  put(new THREE.CylinderGeometry(.01,.01,.03,12),cuD,0,0,fw-.07,{parent:arm,rx:Math.PI/2});
  // the shade hangs from the arm's tip, opening downward and a little forward; a small wire hook loops over it
  const sh=new THREE.Group();sh.position.set(0,0,fw);sh.rotation.x=.32-.35;arm.add(sh);
  put(new THREE.CylinderGeometry(.018,.022,.04,18),cuD,0,-.02,0,{parent:sh});
  put(new THREE.LatheGeometry([[.022,0],[.04,-.02],[.075,-.07],[.105,-.13],[.11,-.135]].map(v=>new THREE.Vector2(v[0],v[1])),36),mat(0xBFA685,.5,{side:THREE.DoubleSide}),0,-.03,0,{parent:sh});
  const inner=put(new THREE.CircleGeometry(.09,30),new THREE.MeshBasicMaterial({color:0xFFE2B8,toneMapped:false,fog:false}),0,-.142,0,{parent:sh,rx:Math.PI/2,cast:false});RL.inner=inner;
  const hook=new THREE.CatmullRomCurve3([new THREE.Vector3(0,.004,-.075),new THREE.Vector3(0,.05,-.07),new THREE.Vector3(0,.075,-.025),new THREE.Vector3(0,.045,.004),new THREE.Vector3(0,.002,0)]);   // the cord leaves the arm and drops into the top of the shade
  put(new THREE.TubeGeometry(hook,16,.0022,6,false),cuD,0,0,0,{parent:sh,cast:false});
  RL.light=new THREE.PointLight(0xffcf96,0,3.2,2);RL.light.position.set(0,-.16,0);sh.add(RL.light);
  (window.PENDING_SOLIDS=window.PENDING_SOLIDS||[]).push([p.x-.17,p.x+.17,p.z-.17,p.z+.17]);})();
// beside the armchair, on the room side: a small round table with a mug of tea
const acTable=acLocal(-.66,.12);
(function sideRound(){const g=new THREE.Group();g.position.set(acTable.x,0,acTable.z);scene.add(g);
  const act={type:'mugtable',label:'小圓桌'},mAct={type:'mug',label:'馬克杯'};
  add(new THREE.CylinderGeometry(.2,.2,.026,40),M.oak,0,.52,0,g,{act});
  add(new THREE.CylinderGeometry(.022,.026,.5,16),M.oak,0,.26,0,g,{act});
  add(new THREE.CylinderGeometry(.14,.15,.02,32),M.oak,0,.01,0,g,{act});
  const mugM=mat(0xEFE6D8,.6,{side:THREE.DoubleSide}),y0=.533;
  add(new THREE.CylinderGeometry(.04,.037,.09,28,1,true),mugM,.04,y0+.045,-.02,g,{act:mAct});          // open-topped wall
  add(new THREE.CircleGeometry(.037,28),mugM,.04,y0+.001,-.02,g,{rx:-Math.PI/2,act:mAct,cast:false});
  add(new THREE.CircleGeometry(.0385,28),mat(0x8A5E3E,.3),.04,y0+.078,-.02,g,{rx:-Math.PI/2,act:mAct,cast:false});   // tea, a little below the rim
  add(new THREE.TorusGeometry(.024,.0065,8,18,Math.PI),mugM,.04+.041,y0+.045,-.02,g,{rz:-Math.PI/2,act:mAct});      // handle
  // beside the mug: a little cream saucer with two madeleines and two canelés
  {const sAct={type:'sweets',label:'點心碟'},d=new THREE.Group();d.position.set(-.07,y0,.065);d.rotation.y=.5;g.add(d);
   const plate=mat(0xF4EEE4,.6);
   add(new THREE.CylinderGeometry(.094,.074,.01,48),plate,0,.005,0,d,{act:sAct});
   add(new THREE.TorusGeometry(.09,.0045,8,56),plate,0,.0105,0,d,{rx:Math.PI/2,act:sAct});   // the raised rim
   // a grid of rows×cols points (cols wrap round when `wrap`) → an indexed BufferGeometry with vertex colours
   const gridGeo=(rows,cols,wrap,fn)=>{const P=[],C=[],I=[];
     for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){const [x,y,z,r,g2,b2]=fn(i/rows,j/cols);P.push(x,y,z);C.push(r,g2,b2);}
     for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){const a=i*(cols+1)+j,b=a+1,c=a+cols+1,e=c+1;I.push(a,c,b,b,c,e);}
     const g2=new THREE.BufferGeometry();g2.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g2.setAttribute('color',new THREE.Float32BufferAttribute(C,3));
     g2.setIndex(I);g2.computeVertexNormals();return g2;};
   const sweetM=mat(0xffffff,.8,{vertexColors:true,side:THREE.DoubleSide});
   // madeleine (about 7 × 4.6 cm), shell side up: a long oval shell, widest two-thirds of the way along; eleven ridges run its length,
   // fanning gently from a hinge just beyond the narrow end; a soft hump in the middle; golden, browner in the grooves and round the edge.
   // The last two rows are a short wall down to the saucer, so the edge is closed.
   const MAD_N=11,MAD_L=.07,MAD_W=.046,madGeo=gridGeo(30,80,false,(t,u)=>{
     const wall=t>.94,s0=Math.min(1,t/.94),                         // s0: from the middle of the shell (0) out to its edge (1)
       a=(u-.5)*2*Math.PI;                                           // round the outline
     const cz=Math.cos(a),sz=Math.sin(a),sAlong=.5+.5*cz;            // 0 at the narrow end, 1 at the wide end
     const half=MAD_W/2*(.66+.34*Math.pow(sAlong,.7));               // rounded at both ends, the narrow end about two-thirds as wide
     const hz0=-MAD_L/2-.012,ang0=Math.atan2(sz*half,cz*MAD_L/2-hz0)/.62,rid0=.5+.5*Math.cos(ang0*MAD_N*Math.PI);
     const scal=1+.045*rid0*Math.max(0,cz);                         // the wide end is scalloped where each ridge reaches the edge
     const x=sz*half*s0*scal,z=(cz*MAD_L/2)*s0*scal;
     const hz=-MAD_L/2-.012,ang=Math.atan2(x,z-hz)/.62,ridge=.5+.5*Math.cos(ang*MAD_N*Math.PI);   // ridges fan from the hinge
     const dome=Math.sqrt(Math.max(0,1-s0*s0)),h=wall?0:Math.max(.003,.015*dome)-(1-ridge)*.0034*Math.min(1,s0*2.5)*(1-.5*s0*s0);
     const edge=Math.max(0,(s0-.7)/.3),g0=.96-.14*edge-(1-ridge)*.15*Math.min(1,s0*2.5);
     return [x,h,z,g0,.69*g0-.08*edge,.37*g0-.1*edge];});
   // canelé (about 4.5 cm across, 4.5 cm tall): ten rounded flutes all the way up, a crusty raised rim round the top, the middle dipped;
   // nearly black-brown on top where it caramelised against the mould, dark mahogany on the sides
   const CAN_R=.0225,CAN_H=.042,FL=10,prof=[[.95,0],[1,.004],[1,.03],[.97,.038],[.93,CAN_H],[.86,CAN_H+.0025],[.76,CAN_H+.0015],[.6,CAN_H-.003],[.3,CAN_H-.0045],[0,CAN_H-.004]];
   const canGeo=gridGeo(prof.length-1,96,true,(t,u)=>{
     const k=t*(prof.length-1),i0=Math.min(prof.length-2,Math.floor(k)),f=k-i0,[r0,y0]=prof[i0],[r1,y1]=prof[i0+1],r=r0+(r1-r0)*f,y=y0+(y1-y0)*f;
     const a=u*Math.PI*2,fl=Math.pow(Math.abs(Math.cos(a*FL/2)),.6),onSide=y<CAN_H-.004&&r>.9,flute=1-.13*(1-fl)*(r>.7?1:0);
     const R=CAN_R*r*flute,top=y>CAN_H-.006,rim=top&&r>.7;
     const c=rim?[.2,.08,.04]:top?[.28,.12,.05]:[.36+.12*fl,.15+.06*fl,.06+.02*fl];   // flute crests catch a little light
     return [Math.cos(a)*R,y,Math.sin(a)*R,...c];});
   [[-.04,.012,.25],[.012,.052,-.55]].forEach(([x,z,ry])=>add(madGeo,sweetM,x,.0105,z,d,{ry,act:sAct}));
   [[.042,-.012],[.004,-.05]].forEach(([x,z])=>add(canGeo,sweetM,x,.0105,z,d,{act:sAct}));}
})();

/* ---------- wall exhibits: paintings, medals, posters. Everyone can look closely; the owner can retitle, move, or put them away ---------- */
const EXHIBITS={
  cougar:{kind:'攝影紀錄',img:'assets/exhibits/cougar.jpg',W:.62,H:.6,
    def:{kind:'攝影紀錄',title:'曾經到訪的美洲獅',desc:'某個午後，光從窗邊斜斜照進來。一隻美洲獅來過這裡，在牆角窩著睡了一會兒，然後安靜地離開。\n留下的只有這幅畫，提醒我：有些來訪，不需要被留住。',hidden:false,mode:'lean',along:-2.13,height:1.45}}};
// a moving picture for the white wall: the owner's clip, cropped top and bottom to 9:16, playing silently on a loop
EXHIBITS.lightvid={kind:'影像',img:'assets/exhibits/lightvid.jpg',video:'assets/exhibits/lightvid.mp4',W:.54,H:.96,
  def:{kind:'影像',title:'一束光',desc:'一道光在柔和的色彩裡慢慢綻開，又安靜地散去。',hidden:false,mode:'hang',along:.65,height:1.5}};
// the owner's record photo, framed and hung to the left of 「一束光」
EXHIBITS.recordwall={kind:'攝影紀錄',img:'assets/exhibits/recordwall.jpg',W:.573,H:.4,
  def:{kind:'攝影紀錄',title:'紀錄牆',desc:'一面掛滿證書與獎牌的牆，每一個框都是一段走過的路。',hidden:false,mode:'hang',along:1.41,height:1.55}};
const exGlowMats=[];   // video exhibits: unlit, so their brightness is set by hand to follow the room's light
function exVideoURL(E){return E.video;}
const EX_WALL_X=-4.92,EX_Z_MIN=-2.83,EX_Z_MAX=2.86;   // along the west wall, clear of the floor lamp and the corner cabinet
const exState={},exObj={},exSolid={};
Object.keys(EXHIBITS).forEach(id=>exState[id]=Object.assign({},EXHIBITS[id].def));
function buildExhibit(id){const E=EXHIBITS[id],g=new THREE.Group();g.rotation.order='YXZ';g.rotation.y=Math.PI/2;scene.add(g);
  const act={type:'exhibit',id,label:(exState[id].kind||E.kind)+'・'+exState[id].title},fw=.035,fd=.028,OW=E.W+2*fw,OH=E.H+2*fw;
  if((exState[id].kind||E.kind)==='明信片'){buildPostcard(id,g,act);return;}   // postcards: no frame, just taped to the wall
  const frameM=mat(0xD9B98E,.8,{map:woodTex});
  add(rbox(OW,fw,fd,.008),frameM,0,fw/2,0,g,{act});add(rbox(OW,fw,fd,.008),frameM,0,OH-fw/2,0,g,{act});
  add(rbox(fw,OH,fd,.008),frameM,-OW/2+fw/2,OH/2,0,g,{act});add(rbox(fw,OH,fd,.008),frameM,OW/2-fw/2,OH/2,0,g,{act});
  add(new THREE.BoxGeometry(OW-.01,OH-.01,.006),mat(0xC9B79C),0,OH/2,-fd/2+.003,g,{act});   // backing board
  let tex,picM;const st0=exState[id]||{},still=!!E.video&&st0.wall==='cover';   // a clip can hang as a still cover, played only when opened
  if(E.video&&!still){const el=document.createElement('video');el.muted=true;el.loop=true;el.playsInline=true;el.setAttribute('playsinline','');el.src=exVideoURL(E);el.play().catch(()=>{});E._el=el;
    ['pointerdown','touchend','keydown'].forEach(ev=>addEventListener(ev,()=>{if(el.paused)el.play().catch(()=>{});},{passive:true}));   // phones may wait for a first touch
    tex=new THREE.VideoTexture(el);tex.colorSpace=THREE.SRGBColorSpace;picM=new THREE.MeshBasicMaterial({map:tex,toneMapped:false,fog:false});exGlowMats.push(picM);}   // a touch brighter than the clip itself, so it glows clear through the paper texture
  else{picM=mat(0xD8CBB4,1);tex=new THREE.TextureLoader().load(st0.cover||E.img,t=>{picM.map=t;picM.color.set(0xffffff);picM.needsUpdate=true;});tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=renderer.capabilities.getMaxAnisotropy();}   // warm paper until the picture has arrived, never black
  add(new THREE.PlaneGeometry(E.W,E.H),picM,0,OH/2,.002,g,{act,cast:false});
  exObj[id]={g,act,OW,OH,key:exKey(id)};}
// a postcard taped flat to the wall: the card (white paper edge) and four strips of washi tape across its corners
let tapeAlpha=null;
function buildPostcard(id,g,act){const E=EXHIBITS[id],W=E.W,H=E.H,z=-.0125;
  if(!tapeAlpha){const c=document.createElement('canvas');c.width=256;c.height=64;const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,256,64);x.fillStyle='#fff';x.beginPath();x.moveTo(6,0);   // torn ends
    for(let y=0;y<=64;y+=4)x.lineTo(4+Math.random()*7,y);for(let y=64;y>=0;y-=4)x.lineTo(250-Math.random()*7,y);x.closePath();x.fill();tapeAlpha=new THREE.CanvasTexture(c);}
  add(new THREE.BoxGeometry(W*1.004,H*1.004,.0016),mat(0xF3EEE4,.9),0,H/2,z,g,{act});   // the card
  const pcM=mat(0xEFE9DD,1,{polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});const tex=new THREE.TextureLoader().load(E.img,t=>{pcM.map=t;pcM.color.set(0xffffff);pcM.needsUpdate=true;});tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=renderer.capabilities.getMaxAnisotropy();
  add(new THREE.PlaneGeometry(W,H),pcM,0,H/2,z+.0014,g,{act,cast:false});   // clear of the card's face, or the two flicker
  const tm=new THREE.MeshStandardMaterial({color:0xE8DCC2,roughness:.85,transparent:true,opacity:.82,alphaMap:tapeAlpha,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
  const tl=Math.min(W,H)*.26,tw=tl*.3;
  for(const[sx,sy,r]of[[-1,1,.75],[1,1,-.75],[-1,-1,-.75],[1,-1,.75]]){const m=add(new THREE.PlaneGeometry(tl,tw),tm,sx*W/2,H/2+sy*H/2,z+.0024,g,{act,cast:false});m.rotation.z=r+(Math.random()-.5)*.12;m.renderOrder=3;}
  exObj[id]={g,act,OW:W,OH:H,postcard:true,key:exKey(id)};}
const exKey=id=>{const E=EXHIBITS[id],st=exState[id]||{};return (E.video&&st.wall==='cover'?'c':'p')+'|'+(st.cover||'')+'|'+((st.kind||E.kind)==='明信片'?'pc':'fr');};   // the category only matters when it turns a frame into a taped postcard or back   // what the frame was built to show
function rebuildExhibit(id){const o=exObj[id],E=EXHIBITS[id];   // the owner switched a clip between playing and a still cover, or changed its cover
  if(o){o.g.traverse(m=>{const i=targets.indexOf(m);if(i>=0)targets.splice(i,1);if(m.material){const k=exGlowMats.indexOf(m.material);if(k>=0)exGlowMats.splice(k,1);}});scene.remove(o.g);}
  if(E._el){E._el.pause();E._el.removeAttribute('src');E._el.load();E._el=null;}
  buildExhibit(id);}
function placeExhibit(id){const o=exObj[id],st=exState[id];if(!o)return;const E=EXHIBITS[id];
  const sc=st.scale>0?st.scale:1;o.g.scale.setScalar(sc);const half=o.OW*sc/2;st.along=clamp(st.along,EX_Z_MIN+half,EX_Z_MAX-half);st.height=clamp(st.height,.75,2.2);
  o.act.label=(st.kind||E.kind)+'・'+st.title;
  if(st.mode==='hang'||o.postcard){o.g.rotation.x=0;o.g.position.set(EX_WALL_X+.018,st.height-o.OH*sc/2,st.along);}   /* a postcard is always taped up, never leaned */
  else{o.g.rotation.x=-Math.asin(Math.min(.9,.12/(o.OH*sc)));o.g.position.set(EX_WALL_X+.145,0,st.along);}
  o.g.traverse(m=>m.layers.set(st.hidden?1:0));   // put away: neither drawn nor clickable
  const k=exSolid[id];if(k!=null&&typeof solids!=='undefined')solids[k]=(!st.hidden&&st.mode!=='hang')?[EX_WALL_X,EX_WALL_X+.23,st.along-half-.02,st.along+half+.02]:[99,99,99,99];}
Object.keys(EXHIBITS).forEach(id=>{buildExhibit(id);placeExhibit(id);});
// exhibits the owner added from the admin page: their picture (and clip) live in media/, they get a frame built on the spot
function addCustomExhibit(id,s){if(EXHIBITS[id]||!s||!s.custom||!s.img)return;const kind=s.kind||(s.video?'影像':'攝影紀錄');
  EXHIBITS[id]={kind,img:s.img,video:s.video||null,W:clamp(+s.W||.6,.05,3),H:clamp(+s.H||.6,.05,3),
    def:{kind,title:s.title||'',desc:s.desc||'',hidden:false,mode:'hang',along:0,height:1.5}};
  exState[id]=Object.assign({},EXHIBITS[id].def,s);buildExhibit(id);   // built straight away with the owner's choices (still cover or playing)
  if(typeof solids!=='undefined')exSolid[id]=solids.push([99,99,99,99])-1;}
function applyExhibits(d){const items=(d&&d.items)||{};Object.keys(items).forEach(id=>addCustomExhibit(id,items[id]));Object.keys(EXHIBITS).forEach(id=>{exState[id]=Object.assign({},EXHIBITS[id].def,items[id]||{});if(exObj[id]&&exObj[id].key!==exKey(id))rebuildExhibit(id);placeExhibit(id);});
  if(!modal.hidden&&card.querySelector('#exView'))openExhibit(card.querySelector('#exView').dataset.id,true);}
// the enlarged view: the picture on one side, its title and story on the other; the owner gets the tools beneath
let exDucked=false,exVid=null;
const EX_SPACES={'ex-1119212736':'FreedomSpace','ex-1124235003':'GrasslandSpace'};   // wall works you can walk into (自由: into the glass bottle)
function openExhibit(id,keep){const E=EXHIBITS[id],st=exState[id];if(!E)return;
  openModal(`<div id="exView" data-id="${id}" class="exhibit"><div class="pic">${E.video?`<video src="${exVideoURL(E)}" poster="${st.cover||E.img}" autoplay loop muted playsinline></video>`:`<img alt="" src="${E.img}">`}</div>
    <div class="txt"><div class="eyebrow" id="exK"></div><h2 id="exT"></h2><p id="exD" style="white-space:pre-line"></p>${EX_SPACES[id]?'<p style="margin-top:14px"><button class="btn" type="button" id="exEnter">進入作品</button><span style="font-size:12.5px;opacity:.7;margin-left:10px">建議戴耳機</span></p>':''}<div id="exOwner"></div></div></div>`,{wide:true});
  {const b=card.querySelector('#exEnter');if(b)b.addEventListener('click',()=>enterSpace(EX_SPACES[id]));}
  {const im=card.querySelector('#exView img');if(im)im.alt=st.title;}
  {const v=card.querySelector('#exView video');if(v&&soundOn){   // opened up close, a clip plays with its own sound (the one on the wall stays silent); the room's sounds step back meanwhile
    if(IOS&&AC){const g=AC.createGain();g.gain.value=VOL_CLIP;g.connect(AC.destination);shadowFor(v).out=g;exVid=v;v.muted=true;v.play().catch(()=>{});}   // iPhone: its volume cannot be set, so a decoded copy of its sound plays at the same level
    else{v.muted=false;v.volume=VOL_CLIP;v.play().catch(()=>{v.muted=true;v.play().catch(()=>{});});}
    exDucked=true;if(AC&&au.master){au.master.gain.cancelScheduledValues(AC.currentTime);au.master.gain.setTargetAtTime(.1,AC.currentTime,.25);}}}
  card.querySelector('#exK').textContent=st.kind||E.kind;card.querySelector('#exT').textContent=st.title;card.querySelector('#exD').textContent=st.desc;}

/* ---------- sunset lamp on the corner of the recommended-books cabinet: three frosted acrylic panels fading from pale orange
   through red to black, with a glowing bulb inside that slowly sinks like the sun and rises again ---------- */
const SL={x:-4.6,y:.8,z:3.3,W:.125,H:.38,on:true,b:(typeof S.sunB==='number'?S.sunB:.62)};
const slAct={type:'sunlamp',label:'夕陽燈'};
const slMat=new THREE.ShaderMaterial({transparent:true,side:THREE.DoubleSide,depthWrite:false,
  uniforms:{uB:{value:.62},uOn:{value:1},uX:{value:.5}},
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`uniform float uB,uOn,uX;varying vec2 vUv;
  void main(){float y=vUv.y;
    vec3 g=mix(vec3(.006,.004,.004),vec3(.78,.13,.06),smoothstep(.12,.55,y));g=mix(g,vec3(.99,.62,.24),smoothstep(.5,1.,y));   // near-black - red - pale orange
    float d=length(vec2((vUv.x-uX)*.55,(y-uB)*1.45));
    float core=exp(-d*d/.0045),halo=exp(-d*d/.05);
    float pale=smoothstep(.015,.25,dot(g,vec3(.3,.59,.11)));   // light passes easily through the pale orange, almost not at all through the black
    vec3 col=g*(.35+.4*uOn)+g*halo*2.2*pale*uOn+mix(g,vec3(1.,.93,.8),.7)*core*2.*pale*uOn;
    gl_FragColor=vec4(col,mix(.98,.9,smoothstep(.1,.4,y)));   // the black band is nearly opaque
    #include <colorspace_fragment>
  }`});
(function sunsetLamp(){const g=new THREE.Group();g.position.set(SL.x,SL.y,SL.z);g.rotation.y=Math.PI*.75;scene.add(g);   // one edge points into the corner, a flat face looks into the room
  const S=SL.W,H=SL.H,R=S/Math.sqrt(3),metal=mat(0xB9B6B0,.35);
  // three acrylic panels standing as a triangular prism; the bulb travels up and down its middle
  for(let k=0;k<3;k++){const ang=k*2*Math.PI/3;const r=R/2;   // apothem
    const m=add(new THREE.PlaneGeometry(S,H),slMat,Math.sin(ang)*r,H/2+.008,Math.cos(ang)*r,g,{act:slAct,cast:false});m.rotation.y=ang;m.renderOrder=2;}
  // the metal stand sits at the back edge, in the corner: a slim foot, an upright rod and a small cap holding the panels
  const back=-R;   // the prism's rear vertex
  add(new THREE.BoxGeometry(.05,.008,.035),metal,0,.004,back-.006,g,{act:slAct});
  add(new THREE.CylinderGeometry(.0045,.0045,H+.02,12),metal,0,(H+.02)/2,back-.012,g,{act:slAct});
  add(new THREE.BoxGeometry(.03,.012,.02),metal,0,H+.006,back-.006,g,{act:slAct,cast:false});
  add(new THREE.BoxGeometry(.03,.012,.02),metal,0,.014,back-.006,g,{act:slAct,cast:false});
  // the height knob: a small block that slides on the rod, with a short arm and a round grip sticking out to the side where you can reach it
  const kAct={type:'sunknob',label:'夕陽燈・燈泡高度旋鈕'},kn=new THREE.Group();kn.position.set(0,0,back-.012);g.add(kn);
  add(new THREE.BoxGeometry(.016,.018,.016),metal,0,0,0,kn,{act:kAct});
  add(new THREE.CylinderGeometry(.003,.003,.026,8),metal,0,0,-.018,kn,{rx:Math.PI/2,act:kAct});
  add(new THREE.CylinderGeometry(.012,.012,.013,20),mat(0x3A3029,.5),0,0,-.034,kn,{rx:Math.PI/2,act:kAct});   // the grip points into the corner
  SL.knob=kn;
  // the lamp's glow, cast only upward and outward from the cabinet top (a spot aimed straight up with a soft edge at the horizon):
  // the compartments below stay dark, and the walls get a smooth gradient instead of a hard shadow edge
  SL.light=new THREE.SpotLight(0xff8a4a,0,1.8,Math.PI/2,.55,2);g.add(SL.light);SL.light.position.set(0,.012,0);
  const slT=new THREE.Object3D();slT.position.set(0,1,0);g.add(slT);SL.light.target=slT;SL.light.castShadow=false;
  SL.g=g;})();
// the bulb sits wherever the knob was set; it glides there rather than jumping
function sunLampTick(dt){if(!SL.g)return;const cur=slMat.uniforms.uB.value,b=cur+(SL.b-cur)*Math.min(1,dt*4);
  slMat.uniforms.uB.value=b;const on=SL.on?1:0;slMat.uniforms.uOn.value+=(on-slMat.uniforms.uOn.value)*Math.min(1,dt*3);
  const warm=.35+.65*Math.min(1,b/.5);   // lower in the panel it reads redder and dimmer
  SL.light.intensity=slMat.uniforms.uOn.value*.85*warm;SL.light.color.setRGB(1,.4+.25*b,.2+.15*b);
  if(SL.knob)SL.knob.position.y=.03+b*(SL.H-.05);}
function openSunKnob(){
  openModal(`<div class="eyebrow">入口旁・推薦書櫃上</div><h2>夕陽燈</h2><p>轉動背後的旋鈕，讓燈泡在壓克力裡上下移動。往下沉，就是日落。</p>
    <div class="field"><label for="slH">燈泡高度・<span id="slV"></span></label><input type="range" id="slH" min="0" max="100" step="1"></div>
    <div class="row"><button class="btn" type="button" id="slOn"></button></div>`);
  const r=card.querySelector('#slH'),v=card.querySelector('#slV'),b=card.querySelector('#slOn');
  const show=()=>{v.textContent=r.value<15?'沉到底':r.value<45?'日落時分':r.value<75?'傍晚':'高掛';b.textContent=SL.on?'關燈':'開燈';};
  r.value=Math.round((SL.b-.1)/.75*100);show();
  r.oninput=()=>{SL.b=.1+r.value/100*.75;S.sunB=SL.b;save();show();};
  b.onclick=()=>{SL.on=!SL.on;show();};}

/* ---------- the guestbook's hard cover: green book-cloth, mottled dye, a fine weave, stray fibres, edges worn pale, gold-blocked title.
   Painted once; the notebook on the cabinet and the opened notebook share it. ---------- */
// cloth-bound hardback covers: the guestbook (green), the mood notebook (dark red), and the dream books (by the dream's tone)
const NB_CACHE={};
const NB_GREEN={key:'gb',base:'#4D5C49',lt:'150,170,130',dk:'20,30,20',fib:'200,210,180',fibDk:'10,15,10',title:'留 言 筆 記 本',sub:'內 在 房 間'};
function notebookCover(plain,o){o=o||NB_GREEN;const ck=o.key+(plain?':back':':front');if(NB_CACHE[ck])return NB_CACHE[ck];
  const w=600,h=834,c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d'),R=rng(4242);
  g.fillStyle=o.base;g.fillRect(0,0,w,h);
  for(let i=0;i<90;i++){const x=R()*w,y=R()*h,r=40+R()*160,gr=g.createRadialGradient(x,y,0,x,y,r),lt=R()<.5;
    gr.addColorStop(0,lt?`rgba(${o.lt},${.05+R()*.06})`:`rgba(${o.dk},${.06+R()*.08})`);gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);}   // uneven dye
  for(let y=0;y<h;y+=2){g.fillStyle=`rgba(${R()<.5?'255,255,240':'0,0,0'},${.025+R()*.035})`;g.fillRect(0,y,w,1);}   // weave: weft
  for(let x=0;x<w;x+=2){g.fillStyle=`rgba(${R()<.5?'255,255,240':'0,0,0'},${.02+R()*.03})`;g.fillRect(x,0,1,h);}   // and warp
  for(let i=0;i<2200;i++){const x=R()*w,y=R()*h,a=R()*Math.PI,l=2+R()*9;g.strokeStyle=R()<.6?`rgba(${o.fib},${.05+R()*.1})`:`rgba(${o.fibDk},${.06+R()*.1})`;
    g.lineWidth=.6+R()*.6;g.beginPath();g.moveTo(x,y);g.lineTo(x+Math.cos(a)*l,y+Math.sin(a)*l);g.stroke();}   // stray fibres
  const id=g.getImageData(0,0,w,h),d=id.data;for(let i=0;i<d.length;i+=4){const n=(R()-.5)*16;d[i]+=n;d[i+1]+=n;d[i+2]+=n;}g.putImageData(id,0,0);   // grain
  const wear=(x0,y0,x1,y1)=>{const gr=g.createLinearGradient(x0,y0,x1,y1);gr.addColorStop(0,'rgba(215,205,170,.22)');gr.addColorStop(1,'rgba(215,205,170,0)');g.fillStyle=gr;g.fillRect(0,0,w,h);};
  wear(0,0,0,26);wear(0,h,0,h-26);wear(w,0,w-22,0);wear(0,0,14,0);   // edges rubbed pale
  for(const [x,y] of [[0,0],[w,0],[0,h],[w,h]]){const gr=g.createRadialGradient(x,y,0,x,y,60);gr.addColorStop(0,'rgba(220,210,175,.28)');gr.addColorStop(1,'rgba(220,210,175,0)');g.fillStyle=gr;g.fillRect(x-60,y-60,120,120);}
  if(plain)return (NB_CACHE[ck]={canvas:c,url:null});   // the inside of the board: plain cloth, no title
  let gold=g.createLinearGradient(0,h*.35,0,h*.55);gold.addColorStop(0,'#E6CB91');gold.addColorStop(.5,'#C8A766');gold.addColorStop(1,'#E2C489');
  if(o.ink&&new THREE.Color(o.base).getHSL({}).l>.5)gold=o.ink;   // pale cloth: the title is printed in dark ink rather than gold
  g.strokeStyle=gold;g.globalAlpha=.75;g.lineWidth=2;g.strokeRect(38,34,w-70,h-68);g.globalAlpha=.45;g.lineWidth=1;g.strokeRect(46,42,w-86,h-84);g.globalAlpha=1;   // blind and gold rules
  g.textAlign='center';g.textBaseline='middle';
  let fs=Math.round(62*(o.ts||1));g.font=`600 ${fs}px "LXGW WenKai TC","Kaiti TC",serif`;while(g.measureText(o.title).width>w-130&&fs>22){fs-=2;g.font=`600 ${fs}px "LXGW WenKai TC","Kaiti TC",serif`;}
  if(o.album){   // a photo album's cover: a sunken window for a picture, held by four gold photo corners
    const x0=w*.26,y0=h*.12,ww=w*.48,hh=h*.2;g.fillStyle='rgba(0,0,0,.28)';g.fillRect(x0,y0,ww,hh);g.fillStyle=`rgba(${o.lt},.12)`;g.fillRect(x0+6,y0+6,ww-12,hh-12);
    g.strokeStyle=gold;g.globalAlpha=.8;g.lineWidth=1.5;g.strokeRect(x0-6,y0-6,ww+12,hh+12);g.globalAlpha=1;g.fillStyle=gold;
    for(const [cx,cy,sx,sy] of [[x0,y0,1,1],[x0+ww,y0,-1,1],[x0,y0+hh,1,-1],[x0+ww,y0+hh,-1,-1]]){g.beginPath();g.moveTo(cx,cy);g.lineTo(cx+sx*30,cy);g.lineTo(cx,cy+sy*30);g.closePath();g.fill();}}
  const title=o.title;g.fillStyle='rgba(0,0,0,.35)';g.fillText(title,w/2+1,h*.44+2);g.fillStyle=gold;g.fillText(title,w/2,h*.44);
  g.font='26px "LXGW WenKai TC","Kaiti TC",serif';g.fillStyle='rgba(0,0,0,.3)';g.fillText(o.sub,w/2+1,h*.44+72);g.fillStyle=gold;g.globalAlpha=.85;g.fillText(o.sub,w/2,h*.44+70);g.globalAlpha=1;
  // the gold is blocked into cloth: let the weave break it up a little
  g.globalCompositeOperation='source-atop';for(let i=0;i<5000;i++){g.fillStyle=`rgba(${o.dk},${R()*.25})`;g.fillRect(R()*w,R()*h,1+R()*2,1);}g.globalCompositeOperation='source-over';
  return (NB_CACHE[ck]={canvas:c,url:null});}
const NB_MOOD={key:'mood',base:'#6B2A2C',lt:'190,120,110',dk:'35,10,12',fib:'210,160,150',fibDk:'30,8,10',title:'心 情 筆 記',sub:'內 在 房 間'};   // dark red cloth
/* ---------- south-west cabinet: recommended books, flyer, guestbook ---------- */
(function swCabinet(){
  const x1=-4.85,x2=-2.05,zF=2.92,zB=3.42,H=.8,act={type:'swcab',label:'推薦書櫃'};
  box(x1,x2,H-.035,H,zF,zB,M.oak,{act});box(x1,x2,0,.06,zF,zB,M.oak,{act});
  box(x1,x1+.035,0,H,zF,zB,M.oak,{act});box(x2-.035,x2,0,H,zF,zB,M.oak,{act});
  box(x1,x2,0,H,zB-.015,zB,M.oak,{act});box(x1,x2,.41,.44,zF,zB,M.oak,{act});
  box(-3.47,-3.43,0,H,zF,zB,M.oak,{act});
  const R=rng(11),cols=[0xE5D5BC,0xA9B49A,0xD2B394,0xC9C3B6,0xE9DFCF,0xB49C88];
  const recs=[0,1,2,3];let ri=0;
  // the corner slot on the bottom shelf keeps a lidded storage box; the books start after it
  (function storageBox(){const bA={type:'storebox',label:'收納箱'},g=new THREE.Group();g.position.set(x1+.05+.29,.06,zB-.02-.2);scene.add(g);
    const linen=mat(0xE6D9C3,.95,{map:fabricTex}),trim=mat(0xB98E66,.7);
    add(rbox(.54,.26,.38,.03),linen,0,.13,0,g,{act:bA});
    add(rbox(.57,.045,.41,.02),linen,0,.27,0,g,{act:bA});                       // the lid, slightly larger, sits over the top
    add(rbox(.1,.02,.014,.006),trim,0,.24,.192,g,{act:bA});                      // a little leather pull on the front
    add(new THREE.BoxGeometry(.5,.004,.36),trim,0,.293,0,g,{act:bA,cast:false});})();
  [[.06,x1+.05+.62,-3.48],[.44,x1+.05,-3.48],[.06,-3.42,x2-.05],[.44,-3.42,x2-.05]].forEach(([y,a,b],slot)=>{
    let cx=a+.02;
    while(cx<b-.06){const t=.03+R()*.035,h=.24+R()*.08,d=.17+R()*.05;
      const rec=recs[(ri++)%recs.length];
      add(rbox(t,h,d,Math.min(t,d)*.3,3),mat(cols[Math.floor(R()*cols.length)],.85),cx+t/2,y+h/2,zB-.02-d/2,scene,{act:{type:'rec',idx:rec,label:'推薦書'}});
      cx+=t+.003; if(R()<.06)cx+=.08;}
  });
  // flyers on top
  const drawFlyer=(g,w,h)=>{g.fillStyle='#FBF5EA';g.fillRect(0,0,w,h);g.fillStyle='#B26E39';g.fillRect(0,0,w,12);
    const F='"LXGW WenKai TC","Kaiti TC",serif';
    g.fillStyle='#3A3029';g.font='700 42px '+F;g.fillText('覺察書寫',36,110);g.font='26px '+F;g.fillStyle='#857563';g.fillText('（範例課程）',36,154);
    g.fillStyle='#3A3029';g.font='24px '+F;['八週・每週一次','一起練習把心裡的話寫下來','名額有限'].forEach((s,i)=>g.fillText(s,36,240+i*44));
    g.strokeStyle='#C9B79C';g.lineWidth=2;g.strokeRect(36,420,w-72,90);g.fillStyle='#857563';g.font='22px '+F;g.fillText('掃描報名（之後上傳）',58,472);};
  const flyerTex=ctex(400,560,drawFlyer);
  if(document.fonts&&document.fonts.load)document.fonts.load('24px "LXGW WenKai TC"','覺察書寫').then(()=>{drawFlyer(flyerTex.image.getContext('2d'),400,560);flyerTex.needsUpdate=true;}).catch(()=>{});
  for(let k=0;k<3;k++)add(new THREE.PlaneGeometry(.21,.29),mat(0xffffff,.9,{map:flyerTex}),-3.9+k*.012,H+.002+k*.0015,3.13+k*.008,scene,{rx:-Math.PI/2,rz:.1-k*.07,act:{type:'flyer',label:'課程傳單'}});
  // guestbook notebook + pen
  // the guestbook: a closed green hardback lying on the cabinet, cream page edges showing, a ribbon and a pen beside it
  const nb=group(-2.75,H,3.12,-.15,{type:'guestbook',label:'留言筆記本'}),A=nb.userData.act;
  {const cloth=mat(0x4D5C49,.85),paperE=mat(0xF3EBDA,.95),BW=.25,BD=.34;   // book width (along x) and length (along z), like a real A5 hardback
   // 封面先放一張同尺寸的純綠底（建房間時不必花時間畫布紋和燙金字），等瀏覽器空下來再畫上精細的封面
   const ph=document.createElement('canvas');ph.width=600;ph.height=834;{const g=ph.getContext('2d');g.fillStyle=NB_GREEN.base;g.fillRect(0,0,600,834);}
   const tex=new THREE.CanvasTexture(ph);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=renderer.capabilities.getMaxAnisotropy();
   (window.requestIdleCallback||(f=>setTimeout(f,1200)))(()=>{tex.image=notebookCover().canvas;tex.needsUpdate=true;},{timeout:4000});
   add(rbox(BW,.006,BD,.002),cloth,0,.003,0,nb,{act:A});                                   // back board
   // seen from the room the reader faces +z, so their left is +x: the spine goes there, matching how the notebook opens (cover swings to the left)
   add(rbox(BW-.012,.024,BD-.01,.002),paperE,.004,.018,0,nb,{act:A});                      // the block of pages
   add(rbox(BW,.006,BD,.002),cloth,0,.033,0,nb,{act:A});                                   // front board
   add(rbox(.012,.036,BD,.004),cloth,BW/2-.004,.018,0,nb,{act:A});                          // rounded spine, on the left as you look at it
   const top=add(new THREE.PlaneGeometry(BW-.004,BD-.004),mat(0xffffff,.9,{map:tex}),.001,.0365,0,nb,{act:A,cast:false});top.rotation.set(-Math.PI/2,0,Math.PI);   // the cover cloth with its gold title, the right way up for someone standing in the room
   add(new THREE.BoxGeometry(.012,.002,.07),mat(0x9E4A3A,.8),.05,.0005,BD/2+.03,nb,{ray:false,cast:false});   // ribbon marker trailing out near the spine
   add(new THREE.CylinderGeometry(.005,.005,.15,8),mat(0x3A3029,.4),-BW/2-.035,.006,.02,nb,{rx:Math.PI/2,rz:-.25,ray:false});}   // the pen on the open side
})();

/* ---------- memory cabinet (south wall, right) — organic, grows later ---------- */
const PODS=[];
(function memoryCabinet(){
  const R=rng(2026),G=new THREE.Group();G.position.set(2.85,1.38,3.42);G.rotation.y=Math.PI;scene.add(G);
  const act={type:'memcab',label:'記憶收藏櫃'};
  const blob=(cx,cy,a,b,ex,wob,seg,ph)=>{const pts=[];for(let i=0;i<seg;i++){const t=i/seg*Math.PI*2,c=Math.cos(t),s=Math.sin(t);
      const k=1+wob*(Math.sin(3*t+ph)*.6+Math.sin(5*t+ph*2)*.4);
      pts.push(new THREE.Vector2(cx+a*k*Math.sign(c)*Math.pow(Math.abs(c),2/ex),cy+b*k*Math.sign(s)*Math.pow(Math.abs(s),2/ex)));}return pts;};
  const outerPts=blob(0,0,1.68,.8,3.6,.025,120,1.3);
  const shape=new THREE.Shape(outerPts);
  const rows=4,gap=.055,top=.64,rh=(top*2-gap*(rows-1))/rows;
  // one tall pod spans the middle two rows, for a framed work (《以碎為翼》, 52 × 40 cm); the cabinet "grew" it when that work moved in
  const BIG={cx:-.35,w:.76,rows:[1,2]};
  const fill=(x0,x1,n,cy,vary=1)=>{let ws=[];for(let i=0;i<n;i++)ws.push(.6+R()*vary);const tot=ws.reduce((a,b)=>a+b,0);
    let x=x0;const usable=x1-x0-gap*(n-1);
    ws.forEach(w=>{const pw=w/tot*usable;const cx=x+pw/2;
      const ph=R()*6,hole=blob(cx,cy,pw/2,rh/2,2.6,.03,64,ph);shape.holes.push(new THREE.Path(hole));
      // the pod's floor right under its centre: the blob's lowest point, wobble included (t = 3π/2 in blob())
      const floor=cy-rh/2*(1+.03*(.6*Math.cos(ph)-.4*Math.cos(2*ph)))+.012;   // + the extrusion's bevel, which narrows every hole by 1.2 cm: that is where the floor really is
      PODS.push({cx,cy,w:pw,h:rh,floor});x+=pw+gap;});};
  for(let r=0;r<rows;r++){
    const cy=top-rh/2-r*(rh+gap);
    const span=1.46-Math.abs(cy)*.35;
    if(BIG.rows.includes(r)){   // pods on either side of the tall one
      const a=BIG.cx-BIG.w/2-gap,b=BIG.cx+BIG.w/2+gap;
      fill(-span,a,Math.max(1,Math.round((a+span)/.6)),cy,.35);fill(b,span,Math.max(1,Math.round((span-b)/.55)),cy,.35);}   // evener widths, so no pod ends up a sliver at the rounded edge
    else fill(-span,span,2+Math.floor(R()*3),cy);
  }
  {const cy=top-rh/2-1.5*(rh+gap),h=rh*2+gap,ph=R()*6;
   shape.holes.push(new THREE.Path(blob(BIG.cx,cy,BIG.w/2,h/2,2.6,.02,64,ph)));
   PODS.push({cx:BIG.cx,cy,w:BIG.w,h,floor:cy-h/2*(1+.02*(.6*Math.cos(ph)-.4*Math.cos(2*ph))),big:true});}
  const geo=new THREE.ExtrudeGeometry(shape,{depth:.24,bevelEnabled:true,bevelSize:.012,bevelThickness:.012,bevelSegments:3,curveSegments:24});
  add(geo,M.ceramic,0,0,.03,G,{act});
  add(new THREE.ExtrudeGeometry(new THREE.Shape(outerPts),{depth:.02,bevelEnabled:false}),M.ceramicBack,0,0,.005,G,{act});
  PODS.forEach((p,i)=>{p.hit=add(new THREE.PlaneGeometry(p.w*.92,p.h*.8),M.hit,p.cx,p.cy,.285,G,{cast:false,receive:false,act:{type:'pod',idx:i,label:'收藏格・'+(i+1)}});});
  // the tall pod's little black stand (like the acrylic holders the framed work stood on when it was shown), so the frame clears the pod's rounded corners
  {const P=PODS.find(p=>p.big),blk=mat(0x1d1a18,.35);P.standH=.06;
   [-.13,.13].forEach(dx=>{add(rbox(.035,P.standH,.05,.006),blk,P.cx+dx,P.floor+P.standH/2,.17,G,{ray:false});add(rbox(.035,.03,.012,.004),blk,P.cx+dx,P.floor+P.standH+.006,.205,G,{ray:false});});}
})();

/* ---------- the owner's own works (後台「創作」分頁), kept in the memory cabinet's pods. Each is built in Blender and loaded by its own
   models/<name>/room.js. Clicking one takes it down: it slides out of its pod, floats up in front of you and grows; drag to turn it,
   scroll or pinch to bring it closer, and Esc / 放回去 sends it back. While held it is drawn in a second pass over the dimmed room. ---------- */
const BIGPOD=PODS.findIndex(p=>p.big);
// defaults here; the owner's edits arrive in content.json under works.items
const WORKS={
  lamb:{title:"花開小羊",year:"",medium:"互動網頁",size:"",period:"",desc:"小羊把春天藏在羊毛裡，背上開了花，還結了幾顆橘子。",pod:2,motion:false,hover:true},
  goldfish:{title:'金魚酒杯',year:'',medium:'',size:'',period:'大學時期',desc:'倒放的高腳杯裡裝著半杯淡金色的水。一條紅色的金魚貼著水面停著，一片鰭伸出了水面。',pod:0,motion:false,hover:true},
  wings:{title:'以碎為翼',year:'2013',medium:'複合媒材',size:'寬 40 公分',period:'大學時期',desc:'碎掉的鏡子，一片一片拼成一對翅膀，襯在深色的絨布上。',pod:BIGPOD,motion:false,hover:true},
  pills:{title:'羽毛膠囊',year:'',medium:'複合媒材',size:'',period:'大學時期',desc:'一個玻璃藥罐，裝著許多透明膠囊，每顆膠囊裡是一根小羽毛。吞下裝著羽毛的膠囊，就能獲得自由。',pod:3,motion:false,hover:true},
  catvase:{title:'睡貓陶瓶',year:'',medium:'陶',size:'',period:'',desc:'一只圓圓的素燒陶瓶，瓶肩上蜷著一隻睡著的黑白貓，瓶裡插著幾枝狗尾草。',pod:5,motion:false,hover:true},
  omo:{title:'OMO',year:'',medium:'',size:'',period:'',desc:'一座像獎杯的小雕像。OMO 半透明的身體由幾塊圓潤的光組成，胸口亮著一團暖光，腰間一圈光點慢慢浮動。',pod:1,motion:false,hover:true},
  spotlight:{title:'聚光燈裝置',year:'',medium:'攝影',size:'',period:'',desc:'黑暗裡，一道光從上方落下，在地上照出一圈亮。',pod:7,motion:false,hover:true},
};
// a photo in a standing wooden frame (white mat, an easel strut at the back), for photos kept in the cabinet
window.PhotoFrame={load(url){
  const g=new THREE.Group(),meshes=[],PW=.15,PH=.2,MB=.022,FW=.016,FD=.018,OW=PW+2*(MB+FW),OH=PH+2*(MB+FW);
  const wood=mat(0xD9B98E,.8,{map:woodTex}),mt=mat(0xF3EFE6,1),pic=mat(0x2a2622,1);
  const put=(geo,m,x,y,z)=>{const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;g.add(o);meshes.push(o);return o;};
  put(rbox(OW,FW,FD,.005),wood,0,OH/2-FW/2,0);put(rbox(OW,FW,FD,.005),wood,0,-OH/2+FW/2,0);
  put(rbox(FW,OH,FD,.005),wood,-OW/2+FW/2,0,0);put(rbox(FW,OH,FD,.005),wood,OW/2-FW/2,0,0);
  put(new THREE.BoxGeometry(OW-2*FW,OH-2*FW,.004),mt,0,0,-.002);                       // the white mat, set a little back from the frame's face
  put(new THREE.PlaneGeometry(PW,PH),pic,0,0,.0012);                                   // the photo
  put(new THREE.BoxGeometry(OW-.01,OH-.01,.004),wood,0,0,-FD/2+.002);                  // the backboard
  const st=put(new THREE.BoxGeometry(.04,OH*.62,.006),wood,0,-OH*.2,-FD/2-.03);st.rotation.x=.32;   // the easel strut
  new THREE.TextureLoader().load(url,t=>{t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;pic.map=t;pic.color.set(0xffffff);pic.needsUpdate=true;});
  return Promise.resolve({root:g,meshes,height:OH,width:OW,tick(){}});
}};
const WOVR={};
const work=id=>Object.assign({},WORKS[id],WOVR[id]||{});
// how each work sits and is held: H its height on the shelf, HB its height in your hands, z how far into the pod (pod-local), lift above the
// pod floor, tilt back (radians), big: needs the tall pod; swim: has a 讓牠游動 switch; ownEnv: its mirrors reflect its own neutral studio, not the room;
// heldLight: how strongly the hand-held light (below) lights it while you hold it (the goldfish has none, so it keeps the room's colours)
const LILY_DX=.4;   // the daylily stands this far left of the hutch's right inner wall (the album and the ceramic vase are to its right)
const WK={
  lamb:{H:.195,HB:.28,z:.15,lift:.002,tilt:0,link:{url:'https://2027lamb.byainia.com/',label:'前往小羊網站'},url:"models/blossom-lamb/lamb.bin",lib:"BlossomLamb"},
  goldfish:{H:.18,HB:.5,z:.19,lift:.003,tilt:0,swim:true,url:'models/goldfish-glass/goldfish_glass.glb?v=2026-11-18q',lib:'GoldfishGlass'},
  // 羽毛膠囊: a glass pill jar full of clear capsules, a little feather in each (built in models/pill-jar/room.js, life size 8.6 cm, shown a bit larger)
  pills:{H:.17,HB:.4,z:.19,lift:.002,tilt:0,heldLight:.3,url:'models/pill-jar',lib:'PillJar'},
  // 睡貓陶瓶: a round unglazed clay vase with a sleeping black-and-white cat curled on its shoulder (built in models/cat-vase/room.js, about 13.5 cm tall)
  catvase:{H:.11,HB:.36,z:.17,lift:.001,tilt:0,heldLight:.3,url:'models/cat-vase',lib:'CatVase'},
  // OMO: a trophy-like figure — a translucent body of soft pebbles, a warm light in its chest, a ring of floating dots (built in models/omo/room.js)
  omo:{H:.22,HB:.42,z:.18,lift:.002,tilt:0,heldLight:.3,qr:true,plate:true,url:'models/omo',lib:'OmoTrophy'},   // qr: a QR code sticker under its base (turn it over to see it); plate: the words on its brass name plate (both set in 後台「創作」)
  // a photo in a standing frame (built just above, PhotoFrame), leaning back a little on its strut
  spotlight:{H:.2,HB:.42,z:.15,lift:.002,tilt:.1,heldLight:.5,enter:'SpotlightSpace',url:'media/work-spotlight.jpg',lib:'PhotoFrame'},
  // 腦角獸: a plush on the ring sofa (not in the cabinet), leaning on the backrest beside the beige cushion, looking out into the room;
  // its name and words come from 物件說明 (TEXT.brainhorn), not from 創作
  brainhorn:{H:.24,HB:.36,fixed:{dz:-.82,lean:.14,yaw:Math.PI/2-.3},textKey:'brainhorn',label:'腦角獸',url:'models/brainhorn/brainhorn.glb?v=2026-11-18q',lib:'Brainhorn'},
  // the three keychains lying in the open box on the desk, face up; at = (x, z) on the box floor, yaw = turn on the floor
  // the team T-shirts, folded, three to a stack in the low cupboard (RIDE on the left, 6543N1 on the right); taken out, they unfold in front of you
  // the team cap, on the upper shelf beside the battle-damaged tees, its peak toward the room
  cap:{H:0,HB:.32,heldLight:.3,heldTilt:.18,fixed:{cabItem:{lvl:1,sec:0,dz:.22}},textKey:'cap',label:'HELMET MASTERPIECE 帽子',url:'cap',lib:'Caps'},
  // the stacks themselves: picked up whole, they fan out in front of you; tap a shirt to draw it out and unfold it
  ...Object.fromEntries(SHIRTS.map((st,si)=>['shirtstack'+si,{H:0,HB:.5,heldLight:.3,fixed:{stackOf:si},textKey:'shirtstack'+si,label:st.name,lib:'local'}])),
  ...Object.fromEntries(SHIRTS.flatMap((stack,si)=>stack.items.map(([m,c,label],lv)=>['shirt_'+m+'_'+c,{H:0,HB:m.startsWith('hood')?.46:.62,heldLight:.3,
    fixed:{inStack:si,level:lv},textKey:'shirt_'+m+'_'+c,label,url:m+'-'+c,lib:'Shirts'}]))),
  // the open box on the desk: picked up as a whole, tipped toward you; tap a thing inside to take it out and look at it
  kcbox:{H:0,heldLight:.15,HB:.46,heldTilt:.95,fixed:{desk:true},textKey:'kcbox',label:'鑰匙圈盒',lib:'local'},
  // 平面設計文件夾: a kraft folder standing on the hutch's top shelf; held, it opens, and the works lie loose inside (built in models/folder/room.js)
  // 扭蛋公仔: little figures at the other end of the hutch's top shelf (models/gashapon)
  gacha_eye:{H:.08,HB:.3,heldLight:.3,fixed:{gacha:0},textKey:'gacha_eye',label:'扭蛋公仔・眼寶',url:'Eye',lib:'Gashapon'},
  gacha_scale:{H:.08,HB:.3,heldLight:.3,fixed:{gacha:1},textKey:'gacha_scale',label:'扭蛋公仔・秤秤',url:'Scale',lib:'Gashapon'},
  gacha_bear:{H:.08,HB:.3,heldLight:.3,fixed:{gacha:2},textKey:'gacha_bear',label:'扭蛋公仔・泰迪熊',url:'Bear',lib:'Gashapon'},
  gacha_monkey:{H:.08,HB:.3,heldLight:.3,fixed:{gacha:3},textKey:'gacha_monkey',label:'扭蛋公仔・耳鼻猴',url:'Monkey',lib:'Gashapon'},
  gfolder:{H:0,HB:.3,heldLight:.2,fixed:{shelf:true},textKey:'gfolder',label:'平面設計文件夾',lib:'local'},
  // 攝影作品: a kraft box at the right end of the hutch's lowest shelf; the photos (from Notion) lie loose inside, added as they arrive (see loadPhotos)
  // 人生解放學: a daylily in a slim glass vase on the hutch's middle shelf, left of the dream album (models/daylily/room.js); its site opens from 前往網站
  daylily:{H:.225,HB:.34,heldLight:.3,fixed:{lily:true},textKey:'daylily',label:'萱草・人生解放學',meta:'2022・品牌視覺設計、網頁設計',link:{url:'https://reneecology.com/',label:'前往網站'},url:'models/daylily',lib:'Daylily'},
  photobox:{H:0,HB:.3,heldLight:.3,fixed:{photobox:true},textKey:'photobox',label:'攝影作品',lib:'local'},   // what you pick up is the stack of photos; the box stays on the shelf
  gd_woodlife:{H:0,HB:.42,heldLight:.3,fixed:{box:'gfolder',at:[-.075,.004],yaw:.06,layer:0},textKey:'gd_woodlife',label:'海報・木以載生',url:'gd_woodlife',lib:'GraphicFolder'},
  gd_best:{H:0,HB:.42,heldLight:.3,fixed:{box:'gfolder',at:[.078,.012],yaw:-.08,layer:1},textKey:'gd_best',label:'海報・最佳狀態',url:'gd_best',lib:'GraphicFolder'},
  gd_lifenum:{H:0,HB:.42,heldLight:.3,fixed:{box:'gfolder',at:[-.005,-.01],yaw:.035,layer:2},textKey:'gd_lifenum',label:'海報・生命數字',url:'gd_lifenum',lib:'GraphicFolder'},
  gd_sunrise:{H:0,HB:.42,heldLight:.3,fixed:{box:'gfolder',at:[-.098,.018],yaw:-.12,layer:3},textKey:'gd_sunrise',label:'海報・漫漫日出',url:'gd_sunrise',lib:'GraphicFolder'},
  gd_time:{H:0,HB:.42,heldLight:.3,fixed:{box:'gfolder',at:[.1,-.016],yaw:.1,layer:4},textKey:'gd_time',label:'海報・時光',url:'gd_time',lib:'GraphicFolder'},
  gd_woodcraft:{H:0,HB:.42,heldLight:.3,fixed:{box:'gfolder',at:[.03,.026],yaw:-.045,layer:5},textKey:'gd_woodcraft',label:'海報・木職人',url:'gd_woodcraft',lib:'GraphicFolder'},
  gd_puppet:{H:0,HB:.5,heldLight:.3,fixed:{box:'gfolder',at:[.12,-.004],yaw:.05,layer:6},textKey:'gd_puppet',label:'主視覺・台北偶戲館',url:'gd_puppet',lib:'GraphicFolder'},
  gd_spring:{H:0,HB:.36,heldLight:.3,fixed:{box:'gfolder',at:[.088,.042],yaw:-.18,layer:8},textKey:'gd_spring',label:'春聯',url:'gd_spring',lib:'GraphicFolder'},
  gd_cogs:{H:0,HB:.3,heldLight:.3,fixed:{box:'gfolder',at:[-.1,.062],yaw:-.2,layer:9},textKey:'gd_cogs',label:'零件設計・齒盤蓋',url:'gd_cogs',lib:'GraphicFolder'},
  gd_pc_newyear:{H:0,HB:.36,heldLight:.3,fixed:{box:'gfolder',at:[-.092,-.022],yaw:.07,layer:11},textKey:'gd_pc_newyear',label:'明信片・Medify 新年',url:'gd_pc_newyear',lib:'GraphicFolder'},
  gd_pc_midautumn:{H:0,HB:.36,heldLight:.3,fixed:{box:'gfolder',at:[.018,.028],yaw:-.05,layer:12},textKey:'gd_pc_midautumn',label:'明信片・Medify 中秋',url:'gd_pc_midautumn',lib:'GraphicFolder'},
  gd_pc_dragonboat:{H:0,HB:.36,heldLight:.3,fixed:{box:'gfolder',at:[.108,-.012],yaw:.11,layer:13},textKey:'gd_pc_dragonboat',label:'明信片・Medify 端午',url:'gd_pc_dragonboat',lib:'GraphicFolder'},
  gd_logos:{H:0,HB:.26,heldLight:.3,fixed:{box:'gfolder',at:[.068,-.07],yaw:.25,layer:10},textKey:'gd_logos',label:'logo 設計',url:'gd_logos',lib:'GraphicFolder'},
  kc_acrylic:{H:0,heldLight:.3,HB:.2,fixed:{box:true,at:[.088,.052],yaw:-.25,lift:.0045},textKey:'kc_acrylic',label:'金魚安全帽壓克力鑰匙圈',url:'acrylic',lib:'Keychains'},
  kc_strap:{H:0,heldLight:.3,HB:.44,fixed:{box:true,at:[-.055,.05],yaw:Math.PI/2+.06,lift:.001},textKey:'kc_strap',label:'金魚腦織帶鑰匙圈',url:'strap',lib:'Keychains'},
  // the stickers: a little stack beside the keychains; held, they fan out like a hand of cards and one can be drawn out
  stickers:{H:0,heldLight:.3,HB:.26,fixed:{box:true,at:[-.078,-.04],yaw:.2,lift:.0006},textKey:'stickers',label:'貼紙',url:'stickers',lib:'Keychains'},
  kc_snake:{H:0,heldLight:.3,HB:.46,fixed:{box:true,at:[.052,-.045],yaw:Math.PI/2-.06,lift:.001},textKey:'kc_snake',label:'白蛇與黑蛇織帶鑰匙圈',url:'snake',lib:'Keychains'},
  wings:{H:.40,HB:.36,z:.17,lift:0,tilt:.07,big:true,ownEnv:true,heldLight:1,url:'models/mirror-wings/mirror_wings.glb?v=2026-11-18q',lib:'MirrorWings'},
};
PODS.forEach(P=>{P.podAct=P.hit.userData.act;});
Object.keys(WK).forEach(id=>Object.assign(WK[id],{id,pod:-1,obj:null,swimOn:false,swimSet:false,act:{type:'work',id,label:WK[id].label||WORKS[id].title},
  p:new THREE.Vector3(),q:new THREE.Quaternion(),out:new THREE.Vector3()}));
function wPlace(id,pod){   // stand work `id` in pod `pod`; that pod's click plane then stands for the work
  const w=WK[id];
  if(w.fixed&&w.fixed.box){w.pod=-2;return;}
  if(w.fixed&&w.fixed.cabItem){if(w.pod===-2)return;w.pod=-2;const F=w.fixed.cabItem;   // standing on a cupboard shelf, the peak toward the room
    w.q.setFromEuler(new THREE.Euler(-.04,-Math.PI/2,0,'YXZ'));w.p.set(CAB.x+.02,(F.lvl?CAB_SHELF:CAB.floor)+.073,CAB.secs[F.sec]+F.dz);   /* tipped back a touch so the brim tip and the back of the crown both rest on the shelf */w.out.set(-1,.4,0).normalize();return;}
  if(w.fixed&&w.fixed.inStack!==undefined){w.pod=-2;return;}   // lies in its stack; it moves with the stack (see shirtStackObj)
  if(w.fixed&&w.fixed.stackOf!==undefined){if(w.pod===-2)return;w.pod=-2;const st=SHIRTS[w.fixed.stackOf];   // a stack of folded shirts on the cupboard floor, collars toward the room
    w.q.setFromEuler(new THREE.Euler(-Math.PI/2,Math.PI/2,0,'YXZ'));w.p.set(CAB.x+.005,(st.lvl?CAB_SHELF:CAB.floor)+.002,CAB.secs[st.sec]+st.dz);w.out.set(-1,.4,0).normalize();return;}   // lies in the keychain box; it moves with the box (see kcBoxObj)
  if(w.fixed&&w.fixed.gacha!==undefined){if(w.pod===-2||!HUTCH)return;w.pod=-2;const i=w.fixed.gacha,row=HUTCH.rows[2];   // standing in a row along the front edge of the hutch's top shelf (seen from the desk), each turned a little
    w.q.setFromEuler(new THREE.Euler(0,[.12,-.1,.08,-.14][i]||0,0));w.p.set(HUTCH.gx+.045+i*.092,row[0]+w.H/2+.001,HUTCH.zB+.25-(i%2)*.012);w.out.set(0,.2,1).normalize();return;}
  if(w.fixed&&w.fixed.photobox){if(w.pod===-2||!HUTCH)return;w.pod=-2;const row=HUTCH.rows[0];   // standing on the lowest shelf, at its right end
    PH_BOX.at=new THREE.Vector3(row[2]-PH_BOX.W/2-.006,row[0]+PH_BOX.H/2,HUTCH.zB+.03+PH_BOX.D/2+.012);   // the box's centre
    w.q.setFromAxisAngle(new THREE.Vector3(1,0,0),-Math.PI/2);w.p.copy(PH_BOX.at);w.p.y+=-PH_BOX.H/2+PH_BOX.FLOOR+.0015;w.out.set(0,1,.4).normalize();return;}
  if(w.fixed&&w.fixed.lily){if(w.pod===-2||!HUTCH)return;w.pod=-2;const row=HUTCH.rows[1];   // standing on the middle shelf, a little left of the dream album, its flower toward the room
    w.q.setFromEuler(new THREE.Euler(0,-.12,0));w.p.set(HUTCH.fx-LILY_DX,row[0]+w.H/2+.001,HUTCH.zB+.15);w.out.set(0,.2,1).normalize();return;}
  if(w.fixed&&w.fixed.shelf){if(w.pod===-2||!HUTCH)return;w.pod=-2;const row=HUTCH.rows[2],FH=GraphicFolder.FH,FWd=GraphicFolder.FW,lean=.11;   // standing at the right end of the hutch's top shelf, leaning back a little, its cover to the room
    w.q.setFromEuler(new THREE.Euler(-lean,-.04,0));w.p.set(HUTCH.fx-FWd/2-.02,row[0]+FH/2*Math.cos(lean)+.001,HUTCH.zB+.04+FH/2*Math.sin(lean)+.008);w.out.set(0,.15,1).normalize();return;}
  if(w.fixed&&w.fixed.desk){if(w.pod===-2||!KCBOX)return;w.pod=-2;   // the box on the desk
    w.q.identity();w.p.set(KCBOX.x,KCBOX.y+KC_BOX.H/2,KCBOX.z);w.out.set(0,1,0);return;}
  if(w.fixed){if(w.pod===-2)return;w.pod=-2;const F=w.fixed;   // not in the cabinet: sitting on the ring sofa
    w.q.setFromEuler(new THREE.Euler(-F.lean,F.yaw,0,'YXZ'));
    w.p.set(backHalf(F.dz)+.12,.435,F.dz+.2).add(new THREE.Vector3(0,w.H/2,0).applyQuaternion(w.q));   // its centre, half its height above where it sits
    w.out.set(Math.sin(F.yaw),0,Math.cos(F.yaw));return;}
  pod=Math.round(+pod);
  if(!(pod>=0&&pod<PODS.length))pod=WORKS[id].pod;
  if(w.big&&!PODS[pod].big)pod=BIGPOD;                                        // a framed work only fits the tall pod
  if(Object.values(WK).some(o=>o!==w&&o.pod===pod))return;                    // that pod is already taken
  if(pod===w.pod)return;
  if(w.pod>=0)PODS[w.pod].hit.userData.act=PODS[w.pod].podAct;
  w.pod=pod;const P=PODS[pod],cab=P.hit.parent;P.hit.userData.act=w.act;
  cab.updateMatrixWorld(true);
  w.p.set(P.cx,P.floor+(P.big?P.standH:0)+w.lift+w.H/2*Math.cos(w.tilt),w.z).applyMatrix4(cab.matrixWorld);   // standing on the pod's floor (or its stand)
  w.q.copy(cab.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-w.tilt));   // its front faces the room, like the pod
  w.out.set(0,0,1).applyQuaternion(cab.quaternion);                                                             // the way out of the pod
  if(w.obj&&!(INSP.on&&INSP.cur===w)){const R=w.obj.root;R.position.copy(w.p);R.quaternion.copy(w.q);}}
Object.keys(WK).forEach(id=>wPlace(id,WORKS[id]?WORKS[id].pod:0));
function captureEnv(w){   // what the room looks like from just in front of the work, for its mirrors to reflect
  if(!w.obj||!w.obj.setEnvMap||w.ownEnv||inSpace||frame.freed)return;   // ownEnv: keeps its own neutral studio (the warm room made the mirrors look copper, not silver)
  if(!w.cube){w.rt=new THREE.WebGLCubeRenderTarget(LOW?128:256,{type:LOW?THREE.UnsignedByteType:THREE.HalfFloatType});w.cube=new THREE.CubeCamera(.05,40,w.rt);}
  w.cube.position.copy(w.p).addScaledVector(w.out,.35);w.cube.updateMatrixWorld();
  w.envT=performance.now();const vis=w.obj.root.visible;w.obj.root.visible=false;w.cube.update(renderer,scene);w.obj.root.visible=vis;w.obj.setEnvMap(w.rt.texture);}
{const w=WK.gfolder,g=GraphicFolder.folder();w.obj=g;w.s=1;w.sBig=w.HB/g.height;g.onClosed=()=>{if(INSP.cur===w)inspClose();};   // the graphic design folder, also built here (put back: it tidies and closes in your hands first, then goes home)
 g.root.position.copy(w.p);g.root.quaternion.copy(w.q);scene.add(g.root);g.meshes.forEach(m=>{m.userData.act=w.act;targets.push(m);});}
{const w=WK.kcbox,g=kcBoxObj();w.obj=g;w.s=1;w.sBig=w.HB/g.height;   // the keychain box is built here, not loaded
 g.root.position.copy(w.p);g.root.quaternion.copy(w.q);scene.add(g.root);g.meshes.forEach(m=>{m.userData.act=w.act;targets.push(m);});}
{const w=WK.photobox,box=kcBoxObj(PH_BOX,{outer:mat(0xC9A97E,.95),inner:mat(0xB8966B,.95)});   // the photo box: the same open box, in kraft board; it stays on the shelf
 box.root.position.copy(PH_BOX.at);scene.add(box.root);box.meshes.forEach(m=>{m.userData.act=w.act;targets.push(m);});
 const g=photoStackObj();w.obj=g;w.s=1;w.sBig=w.HB/g.height;g.root.position.copy(w.p);g.root.quaternion.copy(w.q);scene.add(g.root);}
SHIRTS.forEach((st,si)=>{const w=WK['shirtstack'+si],g=shirtStackObj(si);w.obj=g;w.s=1;w.sBig=w.HB/g.height;   // the shirt stacks, filled as the shirts load
 g.root.position.copy(w.p);g.root.quaternion.copy(w.q);scene.add(g.root);});
// The works in the memory cabinet that were made to look real (glass drawn with its own fixed studio highlights, a goldfish and feathers
// with a little glow of their own) would otherwise stay as bright as daylight when the room goes dark. Every half second this adds up the
// light that actually reaches the cabinet (each lamp by its distance, the sun, the sky, the ambient light), compares it with a clear
// afternoon, and dims and warms those works to match: their glass and liquids, their glow and their reflections.
const RLT={ids:['goldfish','pills','wings'],P:new THREE.Vector3(2.85,1.38,3.2),REF:new THREE.Color(.74,.57,.47),lights:null,t:0,
  cur:new THREE.Color(1,1,1),to:new THREE.Color(1,1,1),hooked:[],
  measure(){if(!RLT.lights||Math.random()<.02){RLT.lights=[];scene.traverse(o=>{if(o.isLight&&o.layers.test(camera.layers))RLT.lights.push(o);});}
    const tot=new THREE.Color(0,0,0),wp=new THREE.Vector3(),tg=new THREE.Vector3(),c=new THREE.Color();
    for(const o of RLT.lights){if(!o.visible||o.intensity<=0)continue;let k=1;
      if(o.isDirectionalLight)k=.25;   // the sun reaches the cabinet's pods only as light bounced off the room
      else if(o.isPointLight||o.isSpotLight){o.getWorldPosition(wp);const d=wp.distanceTo(RLT.P);k=o.distance>0?Math.pow(Math.max(0,1-d/o.distance),o.decay||1):1;
        if(o.isSpotLight){o.target.getWorldPosition(tg);if(tg.sub(wp).normalize().dot(RLT.P.clone().sub(wp).normalize())<Math.cos(o.angle))k=0;}}
      if(o.isHemisphereLight)c.copy(o.color).add(o.groundColor).multiplyScalar(.5);else c.copy(o.color);tot.add(c.multiplyScalar(o.intensity*k));}
    // compared with the afternoon, channel by channel (so a warm lamp light warms them); the toon room never goes fully dark, nor do they
    // a little below how they were made even by day (they read too bright beside the soft room), and only gently lower at night
    const f=(a,b)=>.85*Math.min(1.05,.72+.28*a/b);RLT.to.setRGB(f(tot.r,RLT.REF.r),f(tot.g,RLT.REF.g),f(tot.b,RLT.REF.b));},
  hook(w){const mats=new Set(),c=RLT.cur.clone();w.obj.root.traverse(o=>{if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>mats.add(m));});
    const rec=[];mats.forEach(m=>{
      if(m.isShaderMaterial&&!m.uniforms.uRoom){m.uniforms.uRoom={value:c};   // unlit glass and liquids: their colour is scaled by the room's light
        m.fragmentShader='uniform vec3 uRoom;\n'+m.fragmentShader.replace(/}\s*$/,'  gl_FragColor.rgb*=uRoom;\n}');m.needsUpdate=true;}
      else if(m.isMeshStandardMaterial)rec.push({m,em:m.emissive.clone(),ei:m.emissiveIntensity,env:m.envMapIntensity});});
    RLT.hooked.push({w,rec,c});},
  tick(dt){RLT.t-=dt;if(RLT.t<=0){RLT.t=.5;RLT.measure();}
    const k=1-Math.pow(.02,dt);RLT.cur.r+=(RLT.to.r-RLT.cur.r)*k;RLT.cur.g+=(RLT.to.g-RLT.cur.g)*k;RLT.cur.b+=(RLT.to.b-RLT.cur.b)*k;
    const lum=(RLT.cur.r+RLT.cur.g+RLT.cur.b)/3;
    for(const h of RLT.hooked){const held=INSP.cur===h.w&&INSP.k>0;   // in your hands it has its own light (INSP.rig): back to how it was made
      h.c.lerp(held?WHITE1:RLT.cur,held?1-Math.pow(.004,dt):1);
      for(const r of h.rec){r.m.emissive.copy(r.em).multiply(held?WHITE1:RLT.cur);r.m.emissiveIntensity=r.ei*(held?1:.5*lum);if(!held&&r.env!==undefined)r.m.envMapIntensity=r.env*lum;}}},   // their own glow is halved on the shelf
};
const WHITE1=new THREE.Color(1,1,1);
function loadWork(id){const w=WK[id],lib=window[w.lib];if(!lib)return;
  lib.load(w.url+'?v=2026-11-17f',{renderer}).then(g=>{
    clearTimeout(loadWork.pw);loadWork.pw=setTimeout(prewarm,1500);   // once things settle, get its shaders ready before anyone picks it up
    if(id==='brainhorn')g=plushOf(g);
    if(id==='pills')pillsHook(g);
    if(w.fixed&&w.fixed.inStack!==undefined){const S2=WK['shirtstack'+w.fixed.inStack];w.obj=g;w.s=1;w.sBig=w.HB/g.height;S2.obj.put(id,g,w.fixed.level,w.url.split('-')[0]);g.onChange=()=>{if(INSP.cur===w)inspCaption();};
      g.meshes.forEach(m=>{m.userData.act=S2.act;targets.push(m);if(INSP.on&&INSP.cur===S2)m.layers.set(INSP.LAYER);});return;}   // in a stack: clicking it in the room picks up the stack
    if(w.fixed&&w.fixed.box){const Bx=WK[w.fixed.box===true?'kcbox':w.fixed.box];w.obj=g;w.s=1;w.sBig=w.HB/g.height;Bx.obj.put(id,g,w.fixed);g.onChange=()=>{if(INSP.cur===w)inspCaption();};   // the keychain box, or the folder
      g.meshes.forEach(m=>{m.userData.act=Bx.act;targets.push(m);if(INSP.on&&INSP.cur===Bx)m.layers.set(INSP.LAYER);});return;}   // in the box: clicking it in the room picks up the box
    if(w.fixed)g.meshes.forEach(m=>{m.userData.act=w.act;targets.push(m);});   // not in a pod: click the thing itself
    g.onChange=()=>{if(INSP.cur===w)inspCaption();};
    w.obj=g;w.s=w.H?w.H/g.height:1;w.sBig=w.HB/g.height;if(g.setMotion)g.setMotion(w.swimOn);if(g.setQR)g.setQR(work(id).qr||null);if(g.setPlate)g.setPlate(work(id).plate||'');   // H 0: life size
    if(RLT.ids.includes(id))RLT.hook(w);
    g.root.position.copy(w.p);g.root.quaternion.copy(w.q);g.root.scale.setScalar(w.s);scene.add(g.root);
    setTimeout(()=>captureEnv(w),1500);
  }).catch(e=>console.warn('作品載入失敗：'+((WORKS[id]||{}).title||w.label),e));}
// the works and keepsakes load by area: when the visitor walks near, or a little while after the page opens, whichever comes first —
// one at a time, so the room never stalls. (Nobody opens the cupboard or the memory cabinet in the first seconds.)
const pendingWorks=Object.keys(WK).filter(id=>window[WK[id].lib]&&!id.startsWith('gacha_'));
Object.keys(WK).filter(id=>id.startsWith('gacha_')).forEach(loadWork);   // the gashapon figures are there from the start, as rough shapes; the fine ones swap in when you come near (tickWorkLoads)
function workZone(id){
  if(id==='brainhorn')return {after:2500};
  if(id==='lamb'||id==='goldfish'||id==='wings'||id==='pills'||id==='catvase'||id==='omo')return {seg:[[1.2,3.2],[4.5,3.2]],r:2,after:12000};   // the memory cabinet: its whole front, not its middle (it is 3.4 m wide, and you start not far from its end)
  if(id==='cap'||id.startsWith('shirt_'))return {p:[CAB.x,.4],r:4,after:18000};          // the low cupboard
  if(id.startsWith('kc_')||id==='stickers'||id.startsWith('gd_')||id.startsWith('gacha_')||id==='daylily')return {p:KCBOX?[KCBOX.x,KCBOX.z]:null,r:2.6,after:8000};   // the keychain box and the folder on the hutch   // the keychain box on the desk
  return {after:0};}
let roomReadyAt=null;   // the clock for "a little while after" starts once the room is up, not when the page started loading
/* ---------- 攝影作品: the owner's photos, kept in Notion (資料庫「攝影作品」, only the ones marked 公開). Each becomes a print lying
   loose in the photo box, a little askew; take one out to see it close, with its words below. ---------- */
const PHOTO={};   // ph_<id> → { id, v, title, cap }
const printOf=(tex,a,extra={})=>{   // a print: photo paper with a thin white border; tex is the picture (a photo, or a moving one)
  const L=.12,PW=a>=1?L:L*a,PH=a>=1?L/a:L,B=.005,root=new THREE.Group(),meshes=[];
  const paper=new THREE.Mesh(new THREE.BoxGeometry(PW+2*B,PH+2*B,.0007),mat(0xF7F3EA,.9));paper.castShadow=paper.receiveShadow=true;root.add(paper);meshes.push(paper);
  const pic=new THREE.Mesh(new THREE.PlaneGeometry(PW,PH),mat(0xffffff,.6,{map:tex}));pic.position.z=.00036;pic.receiveShadow=true;root.add(pic);meshes.push(pic);
  if(extra.video){const m=new THREE.Mesh(new THREE.PlaneGeometry(.014,.014),new THREE.MeshBasicMaterial({map:playMarkTex(),transparent:true,depthWrite:false}));   // a small play mark in the corner: this one moves
    m.position.set(PW/2-.011,-PH/2+.011,.0006);root.add(m);}
  return Object.assign({root,meshes,height:Math.max(PW,PH)+2*B,tick(){}},extra);};
const playMarkTex=()=>playMarkTex.t||(playMarkTex.t=ctex(64,64,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='rgba(20,18,16,.45)';g.beginPath();g.arc(32,32,28,0,7);g.fill();
  g.fillStyle='rgba(255,252,245,.92)';g.beginPath();g.moveTo(25,19);g.lineTo(46,32);g.lineTo(25,45);g.closePath();g.fill();}));
window.PhotoPrint={load(url){const id=url.split('?')[0],P=PHOTO[id];if(!P)return Promise.reject(new Error('no photo'));
  if(P.kind==='video')return new Promise((ok,no)=>{   // a short clip: a moving photo, silent, looping; it plays only while you hold the box or the clip itself
    const v=document.createElement('video');v.crossOrigin='anonymous';v.muted=true;v.loop=true;v.playsInline=true;v.setAttribute('playsinline','');v.preload='auto';
    let done=false;v.addEventListener('loadeddata',()=>{if(done)return;done=true;
      const t=new THREE.VideoTexture(v);t.colorSpace=THREE.SRGBColorSpace;
      ok(printOf(t,v.videoWidth/Math.max(1,v.videoHeight),{video:v}));});   // the stack plays it only while it is the top photo in your hands
    v.addEventListener('error',()=>{if(!done){done=true;no(new Error('clip failed'));}});
    v.src=GB_API+'/api/photos/video/'+encodeURIComponent(P.id);v.load();});
  return new Promise((ok,no)=>{const im=new Image();im.crossOrigin='anonymous';im.decoding='async';
    im.onload=()=>{const t=new THREE.Texture(im);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=renderer.capabilities.getMaxAnisotropy();t.needsUpdate=true;
      ok(printOf(t,im.naturalWidth/im.naturalHeight));};
    im.onerror=()=>no(new Error('photo failed'));im.src=jrImg(P.id,P.v);});}};
function loadPhotos(){if(!GB_API||loadPhotos.busy)return;loadPhotos.busy=true;
  fetch(GB_API+'/api/photos',{cache:'no-store'}).then(r=>r.ok?r.json():{items:[]}).then(d=>{
    (d.items||[]).slice(0,60).forEach((P,i)=>{const id='ph_'+String(P.id).replace(/-/g,'');if(PHOTO[id])return;PHOTO[id]=P;
      setTimeout(()=>PhotoPrint.load(id).then(g=>WK.photobox.obj.add(id,P,g,i)).catch(()=>{}),i*120);});
  }).catch(()=>{}).finally(()=>{loadPhotos.busy=false;});}
// the stack of photos in the box. Stack-local: the photos face +z (toward you once held; up while it lies in the box), +y is each photo's up.
// Every photo sits upright in the stack, so in your hands each one is the right way round, tall ones tall and wide ones wide.
// Tap (or 下一張, →, space): the top photo slides up and goes to the back; 上一張 or ←: the last one comes back to the top.
function photoStackObj(){
  const root=new THREE.Group(),meshes=[],cards=[],SPC=.0009,HT=.13;
  const layout=dt=>{cards.forEach(c=>{
      c.flip=Math.max(0,c.flip-(dt||0)/.8);
      const f=c.flip,e=f*f*(3-2*f),p=1-e,lift=Math.sin(Math.PI*p)*HT*1.3;   // p: how far along (0 → 1); it rises clear of the pile, then comes down on the other side
      let z=-SPC*c.order;
      if(f>0){const front=SPC*1.5+.003*Math.sin(Math.PI*p),back=-SPC*cards.length;   // next: up in front of the pile, then down behind it; back: up from behind, then down in front
        z=(c.dir>0)===(p<.5)?front:back;}
      c.g.root.position.set(c.off.x,c.off.y+lift,z);c.g.root.rotation.set(0,0,c.off.a);});};
  const top=()=>cards.find(c=>c.order===0);
  const o={root,meshes,height:HT,cards,tick(dt){if(cards.some(c=>c.flip>0))layout(dt);
      const held=INSP.on&&INSP.cur===WK.photobox&&INSP.dir>0;
      cards.forEach(c=>{const v=c.g.video;if(!v)return;const on=held&&c.order===0;if(on&&v.paused)v.play().catch(()=>{});else if(!on&&!v.paused)v.pause();});},
    add(id,P,g,i){   // a photo arrives: it goes in at its own place in the pile (Notion's order: the first one on top)
      const R=rng(id.split('').reduce((a,ch)=>a*31+ch.charCodeAt(0)|0,5));
      const c={id,P,g,flip:0,dir:1,rank:i,off:{x:(R()-.5)*.04,y:(R()-.5)*.03,a:(R()-.5)*.2}};   // a little askew, never past the box's walls
      c.order=cards.length;cards.push(c);   // a late arrival goes in at the bottom: the photo you are looking at stays on top
      root.add(g.root);g.meshes.forEach(m=>{meshes.push(m);m.userData.act=WK.photobox.act;targets.push(m);if(INSP.on&&INSP.cur===WK.photobox)m.layers.set(INSP.LAYER);});
      layout(0);if(INSP.cur===WK.photobox)inspCaption();},
    turn(d){if(cards.length<2)return false;if(cards.some(c=>c.flip>.4))return true;const n=cards.length;   // d 1: next, -1: back (a tap while one is still moving does nothing)
      if(d>0){const t=top();cards.forEach(c=>{c.order=c.order===0?n-1:c.order-1;});t.flip=1;t.dir=1;}
      else{cards.forEach(c=>{c.order=c.order===n-1?0:c.order+1;});const t=top();t.flip=1;t.dir=-1;}
      layout(0);inspCaption();return true;},
    current(){const t=top();return t&&{P:t.P,i:[...cards].sort((a,z)=>a.rank-z.rank).indexOf(t)+1,n:cards.length};},   // which photo (in Notion's order) is on top
    pick(ndc,cam,layer){const rc=new THREE.Raycaster();rc.setFromCamera(ndc,cam);rc.layers.set(layer);
      if(!rc.intersectObjects(meshes,false).length)return false;return this.turn(1);}};
  return o;}
setTimeout(loadPhotos,2500);
function loadNowAll(test){for(let i=pendingWorks.length-1;i>=0;i--)if(test(pendingWorks[i]))loadWork(pendingWorks.splice(i,1)[0]);}   // picked up before its contents arrived: fetch them all at once
function tickWorkLoads(now){
  if(LOW&&(inSpace||frame.freed))return;   // light devices: nothing more of the room is fetched or readied while you are inside a work (it was let go to make room for the space)
  if(!tickWorkLoads.gh&&roomReadyAt!==null&&window.Gashapon&&KCBOX&&(Math.hypot(player.x-KCBOX.x,player.z-KCBOX.z)<2.6||(LOW&&now-roomReadyAt>8000))){tickWorkLoads.gh=1;Gashapon.upgrade(LOW);}   // the fine figures (4.5 MB) only once you come near the hutch (or pick one up); until then the rough ones stand there
  if(!pendingWorks.length||roomReadyAt===null||now-(tickWorkLoads.t||0)<400)return;tickWorkLoads.t=now;
  const near=id=>{const z=workZone(id);
    if(z.seg){const [a,b]=z.seg,dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((player.x-a[0])*dx+(player.z-a[1])*dz)/(dx*dx+dz*dz)));return Math.hypot(player.x-a[0]-dx*t,player.z-a[1]-dz*t)<z.r;}
    return z.p&&Math.hypot(player.x-z.p[0],player.z-z.p[1])<z.r;};
  let i=pendingWorks.findIndex(near);   // what the visitor is walking up to comes first
  if(i<0)i=pendingWorks.findIndex(id=>now-roomReadyAt>=workZone(id).after);
  if(i>=0)loadWork(pendingWorks.splice(i,1)[0]);}
function kcBoxObj(B=KC_BOX,M={}){   // a linen-covered box with no lid; its origin in the middle of the box, so it turns about its centre
  const root=new THREE.Group(),meshes=[],linen=M.outer||mat(0xE6D9C3,.95,{map:fabricTex}),inner=M.inner||mat(0xC9B497,.95),y0=-B.H/2;
  const part=(g,m,x,y,z,rx)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);if(rx)o.rotation.x=rx;o.castShadow=o.receiveShadow=true;root.add(o);meshes.push(o);return o;};
  part(rbox(B.W,B.FLOOR,B.D,.003),linen,0,y0+B.FLOOR/2,0);
  part(new THREE.PlaneGeometry(B.W-2*B.T,B.D-2*B.T),inner,0,y0+B.FLOOR+.0004,0,-Math.PI/2).castShadow=false;
  for(const [w,d,x,z] of [[B.W,B.T,0,B.D/2-B.T/2],[B.W,B.T,0,-B.D/2+B.T/2],[B.T,B.D,B.W/2-B.T/2,0],[B.T,B.D,-B.W/2+B.T/2,0]])part(rbox(w,B.H,d,.003),linen,x,0,z);
  const items={};
  return {root,meshes,height:B.W,tick(){},items,
    put(id,g,F){   // lay a thing face up on the box floor
      g.root.position.set(F.at[0],y0+B.FLOOR+F.lift,F.at[1]);g.root.quaternion.setFromEuler(new THREE.Euler(-Math.PI/2,F.yaw,0,'YXZ'));g.root.scale.setScalar(1);
      root.add(g.root);items[id]=g;g.meshes.forEach(m=>meshes.push(m));},
    pick(ndc,cam,layer){   // which thing in the box was tapped
      const r=new THREE.Raycaster();r.setFromCamera(ndc,cam);r.layers.set(layer);
      const own=[];Object.values(items).forEach(g=>own.push(...g.meshes));const hit=r.intersectObjects(own,false)[0];if(!hit)return false;
      for(const [id,g] of Object.entries(items))if(g.meshes.includes(hit.object))return id;return false;}};}
function shirtStackObj(si){   // stack-local: +z is up out of the stack (toward you once held), +y toward the collars
  const root=new THREE.Group(),meshes=[],items={},kids=[];let fan=0,want=0;
  const layout=()=>{const n=kids.length;let z=0;
    kids.forEach((k,i)=>{const t=shirtThick(k.m);
      const sx=[.006,-.008,.004,-.005][i],sy=[-.01,.008,-.004,.006][i],sr=[.03,-.045,.02,-.025][i];
      const a=(i-(n-1)/2)*.4,px=Math.sin(a)*.34,py=Math.cos(a)*.34-.34;   // the fan: turning about a point below, like a hand of cards
      const top=k.m.startsWith('hood')?.044:.0095,x=sx+(px-sx)*fan,y=sy+(py-sy)*fan,zz=(z+t-top)+(i*.012-(z+t-top))*fan*.6,r=sr*(k.m.startsWith('hood')?.3:1)+(-a-sr)*fan;   // the folds hang below the shirt's face: sit it so they rest on the one beneath
      if(k.g.root.parent===root){k.g.root.position.set(x,y-k.cy,zz);k.g.root.rotation.set(0,0,r);}
      z+=t;});};
  return {root,meshes,height:.4,items,
    put(id,g,level,m){g.root.scale.setScalar(1);root.add(g.root);items[id]=g;kids[level]={g,m,cy:m.startsWith('hood')?.15:.16};g.meshes.forEach(x=>meshes.push(x));if(kids.filter(Boolean).length===kids.length)layout();},
    tick(dt){if(fan!==want){fan+=(want-fan)*(1-Math.exp(-dt*5));if(Math.abs(fan-want)<.002)fan=want;}if(kids.every(Boolean))layout();},
    held(e){want=e>.9?1:0;},
    pick(ndc,cam,layer){if(fan<.5)return false;const r=new THREE.Raycaster();r.setFromCamera(ndc,cam);r.layers.set(layer);
      const own=[];Object.values(items).forEach(g=>own.push(...g.meshes));const hit=r.intersectObjects(own,false)[0];if(!hit)return false;
      for(const [id,g] of Object.entries(items))if(g.meshes.includes(hit.object))return id;return false;}};}
function plushOf(m){   // the plush in the room's own clay look; its origin moved to the middle of its body so it turns about its centre
  const C={Body:clay(0xF6F1EA),Brain:clay(0xE29FAE),BrainLobes:clay(0xF2BCC8),Horns:clay(0xC4B5EA),Eyes:clay(0x2A3160),Mouth:clay(0xB7A6E2),Spots:clay(0xC4B5EA),Stars:clay(0xC4B5EA)};
  const meshes=[];Object.entries(m.parts).forEach(([name,o])=>{o.material=C[name]||C.Body;o.castShadow=true;o.receiveShadow=true;o.userData.noInk=true;meshes.push(o);});
  const root=new THREE.Group();m.root.position.y=-.5;root.add(m.root);
  return {root,meshes,height:1,tick(){}};}
function applyWorks(o){Object.keys(WOVR).forEach(k=>delete WOVR[k]);Object.assign(WOVR,(o&&o.items)||{});
  Object.keys(WK).forEach(id=>{const w=WK[id];if(!WORKS[id])return;const v=work(id);w.act.label=v.title||WORKS[id].title;wPlace(id,v.pod);if(w.obj&&w.obj.setQR)w.obj.setQR(v.qr||null);if(w.obj&&w.obj.setPlate)w.obj.setPlate(v.plate||'');
    if(w.swim&&!w.swimSet)setSwim(w,v.motion===true,false);});   // the owner's default, until the visitor chooses
  if(INSP.on)inspCaption();}
const INSP={ease:0,parent:null,pUser:null,pDist:.62,on:false,cur:null,dir:0,k:0,dist:.62,user:new THREE.Quaternion(),face:false,vx:0,vy:0,drag:null,pts:new Map(),pinch:0,LAYER:5,DIM:6};
// While held, the work moves to its own layer (5; layer 1 is for put-away exhibits) and is drawn in a second pass over the dimmed room,
// still lit by the room's own lights, so it keeps the colours it has on the shelf.
{INSP.dim=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({uniforms:{uA:{value:0}},transparent:true,depthTest:false,depthWrite:false,fog:false,
   vertexShader:`varying vec2 vU;void main(){vU=uv;gl_Position=vec4(position.xy,0.,1.);}`,
   fragmentShader:`uniform float uA;varying vec2 vU;void main(){float r=length(vU-.5);gl_FragColor=vec4(mix(vec3(.17,.13,.1),vec3(.07,.05,.04),smoothstep(.15,.75,r)),uA*mix(.5,.78,smoothstep(.1,.7,r)));}`}));
 INSP.dim.frustumCulled=false;INSP.dim.layers.set(INSP.DIM);scene.add(INSP.dim);   // drawn in a pass of its own before the work: three draws transparent things after opaque ones, so in the same pass the veil covered the work too
 // a light that rides with your view and reaches only the held work (layer 5 alone), whatever the time of day: a soft key from the
 // upper left, a fill from the right and a little all-round light, so a dark piece such as the mirror wings on velvet reads clearly
 INSP.rig=new THREE.Group();scene.add(INSP.rig);
 const aim=new THREE.Object3D();aim.position.set(0,0,-.6);INSP.rig.add(aim);
 INSP.lights=[[new THREE.DirectionalLight(0xfff6ea,0),.8,[-.5,.7,.3]],[new THREE.DirectionalLight(0xeef2ff,0),.3,[.7,.1,.2]]]
   .map(([l,max,pos])=>{l.layers.set(INSP.LAYER);if(pos){l.position.set(...pos);l.target=aim;}INSP.rig.add(l);return {l,max};});}
function inspLayer(w,held){w.obj.meshes.forEach(m=>m.layers.set(held?INSP.LAYER:0));}
function inspOpen(id){
  const w=WK[id];if(!w||INSP.on)return;
  if(!w.obj){toast('「'+(work(id).title||WORKS[id].title)+'」還在準備中，等一下再試一次');return;}
  scene.traverse(o=>{if(o.isLight)o.layers.enable(INSP.LAYER);});   // the room's lights light the held work too
  if(!w.cube||(!LOW&&performance.now()-(w.envT||0)>180000))captureEnv(w);   // its mirrors reflect the room: the picture taken when it arrived (a fresh one draws the whole room six times over, right at the moment of picking up); computers take a new one if that is over 3 minutes old (the light has moved on)
  if(id.startsWith('gacha_'))Gashapon.upgrade(LOW);if(id==='gfolder')loadNowAll(k=>k.startsWith('gd_'));if(id==='kcbox')loadNowAll(k=>k.startsWith('kc_')||k==='stickers');
  INSP.on=true;INSP.cur=w;INSP.dir=1;document.body.classList.add('holding');INSP.user.identity();INSP.face=false;INSP.vx=INSP.vy=0;INSP.dist=.62;INSP.pts.clear();
  modalOpen=true;if(locked)document.exitPointerLock();updateCursorUI();$('#hover').hidden=true;
  inspCaption();$('#inspSwim').hidden=!w.swim;if(w.swim)setSwim(w,w.swimOn,false);$('#inspEnter').hidden=!w.enter;
  $('#inspTip').textContent=isTouch?'拖曳翻轉・雙指縮放':'拖曳翻轉・滾輪縮放・按 Esc 放回去';if(w.textKey)inspCaption();if(id==='pills')$('#inspTip').textContent=pillTip();if(w.enter)$('#inspTip').textContent='這件作品有低頻聲音，建議戴耳機・按「進入作品」走進去';   // the box, the sticker stack: their own hints
  const el=$('#insp');el.hidden=false;requestAnimationFrame(()=>el.classList.add('on'));setTimeout(()=>$('#inspBack').focus({preventScroll:true}),30);}
// 羽毛膠囊: tap the lid while holding the jar: the lid lifts, a capsule floats up before your eyes and asks whether to take it.
// Taken: its shell scatters into specks of light and the feather drifts up and away. Remembered for this visit only; after that the lid stays shut: 多食無益。
let pillTaken=false;
const pillAsk=on=>{$('#inspTake').hidden=$('#inspPut').hidden=!on;$('#inspBack').hidden=on;   // 轉回正面 stays: it turns the capsule back
  if(on){const v=ovr('pills_ask');$('#inspTip').textContent=v.t||TEXT.pills_ask[0];setTimeout(()=>$('#inspTake').focus({preventScroll:true}),30);}};
function pillsHook(g){
  g.onLid=()=>{if(pillTaken){const v=ovr('pills_more');topNote(v.t||TEXT.pills_more[0]);return;}g.offer(camera);$('#inspTip').textContent='';};
  g.onOffer=()=>{if(INSP.cur===WK.pills)pillAsk(true);};
  g.onDone=how=>{if(how==='taken')pillTaken=true;pillAsk(false);if(INSP.cur===WK.pills&&INSP.on)$('#inspTip').textContent=pillTip();};}
let topNoteT=0;function topNote(s){const t=$('#topNote');t.textContent=s;t.classList.add('show');clearTimeout(topNoteT);topNoteT=setTimeout(()=>t.classList.remove('show'),3200);}   // a short line at the top of the screen
const pillTip=()=>isTouch?'點蓋子打開・拖曳翻轉':'點蓋子打開・拖曳翻轉・按 Esc 放回去';
function setSwim(w,on,byVisitor){w.swimOn=!!on;if(byVisitor)w.swimSet=true;if(w.obj&&w.obj.setMotion)w.obj.setMotion(w.swimOn);
  if(INSP.cur===w){const b=$('#inspSwim');b.textContent=w.swimOn?'停下來':'讓牠游動';b.setAttribute('aria-pressed',w.swimOn);}}
function inspCaption(){   // name, then year · medium · size · period, then the owner's words about the work
  {const L=INSP.cur.link,a=$('#inspLamb');a.hidden=!L;if(L){a.href=L.url;a.textContent=L.label;a.setAttribute('aria-label',L.label+'（另開新分頁）');}}   // a work with its own site: the button that opens it
  const o=INSP.cur.obj;
  if(INSP.cur===WK.photobox&&o&&o.cards.length){const c=o.current();   // the photos in your hands: the top one's title and words (from Notion), and which one of how many
    $('#inspPager').hidden=c.n<2;$('#inspPageN').textContent=c.i+' / '+c.n;
    $('#inspTip').textContent=c.n<2?(isTouch?'點旁邊放回盒子':'按 Esc 放回盒子'):(isTouch?'點照片翻到下一張・點旁邊放回盒子':'點照片或按 → 翻到下一張・← 回上一張・Esc 放回盒子');
    $('#inspT').textContent=c.P.title||'攝影作品';$('#inspM').hidden=true;$('#inspB').textContent=c.P.cap||'';$('#inspB').hidden=!c.P.cap;return;}
  $('#inspPager').hidden=true;
  if(o&&o.info){   // the sticker stack: the drawn-out sticker's own name, or the stack's
    const sk=o.selectedKey;$('#inspTip').textContent=sk?(isTouch?'拖曳翻轉・點旁邊放回扇形':'拖曳翻轉・點旁邊或按 Esc 放回扇形'):(isTouch?'點一張貼紙抽出來看':'點一張貼紙抽出來看・按 Esc 放回去');
    if(sk){const k='sticker_'+sk,v=ovr(k),t=TEXT[k],I=o.info[sk];$('#inspT').textContent=v.t||t[0];
      $('#inspM').textContent=(I.kind==='laser'?'雷射貼紙':'反光貼紙')+'・'+I.w+' × '+I.h+' 公分';$('#inspM').hidden=false;$('#inspB').textContent=v.b||t[1];$('#inspB').hidden=popOff(k);return;}}
  if(INSP.cur.textKey){const k=INSP.cur.textKey,v=ovr(k),t=TEXT[k];   // an object of the room (物件說明): its popup title and words
    $('#inspTip').textContent=INSP.cur.id==='kcbox'?'點盒子裡的東西拿出來看・拖曳翻轉':INSP.cur.id==='gfolder'?'點一件作品拿出來看・拖曳翻轉':(INSP.cur.id==='gd_cogs'||INSP.cur.id==='gd_logos')?(isTouch?'點一下翻到下一張・點旁邊放回文件夾':'點一下翻到下一張・按 Esc 放回文件夾'):INSP.cur.id.startsWith('gd_')?(isTouch?'拖曳翻轉・點旁邊放回文件夾':'拖曳翻轉・按 Esc 放回文件夾'):INSP.cur.id.startsWith('shirtstack')?'點一件衣服拿出來攤開・拖曳翻轉':INSP.parent?(isTouch?'拖曳翻轉・點旁邊放回盒子':'拖曳翻轉・按 Esc 放回盒子'):(isTouch?'拖曳翻轉・雙指縮放':'拖曳翻轉・滾輪縮放・按 Esc 放回去');
    $('#inspT').textContent=v.t||t[0];$('#inspM').textContent=INSP.cur.meta||'';$('#inspM').hidden=!INSP.cur.meta;$('#inspB').textContent=v.b||t[1];$('#inspB').hidden=popOff(k);return;}
  const id=INSP.cur.id,v=work(id),meta=[v.year,v.medium,v.size,v.period].map(x=>String(x||'').trim()).filter(Boolean);
  $('#inspT').textContent=v.title||WORKS[id].title;$('#inspM').textContent=meta.join('・');$('#inspM').hidden=!meta.length;
  $('#inspB').textContent=v.desc||'';$('#inspB').hidden=!v.desc;}
function inspChild(id){   // take a thing out of the box in your hands: it lifts out and comes up to you, the box waits behind it
  const it=WK[id],box=INSP.cur;if(!it||!it.obj||INSP.dir<0)return;
  const R=it.obj.root,sv=new THREE.Vector3();R.updateWorldMatrix(true,false);R.matrixWorld.decompose(it.p,it.q,sv);it.s=sv.x;box.obj.root.updateWorldMatrix(true,false);it.slot=box.obj.root.matrixWorld.clone().invert().multiply(R.matrixWorld);   // its place in the box (relative to the box itself, wherever inside it lies)
  it.out.copy(camera.position).sub(it.p).normalize().multiplyScalar(.45);scene.attach(R);
  INSP.parent=box;INSP.pUser=INSP.user.clone();INSP.pDist=INSP.dist;
  INSP.cur=it;INSP.k=0;INSP.dir=1;INSP.user.identity();INSP.face=false;INSP.vx=INSP.vy=0;INSP.dist=box.id==='gfolder'?.5:.62;   // a work out of the folder comes up close to your eyes
  $('#inspSwim').hidden=true;inspCaption();}
function inspClose(){if(!INSP.on||INSP.dir<0)return;
  if(INSP.cur.obj&&INSP.cur.obj.back&&INSP.cur.obj.back())return;   // a drawn-out sticker goes back into the fan first
  INSP.dir=-1;INSP.drag=null;INSP.pts.clear();$('#insp').classList.remove('on','grab');}
{const el=$('#insp');
 el.addEventListener('pointerdown',e=>{if(e.target.closest('button,a')||INSP.dir<0)return;el.setPointerCapture(e.pointerId);INSP.pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(INSP.pts.size===1){INSP.drag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:0,t:performance.now()};INSP.vx=INSP.vy=0;INSP.face=false;el.classList.add('grab');
     const o=INSP.cur.obj;if(!INSP.parent&&o&&o.dragStart&&o.dragStart(new THREE.Vector2(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1),camera,INSP.LAYER))INSP.drag.item=true;}   // pressed on a work in the open folder: dragging moves that work, not the folder
   else{INSP.drag=null;const [a,b]=[...INSP.pts.values()];INSP.pinch=Math.hypot(a.x-b.x,a.y-b.y);}});
 el.addEventListener('pointermove',e=>{const pt=INSP.pts.get(e.pointerId);if(!pt)return;pt.x=e.clientX;pt.y=e.clientY;
   if(INSP.pts.size>=2){const [a,b]=[...INSP.pts.values()],d=Math.hypot(a.x-b.x,a.y-b.y);if(INSP.pinch>0)INSP.dist=clamp(INSP.dist*INSP.pinch/d,.34,INSP.parent?.7:.95);INSP.pinch=d;return;}
   const d=INSP.drag;if(!d||d.id!==e.pointerId)return;const dx=e.clientX-d.x,dy=e.clientY-d.y;d.x=e.clientX;d.y=e.clientY;d.moved+=Math.abs(dx)+Math.abs(dy);
   if(d.item){if(d.moved>6)INSP.cur.obj.dragMove(new THREE.Vector2(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1),camera);return;}
   inspTurn(dx*.009,dy*.009);INSP.vx=dx*.009;INSP.vy=dy*.009;d.t=performance.now();});
 const up=e=>{if(!INSP.pts.delete(e.pointerId))return;el.classList.remove('grab');const d=INSP.drag;INSP.drag=null;INSP.pinch=0;
   if(!d||d.id!==e.pointerId)return;
   if(d.item){INSP.cur.obj.dragEnd();INSP.vx=INSP.vy=0;if(d.moved>=6)return;}   // a work moved inside the folder; a press without moving still takes it out (below)
   if(performance.now()-d.t>90)INSP.vx=INSP.vy=0;   // let go after holding still: no spin
   if(d.moved<6&&e.type==='pointerup'){   // a tap well away from the work puts it back
     const o=INSP.cur.obj,pk=o&&o.pick&&o.pick(new THREE.Vector2(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1),camera,INSP.LAYER);
     if(typeof pk==='string'){inspChild(pk);return;}if(pk)return;   // a thing in the box: take it out; the sticker fan: draw one out, or put it back
     const s=INSP.cur.obj.root.position.clone().project(camera),px=(s.x+1)/2*innerWidth,py=(1-s.y)/2*innerHeight;
     if(Math.hypot(e.clientX-px,e.clientY-py)>Math.min(innerWidth,innerHeight)*.36)inspClose();}};
 el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
 el.addEventListener('wheel',e=>{e.preventDefault();INSP.dist=clamp(INSP.dist*Math.exp(e.deltaY*.0012),.34,INSP.parent?.7:.95);},{passive:false});   // a thing out of its box can't be pushed back into the box behind it
 $('#inspBack').addEventListener('click',inspClose);
 $('#inspPrev').addEventListener('click',e=>{e.stopPropagation();if(INSP.cur===WK.photobox)WK.photobox.obj.turn(-1);});
 $('#inspNext').addEventListener('click',e=>{e.stopPropagation();if(INSP.cur===WK.photobox)WK.photobox.obj.turn(1);});
 $('#inspEnter').addEventListener('click',()=>{const w=INSP.cur;if(w&&w.enter)enterSpace(w.enter);});
 $('#inspTake').addEventListener('click',()=>{const o=WK.pills.obj;if(o&&o.take()){pillAsk(false);$('#inspFace').hidden=$('#inspBack').hidden=false;$('#inspTip').textContent='';}});
 $('#inspPut').addEventListener('click',()=>{const o=WK.pills.obj;if(o&&o.putBack())pillAsk(false);});
 $('#inspSwim').addEventListener('click',()=>{const w=INSP.cur;if(w&&w.swim)setSwim(w,!w.swimOn,true);});
 $('#inspFace').addEventListener('click',()=>{const o=INSP.cur&&INSP.cur.obj;if(o&&o.face&&o.face())return;INSP.face=true;INSP.vx=INSP.vy=0;});}
const _q1=new THREE.Quaternion(),_m4=new THREE.Matrix4(),_v=new THREE.Vector3(),_qa=new THREE.Quaternion(),_ax=new THREE.Vector3(),_end=new THREE.Vector3(),_ctl=new THREE.Vector3(),_eq=new THREE.Quaternion(),_q0=new THREE.Quaternion();
function inspTurn(yaw,pitch){   // turn around the screen's own axes: sideways drags spin it, up-down drags tip it toward or away from you
  if(INSP.cur&&INSP.cur.obj&&INSP.cur.obj.turn&&INSP.cur.obj.turn(yaw,pitch))return;   // a sticker drawn out of the fan turns on its own
  INSP.user.premultiply(_qa.setFromAxisAngle(_ax.set(0,1,0),yaw)).premultiply(_qa.setFromAxisAngle(_ax.set(1,0,0),pitch)).normalize();}
function inspTick(dt){
  doorsTick(dt);
  for(const id in WK){const w=WK[id];if(w.obj)w.obj.tick(reduceMotion?dt*.4:dt);}   // still by default, like the sculptures themselves
  if(!INSP.on)return;
  const w=INSP.cur,R=w.obj.root;
  INSP.k=clamp(INSP.k+INSP.dir*dt*(reduceMotion?4:1.1),0,1);
  if(!INSP.drag&&(INSP.vx||INSP.vy)){inspTurn(INSP.vx,INSP.vy);const f=Math.pow(.04,dt);INSP.vx*=f;INSP.vy*=f;if(Math.abs(INSP.vx)+Math.abs(INSP.vy)<1e-4)INSP.vx=INSP.vy=0;}
  if(INSP.face)INSP.user.slerp(_q0.identity(),1-Math.pow(.004,dt));
  const k=INSP.k,e=k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2;
  if(INSP.parent){   // a thing out of the box: the box steps back and down, out of the way; the thing's way home follows its place in the box
    const P=INSP.parent.obj.root,f=1-Math.exp(-dt*14);   // the box steps back quickly: even if you had zoomed it right up to your eyes, it is behind the thing before the thing arrives
    _v.set(0,-.12,-(INSP.pDist+.3)).applyQuaternion(camera.quaternion).add(camera.position);P.position.lerp(_v,f);   /* far enough back that a big work turning in front never reaches into it */
    P.updateMatrixWorld(true);_m4.multiplyMatrices(P.matrixWorld,w.slot);_m4.decompose(w.p,w.q,_v);w.s=_v.x;}
  // where it is held: straight ahead, a little above centre so the caption stays clear of it
  _end.set(0,.035,-INSP.dist).applyQuaternion(camera.quaternion).add(camera.position);
  _eq.copy(camera.quaternion).multiply(INSP.user);if(w.heldTilt)_eq.multiply(_qa.setFromAxisAngle(_ax.set(1,0,0),w.heldTilt));   // the box tips its open top toward you
  // out of the pod first (along its opening), then up into your hands
  _ctl.copy(w.p).addScaledVector(w.out,.38);_ctl.y+=.1;
  const a=(1-e)*(1-e),b=2*(1-e)*e,c=e*e;
  _v.set(w.p.x*a+_ctl.x*b+_end.x*c,w.p.y*a+_ctl.y*b+_end.y*c,w.p.z*a+_ctl.z*b+_end.z*c);_q1.slerpQuaternions(w.q,_eq,e);
  if(INSP.ease>0){const f=1-Math.exp(-dt*7);R.position.lerp(_v,f);R.quaternion.slerp(_q1,f);INSP.ease=Math.max(0,INSP.ease-dt*1.6);}   // the box coming forward again
  else{R.position.copy(_v);R.quaternion.copy(_q1);}
  R.scale.setScalar(lerp(w.s,w.sBig,e));
  INSP.dim.material.uniforms.uA.value=INSP.parent?1:e;   // taking a thing out of the held box: the room stays dimmed
  if(w.obj.held)w.obj.held(e);   // the sticker stack fans out once it is in your hands
  INSP.rig.position.copy(camera.position);INSP.rig.quaternion.copy(camera.quaternion);
  INSP.lights.forEach(o=>{o.l.intensity=o.max*e*(w.heldLight||0);});
  const M2=w.obj.materials;if(M2&&M2.mirror){M2.mirror.envMapIntensity=1+e*.4;if(M2.edge)M2.edge.envMapIntensity=.9+e*.3;}   // the mirrors catch more light in your hands
  inspLayer(w,k>.14||!!INSP.parent);   // drawn over the room only once it is clear of the cabinet (or of the box in your hands)
  if(INSP.dir<0&&k===0&&INSP.parent){   // back into the box you are holding: the box is in your hands again
    const box=INSP.parent;R.position.copy(w.p);R.quaternion.copy(w.q);R.scale.setScalar(w.s);if(box.obj.adopt)box.obj.adopt(w.id,R);else box.obj.root.attach(R);   // the folder puts it back on the side it came from
    INSP.cur=box;INSP.parent=null;INSP.user.copy(INSP.pUser);INSP.dist=INSP.pDist;INSP.k=1;INSP.dir=1;INSP.ease=1;$('#insp').classList.add('on');inspCaption();return;}
  if(INSP.dir<0&&k===0){   // back on its shelf
    INSP.on=false;INSP.dir=0;INSP.cur=null;document.body.classList.remove('holding');R.position.copy(w.p);R.quaternion.copy(w.q);R.scale.setScalar(w.s);inspLayer(w,false);
    $('#insp').hidden=true;modalOpen=false;updateCursorUI();canvas.focus();}}

/* ============================================================
   OUTSIDE: sky, sea, terrain, mist, rain
   ============================================================ */
const moonTex=new THREE.TextureLoader().load('assets/moon.jpg');moonTex.colorSpace=THREE.SRGBColorSpace;   // the owner's own painted moon (pastel maria)
/* ---------- a moon lamp tucked into the south-east corner of the ceiling: a painted moon half sunk into the corner,
   glowing warm from within at night (it follows the floor lamp until switched by hand), with a soft halo on the walls around it ---------- */
const MOONLAMP={x:4.92-.11,y:2.9-.11,z:3.42-.11,r:.2},mlAct={type:'moonlamp',label:'月球燈'};
let moonLampOn=false;
// the lamp's face: a real moon's colouring — pale grey highlands, darker grey maria roughly where they lie on the near side, a few bright craters with rays
const mlTex=ctex(512,512,(g,w,h)=>{const R=rng(77);g.fillStyle='#D8D5CE';g.fillRect(0,0,w,h);
  for(let i=0;i<3500;i++){const v=R();g.fillStyle=v<.5?'rgba(150,146,138,.08)':'rgba(240,238,232,.10)';g.beginPath();g.arc(R()*w,R()*h,1+R()*5,0,7);g.fill();}   // highland mottling
  const mare=(x,y,rx,ry,a)=>{g.filter='blur(9px)';for(let k=0;k<18;k++){g.fillStyle='rgba(146,146,143,.035)';g.beginPath();g.ellipse((x+(R()-.5)*rx*.5)*w,(y+(R()-.5)*ry*.5)*h,rx*w*(.55+R()*.5),ry*h*(.55+R()*.5),a+(R()-.5)*.6,0,7);g.fill();}g.filter='none';};
  mare(.36,.30,.15,.12,.3);    // Imbrium
  mare(.57,.31,.07,.06,0);     // Serenitatis
  mare(.62,.45,.11,.09,.2);    // Tranquillitatis
  mare(.73,.38,.05,.045,0);    // Crisium
  mare(.24,.50,.14,.22,.1);    // Procellarum
  mare(.42,.62,.08,.06,0);     // Nubium
  mare(.66,.58,.06,.06,0);     // Fecunditatis / Nectaris
  mare(.48,.20,.12,.025,0);    // Frigoris
  const crater=(x,y,r,rays)=>{g.fillStyle='rgba(245,243,238,.55)';g.beginPath();g.arc(x*w,y*h,r*w,0,7);g.fill();g.fillStyle='rgba(170,167,160,.22)';g.beginPath();g.arc(x*w+r*w*.25,y*h+r*w*.2,r*w*.6,0,7);g.fill();
    if(rays)for(let k=0;k<rays;k++){const a=R()*6.28,l=(.08+R()*.18)*w;g.strokeStyle='rgba(240,238,232,.14)';g.lineWidth=1+R()*2;g.beginPath();g.moveTo(x*w,y*h);g.lineTo(x*w+Math.cos(a)*l,y*h+Math.sin(a)*l);g.stroke();}};
  crater(.45,.80,.016,22);crater(.30,.42,.012,10);crater(.38,.36,.009,6);   // Tycho, Copernicus, Kepler-ish
  for(let i=0;i<120;i++)crater(.12+R()*.76,.12+R()*.76,.002+R()*.006,0);});
const mlMat=new THREE.MeshToonMaterial({map:mlTex,gradientMap:gradMap,emissive:0xF2EEE6,emissiveMap:mlTex,emissiveIntensity:0});
{const g=new THREE.SphereGeometry(MOONLAMP.r,48,32),P=g.attributes.position,U=g.attributes.uv;
 for(let i=0;i<P.count;i++)U.setXY(i,.5+.47*P.getX(i)/MOONLAMP.r,.5+.47*P.getY(i)/MOONLAMP.r);   // the painted moon is a disc on black: project it straight onto the face
 const m=add(g,mlMat,MOONLAMP.x,MOONLAMP.y,MOONLAMP.z,scene,{act:mlAct,cast:false});m.lookAt(0,1.3,0);m.userData.noInk=true;}   // its face turned toward the room
const mlLight=new THREE.PointLight(0xF6E6CC,0,4.2,2);mlLight.position.set(MOONLAMP.x-.3,MOONLAMP.y-.25,MOONLAMP.z-.3);scene.add(mlLight);
const mlHaloMat=new THREE.ShaderMaterial({uniforms:{uA:{value:0},uC:{value:new THREE.Vector3(MOONLAMP.x,MOONLAMP.y,MOONLAMP.z)}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  polygonOffset:true,polygonOffsetFactor:-2,
  vertexShader:`varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader:`uniform float uA;uniform vec3 uC;varying vec3 vW;void main(){float d=length(vW-uC);float a=uA*mix(.6,1.,smoothstep(.2,.38,d))*exp(-pow(max(d-.2,0.),2.)/.32);gl_FragColor=vec4(vec3(1.,.93,.82)*a,1.);}`});   // the glow reaches right to the moon's edge (a gap there read as a dark ring) and swells a little further out, so the edge itself never flares into a bright rim
// three halo panels, 5 mm off their surfaces, each ending exactly where it meets its neighbour's panel: no overlap (a bright line) and no gap (a dark one)
add(new THREE.PlaneGeometry(1.5,1.5),mlHaloMat,4.915,2.895-.75,3.415-.75,scene,{ry:-Math.PI/2,cast:false,receive:false,ray:false});   // east wall
add(new THREE.PlaneGeometry(1.5,1.5),mlHaloMat,4.915-.75,2.895-.75,3.415,scene,{ry:Math.PI,cast:false,receive:false,ray:false});       // south wall
add(new THREE.PlaneGeometry(1.5,1.5),mlHaloMat,4.915-.75,2.895,3.415-.75,scene,{rx:Math.PI/2,cast:false,receive:false,ray:false});     // ceiling
const skyU={uMetA:{value:new THREE.Vector3(0,1,0)},uMetB:{value:new THREE.Vector3(0,1,0)},uMet:{value:new THREE.Vector2(0,0)},uMoonTex:{value:moonTex},uMoonDir:{value:new THREE.Vector3(-.5,.36,-.79).normalize()},uMoonVis:{value:0},uMoonT:{value:new THREE.Vector3(1,0,0)},uMoonB:{value:new THREE.Vector3(0,1,0)},uMoonL:{value:new THREE.Vector3(0,0,1)},uMoonFrac:{value:1},
  uCloud:{value:.2},uCloudDark:{value:0},uCellDir:{value:new THREE.Vector3(0,.3,-1).normalize()},uCellAmt:{value:0},uCurtain:{value:0},uFlash:{value:0},uTop:{value:new THREE.Color()},uHor:{value:new THREE.Color()},uBot:{value:new THREE.Color()},uSunDir:{value:new THREE.Vector3(0,.2,-1)},uSunCol:{value:new THREE.Color()},uStars:{value:0},uSunVis:{value:1},uDeep:{value:new THREE.Color()},uTime:{value:0}};
skyU.uTideS={value:0};skyU.uTideWet={value:0};skyU.uSurf={value:1};
skyU.uCirrus={value:0};skyU.uCloudScale={value:1};   // high wispy cirrus on some days, and how big the everyday clouds are
skyU.uBow={value:0};skyU.uBowDir={value:new THREE.Vector3(0,-.3,-1).normalize()};skyU.uMirage={value:0};skyU.uPatch={value:new THREE.Vector4(0,-200,50,0)};skyU.uTears={value:0};skyU.uGap={value:new THREE.Vector4(0,1,0,0)};   // sea events: rainbow, mirage, a sunlit patch of sea, blue tears
skyU.uSkyT={value:0};skyU.uWind={value:new THREE.Vector2(.006,.0018)};skyU.uWindOff={value:new THREE.Vector2(0,0)};   // the sky's clock (seconds since Taipei midnight, so the clouds follow the real time of day) and the wind that carries them   // fair-weather cumulus on the horizon, high wispy cirrus, and how big the everyday clouds are (all drift slowly from day to day)   // tide: how far the waterline has moved up (+) or down (-) the beach, in metres; the highest line it reached lately; how rough the surf is
const SKY_FRAG=`uniform sampler2D uMoonTex;uniform vec3 uTop,uHor,uBot,uSunDir,uSunCol,uMoonDir,uMoonT,uMoonB,uMoonL,uCellDir;uniform float uStars,uSunVis,uMoonVis,uMoonFrac,uCloud,uCloudDark,uCellAmt,uCurtain,uFlash;varying vec3 vDir;
uniform float uTime;uniform vec3 uMetA,uMetB;uniform vec2 uMet;uniform float uCirrus,uCloudScale,uSkyT;uniform vec2 uWind,uWindOff;uniform float uBow,uMirage;uniform vec3 uBowDir;uniform vec4 uGap;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*vn(p);p*=2.03;a*=.5;}return v;}
void main(){vec3 d=normalize(vDir);float h=d.y;float gt=pow(clamp(h,0.,1.),.55);gt=gt*gt*(3.-2.*gt)*.35+gt*.65;vec3 col=mix(uHor,uTop,gt);   // one smooth blend, no stepped bands
col=mix(col,uBot,1.-smoothstep(-.25,0.,h));
float sd=max(dot(d,uSunDir),0.);col+=uSunCol*(pow(sd,6.)*.16+pow(sd,80.)*.13+pow(sd,500.)*.16)*uSunVis;   // one soft glow that fades smoothly outward, no rings
float lum0=clamp(dot(uHor,vec3(.33))*1.4,0.,1.);
// cirrus: on some days thin high streaks combed out by the wind, behind every other cloud
if(uCirrus>.01&&h>0.){vec2 cw=d.xz/(d.y+.35)*.9+uWindOff*.7+vec2(3.7,1.1);
  vec2 cr=vec2(cw.x*.83-cw.y*.56,cw.x*.56+cw.y*.83);
  float ci=fbm(vec2(cr.x*.55,cr.y*5.5))*fbm(cr*1.6+3.1);
  float cim=smoothstep(.2,.4,ci)*smoothstep(.03,.3,h)*uCirrus*(1.-uCloudDark);
  vec3 cic=mix(uHor,vec3(1.,.98,.95),.55*lum0)+uSunCol*pow(sd,4.)*.25*uSunVis;
  col=mix(col,cic,cim*.5);}
vec2 cu=d.xz/(d.y+.12)*1.3*uCloudScale+uWindOff;
cu+=(vec2(fbm(cu*.32+vec2(uSkyT*.00005,0.)),fbm(cu*.32+vec2(5.2,-uSkyT*.00004)))-.5)*1.8;   // the clouds slowly gather, stretch and break apart, not just slide
float cl=fbm(cu);
// cloud cover follows the weather; a passing rain cell piles up thick dark cloud around its direction
float cellK=uCellAmt*smoothstep(.35,.95,dot(d,uCellDir));
float thr=mix(.7,.33,clamp(uCloud+cellK*.6,0.,1.));
float gHole=0.,gBank=0.;
if(uGap.w>.001){vec2 gq=d.xz/(d.y+.12)-uGap.xz/(uGap.y+.12);vec2 wd=normalize(uWind+1e-5);gq=vec2(dot(gq,wd),dot(gq,vec2(-wd.y,wd.x)));   // measured on the cloud layer itself, stretched along the wind
  float gr=length(gq*vec2(.62,1.25))+(fbm(cu*1.4)-.5)*.34+(fbm(cu*4.1)-.5)*.08;   // ragged, shaped by the clouds' own texture
  gHole=1.-smoothstep(.05,.2,gr);gBank=1.-smoothstep(.12,.85,gr);cl+=uGap.w*.26*gBank;}   // a heavy bank of cloud, torn open in one place
float cm=smoothstep(thr,thr+.09,cl+cellK*.12)*smoothstep(-.02,.18,h);
cm*=1.-uGap.w*gHole*.96;
float lum=clamp(dot(uHor,vec3(.33))*1.4,0.,1.);vec3 cc=mix(uHor*.9,vec3(1.,.97,.92),.6*lum)+uSunCol*pow(sd,5.)*.35*uSunVis*(1.-uCloudDark);cc*=.92+.08*step(thr+.1,cl);
cc*=mix(1.,.52,clamp(uCloudDark*.8+cellK*.7,0.,1.)*smoothstep(thr,thr+.28,cl));   // heavy cores go grey
{float toward=fbm(cu+normalize(uSunDir.xz+1e-5)*.09);cc*=mix(1.,mix(1.1,.86,smoothstep(-.06,.08,toward-cl)),uSunVis*(1.-uCloudDark)*.8);}   // edges facing the sun catch the light, the far side falls into shade
if(uGap.w>.001){float thin=1.-smoothstep(thr,thr+.22,cl);cc*=1.-.2*uGap.w*gBank*(1.-thin);cc+=uSunCol*.6*uGap.w*gBank*gBank*thin;col+=uSunCol*.07*uGap.w*gHole;}   // thick cloud darker underneath; only its thin, torn edges near the break catch the sun
col=mix(col,cc,cm*.92);
// rain hanging under a distant cell, streaking down to the sea horizon
vec2 dz=normalize(d.xz+1e-5),cz=normalize(uCellDir.xz+1e-5);
float side=smoothstep(.86,.985,dot(dz,cz)),hang=smoothstep(.24,.02,h)*smoothstep(-.03,.01,h);
float streak=.55+.45*fbm(vec2(atan(d.x,-d.z)*90.,h*7.-uTime*1.3));
col=mix(col,cc*.78,side*hang*streak*uCurtain*.8);
// lightning lights the clouds from inside, strongest toward the storm
col+=vec3(.85,.88,1.)*uFlash*(.2+.8*cm)*(.35+.65*smoothstep(.3,.95,dot(d,uCellDir)));
// a rainbow after the rain: the primary bow (red outside), a faint secondary (colours reversed), the sky a touch brighter inside the bow
if(uBow>.001){float th=acos(clamp(dot(d,uBowDir),-1.,1.));
  vec3 bu=normalize(cross(uBowDir,vec3(0.,1.,0.))),bv=cross(bu,uBowDir);float ang=atan(dot(d,bv),dot(d,bu));
  float side=smoothstep(-.55,.85,dot(normalize(uBowDir.xz+1e-4),normalize(d.xz+1e-4)));
  float curtain=uBow*side*smoothstep(.6,.02,h)*smoothstep(-.03,.02,h)*(.85+.15*vn(vec2(atan(d.x,-d.z)*18.,h*2.5)));   // the rain moving off: a soft grey veil on that side of the sky
  col=mix(col,mix(uHor,vec3(.5,.55,.62),.55)*.92,curtain*.42);
  float t1=(th-.703)/.034,t2=(th-.889)/.05;
  vec3 c1=clamp(abs(fract((1.-t1)*.8+vec3(1.,2./3.,1./3.))*6.-3.)-1.,0.,1.),c2=clamp(abs(fract(t2*.8+vec3(1.,2./3.,1./3.))*6.-3.)-1.,0.,1.);
  float m1=smoothstep(0.,.22,t1)*smoothstep(1.,.78,t1),m2=smoothstep(0.,.25,t2)*smoothstep(1.,.75,t2);
  float seg=smoothstep(.32,.62,fbm(vec2(ang*2.1+3.,uSkyT*.0002)));                                   // only where the falling rain is thick enough
  float k=uBow*side*mix(1.,.28,smoothstep(.04,.5,h))*smoothstep(-.01,.025,h)*(.2+.8*seg);           // strongest low down, fading up the arc
  float alex=smoothstep(.737,.75,th)*(1.-smoothstep(.876,.89,th));col*=1.-.06*alex*k;
  col+=(mix(c1,vec3(1.),.08)*m1*.34+mix(c2,vec3(1.),.2)*m2*.06+vec3(.045,.045,.04)*smoothstep(.70,.5,th)*curtain/max(uBow,.001))*k;}
// mirage: the horizon line shimmers and lifts a little
if(uMirage>.001){float hb=exp(-pow((h-.006)/.007,2.));float w=vn(vec2(atan(d.x,-d.z)*90.,uTime*.9))*.6+vn(vec2(atan(d.x,-d.z)*300.,uTime*2.3))*.4;col=mix(col,uHor*1.08+vec3(.02),uMirage*hb*(.25+.5*w));}
col+=uSunCol*smoothstep(.9988,.99905,sd)*3.*uSunVis*(1.-cm*.8);
if(uStars>.01&&h>0.){vec3 q=floor(d*640.);float s=hash(q);col+=vec3(step(.99938,s))*uStars*smoothstep(0.,.25,h)*(.45+.65*hash(q+1.))*(1.-cm);}   // clouds hide the stars behind them   // finer cells: each star about half the size, same count
// a shooting star: a thin streak along a great circle, brightest at its head, fading toward the tail; hidden behind cloud
if(uMet.y>0.&&h>0.){vec3 hd=normalize(mix(uMetA,uMetB,uMet.x)),tl=normalize(mix(uMetA,uMetB,max(uMet.x-.24,0.)));
  vec3 ab=hd-tl;float s=clamp(dot(d-tl,ab)/max(dot(ab,ab),1e-7),0.,1.);float dd=length(d-(tl+ab*s));
  float wT=mix(.00035,.0009,s);   // a hair-thin tail that tapers to nothing
  float streakM=exp(-dd*dd/(wT*wT))*pow(s,2.2)+exp(-dot(d-hd,d-hd)/(.0011*.0011))*.6;
  col+=vec3(1.,.97,.9)*streakM*uMet.y*(1.-cm)*smoothstep(0.,.06,h);}
// the moon with its real phase: the lit part faces the sun, the dark part keeps a faint earthshine
float md=dot(d,uMoonDir);
col+=vec3(.75,.8,.95)*pow(max(md,0.),900.)*.14*uMoonVis*(.25+.75*uMoonFrac)*(1.-cm*.8);
const float MR=.02;
if(md>.999){vec2 muv=vec2(dot(d,uMoonT),dot(d,uMoonB))/sin(MR);float r2=dot(muv,muv);
  if(r2<1.){vec3 n=vec3(muv,sqrt(1.-r2));float lit=smoothstep(-.05,.07,dot(n,uMoonL));vec3 paint=texture2D(uMoonTex,muv*.5+.5).rgb;   // real maria and craters, slightly darker toward the limb
    vec3 mc=paint*1.18,dark=col+paint*.05;float edge=smoothstep(1.,.97,r2);   // the painting itself, lit by the real phase; the night side keeps a faint tint of it
   
    col=mix(col,mc,lit*edge*uMoonVis*(1.-cm*.85));}}   // only the lit part is drawn; the shadowed part simply isn't there
col+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;   // tiny dither so the gradient never shows steps
 gl_FragColor=vec4(col,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
const sky=new THREE.Mesh(new THREE.SphereGeometry(900,48,24),new THREE.ShaderMaterial({uniforms:skyU,side:THREE.BackSide,depthWrite:false,
  vertexShader:`varying vec3 vDir;void main(){vDir=position;vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=p.xyww;}`,fragmentShader:SKY_FRAG}));
sky.renderOrder=-1;sky.frustumCulled=false;scene.add(sky);
const SHORE_GLSL='(-28.+3.5*sin(x*.031+.7)+1.8*sin(x*.083+2.1)+.7*sin(x*.19+.4))';   // gentle bays and points
const shoreZ=x=>-28+3.5*Math.sin(x*.031+.7)+1.8*Math.sin(x*.083+2.1)+.7*Math.sin(x*.19+.4);
const sea=new THREE.Mesh(new THREE.PlaneGeometry(3000,3000),new THREE.ShaderMaterial(Object.assign({uniforms:skyU,
  vertexShader:`varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader:`uniform vec3 uTop,uHor,uSunDir,uSunCol,uDeep,uMoonDir;uniform float uSunVis,uTime,uMoonVis,uMoonFrac,uCloud,uTideS,uSurf;varying vec3 vW;uniform vec4 uPatch;uniform float uTears,uMirage;
  float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*vn(p);p*=2.07;a*=.5;}return v;}
  float shoreZ(float x){return ${SHORE_GLSL};}
  void main(){vec3 v=normalize(cameraPosition-vW);vec2 p=vW.xz;vec2 g=vec2(0.);float t=uTime;
  float dist=length(p-cameraPosition.xz);
  // wind sea: many short waves from a fan of directions, bent by a slow warp, so no line runs straight across the view.
  // long swells are gentle (real swell is almost flat to the eye); detail fades out with distance so far water reads as a smooth sheen.
  vec2 q=p+(vec2(fbm(p*.045+vec2(t*.012,0.)),fbm(p*.045+vec2(7.3,-t*.01)))-.5)*16.;
  float ang=1.75,k=.32,amp=.024*mix(.75,1.5,clamp(uSurf-.6,0.,1.));   // rougher water in wind and rain
  for(int i=0;i<9;i++){float fi=float(i);float a=ang+sin(fi*2.39+1.1)*.85;vec2 dd=vec2(cos(a),sin(a));
    float ph=fi*1.93+fbm(q*.02*k+fi)*6.2832;
    float w=dot(dd,q)*k+ph-t*sqrt(9.8*k);
    float fade=1.-smoothstep(14.,75.,dist*k);
    g+=dd*k*amp*(cos(w)+.35*cos(2.*w+.7))*fade;
    k*=1.38;amp*=.86;}
  float rip=1.-smoothstep(10.,38.,dist);
  g+=.05*(vec2(fbm(q*.9+vec2(t*.21,0.)),fbm(q*.9+vec2(5.,-t*.17)))-.5)*rip;   // fine wind ripples, faded with distance so they never shimmer
  g+=.035*(vec2(fbm(q*.12+vec2(0.,t*.03)),fbm(q*.12+vec2(3.,t*.025)))-.5)*(1.-smoothstep(60.,240.,dist));   // broad soft patches: wind gusts dull or roughen the surface
  g*=1.-smoothstep(60.,300.,dist)*.85;
  vec3 n=normalize(vec3(-g.x,1.,-g.y));float fr=.02+.98*pow(1.-max(dot(n,v),0.),5.);
  vec3 r=reflect(-v,n);vec3 sk=mix(uHor,uTop,pow(clamp(r.y,0.,1.),.55));
  float lk=clamp(sqrt(dot(uHor,vec3(.3,.59,.11)))*1.6,0.,1.);   // how much light there is: ~1 by day, low at night
  float nightDim=mix(.42,1.,lk);      // at night the water swallows most of the sky's glow, rain or clear alike
  sk*=nightDim;
  vec3 col=mix(uDeep,sk,fr);
  float sd=vW.z-shoreZ(vW.x)-uTideS;   // 0 at the waterline (which moves with the tide), negative out to sea
  float shallow=smoothstep(-18.,0.,sd);
  col=mix(col,mix(mix(uDeep,vec3(dot(uDeep,vec3(.33))),1.-lk),sk,.5)*1.2+vec3(.0,.03,.022)*lk,shallow*.45);   // lighter, slightly green over the sand bar; at night only a touch lighter, never neon blue
  float spark=smoothstep(.72,.9,fbm(p*2.3+vec2(t*.6,t*.4)));
  col+=uSunCol*(pow(max(dot(r,uSunDir),0.),140.)*1.1+pow(max(dot(r,uSunDir),0.),18.)*spark*.6)*uSunVis;
  if(uPatch.w>.001){float pd=length(p-uPatch.xy)/(uPatch.z*1.3)+(fbm(p*.03+vec2(t*.01,0.))-.5)*.5;float pm=uPatch.w*(1.-smoothstep(.15,1.,pd));   // sun through a gap in the cloud: where the shafts land the water turns silver and glitters
    float gl=smoothstep(.55,.85,fbm(p*2.6+vec2(t*.9,t*.6)))*.7+spark*.6;
    col=mix(col,mix(uHor*1.12,vec3(1.,.985,.95),.55)*lk,pm*.62);col+=uSunCol*(.9*gl+.12)*pm*lk;}
  float ml=max(dot(r,uMoonDir),0.),mlit=pow(uMoonFrac,1.6);   // how much of the moon is lit: nothing at new moon, all of it at full
  col+=vec3(.95,.92,.8)*(pow(ml,600.)*.16+pow(ml,90.)*spark*.09)*uMoonVis*mlit;   // moon path, broken by ripples, as bright as the moon's phase allows
  // surf: fronts roll in parallel to the shore, crest, and break into lacy foam over the last dozen metres
  float zone=smoothstep(-17.*uSurf,-7.*uSurf,sd)*(1.-smoothstep(-.6,.2,sd));   // the surf zone widens when the sea is rough
  float wob=fbm(vec2(vW.x*.035,t*.04))*1.4;
  float ph=fract(sd*.105-t*.085+wob);
  float crest=smoothstep(.0,.03,ph)*(1.-smoothstep(.03,.075,ph));                       // the white lip of each breaker
  float trail=smoothstep(.0,.04,ph)*(1.-smoothstep(.04,.32,ph));                         // churned foam left behind it
  float broken=smoothstep(.18,.5,fbm(vec2(vW.x*.09-t*.03,floor(sd*.105-t*.085+wob)*3.1)));   // breakers break in pieces along the shore
  float lace=fbm(vec2(vW.x*.85,sd*2.4-t*.55));
  float fine=fbm(vec2(vW.x*2.6,sd*5.-t*.4));
  float foamLip=crest*broken*smoothstep(.22,.48,lace+.1*fine);
  float foamTrail=trail*broken*smoothstep(.42,.62,lace+.18*fine);
  float resid=smoothstep(.55,.75,fbm(vec2(vW.x*.32+t*.03,sd*.6-t*.12)))*smoothstep(.42,.62,lace)*.65;   // drifting scraps between breakers
  float edgeWash=smoothstep(-3.2,-.4,sd)*smoothstep(.35,.6,lace+.25*fine)*.75;                    // white water where the last of each wave spends itself
  float foamA=clamp((foamLip*1.15+foamTrail*.8)*mix(.8,1.25,clamp(uSurf-.6,0.,1.))+resid*(.35+.65*shallow)*uSurf+edgeWash,0.,1.)*zone;
  vec3 foam=mix(uHor*1.4,vec3(1.,.985,.95),.62)*mix(.035,1.,lk*lk)*mix(vec3(.86,.9,1.),vec3(1.),lk)+vec3(.55,.56,.6)*.06*uMoonVis*pow(uMoonFrac,1.6);   // foam only catches what light there is: soft grey-blue under the moon
  col=mix(col,foam,foamA*(1.-smoothstep(70.,190.,dist))*mix(.45,.9,lk));
  if(uTears>.001){float near=1.-smoothstep(45.,150.,dist);float flick=.45+.55*smoothstep(.25,.75,fbm(vec2(vW.x*.35+t*.22,sd*.5-t*.35)));   // blue tears: where a wave breaks it lights up, brightest at the lip, a deep blue haze behind
    float crest=(foamLip*1.6+edgeWash*1.1)*zone*near,trailG=(foamTrail+resid*.6)*zone*near;
    col+=(vec3(.42,.95,1.)*crest*flick*.85+vec3(.02,.3,.9)*(trailG*.5+crest*.35)*(.6+.4*flick))*uTears;}
  // the last few metres: the water is only centimetres deep, so the wet sand shows through and the edge has no hard line
  float depth=max(-sd,0.)/15.;                                   // the beach under the tide is a 1:15 slope
  float ragged=(fbm(vec2(vW.x*.6,sd*1.3-t*.2))-.5)*.08+(fbm(vec2(vW.x*2.1,t*.5))-.5)*.03;
  float clear=1.-smoothstep(0.,.3,depth+ragged);                // 1 right at the edge, 0 once it is ~30 cm deep
  col=mix(col,mix(col,vec3(.62,.72,.66)*mix(.05,1.,lk*lk),.35*mix(.3,1.,lk)),clear*.8);   // shallow water over sand: paler, a little green; at night it just goes dark with the sand
  float alpha=max(1.-clear*.92,clamp(foamA*(1.-smoothstep(70.,190.,dist))*mix(.45,.9,lk)*1.4,0.,1.));   // foam stays solid white
  col=mix(col,uHor*mix(nightDim,1.,.35),smoothstep(200.,900.,dist));
  if(uMirage>.001){float w=vn(vec2(vW.x*.02+t*.15,dist*.03-t*.6));col=mix(col,uHor*1.1+vec3(.02,.03,.04),uMirage*smoothstep(350.,750.,dist)*(.3+.45*smoothstep(.35,.75,w)));}   // mirage: far water turns to shimmering sky
  gl_FragColor=vec4(col,alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }`},NOT_MOUNTAIN,{transparent:true})));
sea.rotation.x=-Math.PI/2;sea.position.y=-6;scene.add(sea);
/* wind for the mountain plants: tips sway more than the base, gusts roll across the slope */
const WIND={uTime:{value:0},uGust:{value:1}};
function windMaterial(key,amp){const m=new THREE.MeshToonMaterial(Object.assign({vertexColors:true,gradientMap:gradMap,flatShading:true},ONLY_MOUNTAIN));
  m.customProgramCacheKey=()=>'wind';   // every plant shares one shader program (its sway, uAmp, is a uniform): fewer programs to compile when the page opens
  m.onBeforeCompile=sh=>{sh.uniforms.uTime=WIND.uTime;sh.uniforms.uGust=WIND.uGust;sh.uniforms.uAmp={value:amp};
    sh.vertexShader='uniform float uTime;uniform float uGust;uniform float uAmp;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vec2 ip=vec2(0.);
      #ifdef USE_INSTANCING
        ip=vec2(instanceMatrix[3].x,instanceMatrix[3].z);
      #endif
      float hh=max(position.y,0.);
      float gust=.55+.45*sin(uTime*.35+ip.x*.02-ip.y*.015);
      float w=(sin(uTime*1.25+ip.x*.13+ip.y*.09)*.65+sin(uTime*2.6+ip.x*.37)*.22+sin(uTime*4.1+ip.y*.51)*.08)*gust*uGust;
      transformed.x+=w*uAmp*hh*hh;
      transformed.z+=w*uAmp*.45*hh*hh*sin(ip.x);`);};
  return m;}
const WIND_AMP={grass:.13,fern:.01,broadA:.0022,broadB:.0018,cedar:.0012};

let coastMat=null;
let natureTick=null;   // the cherry, wildflowers and butterflies outside the mountain window (set up with the forest)
/* Two worlds share one sky.
   Sea world: the coast under the house and the open ocean, seen everywhere except through the mountain window.
   Mountain world: meadow, valley and layered ridges, drawn only inside the mountain window (stencil). */
scene.fog=new THREE.Fog(0xdbe7ee,30,420);
function terrainH(x,z){ // a wide beach: dry sand by the house, a smooth 1:15 tidal slope the sea climbs and leaves twice a day, then a firm (1:8) drop into deeper water
  const s=z-shoreZ(x);   // metres landward of the mean waterline
  let h=s>10?lerp(-6+10/15,-5.35,smooth(10,20,s)):s>-4?-6+s/15:Math.max(-8,-6-4/15+(s+4)*.125);
  h+=smooth(30,140,z)*(9+6*Math.sin(x*.035));
  h+=Math.sin(x*.31)*Math.cos(z*.27)*.12*smooth(-20,-12,z);   // soft dunes only up near the house, never at the waterline
  return h;}
function mountainH(x,z){ // north of the mountain window
  const d=-z-3.5;
  let h=-1.4-4*smooth(6,32,d);
  h+=smooth(22,70,d)*(15+7*Math.sin(x*.045+1.2)+4*Math.sin(x*.11+.3));
  h+=smooth(65,150,d)*(28+14*Math.sin(x*.022+2.)+6*Math.sin(x*.07));
  h+=smooth(140,330,d)*(56+26*Math.sin(x*.012+.4)+8*Math.sin(x*.05));
  h+=Math.sin(x*.3)*Math.cos(z*.27)*.35+Math.sin(x*.07+z*.05)*1.2*smooth(10,40,d);
  return h;}
function paintTerrain(geo,hf,colorAt){const P=geo.attributes.position,col=new Float32Array(P.count*3),c=new THREE.Color();
  for(let i=0;i<P.count;i++){const x=P.getX(i),z=P.getZ(i),h=hf(x,z);P.setY(i,h);colorAt(c,h,x,z);
    const v=.92+Math.sin(x*1.7)*Math.cos(z*1.3)*.08;col[i*3]=c.r*v;col[i*3+1]=c.g*v;col[i*3+2]=c.b*v;}
  geo.setAttribute('color',new THREE.BufferAttribute(col,3));geo.computeVertexNormals();return geo;}
(function terrain(){
  const sand=new THREE.Color(0xD8C8A6),grass=new THREE.Color(0x8A9768);
  const wetSand=new THREE.Color(0xC4B08C),drySand=new THREE.Color(0xE6D6B4);
  const coast=paintTerrain(new THREE.PlaneGeometry(700,700,240,240).rotateX(-Math.PI/2),terrainH,(c,h,x,z)=>{c.copy(drySand).lerp(wetSand,smooth(7,1.5,z-shoreZ(x))).lerp(grass,smooth(-5.3,-3,h));});
  coastMat=new THREE.MeshToonMaterial(Object.assign({vertexColors:true,flatShading:true,gradientMap:gradMap},NOT_MOUNTAIN));
  coastMat.onBeforeCompile=sh=>{sh.uniforms.uTime=skyU.uTime;sh.uniforms.uTears=skyU.uTears;sh.uniforms.uTideS=skyU.uTideS;sh.uniforms.uTideWet=skyU.uTideWet;sh.uniforms.uSurf=skyU.uSurf;
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWp;')
      .replace('#include <project_vertex>','#include <project_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
uniform float uTime,uTideS,uTideWet,uSurf,uTears;varying vec3 vWp;
float sh2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float svn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sh2(i),sh2(i+vec2(1,0)),f.x),mix(sh2(i+vec2(0,1)),sh2(i+vec2(1,1)),f.x),f.y);}
float sfbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*svn(p);p*=2.07;a*=.5;}return v;}
float sShore(float x){return ${SHORE_GLSL};}`)
    .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(.1,.58,1.)*tearsK*uTears;')   // blue tears glowing in the swash
    .replace('#include <color_fragment>',`#include <color_fragment>
float tearsK=0.;
{ // swash: each wave runs up the sand with a pale foamy front, pauses, slides back leaving foam scraps and a dark wet band
  float x=vWp.x,t=uTime,sd=vWp.z-sShore(x)-uTideS;
  { // sand the falling tide has just uncovered: dark and damp, drying slowly up the beach
    float band=max(uTideWet,0.)+.6;
    float damp=step(-.5,sd)*(1.-smoothstep(band*.55,band,sd))*smoothstep(-.5,.6,sd+.6);
    damp*=.55+.45*sfbm(vec2(x*.35,sd*.8));
    diffuseColor.rgb*=1.-.26*damp;
    // sand under the sea: wet-dark and tinted by the water above it, deeper = more sea colour
    float under=smoothstep(.3,-1.2,sd);
    vec3 seaBed=mix(diffuseColor.rgb*.66,vec3(.36,.5,.5)*dot(diffuse,vec3(.333))*1.15,.25+.45*smoothstep(-.5,-6.,sd));
    diffuseColor.rgb=mix(diffuseColor.rgb,seaBed,under);}
  if(sd>-2.&&sd<7.5){
    float seed=sfbm(vec2(x*.05,3.))*2.+sfbm(vec2(x*.013,7.));
    float cyc=fract(t*.075+seed),wave=floor(t*.075+seed);
    float reach=(1.8+3.4*sfbm(vec2(x*.09,wave*1.7))*(.7+.3*sfbm(vec2(x*.02,wave*.9+4.))))*mix(.85,1.35,clamp(uSurf-.6,0.,1.));
    float up=cyc<.28?sin(cyc/.28*1.5708):(cyc<.36?1.:1.-smoothstep(.36,1.,cyc));
    float edge=-1.2+(reach+1.2)*up+.35*(sfbm(vec2(x*.7,t*.25+wave))-.5)+.15*(sfbm(vec2(x*2.2,wave))-.5);
    float water=1.-smoothstep(edge-.2,edge+.04,sd);
    float lace=smoothstep(.35,.65,sfbm(vec2(x*1.4,sd*3.-t*.8)));
    float adv=1.-smoothstep(.26,.4,cyc);
    float lipW=mix(.55,1.15,adv);
    float lip=smoothstep(edge-lipW,edge-.15,sd)*(1.-smoothstep(edge-.05,edge+.06,sd));
    float foam=lip*mix(.55,1.,smoothstep(.28,.6,lace))*mix(.7,1.,adv);
    foam=max(foam,adv*smoothstep(edge-3.,edge-lipW,sd)*(1.-smoothstep(edge-lipW*.6,edge-.1,sd))*smoothstep(.42,.66,lace+.2*sfbm(vec2(x*2.4,sd*4.-t)))*.75);
    foam=max(foam,(1.-adv)*water*smoothstep(.58,.75,sfbm(vec2(x*1.9,sd*2.2+t*.35)))*(1.-smoothstep(.5,1.,cyc))*smoothstep(edge-2.5,edge-.3,sd)*.8);
    float reachP=(1.8+3.4*sfbm(vec2(x*.09,(wave-1.)*1.7))*(.7+.3*sfbm(vec2(x*.02,(wave-1.)*.9+4.))))*mix(.85,1.35,clamp(uSurf-.6,0.,1.));
    float topN=-1.2+(reach+1.2)*(cyc<.28?up:1.),topP=-1.2+(reachP+1.2);
    float wetN=(1.-smoothstep(topN-.3,topN+.25,sd))*mix(1.,.4,smoothstep(.4,1.,cyc))*step(.02,cyc);
    float wetP=(1.-smoothstep(topP-.3,topP+.25,sd))*.4*(1.-smoothstep(0.,.45,cyc));
    float wet=max(wetN,wetP)*(1.-water);
    float thin=smoothstep(edge-.05,edge-1.8,sd);
    vec3 base=diffuseColor.rgb;
    base*=1.-.3*wet;                                                    // damp sand: darker
    vec3 sheet=mix(base*.68,vec3(.33,.47,.5)*diffuse,.3+.35*thin);   // follows the sand's own night darkening              // a thin layer of sea water over the sand
    base=mix(base,sheet,water*(.8+.2*thin));
    float nightLift=mix(2.4,1.,smoothstep(.1,.6,dot(diffuse,vec3(.333))));   // in the dark, foam still reads a step brighter than the sand
    base=mix(base,vec3(1.,.99,.96)*diffuse*nightLift,clamp(foam,0.,1.)*.95);              // foam is the brightest thing on the beach, day or night
    diffuseColor.rgb=base;tearsK=clamp(foam,0.,1.)*(.4+.9*lip)*(.55+.45*smoothstep(.3,.7,sfbm(vec2(x*.4+t*.3,t*.2))));}}`);};
  scene.add(new THREE.Mesh(coast,coastMat));
  // swash ribbon: follows the sand just above it from 1.5 m out to 6 m up the beach
  {const xs=[],X0=-170,X1=170,STEP=1,ROWS=[-1.5,-.5,0,.5,1,1.5,2,2.5,3,3.5,4,5,6];const pos=[],sdA=[],idx=[];
   for(let x=X0;x<=X1;x+=STEP)for(const sd of ROWS){const z=shoreZ(x)+sd;pos.push(x,terrainH(x,z)+.045,z);sdA.push(sd);}
   const R=ROWS.length,C=(X1-X0)/STEP+1;for(let i=0;i<C-1;i++)for(let j=0;j<R-1;j++){const a=i*R+j,b=a+R;idx.push(a,b,a+1,b,b+1,a+1);}
   const gq=new THREE.BufferGeometry();gq.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));gq.setAttribute('aSd',new THREE.Float32BufferAttribute(sdA,1));gq.setIndex(idx);
   const sw=new THREE.Mesh(gq,new THREE.ShaderMaterial(Object.assign({uniforms:skyU,transparent:true,depthWrite:false,
     vertexShader:`attribute float aSd;varying float vSd;varying vec3 vW;void main(){vSd=aSd;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
     fragmentShader:`uniform vec3 uHor,uTop,uSunCol;uniform float uTime,uSunVis;varying float vSd;varying vec3 vW;
     float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
     float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
     float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*vn(p);p*=2.07;a*=.5;}return v;}
     void main(){float t=uTime,x=vW.x;
       // each stretch of beach gets its own rhythm: a quick uprush, a pause, a slower backwash that leaves foam and a glossy wet band behind
       float seed=fbm(vec2(x*.05,3.))*2.+fbm(vec2(x*.013,7.));
       float cyc=fract(t*.075+seed);float wave=floor(t*.075+seed);
       float reach=1.8+3.4*fbm(vec2(x*.09,wave*1.7))*(.7+.3*fbm(vec2(x*.02,wave*.9+4.)));   // every wave reaches a different height, and differently along the beach
       float up=cyc<.28?sin(cyc/.28*1.5708):(cyc<.36?1.:1.-smoothstep(.36,1.,cyc));
       float edge=-1.2+(reach+1.2)*up+.35*(fbm(vec2(x*.7,t*.25+wave))-.5)+.15*(fbm(vec2(x*2.2,wave))-.5);   // a ragged, wandering front
       float water=1.-smoothstep(edge-.2,edge+.04,vSd);
       float lk=clamp(sqrt(dot(uHor,vec3(.3,.59,.11)))*1.6,0.,1.);float lightK=mix(.16,1.,lk);
       float lace=smoothstep(.35,.65,fbm(vec2(x*1.4,vSd*3.-t*.8)));
       // the advancing front is a bright, bubbly lip; when the water turns back the lip thins and breaks up
       float advancing=1.-smoothstep(.26,.4,cyc);
       float lipW=mix(.55,1.15,advancing);
       float lip=smoothstep(edge-lipW,edge-.15,vSd)*(1.-smoothstep(edge-.05,edge+.06,vSd));
       float lipA=lip*mix(.55,1.,smoothstep(.28,.6,lace))*mix(.65,1.,advancing);   // a continuous pale line that frays a little, strongest while it runs up
       // the churned water just behind the running front
       float bore=advancing*smoothstep(edge-3.,edge-lipW,vSd)*(1.-smoothstep(edge-lipW*.6,edge-.1,vSd))*smoothstep(.42,.66,lace+.2*fbm(vec2(x*2.4,vSd*4.-t)))*.75;
       lipA=max(lipA,bore);
       // foam scraps left behind on the backwash, drifting seaward and fading
       float scraps=(1.-advancing)*water*smoothstep(.58,.75,fbm(vec2(x*1.9,vSd*2.2+t*.35)))*(1.-smoothstep(.5,1.,cyc))*smoothstep(edge-2.5,edge-.3,vSd);
       // wet band: sand the water just left stays dark and shiny, drying out until the next wave
       // continuous across wave changes: the band left by the previous wave keeps drying while the next one climbs
       float reachPrev=1.8+3.4*fbm(vec2(x*.09,(wave-1.)*1.7))*(.7+.3*fbm(vec2(x*.02,(wave-1.)*.9+4.)));
       float topNow=-1.2+(reach+1.2)*(cyc<.28?up:1.),topPrev=-1.2+(reachPrev+1.2);
       float dryNow=mix(1.,.35,smoothstep(.4,1.,cyc)),dryPrev=.35*(1.-smoothstep(0.,.45,cyc));
       float wetN=1.-smoothstep(topNow-.3,topNow+.25,vSd),wetP=1.-smoothstep(topPrev-.3,topPrev+.25,vSd);
       float wet=max(wetN*dryNow*step(.02,cyc),wetP*dryPrev)*(1.-water);
       vec3 sheen=mix(uHor,uTop,.2);
       float thin=smoothstep(edge-.05,edge-1.8,vSd);   // 0 at the thin front, 1 where it is deeper
       vec3 seaTint=mix(vec3(.42,.58,.6),sheen,.35)*lightK;                       // a little of the sea's colour in the sheet of water
       vec3 sandUnder=vec3(.62,.54,.42)*lightK;
       vec3 waterCol=mix(sandUnder,seaTint,.25+.45*thin);
       vec3 foamC=vec3(1.,.985,.95)*mix(.5,1.,lk)*mix(vec3(.84,.89,1.),vec3(1.),lk);   // at night still a pale line against the dark sand
       waterCol+=sheen*(1.-lk)*.9;   // in the dark the thin water shows mostly as a dull sky reflection
       vec3 col=mix(waterCol,foamC,clamp(lipA+scraps*.8,0.,1.));
       float a=water*(.42+.3*thin)+lipA*mix(.9,.75,lk)+scraps*.4;
       vec3 wetCol=vec3(.5,.43,.33)*lightK+sheen*.06;
       if(water<.02){col=wetCol;a=wet*.42;}
       a=clamp(a,0.,.95)*smoothstep(-1.5,-.9,vSd);
       gl_FragColor=vec4(col,a);
       #include <colorspace_fragment>
     }`},NOT_MOUNTAIN)));
   sw.renderOrder=1;/* replaced by the swash painted into the sand itself (coastMat) */}

  const meadow=new THREE.Color(0x9AAA74),grassM=new THREE.Color(0x7C8D5E),forest=new THREE.Color(0x58694A),rock=new THREE.Color(0x8F8A80);
  const mg=new THREE.PlaneGeometry(900,420,170,90).rotateX(-Math.PI/2).translate(3.8,0,-200);
  paintTerrain(mg,mountainH,(c,h,x,z)=>{const d=-z-3.5;
    if(d<14)c.copy(meadow).lerp(grassM,smooth(4,14,d));else if(h<30)c.copy(grassM).lerp(forest,smooth(-4,10,h));else c.copy(forest).lerp(rock,smooth(34,70,h));});
  scene.add(new THREE.Mesh(mg,new THREE.MeshToonMaterial(Object.assign({vertexColors:true,flatShading:true,gradientMap:gradMap},ONLY_MOUNTAIN))));
  plantTaiwanForest();
})();
/* ---------- Taiwan mid/low-elevation mountain vegetation ----------
   樟樹・殼斗科 evergreen broadleaf (lumpy broccoli crowns) on the lower slopes,
   台灣杉 tiered conifers rising above the canopy and taking over the high ridges,
   筆筒樹 tree ferns in the damp valley, 芒草 silvergrass on the meadow. */
function plantTaiwanForest(){
  const R=rng(2024),tmpM=new THREE.Matrix4(),tq=new THREE.Quaternion(),te=new THREE.Euler(),tv=new THREE.Vector3(),ts=new THREE.Vector3(),tcol=new THREE.Color();
  // merge pieces into one non-indexed geometry with per-vertex colour
  function build(parts){let pos=[],nor=[],col=[];
    for(const p of parts){let g=p.geo.index?p.geo.toNonIndexed():p.geo.clone();
      if(p.jitter){const P=g.attributes.position,RJ=rng(p.jitter);const map=new Map();
        for(let i=0;i<P.count;i++){const key=P.getX(i).toFixed(3)+','+P.getY(i).toFixed(3)+','+P.getZ(i).toFixed(3);let j=map.get(key);if(j===undefined){j=1+(RJ()-.5)*.32;map.set(key,j);}P.setXYZ(i,P.getX(i)*j,P.getY(i)*j,P.getZ(i)*j);}}
      te.set(p.rx||0,p.ry||0,p.rz||0);tq.setFromEuler(te);tv.set(p.x||0,p.y||0,p.z||0);ts.set(p.sx||1,p.sy||1,p.sz||1);tmpM.compose(tv,tq,ts);g.applyMatrix4(tmpM);g.computeVertexNormals();
      tcol.set(p.c);const P=g.attributes.position,N=g.attributes.normal;
      for(let i=0;i<P.count;i++){pos.push(P.getX(i),P.getY(i),P.getZ(i));nor.push(N.getX(i),N.getY(i),N.getZ(i));
        const sh=p.shade?1-p.shade*(1-(P.getY(i)-(p.y||0))/(p.sy||1)):1;col.push(tcol.r*sh,tcol.g*sh,tcol.b*sh);}}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));return g;}
  const bark=0x6B5644,bark2=0x7E6A55;
  const TYPES={
    // 樟樹 / 殼斗科: short trunk, three lumpy crown masses
    broadA:build([{geo:new THREE.CylinderGeometry(.12,.2,2.2,6),c:bark,y:1.1},
      {geo:new THREE.IcosahedronGeometry(1,1),c:0x5F7B46,x:0,y:3.0,sx:1.7,sy:1.25,sz:1.6,jitter:11,shade:.25},
      {geo:new THREE.IcosahedronGeometry(1,1),c:0x6C8A4D,x:-.9,y:2.5,sx:1.1,sy:.95,sz:1.1,jitter:12,shade:.25},
      {geo:new THREE.IcosahedronGeometry(1,1),c:0x55703F,x:.85,y:2.4,z:.3,sx:1.15,sy:.9,sz:1.0,jitter:13,shade:.25}]),
    // 樟樹 broad umbrella crown with fresh yellow-green top
    broadB:build([{geo:new THREE.CylinderGeometry(.14,.24,2.6,6),c:bark2,y:1.3},
      {geo:new THREE.IcosahedronGeometry(1,1),c:0x627F48,y:3.2,sx:2.3,sy:1.1,sz:2.1,jitter:21,shade:.3},
      {geo:new THREE.IcosahedronGeometry(1,1),c:0x8A9D58,x:.3,y:3.9,sx:1.4,sy:.75,sz:1.3,jitter:22,shade:.15}]),
    // 台灣杉: tall straight trunk, stacked tiers narrowing upward
    cedar:build([{geo:new THREE.CylinderGeometry(.08,.16,2.4,6),c:bark,y:1.2},
      {geo:new THREE.ConeGeometry(1.25,1.6,7),c:0x3F5A47,y:2.4,jitter:31},
      {geo:new THREE.ConeGeometry(1.0,1.5,7),c:0x46624D,y:3.4,jitter:32},
      {geo:new THREE.ConeGeometry(.75,1.4,7),c:0x4C6A52,y:4.35,jitter:33},
      {geo:new THREE.ConeGeometry(.45,1.2,7),c:0x557357,y:5.2,jitter:34}]),
    // 筆筒樹 (tree fern): thin dark trunk, crown of long drooping fronds
    fern:build((()=>{const a=[{geo:new THREE.CylinderGeometry(.09,.12,3.2,6),c:0x4E4136,y:1.6}];
        for(let i=0;i<9;i++){const an=i/9*Math.PI*2;a.push({geo:new THREE.IcosahedronGeometry(1,0),c:i%2?0x6E8F4C:0x7C9C55,x:Math.cos(an)*.9,y:3.05,z:Math.sin(an)*.9,sx:1.05,sy:.09,sz:.28,ry:-an,rz:-.38,jitter:50+i});}
        a.push({geo:new THREE.IcosahedronGeometry(1,0),c:0x8DAA62,y:3.35,sx:.25,sy:.3,sz:.25});return a;})()),
    // 芒草: tuft of blades with pale plumes
    grass:build((()=>{const a=[];for(let i=0;i<10;i++){const an=i/10*Math.PI*2,lean=.25+(i%3)*.12;
        a.push({geo:new THREE.ConeGeometry(.04,1.1,3),c:0x9FA673,x:Math.cos(an)*.12,y:.5,z:Math.sin(an)*.12,rz:-Math.cos(an)*lean,rx:Math.sin(an)*lean});
        if(i%3===0)a.push({geo:new THREE.IcosahedronGeometry(1,0),c:0xE8DFC9,x:Math.cos(an)*.42,y:1.15,z:Math.sin(an)*.42,sx:.07,sy:.2,sz:.07,rz:-Math.cos(an)*.5,rx:Math.sin(an)*.5});}return a;})()),
  };
  // the near forest, seen close through the mountain window, gets finer plants; the far slopes keep the simple ones
  const HR2=rng(909),rr=(a,b)=>a+(b-a)*HR2();
  const blob=(c,x,y,z,sx,sy,sz,j,sh)=>({geo:new THREE.IcosahedronGeometry(1,1),c,x,y,z,sx,sy,sz,jitter:j,shade:sh===undefined?.3:sh});
  const TYPES_HI={
    // 樟樹・殼斗科: a trunk that forks into limbs, a crown heaped from a dozen leaf clumps, dark inside and below, fresh green on top
    broadA:build((()=>{const a=[{geo:new THREE.CylinderGeometry(.11,.21,2.0,7),c:bark,y:1.0}];
      for(let i=0;i<3;i++){const an=i/3*Math.PI*2+.4;a.push({geo:new THREE.CylinderGeometry(.04,.08,1.4,5),c:bark,x:Math.cos(an)*.35,y:2.35,z:Math.sin(an)*.35,rz:-Math.cos(an)*.6,rx:Math.sin(an)*.6});}
      const cols=[0x506B3C,0x5C7944,0x67854B,0x739255];
      for(let i=0;i<12;i++){const an=i*2.4,rad=i<8?rr(.7,1.15):rr(.1,.5),y=i<8?rr(2.4,3.2):rr(3.3,3.8),sz=i<8?rr(.6,.85):rr(.55,.75);
        a.push(blob(cols[Math.min(3,Math.floor((y-2.3)/.45))],Math.cos(an)*rad,y,Math.sin(an)*rad,sz*1.1,sz*.85,sz,100+i,.32));}
      return a;})()),
    // 樟樹 umbrella: a wide, flat-topped crown in a ring of clumps, new leaves catching light on top
    broadB:build((()=>{const a=[{geo:new THREE.CylinderGeometry(.13,.24,2.4,7),c:bark2,y:1.2}];
      for(let i=0;i<4;i++){const an=i/4*Math.PI*2;a.push({geo:new THREE.CylinderGeometry(.04,.09,1.7,5),c:bark2,x:Math.cos(an)*.45,y:2.7,z:Math.sin(an)*.45,rz:-Math.cos(an)*.75,rx:Math.sin(an)*.75});}
      for(let i=0;i<9;i++){const an=i/9*Math.PI*2+rr(-.2,.2),rad=rr(1.2,1.7);a.push(blob(i%2?0x5E7B45:0x67844B,Math.cos(an)*rad,rr(3.0,3.4),Math.sin(an)*rad,rr(.7,.9),rr(.45,.6),rr(.7,.9),120+i,.3));}
      for(let i=0;i<5;i++){const an=i*1.3,rad=rr(.2,.8);a.push(blob(i%2?0x8FA35C:0x9AAD63,Math.cos(an)*rad,rr(3.55,3.9),Math.sin(an)*rad,rr(.6,.8),rr(.35,.45),rr(.6,.8),130+i,.15));}
      return a;})()),
    // 台灣杉: a tall straight trunk with eight tiers of drooping branches, each a little askew, narrowing to a spire
    cedar:build((()=>{const a=[{geo:new THREE.CylinderGeometry(.06,.17,5.8,7),c:bark,y:2.9}];
      for(let i=0;i<8;i++){const f=i/7,r=1.3*(1-f*.82)+.12,y=1.9+i*.55;
        a.push({geo:new THREE.ConeGeometry(r,.78,11,1,true),c:[0x3B5544,0x41604B,0x47664F,0x4F6E55][i%4],y,rx:rr(-.07,.07),rz:rr(-.07,.07),ry:rr(0,6.28),jitter:140+i,shade:.35});
        a.push({geo:new THREE.ConeGeometry(r*.92,.5,11),c:0x34503F,y:y-.18,jitter:150+i,ry:rr(0,6.28)});}   // the dark underside of each tier
      a.push({geo:new THREE.ConeGeometry(.18,.9,7),c:0x5A7A5C,y:6.4});return a;})()),
    // 筆筒樹: a dark fibrous trunk, a crown of long fronds arching out and drooping, leaflets tapering to the tip, curled fiddleheads at the centre
    fern:build((()=>{const a=[{geo:new THREE.CylinderGeometry(.085,.13,3.2,8,4),c:0x4E4136,y:1.6,jitter:200}];
      for(let i=0;i<10;i++){const an=i/10*Math.PI*2+rr(-.15,.15),ca=Math.cos(an),sa=Math.sin(an);
        for(let k=0;k<6;k++){const t=(k+.5)/6,dist=.15+t*1.55,y=3.15+Math.sin(t*2.2)*.35-t*t*.85,w=.32*(1-t*.7),droop=-.15-t*.9;
          a.push({geo:new THREE.IcosahedronGeometry(1,0),c:(i+k)%2?0x6E8F4C:0x7C9C55,x:ca*dist,y,z:sa*dist,sx:.17,sy:.035,sz:w,ry:-an,rz:droop,jitter:210+i*6+k});}}
      for(let i=0;i<4;i++){const an=i*1.6;a.push({geo:new THREE.TorusGeometry(.07,.025,5,8,Math.PI*1.4),c:0x9DB06B,x:Math.cos(an)*.08,y:3.3,z:Math.sin(an)*.08,rx:Math.PI/2,ry:an});}
      return a;})()),
    // 芒草: a fountain of curved blades, and silvery plumes that nod over to one side
    grass:build((()=>{const a=[];for(let i=0;i<18;i++){const an=i/18*Math.PI*2+rr(-.2,.2),lean=rr(.2,.5),ca=Math.cos(an),sa=Math.sin(an);
        let x=ca*.06,y=0,z=sa*.06,ang=lean*.4;for(let k=0;k<3;k++){const len=rr(.32,.42),w=.035*(1-k*.3);ang+=lean*.45;
          a.push({geo:new THREE.ConeGeometry(w,len,3),c:k?0xA7AC79:0x939B66,x:x+ca*Math.sin(ang)*len/2,y:y+Math.cos(ang)*len/2,z:z+sa*Math.sin(ang)*len/2,rz:-ca*ang,rx:sa*ang});
          x+=ca*Math.sin(ang)*len;y+=Math.cos(ang)*len;z+=sa*Math.sin(ang)*len;}}
      for(let i=0;i<3;i++){const an=i*2.1+.3,ca=Math.cos(an),sa=Math.sin(an);   // three plumes, silvery beige, nodding over
        a.push({geo:new THREE.CylinderGeometry(.007,.009,1.2,4),c:0xB4AE84,x:ca*.12,y:.6,z:sa*.12,rz:-ca*.2,rx:sa*.2});
        for(let k=0;k<3;k++){const t=k/2,px=ca*(.24+t*.2),py=1.23-t*t*.2;a.push({geo:new THREE.IcosahedronGeometry(1,0),c:k%2?0xA89E80:0x9C9274,x:px,y:py,z:sa*(.24+t*.2),sx:.032,sy:.1,sz:.032,rz:-ca*(.5+t*.6),rx:sa*(.5+t*.6),jitter:300+i*4+k});}}
      return a;})()),
  };
  const COUNTS_HI=MOBILE?{broadA:110,broadB:45,cedar:60,fern:30,grass:110}:LOW?{broadA:170,broadB:70,cedar:90,fern:45,grass:160}:{broadA:320,broadB:130,cedar:170,fern:85,grass:260};   // phones: about half as many trees
  TYPES.grass=TYPES_HI.grass;     // silvergrass only grows on the meadow just outside: all of it gets the fine tufts
  const COUNTS=MOBILE?{broadA:300,broadB:150,cedar:300,fern:35,grass:110}:LOW?{broadA:450,broadB:220,cedar:450,fern:50,grass:160}:{broadA:900,broadB:450,cedar:900,fern:90,grass:260};
  const meshes={},count={};
  for(const k in TYPES){meshes[k]=new THREE.InstancedMesh(TYPES[k],windMaterial(k,WIND_AMP[k]),COUNTS[k]);count[k]=0;}
  for(const k in TYPES_HI){const kk=k+'_hi';meshes[kk]=new THREE.InstancedMesh(TYPES_HI[k],windMaterial(kk,WIND_AMP[k]),COUNTS_HI[k]);count[kk]=0;COUNTS[kk]=COUNTS_HI[k];}
  const m4=new THREE.Matrix4(),q=new THREE.Quaternion(),e=new THREE.Euler(),ps=new THREE.Vector3(),sc=new THREE.Vector3(),tint=new THREE.Color();
  function put(k,x,z,s,yOff=0){if(count[k]>=COUNTS[k])return false;const h=mountainH(x,z);
    e.set((R()-.5)*.08,R()*Math.PI*2,(R()-.5)*.08);q.setFromEuler(e);ps.set(x,h-.15*s+yOff,z);sc.set(s,s*(.9+R()*.25),s);m4.compose(ps,q,sc);
    meshes[k].setMatrixAt(count[k],m4);const v=.86+R()*.24;tint.setRGB(v*(.96+R()*.08),v,v*(.94+R()*.08));meshes[k].setColorAt(count[k],tint);count[k]++;return true;}
  const pick=(table)=>{let r=R(),acc=0;for(const [k,w] of table){acc+=w;if(r<acc)return k;}return table[table.length-1][0];};
  // the forest grows in over the first moments instead of all at once: a few milliseconds of planting per frame, so the room never stalls
  let tries=0;
  const plantOne=()=>{
    const d=6+Math.pow(R(),1.5)*240,x=3.8+(R()-.5)*(50+d*2.4),z=-3.5-d,h=mountainH(x,z);
    if(h>95)return 0;
    const grow=1+d/110;   // farther trees drawn a little larger so the forest still reads
    let k;
    if(d<12) k='grass';
    else if(d<22) k=pick([['grass',.35],['broadA',.4],['fern',.25]]);
    else if(h<-3) k=pick([['fern',.4],['broadA',.4],['broadB',.2]]);           // damp valley floor
    else if(h<22) k=pick([['broadA',.5],['broadB',.28],['cedar',.16],['fern',.06]]);
    else if(h<45) k=pick([['cedar',.55],['broadA',.3],['broadB',.15]]);
    else k='cedar';
    const base={grass:1,broadA:1.1,broadB:1.15,cedar:1.2,fern:1}[k];
    const near=d<45&&count[k+'_hi']<COUNTS[k+'_hi'];   // close to the window: the finer plant
    put(near?k+'_hi':k,x,z,base*(.8+R()*.5)*(k==='grass'?1:grow));
    if(Object.keys(COUNTS).every(t=>count[t]>=COUNTS[t]||t.endsWith('_hi')))return 2;
    return 0;
  };
  for(const k in meshes){meshes[k].count=0;meshes[k].frustumCulled=false;scene.add(meshes[k]);}   // (its bounds change as it grows; the mountain window decides when it is drawn)
  const grow=()=>{const t0=performance.now();let done=false;
    while(performance.now()-t0<6){if(tries++>=60000||plantOne()===2){done=true;break;}}
    for(const k in meshes){meshes[k].count=count[k];meshes[k].instanceMatrix.needsUpdate=true;if(meshes[k].instanceColor)meshes[k].instanceColor.needsUpdate=true;}
    if(!done)requestAnimationFrame(grow);};
  requestAnimationFrame(grow);

  /* ---------- just outside the mountain window: a magic tree that is always in flower, wildflowers among the silvergrass,
     and blue tiger butterflies on sunny days ---------- */
  {const NR=rng(5150),nr=(a,b)=>a+(b-a)*NR();
   /* the magic tree: one spot outside the window that is always some tree in flower, changing with Taipei's calendar —
      山櫻花 Jan–Feb, 黃花風鈴木 Mar, 油桐 Apr–May, 鳳凰木 Jun–Aug, 木芙蓉 Sep–Oct, 美人樹 Nov–Dec.
      Each is grown branch by branch (trunk, limbs, boughs, twigs), dressed in real leaves of its own shape and its own flowers.
      Round each change the old tree sinks away while the new one grows up in its place. */
   const TX=3.55,TZ=-6.9;   // just beyond the window, a little off its centre; each tree stands back only as far as it must to keep its branches clear of the wall
   const m4=new THREE.Matrix4(),q4=new THREE.Quaternion(),q5=new THREE.Quaternion(),v4=new THREE.Vector3(),s4=new THREE.Vector3(),c4=new THREE.Color();
   const V=(x,y,z)=>new THREE.Vector3(x,y,z),UPV=V(0,1,0),ZV=V(0,0,1),col=c=>new THREE.Color(c);
   // the whole tree sways from its foot as one; leaves and flowers also flutter on their own
   const treeGrad=(()=>{const n=12,a=new Uint8Array(n*4);for(let i=0;i<n;i++){const v=Math.round(100+155*Math.pow(i/(n-1),.75));a.set([v,v,v,255],i*4);}
     const t=new THREE.DataTexture(a,n,1);t.minFilter=t.magFilter=THREE.LinearFilter;t.needsUpdate=true;return t;})();   // a softer, deeper ramp than the room's, so crowns read round
   function treeMat(key,amp,flutter,ds){const m=new THREE.MeshToonMaterial(Object.assign({vertexColors:true,gradientMap:treeGrad,side:ds?THREE.DoubleSide:THREE.FrontSide},ONLY_MOUNTAIN));
     m.customProgramCacheKey=()=>'mtree-'+(ds?1:0);   // all the trees share two programs (leaves one- or two-sided); sway and flutter are uniforms, not baked into each tree's code
     m.onBeforeCompile=sh=>{sh.uniforms.uTime=WIND.uTime;sh.uniforms.uGust=WIND.uGust;sh.uniforms.uTAmp={value:amp};sh.uniforms.uTFl={value:flutter};
       sh.vertexShader='uniform float uTime;uniform float uGust;uniform float uTAmp;uniform float uTFl;varying float vSky;\n'+sh.vertexShader.replace('#include <project_vertex>',`
         vec4 mvPosition=vec4(transformed,1.);vec3 ic=vec3(0.);vec3 wn=objectNormal;
         #ifdef USE_INSTANCING
           mvPosition=instanceMatrix*mvPosition;ic=instanceMatrix[3].xyz;wn=mat3(instanceMatrix)*wn;
         #endif
         vSky=normalize(wn).y;
         float hh=max(mvPosition.y,0.);
         float gust=.55+.45*sin(uTime*.35+.05);
         float w=(sin(uTime*1.25+.33)*.65+sin(uTime*2.6+.94)*.22+sin(uTime*4.1-5.05)*.08)*gust*uGust;
         mvPosition.x+=w*uTAmp*hh*hh;mvPosition.z+=w*uTAmp*.35*hh*hh;
         float fl=sin(uTime*5.3+ic.x*17.+ic.z*13.+ic.y*11.)*(.4+.6*gust)*uGust*uTFl;
         mvPosition.xyz+=vec3(fl,fl*.5,-fl*.7);
         mvPosition=modelViewMatrix*mvPosition;
         gl_Position=projectionMatrix*mvPosition;`);
       sh.fragmentShader='varying float vSky;\n'+sh.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
         float sk=gl_FrontFacing?vSky:-vSky;
         diffuseColor.rgb*=.78+.3*(sk*.5+.5);                 // skylight: faces turned up are brighter, faces turned down duller
         ${ds?'if(!gl_FrontFacing)diffuseColor.rgb*=vec3(1.1,1.12,.94);':''}   // the undersides of leaves and petals are paler`);};
     return m;}
   // a little geometry kit: triangles with colours, merged into one buffer
   function GB(){const P=[],C=[];return {P,C,
     tri(a,b,c,ca,cb,cc){P.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);C.push(ca.r,ca.g,ca.b,cb.r,cb.g,cb.b,cc.r,cc.g,cc.b);},
     add(geo,M,c){const g=(geo.index?geo.toNonIndexed():geo.clone()).applyMatrix4(M),p=g.attributes.position;const cc=col(c);
       for(let i=0;i<p.count;i+=3)this.tri(V(p.getX(i),p.getY(i),p.getZ(i)),V(p.getX(i+1),p.getY(i+1),p.getZ(i+1)),V(p.getX(i+2),p.getY(i+2),p.getZ(i+2)),cc,cc,cc);},
     geo(){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g.setAttribute('color',new THREE.Float32BufferAttribute(C,3));g.computeVertexNormals();return g;}};}
   const mat=(x,y,z,yaw,pitch,roll,s,sy)=>new THREE.Matrix4().compose(V(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch,yaw,roll,'YXZ')),V(s,sy||s,s));
   /* a blade (a leaf, a leaflet or a petal): length 1 along +z from its stalk, face up (+y).
      zs/hw: its outline (half-widths at points along it); fold lifts the midrib; curl bends it up (or down) toward the tip;
      colours run base → middle → tip */
   function blade(gb,M,{w=.4,zs=[0,.3,.65,1],hw=[0,.85,1,0],fold=.1,curl=0,c0,cm,c1}){
     const A=col(c0),B=col(cm||c0),Cc=col(c1||cm||c0),cz=z=>z<.45?A.clone().lerp(B,z/.45):B.clone().lerp(Cc,(z-.45)/.55);
     const n=zs.length,mid=[],L=[],Rr=[],cs=[];
     const cv=[];for(let i=0;i<n;i++){const z=zs[i],y=curl*z*z;cv.push(cz(z).multiplyScalar(1.1));mid.push(V(0,y+(i>0&&i<n-1?fold*w:0),z).applyMatrix4(M));L.push(V(-hw[i]*w,y,z).applyMatrix4(M));Rr.push(V(hw[i]*w,y,z).applyMatrix4(M));cs.push(cz(z));}
     for(let i=0;i<n-1;i++){
       if(hw[i]>0){gb.tri(mid[i],L[i],L[i+1],cv[i],cs[i],cs[i+1]);gb.tri(mid[i],Rr[i+1],Rr[i],cv[i],cs[i+1],cs[i]);}
       if(hw[i+1]>0){gb.tri(mid[i],L[i+1],mid[i+1],cv[i],cs[i+1],cv[i+1]);gb.tri(mid[i],mid[i+1],Rr[i+1],cv[i],cv[i+1],cs[i+1]);}
       else{gb.tri(mid[i],L[i],mid[i+1],cv[i],cs[i],cv[i+1]);gb.tri(mid[i],mid[i+1],Rr[i],cv[i],cv[i+1],cs[i]);}}}
   // a flower facing +y, petal length 1: an optional tube (calyx or trumpet), rings of petals, and a centre
   function flowerGeo(o){const gb=GB();
     if(o.tube){const {len,r0,r1,c0,c1,sides=7}=o.tube,A=col(c0),B=col(c1);
       for(let k=0;k<sides;k++){const a0=k/sides*6.2832,a1=(k+1)/sides*6.2832;
         const p00=V(Math.cos(a0)*r0,-len,Math.sin(a0)*r0),p01=V(Math.cos(a1)*r0,-len,Math.sin(a1)*r0),p10=V(Math.cos(a0)*r1,0,Math.sin(a0)*r1),p11=V(Math.cos(a1)*r1,0,Math.sin(a1)*r1);
         gb.tri(p00,p10,p01,A,B,A);gb.tri(p01,p10,p11,A,B,B);}}
     for(const r of o.rings){const n=r.n||5;
       for(let i=0;i<n;i++){const a=i/n*6.2832+(r.rot||0),p=r.petal?r.petal(i):{};const pr={...r,...p};
         const M=new THREE.Matrix4().makeRotationY(-a).multiply(mat(0,pr.y||0,pr.r0||0,0,-(pr.cup||0),0,pr.len||1));
         blade(gb,M,{w:pr.w,zs:pr.zs||[0,.25,.55,.82,1],hw:pr.hw||[.25,.7,1,.85,0],fold:pr.fold==null?-.1:pr.fold,curl:pr.curl||0,c0:pr.c0,cm:pr.cm,c1:pr.c1});}}
     for(const c of o.centre||[])gb.add(c.geo,mat(c.x||0,c.y||0,c.z||0,c.ry||0,c.rx||0,c.rz||0,c.s||1,c.sy),c.c);
     return gb.geo();}
   // a ring of stamens: thin filaments splaying from the centre, each tipped with an anther
   const stamens=(n,len,spread,cf,ca,R0=rng(n*31+7))=>{const out=[];for(let i=0;i<n;i++){const ry=i/n*6.2832+R0()*.5,rx=-(spread*(.6+R0()*.6)),l=len*(.8+R0()*.4);
       const tip=V(0,l,0).applyEuler(new THREE.Euler(rx,ry,0,'YXZ'));
       out.push({geo:new THREE.CylinderGeometry(.008,.012,l,3,1,true).translate(0,l/2,0),c:cf,rx,ry},{geo:new THREE.TetrahedronGeometry(.032),c:ca,x:tip.x,y:tip.y,z:tip.z});}
     return out;};
   // a bud: a closed oval on a little cup of sepals
   const budGeo=(c,cs,sy=1.7)=>{const gb=GB();gb.add(new THREE.SphereGeometry(.32,7,5),mat(0,.36*sy*.9,0,0,0,0,1,sy),c);gb.add(new THREE.ConeGeometry(.22,.3,5).rotateX(Math.PI).translate(0,.12,0),new THREE.Matrix4(),cs);return gb.geo();};
   // leaves: built from blades round the top of a stalk
   function leafGeo(o){const gb=GB();
     if(o.stalk)gb.add(new THREE.CylinderGeometry(.012,.016,o.stalk,3).rotateX(Math.PI/2).translate(0,0,o.stalk/2),new THREE.Matrix4(),o.c0);
     for(const l of o.lobes){const M=mat(l.x||0,0,(o.stalk||0)+(l.z||0),l.a||0,-(l.lift||0),0,l.len||1);blade(gb,M,{w:o.w,zs:o.zs,hw:o.hw,fold:o.fold==null?.12:o.fold,curl:o.curl||0,c0:o.c0,cm:o.cm,c1:o.c1});}
     return gb.geo();}
   // a feathery 鳳凰木 frond: a rachis set with pairs of tiny leaflets (diamonds, to keep it light)
   function frondGeo(o){const gb=GB(),A=col(o.c0),B=col(o.c1);
     gb.add(new THREE.CylinderGeometry(.006,.01,1,3).rotateX(Math.PI/2).translate(0,0,.5),new THREE.Matrix4(),o.c0);
     for(let i=0;i<o.pairs;i++){const z=.12+i/(o.pairs-1)*.86,l=o.len*(1-.45*Math.pow(i/(o.pairs-1),2)),c=A.clone().lerp(B,i/o.pairs),y=-.25*z*z;
       for(const s of [-1,1]){const dz=.35*l;const p0=V(0,y,z),p1=V(s*l*.5,y+.015,z+dz*.5+.03),p2=V(s*l,y-.01,z+dz),p3=V(s*l*.5,y+.015,z+dz*.5-.03);
         if(s<0){gb.tri(p0,p1,p2,c,c,c);gb.tri(p0,p2,p3,c,c,c);}else{gb.tri(p0,p2,p1,c,c,c);gb.tri(p0,p3,p2,c,c,c);}}}
     return gb.geo();}
   /* grow a tree: each branch is a tapering tube that bends a little as it goes and leans toward the light (or droops);
      it puts out side branches along its upper part, each turned by the golden angle from the last.
      L[d] describes branches at depth d (0 = trunk): len (trunk: absolute; others: fraction of the parent), rad (fraction of the parent's
      radius where it leaves), ang (angle off the parent), up (lean per segment: + up, − droop), wob, kids, from (where along the parent
      branches start), short (how much shorter branches near the parent's tip are), whorl (kids in rings) */
   function grow(R,S){const Z=S.size||1;S.L[0]={...S.L[0],len:S.L[0].len*Z,rad:S.L[0].rad*Z};const P=[],C=[],I=[],twigs=[],tips=[],segs=[];const bk=col(S.bark),bk2=col(S.bark2||S.bark),tc=new THREE.Color();
     function tube(pts,rads,sides){const base=P.length/3,ph=R()*6.28;let N=null;
       for(let i=0;i<pts.length;i++){const T=(i<pts.length-1?pts[i+1].clone().sub(pts[i]):pts[i].clone().sub(pts[i-1])).normalize();
         if(!N)N=Math.abs(T.y)<.9?V(0,1,0):V(1,0,0);N=N.clone().sub(T.clone().multiplyScalar(N.dot(T))).normalize();const B=T.clone().cross(N);
         for(let k=0;k<sides;k++){const a=k/sides*6.2832,o=N.clone().multiplyScalar(Math.cos(a)).addScaledVector(B,Math.sin(a));
           const rr=rads[i]*(1+(R()-.5)*.08+(sides>=8?.06*Math.sin(a*5+ph):0));P.push(pts[i].x+o.x*rr,pts[i].y+o.y*rr,pts[i].z+o.z*rr);
           tc.copy(bk).lerp(bk2,R()*.6).multiplyScalar((.82+.18*Math.min(1,pts[i].y/2.5))*(sides>=6?.9+.1*Math.sin(a*7+ph*2+i*.15):1));C.push(tc.r,tc.g,tc.b);}}
       for(let i=0;i<pts.length-1;i++)for(let k=0;k<sides;k++){const a=base+i*sides+k,b=base+i*sides+(k+1)%sides;I.push(a,b,a+sides,b,b+sides,a+sides);}}
     const D=S.L.length-1;
     function branch(p0,dir,len,rad,d){const L=S.L[d],n=Math.max(2,Math.min(12,Math.round(len/(d<2?.22:.16))));
       const pts=[p0.clone()],rads=[rad*(d===0&&!S.stems?1.45:1)];let dd=dir.clone(),p=p0.clone();
       for(let i=1;i<=n;i++){dd.x+=(R()-.5)*L.wob;dd.z+=(R()-.5)*L.wob;dd.y+=(R()-.5)*L.wob*.5+(L.up||0);
         if(L.out){dd.x+=p.x*L.out;dd.z+=p.z*L.out;}dd.normalize();
         p=p.clone().addScaledVector(dd,len/n);pts.push(p);const t=i/n;rads.push(rad*(1-t*(1-(L.tip||.35)))*(S.prof&&d===0?S.prof(t):1)*(d===0&&!S.stems?1+.3*Math.exp(-t/.06):1));}
       tube(pts,rads,d===0?14:d===1?9:d===2?6:d===3?4:3);
       for(let i=0;i<n;i++)segs.push({a:pts[i],b:pts[i+1],d});
       if(d===D||!L.kids){twigs.push(pts);tips.push(p.toArray());return;}
       const K=S.L[d+1],nk=L.kids,wh=L.whorl||1;
       for(let k=0;k<nk;k++){const grp=Math.floor(k/wh),ng=Math.ceil(nk/wh);
         const t=L.from+(1-L.from)*(wh>1?(grp+.3+R()*.2)/ng:(k+.25+R()*.6)/nk);
         const fi=t*n,i=Math.min(n-1,Math.floor(fi)),f=fi-i,cp=pts[i].clone().lerp(pts[i+1],f),cr=rads[i]+(rads[i+1]-rads[i])*f;
         const pd=pts[i+1].clone().sub(pts[i]).normalize(),ax=Math.abs(pd.y)<.9?UPV:V(1,0,0),u=ax.clone().cross(pd).normalize(),v=pd.clone().cross(u);
         const az=wh>1?(k%wh)/wh*6.2832+grp*1.1+(R()-.5)*.5:k*2.39996+R()*.7,ang=K.ang*(.8+R()*.4);
         const pp=u.clone().multiplyScalar(Math.cos(az)).addScaledVector(v,Math.sin(az));
         const cd=pd.clone().multiplyScalar(Math.cos(ang)).addScaledVector(pp,Math.sin(ang)).normalize();
         branch(cp,cd,len*K.len*(.75+R()*.5)*(1-(K.short||0)*t),Math.max(cr*K.rad,.005),d+1);}
       if(L.lead){const ld=dd.clone();branch(p,ld,len*L.lead,rads[n],d);}}   // carry on as the leader
     const stems=S.stems||1;
     for(let s=0;s<stems;s++){const a=s/stems*6.2832+R()*.6,lean=stems>1?S.stemLean[0]+R()*(S.stemLean[1]-S.stemLean[0]):S.lean||.05;
       const dir=V(Math.cos(a)*Math.sin(lean),Math.cos(lean),Math.sin(a)*Math.sin(lean)).normalize();
       branch(V(stems>1?Math.cos(a)*.06:0,-.1,stems>1?Math.sin(a)*.06:0),dir,S.L[0].len*(stems>1?.8+R()*.4:1),S.L[0].rad,0);}
     const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g.setAttribute('color',new THREE.Float32BufferAttribute(C,3));g.setIndex(I);g.computeVertexNormals();
     return {geo:g,twigs,tips,segs,Z};}
   // a random point on the outer branches (twigs count fully, boughs a little), with the direction of growth there
   function sampler(R,segs,D,boughs){const pool=[],cum=[];let tot=0;
     for(const s of segs){const wgt=s.d===D?1:s.d===D-1?boughs:0;if(!wgt)continue;tot+=s.a.distanceTo(s.b)*wgt;pool.push(s);cum.push(tot);}
     return ()=>{const x=R()*tot;let lo=0,hi=cum.length-1;while(lo<hi){const m=(lo+hi)>>1;if(cum[m]<x)lo=m+1;else hi=m;}
       const s=pool[lo],t=R();return {p:s.a.clone().lerp(s.b,t),d:s.b.clone().sub(s.a).normalize()};};}
   const shuffle=(R,a)=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(R()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
   const basisQ=(z,upHint,roll)=>{const y=upHint.clone().sub(z.clone().multiplyScalar(upHint.dot(z)));if(y.lengthSq()<1e-4)y.set(1,0,0);y.normalize();const x=y.clone().cross(z);
     m4.makeBasis(x,y,z);const q=new THREE.Quaternion().setFromRotationMatrix(m4);if(roll)q.multiply(q5.setFromAxisAngle(ZV,roll));return q;};
   const SPECIES=[];
   function species(def){const R=rng(def.seed),T=grow(R,def.tree),D=def.tree.L.length-1;
     let mz=-1e9;for(const s of T.segs)mz=Math.max(mz,s.a.z,s.b.z);const oz=Math.min(TZ,-5.1-mz),oy=mountainH(TX,oz)-.05;
     const g=new THREE.Group();g.position.set(TX,oy,oz);g.visible=false;scene.add(g);
     g.add(new THREE.Mesh(T.geo,treeMat(def.key,.0016,0,false)));
     if(def.extra)g.add(new THREE.Mesh(def.extra(R),treeMat(def.key,.0016,0,false)));
     // the crown's own shade: leaves and flowers deep inside or low in the crown are darker, and so is what stands beneath it
     const cx=T.tips.reduce((a,t)=>a+t[0],0)/T.tips.length,cz=T.tips.reduce((a,t)=>a+t[2],0)/T.tips.length;
     const tyS=T.tips.map(t=>t[1]).sort((a,b)=>a-b),y0=tyS[Math.floor(tyS.length*.03)],y1=tyS[Math.floor(tyS.length*.97)],cy=(y0+y1)/2,ry=Math.max(.6,(y1-y0)/2+.3);
     const hrS=T.tips.map(t=>Math.hypot(t[0]-cx,t[2]-cz)).sort((a,b)=>a-b),rx=Math.max(.6,hrS[Math.floor(hrS.length*.95)]+.2);
     const ao=(x,y,z)=>{const hr=Math.hypot(x-cx,z-cz),e=Math.sqrt((hr/rx)**2+((y-cy)/ry)**2);
       let v=(.55+.45*smooth(.2,1,e))*(.84+.16*smooth(cy-ry,cy+ry,y));
       v*=1-.3*(1-smooth(.5,1,hr/rx))*(1-smooth(cy-ry*.8,cy,y));return v;};
     {const P=T.geo.attributes.position,Cc=T.geo.attributes.color;for(let i=0;i<P.count;i++){const v=ao(P.getX(i),P.getY(i),P.getZ(i));Cc.setXYZ(i,Cc.getX(i)*v,Cc.getY(i)*v,Cc.getZ(i)*v);}}
     const mk=(list,geo,key,flutter)=>{if(!list||!list.length)return null;shuffle(R,list);
       const im=new THREE.InstancedMesh(geo,treeMat(def.key+key,.0016,flutter,true),list.length);
       list.forEach((o,i)=>{m4.compose(o.p,o.q,s4.set(o.s,o.s,o.s));im.setMatrixAt(i,m4);const v=(o.v||1)*ao(o.p.x,o.p.y,o.p.z);im.setColorAt(i,c4.setRGB(v*(o.tr||1),v,v*(o.tb||1)));});
       im.count=0;g.add(im);return im;};
     const lv=def.leaves?def.leaves.place(R,sampler(R,T.segs,D,def.leaves.boughs||.35),T):null,fw=def.flowers.place(R,sampler(R,T.segs,D,def.flowers.boughs||.3),T);
     const bd=def.buds?fw.filter(()=>R()<def.buds.share).map(o=>({p:o.p.clone().add(V((R()-.5)*.07,(R()-.5)*.05,(R()-.5)*.07)),q:o.q.clone().multiply(q5.setFromAxisAngle(V(1,0,0),(R()-.5)*.8)),s:o.s*(.45+R()*.25),v:o.v})):null;   // buds among the open flowers
     // what drops from it: whole flowers for the trees that shed them so (山櫻花, 黃花風鈴木, 油桐), single petals for the rest, shaped and coloured like its own
     const fallGeo=def.fall.whole?def.flowers.geo:(()=>{const gb=GB();blade(gb,new THREE.Matrix4().makeTranslation(0,0,-.5),{w:def.fall.w,zs:PETAL5,hw:def.fall.hw,fold:-.08,curl:def.fall.curl||0,c0:def.fall.c0,cm:def.fall.cm,c1:def.fall.c1});return gb.geo();})();
     const sp={...def,fallGeo,g,ox:TX,oy,oz,tips:T.tips,leaf:lv?mk(lv,def.leaves.geo,'L',.006):null,flower:mk(fw,def.flowers.geo,'F',.004),bud:bd?mk(bd,def.buds.geo,'B',.004):null,budN:bd?bd.length:0};
     if(def.leaves)def.leaves.n=lv.length;def.flowers.n=fw.length;SPECIES.push(sp);return sp;}
   // leaves set along the outer twigs: each on a short stalk, angled out from the twig, roughly face-up, drooping a touch at the tip
   const leavesAlong=({n,size,spread=.9,droop=.25,lift=.15})=>(R,at)=>{const out=[];
     for(let i=0;i<n;i++){const {p,d}=at(),az=R()*6.2832,ax=Math.abs(d.y)<.9?UPV:V(1,0,0),u=ax.clone().cross(d).normalize(),v=d.clone().cross(u);
       const side=u.clone().multiplyScalar(Math.cos(az)).addScaledVector(v,Math.sin(az));
       const z=d.clone().multiplyScalar(Math.cos(spread)).addScaledVector(side,Math.sin(spread));z.y+=lift-droop*R();z.normalize();
       out.push({p:p.addScaledVector(side,.01),q:basisQ(z,UPV.clone().addScaledVector(side,.35),(R()-.5)*.8),s:size[0]+R()*(size[1]-size[0]),v:.85+R()*.25});}
     return out;};
   const PETAL=[0,.22,.5,.78,.93,1],OBOV=[.18,.6,.9,1,.8,0];          // a petal: narrow at the base, broadest past the middle, rounded tip
   const PETAL5=[0,.3,.62,.88,1],OBOV5=[.2,.75,1,.75,0];               // the same with fewer points, for trees carrying thousands of flowers
   const MONTH=[0,31,59,90,120,151,181,212,243,273,304,334];   // day of year each month begins

   /* 山櫻花 (Prunus campanulata): a dark, rather upright little tree; deep rosy bells hang in clusters of two to five all along bare twigs,
      each with a crimson calyx; fresh leaves only come as the flowers go over */
   species({key:'cherry',fall:{whole:true,size:.052},buds:{geo:budGeo(0xA81E4A,0x6E1A30),share:.25},name:'山櫻花',seed:5150,from:MONTH[0],to:MONTH[2],petal:0xD8507E,petalRate:1,
     tree:{bark:0x4E352C,bark2:0x6A4B3E,lean:.06,size:1.5,L:[{len:1.7,rad:.15,kids:5,from:.62,wob:.12,up:.01,tip:.55},
       {len:.95,rad:.62,ang:.75,kids:4,from:.25,wob:.22,up:.03,short:.3,out:.02},
       {len:.58,rad:.6,ang:.7,kids:4,from:.2,wob:.3,up:.015,short:.35},
       {len:.55,rad:.55,ang:.65,kids:3,from:.3,wob:.35,up:-.01,short:.3},
       {len:.6,rad:.6,ang:.6,kids:3,from:.35,wob:.4,up:-.03,short:.3},
       {len:.45,rad:.6,ang:.7,wob:.45,up:-.02}]},
     leaves:{geo:leafGeo({stalk:.12,w:.32,zs:[0,.3,.65,1],hw:[.2,.9,.85,0],lobes:[{}],c0:0xA8C86A,cm:0x92BA58,c1:0x86AE4E}),
       place:leavesAlong({n:2000,size:[.085,.12],droop:.4}),boughs:.2},leafMax:1,leafLate:true,
     flowers:{geo:flowerGeo({tube:{len:.55,r0:.06,r1:.2,c0:0x7E1636,c1:0xA61F48},
         rings:[{n:5,len:.78,w:.5,cup:1.05,curl:.25,r0:.12,zs:PETAL5,hw:OBOV5,c0:0xB8235A,cm:0xD23E6E,c1:0xE5688F}],
         centre:[...stamens(7,.62,.35,0xF5E8D0,0xE8B83C),{geo:new THREE.OctahedronGeometry(.06,0),c:0xC9A040,y:.04}]}),
       place:(R,at)=>{const out=[];for(let c=0;c<720;c++){const {p,d}=at(),k=2+Math.floor(R()*3);   // a cluster hanging from a node
           for(let j=0;j<k;j++){const f=V((R()-.5)*.7,-1,(R()-.5)*.7).addScaledVector(d,.25).normalize();
             out.push({p:p.clone().add(V((R()-.5)*.05,-.025-R()*.04,(R()-.5)*.05)),q:new THREE.Quaternion().setFromUnitVectors(UPV,f).multiply(q5.setFromAxisAngle(UPV,R()*6.28)),s:.048+R()*.014,v:.85+R()*.25});}}
         return out;},boughs:.45}});

   /* 黃花風鈴木 (Handroanthus chrysanthus): bare grey branches, the crown turned to gold by clusters of ruffled yellow trumpets at every twig end */
   species({key:'tabebuia',fall:{whole:true,size:.07},buds:{geo:budGeo(0xB8963A,0x7A6A3A,1.9),share:.18},name:'黃花風鈴木',seed:5151,from:MONTH[2],to:MONTH[3],petal:0xF2C230,petalRate:1.2,
     tree:{bark:0x6E665C,bark2:0x8A8074,lean:.05,size:1.45,L:[{len:2.1,rad:.15,kids:4,from:.6,wob:.1,up:.01,tip:.55},
       {len:.95,rad:.62,ang:.55,kids:4,from:.3,wob:.2,up:.04,short:.25,out:.015},
       {len:.6,rad:.6,ang:.6,kids:3,from:.25,wob:.28,up:.03,short:.3},
       {len:.55,rad:.55,ang:.6,kids:3,from:.3,wob:.32,up:.02,short:.3},
       {len:.55,rad:.6,ang:.55,kids:3,from:.4,wob:.35,up:.02,short:.3},
       {len:.42,rad:.6,ang:.6,wob:.4,up:.03}]},
     flowers:{geo:flowerGeo({tube:{len:1.05,r0:.07,r1:.3,c0:0xD99A12,c1:0xF0BB25},
         rings:[{n:5,len:.6,w:.85,cup:.45,curl:-.35,r0:.26,zs:PETAL5,hw:[.5,.9,1,.8,0],fold:-.05,c0:0xF2BE22,cm:0xF8CC34,c1:0xFCDB55}],
         centre:[{geo:new THREE.OctahedronGeometry(.05,0),c:0xB5641A,y:-.15}]}),
       place:(R,at,T)=>{const out=[];for(let c=0;c<T.twigs.length*.7;c++){const tw=T.twigs[Math.floor(R()*T.twigs.length)],e=tw[tw.length-1],dd=e.clone().sub(tw[tw.length-2]).normalize();
           const k=6+Math.floor(R()*5);for(let j=0;j<k;j++){const f=V(R()-.5,R()-.5,R()-.5).multiplyScalar(1.6).add(dd).add(V(0,.5,0)).normalize();   // a round posy of trumpets
             out.push({p:e.clone().addScaledVector(f,.05+R()*.05).add(V((R()-.5)*.08,(R()-.5)*.06,(R()-.5)*.08)),q:new THREE.Quaternion().setFromUnitVectors(UPV,f).multiply(q5.setFromAxisAngle(UPV,R()*6.28)),s:.07+R()*.018,v:.88+R()*.2});}}
         return out;}}});

   /* 油桐 (Vernicia montana): a straight grey trunk with its branches in level whorls, tier above tier; big three-lobed leaves,
      and loose sprays of white flowers, each petal flushed red at the base, held over the leaves */
   species({key:'tung',fall:{whole:true,size:.055},buds:{geo:budGeo(0xEDE2D2,0x8A7A5A,1.3),share:.22},name:'油桐',seed:5152,from:MONTH[3],to:MONTH[5],petal:0xF8F4EA,petalRate:1.4,petalSize:2,
     tree:{bark:0x6F6A64,bark2:0x858079,lean:.03,size:1.25,L:[{len:5.2,rad:.16,kids:15,whorl:5,from:.36,wob:.06,up:.01,tip:.25},
       {len:.42,rad:.55,ang:1.25,kids:3,from:.3,wob:.18,up:.012,short:.7},
       {len:.5,rad:.6,ang:.6,kids:3,from:.35,wob:.25,up:.02,short:.3},
       {len:.55,rad:.6,ang:.55,wob:.3,up:.03}]},
     leaves:{geo:leafGeo({stalk:.35,w:.55,zs:[0,.3,.65,1],hw:[.35,.95,.8,0],fold:.08,curl:-.12,lobes:[{len:1},{a:.75,len:.72},{a:-.75,len:.72}],c0:0x4C7438,cm:0x5A8443,c1:0x6A9450}),
       place:leavesAlong({n:2200,size:[.15,.21],spread:1.05,droop:.35,lift:.1}),boughs:.4},leafMax:1,
     flowers:{geo:flowerGeo({rings:[{n:5,len:1,w:.62,cup:.28,curl:.12,r0:.05,zs:PETAL5,hw:OBOV5,c0:0xD86A5A,cm:0xFFF8EE,c1:0xFFFDF7}],
         centre:[...stamens(9,.42,.45,0xF2E8C0,0xE6BE3A),{geo:new THREE.OctahedronGeometry(.08,0),c:0xD8D07A,y:.05,sy:1.4}]}),
       place:(R,at,T)=>{const out=[];for(const tw of T.twigs){const e=tw[tw.length-1];const k=12+Math.floor(R()*9);   // a spray at each twig end, lifted above the leaves
           for(let j=0;j<k;j++){const f=V((R()-.5)*1.2,1,(R()-.5)*1.2).normalize();
             out.push({p:e.clone().add(V((R()-.5)*.22,.04+R()*.13,(R()-.5)*.22)),q:new THREE.Quaternion().setFromUnitVectors(UPV,f).multiply(q5.setFromAxisAngle(UPV,R()*6.28)),s:.055+R()*.012,v:.92+R()*.1});}}
         return out;}}});

   /* 鳳凰木 (Delonix regia): a short trunk, great limbs flung out wide into a flat-topped umbrella of fine feathery fronds,
      and over it all the scarlet flowers — four red petals and one white-and-yellow standard — with long red stamens */
   species({key:'flame',fall:{size:.05,w:.6,hw:[.12,.6,1,.8,0],curl:.1,c0:0xC7301B,cm:0xE5391F,c1:0xF0562A},buds:{geo:budGeo(0x7F9A48,0x5E7A38,1.5),share:.15},name:'鳳凰木',seed:5153,from:MONTH[5],to:MONTH[8],petal:0xE2462B,petalRate:1,
     tree:{bark:0x958B81,bark2:0xA89E93,lean:.04,size:1.2,L:[{len:1.85,rad:.2,kids:5,from:.82,wob:.08,tip:.6},
       {len:1.55,rad:.6,ang:1.0,kids:5,from:.25,wob:.14,up:-.012,short:.3},
       {len:.55,rad:.6,ang:.7,kids:3,from:.25,wob:.22,up:.035,short:.3},
       {len:.6,rad:.55,ang:.6,kids:3,from:.3,wob:.28,up:.05,short:.3},
       {len:.55,rad:.6,ang:.55,wob:.3,up:.04}]},
     leaves:{geo:frondGeo({pairs:11,len:.17,c0:0x6E9C44,c1:0x8DBA5A}),
       place:(R,at)=>{const out=[];for(let i=0;i<2400;i++){const {p,d}=at(),side=V(R()-.5,0,R()-.5).normalize();   // fronds held level, splayed out
           const z=d.clone().setY(0).normalize().multiplyScalar(.5).add(side).setY((R()-.6)*.25).normalize();
           out.push({p,q:basisQ(z,UPV,(R()-.5)*.4),s:.3+R()*.12,v:.85+R()*.25});}return out;},boughs:.35},leafMax:1,
     flowers:{geo:flowerGeo({rings:[{n:5,len:1,w:.6,cup:.35,curl:.1,r0:.04,zs:PETAL5,hw:[.12,.6,1,.8,0],c0:0xC7301B,cm:0xE5391F,c1:0xF0562A,
           petal:i=>i===0?{cup:1.0,c0:0xFBEFC8,cm:0xF6DFA0,c1:0xEE7A4A}:{}}],
         centre:[...[0,1,2,3,4,5,6,7].map(i=>({geo:new THREE.CylinderGeometry(.006,.01,.9,3).translate(0,.45,0),c:0xC22A18,rx:-.7-(i%3)*.12,ry:i*.25-.9,s:1})),{geo:new THREE.OctahedronGeometry(.06,0),c:0x8E2A16}]}),
       place:(R,at,T)=>{const out=[];const ys=T.twigs.map(tw=>tw[tw.length-1].y).sort((a,b)=>a-b),cut=ys[Math.floor(ys.length*.35)],high=T.twigs.filter(tw=>tw[tw.length-1].y>cut);
         for(const tw of high){const e=tw[tw.length-1];const k=8+Math.floor(R()*8);   // corymbs over the crown's top
           for(let j=0;j<k;j++){const f=V((R()-.5)*1.4,1,(R()-.5)*1.4).normalize();
             out.push({p:e.clone().add(V((R()-.5)*.32,.06+R()*.12,(R()-.5)*.32)),q:new THREE.Quaternion().setFromUnitVectors(UPV,f).multiply(q5.setFromAxisAngle(UPV,R()*6.28)),s:.054+R()*.014,v:.88+R()*.2});}}
         return out;}}});

   /* 木芙蓉 (Hibiscus mutabilis): a big many-stemmed shrub with broad five-lobed leaves and large, half-double flowers that open white,
      blush pink through the afternoon and are deep pink by dusk (the tint is set each frame) */
   species({key:'hibiscus',fall:{size:.075,w:.95,hw:[.3,.8,1,.85,0],curl:.15,c0:0xEBB3C1,cm:0xF3C6D1,c1:0xF7D3DC},buds:{geo:budGeo(0xD8C9A8,0x6E8A4A,1.15),share:.35},name:'木芙蓉',seed:5154,from:MONTH[8],to:MONTH[10],petal:0xF2B8C6,petalRate:.6,petalSize:2,
     tree:{bark:0x7A6C5C,bark2:0x8E7F6B,stems:6,stemLean:[.15,.45],size:1.3,L:[{len:1.5,rad:.05,kids:4,from:.4,wob:.18,up:.01,tip:.45},
       {len:.6,rad:.65,ang:.7,kids:3,from:.3,wob:.25,up:.02,short:.3},
       {len:.6,rad:.6,ang:.6,wob:.3,up:.03}]},
     leaves:{geo:leafGeo({stalk:.3,w:.42,zs:[0,.3,.65,1],hw:[.3,.95,.7,0],fold:.06,curl:-.1,lobes:[{len:1},{a:.6,len:.85},{a:-.6,len:.85},{a:1.2,len:.6},{a:-1.2,len:.6}],c0:0x547E40,cm:0x5F8A49,c1:0x6C9553}),
       place:leavesAlong({n:1300,size:[.14,.19],spread:1.1,droop:.4,lift:.05}),boughs:.6},leafMax:1,
     flowers:{geo:flowerGeo({rings:[{n:5,len:1,w:.95,cup:.3,curl:.18,r0:.04,zs:PETAL,hw:[.3,.75,.95,1,.85,0],fold:-.08,c0:0xF4DCE2,cm:0xFFFFFF,c1:0xFFFFFF},
           {n:5,len:.62,w:.9,cup:.75,curl:.12,r0:.03,rot:.63,zs:PETAL,hw:[.3,.75,.95,1,.85,0],fold:-.08,c0:0xF0D2DA,cm:0xFDF7F8,c1:0xFFFFFF}],
         centre:[{geo:new THREE.CylinderGeometry(.03,.045,.38,5).translate(0,.19,0),c:0xF4EAC4},{geo:new THREE.OctahedronGeometry(.06,0),c:0xEED37A,y:.38}]}),
       place:(R,at,T)=>{const out=[];for(let i=0;i<T.twigs.length*3.2;i++){const tw=T.twigs[Math.floor(R()*T.twigs.length)],j=Math.max(1,tw.length-1-Math.floor(R()*2)),e=tw[j];   // at and near the twig ends
           const f=e.clone().setY(0).normalize().multiplyScalar(.9).add(V((R()-.5)*1.1,.7+R()*.6,(R()-.5)*1.1)).normalize();
           out.push({p:e.clone().addScaledVector(f,.04),q:new THREE.Quaternion().setFromUnitVectors(UPV,f).multiply(q5.setFromAxisAngle(UPV,R()*6.28)),s:.075+R()*.02,v:.95+R()*.06});}
         return out;},boughs:.5},dayColour:true});

   /* 美人樹 (Ceiba speciosa): a green, bottle-bellied trunk studded with thorns; spreading branches with few leaves left
      and masses of pink flowers, narrow petals paling to a cream, streaked throat round a long cream column */
   const silkProf=t=>1+1.1*Math.exp(-Math.pow((t-.22)/.2,2));
   species({key:'silkfloss',fall:{size:.06,w:.42,hw:[.3,.75,1,.8,0],curl:-.3,c0:0xFBEBCB,cm:0xEC80B2,c1:0xDB5A98},buds:{geo:budGeo(0x9DA86C,0x6E7A4E,1.6),share:.2},name:'美人樹',seed:5155,from:MONTH[10],to:365,petal:0xE985B2,petalRate:1,petalSize:1.6,
     tree:{bark:0x75866A,bark2:0x8C9A78,lean:.04,size:1.05,prof:silkProf,L:[{len:2.6,rad:.15,kids:6,from:.66,wob:.08,tip:.5},
       {len:1.0,rad:.55,ang:1.0,kids:4,from:.25,wob:.18,up:.005,short:.3,out:.012},
       {len:.58,rad:.6,ang:.65,kids:3,from:.25,wob:.26,up:.02,short:.3},
       {len:.55,rad:.55,ang:.6,kids:3,from:.3,wob:.3,up:.01,short:.3},
       {len:.55,rad:.6,ang:.55,kids:3,from:.4,wob:.34,up:0,short:.3},
       {len:.42,rad:.6,ang:.6,wob:.4,up:.01}]},
     extra:R=>{const gb=GB();for(let i=0;i<70;i++){const t=.04+R()*.6,y=-.1+t*2.6*1.05,an=R()*6.28,r=.15*1.05*(1-t*.5)*silkProf(t);   // its thorns
         gb.add(new THREE.ConeGeometry(.022,.07,4),new THREE.Matrix4().makeRotationY(-an).multiply(mat(r,y,0,0,0,-Math.PI/2,1)),0x5E6B50);}
       return gb.geo();},
     leaves:{geo:leafGeo({stalk:.4,w:.28,zs:[0,.3,.65,1],hw:[.2,.9,.8,0],fold:.08,lobes:[{len:.8},{a:.65,len:.7},{a:-.65,len:.7},{a:1.25,len:.55},{a:-1.25,len:.55}],c0:0x648C48,cm:0x6F9650,c1:0x7DA25A}),
       place:leavesAlong({n:1000,size:[.11,.15],spread:1,droop:.4}),boughs:.4},leafMax:.5,
     flowers:{geo:flowerGeo({rings:[{n:5,len:1,w:.42,cup:.4,curl:-.35,r0:.05,zs:PETAL5,hw:[.3,.75,1,.8,0],c0:0xFBEBCB,cm:0xEC80B2,c1:0xDB5A98}],
         centre:[{geo:new THREE.CylinderGeometry(.035,.045,.55,5).translate(0,.27,0),c:0xF5E9CC},{geo:new THREE.OctahedronGeometry(.07,0),c:0xF0DDB0,y:.56}]}),
       place:(R,at)=>{const out=[];for(let i=0;i<3000;i++){const {p,d}=at(),f=V((R()-.5)*1.3,.5+R()*.8,(R()-.5)*1.3).addScaledVector(d,.5).normalize();
           out.push({p:p.addScaledVector(f,.03),q:new THREE.Quaternion().setFromUnitVectors(UPV,f).multiply(q5.setFromAxisAngle(UPV,R()*6.28)),s:.062+R()*.016,v:.85+R()*.25});}
         return out;},boughs:.4}});
   // petals and flowers drifting down from whichever tree is in bloom
   const PET=17,petM=new THREE.InstancedMesh(SPECIES[0].fallGeo,new THREE.MeshToonMaterial(Object.assign({vertexColors:true,gradientMap:gradMap,side:THREE.DoubleSide},ONLY_MOUNTAIN)),PET);
   const petals=[];for(let i=0;i<PET;i++)petals.push({t:Math.random()*8,x:0,y:-99,z:0,vx:0,vz:0,spin:Math.random()*6});petM.count=0;scene.add(petM);
   // wildflowers among the grass: 咸豐草 (white petals, yellow eye), 紫花藿香薊 (lavender puffs), 台灣百合 (white trumpets, spring only)
   const FLOWER={
     bidens:build([{geo:new THREE.CylinderGeometry(.005,.007,.34,4),c:0x7E9157,y:.17},
       {geo:new THREE.CircleGeometry(.032,6),c:0xF6F1E4,y:.345,rx:-Math.PI/2+.25},{geo:new THREE.SphereGeometry(.012,6,4),c:0xE0B83A,y:.35}]),
     ageratum:build([{geo:new THREE.CylinderGeometry(.005,.007,.3,4),c:0x768A52,y:.15},
       ...[[0,0],[.025,.01],[-.02,.018],[.008,-.024],[-.012,-.012]].map(([x,z],i)=>({geo:new THREE.IcosahedronGeometry(.02,0),c:i%2?0xA99CD8:0x9C8FCF,x,y:.31+i*.004,z}))]),
     lily:build([{geo:new THREE.CylinderGeometry(.007,.01,.72,5),c:0x6F8650,y:.36},
       {geo:new THREE.ConeGeometry(.045,.15,8,1,true),c:0xF7F3EA,x:.05,y:.69,rz:-1.9},{geo:new THREE.ConeGeometry(.04,.14,8,1,true),c:0xF2EDE2,x:-.04,y:.64,z:.02,rz:1.95,ry:.4},
       {geo:new THREE.IcosahedronGeometry(1,0),c:0x7C9658,y:.3,sx:.015,sy:.12,sz:.03,rz:.35}]),
   };
   const FCOUNT={bidens:560,ageratum:360,lily:110},fl={},flowerSpots=[];
   for(const k in FLOWER){fl[k]=new THREE.InstancedMesh(FLOWER[k],windMaterial('fl-'+k,.09),FCOUNT[k]);
     for(let i=0;i<FCOUNT[k];i++){let x,z,d,tries=0;do{d=.9+Math.pow(NR(),1.7)*10.5;x=3.7+(NR()-.5)*(2.2+d*1.15);z=-3.5-d;tries++;}while(tries<20&&Math.hypot(x-TX,z-TZ)<.45);
       const s=(k==='lily'?.9:1)*(.8+NR()*.5);q4.setFromEuler(new THREE.Euler((NR()-.5)*.15,NR()*6.28,(NR()-.5)*.15));m4.compose(v4.set(x,mountainH(x,z)-.02,z),q4,s4.set(s,s,s));fl[k].setMatrixAt(i,m4);
       const v=.9+NR()*.2;fl[k].setColorAt(i,c4.setRGB(v,v,v));if(k!=='lily')flowerSpots.push([x,mountainH(x,z)+.34*s,z]);}
     scene.add(fl[k]);}
   // blue tiger butterflies (青斑蝶): dark wings with pale blue panels, flitting over the flowers by day
   const wingTex=ctex(64,64,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='#22262B';g.beginPath();g.moveTo(2,30);g.bezierCurveTo(8,0,52,-2,63,7);g.bezierCurveTo(60,25,42,32,30,34);g.bezierCurveTo(44,40,52,56,40,62);g.bezierCurveTo(22,64,6,50,2,34);g.closePath();g.fill();
     g.fillStyle='#BFDCEB';for(const [x,y,rx,ry,a] of [[18,18,7,4,.5],[30,13,6,3.5,.3],[42,11,5,3,.2],[52,13,3.5,2.5,0],[20,44,6,4,-.4],[32,50,5,3.5,-.6],[13,30,5,3,0],[26,26,4,2.5,.4]]){g.beginPath();g.ellipse(x,y,rx,ry,a,0,7);g.fill();}
     g.fillStyle='#E9F2F6';for(let i=0;i<10;i++){g.beginPath();g.arc(56-i*1.8,8+i*.4,1,0,7);g.fill();}});
   const wingMat=new THREE.MeshBasicMaterial(Object.assign({map:wingTex,alphaTest:.5,side:THREE.DoubleSide,color:0xffffff},ONLY_MOUNTAIN));
   const wingGeo=new THREE.PlaneGeometry(.075,.075).translate(.0375,0,0).rotateX(Math.PI/2);   // the forewing (top of the drawing) points forward, the way it flies
   const bodyMat=new THREE.MeshBasicMaterial(Object.assign({color:0x1E2124},ONLY_MOUNTAIN));
   const flies=[];
   for(let i=0;i<4;i++){const g=new THREE.Group(),L=new THREE.Mesh(wingGeo,wingMat),Rw=new THREE.Mesh(wingGeo,wingMat),b=new THREE.Mesh(new THREE.CylinderGeometry(.004,.003,.05,5).rotateX(Math.PI/2),bodyMat);
     Rw.scale.x=-1;L.rotation.order=Rw.rotation.order='ZYX';g.rotation.order='YXZ';g.add(L,Rw,b);scene.add(g);   // wings: twist about their own span, then raise/lower
     const sp=flowerSpots[Math.floor(NR()*flowerSpots.length)];
     flies.push({g,L,R:Rw,pos:new THREE.Vector3(sp[0],sp[1]+.6,sp[2]),vel:new THREE.Vector3(),target:new THREE.Vector3(),rest:0,next:0,ph:NR(),show:0,beats:0,glide:0,gl:0,bask:0,bt:0,theta:1.4});}
   /* a butterfly's wingbeat, after the field studies: big, slow strokes (well over 100°) — from almost touching over the back
      down to below level — a little faster down than up; the wing twists one way on the downstroke and back on the upstroke,
      and the body heaves up and pitches nose-up with each downstroke. Danaids flap softly and slowly; here ~3.5 beats a second (slowed to read calmly in the room),
      in bouts broken by short glides on slightly raised wings. */
   const TOP=1.45,BOT=-.55,ease=x=>(1-Math.cos(Math.PI*x))/2;
   const stroke=ph=>ph<.45?{th:TOP+(BOT-TOP)*ease(ph/.45),tw:.24*Math.sin(Math.PI*ph/.45)}:{th:BOT+(TOP-BOT)*ease((ph-.45)/.55),tw:-.18*Math.sin(Math.PI*(ph-.45)/.55)};
   const pose=(f,th,tw)=>{f.theta=th;f.L.rotation.z=th;f.R.rotation.z=-th;f.L.rotation.x=f.R.rotation.x=tw;};
   let seasonAt=-1e9,active=null,lilyAmt=0;
   const wrapD=x=>((x+182.5)%365+365)%365-182.5;   // days from a date, the short way round the year
   const HIB_WHITE=new THREE.Color(0xFFFFFF),HIB_PINK=new THREE.Color(0xF4B6C8),HIB_DEEP=new THREE.Color(0xE07A9A);
   function updateSeason(ms){const d=new Date(ms+8*HR),y=d.getUTCFullYear(),doy=(Date.UTC(y,d.getUTCMonth(),d.getUTCDate())-Date.UTC(y,0,1))/864e5+(d.getUTCHours()+d.getUTCMinutes()/60)/24;
     let best=0;active=null;
     for(const sp of SPECIES){const d1=wrapD(doy-sp.from),d2=wrapD(doy-sp.to);
       const pres=smooth(-1.5,1.5,d1)*(1-smooth(-1.5,1.5,d2));          // grows in round the first day, sinks away round the last
       const bloom=smooth(-1,7,d1)*(1-smooth(-7,1,d2));                  // the flowers open over the first week and fade over the last
       sp.g.visible=pres>.002;sp.g.scale.setScalar(.12+.88*pres);sp.bloom=bloom;
       if(sp.flower)sp.flower.count=Math.round(sp.flowers.n*bloom);
       if(sp.bud)sp.bud.count=Math.round(sp.budN*smooth(-2,2,d1)*(1-smooth(-10,-3,d2)));   // buds come first and are gone before the end
       if(sp.leaf)sp.leaf.count=Math.round(sp.leaves.n*sp.leafMax*(sp.leafLate?smooth(25,55,d1):1)*smooth(-1.5,3,d1));
       if(pres*bloom>best){best=pres*bloom;active=sp;}}
     lilyAmt=smooth(92,105,doy)*(1-smooth(170,185,doy));                 // lilies in April to June
     fl.lily.count=Math.round(FCOUNT.lily*lilyAmt);
     if(active&&petM.geometry!==active.fallGeo)petM.geometry=active.fallGeo;}
   natureTick=(dt,now)=>{
     const ms=tpeMs();
     if(Math.abs(ms-seasonAt)>20e3){seasonAt=ms;updateSeason(ms);}
     { // 木芙蓉 changes colour through the day: white in the morning, pink in the afternoon, deep pink by dusk
       const hib=SPECIES.find(s=>s.dayColour);if(hib&&hib.g.visible){const h=tpeParts(ms).hour;hib.flower.material.color.copy(HIB_WHITE).lerp(HIB_PINK,smooth(9,15,h)).lerp(HIB_DEEP,smooth(15,18.5,h));}}
     // petals (or whole flowers) drifting down from the tree in bloom
     const fall=active&&active.bloom>.3;let pc=0;const src=active,sc=src?src.g.scale.x:1,ps=src?src.fall.size:1;
     for(const p of petals){if(!fall&&p.y<-50)continue;p.t-=dt*(src?src.petalRate:1);
       if(p.y<-50||p.t<0&&p.y<(src?src.oy:-9)){if(!fall){p.y=-99;continue;}const t=src.tips[Math.floor(Math.random()*src.tips.length)];p.x=src.ox+t[0]*sc+(Math.random()-.5)*.8;p.y=src.oy+t[1]*sc;p.z=src.oz+t[2]*sc+(Math.random()-.5)*.8;p.vx=(Math.random()-.3)*.25;p.vz=(Math.random()-.5)*.2;p.t=2+Math.random()*6;}
       p.y-=dt*(.32+.1*Math.sin(now/600+p.spin));p.x+=dt*(p.vx+.12*Math.sin(now/900+p.spin));p.z+=dt*p.vz;
       if(p.y<mountainH(p.x,p.z)+.01){p.y=-99;continue;}
       q4.setFromEuler(new THREE.Euler(now/400+p.spin,now/700+p.spin*2,0));m4.compose(v4.set(p.x,p.y,p.z),q4,s4.set(ps,ps,ps));petM.setMatrixAt(pc++,m4);}
     petM.count=pc;petM.instanceMatrix.needsUpdate=true;
     // butterflies: out on fair days, resting on a flower now and then
     const want=smooth(.35,.6,dayness)*(1-smooth(.05,.2,wx.rain))*(1-smooth(.5,.8,wx.thunder));
     wingMat.color.setScalar(.55+.45*dayness);
     for(const f of flies){f.show=lerp(f.show,want,1-Math.pow(.3,dt));const vis=f.show>.02;f.g.visible=vis;if(!vis)continue;
       f.next-=dt;
       if(f.rest>0){f.rest-=dt;   // perched: wings folded up over the back; now and then opened slowly to bask, then closed again
         if(f.bask<=0&&Math.random()<dt*.35){f.bask=1;f.bt=0;}
         let open=0;if(f.bask>0){f.bt+=dt;const T=2.6;open=Math.sin(Math.PI*Math.min(1,f.bt/T));if(f.bt>=T)f.bask=0;}
         const want=1.5-1.25*open;pose(f,f.theta+(want-f.theta)*Math.min(1,dt*8),0);
         f.g.rotation.x=lerp(f.g.rotation.x,-.25,Math.min(1,dt*5));f.g.scale.setScalar(f.show);if(f.rest<=0){f.next=0;f.beats=0;f.glide=0;}continue;}
       if(f.next<=0){if(Math.random()<.35){const sp=flowerSpots[Math.floor(Math.random()*flowerSpots.length)];f.target.set(sp[0],sp[1]+.03,sp[2]);f.landing=true;}
         else{const x=3.7+(Math.random()-.5)*5,z=-4.6-Math.random()*6;f.target.set(x,mountainH(x,z)+.4+Math.random()*1.1,z);f.landing=false;}f.next=2.5+Math.random()*3;}
       tmpT.subVectors(f.target,f.pos);const dist=tmpT.length();
       if(f.landing&&dist<.06){f.pos.copy(f.target);f.vel.set(0,0,0);f.rest=1.5+Math.random()*3.5;f.landing=false;}
       tmpT.normalize().multiplyScalar(1.1);tmpT.x+=Math.sin(now/230+f.ph)*.7;tmpT.y+=Math.sin(now/170+f.ph*2)*.6;tmpT.z+=Math.cos(now/260+f.ph)*.7;   // the wobbly, bobbing flight
       f.vel.lerp(tmpT,1-Math.pow(.05,dt));f.pos.addScaledVector(f.vel,dt*.7);
       const gy=mountainH(f.pos.x,f.pos.z)+.12;if(f.pos.y<gy)f.pos.y=gy;
       if(f.vel.lengthSq()>1e-4)f.g.rotation.y=Math.atan2(f.vel.x,f.vel.z);
       // flapping in bouts of a few beats, with a short glide between some of them
       if(f.glide>0){f.glide-=dt;if(f.glide<=0)f.beats=0;}
       else{f.ph+=dt*(3.5+.4*Math.sin(f.ph*.3+f.L.id));if(f.ph>=1){f.ph-=1;f.beats++;
         if(f.beats>=2+(f.L.id%3)&&Math.random()<.55&&!f.landing)f.glide=.35+Math.random()*.55;}}
       f.gl+=((f.glide>0?1:0)-f.gl)*Math.min(1,dt*10);
       const S=stroke(f.ph);pose(f,S.th+(.32-S.th)*f.gl,S.tw*(1-f.gl));
       const beat=(1-f.gl),cyc=Math.PI*2*f.ph;
       f.g.position.copy(f.pos);f.g.position.y+=.007*beat*Math.sin(cyc-1.4);   // the body heaves up on each downstroke
       f.g.rotation.x=-.08-.13*beat*Math.sin(cyc-.6);                          // and pitches nose-up with it
       f.g.scale.setScalar(f.show);}
   };}
}
// mist: lives in the mountain world only
const mistSprites=[];const RM=rng(5);
for(let i=0;i<46;i++){const near=i<16;const s=new THREE.Sprite(new THREE.SpriteMaterial(Object.assign({map:puffTex,transparent:true,depthWrite:false,opacity:0,color:0xffffff},ONLY_MOUNTAIN)));
  const d=near?10+RM()*40:40+RM()*160,x=3.8+(RM()-.5)*(50+d*1.6),z=-3.5-d;
  s.position.set(x,mountainH(x,z)+(near?2+RM()*5:4+RM()*14),z);const sc=near?10+RM()*14:28+RM()*40;s.scale.set(sc*1.8,sc*.7,1);
  s.userData={base:near?.0:.06,drift:RM()*6};scene.add(s);mistSprites.push(s);}
// the mountain world's own materials: dimmed after dark (the room's ambient light would otherwise keep the hills bright)
const mountainMats=[];scene.traverse(o=>{const m=o.material;if(m&&m.isMeshToonMaterial&&m.stencilWrite&&m.stencilFunc===THREE.EqualStencilFunc&&m.stencilRef===1&&!mountainMats.includes(m))mountainMats.push(m);});
// fireflies over the meadow below the mountain window: clear (not rainy) nights only
const FF=47,ffPos=new Float32Array(FF*3),ffSeed=new Float32Array(FF*4);{const RF=rng(77);
  for(let i=0;i<FF;i++){const d=1.2+Math.pow(RF(),1.3)*13,x=3.8+(RF()-.5)*(5+d*1.1),z=-3.6-d;
    ffPos.set([x,mountainH(x,z)+.25+RF()*1.6,z],i*3);ffSeed.set([RF()*6.28,.5+RF()*.9,RF(),RF()*6.28],i*4);}}
const ffGeo=new THREE.BufferGeometry();ffGeo.setAttribute('position',new THREE.BufferAttribute(ffPos,3));ffGeo.setAttribute('seed',new THREE.BufferAttribute(ffSeed,4));
const ffU={uTime:{value:0},uAmt:{value:0},uPR:{value:renderer.getPixelRatio()}};
const fireflies=new THREE.Points(ffGeo,new THREE.ShaderMaterial(Object.assign({uniforms:ffU,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,fog:false,
  vertexShader:`attribute vec4 seed;uniform float uTime,uAmt,uPR;varying float vB;
  void main(){float t=uTime*seed.y;
    vec3 p=position+vec3(sin(t*.37+seed.x)*.55+sin(t*.9+seed.w)*.15, sin(t*.53+seed.w)*.28, cos(t*.31+seed.x)*.5);   // slow wandering
    float cyc=fract(uTime*.16*seed.y+seed.z);                       // each one flashes on its own rhythm
    float fl=smoothstep(0.,.08,cyc)*(1.-smoothstep(.08,.32,cyc));
    vB=uAmt*(.12+.88*fl);
    vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
    gl_PointSize=uPR*(8.+5.*fl)*(6./max(-mv.z,1.));}`,
  fragmentShader:`varying float vB;void main(){vec2 c=gl_PointCoord-.5;float r=length(c);
    float a=(exp(-r*r*140.)*1.4+.22*exp(-r*r*28.))*(1.-smoothstep(.3,.5,r));if(vB<.003||r>.5)discard;   // sharp core, glow fades to zero before the point's square edge
    gl_FragColor=vec4(vec3(.96,1.,.84)*a*vB,1.);}`},ONLY_MOUNTAIN)));
fireflies.frustumCulled=false;fireflies.renderOrder=2;scene.add(fireflies);
// rain
const RAIN=1600,rpos=new Float32Array(RAIN*6),rseed=[];const RR=rng(9);
for(let i=0;i<RAIN;i++){let x,z;do{x=-30+RR()*70;z=-34+RR()*64;}while(x>-5.4&&x<5.4&&z>-3.8&&z<3.8);rseed.push({x,z,y:-6+RR()*22,v:8+RR()*3});}
const rgeo=new THREE.BufferGeometry();rgeo.setAttribute('position',new THREE.BufferAttribute(rpos,3));
const rain=new THREE.LineSegments(rgeo,new THREE.LineBasicMaterial({color:0xd4dce2,transparent:true,opacity:0}));rain.frustumCulled=false;scene.add(rain);

/* ---------- lights ---------- */
const hemi=new THREE.HemisphereLight(0xdfe9f2,0xa8937a,.4);scene.add(hemi);
const amb=new THREE.AmbientLight(0xfff0dc,.25);scene.add(amb);
const sun=new THREE.DirectionalLight(0xffffff,1.6);sun.castShadow=true;
{const S=LOW?1024:4096;sun.shadow.mapSize.set(S,S);}   // finer shadows on computers; phones keep the lighter map
Object.assign(sun.shadow.camera,{left:-11,right:11,top:11,bottom:-11,near:1,far:70});
sun.shadow.bias=-.0004;sun.shadow.normalBias=.018;sun.shadow.radius=5.5;sun.target.position.set(0,0,0);scene.add(sun,sun.target);
const moon=new THREE.DirectionalLight(0x9fb2d6,0);moon.position.set(-10,25,-15);scene.add(moon);
const balFill=new THREE.PointLight(0xdfe8f0,0,7,1.8);balFill.position.set(-2.8,2.1,-3.25);scene.add(balFill);   // daylight spilling in at the balcony door: kept at the doorway so it doesn't floodlight the white wall
const winFill=new THREE.PointLight(0xe6eef0,0,7,1.5);winFill.position.set(3.8,1.8,-2.9);scene.add(winFill);

/* ---------- time & weather (Taipei) ----------
   Sun and moon follow real astronomy for Taipei; every visitor sees Taipei time.
   Azimuth is gently remapped so sunrise lands on the right of the sea view and sunset on the left;
   altitude and timing stay real. Weather is deterministic from Taipei time, so all visitors share one sky. */
const C=h=>new THREE.Color(h);
const meteor={t:-1,dur:1,b:1};
const PAL={nightTop:C(0x0a1228),nightHor:C(0x1d2846),dayTop:C(0x6a9fd4),dayHor:C(0xdbe7ee),duskTop:C(0x4f5f8c),duskHor:C(0xf2a76a),grey:C(0x9ba3a8),greyTop:C(0x7d868d),deepDay:C(0x24596E),deepNight:C(0x15233D)};
const TPE={lat:25.033,lng:121.565},HR=3600e3,DAYMS=864e5;
function tpeMs(){const n=Date.now();if(S.timeMode!=='manual')return n;const mid=Math.floor((n+8*HR)/DAYMS)*DAYMS-8*HR;return mid+S.hour*HR;}
function tpeParts(ms){const d=new Date(ms+8*HR);return {month:d.getUTCMonth(),hour:d.getUTCHours()+d.getUTCMinutes()/60+d.getUTCSeconds()/3600};}
// --- compact solar / lunar ephemeris (after V. Agafonkin's SunCalc, from Meeus) ---
const AST=(()=>{const rad=Math.PI/180,J1970=2440588,J2000=2451545,e=rad*23.4397,sin=Math.sin,cos=Math.cos,tan=Math.tan,asin=Math.asin,atan=Math.atan2,acos=Math.acos;
  const toDays=ms=>ms/DAYMS-.5+J1970-J2000;
  const ra=(l,b)=>atan(sin(l)*cos(e)-tan(b)*sin(e),cos(l)),dec=(l,b)=>asin(sin(b)*cos(e)+cos(b)*sin(e)*sin(l));
  const az=(H,phi,d)=>atan(sin(H),cos(H)*sin(phi)-tan(d)*cos(phi)),alt=(H,phi,d)=>asin(sin(phi)*sin(d)+cos(phi)*cos(d)*cos(H));
  const sid=(d,lw)=>rad*(280.16+360.9856235*d)-lw;
  const sunC=d=>{const M=rad*(357.5291+.98560028*d),C=rad*(1.9148*sin(M)+.02*sin(2*M)+.0003*sin(3*M)),L=M+C+rad*102.9372+Math.PI;return {dec:dec(L,0),ra:ra(L,0)};};
  const moonC=d=>{const L=rad*(218.316+13.176396*d),M=rad*(134.963+13.064993*d),F=rad*(93.272+13.22935*d),l=L+rad*6.289*sin(M),b=rad*5.128*sin(F),dt=385001-20905*cos(M);return {ra:ra(l,b),dec:dec(l,b),dist:dt};};
  const lw=rad*-TPE.lng,phi=rad*TPE.lat;
  return {
    sun(ms){const d=toDays(ms),c=sunC(d),H=sid(d,lw)-c.ra;return {az:az(H,phi,c.dec),alt:alt(H,phi,c.dec)};},
    moon(ms){const d=toDays(ms),c=moonC(d),H=sid(d,lw)-c.ra;let h=alt(H,phi,c.dec);h+=rad*.017/tan(h+rad*10.26/(h+rad*5.10));return {az:az(H,phi,c.dec),alt:h};},
    hours(ms){const d=toDays(ms),s=sunC(d),m=moonC(d),st=sid(d,lw);return {moonH:st-m.ra,sunH:st-s.ra,moonDist:m.dist};},   // hour angles, for the tide
    illum(ms){const d=toDays(ms),s=sunC(d),m=moonC(d),sd=149598000,ph=acos(sin(s.dec)*sin(m.dec)+cos(s.dec)*cos(m.dec)*cos(s.ra-m.ra)),
      inc=atan(sd*sin(ph),m.dist-sd*cos(ph)),ang=atan(cos(s.dec)*sin(s.ra-m.ra),sin(s.dec)*cos(m.dec)-cos(s.dec)*sin(m.dec)*cos(s.ra-m.ra));
      return {fraction:(1+cos(inc))/2,phase:.5+.5*inc*(ang<0?-1:1)/Math.PI,inc};}};})();
/* ---------- tide: two highs and two lows a day, about 50 minutes later each day, following the real moon and sun.
   The moon's pull (M2) and the sun's (S2) add up near new and full moon (spring tides) and partly cancel at the quarters (neap tides);
   a nearer moon gives bigger tides. An approximation from the sky, not a tide table. ---------- */
const TIDE={amp:.38,lag:0};   // metres at an average spring tide; lag = hours after the moon crosses the meridian that high water comes
function tideAt(ms){const o=AST.hours(ms),lag=TIDE.lag*Math.PI/12*1.035;
  const near=Math.pow(385001/o.moonDist,3);
  return TIDE.amp*(Math.cos(2*(o.moonH-lag))*near+.46*Math.cos(2*(o.sunH-lag)))/1.46;}
// how far the waterline moves up (+) or down (-) the beach for a given sea level
function tideShift(T){T=Math.min(T,.6);return T>=-4/15?T*15:Math.max(-20,-4+(T+4/15)/.125);}   // matches terrainH's tidal slope
const tide={h:0,s:0,wet:0,state:'',at:-1};
function updateTide(ms){
  if(Math.abs(ms-tide.at)<20000)return;tide.at=ms;
  const T=tideAt(ms),T2=tideAt(ms+20*60e3);tide.h=T;tide.s=tideShift(T);
  let wet=tide.s;for(let k=1;k<=12;k++)wet=Math.max(wet,tideShift(tideAt(ms-k*15*60e3))-k*.12);   // the highest the water reached in the last three hours, drying from the top
  tide.wet=wet-tide.s;
  const rising=T2>T,ext=Math.abs(T2-T)<TIDE.amp*.025;
  tide.state=ext?(T>0?'滿潮':'乾潮'):(rising?'漲潮':'退潮');}
// compass bearing (0 = north, clockwise) -> bearing shown in the room: rise and set squeezed onto the sea, midday swings over the house
function viewBearing(A){A=((A%360)+360)%360;const w=A>180,a=w?360-A:A;
  const m=a<=60?a*25/60:a<=120?25+(a-60)*30/60:55+(a-120)*125/60;return w?-m:m;}
function skyDir(azS,alt,out){const A=azS*180/Math.PI+180,D=viewBearing(A)*Math.PI/180,ca=Math.cos(alt);return out.set(Math.sin(D)*ca,Math.sin(alt),-Math.cos(D)*ca).normalize();}
function moonPhaseName(p){return p<.03||p>.97?'新月':p<.22?'眉月':p<.28?'上弦月':p<.47?'盈凸月':p<.53?'滿月':p<.72?'虧凸月':p<.78?'下弦月':'殘月';}
// --- weather: one plan for everyone, read from Taipei time ---
const hashN=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x);};
const SLOT=50*60e3;
// per month for Taipei: [passing rain cell, steady rain (plum rains in May-June, NE monsoon drizzle in winter), afternoon thunderstorm]
const CLIM=[[.10,.24,0],[.12,.24,0],[.16,.16,.02],[.16,.10,.05],[.16,.20,.12],[.18,.24,.2],[.10,.04,.45],[.12,.06,.45],[.14,.08,.25],[.10,.10,.02],[.08,.16,0],[.08,.22,0]];
const evCache=new Map();
function slotEvent(k){if(evCache.has(k))return evCache.get(k);const ms=k*SLOT,{month,hour}=tpeParts(ms+SLOT/2),c=CLIM[month],r=hashN(k),r2=hashN(k+.37),r3=hashN(k+.71);
  const tp=(hour>=13&&hour<19)?c[2]:0;let ev=null;
  if(r<tp)ev={type:'thunder',start:ms+r2*SLOT*.4,dur:(30+r3*25)*60e3,side:r3<.5?-1:1,power:.85+r2*.15};
  else if(r<tp+c[0])ev={type:'cell',start:ms+r2*SLOT*.5,dur:(24+r3*18)*60e3,side:r3<.5?-1:1,power:.55+r2*.4};
  evCache.set(k,ev);if(evCache.size>64)evCache.delete(evCache.keys().next().value);return ev;}
const vnoise=t=>{const i=Math.floor(t),f=t-i,u=f*f*(3-2*f);return lerp(hashN(i+.13),hashN(i+1.13),u);};
function weatherAt(ms){const out={cloud:0,rain:0,thunder:0,mist:0,cellAmt:0,cellAz:0,cellAlt:.3,curtain:0};
  const {month,hour}=tpeParts(ms);
  const monsoon=month>=9||month<=2;
  const warm=month>=4&&month<=10;
  out.cloud=.03+.3*vnoise(ms/(19*HR)+1.3)                          // each day has its own character: some clear all day, some cloudy
    +.36*vnoise(ms/(2.6*HR))+.06*vnoise(ms/(55*60e3)+5.1)            // clouds build and thin slowly, over hours
    +(warm?.2:.08)*smooth(10,14,hour)*(1-smooth(17,20.5,hour))       // afternoons build up cloud, evenings clear (more so in the warm months)
    +(monsoon?.12:0);
  out.cloud=Math.min(out.cloud,.9);   // fair-weather clouds, never enough to rain on their own
  // long spells of steady rain (plum rains, NE-monsoon drizzle): a slow wetness that lasts hours, not minutes
  const c0=CLIM[month],wet=vnoise(ms/(5*HR)+3.7),thrW=1-c0[1]*1.6;
  out.cloud=Math.max(out.cloud,.95*smooth(thrW-.14,thrW,wet));
  out.rain=Math.max(out.rain,smooth(thrW,thrW+.04,wet)*(monsoon?.22+.25*vnoise(ms/(35*60e3)+9):.3+.45*vnoise(ms/(35*60e3)+9)));
  out.mist=Math.max(out.mist,.75*smooth(thrW-.06,thrW+.02,wet));
  if((month>=10||month<=2)&&hour>=5&&hour<9)out.mist=.45*smooth(5,6.5,hour)*(1-smooth(8,9,hour));   // cool-season morning mist in the hills
  const k=Math.floor(ms/SLOT);
  for(let j=k-2;j<=k+1;j++){const ev=slotEvent(j);if(!ev)continue;const s=(ms-ev.start)/ev.dur;
    const sinceEnd=(ms-(ev.start+ev.dur))/60e3;if(sinceEnd>0&&sinceEnd<50)out.mist=Math.max(out.mist,(1-sinceEnd/50)*.85);   // the hills steam after rain
    if(s<-.5||s>1.5)continue;
    if(ev.type==='steady'){out.cloud=Math.max(out.cloud,.95*smooth(-.35,0,s)*(1-smooth(1,1.35,s)));out.rain=Math.max(out.rain,ev.power*smooth(0,.1,s)*(1-smooth(.9,1,s)));continue;}
    // a cell crosses the sky: from one horizon, overhead, to the other; it rains here only while it is above
    const amt=smooth(-.45,-.05,s)*(1-smooth(1.05,1.45,s)),cs=clamp(s,-.2,1.2);
    out.cloud=Math.max(out.cloud,.55+.4*amt*Math.sin(Math.PI*clamp(s,0,1)));
    const here=smooth(.3,.42,s)*(1-smooth(.6,.72,s))*ev.power;
    if(amt>out.cellAmt){out.cellAmt=amt;out.cellAz=ev.side*(-80+160*clamp(cs,0,1))*Math.PI/180;out.cellAlt=Math.max(.06,Math.sin(Math.PI*clamp(cs,0,1))*1.3);
      out.curtain=amt*ev.power*(1-smooth(.35,.7,out.cellAlt));}
    out.rain=Math.max(out.rain,here);
    if(ev.type==='thunder')out.thunder=Math.max(out.thunder,amt*smooth(.05,.25,s)*(1-smooth(.75,.95,s)));}
  out.cloud=Math.max(out.cloud,out.rain>0?.75:0);   // no rain from a clear sky
  return out;}
/* Taipei's real weather (the 「台北」 setting): the Worker asks Open-Meteo every ten minutes; the room turns it into the same few numbers the
   simulation gives (cloud, rain, thunder, mist), eases from the last reading to the new one over ten minutes, and falls back to the simulation
   when there is no reading (offline, Worker down) or it is over two hours old, or when you preview another hour. */
const REALWX={cur:null,prev:null,t0:0,d:null};
function wxFromReal(d){const code=d.code|0,p=Math.max(0,+d.precip||0),thunder=code>=95?.85:0;
  let rain=p<=.04?0:clamp(.12+.3*Math.log2(1+p),0,1);if((code>=51&&code<=67)||(code>=80&&code<=82))rain=Math.max(rain,.14);if(thunder)rain=Math.max(rain,.6);
  const mist=Math.max(code===45||code===48?.85:0,.75*smooth(6000,1200,d.vis==null?20000:+d.vis));
  let cloud=clamp((+d.cloud||0)/100,0,1)*.97;if(rain>0)cloud=Math.max(cloud,.8+.15*Math.min(1,rain*1.5));if(mist>.5)cloud=Math.max(cloud,.55);
  return {cloud,rain,thunder,mist,cellAmt:thunder?.7:0,curtain:thunder?.35:0};}
function realWxNow(){if(!REALWX.cur||!REALWX.d||Date.now()-REALWX.d.at>2*HR)return null;const k=smooth(0,10*60e3,Date.now()-REALWX.t0),a=REALWX.prev||REALWX.cur,o={};
  for(const key in REALWX.cur)o[key]=lerp(a[key],REALWX.cur[key],k);return o;}
function wxAuto(ms){const sim=weatherAt(ms);if(S.timeMode==='manual')return sim;const r=realWxNow();return r?Object.assign(sim,r):sim;}   // the simulation still says where a storm cell sits
function realWxFetch(){if(!GB_API||document.hidden)return;fetch(GB_API+'/api/weather',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{
    if(!d||!Number.isFinite(+d.cloud)||(REALWX.d&&REALWX.d.at===d.at))return;REALWX.prev=realWxNow()||(REALWX.cur?Object.assign({},REALWX.cur):null);REALWX.cur=wxFromReal(d);REALWX.d=d;REALWX.t0=REALWX.prev?Date.now():Date.now()-10*60e3;}).catch(()=>{});}
const OVERRIDE={clear:{cloud:.08,rain:0,thunder:0,mist:0},cloudy:{cloud:.68,rain:0,thunder:0,mist:0},overcast:{cloud:.9,rain:0,thunder:0,mist:.08},rain:{cloud:.95,rain:.7,thunder:0,mist:.4},
  thunder:{cloud:.97,rain:.9,thunder:1,mist:.3},mist:{cloud:.55,rain:0,thunder:0,mist:1}};
const wx={mist:0,rain:0,cloud:.2,thunder:0,cellAmt:0,curtain:0,flash:0,flashQ:[],state:'clear',label:'晴朗'};
const tmpC=new THREE.Color(),tmpC2=new THREE.Color(),sunDirV=new THREE.Vector3(),moonDirV=new THREE.Vector3(),cellDirV=new THREE.Vector3(),tmpT=new THREE.Vector3(),tmpB=new THREE.Vector3(),UPV=new THREE.Vector3(0,1,0);
let dayness=1,moonInfo={phase:.5,fraction:1,alt:0},lastEnvNow=0;
/* dust in the skylight's sunbeam: a few motes drifting slowly in the shaft of sun under the skylight, glinting as they turn.
   The shaft leans away from the sun; the motes show only while the sun is up and actually shining. */
/* is there a cloud over the sun right now? The sky shader's own cloud field, evaluated in the sun's direction on a 1×1 target twice a second,
   so the light in the room dims exactly when a cloud you can see drifts across the sun. */
let sunLit=1;   // how much direct sun gets through right now (0..1), shared with the skylight's dust
const SUNP=(()=>{const src=SKY_FRAG,m=src.indexOf('void main(){'),a=src.indexOf('vec2 cu='),b=src.indexOf('float lum=');
  const st={cov:-1,raw:0,t:-1e9,ok:m>0&&a>m&&b>a};if(!st.ok)return st;
  const mat=new THREE.ShaderMaterial({uniforms:skyU,depthTest:false,depthWrite:false,vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:src.slice(0,m)+'void main(){vec3 d=normalize(uSunDir);float h=d.y;'+src.slice(a,b)+'gl_FragColor=vec4(cm,0.,0.,1.);}'});
  const sc=new THREE.Scene(),q=new THREE.Mesh(new THREE.PlaneGeometry(2,2),mat),cam=new THREE.Camera(),rt=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false}),px=new Uint8Array(4);
  q.frustumCulled=false;sc.add(q);
  st.sample=now=>{if(now-st.t<450)return;st.t=now;const prev=renderer.getRenderTarget();
    try{renderer.setRenderTarget(rt);renderer.render(sc,cam);renderer.readRenderTargetPixels(rt,0,0,1,1,px);st.raw=px[0]/255;}catch(e){st.ok=false;}
    renderer.setRenderTarget(prev);};
  return st;})();
const DUST=(()=>{const N=64,R=rng(4242),seed=new Float32Array(N*4);
  for(let i=0;i<N;i++){const a=R()*6.2832,r=Math.sqrt(R())*.8;seed.set([Math.cos(a)*r,Math.sin(a)*r,R(),R()*6.2832],i*4);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(N*3),3));g.setAttribute('seed',new THREE.Float32BufferAttribute(seed,4));
  const u={uTime:{value:0},uAmt:{value:0},uSlant:{value:new THREE.Vector2()},uH:{value:400}};
  const m=new THREE.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`attribute vec4 seed;uniform float uTime,uAmt,uH;uniform vec2 uSlant;varying float vA;
      void main(){float t=uTime;
        float y=3.15-mod(seed.z*2.9+t*.006*(.6+seed.w*.1),2.9);                 // sinking very slowly, top to bottom of the room, over and over
        vec2 c=seed.xy+vec2(sin(t*.11+seed.w*3.),cos(t*.09+seed.w*5.))*.07;      // and wandering a little in the air
        float drop=3.27-y;vec3 p=vec3(${SKY_HOLE.x.toFixed(2)}+c.x+uSlant.x*drop,y,${SKY_HOLE.z.toFixed(2)}+c.y+uSlant.y*drop);
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
        float tw=pow(.5+.5*sin(t*(.7+fract(seed.w*7.)*1.3)+seed.w*9.),3.);       // each turns and catches the light now and then
        float edge=1.-smoothstep(.55,.8,length(seed.xy));
        float ends=smoothstep(3.25,2.8,y)*smoothstep(.15,.7,y);
        vA=uAmt*(.25+.75*tw)*edge*ends;
        gl_PointSize=clamp(.014*projectionMatrix[1][1]*uH/-mv.z,1.5,6.);}`,
    fragmentShader:`varying float vA;void main(){vec2 q=gl_PointCoord-.5;float d=dot(q,q)*4.;if(d>1.)discard;gl_FragColor=vec4(vec3(1.,.95,.84)*vA*(1.-d)*(1.-d),1.);}`});
  const pts=new THREE.Points(g,m);pts.frustumCulled=false;pts.renderOrder=5;scene.add(pts);
  let amt=-1;   // starts at once at the right brightness
  return {tick(dt,now){u.uTime.value=now/1000;u.uH.value=renderer.domElement.height*.5;
    const sy=sunDirV.y;let sx=-sunDirV.x/Math.max(sy,.2),sz=-sunDirV.z/Math.max(sy,.2);const L=Math.hypot(sx,sz);if(L>.9){sx*=.9/L;sz*=.9/L;}u.uSlant.value.set(sx,sz);
    const want=smooth(.12,.4,sy)*smooth(.15,.75,sunLit)*(1-smooth(.05,.3,wx.rain))*(1-.5*wx.mist);   // sun high enough to shine in, and not hidden by cloud or rain
    amt=amt<0?want:amt+(want-amt)*Math.min(1,dt*.5);u.uAmt.value=amt*.85;pts.visible=amt>.01;}};})();
/* ---------- 海上的隨機事件：船、海鳥、雲縫裡的陽光、海豚、藍眼淚、漁火、雨後彩虹、海市蜃樓 ----------
   Quiet and far away: nothing announces itself; you see them only if you happen to be looking at the sea.
   Each has its own season, hour and weather; the nightly and daily ones (blue tears, fishing lights, mirage) are decided once per
   date, so every visitor on the same night sees the same sea. ?seatest shows a panel of buttons to call each one up. */
const SEAEV=(()=>{
  const NM=NOT_MOUNTAIN,F={tears:false,fish:false,bow:false,mirage:false},ST={boat:null,birds:null,patch:null,dol:null};
  const seaY=()=>sea.position.y,V=(x,y,z)=>new THREE.Vector3(x,y,z);
  const dayHash=(d,salt)=>{let h=(d*374761393+salt*668265263)|0;h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;};
  const dayIdx=ms=>Math.floor((ms+8*HR)/DAYMS);
  const tex=(w,h,draw)=>{const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;};
  const glowTex=tex(64,64,(g,w)=>{const gr=g.createRadialGradient(w/2,w/2,0,w/2,w/2,w/2);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.2,'rgba(255,255,255,.7)');gr.addColorStop(.5,'rgba(255,255,255,.18)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,w,w);});
  const ringTex=tex(128,128,(g,w)=>{const R=rng(5);   // a ring of churned foam, lacy, thinning inward
    for(let i=0;i<1400;i++){const a=R()*6.283,r=w*(.4+(R()-.5)*.1*(1+R()));g.fillStyle=`rgba(255,255,255,${.12+R()*.4})`;g.beginPath();g.arc(w/2+Math.cos(a)*r,w/2+Math.sin(a)*r,.8+R()*2.6,0,7);g.fill();}
    for(let i=0;i<420;i++){const a=R()*6.283,r=w*Math.sqrt(R())*.36;g.fillStyle=`rgba(255,255,255,${.04+R()*.14})`;g.beginPath();g.arc(w/2+Math.cos(a)*r,w/2+Math.sin(a)*r,.8+R()*2.2,0,7);g.fill();}});
  // where to put something at distance z out to sea: in front of you if you are looking at the sea, otherwise somewhere in the balcony's view
  function aimX(z,spread){const fx=-Math.sin(player.yaw),fz=-Math.cos(player.yaw),cz=camera.position.z;
    if(fz<-.3&&z<cz){const t=(z-cz)/fz;return clamp(camera.position.x+fx*t+(Math.random()-.5)*spread,-Math.abs(z)*.9,Math.abs(z)*.9);}
    return -2.8+(Math.random()-.5)*Math.abs(z)*.5;}
  const outside=()=>Math.max(doorOpen,camera.position.z<-3.5?1:0);
  const NOISE=`float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}`;
  const disposeTree=o=>o.traverse(m=>{if(m.geometry)m.geometry.dispose();if(m.material)m.material.dispose();});
  // a smooth body swept along x through rings of n points: ring(x,i) -> [y,z]; colours per vertex (linear)
  function loft(xs,n,ring,colorAt){const pos=[],col=[],idx=[],c=new THREE.Color();
    xs.forEach(x=>{for(let i=0;i<n;i++){const [y,z]=ring(x,i);pos.push(x,y,z);colorAt(c,x,y,z,i);col.push(c.r,c.g,c.b);}});
    for(let a=0;a<xs.length-1;a++)for(let i=0;i<n;i++){const j=(i+1)%n,p=a*n,q=(a+1)*n;idx.push(p+i,q+i,q+j,p+i,q+j,p+j);}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);g.computeVertexNormals();return g;}
  // soft round lights drawn in screen pixels: a bright core fading to a wide gentle halo (never a square, whatever the size)
  const glowU={uDpr:{value:1}};
  function glowPts(xyz,rgb,size,o={}){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
    g.setAttribute('aS',new THREE.Float32BufferAttribute(Array.isArray(size)?size:xyz.map((v,i)=>i%3?null:size).filter(v=>v!=null),1));
    const m=new THREE.ShaderMaterial(Object.assign({uniforms:{uDpr:glowU.uDpr,uA:{value:1},uCore:{value:o.core??.5}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`attribute float aS;attribute vec3 color;uniform float uDpr;varying vec3 vC;void main(){vC=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=aS*uDpr;}`,
      fragmentShader:`uniform float uA,uCore;varying vec3 vC;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;float a=exp(-d*d*14.)*uCore+exp(-d*d*3.2)*(1.-uCore)*.55;a*=1.-smoothstep(.75,1.,d);gl_FragColor=vec4(vC*a*uA,1.);}`},NM));
    const p=new THREE.Points(g,m);p.frustumCulled=false;return p;}
  const std=(o)=>new THREE.MeshStandardMaterial(Object.assign({side:THREE.DoubleSide,roughness:.6,metalness:0},o,NM));

  /* ---- spray: droplets and fine mist, lit by the day; and rings of foam spreading on the water ---- */
  const NS=420,sPos=new Float32Array(NS*3).fill(-999),sVel=new Float32Array(NS*3),sLife=new Float32Array(NS),sMax=new Float32Array(NS).fill(1),sSize=new Float32Array(NS),sA=new Float32Array(NS),sDrag=new Float32Array(NS);let sNext=0;
  const sGeo=new THREE.BufferGeometry();sGeo.setAttribute('position',new THREE.BufferAttribute(sPos,3));sGeo.setAttribute('aS',new THREE.BufferAttribute(sSize,1));sGeo.setAttribute('aA',new THREE.BufferAttribute(sA,1));
  const sU={uH:{value:400},uL:{value:1}};
  const sPts=new THREE.Points(sGeo,new THREE.ShaderMaterial(Object.assign({uniforms:sU,transparent:true,depthWrite:false,
    vertexShader:`attribute float aS,aA;uniform float uH;varying float vA;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;vA=aA;gl_PointSize=clamp(aS*projectionMatrix[1][1]*uH/-mv.z,1.,48.);}`,
    fragmentShader:`uniform float uL;varying float vA;void main(){vec2 q=gl_PointCoord-.5;float d=dot(q,q)*4.;if(d>1.)discard;gl_FragColor=vec4(vec3(.96,.98,1.)*uL,vA*(1.-d)*(1.-d*.5));}`},NM)));
  sPts.frustumCulled=false;sPts.visible=false;sPts.renderOrder=4;scene.add(sPts);
  function spray(x,y,z,n,power,mist){for(let i=0;i<n;i++){const j=sNext;sNext=(sNext+1)%NS;const a=Math.random()*6.283,m=i<n*(mist||0);
    const r=(m?.6:1.)*Math.random()*1.5*power;sPos[j*3]=x+(Math.random()-.5)*.5;sPos[j*3+1]=y;sPos[j*3+2]=z+(Math.random()-.5)*.5;
    sVel[j*3]=Math.cos(a)*r;sVel[j*3+1]=(m?.8+Math.random()*1.4:1.8+Math.random()*3.4)*power;sVel[j*3+2]=Math.sin(a)*r;
    sMax[j]=sLife[j]=m?1.6+Math.random()*1.2:.7+Math.random()*.6;sSize[j]=m?.5+Math.random()*.7:.07+Math.random()*.13;sA[j]=m?.22:.95;sDrag[j]=m?2.2:.15;}sPts.visible=true;}
  const RINGS=[];for(let i=0;i<8;i++){const m=new THREE.Mesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial(Object.assign({map:ringTex,transparent:true,depthWrite:false,opacity:0},NM)));m.visible=false;m.renderOrder=3;scene.add(m);RINGS.push({m,t:9,dur:2,r0:.4,r1:2.6});}
  let ringNext=0;function foamRing(x,z,r1){const R=RINGS[ringNext];ringNext=(ringNext+1)%RINGS.length;R.t=0;R.dur=1.8+Math.random()*.8;R.r1=r1;R.m.position.set(x,seaY()+.04,z);R.m.rotation.y=Math.random()*6.28;R.m.visible=true;}
  function tickSpray(dt,light){sU.uH.value=renderer.domElement.height*.5;sU.uL.value=light;const y0=seaY();
    if(sPts.visible){let any=false;for(let j=0;j<NS;j++){if(sLife[j]<=0)continue;const k=Math.exp(-sDrag[j]*dt);sVel[j*3]*=k;sVel[j*3+2]*=k;sVel[j*3+1]=sVel[j*3+1]*k-9.8*dt*(sDrag[j]>1?.25:1);
      sPos[j*3]+=sVel[j*3]*dt;sPos[j*3+1]+=sVel[j*3+1]*dt;sPos[j*3+2]+=sVel[j*3+2]*dt;sLife[j]-=dt;const base=sDrag[j]>1?.22:.95;sA[j]=base*Math.min(1,sLife[j]/sMax[j]*2.2);
      if(sPos[j*3+1]<y0-.05||sLife[j]<=0){sLife[j]=0;sPos[j*3+1]=-999;sA[j]=0;}else any=true;}
      sGeo.attributes.position.needsUpdate=sGeo.attributes.aA.needsUpdate=sGeo.attributes.aS.needsUpdate=true;if(!any)sPts.visible=false;}
    for(const R of RINGS){if(!R.m.visible)continue;R.t+=dt;const u=R.t/R.dur;if(u>=1){R.m.visible=false;continue;}const s=lerp(R.r0,R.r1,1-Math.pow(1-u,2.2))*2;R.m.scale.set(s,1,s);R.m.position.y=y0+.04;
      R.m.material.opacity=.85*(1-u)*(1-u)*Math.min(1,u*8);R.m.material.color.setScalar(light);}}

  /* ---- boats: a Taiwanese fishing boat or a small sloop crossing out at sea, a wake spreading behind; navigation lights and a lit wheelhouse after dark ---- */
  const wakeU=()=>({uT:skyU.uTime,uA:{value:1},uL:{value:1}});
  const WAKE_V=`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
  const WAKE_F=`uniform float uT,uA,uL;varying vec2 vUv;${NOISE}
    void main(){float u=1.-vUv.x,v=(vUv.y-.5)*2.;float sp=.05+u*.95;
      float arm=exp(-pow((abs(v)-sp*.72)/(.025+.07*u),2.));                         // the two arms of the V spreading out behind
      float cen=exp(-pow(v/(.05+.16*u),2.));                                          // churned water straight behind the stern
      float n=vn(vec2(u*55.-uT*1.6,v*14.))*.6+vn(vec2(u*130.-uT*2.4,v*36.))*.4;
      float ripples=.5+.5*sin(u*160.-abs(v)*40.-uT*3.);                               // little cusps along the arms
      float a=(arm*.6*smoothstep(.32,.7,n)*(.6+.4*ripples)+cen*.85*smoothstep(.28,.62,n))*pow(1.-u,1.5)*smoothstep(0.,.02,u)*uA;
      gl_FragColor=vec4(vec3(.95,.97,1.)*uL,a*.8);}`;
  function hullGeo(L,B,D,sheer0,colors){const xs=[];for(let i=0;i<=28;i++)xs.push(-L/2+L*i/28);
    const half=x=>{const u=(x+L/2)/L;return B/2*(u<.62?lerp(.84,1,smooth(0,.35,u)):Math.pow(Math.cos((u-.62)/.38*Math.PI/2),.75));};
    const sheer=x=>{const u=(x+L/2)/L;return sheer0+.55*Math.pow(smooth(.55,1,u),2)+.12*smooth(.15,0,u);};
    const n=12,prof=[[1,0],[1.03,-.25],[1.0,-.5],[.93,-.72],[.75,-.9],[.42,-1],[0,-1.04]];   // half section: (beam fraction, depth fraction) from deck edge to keel
    const ring=(x,i)=>{const b=half(x),sh=sheer(x),d=D*(1-.25*smooth(.7,1,(x+L/2)/L));
      if(i===0||i===n-1)return [sh+.02,0];                                                         // the deck's centre line closes the section
      const k=i<=6?i-1:11-i,side=i<=6?-1:1,p=prof[Math.min(6,k)];const y=p[1]>=-.01?sh:lerp(sh,-d,-p[1]/1.04);return [y,side*b*p[0]];};
    return loft(xs,n,ring,(c,x,y,z,i)=>{if(i===0||i===n-1)c.copy(colors.deck);else if(y<.05)c.copy(colors.bottom);else if(y<.32)c.copy(colors.stripe);else c.copy(colors.hull);});}
  function sailGeo(foot,luff,camber,jib){const pos=[],idx=[],R=10,C=6;   // a cambered triangle: rows up the luff, columns along the chord
    for(let r=0;r<=R;r++){const v=r/R;for(let c=0;c<=C;c++){const w=c/C,ch=foot*(1-v)*(jib?1:1),x=jib?w*ch:-w*ch;pos.push(x,v*luff,camber*(1-v*.7)*Math.sin(Math.PI*w)*ch);}}
    for(let r=0;r<R;r++)for(let c=0;c<C;c++){const a=r*(C+1)+c,b=a+C+1;idx.push(a,b,a+1,a+1,b,b+1);}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();return g;}
  // the parts of a boat merged into one toon-shaded mesh; each part a little darker toward its foot, like the room's painted things
  function mergeParts(list){const pos=[],nor=[],col=[],c=new THREE.Color(),m4=new THREE.Matrix4(),e=new THREE.Euler();
    for(const [g0,hex,x,y,z,rx,ry,rz] of list){const g=(g0.index?g0.toNonIndexed():g0.clone());m4.makeRotationFromEuler(e.set(rx||0,ry||0,rz||0));m4.setPosition(x||0,y||0,z||0);g.applyMatrix4(m4);if(!g.attributes.normal)g.computeVertexNormals();g.computeBoundingBox();
      const P=g.attributes.position,N=g.attributes.normal,C=g.attributes.color,bb=g.boundingBox,h=Math.max(.001,bb.max.y-bb.min.y);if(hex!=null)c.set(hex).convertSRGBToLinear();
      for(let i=0;i<P.count;i++){pos.push(P.getX(i),P.getY(i),P.getZ(i));nor.push(N.getX(i),N.getY(i),N.getZ(i));if(hex==null)c.setRGB(C.getX(i),C.getY(i),C.getZ(i));const k=lerp(.78,1,(P.getY(i)-bb.min.y)/h);col.push(c.r*k,c.g*k,c.b*k);}g.dispose();}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));return g;}
  const toonV=()=>new THREE.MeshToonMaterial(Object.assign({vertexColors:true,gradientMap:gradMap,side:THREE.DoubleSide},NM));
  function boatMesh(sail){const g=new THREE.Group(),L=sail?7:8.6,B=sail?2.4:3,C=(h)=>new THREE.Color(h).convertSRGBToLinear();
    const parts=[[hullGeo(L,B,sail?.9:1.1,sail?.75:1.05,{hull:C(0xE9E4D9),stripe:C(sail?0x4F6A86:0x5E7F99),bottom:C(0x9A5E4E),deck:C(sail?0xA8957A:0x958A7C)}),null]];
    const Cy=(r0,r1,h,n)=>new THREE.CylinderGeometry(r0,r1,h,n);
    const lamps=[],win=[];let winGeo;
    if(sail){parts.push([new THREE.BoxGeometry(2.4,.6,1.5),0xEDE8DE,-.6,1.0,0],[Cy(.05,.065,9,6),0xD2CBBE,.35,5.3,0],[Cy(.04,.04,3.2,5),0xC4BCAE,-1.25,1.9,0,0,0,Math.PI/2],
        [sailGeo(3.1,7.6,.16),0xF3EEE4,.3,1.95,0],[sailGeo(2.6,6.4,.14,true),0xEEE8DC,.45,1.2,0]);
      winGeo=[new THREE.BoxGeometry(1.5,.16,1.72),-.5,1.12,0];
      lamps.push([.35,9.85,0,1,1,.92],[L*.42,1.3,-.9,1,.15,.12],[L*.42,1.3,.9,.2,1,.35],[-L*.5,1.0,0,1,.95,.85]);g.userData.heel=.09;}
    else{parts.push([new THREE.BoxGeometry(2.6,1.75,2.1),0xEEEAE1,-1.1,1.98,0],[new THREE.BoxGeometry(2.9,.16,2.4),0x6F8EA6,-1.1,2.89,0],[new THREE.BoxGeometry(.5,.38,.5),0xE4DFD4,-1.5,3.12,0],
        [Cy(.06,.07,3.6,6),0xD4CEC2,-.6,4.6,0],[Cy(.04,.04,2.2,5),0xC9C2B5,-.6,5.6,0,Math.PI/2],[Cy(.035,.035,4.4,5),0xC2BAAC,1.3,3.4,0,0,0,-1.05],
        [new THREE.BoxGeometry(.8,.5,.7),0xC79063,-3.1,1.27,.55],[new THREE.BoxGeometry(.7,.45,.7),0x7390A8,-3.2,1.25,-.5],[Cy(.32,.32,.5,10),0xE2DDD2,-2.5,1.27,-.75]);
      winGeo=[new THREE.BoxGeometry(2.82,.42,2.32),-1.1,2.36,0];
      const fl=new THREE.Mesh(new THREE.PlaneGeometry(.6,.38).translate(-.3,0,0),new THREE.MeshToonMaterial(Object.assign({color:0xB8574C,gradientMap:gradMap,side:THREE.DoubleSide},NM)));fl.position.set(-.6,6.22,0);g.add(fl);g.userData.flag=fl;
      lamps.push([-.6,6.45,0,1,1,.92],[.4,3.0,-1.12,1,.15,.12],[.4,3.0,1.12,.2,1,.35],[-L*.5,1.6,0,1,.95,.85]);}
    g.add(new THREE.Mesh(mergeParts(parts),toonV()));parts.forEach(q=>q[0].dispose());
    const w=new THREE.Mesh(winGeo[0],new THREE.MeshToonMaterial(Object.assign({color:0x2a3036,gradientMap:gradMap,emissive:0xFFD49A,emissiveIntensity:0},NM)));w.position.set(winGeo[1],winGeo[2],winGeo[3]);g.add(w);win.push(w);
    const lampPts=glowPts(lamps.flatMap(l=>l.slice(0,3)),lamps.flatMap(l=>l.slice(3)),lamps.map((l,i)=>i?11:14),{core:.55});g.add(lampPts);
    const wk=new THREE.Mesh(new THREE.PlaneGeometry(80,34,1,1).translate(-40+L*.5,0,0).rotateX(-Math.PI/2),new THREE.ShaderMaterial(Object.assign({uniforms:wakeU(),vertexShader:WAKE_V,fragmentShader:WAKE_F,transparent:true,depthWrite:false},NM)));
    wk.renderOrder=2;wk.frustumCulled=false;
    g.userData.lamps=lampPts;g.userData.win=win;g.userData.wake=wk;return g;}
  const ghostMat=new THREE.MeshBasicMaterial(Object.assign({color:0xb8c2ca,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide},NM));   // a far image in hot air: one pale, washed-out tone
  function ghostOf(g){const c=new THREE.Group();g.children.forEach(o=>{if(o.isMesh){const m=new THREE.Mesh(o.geometry,ghostMat);m.position.copy(o.position);m.rotation.copy(o.rotation);c.add(m);}});return c;}
  function startBoat(){if(ST.boat)endBoat();const sail=Math.random()<.45,g=boatMesh(sail),dir=Math.random()<.5?1:-1,z=-(70+Math.random()*330),cx=-2.8+(Math.random()-.5)*Math.abs(z)*.6,half=Math.abs(z)*.9;
    const b={g,ghost:ghostOf(g),wake:g.userData.wake,dir,z,x:cx-dir*half,x1:cx+dir*half,v:(sail?2.3:3.3)*(1+Math.random()*.25),ph:Math.random()*6,sail};
    const ry=dir>0?0:Math.PI;g.rotation.y=ry;b.ghost.rotation.y=ry;b.wake.rotation.y=ry;g.scale.setScalar(1.15);b.ghost.scale.set(1.15,-.95,1.15);b.top=(sail?10.1:6.7)*1.15;b.wake.scale.setScalar(1.15);scene.add(g,b.ghost,b.wake);ST.boat=b;}
  function endBoat(){const b=ST.boat;if(!b)return;scene.remove(b.g,b.ghost,b.wake);disposeTree(b.g);b.wake.geometry.dispose();b.wake.material.dispose();ST.boat=null;}
  function tickBoat(dt,t,night,mir,light){const b=ST.boat;if(!b)return;b.x+=b.dir*b.v*dt;const y=seaY()+Math.sin(t*.9+b.ph)*.1-.05;
    b.g.position.set(b.x,y,b.z);const roll=Math.sin(t*.7+b.ph)*.035+(b.sail?b.g.userData.heel*(b.dir>0?1:-1):0);b.g.rotation.x=roll;b.g.rotation.z=Math.sin(t*.55+b.ph)*.022;
    b.wake.position.set(b.x,seaY()+.03,b.z);b.wake.material.uniforms.uL.value=light;b.wake.material.uniforms.uA.value=Math.min(1,(1-Math.abs(b.x-(b.x1+b.x-b.dir*0))*0)+0);
    const U=b.g.userData;U.lamps.material.uniforms.uA.value=smooth(.3,.75,night);U.lamps.visible=night>.25;U.win.forEach(w=>{w.material.emissiveIntensity=1.4*smooth(.35,.8,night);});
    if(U.flag)U.flag.rotation.y=Math.sin(t*4.1+b.ph)*.35;
    b.ghost.visible=mir>.05;if(b.ghost.visible){const sq=.95+.08*Math.sin(t*.9);b.ghost.scale.y=-sq;b.ghost.position.set(b.x,y+b.top*(1+sq/1.15*1.)+Math.sin(t*.8)*.3,b.z);b.ghost.rotation.x=-roll;ghostMat.color.copy(skyU.uHor.value).multiplyScalar(.7).lerp(tmpC2.setRGB(.3,.37,.45),.65);ghostMat.opacity=.5*mir*(.85+.15*Math.sin(t*2.3));}   // upside down, its masthead touching the real one
    if((b.x1-b.x)*b.dir<0)endBoat();}

  /* ---- sea birds: gulls in a loose straggle, white with grey backs and black wingtips; wings beating, then held in a long glide; banking as they weave ---- */
  const NB=9,TRI=13,bPos=new Float32Array(NB*TRI*9),bCol=new Float32Array(NB*TRI*9),bGeo=new THREE.BufferGeometry();
  bGeo.setAttribute('position',new THREE.BufferAttribute(bPos,3));bGeo.setAttribute('color',new THREE.BufferAttribute(bCol,3));
  {const W=[.8,.8,.77],G=[.3,.33,.37],K=[.025,.025,.03],T=[.74,.74,.72];const pat=[W,W,G,G,G,G,K,G,G,G,G,K,T];let o=0;for(let b=0;b<NB;b++)for(const c of pat)for(let v=0;v<3;v++){bCol[o++]=c[0];bCol[o++]=c[1];bCol[o++]=c[2];}}
  const bMat=new THREE.MeshBasicMaterial(Object.assign({vertexColors:true,side:THREE.DoubleSide},NM)),bMesh=new THREE.Mesh(bGeo,bMat);bMesh.frustumCulled=false;bMesh.visible=false;scene.add(bMesh);
  function gullCry(delay,vol){if(!AC||!au.master)return;const t0=AC.currentTime+delay,o=AC.createOscillator(),o2=AC.createOscillator(),f=AC.createBiquadFilter(),g=AC.createGain(),g2=AC.createGain();o.type='sawtooth';o2.type='sine';
    const f0=1150+Math.random()*400,len=.28+Math.random()*.14;[o,o2].forEach((x,k)=>{const m=k?2:1;x.frequency.setValueAtTime(f0*m,t0);x.frequency.linearRampToValueAtTime(f0*1.28*m,t0+.06);x.frequency.exponentialRampToValueAtTime(f0*.6*m,t0+len);});
    f.type='bandpass';f.frequency.value=1900;f.Q.value=1.6;g2.gain.value=.25;g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(vol,t0+.035);g.gain.setValueAtTime(vol*.8,t0+len*.5);g.gain.exponentialRampToValueAtTime(.0001,t0+len+.05);
    let out=g;if(AC.createStereoPanner){const p=AC.createStereoPanner();p.pan.value=Math.random()*1.4-.7;g.connect(p);out=p;}o.connect(f);o2.connect(g2).connect(f);f.connect(g);out.connect(au.master);o.start(t0);o2.start(t0);o.stop(t0+len+.1);o2.stop(t0+len+.1);}
  function cries(){const v=.03*(.2+.8*outside());if(v<.008)return;const n=2+Math.floor(Math.random()*3);for(let i=0;i<n;i++)gullCry(i*(.36+Math.random()*.12),v*(.55+.45*Math.random()));}
  function startBirds(){const dir=Math.random()<.5?1:-1,z=-(22+Math.random()*95),cx=-2.8+(Math.random()-.5)*Math.abs(z)*.6,half=Math.max(75,Math.abs(z)*1.7);
    const birds=[];for(let i=0;i<NB;i++)birds.push({back:i*(1.8+Math.random()*1.6)+Math.random()*2,side:(Math.random()-.5)*7,dy:(Math.random()-.5)*2.2,ph:Math.random()*6,fr:2.4+Math.random()*.7,glide:Math.random()*10,
      wz:.25+Math.random()*.35,az:.6+Math.random()*1.4,wy:.3+Math.random()*.3,ay:.3+Math.random()*.6,s:.9+Math.random()*.25});
    ST.birds={dir,z,x:cx-dir*half,x1:cx+dir*half,y:-1.5+Math.random()*4.5,v:8.5+Math.random()*2,birds,cry:4+Math.random()*6};bMesh.visible=true;cries();}
  const _f=V(0,0,0),_s=V(0,0,0),_u=V(0,0,0),_q=new THREE.Quaternion(),_p=V(0,0,0);
  function tickBirds(dt,t,light){const B=ST.birds;if(!B)return;B.x+=B.dir*B.v*dt;let o=0;
    const P=(base,f,s,u,a,b,c)=>_p.copy(base).addScaledVector(f,a).addScaledVector(s,b).addScaledVector(u,c);
    const put=(...vs)=>{for(const p of vs){bPos[o++]=p.x;bPos[o++]=p.y;bPos[o++]=p.z;}};
    for(const b of B.birds){const cx=B.x-B.dir*b.back,cz=B.z+b.side+Math.sin(t*b.wz+b.ph)*b.az,cy=B.y+b.dy+Math.sin(t*b.wy+b.ph*2.)*b.ay;
      const dz=Math.cos(t*b.wz+b.ph)*b.az*b.wz,ddz=-Math.sin(t*b.wz+b.ph)*b.az*b.wz*b.wz;
      _f.set(B.dir*B.v,Math.cos(t*b.wy+b.ph*2.)*b.ay*b.wy,dz).normalize();_s.set(0,1,0).cross(_f).normalize();_u.crossVectors(_f,_s);   // _s points to the bird's left
      const roll=clamp(-ddz*B.dir*.9,-.5,.5);_q.setFromAxisAngle(_f,roll);_s.applyQuaternion(_q);_u.applyQuaternion(_q);
      const glide=Math.sin(t*.33+b.glide)>.25,ph=t*b.fr*6.283+b.ph,fl=Math.sin(ph);
      const a1=glide?.16:.12+fl*.55,a2=glide?.04:a1*.75+Math.sin(ph-.6)*.12,a3=glide?-.24:a1*.45-.1+Math.sin(ph-1.)*.25,s=b.s;
      const C=V(cx,cy,cz);
      const nose=P(C,_f,_s,_u,.34*s,0,-.02).clone(),tail=P(C,_f,_s,_u,-.36*s,0,0).clone(),top=P(C,_f,_s,_u,0,0,.07*s).clone(),bel=P(C,_f,_s,_u,.02,0,-.08*s).clone();
      put(nose,top,tail,nose,tail,bel);
      for(const sd of[1,-1]){const S0=P(C,_f,_s,_u,0,sd*.05*s,.01).clone();
        const E=S0.clone().addScaledVector(_s,sd*Math.cos(a1)*.24*s).addScaledVector(_u,Math.sin(a1)*.24*s);
        const W=E.clone().addScaledVector(_s,sd*Math.cos(a2)*.22*s).addScaledVector(_u,Math.sin(a2)*.22*s);
        const Tp=W.clone().addScaledVector(_s,sd*Math.cos(a3)*.27*s).addScaledVector(_u,Math.sin(a3)*.27*s).addScaledVector(_f,-.2*s);
        const SL=S0.clone().addScaledVector(_f,.13*s),ST_=S0.clone().addScaledVector(_f,-.15*s),EL=E.clone().addScaledVector(_f,.12*s),ET=E.clone().addScaledVector(_f,-.15*s),WL=W.clone().addScaledVector(_f,.07*s),WT=W.clone().addScaledVector(_f,-.12*s);
        put(SL,ST_,ET,SL,ET,EL,EL,ET,WT,EL,WT,WL,WL,WT,Tp);}
      const tl=P(C,_f,_s,_u,-.33*s,.07*s,0).clone(),tr=P(C,_f,_s,_u,-.33*s,-.07*s,0).clone(),te=P(C,_f,_s,_u,-.47*s,0,.01).clone();put(tl,tr,te);}
    bGeo.attributes.position.needsUpdate=true;bMat.color.setScalar(light);
    B.cry-=dt;if(B.cry<0){if(Math.random()<.6)cries();B.cry=5+Math.random()*8;}
    if((B.x1-B.x)*B.dir<0){ST.birds=null;bMesh.visible=false;}}

  /* ---- sun through a gap in the cloud: shafts of light slanting down to a bright, glittering patch of sea that drifts with the wind ---- */
  const RAYS=[],rayU=()=>({uT:skyU.uTime,uA:{value:0},uC:skyU.uSunCol,uSeed:{value:Math.random()*10}});
  for(let i=0;i<6;i++){const m=new THREE.Mesh(new THREE.PlaneGeometry(1,1).translate(0,.5,0),new THREE.ShaderMaterial(Object.assign({uniforms:rayU(),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,
    vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform float uT,uA,uSeed;uniform vec3 uC;varying vec2 vUv;${NOISE}
      void main(){float x=vUv.x,y=vUv.y;float edge=exp(-pow((x-.5)*3.2,2.));
        float streak=.7+.3*vn(vec2(x*5.+uSeed,y*1.2-uT*.015));float ends=smoothstep(0.,.12,y)*(1.-smoothstep(.3,.95,y));
        gl_FragColor=vec4(uC*mix(vec3(1.),vec3(1.,.97,.9),y),edge*streak*ends*uA);}`},NM)));m.visible=false;m.frustumCulled=false;m.renderOrder=6;scene.add(m);RAYS.push({m,off:V(0,0,0),w:10,a:1,seed:Math.random()*6});}
  function startPatch(){const z=-(80+Math.random()*300);ST.patch={x:-2.8+(Math.random()-.5)*Math.abs(z)*1.4,z,r:16+Math.random()*16,t:0,dur:80+Math.random()*60,vx:(Math.random()-.5)*2.4,vz:(Math.random()-.5)*1.2};
    RAYS.forEach(R=>{R.off.set((Math.random()-.5)*1.4,0,(Math.random()-.5)*1.4);R.w=.5+Math.random()*.9;R.a=.5+Math.random()*.5;R.seed=Math.random()*6;R.m.material.uniforms.uSeed.value=Math.random()*10;});}
  const _dir=V(0,1,0),_top=V(0,0,0),_bot=V(0,0,0),_ax=V(0,0,0),_ay=V(0,0,0),_az=V(0,0,0),_mm=new THREE.Matrix4();
  function tickPatch(dt,t){const P=ST.patch;if(!P){skyU.uPatch.value.w=0;skyU.uGap.value.w=0;RAYS.forEach(R=>R.m.visible=false);return;}P.t+=dt;P.x+=P.vx*dt;P.z+=P.vz*dt;
    const a=smooth(0,14,P.t)*(1-smooth(P.dur-16,P.dur,P.t))*smooth(.04,.14,sunDirV.y);skyU.uPatch.value.set(P.x,P.z,P.r,a);
    _dir.set(sunDirV.x*.35,1,-.3).normalize();const len=120/_dir.y;_top.set(P.x,seaY(),P.z).addScaledVector(_dir,len*.92).sub(camera.position).normalize();skyU.uGap.value.set(_top.x,_top.y,_top.z,a);   // the break hangs over the sea a little beyond the patch, so from the balcony you see the shafts slant down from it toward you   // open the cloud where the shafts come from
    for(const R of RAYS){_bot.set(P.x+R.off.x*P.r,seaY(),P.z+R.off.z*P.r);_ay.copy(_dir);_top.copy(_bot).addScaledVector(_ay,len);
      _az.copy(camera.position).sub(_bot);_ax.crossVectors(_ay,_az).normalize();_az.crossVectors(_ax,_ay).normalize();const w=R.w*P.r*(.8+.2*Math.sin(t*.07+R.seed));
      _mm.makeBasis(_ax.multiplyScalar(w),_ay.clone().multiplyScalar(len),_az);_mm.setPosition(_bot);R.m.matrixAutoUpdate=false;R.m.matrix.copy(_mm);R.m.matrixWorldNeedsUpdate=true;
      R.m.material.uniforms.uA.value=a*R.a*.055*(.75+.25*Math.sin(t*.11+R.seed*3.));R.m.visible=a>.01;}
    if(P.t>P.dur)ST.patch=null;}

  /* ---- dolphins: a small pod passing; each arcs out of the water, wet and shining, and slips back in with a ring of foam; between leaps a fin cuts the surface ---- */
  const dolGeo=(()=>{const xs=[];for(let i=0;i<=48;i++)xs.push(-1.1+2.2*i/48);const n=18;
    const prof=u=>{const r=Math.pow(Math.sin(Math.PI*Math.pow(clamp(u,0,1),.68)),.8),bk=smooth(.86,.93,u);return lerp(r,.19*Math.sqrt(Math.max(0,1-(u-.9)/.1)),bk);};
    const C=(h)=>new THREE.Color(h).convertSRGBToLinear(),back=C(0x8D98A2),flank=C(0xB6BEC5),cape=C(0xA2ACB5),belly=C(0xEFF1F1);
    return loft(xs,n,(x,i)=>{const u=(x+1.1)/2.2,a=i/n*6.2832,sa=Math.sin(a);
      const melon=1+.3*smooth(.62,.8,u)*(1-smooth(.8,.88,u)),ryT=.24*prof(u)*melon,ryB=.185*prof(u)*(1+.12*smooth(.3,.6,u)*(1-smooth(.6,.85,u)));   // a rounded back and forehead, a flatter belly
      const rz=.19*prof(u)*lerp(.34,1,smooth(.04,.4,u)),keel=.035*smooth(.32,.08,u)*Math.max(0,sa)*Math.max(0,sa);   // the tail stock narrows to a keel
      return [.035*Math.sin(Math.PI*u)-.02*smooth(.85,1,u)+sa*(sa>0?ryT+keel:ryB),Math.cos(a)*rz*(1-.5*keel/.035*smooth(.32,.08,u))];},
      (c,x,y,z,i)=>{const u=(x+1.1)/2.2,s=Math.sin(i/n*6.2832),capeK=smooth(.2,.75,u)*(1-smooth(.75,.85,u));c.copy(flank).lerp(cape,capeK*.7).lerp(back,smooth(.15,.6,s)).lerp(belly,smooth(-.2,-.6,s)*(1-.5*smooth(.88,1,u)));});})();
  const finGeo=(()=>{const s=new THREE.Shape();s.moveTo(.06,0);s.bezierCurveTo(.08,.14,-.02,.28,-.16,.36);s.bezierCurveTo(-.15,.22,-.22,.08,-.36,0);s.closePath();return new THREE.ExtrudeGeometry(s,{depth:.022,bevelEnabled:false,curveSegments:8}).translate(0,0,-.011);})();
  const pecGeo=(()=>{const s=new THREE.Shape();s.moveTo(0,0);s.bezierCurveTo(-.05,-.06,-.17,-.12,-.26,-.13);s.bezierCurveTo(-.17,-.05,-.1,.02,-.08,.03);s.closePath();return new THREE.ShapeGeometry(s,6);})();
  const flukeGeo=(()=>{const h=[[0,0],[-.06,.1],[-.16,.25],[-.24,.33],[-.27,.3],[-.25,.18],[-.3,.08],[-.27,0]],s=new THREE.Shape();s.moveTo(0,0);h.forEach(p=>s.lineTo(p[0],p[1]));for(let i=h.length-2;i>=0;i--)s.lineTo(h[i][0],-h[i][1]);return new THREE.ShapeGeometry(s).rotateX(-Math.PI/2);})();
  function dolphinMesh(){const grp=new THREE.Group(),skin=std({vertexColors:true,roughness:.28}),dark=std({color:0x88929C,roughness:.3});
    const geo=dolGeo.clone(),body=new THREE.Mesh(geo,skin);grp.add(body);grp.userData.base=Float32Array.from(geo.attributes.position.array);grp.userData.geo=geo;
    const fin=new THREE.Mesh(finGeo,dark);fin.position.set(.12,.2,0);grp.add(fin);grp.userData.fin=fin;
    for(const sd of[1,-1]){const p=new THREE.Mesh(pecGeo,dark);p.position.set(.48,-.09,sd*.13);p.rotation.set(sd*1.1,sd*.35,0);grp.add(p);}
    const fl=new THREE.Mesh(flukeGeo,dark);fl.position.set(-1.06,.005,0);grp.add(fl);grp.userData.fluke=fl;grp.userData.mats=[skin,dark];return grp;}
  // the body bends: arched along the leap, a beat of the tail travelling down it
  function bendDolphin(g,kap,wave,t){const U=g.userData,P=U.geo.attributes.position,A=P.array,B=U.base;const off=x=>-.5*kap*x*x+wave*.05*Math.sin(x*2.6-t*9.)*smooth(.25,-1.1,x);
    for(let i=0;i<A.length;i+=3)A[i+1]=B[i+1]+off(B[i]);P.needsUpdate=true;U.geo.computeVertexNormals();
    U.fin.position.y=.2+off(.12);const xf=-1.06,e=.01;U.fluke.position.y=off(xf);U.fluke.rotation.z=Math.atan((off(xf+e)-off(xf-e))/(2*e))+Math.sin(t*9.-2.8)*.2*wave;}
  function startDolphins(){if(ST.dol)endDolphins();const z=-(85+Math.random()*45),dir=Math.random()<.5?1:-1,cx=aimX(z,15),n=3+Math.floor(Math.random()*3),pod=[];
    for(let i=0;i<n;i++){const g=dolphinMesh();g.visible=false;g.scale.setScalar(.9+Math.random()*.25);scene.add(g);pod.push({g,dx:-dir*(i*2.4+Math.random()*1.8),dz:(Math.random()-.5)*6,off:i*.5+Math.random()*.5,per:2.4+Math.random()*.5,leaps:4+Math.floor(Math.random()*3),wet:[false,false],h:.9+Math.random()*.8,L:3.8+Math.random()*1.2});}
    ST.dol={pod,dir,z,x0:cx-dir*16,t:0,v:5.2};}
  function endDolphins(){const D=ST.dol;if(!D)return;D.pod.forEach(p=>{scene.remove(p.g);p.g.userData.mats.forEach(m=>m.dispose());p.g.userData.geo.dispose();});ST.dol=null;}
  const _tail=V(0,0,0);
  function tickDolphins(dt,t){const D=ST.dol;if(!D)return;D.t+=dt;let alive=false;const y0=seaY(),air=1.05;
    for(const p of D.pod){const lt=D.t-p.off;if(lt<0){alive=true;continue;}const k=Math.floor(lt/p.per),c=lt-k*p.per;
      if(k>=p.leaps){p.g.visible=false;continue;}alive=true;const bx=D.x0+p.dx+D.dir*D.v*D.t,bz=D.z+p.dz,yaw=D.dir>0?0:Math.PI;
      if(c<air){const u=c/air,H=p.h+.75,y=y0-.75+H*4*u*(1-u),x=bx+D.dir*(u-.5)*p.L,dy=H*4*(1-2*u)/air,pitch=Math.atan2(dy,p.L/air);
        p.g.visible=true;p.g.position.set(x,y,bz);p.g.rotation.set(0,yaw,pitch);bendDolphin(p.g,.42*H/2.,.6,t);
        if(u>.1&&!p.wet[0]){p.wet[0]=true;spray(x-D.dir*.5,y0+.02,bz,26,.9,.35);foamRing(x-D.dir*.4,bz,1.6);}
        if(u>.85&&!p.wet[1]){p.wet[1]=true;spray(x+D.dir*.3,y0+.02,bz,46,1.15,.4);foamRing(x+D.dir*.2,bz,2.6);}
        if(u>.2&&u<.8&&Math.random()<dt*28){p.g.localToWorld(_tail.set(-1.05,0,0));spray(_tail.x,_tail.y,_tail.z,1,.25,0);}}   // water streaming off the flukes
      else{p.wet=[false,false];const s=(c-air)/(p.per-air),y=y0-.42-.55*Math.sin(Math.PI*s);   // swimming just under: the fin breaks the surface after it lands and before the next leap
        p.g.visible=s<.28||s>.8;p.g.position.set(bx+D.dir*(p.L*.5+s*.3),y,bz);p.g.rotation.set(0,yaw,(s<.5?-.12:.14));if(p.g.visible)bendDolphin(p.g,.05,1,t);}}
    if(!alive)endDolphins();}

  /* ---- fishing lights: squid boats strung along the horizon, each a hard knot of lamps with a halo, its light broken into a long path on the water ---- */
  const NF=9,Rf=rng(9151),fleet=[];for(let i=0;i<NF;i++){const grp=i%3;fleet.push({x:[-330,-40,250][grp]+(Rf()-.5)*170,z:-(540+Rf()*200),ph:Rf()*6.3,n:6+Math.floor(Rf()*5)});}
  const lampXYZ=[],lampCol=[];fleet.forEach(b=>{for(let k=0;k<b.n;k++){lampXYZ.push(b.x+(k-b.n/2)*1.4,0,b.z);lampCol.push(1,1,1);}});
  const fLamps=glowPts(lampXYZ,lampCol,7,{core:.75}),fLG=fLamps.geometry;
  const fHalo=glowPts(fleet.flatMap(b=>[b.x,0,b.z]),fleet.flatMap(()=>[.62,.78,.58]),fleet.map(b=>40+b.n*4),{core:0}),fHG=fHalo.geometry;
  const hullMat=new THREE.MeshBasicMaterial(Object.assign({color:0x05070a,fog:false},NM)),hullG=new THREE.BoxGeometry(14,2.2,3.5);
  const fHulls=fleet.map(b=>{const m=new THREE.Mesh(hullG,hullMat);m.position.set(b.x,0,b.z);m.visible=false;scene.add(m);return m;});
  const pathMat=new THREE.ShaderMaterial(Object.assign({uniforms:{uT:skyU.uTime,uA:{value:0}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform float uT,uA;varying vec2 vUv;${NOISE}
      void main(){float u=vUv.y,v=(vUv.x-.5)*2.;float w=.08+.92*u;
        float g=vn(vec2(v*5./w+uT*.3,u*900.-uT*1.4))*.65+vn(vec2(v*13./w,u*2200.-uT*2.2))*.35;      // glints on the ripples, finer and denser far off
        float a=smoothstep(.5,.82,g)*exp(-pow(v/w,2.)*2.6)*(.35+.65*pow(u,1.5))*smoothstep(0.,.08,u)*uA*1.3;
        gl_FragColor=vec4(vec3(.95,1.,.82),a);}`},NM));
  const fPaths=fleet.map(b=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(1,1).translate(0,-.5,0).rotateX(-Math.PI/2),pathMat);m.position.set(b.x,0,b.z);m.visible=false;m.renderOrder=2;scene.add(m);return m;});
  fLamps.visible=fHalo.visible=false;fLamps.renderOrder=fHalo.renderOrder=3;scene.add(fLamps,fHalo);
  function tickFish(t,a){const on=a>.01;fLamps.visible=fHalo.visible=on;fHulls.forEach(m=>m.visible=on&&dayness<.35);fPaths.forEach(m=>m.visible=on);if(!on)return;const y=seaY(),P=fLG.attributes.position,Cc=fLG.attributes.color,H=fHG.attributes.position;let j=0;
    fleet.forEach((b,i)=>{const bob=Math.sin(t*.7+b.ph)*.25;H.setY(i,y+3+bob);fHulls[i].position.y=y+.4+bob;fPaths[i].position.y=y+.05;fPaths[i].rotation.y=Math.atan2(camera.position.x-b.x,camera.position.z-b.z);fPaths[i].scale.set(16+b.n,1,Math.max(10,Math.hypot(camera.position.x-b.x,camera.position.z-b.z)-45));
      for(let k=0;k<b.n;k++){P.setY(j,y+3.4+bob);const tw=a*(.82+.18*Math.sin(t*(1.7+k*.3)+b.ph+k));Cc.setXYZ(j,.96*tw,1*tw,.86*tw);j++;}});
    P.needsUpdate=Cc.needsUpdate=H.needsUpdate=true;fHalo.material.uniforms.uA.value=.55*a;pathMat.uniforms.uA.value=a;}

  /* ---- mirage: on hot, clear summer afternoons a far coast that is normally out of sight lifts over the horizon, stretched into towers and doubled upside down, trembling in the heat ---- */
  const mirMat=new THREE.ShaderMaterial(Object.assign({uniforms:{uHor:skyU.uHor,uT:skyU.uTime,uM:skyU.uMirage},transparent:true,depthWrite:false,
    vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform vec3 uHor;uniform float uT,uM;varying vec2 vUv;${NOISE}
      float land(float x){return 6.*exp(-pow((x+90.)/80.,2.))+4.4*exp(-pow((x-160.)/55.,2.))+2.2*exp(-pow((x+250.)/42.,2.))+1.2+.45*sin(x*.05)+.2*sin(x*.13);}
      void main(){float x=(vUv.x-.5)*720.,y=vUv.y*46.,t=uT;
        float wob=sin(x*.014+t*.2)*.5+sin(x*.037-t*.31)*.3;
        float xs=x+sin(y*.6+t*1.3)*.9;                                                     // the air bends the image a little, rippling up through it
        float L=land(xs),lift=1.+.3*sin(t*.25),k1=2.3+.45*wob,k2=1.3+.3*sin(x*.013-t*.35);
        float top=lift+L*k1,top2=top+L*k2,e=.9;
        float up=smoothstep(lift-e,lift+e,y)*(1.-smoothstep(top-e*1.4,top+e*1.4,y));         // the coast stretched upward, soft at every edge
        float inv=smoothstep(top-e,top+e,y)*(1.-smoothstep(top2-e*2.4,top2+e*2.4,y));        // and a fainter upside-down copy standing on it
        float bands=.86+.14*sin(y*.95-t*.7+x*.003);                                         // gentle layers in the air
        vec3 base=mix(uHor,vec3(.47,.54,.62),.42);
        vec3 c=mix(base*.96,mix(base,uHor,.4),smoothstep(lift,top2,y));c=mix(c,uHor,inv*.35);  // paler the higher it reaches
        float a=max(up,inv*.55)*bands*uM*.78*smoothstep(0.,.1,vUv.x)*smoothstep(1.,.9,vUv.x);
        float haze=(1.-smoothstep(0.,lift+1.8,y))*.6;c=mix(c,uHor*1.04,haze);              // its foot dissolves into the bright haze over the water
        gl_FragColor=vec4(c,a*(1.-haze*.5));}`},NM));
  const mirage=new THREE.Mesh(new THREE.PlaneGeometry(720,46).translate(0,23,0),mirMat);mirage.position.set(-120,0,-640);mirage.visible=false;mirage.renderOrder=2;scene.add(mirage);
  function tickMirage(t,m){skyU.uMirage.value=m;mirage.visible=m>.01;if(mirage.visible)mirage.position.y=seaY()-.3;}

  /* ---- blue tears: single sparks of light in the surf and on the wet sand, each flaring and fading on its own ---- */
  const NT=LOW?260:520,Rt=rng(31),tP=[],tS=[],tPh=[];for(let i=0;i<NT;i++){tP.push((Rt()-.5)*130,0,-14+Rt()*17);tS.push(2+Rt()*3.5);tPh.push(Rt()*100,.6+Rt()*1.8);}
  const tG=new THREE.BufferGeometry();tG.setAttribute('position',new THREE.Float32BufferAttribute(tP,3));tG.setAttribute('aS',new THREE.Float32BufferAttribute(tS,1));tG.setAttribute('aP',new THREE.Float32BufferAttribute(tPh,2));
  const tU={uT:skyU.uTime,uA:skyU.uTears,uTideS:skyU.uTideS,uDpr:glowU.uDpr,uSeaY:{value:-6},uCx:{value:0}};
  const tPts=new THREE.Points(tG,new THREE.ShaderMaterial(Object.assign({uniforms:tU,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`attribute float aS;attribute vec2 aP;uniform float uT,uTideS,uDpr,uSeaY,uCx;varying float vA;
      float shoreZ(float x){return ${SHORE_GLSL};}
      void main(){float x=position.x+uCx,sd=position.z;float cyc=floor(uT*aP.y*.15+aP.x);float jx=fract(sin(cyc*12.9898+aP.x)*43758.5)-.5,jz=fract(sin(cyc*78.233+aP.x)*24634.6)-.5;   // each spark wanders to a new spot between flares
        x+=jx*6.;sd+=jz*2.;vec3 p=vec3(x,uSeaY+.04+max(sd,0.)/15.,shoreZ(x)+uTideS+sd);
        float f=fract(uT*aP.y*.15+aP.x);vA=pow(sin(3.14159*f),6.)*(sd>0.?.7:1.);
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=aS*uDpr*clamp(30./-mv.z,.45,1.4);}`,
    fragmentShader:`uniform float uA;varying float vA;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;float a=(exp(-d*d*10.)+exp(-d*d*2.5)*.35)*vA*uA;gl_FragColor=vec4(vec3(.35,.85,1.)*a,1.);}`},NM)));
  tPts.frustumCulled=false;tPts.visible=false;tPts.renderOrder=3;scene.add(tPts);

  /* ---- automatic scheduling ---- */
  let rainSeeded=false,rainMem=0,bowRoll=false,bowA=0,tearsA=0,fishA=0,mirA=0,wasRaining=false;
  function tick(dt,now){const t=now/1000,ms=tpeMs(),{month,hour}=tpeParts(ms),day=dayness,night=1-day,sy=sunDirV.y,light=.1+.9*day;
    const calm=wx.rain<.05&&wx.mist<.35,want={};
    if(!ST.boat&&wx.mist<.6&&wx.rain<.4&&Math.random()<dt/1500)startBoat();   // about one every 25 minutes
    const dusk=Math.exp(-Math.pow((hour-17.5)/1.4,2));
    if(!ST.birds&&day>.3&&wx.rain<.15&&Math.random()<dt/(1080-480*dusk))startBirds();   // about every 18 minutes, every 10 around dusk
    {const thick=smooth(.78,.92,wx.cloud),after=rainMem>.2&&wx.rain<.05?3:1,low=sy>.08&&sy<.4?2:1;   // sun through the cloud: only under a heavy sky, most often just after a storm and with the sun low
      if(!ST.patch&&sy>.06&&wx.rain<.1&&thick>0&&Math.random()<dt/600*thick*after*low)startPatch();}
    if(!ST.dol&&day>.6&&calm&&skyU.uSurf.value<1.15&&Math.random()<dt/3600)startDolphins();   // about once an hour of calm daylight
    // blue tears: spring and early summer, dark nights only, decided once a night
    const nd=dayIdx(ms-12*HR),moonB=moonInfo.fraction*smooth(-.03,.1,moonInfo.alt);
    want.tears=F.tears||(month>=3&&month<=6&&dayHash(nd,1)<.35&&calm);
    tearsA=lerp(tearsA,want.tears?1:0,Math.min(1,dt*.3));skyU.uTears.value=tearsA*smooth(.55,.9,night)*(F.tears?1:1-.7*moonB);
    // fishing lights: more nights in summer
    want.fish=F.fish||(dayHash(nd,2)<(month>=4&&month<=9?.45:.2)&&wx.rain<.2&&wx.mist<.5);
    fishA=lerp(fishA,want.fish?smooth(.5,.85,night):0,Math.min(1,dt*.25));tickFish(t,fishA);
    // rainbow: once the rain stops with the sun low enough, more often than not
    if(!rainSeeded&&REALWX.d&&S.weather==='auto'){rainSeeded=true;if(REALWX.d.recent>.3&&wx.rain<.06){rainMem=.45;bowRoll=Math.random()<.7;}}   // it rained in Taipei in the last two hours: the bow may still be there when you arrive
    rainMem=Math.max(wx.rain,rainMem*Math.pow(.5,dt/420));if(wx.rain>.25&&!wasRaining)bowRoll=Math.random()<.7;wasRaining=wx.rain>.2;
    const bowAuto=bowRoll&&rainMem>.22&&wx.rain<.06&&wx.cloud<.93?smooth(.22,.45,rainMem):0;
    bowA=lerp(bowA,(F.bow?1:bowAuto)*smooth(.02,.08,sy)*(1-smooth(.55,.7,sy)),Math.min(1,dt*.35));skyU.uBow.value=bowA;
    if(bowA>.001){const nx=-sunDirV.x*.7,nz=-1,l=Math.hypot(nx,nz),el=-Math.asin(clamp(sy,-1,1)),ce=Math.cos(el);skyU.uBowDir.value.set(nx/l*ce,Math.sin(el),nz/l*ce);}
    // mirage: hot clear afternoons, May to September, about one day in three, for most of an hour
    const dd=dayIdx(ms),mw=11.5+dayHash(dd,3)*3.2;
    want.mir=F.mirage||(month>=4&&month<=8&&dayHash(dd,4)<.3&&hour>mw&&hour<mw+.8&&wx.cloud<.35&&wx.rain<.02&&wx.mist<.2);
    mirA=lerp(mirA,want.mir?smooth(.05,.25,sy):0,Math.min(1,dt*.2));tickMirage(t,mirA);
    glowU.uDpr.value=renderer.getPixelRatio();tPts.visible=skyU.uTears.value>.01;tU.uSeaY.value=seaY();tU.uCx.value=Math.round(camera.position.x/10)*10;
    tickBoat(dt,t,night,mirA,light);tickBirds(dt,t,.25+.75*day);tickPatch(dt,t);tickDolphins(dt,t);tickSpray(dt,light);
    if(panel)panelSync();}

  /* ---- ?seatest: buttons to call each one up (and the right hour and weather for it) ---- */
  let panel=null;const btns={};
  function preview(h,w){S.timeMode='manual';if(h!=null)S.hour=h;if(w)S.weather=w;save();}
  function panelSync(){btns.tears.setAttribute('aria-pressed',F.tears);btns.fish.setAttribute('aria-pressed',F.fish);btns.bow.setAttribute('aria-pressed',F.bow);btns.mirage.setAttribute('aria-pressed',F.mirage);
    btns.boat.setAttribute('aria-pressed',!!ST.boat);btns.birds.setAttribute('aria-pressed',!!ST.birds);btns.patch.setAttribute('aria-pressed',!!ST.patch);btns.dol.setAttribute('aria-pressed',!!ST.dol);}
  if(/[?&]seatest\b/.test(location.search)){panel=document.createElement('div');panel.id='seaev';
    panel.style.cssText='position:fixed;top:64px;right:12px;z-index:50;display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:14px;background:rgba(250,246,238,.92);box-shadow:0 4px 18px rgba(80,60,40,.18);font:13px/1.2 system-ui,sans-serif;color:#4a3f35;max-width:46vw';
    panel.innerHTML='<div style="font-weight:600;margin-bottom:2px">海上事件測試</div>';
    const css='border:1px solid #d8cbb8;background:#fffdf8;border-radius:9px;padding:6px 10px;cursor:pointer;text-align:left;color:inherit;font:inherit';
    const add=(k,label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText=css;b.addEventListener('click',e=>{e.stopPropagation();fn();panelSync();});
      b.addEventListener('pointerdown',e=>e.stopPropagation());panel.appendChild(b);if(k)btns[k]=b;return b;};
    add(null,'↪ 到陽台看海',()=>{Object.assign(player,{x:-2.8,z:-4.5,yaw:0,pitch:-.04});doorTarget=1;});
    add('boat','船（白天／夜裡皆可）',()=>startBoat());
    add('birds','海鳥',()=>{if(dayness<.4)preview(16.5);startBirds();});
    add('patch','雲縫陽光',()=>{preview(dayness<.5?11:null,'overcast');startPatch();});
    add('dol','海豚',()=>{if(dayness<.6)preview(10,'clear');startDolphins();});
    add('tears','藍眼淚（切換）',()=>{F.tears=!F.tears;if(F.tears)preview(22,'clear');});
    add('fish','漁火（切換）',()=>{F.fish=!F.fish;if(F.fish)preview(21,'clear');});
    add('bow','雨後彩虹（切換）',()=>{F.bow=!F.bow;if(F.bow)preview(16.3,'clear');});
    add('mirage','海市蜃樓（切換）',()=>{F.mirage=!F.mirage;if(F.mirage)preview(14,'clear');});
    add(null,'回到現在（真實時間與天氣）',()=>{F.tears=F.fish=F.bow=F.mirage=false;S.timeMode='real';S.weather='auto';save();});
    const st=document.createElement('style');st.textContent='#seaev button[aria-pressed=true]{background:#f3dcc0;border-color:#c99d6e}';document.head.appendChild(st);
    document.body.appendChild(panel);}
  return {tick,F,ST,start:{boat:startBoat,birds:startBirds,patch:startPatch,dolphins:startDolphins}};})();
function updateEnv(now){
  const ms=tpeMs(),{hour:h}=tpeParts(ms),dtE=Math.min(1,(now-(lastEnvNow||now))/1000);lastEnvNow=now;
  // weather targets: Taipei's plan, or the owner's override
  const W=S.weather==='auto'?wxAuto(ms):Object.assign({cellAmt:0,curtain:0,cellAz:0,cellAlt:1.2},OVERRIDE[S.weather]||OVERRIDE.clear);
  if(S.weather==='thunder'){W.cellAmt=1;W.cellAlt=1.2;}
  const k=1-Math.pow(.6,dtE);   // ease toward the plan so nothing snaps
  for(const key of['cloud','rain','thunder','mist','cellAmt','curtain'])wx[key]=lerp(wx[key],W[key],k);
  skyDir(W.cellAz,W.cellAlt,cellDirV);skyU.uCellDir.value.lerp(cellDirV,k).normalize();
  updateTide(ms);sea.position.y=-6+tide.h;skyU.uTideS.value=lerp(skyU.uTideS.value,tide.s,k);skyU.uTideWet.value=lerp(skyU.uTideWet.value,tide.wet,k);
  skyU.uSurf.value=lerp(skyU.uSurf.value,Math.min(1.6,.75+.25*wx.cloud+.45*wx.rain+.5*wx.thunder),k);   // calm on clear days, rougher in rain and storms
  { // the sky's mood drifts over hours and days: wispy cirrus on some days
    const hrs=ms/HR,sn=(x,seed)=>{const i=Math.floor(x),f=x-i,s=f*f*(3-2*f),r=n=>{const v=Math.sin((n+seed*57.3)*127.1)*43758.5453;return v-Math.floor(v);};return r(i)*(1-s)+r(i+1)*s;};
    const ci=Math.min(1,Math.max(0,(sn(hrs/9,3)-.52)*2.6))*(1-smooth(.05,.3,wx.rain))*(1-.5*wx.cloud);
    skyU.uCirrus.value=lerp(skyU.uCirrus.value,ci,k*.5);
    skyU.uCloudScale.value=lerp(skyU.uCloudScale.value,.8+.7*sn(hrs/30,4),k*.2);
    // the clock the clouds follow, and the wind: its direction swings over hours, it blows harder when the weather turns
    const dayT=((ms+8*HR)%DAYMS)/1000;skyU.uSkyT.value=dayT;
    const wa=1.2+2.4*(sn(hrs/7,5)-.5),ws=(.0009+.0022*sn(hrs/3,6))*(1+.9*wx.rain+.6*wx.thunder+.3*wx.cloud);   // real-time pace: a cloud takes a good quarter of an hour to cross the sky
    skyU.uWind.value.set(Math.cos(wa)*ws,Math.sin(wa)*ws);
    // where the wind has carried the clouds by now: summed over the day so a change of wind never makes them jump
    const off=skyU.uWindOff.value;if(updateEnv.lastT===undefined||Math.abs(dayT-updateEnv.lastT)>600){   // first time, or the time was jumped (dial, midnight): rebuild from the day's winds
      let ox=0,oy=0;for(let t=0;t<dayT;t+=600){const hh=(ms-(dayT-t)*1000)/HR,a=1.2+2.4*(sn(hh/7,5)-.5),v=(.0009+.0022*sn(hh/3,6))*(1+.3*wx.cloud);ox+=Math.cos(a)*v*600;oy+=Math.sin(a)*v*600;}off.set(ox,oy);}
    else off.addScaledVector(skyU.uWind.value,dayT-updateEnv.lastT);
    updateEnv.lastT=dayT;}
  // sun
  const sp=AST.sun(ms),e=sp.alt;skyDir(sp.az,sp.alt,sunDirV);
  const day=smooth(-.1,.2,e);dayness=day;
  if(Math.abs((frame.paperDay??-1)-day)>.01){frame.paperDay=day;const pe=document.getElementById('paper'),ve=document.getElementById('vignette');
    if(pe)pe.style.opacity=(.95-.5*day).toFixed(3);if(ve)ve.style.opacity=(1-.45*day).toFixed(3);}
  const tw=Math.exp(-Math.pow((e-.03)/.13,2));
  const U=skyU,over=smooth(.55,.97,wx.cloud);
  U.uTop.value.copy(PAL.nightTop).lerp(PAL.dayTop,day).lerp(PAL.duskTop,tw*.45*(1-over*.7));
  U.uHor.value.copy(PAL.nightHor).lerp(PAL.dayHor,day).lerp(PAL.duskHor,tw*.85*(1-over*.75));
  const g=over*.75+wx.mist*.1;
  tmpC.copy(PAL.grey).multiplyScalar(.055+.945*day);   // an overcast night is nearly as dark as a clear oneU.uHor.value.lerp(tmpC,g);
  tmpC.copy(PAL.greyTop).multiplyScalar(.04+.96*day);U.uTop.value.lerp(tmpC,g);
  U.uBot.value.copy(U.uHor.value).multiplyScalar(.6);
  U.uSunDir.value.copy(sunDirV);const dir=sunDirV;
  U.uSunCol.value.copy(C(0xffb877)).lerp(C(0xfff4e2),smooth(.04,.45,e));
  U.uSunVis.value=smooth(-.06,.0,e)*(1-.92*over);
  U.uStars.value=(1-smooth(-.2,-.02,e))*(1-smooth(.35,.8,wx.cloud))*(1-wx.mist*.5);
  // shooting stars: on a starry night one crosses the sky every half minute to two minutes, somewhere near where you are looking
  if(meteor.t<0){if(U.uStars.value>.35&&Math.random()<dtE/55*U.uStars.value){const az=player.yaw+(Math.random()-.5)*1.7,alt=.4+Math.random()*.65;
      const fx=-Math.sin(az),fz=-Math.cos(az),rx=Math.cos(az),rz=-Math.sin(az),side=Math.random()<.5?-1:1,len=.22+Math.random()*.28,drop=.12+Math.random()*.25;
      U.uMetA.value.set(fx*Math.cos(alt),Math.sin(alt),fz*Math.cos(alt)).normalize();
      U.uMetB.value.set(fx*Math.cos(alt)+rx*side*len,Math.sin(alt)-drop,fz*Math.cos(alt)+rz*side*len).normalize();
      meteor.t=0;meteor.dur=.55+Math.random()*.6;meteor.b=.7+Math.random()*.6;}}
  else{meteor.t+=dtE;const k=meteor.t/meteor.dur;
    if(k>=1){meteor.t=-1;U.uMet.value.set(0,0);}
    else U.uMet.value.set(k,meteor.b*Math.sin(Math.PI*Math.min(1,k*1.25))*U.uStars.value);}
  U.uDeep.value.copy(PAL.deepNight).lerp(PAL.deepDay,day).lerp(PAL.grey,g*.3*day);   // grey water under cloud by day; at night the sea keeps its clear-night colour
  U.uCloud.value=wx.cloud;U.uCloudDark.value=clamp(smooth(.6,.97,wx.cloud)*.85+wx.rain*.25,0,1);
  U.uCellAmt.value=wx.cellAmt;U.uCurtain.value=wx.curtain;
  // moon: real position and phase; faint by day, hidden by thick cloud
  const mp=AST.moon(ms),il=AST.illum(ms);skyDir(mp.az,mp.alt,moonDirV);U.uMoonDir.value.copy(moonDirV);
  tmpT.crossVectors(moonDirV,UPV);if(tmpT.lengthSq()<1e-6)tmpT.set(1,0,0);tmpT.normalize();tmpB.crossVectors(tmpT,moonDirV).normalize();
  U.uMoonT.value.copy(tmpT);U.uMoonB.value.copy(tmpB);
  const spj=tmpC2;const sx=dir.dot(tmpT),sy=dir.dot(tmpB),ang=Math.atan2(sy,sx),inc=il.inc;
  U.uMoonL.value.set(Math.sin(inc)*Math.cos(ang),Math.sin(inc)*Math.sin(ang),Math.cos(inc));
  U.uMoonFrac.value=il.fraction;
  const mUp=smooth(-.03,.02,mp.alt);
  U.uMoonVis.value=mUp*(.3+.7*(1-day))*(1-.9*over)*(1-wx.mist*.3);
  moonInfo={phase:il.phase,fraction:il.fraction,alt:mp.alt};
  if(coastMat){const mlit=(1-day)*il.fraction*mUp*(1-over),nk=day+(1-day)*(.09+.33*mlit);   // moonless nights are properly dark; a full moon brings the sand back   // sand fades with the light: dusky by twilight, moon-blue at night
    coastMat.color.setRGB(nk*lerp(.78,1,day),nk*lerp(.84,1,day),nk*lerp(1.05,1,day));}
  // haze over the far ridges; thickens when the mountain is misty or it rains
  scene.fog.color.copy(U.uHor.value).lerp(U.uTop.value,.15);
  const haze=Math.max(wx.mist,wx.rain*.6);scene.fog.near=lerp(30,7,haze);scene.fog.far=lerp(430,95,haze);
  // lightning: a flicker of one to three strokes, thunder arriving seconds later
  if(wx.thunder>.25&&!wx.flashQ.length&&Math.random()<dtE*.045*wx.thunder){const t0=now;wx.flashQ=[t0,t0+70+Math.random()*60];if(Math.random()<.5)wx.flashQ.push(t0+260+Math.random()*200);
    if(AC)thunder(1.6+Math.random()*5.5,.5+.5*wx.thunder);}
  if(wx.flashQ.length&&now>=wx.flashQ[0]){wx.flashQ.shift();wx.flash=.7+Math.random()*.3;}
  U.uFlash.value=wx.flash;
  // lights
  sun.position.copy(dir).multiplyScalar(30);sun.color.copy(U.uSunCol.value);
  { // direct sun: a general dimming as the sky fills with cloud, and a deeper one whenever a cloud is actually in front of the sun
    const veil=smooth(.3,.92,wx.cloud);let cov=veil;
    if(SUNP.ok&&dir.y>-.05){SUNP.sample(now);cov=SUNP.cov<0?SUNP.raw:lerp(SUNP.cov,SUNP.raw,1-Math.pow(.35,dtE));SUNP.cov=cov;}   // eased over a couple of seconds, so a cloud edge slides the light down rather than stepping it
    sunLit=(1-.88*cov)*(1-.55*veil);
    sun.intensity=smooth(-.02,.12,e)*2.1*sunLit*(1-wx.mist*.25);
    sun.shadow.radius=5.5+(LOW?4:10)*Math.max(veil,cov*.8);}   // the sun behind cloud is a wide, soft source: the patch under the skylight loses its crisp edge
  moon.position.copy(moonDirV).multiplyScalar(25);moon.intensity=(1-day)*.2*il.fraction*mUp*(1-.85*over);
  hemi.color.copy(U.uTop.value).lerp(C(0xffffff),.4);hemi.intensity=.08+.26*day*(1-.25*over)+wx.flash*.7;   // indirect daylight: modest, so the parts the sun doesn't reach fall into real shade
  const night=1-day;
  if(S.lamp===null){lampOn=night>.5||(over>.85&&day<.7);}else lampOn=S.lamp;
  lampLight.intensity=lerp(lampLight.intensity,lampOn?.7:0,.08);shadeMat.emissiveIntensity=lampLight.intensity/.7*1.9;lampGlowMat.uniforms.uA.value=lampLight.intensity/.7*.26;
  blampOn=S.blamp===null?lampOn:S.blamp;   // follows the floor lamp until you switch it yourself
  moonLampOn=S.moonlamp==null?lampOn:S.moonlamp;
  dlampOn=S.dlamp==null?lampOn:S.dlamp;
  dlLight.intensity=lerp(dlLight.intensity,dlampOn?.85:0,.08);dlGlow.value=dlLight.intensity/.85*.75;
  if(SKU.blMat){const k=.745+.17*(1-day);SKU.blMat.color.setRGB(k,k,k);}   // the dome's blossoms: muted by day, a little brighter at night
  mlLight.intensity=lerp(mlLight.intensity,moonLampOn?.28:0,.08);{const k=mlLight.intensity/.28;mlMat.emissiveIntensity=.62*k;mlHaloMat.uniforms.uA.value=.12*k;}   // a soft glow, not a lamp to read by
  blLight.intensity=lerp(blLight.intensity,blampOn?.75:0,.08);blShadeMat.emissiveIntensity=blLight.intensity*1.1;
  {const vb=Math.min(.86,.3+.52*day+(lampOn?.1:0)+(blampOn?.04:0))*(1-.25*over*day);for(const m of exGlowMats)m.color.setRGB(vb,vb*.95,vb*.86);}   // the wall video sits in the room's light, warm and dim after dark
  fairyTick(now,night>.4||lampOn);
  {const on=RL.on===null?lampOn:RL.on;RL.light.intensity=lerp(RL.light.intensity,on?.8:0,.08);RL.inner.material.color.setRGB(lerp(.35,1,RL.light.intensity/.8),lerp(.27,.89,RL.light.intensity/.8),lerp(.2,.72,RL.light.intensity/.8));}
  sakuraTick(now);   // the curtain lights come on with the evening
  amb.intensity=.14+.06*day+(lampOn?.06:0)+wx.flash*.35;
  wx.flash*=.5;if(wx.flash<.01)wx.flash=0;
  balFill.color.copy(U.uHor.value).lerp(C(0xffffff),.5);balFill.intensity=day*(.14+.22*doorOpen)*(1-.35*over)+tw*.12*(1-over);
  winFill.color.copy(U.uHor.value).lerp(C(0xffffff),.5);winFill.intensity=day*.22*(1-.35*over);
  // mist & rain visuals
  tmpC.set(0xffffff).multiplyScalar(.25+.75*day);
  mistSprites.forEach((sp2,i)=>{sp2.material.opacity=sp2.userData.base*(.4+.6*day)+wx.mist*(i<16?.38:.5);sp2.material.color.copy(tmpC);sp2.position.x+=Math.sin(now*.00005+sp2.userData.drift)*.004;});
  rain.material.opacity=Math.min(1,wx.rain*1.15)*.42*(.35+.65*day+.2);
  // the hills after dark: much darker than the lit room, a little silver under a bright moon
  {const mlit=(1-day)*il.fraction*mUp*(1-over),mk=lerp(.26+.22*mlit,1,day);if(Math.abs((frame.mtnK??-1)-mk)>.004){frame.mtnK=mk;for(const m of mountainMats)m.color.setRGB(mk*lerp(.86,1,day),mk*lerp(.9,1,day),mk*lerp(1.08,1,day));}}
  // fireflies: dark, rain-free evenings
  ffU.uTime.value=now/1000;ffU.uAmt.value=lerp(ffU.uAmt.value,smooth(.55,.9,night)*(1-smooth(.04,.2,wx.rain))*(1-wx.mist*.6)*(1-smooth(.3,.7,wx.thunder)),k);
  fireflies.visible=ffU.uAmt.value>.01;
  // HUD: Taipei time, weather, and the moon's phase after dark
  const hh=Math.floor(h),mm=Math.floor((h-hh)*60);
  const part=h<5?'深夜':h<7?'清晨':h<11?'早晨':h<13?'正午':h<16.5?'午後':h<18.5?'傍晚':'夜晚';
  clockEl.textContent=`台北 ${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}・${part}${S.timeMode==='manual'?'（預覽）':''}`;
  const wl=wx.thunder>.3?'雷陣雨':wx.rain>.45?'下雨':wx.rain>.1?'小雨':wx.mist>.55?'山中起霧':wx.cloud>.8?'陰天':wx.cloud>.45?'多雲':'晴朗';
  wx.state=wx.rain>.1?'rain':wx.mist>.55?'mist':'clear';wx.label=wl;
  wxEl.textContent=wl+(night>.5&&mp.alt>0?'・'+moonPhaseName(il.phase):'')+(tide.state?'・'+tide.state:'');
}
/* ---------- fire animation ---------- */
let fireScale=.07+S.fire/100*.27;
function updateFire(dt,now){
  const f=S.fire/100;
  fireScale=lerp(fireScale,.07+f*.27,1-Math.pow(.05,dt));      // flame height in metres, eases toward the set value
  flameMat.uniforms.uTime.value=now/1000;flameMat.uniforms.uSpeed.value=.8+f*.6;
  const yaw=Math.atan2(camera.position.x-3.0,camera.position.z-.3);
  const breathe=1+Math.sin(now*.0023)*.03+Math.sin(now*.0061)*.02;
  flame.rotation.y=yaw;flame.scale.set(fireScale*.78,fireScale*breathe,1);flame.visible=S.fire>0;
  glow.rotation.y=yaw;glow.scale.set(fireScale*3.2+.15,fireScale*3.2+.15,1);glowMat.uniforms.uA.value=(.2+f*.45)*(S.fire>0?1:0);
  const flick=.85+Math.sin(now*.017)*.06+Math.sin(now*.041)*.05+Math.random()*.06;
  fireLight.intensity=(.25+f*1.8)*flick;fireLight.distance=3+f*5;
  ember.material.emissiveIntensity=(.5+f*1.5)*flick;
}

/* ---------- collision ---------- */
/* ---------- sofa side table (C-shaped, clay) with a tablet that plays the owner's music ---------- */
const TAB_POS=new THREE.Vector3(-0.656,.86,-1.219);   // moved 80 cm toward the ring sofa
let tabletScreen=null;const tabCanvas=document.createElement('canvas');tabCanvas.width=512;tabCanvas.height=340;const tabCtx=tabCanvas.getContext('2d');
const tabTex=new THREE.CanvasTexture(tabCanvas);tabTex.colorSpace=THREE.SRGBColorSpace;
(function sideTable(){const g=new THREE.Group();g.position.set(-0.736,0,-1.269);g.rotation.y=-.55;g.scale.setScalar(1.3);scene.add(g);
  const act={type:'sidetable',label:'沙發邊桌'},tAct={type:'tablet',label:'平板・音樂'};
  const white=mat(0xF4F0E8),wood=mat(0xDDB98C,0,{map:woodTex});
  const pill=(L,W,T,r)=>{const sh=new THREE.Shape(),h=W/2,a=L/2-h;sh.moveTo(-a,-h);sh.lineTo(a,-h);sh.absarc(a,0,h,-Math.PI/2,Math.PI/2,false);sh.lineTo(-a,h);sh.absarc(-a,0,h,Math.PI/2,Math.PI*1.5,false);
    return planarUV(new THREE.ExtrudeGeometry(sh,{depth:T,bevelEnabled:true,bevelThickness:r,bevelSize:r,bevelSegments:6,curveSegments:24}),2);};
  add(pill(.42,.26,.012,.012),white,.04,.012,0,g,{rx:-Math.PI/2,act});                            // weighted base
  add(new THREE.CapsuleGeometry(.016,.56,6,12),white,-.12,.33,0,g,{act});                          // upright
  add(new THREE.CapsuleGeometry(.014,.12,6,12),white,-.06,.034,0,g,{rz:Math.PI/2,act});             // foot turning into the base
  add(pill(.52,.3,.012,.014),wood,.06,.6,0,g,{rx:-Math.PI/2,act});                                 // top
  // clay tablet stand on the top: a soft base, a lip for the tablet's edge, a back rest
  const st=new THREE.Group();st.position.set(-0.659,.814,-1.222);st.rotation.y=.585;scene.add(st);
  const standM=mat(0xEFE7DA);
  add(rbox(.15,.014,.11,.006),standM,0,.007,0,st,{act:tAct});
  add(rbox(.15,.018,.014,.006),standM,0,.018,.04,st,{act:tAct});
  add(rbox(.1,.11,.012,.005),standM,0,.052,-.012,st,{rx:-Math.PI/6,act:tAct});
  // tablet leaning back at 60 degrees from the table top, screen toward the sofa
  const tb=new THREE.Group();tb.rotation.order='YXZ';st.add(tb);tb.position.set(0,.016+Math.sin(Math.PI/3)*.0725,.045-Math.cos(Math.PI/3)*.0725);tb.rotation.x=Math.PI/3;
  add(rbox(.21,.008,.145,.006),mat(0x4A423B),0,0,0,tb,{act:tAct});
  tabletScreen=add(new THREE.PlaneGeometry(.19,.125),new THREE.MeshBasicMaterial({map:tabTex,fog:false,toneMapped:false}),0,.0045,0,tb,{rx:-Math.PI/2,cast:false,act:tAct});
})();
const solids=[[-1.11,-0.37,-1.62,-0.92],[-0.95,0.98,-1.55,1.95],[2.56,3.44,-.5,1.1],[4.45,4.95,-.62,1.42],[4.8,4.95,-3.45,-1.2],[-.72,.97,-3.45,-2.79],
  [-3.75,-2.85,-.55,.35],[-4.9,-2.0,2.9,3.45],[-4.78,-4.32,-3.28,-2.82],[1.15,4.55,3.12,3.45],
  [-3.14,-2.46,-4.89,-4.21],[-3.7,-3.2,-4.58,-4.08],[-2.4,-1.9,-4.58,-4.08],   // the balcony table and its two chairs
  [acTable.x-.24,acTable.x+.24,acTable.z-.24,acTable.z+.24],
  ];if(window.PENDING_SOLIDS)solids.push(...window.PENDING_SOLIDS);
Object.keys(EXHIBITS).forEach(id=>{exSolid[id]=solids.push([99,99,99,99])-1;placeExhibit(id);});   // leaning exhibits block the way; hung ones don't   // the little round table by the armchair
function walkable(x,z){const r=.24;
  const inRoom=x>-4.92+r&&x<4.92-r&&z>-3.42+r&&z<3.42-r;
  const inBal=x>BAL.x1+.07+r&&x<BAL.x2-.07-r&&z<BAL.zw-r&&(z>BAL.zs||((x-BAL.cx)/(BAL.a-.07-r))**2+((z-BAL.zs)/(BAL.dz-.07-r))**2<1);   // the straight part, then inside the arc
  const inGap=doorOpen>.85&&x>-4.0+r&&x<-2.85-r&&z>-4.7&&z<-3.0;
  if(!(inRoom||inBal||inGap))return false;
  for(const b of solids)if(x>b[0]-r&&x<b[1]+r&&z>b[2]-r&&z<b[3]+r)return false;
  return true;}

/* ---------- input ---------- */
const keys={};const isTouch=matchMedia('(pointer:coarse)').matches;
const IOS=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);   // iPhone/iPad: play the TV and tablet straight, not through Web Audio
let started=false,locked=false,noLock=isTouch,modalOpen=false;
let inSpace=false,spaceKey=null,spaceSave=null,spaceOut=null,spaceBusy=false;   // walking inside a work's own space (see enterSpace)
const joy={x:0,y:0,id:null};
addEventListener('keydown',e=>{if(e.target.closest&&e.target.closest('input,textarea,select'))return;keys[e.code]=true;
  if(e.code==='Escape'&&inSpace){const S=window[spaceKey];if(S&&S.esc&&S.esc())return;exitSpace();return;}
  if(INSP.on&&INSP.cur===WK.photobox&&INSP.dir>0&&['ArrowRight','ArrowLeft','Space'].includes(e.code)){e.preventDefault();WK.photobox.obj.turn(e.code==='ArrowLeft'?-1:1);return;}
  if(e.code==='KeyE'&&started&&!modalOpen)interact(hovered);if(e.code==='Escape'&&INSP.on){inspClose();return;}if(e.code==='Escape'&&jrLB){jrUnzoom();return;}if(e.code==='Escape'&&modalOpen){if(gbBookCloser)gbBookCloser();else closeModal();}});
addEventListener('keyup',e=>{keys[e.code]=false;});
addEventListener('blur',()=>{for(const k in keys)keys[k]=false;});
document.addEventListener('pointerlockchange',()=>{locked=document.pointerLockElement===canvas;$('#cross').hidden=!locked&&!noLock?true:!(locked||(!isTouch&&false));
  updateCursorUI();});
document.addEventListener('pointerlockerror',()=>{noLock=true;updateCursorUI();toast('拖曳畫面環顧四周，點一下物件互動');});
function updateCursorUI(){$('#cross').hidden=!locked;$('#pause').hidden=!(started&&!modalOpen&&!locked&&!noLock);}
function tryLock(){if(noLock||locked)return;try{const p=canvas.requestPointerLock();if(p&&p.catch)p.catch(()=>{noLock=true;updateCursorUI();toast('拖曳畫面環顧四周，點一下物件互動');});}catch(e){noLock=true;updateCursorUI();}}
let drag=null;const mouse=new THREE.Vector2(9,9);
canvas.addEventListener('pointerdown',e=>{if(!started||modalOpen)return;
  if(e.pointerType==='touch'&&joy.id===null&&e.clientX<innerWidth*.4&&e.clientY>innerHeight*.55&&false){}
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,moved:0};canvas.setPointerCapture(e.pointerId);
  const at=locked?hovered:pick(new THREE.Vector2(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1));
  if(at&&at.type==='sunknob')drag.knob=true;});
function nudgeSunKnob(d){SL.b=clamp(SL.b+d,.1,.85);S.sunB=SL.b;}
// trackpad-friendly: click the knob once to take hold of it, glide up or down without pressing, click again to let go
function grabSunKnob(on){SL.grab=on;clearTimeout(SL.gt);if(on){toast('抓住旋鈕了：上下移動調整燈泡高度，再點一下放開');SL.gt=setTimeout(()=>grabSunKnob(false),15000);}else save();}
canvas.addEventListener('pointermove',e=>{
  if(e.pointerType==='mouse'){mouse.set(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1);}
  if(SL.grab){nudgeSunKnob(-(e.movementY||0)*.003);clearTimeout(SL.gt);SL.gt=setTimeout(()=>grabSunKnob(false),15000);return;}   // holding the knob: the cursor moves the bulb, not the view
  if(drag&&drag.knob&&drag.id===e.pointerId){const dy=locked?e.movementY:e.clientY-drag.y;drag.y=e.clientY;drag.moved+=Math.abs(dy);nudgeSunKnob(-dy*.003);return;}   // turning the lamp's knob, not the view
  if(locked){look(e.movementX,e.movementY,.0022);return;}
  if(drag&&drag.id===e.pointerId){const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;drag.moved+=Math.abs(dx)+Math.abs(dy);look(-dx,-dy,isTouch?.005:.004);}});
canvas.addEventListener('pointerup',e=>{if(!drag||drag.id!==e.pointerId){if(locked)interact(hovered);return;}
  const d=drag;drag=null;if(SL.grab){grabSunKnob(false);toast('放開旋鈕了');return;}
  if(d.knob){save();if(d.moved<4){if(e.pointerType==='touch')toast('手指按住旋鈕上下拖曳，調整燈泡高度');else grabSunKnob(true);}return;}if(d.moved>6)return;
  if(locked){interact(hovered);return;}
  if(!noLock){tryLock();return;}
  mouse.set(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1);interact(pick(mouse));});
canvas.addEventListener('wheel',e=>{if(hovered&&hovered.type==='sunknob'){e.preventDefault();nudgeSunKnob(-e.deltaY*.0008);clearTimeout(SL.wt);SL.wt=setTimeout(save,400);}},{passive:false});
function look(dx,dy,s){player.yaw-=dx*s;player.pitch=clamp(player.pitch-dy*s,-1.35,1.35);}
// joystick
const joyEl=$('#joy'),knob=joyEl.querySelector('i');
joyEl.addEventListener('pointerdown',e=>{joy.id=e.pointerId;joyEl.setPointerCapture(e.pointerId);joyMove(e);});
joyEl.addEventListener('pointermove',e=>{if(e.pointerId===joy.id)joyMove(e);});
const joyEnd=e=>{if(e.pointerId!==joy.id)return;joy.id=null;joy.x=joy.y=0;knob.style.transform='';};
joyEl.addEventListener('pointerup',joyEnd);joyEl.addEventListener('pointercancel',joyEnd);
function joyMove(e){const r=joyEl.getBoundingClientRect();let x=(e.clientX-r.left-r.width/2)/(r.width/2),y=(e.clientY-r.top-r.height/2)/(r.height/2);const l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}joy.x=x;joy.y=y;knob.style.transform=`translate(${x*34}px,${y*34}px)`;}

/* ---------- picking ---------- */
const ray=new THREE.Raycaster();ray.far=3.6;const center=new THREE.Vector2(0,0);
let hovered=null;
function pick(v){if(inSpace){const S=window[spaceKey];return S&&S.pick?S.pick(v,camera):null;}ray.setFromCamera(v,camera);const hits=ray.intersectObjects(targets,false);
  for(const h of hits){let o=h.object;while(o&&!o.userData.act)o=o.parent;if(o){pickPoint.copy(h.point);return o.userData.act;}return null;}return null;}
const pickPoint=new THREE.Vector3();   // where the last pick landed, so the sofa knows where you chose to sit
const HINT={cabdoor:()=>doorsOpen?'點擊關上櫃門':'點擊打開櫃門',work:()=>'點擊拿起來看',dlamp:()=>dlampOn?'點擊關燈':'點擊開燈',moonlamp:()=>moonLampOn?'點擊關燈':'點擊開燈',armchair:()=>seat.on?'點擊起身':'點擊坐下',rlamp:()=>((RL.on===null?lampOn:RL.on)?'點擊關燈':'點擊開燈'),hchair:()=>seat.on?'點擊起身':'點擊坐下',beanbag:()=>seat.on?'點擊起身':'點擊坐下',sunlamp:()=>SL.on?'點擊關燈':'點擊開燈',sunknob:()=>isTouch?'按住上下拖曳':'點一下抓住，上下移動調整',glassdoor:()=>doorTarget?'點擊關上':'點擊推開',lamp:()=>lampOn?'點擊關燈':'點擊開燈',blamp:()=>blampOn?'點擊關燈':'點擊開燈'};
function updateHover(){
  let a=started&&!modalOpen?(locked?pick(center):(!isTouch?pick(mouse):null)):null;hovered=a;
  const el=$('#hover');if(a&&a.type==='work'&&(WK[a.id].textKey?(TOVR[WK[a.id].textKey]||{}).hov===false:work(a.id).hover===false))a=null;
  if(a&&(a.type==='exhibit'?(exState[a.id]&&exState[a.id].hover===false):(a.type==='drink'?ovr('drink:'+a.idx).hov===false:(TOVR[a.type]&&TOVR[a.type].hov===false))))a=null;   /* owner turned this object's hover label off */
  if(!a){el.hidden=true;$('#cross').classList.remove('on');return;}
  el.hidden=false;$('#cross').classList.add('on');el.querySelector('.n').textContent=(a.type==='work'&&WK[a.id].textKey?(ovr(WK[a.id].textKey).h||a.label):a.type==='exhibit'||a.type==='work'?a.label:(a.type==='drink'?(ovr('drink:'+a.idx).h||a.label):(ovr(a.type).h||a.label)));
  {const noPop=a.type==='exhibit'?(exState[a.id]&&exState[a.id].popup===false):(a.type==='drink'?popOff('drink:'+a.idx):popOff(a.type));   // no popup set in the backend: no "click to view" hint
   const hint=HINT[a.type]?HINT[a.type]():(noPop?'':(locked?'點擊或按 E 查看':'點擊查看'));const he=el.querySelector('.h');he.textContent=hint;he.hidden=!hint;}
  if(!locked&&!isTouch){el.style.left=((mouse.x+1)/2*innerWidth)+'px';el.style.top=((1-mouse.y)/2*innerHeight+22)+'px';}else{el.style.left='';el.style.top='';}
}

/* ---------- content (examples; to be replaced by Notion / uploads) ---------- */
const JOURNALS={
  mood:{title:'心情日記',src:'Notion・心情日記',entries:[
    {d:'2026.10.24',t:'（範例）雨後的午後',b:'下午的雨停了，空氣裡有泥土的味道。今天沒有急著做什麼，只是把桌子擦乾淨，煮了一壺茶。'},
    {d:'2026.10.19',t:'（範例）小小的煩躁',b:'回訊息回到一半就不想回了。允許自己今天少說一點話。'}]},
  aware:{title:'覺察筆記',src:'Notion・覺察',entries:[
    {d:'2026.10.22',t:'（範例）想被看見',b:'發現自己在意別人有沒有按讚。那個在意底下，是想確定自己做的事有意義。'},
    {d:'2026.10.11',t:'（範例）身體先知道',b:'肩膀比腦袋更早發現我累了。'}]},
  dream:{title:'夢境紀錄',src:'Notion・夢境',entries:[
    {d:'2026.10.25',t:'（範例）長長的走廊',b:'夢見一條很長的走廊，每扇門後面都是同一片海。醒來時手心是暖的。'},
    {d:'2026.10.03',t:'（範例）會說話的貓',b:'貓說：「你不用每件事都做好。」'}]},
};
const RECS=[
  {t:'當下的力量',a:'艾克哈特・托勒',b:'把注意力從過去與未來拉回此刻，練習看見念頭，而不是被念頭帶著走。'},
  {t:'一念之轉',a:'拜倫・凱蒂',b:'用四個提問檢查讓自己受苦的想法，找回一個更貼近事實的角度。'},
  {t:'被討厭的勇氣',a:'岸見一郎、古賀史健',b:'以哲人與青年的對話介紹阿德勒心理學，談課題分離、自由與貢獻感。'},
  {t:'少有人走的路',a:'M・史考特・派克',b:'從自律與愛出發，談心智成熟是一條需要願意承受痛苦的長路。'},
];
const TEXT={
  storebox:['收納箱','櫃子角落一個有蓋子的收納箱，房主把暫時收起來的東西放在這裡。'],
  whitewall:['白牆','一整面空白的牆。之後會貼上拍立得照片和勳章，每一張都能拿起來看。'],
  emptycab:['矮櫃','兩扇門的矮櫃，裡面整齊疊著車隊的團服。櫃子上放著一組微縮模型：臥佛、點心小桌和電視。'],
  cabdoor:['矮櫃的門','點一下打開櫃門，裡面疊著車隊的團服。'],
  shirtstack0:['RIDE 團服','一疊折好的團服，白、黑、灰綠三色。拿起來會像扇子一樣展開，點一件就能拿出來攤開看正反面。'],
  shirtstack1:['6543N1 團服','一疊折好的團服，白、黑、灰綠三色。拿起來會像扇子一樣展開，點一件就能拿出來攤開看正反面。'],
  shirtstack2:['IN TORQUE WE TRUST 團服','信仰系列：白、黑兩件，和沒有金魚的白、黑兩件。拿起來會像扇子一樣展開，點一件就能拿出來攤開看正反面。'],
  shirtstack3:['戰損系列團服','BORN TO RIDE 與 BURNING FUEL。拿起來會像扇子一樣展開，點一件就能拿出來攤開看正反面。'],
  shirtstack4:['RIDER 帽T','冬季的帽T，橘、粉兩件。拿起來會像扇子一樣展開，點一件就能拿出來攤開看正反面。'],
  cap:['HELMET MASTERPIECE 帽子','為車隊設計的帽子。正面：GOLDFISH BRAIN HELMET MASTERPIECE；側面 RIDE SAVE；背面 Since 2023 June；帽簷上貼著安全帽反光貼紙。'],
  shirt_ride_white:['RIDE 團服・白','為車隊設計的團服。正面：RIDE never die；背面：WHEN LIFE GETS YOU DOWN, REMEMBER ONLY ONE DOWN THE REST IS UP.'],
  shirt_ride_black:['RIDE 團服・黑','為車隊設計的團服。正面：RIDE never die；背面：WHEN LIFE GETS YOU DOWN, REMEMBER ONLY ONE DOWN THE REST IS UP.'],
  shirt_ride_grey:['RIDE 團服・灰綠','為車隊設計的團服。正面：RIDE never die；背面：WHEN LIFE GETS YOU DOWN, REMEMBER ONLY ONE DOWN THE REST IS UP.'],
  shirt_n1_white:['6543N1 團服・白','為車隊設計的團服。背面是排檔的 6 5 4 3 2 N 1，和一條金魚。'],
  shirt_n1_black:['6543N1 團服・黑','為車隊設計的團服。背面是排檔的 6 5 4 3 2 N 1，和一條金魚。'],
  shirt_n1_grey:['6543N1 團服・灰綠','為車隊設計的團服。背面是排檔的 6 5 4 3 2 N 1，和一條金魚。'],
  shirt_faith_white:['IN TORQUE WE TRUST・白','為車隊設計的團服。正面是握著油門的手與比出搖滾手勢的手；背面有 QR code：SCAN THIS!'],
  shirt_faith_black:['IN TORQUE WE TRUST・黑','為車隊設計的團服。正面是握著油門的手與比出搖滾手勢的手；背面有 QR code：SCAN THIS!'],
  shirt_faithplain_white:['IN TORQUE WE TRUST・沒有金魚・白','為車隊設計的團服。沒有金魚的版本，中間是一圈 Ride Like You Believe。'],
  shirt_faithplain_black:['IN TORQUE WE TRUST・沒有金魚・黑','為車隊設計的團服。沒有金魚的版本，中間是一圈 Ride Like You Believe。'],
  shirt_battle_white:['BORN TO RIDE・白','為車隊設計的團服。正面：BORN TO RIDE, ALWAYS READY；背面：FAITH. FIRE. FULL THROTTLE.'],
  shirt_battle_black:['BURNING FUEL・黑','為車隊設計的團服。正面：BURNING FUEL, BURNING SOUL；背面：FAITH. FIRE. FULL THROTTLE.'],
  shirt_hoodorange_hood:['RIDER 帽T・橘','冬季的長袖帽T，布料比較厚。正面是 X 裡的金魚；背面是橘色的 RIDER。'],
  shirt_hoodpink_hood:['RIDER 帽T・粉','冬季的長袖帽T，布料比較厚。正面是 X 裡的金魚；背面是粉色的 RIDER。'],
  buddha:['臥佛','側躺著、用手撐著頭的臥佛，正安靜地看著前面的電視。'],
  sidetable:['沙發邊桌','木頭桌面、白色細腳的邊桌，可以推到沙發旁邊。桌上放著一台平板。'],
  tv:['液晶電視','微縮的大電視。之後可以上傳影片，在這裡播放。'],
  tvstand:['電視櫃','淺色橡木電視櫃，兩側是橫條紋門板，中間是開放的兩層格子。'],
  speaker:['音響','一台黑色的直立式音響。'],
  console:['遊戲主機','躺在電視櫃中間格子裡的遊戲主機。'],
  gamepad:['搖桿','放在電視前面的遊戲搖桿，好像隨時有人要拿起來玩。'],
  minitable:['小桌','臥佛前的小點心桌，放著熱可可、布丁和一盒 Pocky。'],
  cocoa:['熱可可','一杯熱可可，杯子上有兩顆小愛心。'],
  pudding:['布丁','焦糖布丁，旁邊放著一支小湯匙。'],
  remote:['遙控器','電視遙控器，就放在熱可可旁邊，伸手就拿得到。'],
  pocky:['Pocky','一盒巧克力口味的 Pocky，放在點心桌上。'],
  door:['房門','這是進來的地方。現在先關著，門外的世界之後再開。'],
  plant:['窗台・繡球花','一朵粉藍色的繡球花，圓圓地開著。土是濕的，今天有人澆過水了。'],
  pothos:['窗台・黃金葛','垂下來的藤蔓快要碰到床了。它好像也想靠近一點看山。'],
  succulent:['窗台・多肉','一小株胖胖的多肉，不太需要照顧，只要有光就好。'],
  sillphoto:['窗台・相框','一張照片，用小小的木框裝著，立在窗台上，望著房間。'],
  curtain:['薄紗窗簾','白色的薄紗輕輕往兩邊收著，上面掛著一串串小燈珠。天黑以後燈珠會亮起來，像停在窗邊的星星。'],
  eastwindow:['山景窗','這扇窗只看得見山。起霧的時候，山會一層一層淡掉；靠近一點，可以聽見蟲鳴和鳥叫。往陽台那邊看，則是一整片海。'],
  dog1:['趴著睡的狗狗','下巴靠在前腳上，蓬蓬的尾巴尖是白的。睡得很沉。'],
  cat1:['打哈欠的橘貓','坐在電視旁，瞇著眼睛張大嘴巴，打了一個好大的哈欠。'],
  cat2:['翻肚的胖橘貓','側躺著露出粉嫩的肚子，臉枕在前腳上，睡得毫無防備。'],
  cat3:['蜷著睡的虎斑貓','縮成一團睡得正熟，臉埋在前腳邊，尾巴繞到身前。'],
  cat4:['窩在膝後的虎斑貓','彎著身子趴在佛陀膝後，兩隻前腳交疊伸在前面，閉著眼睛打盹。'],
  bed:['雙人床','白色和卡其色的寢具，曬過太陽的味道。'],
  sakura:['玻璃罩・微縮櫻花','小小的玻璃罩裡，一棵櫻花樹長在長滿青苔的石頭上，花瓣不停地飄落。樹旁的草地插著一把劍，劍上掛著葫蘆，紅色的飄帶在風裡輕輕擺動。'],
  hchair:['書桌椅','和書桌櫃同一套的小椅子，椅背上也有一朵小花。'],
  beanbag:['懶骨頭','軟綿綿的一團，坐下去整個人會陷進去。'],
  sofa:['環坐沙發','可以從任何一邊坐下。背靠著背，各自看向不同的方向。'],
  armchair:['單人沙發','一個人的位置，面向房間的中央。'],
  rug:['地毯','腳底下軟軟的，走過去會安靜一點。'],
  mugtable:['小圓桌','剛好放得下一杯茶的大小。'],
  pills_ask:['是否要服用？','羽毛膠囊：點蓋子取出一顆膠囊，膠囊飄到眼前時出現的問題（只用標題）。'],
  pills_more:['多食無益。','羽毛膠囊：這次造訪已經服用過，再點蓋子時出現的提醒（只用標題）。'],
  sweets:['點心碟','兩個瑪德蓮、兩個可麗露。配一杯茶剛剛好。'],
  mug:['馬克杯','還溫溫的。坐下來，慢慢喝。'],
  shelf:['書桌櫃','上面幾層收著房主的紀錄：夢境紀錄、覺察筆記、心情日記，點一本書打開來看。下面是一張小書桌。'],
  gacha_eye:['眼寶','扭蛋公仔。一顆眼球舉著一片比自己還大的隱形眼鏡。'],
  gacha_scale:['秤秤','扭蛋公仔。圍著捲尺、一手拿叉一手拿刀的體重計。'],
  gacha_bear:['泰迪熊','扭蛋公仔。舉著星星魔杖的毛氈小熊。'],
  gacha_monkey:['耳鼻猴','扭蛋公仔。戴著鼻子頭帶、披著藍色披風的大耳朵猴子。'],
  photobox:['攝影作品','一個牛皮紙盒，裡面隨意放著房主拍的照片。拿下來，點一張拿出來看看吧。'],
  gd_pc_newyear:['明信片・Medify 新年','為 Medify 設計的新年明信片。瑞雪留痕，步步生春。'],
  gd_pc_midautumn:['明信片・Medify 中秋','為 Medify 設計的中秋明信片。月滿安康。'],
  gd_pc_dragonboat:['明信片・Medify 端午','為 Medify 設計的端午明信片。端午安康。'],
  daylily:['人生解放學','為陪談師 Renee 做的品牌視覺與網站。主視覺是一朵萱草，萱草又叫忘憂草。'],
  gfolder:['平面設計文件夾','一個牛皮紙文件夾，裡面隨意夾著房主的平面設計：海報、主視覺、logo，還有一張春聯。拿下來翻開看看吧。'],
  gd_woodlife:['海報・木以載生','海報設計。'],gd_best:['海報・最佳狀態','海報設計。'],gd_lifenum:['海報・生命數字','海報設計。'],
  gd_sunrise:['海報・漫漫日出','海報設計。'],gd_time:['海報・時光','海報設計。'],gd_woodcraft:['海報・木職人','海報設計。'],
  gd_puppet:['主視覺・台北偶戲館','台北偶戲館的主視覺提案，折成兩折夾在文件夾裡，拿出來就攤開。'],
  gd_spring:['春聯','一隻蜷著身子的老虎，抱著一個「福」字。'],
  gd_cogs:['零件設計・齒盤蓋','當時幫朋友發想的齒盤蓋設計，兩張圖用迴紋針夾在一起。點一下翻到下一張。'],
  gd_logos:['logo 設計','Gotham、羅曼尼、人生解放學、日日花園、Medify 的 logo，用迴紋針夾成一疊。點一下翻到下一張。'],
  kcbox:['鑰匙圈盒','一個沒有蓋子的盒子，裡面放著三個房主設計的鑰匙圈。拿起來看看吧。'],
  kc_acrylic:['金魚安全帽壓克力鑰匙圈','三層壓克力疊成的安全帽。中間那層的金魚是活動的，搖一搖鑰匙圈，金魚就在安全帽裡晃來晃去。'],
  kc_strap:['金魚腦織帶鑰匙圈','雙面織帶，一面橘色、一面粉色。戴著安全帽的騎士，面罩裡是一條金魚。'],
  stickers:['貼紙','五張房主設計的貼紙，一張雷射、四張反光。拿起來會像扇子一樣展開，點一張就能抽出來看。'],
  sticker_A:['DON\'T TEST MY MEMORY','雷射貼紙。轉動的時候，顏色會跟著角度變成一道一道的彩虹。'],
  sticker_B:['GOLDFISH BRAIN','反光貼紙。「我可能會忘記路，但我永遠不會忘記騎車。」'],
  sticker_D:['安全帽裡的金魚','反光貼紙。'],
  sticker_E:['金魚腦・粉','反光貼紙，粉紅色的安全帽。'],
  sticker_F:['金魚腦・金','反光貼紙，金色的安全帽。'],
  kc_snake:['白蛇與黑蛇織帶鑰匙圈','雙面織帶，一面纏著白蛇，一面纏著黑蛇。'],
  swcab:['推薦書櫃','房主推薦的書。拿起一本，看看它在說什麼。上面有課程傳單和一本留言筆記本。'],
  brainhorn:['腦角獸','腦神經外科的吉祥物。頭上長著像神經元一樣的角，額頭上有一顆粉紅色的小腦袋，背上一排十字紋。'],
  memcab:['記憶收藏櫃','一格一格的空位，等著放進小東西。放進去的東西越多，櫃子的形狀也會跟著改變。'],
  btable:['白色小圓桌','兩杯夏日特調，一杯柚子氣泡，一杯百香果冰茶，冰塊還沒化。'],
  chair:['白色椅子','坐下來，看海。'],
  otable:['水滴茶几','像一片落葉般的水滴形木桌，三支細腳輕輕張開。桌上放著初心之火。'],
};
const TOVR={};   // owner's edits to object names, popup text and whether a popup opens at all (db doc room/texts)
const ovr=(k)=>TOVR[k]||{};
const popOff=(k)=>TOVR[k]&&TOVR[k].pop===false;
const DRINKS=['柚子氣泡：微苦的柚皮，和一點蜂蜜。喝一口，整個夏天都醒過來。','百香果冰茶：酸酸甜甜，杯底的果籽沉著，像還沒說出口的話。'];

/* ---------- modal ---------- */
const modal=$('#modal'),card=$('#modalCard');
function openModal(html,opt={}){card.classList.toggle('wide',!!opt.wide);card.classList.toggle('admin',!!opt.admin);card.classList.toggle('book',!!opt.book);card.innerHTML='<button class="x" type="button" aria-label="關閉" data-close>×</button>'+html;modal.hidden=false;modalOpen=true;
  if(locked)document.exitPointerLock();updateCursorUI();$('#hover').hidden=true;const f=card.querySelector('[data-focus]')||card.querySelector('.x');setTimeout(()=>f&&f.focus(),30);}
function closeModal(){if(exDucked){exDucked=false;const v=card.querySelector('#exView video');if(v)v.pause();applySound();}
  if(exVid){const s=shadowFor(exVid);shadowStop(s);if(s.out)s.out.disconnect();shadows.delete(exVid);exVid=null;}   // the room's sounds come back
  if(gbBookCloser){gbBookCloser=null;bkTeardown();if(bk.src&&bk.src.onClose){const f=bk.src.onClose;bk.src=null;f();}}modal.hidden=true;modalOpen=false;card.innerHTML='';card.classList.remove('book');updateCursorUI();canvas.focus();}
modal.addEventListener('click',e=>{if(e.target===modal||e.target===card&&card.classList.contains('book')||e.target.closest('[data-close]')){if(gbBookCloser)gbBookCloser();else closeModal();}});   // the notebook closes itself and is put down first
let toastT=0;function toast(s){const t=$('#toast');t.querySelector('span').textContent=s;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),3200);}
const simple=(eyebrow,title,body,note)=>`<div class="eyebrow">${eyebrow}</div><h2>${title}</h2><p>${body}</p>${note?`<div class="note">${note}</div>`:''}`;

function interact(a){if(inSpace){const S=window[spaceKey];if(a&&S&&S.act&&!spaceBusy)S.act(a);return;}
  if(!a)return;startAudio();
  switch(a.type){
    case 'glassdoor':doorTarget=doorTarget?0:1;toast(doorTarget?'落地窗推開了，海的聲音靠近一些':'落地窗關上了');return;
    case 'lamp':S.lamp=!lampOn;save();toast(S.lamp?'落地燈亮了':'落地燈關了');return;
    case 'dlamp':S.dlamp=!dlampOn;save();toast(S.dlamp?'檯燈亮了':'檯燈關了');return;
    case 'moonlamp':S.moonlamp=!moonLampOn;save();toast(S.moonlamp?'月球燈亮了':'月球燈關了');return;
    case 'blamp':S.blamp=!blampOn;save();toast(S.blamp?'床頭燈亮了':'床頭燈關了');return;
    case 'journal':return openJournal(a.cat);
    case 'dreambook':return openDream(a.idx);
    case 'moodbook':if(popOff('moodbook'))return;return openMood();
    case 'rec':{const r=RECS[a.idx];return openModal(simple('推薦書',`《${esc(r.t)}》`,`<b>${esc(r.a)}</b><br>${esc(r.b)}`,'範例書單與簡介。之後在房主設定裡上傳你真正想推薦的書。'));}
    case 'tablet':return openTablet();
    case 'chair':return sitDown(a);
    case 'sunlamp':SL.on=!SL.on;toast(SL.on?'夕陽燈亮了。轉動背後的旋鈕可以調整燈泡高度':'夕陽燈關了');return;
    case 'sunknob':grabSunKnob(!SL.grab);return;
    case 'bed':return lieDown();
    case 'exhibit':if(exState[a.id]&&exState[a.id].popup===false)return;return openExhibit(a.id);

    case 'sofa':return sitSofa();
    case 'beanbag':return sitBean();
    case 'hchair':return sitHChair();
    case 'armchair':return sitArmchair();
    case 'rlamp':{const on=RL.on===null?lampOn:RL.on;RL.on=!on;toast(RL.on?'打開銅色立燈':'關掉銅色立燈');return;}
    case 'flyer':{const v=ovr('flyer');if(popOff('flyer'))return;return openModal(simple('課程傳單',esc(v.t||'覺察書寫小組'),esc(v.b||'八週，每週一次。一起練習把心裡的話寫下來，讓寫字變成照顧自己的方式。')));}
    case 'guestbook':if(popOff('guestbook'))return;return openGuestbook();
    case 'fire':if(popOff('fire'))return;return openFire();
    case 'drink':{const k='drink:'+a.idx,v=ovr(k);if(popOff(k))return;return openModal(simple('陽台・白色小圓桌',esc(v.t||a.label),esc(v.b||DRINKS[a.idx])));}
    case 'cabdoor':doorsOpen=!doorsOpen;toast(doorsOpen?'櫃門打開了，裡面疊著車隊的團服':'櫃門關上了');return;
    case 'work':return inspOpen(a.id);
    case 'pod':return openModal(simple('記憶收藏櫃',`第 ${a.idx+1} 格`,`這一格還空著，等一件小東西住進來。<br>整座櫃子目前有 ${PODS.length} 格。`,'之後新增物件時，櫃子會依照物件的數量與大小重新長出形狀。'));
    default:{const t=TEXT[a.type];if(!t||popOff(a.type))return;const v=ovr(a.type);openModal(simple('內在房間',esc(v.t||t[0]),esc(v.b||t[1]).replace(/\n/g,'<br>')));}
  }
}
function openJournal(cat){
  const keys=['mood','aware','dream'];let cur=cat;
  const render=()=>{const J=JOURNALS[cur];
    openModal(`<div class="eyebrow">書櫃</div><h2>${J.title}</h2>
    <div class="tabs" role="group">${keys.map(k=>`<button class="btn small" type="button" data-cat="${k}" aria-pressed="${k===cur}">${JOURNALS[k].title}</button>`).join('')}</div>
    <div class="entries">${J.entries.map(e=>`<div class="entry"><div class="d">${e.d}</div><div class="t">${esc(e.t)}</div><div class="b">${esc(e.b)}</div></div>`).join('')}</div>
    <div class="note">目前是範例內容。之後會從 Notion 的「${J.src.split('・')[1]}」資料庫同步，新寫的紀錄會自動成為書架上的書。</div>`);
    card.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{cur=b.dataset.cat;render();});};
  render();
}
/* ---------- guestbook: comments live in Notion behind the Worker. Anyone can read; writing needs a Google sign-in, and a new comment waits for the owner's review before it is shown.
   Visitors can delete their own comments any time and edit them within 7 days; an edited comment waits for the owner's review,
   and only its author sees it meanwhile. A whisper (悄悄話) is never public: only its author and the owner see it. Only the nickname the visitor types is shown, never the Google name or picture. ---------- */
const GB_CFG=window.ROOM_CONFIG||{};
const GB_API=String(GB_CFG.workerUrl||'').replace(/\/+$/,'');
realWxFetch();setInterval(realWxFetch,10*60e3);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&(!REALWX.d||Date.now()-REALWX.d.at>10*60e3))realWxFetch();});   // Taipei's real weather, every ten minutes while the page is open
const GB_TOKEN='innerroom.gb.idtoken';
try{localStorage.removeItem('innerroom.gb.mine');}catch(e){}   // left over from when anonymous comments were allowed
const gb={list:null,at:0,loading:null,token:null,gsi:null,openedAt:0,mine:null,mineFor:null,editing:null};
// in-app browsers where Google refuses to sign in
const gbInApp=(()=>{const u=navigator.userAgent||'';
  if(/\bLine\//i.test(u))return 'LINE';if(/Instagram/i.test(u))return 'Instagram';if(/FBAN|FBAV|FB_IAB|FBIOS|FB4A|Messenger/i.test(u))return 'Facebook';
  if(/Barcelona/i.test(u))return 'Threads';if(/MicroMessenger/i.test(u))return '微信';if(/musical_ly|BytedanceWebview|TikTok/i.test(u))return 'TikTok';return null;})();
const gbJwt=t=>{try{const b=t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(decodeURIComponent(escape(atob(b+'='.repeat((4-b.length%4)%4)))));}catch(e){return null;}};
const gbValid=t=>{const p=t&&gbJwt(t);return !!(p&&p.exp*1000>Date.now()+60000);};
try{const t=sessionStorage.getItem(GB_TOKEN);if(gbValid(t))gb.token=t;}catch(e){}
const gbSignedIn=()=>gbValid(gb.token);
function gbSignOut(){gb.token=null;gb.mine=null;gb.mineFor=null;gb.editing=null;try{sessionStorage.removeItem(GB_TOKEN);}catch(e){}try{google.accounts.id.disableAutoSelect();}catch(e){}}
const gbDate=iso=>{const d=new Date(iso);if(isNaN(d))return '';const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);return p.replace(/-/g,'.');};
async function gbPost(path,body,method){
  const r=await fetch(GB_API+path,{method:method||'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  let d=null;try{d=await r.json();}catch(_){}
  if(!r.ok){const code=d&&d.error;if(code==='invalid_token'||code==='expired'||code==='login_required')gbSignOut();throw {code:code||'network'};}
  return d||{};}
function gbLoad(force){
  if(!GB_API)return Promise.resolve(null);
  if(!force&&gb.list&&Date.now()-gb.at<60000)return Promise.resolve(gb.list);
  if(gb.loading)return gb.loading;
  gb.loading=fetch(GB_API+'/api/comments').then(r=>r.ok?r.json():Promise.reject(r.status)).then(d=>{gb.list=Array.isArray(d.comments)?d.comments:[];gb.at=Date.now();return gb.list;})
    .finally(()=>{gb.loading=null;});
  return gb.loading;}
// this visitor's own comments (public, under review, or hidden by the owner), fetched once per sign-in
function gbLoadMine(force){
  if(!gbSignedIn())return Promise.resolve(null);
  if(!force&&gb.mine&&gb.mineFor===gb.token)return Promise.resolve(gb.mine);
  const tok=gb.token;
  return gbPost('/api/comments/mine',{credential:tok}).then(d=>{if(gb.token!==tok)return null;gb.mine=Array.isArray(d.comments)?d.comments:[];gb.mineFor=tok;return gb.mine;});}
function gbLoadGsi(){
  if(gb.gsi)return gb.gsi;
  gb.gsi=new Promise((res,rej)=>{if(window.google&&google.accounts&&google.accounts.id){res();return;}
    const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=()=>res();s.onerror=()=>{gb.gsi=null;rej();};document.head.appendChild(s);})
    .then(()=>{google.accounts.id.initialize({client_id:GB_CFG.googleClientId,callback:r=>{if(!r||!r.credential)return;gb.token=r.credential;gb.mine=null;try{sessionStorage.setItem(GB_TOKEN,r.credential);}catch(e){}
      toast('已用 Google 登入：筆記本上只會顯示你填的暱稱');if(card.querySelector('#bk'))gbRefresh();},ux_mode:'popup'});});
  return gb.gsi;}
const gbErr=c=>({rate_limited:'動作得有點快，休息一下再試吧。',blocked:'這個 Google 帳號目前不能留言。',content_too_long:'內容太長了，請在 500 字以內。',content_empty:'還沒有寫內容喔。',
  nickname_too_long:'暱稱太長了，請在 20 字以內。',too_many_links:'留言裡的連結太多了。',too_fast:'寫得太快了，再看一眼再送出吧。',invalid_token:'Google 登入已失效，請重新登入。',expired:'Google 登入已過期，請重新登入。',
  login_required:'請先用 Google 登入。',not_yours:'這不是你的留言。',edit_window_closed:'這則留言已經超過 7 天，不能再編輯了，但還可以刪除。',not_found:'找不到這則留言，可能已經被刪除。',
  network:'連不上留言本，請檢查網路後再試一次。'}[c]||'沒有成功，請稍後再試一次。');
// what this visitor sees: the public comments, plus their own that are under review or hidden, newest first
// what this visitor sees: the public comments, plus their own that are under review, hidden or whispered — oldest first, as in a notebook
function gbEntries(){
  const mine=new Map((gb.mine||[]).map(c=>[c.id,c]));
  const out=(gb.list||[]).map(c=>mine.get(c.id)?Object.assign({},c,mine.get(c.id),{own:true}):c);
  const shown=new Set(out.map(c=>c.id));
  (gb.mine||[]).forEach(c=>{if(!shown.has(c.id)&&c.status!=='public')out.push(Object.assign({},c,{own:true}));});
  return out.sort((a,z)=>String(a.createdAt).localeCompare(String(z.createdAt)));}

/* ---------- the guestbook as a hardbound notebook: it is picked up, the cover swings open on the newest pages,
   and its leaves turn one by one. Each comment takes at least half a page; a long one takes a whole page.
   After the last comment comes a blank page to write on. ---------- */
const bk={src:null,el:null,pages:[],slots:[],view:0,single:false,pw:0,ph:0,busy:false,closing:false,keyH:null,resizeH:null,loading:true,error:false};
let gbBookCloser=null;
const BK_STATUS={reviewing:'審核中（只有你看得到）',hidden:'未公開（只有你看得到）',whisper:'悄悄話（只有你和房主看得到）'};
function bkEntryHTML(c,size){
  const st=c.own&&BK_STATUS[c.status]?`<span class="bk-st">${BK_STATUS[c.status]}</span>`:'';
  const meta=`<div class="bk-meta">${esc(gbDate(c.createdAt))}・${esc(c.nickname||'匿名')}${c.editedAt?'・已編輯':''}${c.own?'・你的留言':''}</div>${st}`;
  if(c.own&&gb.editing===c.id)return `<div class="bk-entry ${size} editing" data-id="${esc(c.id)}">${meta}
    <textarea class="bk-edit" maxlength="500" aria-label="修改留言內容">${esc(c.content)}</textarea>
    <label class="bk-check"><input type="checkbox" class="bk-edit-whisper" ${c.whisper?'checked':''}> 悄悄話（只給房主看）</label>
    <div class="bk-acts"><button class="bk-btn ink" type="button" data-act="save">送出修改</button><button class="bk-btn" type="button" data-act="cancel">取消</button></div>
    <div class="bk-note">${c.whisper?'悄悄話改完直接生效；取消勾選的話，要等房主看過才會公開。':'改完會先隱藏，房主看過後才公開。'}</div></div>`;
  const acts=c.own?`<div class="bk-acts">${c.editable?'<button class="bk-btn" type="button" data-act="edit">編輯</button>':''}<button class="bk-btn" type="button" data-act="del">刪除</button></div>`:'';
  return `<div class="bk-entry ${size}${c.own&&c.status!=='public'?' private':''}" data-id="${esc(c.id)}">${meta}<div class="bk-text">${esc(c.content)}</div>${acts}</div>`;}
// lay the comments out on pages: measure each one at the real page size; half a page at least, a whole page if it needs it
function bkPaginate(){
  if(bk.src){bk.src.paginate();return;}
  const ms=document.createElement('div');ms.className='bk-page bk-measure';ms.style.width=bk.pw+'px';ms.style.height=bk.ph+'px';document.body.appendChild(ms);
  const inner=document.createElement('div');inner.className='bk-inner';ms.appendChild(inner);
  const full=inner.clientHeight,half=(full-14)/2;
  const pages=[];let cur=null;
  for(const c of gbEntries()){
    inner.innerHTML=bkEntryHTML(c,'natural');const hgt=inner.firstElementChild.offsetHeight;   // its natural height, text unclipped
    let size=hgt<=half+1?'half':hgt<=full+1?'full':'full dense';   // a pixel's grace for rounding
    if(size==='half'&&cur&&cur.items.length===1&&cur.sizes[0]==='half'){cur.items.push(c);cur.sizes.push('half');continue;}
    cur={type:'entries',items:[c],sizes:[size]};pages.push(cur);if(size!=='half')cur=null;}
  ms.remove();
  pages.push({type:'write'});
  bk.pages=pages;
  bk.slots=bk.single?pages.slice():[{type:'inside'}].concat(pages);}
function bkPageNum(p){const i=bk.pages.indexOf(p);return i>=0?i+1:0;}
function bkPageHTML(p){
  if(!p)return '<div class="bk-inner"></div>';
  if(p.type==='inside'&&bk.src)return bk.src.plate();
  if(p.type==='jpage')return `<div class="bk-inner bk-j">${p.html}</div>${bkPageNum(p)?`<div class="bk-num">${bkPageNum(p)}</div>`:''}`;
  if(p.type==='loading'&&bk.src)return `<div class="bk-inner"><p class="bk-quiet">${bk.error?'現在讀不到內容，請稍後再來看看。<br><button class="bk-btn" type="button" data-act="retry">再試一次</button>':'翻開中…'}</p></div>`;
  if(p.type==='inside')return `<div class="bk-inner bk-plate"><div class="bk-plate-box"><div class="bk-plate-t">內在房間</div><div class="bk-plate-s">留言筆記本</div><div class="bk-plate-n">給每一位來過這裡的人。<br>往後翻，可以讀到大家留下的話；<br>最後的空白頁，留給你。</div></div></div>`;
  const num=bkPageNum(p),foot=num?`<div class="bk-num">${num}</div>`:'';
  if(p.type==='loading')return `<div class="bk-inner"><p class="bk-quiet">${bk.error?'現在讀不到留言，請稍後再來看看。<br><button class="bk-btn" type="button" data-act="retry">再試一次</button>':'翻開筆記本中…'}</p></div>`;
  if(p.type==='entries')return `<div class="bk-inner">${p.items.map((c,i)=>bkEntryHTML(c,p.sizes[i])).join('')}</div>${foot}`;
  // the blank page: sign in, or write
  if(!GB_API)return `<div class="bk-inner"><p class="bk-quiet">留言本還在準備中，很快就能在這裡留言。</p></div>${foot}`;
  const signed=gbSignedIn();
  let body;
  if(signed)body=`<div class="bk-write-h">寫下你的話</div>
    <form class="bk-form" id="gbf" novalidate>
      <input id="gbName" maxlength="20" placeholder="你的暱稱（可不填）" autocomplete="nickname" aria-label="暱稱">
      <textarea id="gbText" maxlength="500" placeholder="想對這個房間說什麼？" aria-label="留言內容"></textarea>
      <input class="gb-hp" id="gbHp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <label class="bk-check"><input type="checkbox" id="gbWhisper"> 悄悄話：只給房主看</label>
      <div class="bk-acts"><button class="bk-btn ink" type="submit" id="gbSubmit">留下這句話</button><span class="bk-count" id="gbCount">0 / 500</span></div>
    </form>
    <div class="bk-note">留言會先由房主看過，再出現在筆記本上。筆記本上只會出現你填的暱稱，不會顯示 Google 名字和大頭貼。<button class="bk-link" type="button" data-act="logout">登出</button>・<a href="privacy.html" target="_blank" rel="noopener">隱私權說明</a></div>`;
  else if(gbInApp){const ext=gbInApp==='LINE'?location.href.replace(/#.*$/,'')+(location.search?'&':'?')+'openExternalBrowser=1':null;
    body=`<div class="bk-write-h">想留言嗎？</div><p class="bk-p">留言需要用 Google 登入，但你正在 ${esc(gbInApp)} 的內建瀏覽器裡，Google 不允許在這裡登入。請改用 Safari 或 Chrome 打開這個房間。</p>
      <div class="bk-acts">${ext?`<a class="bk-btn ink" href="${esc(ext)}">用瀏覽器開啟</a>`:''}<button class="bk-btn" type="button" data-act="copy">複製連結</button><span class="bk-count" id="gbCopied"></span></div>`;}
  else body=`<div class="bk-write-h">這一頁留給你</div><p class="bk-p">用 Google 登入後，就能在這裡寫下你的話。筆記本上只會顯示你自己填的暱稱。</p><div id="gbBtn" class="bk-gbtn"></div>
    <div class="bk-note"><a href="privacy.html" target="_blank" rel="noopener">隱私權說明</a></div>`;
  return `<div class="bk-inner bk-write">${body}<div class="gb-msg" id="gbMsg" role="status"></div></div>${foot}`;}
// sizes: a two-page spread on wide screens, one page at a time on phones
function bkMeasure(){
  bk.single=innerWidth<760;
  const W=Math.min(innerWidth*.94,1040),H=Math.min(innerHeight*.84,700),ar=.72;
  let pw=bk.single?Math.min(W,H*ar):Math.min(W/2,H*ar);bk.pw=Math.floor(pw);bk.ph=Math.floor(pw/ar);
  bk.el.style.setProperty('--pw',bk.pw+'px');bk.el.style.setProperty('--ph',bk.ph+'px');bk.el.classList.toggle('single',bk.single);}
function bkPair(v){return bk.single?[null,bk.slots[v]]:[bk.slots[2*v],bk.slots[2*v+1]];}
function bkViews(){return bk.single?bk.slots.length:Math.ceil(bk.slots.length/2);}
function bkRender(){
  const [l,r]=bkPair(bk.view),L=bk.el.querySelector('#bkL'),R=bk.el.querySelector('#bkR');
  L.innerHTML=bkPageHTML(l);R.innerHTML=bkPageHTML(r);
  L.classList.toggle('blank',!l);R.classList.toggle('blank',!r);
  bk.el.querySelector('#bkPrev').disabled=bk.view<=0;bk.el.querySelector('#bkNext').disabled=bk.view>=bkViews()-1;
  bkPgSync();bkWire();}
// the page box under a journal: 「第 n / 總頁數 頁」, n can be typed in. The page you are on is remembered for each book,
// so a book closed by accident (a click outside it) opens again where you left off.
const BK_LAST='innerroom.bk.last';
function bkCurPage(){const [l,r]=bkPair(bk.view),ns=[l,r].map(p=>p?bk.pages.indexOf(p)+1:0).filter(n=>n>0);   // on a two-page spread: the page you typed, if it is one of the two, else the left one
  return ns.includes(bk.want)?bk.want:(ns[0]||0);}
function bkPgSync(){const pg=bk.el&&bk.el.querySelector('#bkPg');if(!pg)return;
  const real=!bk.loading&&bk.pages.length&&bk.pages[0].type!=='loading',n=real?bkCurPage():0;
  const inp=pg.querySelector('#bkPgI');if(document.activeElement!==inp)inp.value=n||'';inp.max=real?bk.pages.length:1;inp.disabled=!real;
  pg.querySelector('#bkPgN').textContent=real?bk.pages.length:'–';
  if(real&&n&&bk.src){try{const m=JSON.parse(localStorage.getItem(BK_LAST)||'{}');m[bk.src.label]=n;localStorage.setItem(BK_LAST,JSON.stringify(m));}catch(e){}}}
function bkViewOfPage(n){const i=bk.slots.indexOf(bk.pages[n-1]);return i<0?0:(bk.single?i:Math.floor(i/2));}
function bkGoPage(n){if(bk.busy||bk.loading)return;bk.want=n;bk.view=Math.max(0,Math.min(bkViewOfPage(n),bkViews()-1));bkRender();}
function bkSavedPage(){if(!bk.src)return 0;try{const n=+(JSON.parse(localStorage.getItem(BK_LAST)||'{}')[bk.src.label]||0);return n>=1&&n<=bk.pages.length?n:0;}catch(e){return 0;}}
// open on the newest comments (the blank page is one turn further on, or right beside them)
function bkTargetView(){
  if(bk.src){const n=bkSavedPage();if(n){bk.want=n;return bkViewOfPage(n);}const i=bk.src.target();return bk.single?i:Math.floor(i/2);}   // a journal reopens on the page you were reading
  let last=-1;bk.slots.forEach((p,i)=>{if(p&&p.type==='entries')last=i;});
  const i=last>=0?last:bk.slots.findIndex(p=>p&&p.type==='write');
  return bk.single?i:Math.floor(i/2);}
function bkGoWrite(){const i=bk.slots.findIndex(p=>p&&p.type==='write');return bk.single?i:Math.floor(i/2);}
function bkRebuild(view){if(bk.loading)return;bkPaginate();bk.view=Math.max(0,Math.min(view===undefined?bkTargetView():view,bkViews()-1));bkRender();}
// turn a leaf like soft paper: the page is cut into thin vertical strips laid edge to edge. Each strip is placed directly
// (not nested inside the one before, which some browsers flatten), so the sheet can bend smoothly all the way over.
const BK_STRIPS=MOBILE?14:30;   // phones: fewer strips (each is its own layer holding a copy of the page)
function bkBuildLeaf(dir,frontHTML,backHTML,frontCls,backCls){
  const N=BK_STRIPS,pw=bk.pw,ph=bk.ph,w=pw/N,box=document.createElement('div');
  box.className='bk-soft';box.style.left=(dir>0&&!bk.single?pw:0)+'px';
  const strips=[];
  for(let i=0;i<N;i++){const st=document.createElement('div');st.className='bk-strip';
    st.style.width=(w+.8)+'px';st.style.height=ph+'px';st.style.transformOrigin=dir>0?'0 50%':'100% 50%';   // a hair of overlap: no seam between strips
    const fx=dir>0?i*w:pw-(i+1)*w,bx=dir>0?pw-(i+1)*w:i*w;
    st.innerHTML=`<div class="bk-sface"><div class="bk-page ${frontCls}" style="left:${-fx}px">${frontHTML}</div><i class="bk-shade"></i></div>`+
      `<div class="bk-sface bk-sback"><div class="bk-page ${backCls}" style="left:${-bx}px">${backHTML}</div><i class="bk-shade"></i></div>`;
    box.appendChild(st);strips.push(st);}
  bk.el.querySelector('.bk-book').appendChild(box);
  return {box,strips,dir,w};}
// the sheet part-way through a turn (tt 0→1)
function bkPose(leaf,tt){const {strips,dir,w}=leaf,N=strips.length,pw=bk.pw,total=Math.PI*tt;
  // the whole sheet swings round the spine by `total`; on top of that it bends: the further from the spine, the more the strip
  // is ahead (first half: the corner is lifted first) or behind (second half: the edge trails as it lands). Flat at start, middle and end.
  const B=.95*Math.sin(2*Math.PI*tt);
  let hx=dir>0?0:pw,hz=0;const ang=[],sh=[];
  for(let i=0;i<N;i++){const x=(i+.5)/N,a=Math.min(Math.PI,Math.max(0,total+B*Math.pow(x,1.5)));ang.push(a);const f=Math.cos(a);sh.push(.36*(1-Math.abs(f))+(f<0?.05:0));}
  strips.forEach((st,i)=>{const a=ang[i],deg=a*180/Math.PI;
    st.style.transform=dir>0?`translate3d(${hx.toFixed(2)}px,0,${hz.toFixed(2)}px) rotateY(${(-deg).toFixed(3)}deg)`
                            :`translate3d(${(hx-w).toFixed(2)}px,0,${hz.toFixed(2)}px) rotateY(${deg.toFixed(3)}deg)`;
    hx+=(dir>0?1:-1)*w*Math.cos(a);hz+=w*Math.sin(a);   // the next strip hinges on this one's far edge
    const sa=(sh[Math.max(0,i-1)]+sh[i])/2,sb=(sh[i]+sh[Math.min(N-1,i+1)])/2;   // shade blends into the neighbours: no visible facets
    st.style.setProperty('--sa',sa.toFixed(3));st.style.setProperty('--sb',sb.toFixed(3));});}
function bkFlip(dir){
  if(bk.busy||bk.loading)return;const to=bk.view+dir;if(to<0||to>=bkViews())return;
  bk.busy=true;gb.editing=null;
  const [l0,r0]=bkPair(bk.view),[l1,r1]=bkPair(to);
  const L=bk.el.querySelector('#bkL'),R=bk.el.querySelector('#bkR');
  let leaf,reverse=false;
  if(bk.single){   // one page at a time: forward, the page lifts off to the left; back, the previous page comes back over it
    if(dir>0){leaf=bkBuildLeaf(1,bkPageHTML(r0),'<div class="bk-inner"></div>','bk-right','bk-left');R.innerHTML=bkPageHTML(r1);}
    else{leaf=bkBuildLeaf(1,bkPageHTML(r1),'<div class="bk-inner"></div>','bk-right','bk-left');reverse=true;}}
  else if(dir>0){leaf=bkBuildLeaf(1,bkPageHTML(r0),bkPageHTML(l1),'bk-right','bk-left');R.innerHTML=bkPageHTML(r1);R.classList.toggle('blank',!r1);}
  else{leaf=bkBuildLeaf(-1,bkPageHTML(l0),bkPageHTML(r1),'bk-left','bk-right');L.innerHTML=bkPageHTML(l1);L.classList.toggle('blank',!l1);}
  const dur=bk.reduced?10:1100,t0=performance.now();
  bkPose(leaf,reverse?1:0);
  const step=now=>{const t=Math.min(1,(now-t0)/dur),e=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;bkPose(leaf,reverse?1-e:e);
    if(t<1){requestAnimationFrame(step);return;}
    requestAnimationFrame(()=>{leaf.box.remove();bk.view=to;bkRender();bk.busy=false;});};   // let the last, fully settled pose be drawn before swapping in the new pages
  requestAnimationFrame(step);}
// pick the book up and open it / close it and put it down
function bkOpenAnim(){if(bk.src&&bk.src.from&&!bk.reduced){bkOpenFrom(bk.src.from);return;}requestAnimationFrame(()=>{bk.el.classList.add('lifted');setTimeout(()=>{if(bk.closing)return;bk.el.classList.add('open');setTimeout(()=>{if(!bk.closing)bk.el.classList.add('opened');},850);},560);});}   // the words on the pages appear only once the cover has fully swung open
// a book carried down from the shelf: the on-screen cover takes over at the very spot and size the 3D board reached, then grows to reading size and opens
function bkOpenFrom(S){const book=bk.el.querySelector('.bk-book'),cov=bk.el.querySelector('.bk-cover');
  const pw=bk.pw,endT=bk.single?'translateX(0px)':`translateX(${-pw/2}px)`;
  book.style.transition='none';book.style.transformOrigin=`${(bk.single?0:pw)+(pw+7)/2}px ${bk.ph/2}px`;book.style.opacity='1';book.style.transform=endT;
  const F=cov.getBoundingClientRect();
  book.style.transform=`translate(${S.x-(F.left+F.width/2)}px,${S.y-(F.top+F.height/2)}px) ${endT} scale(${S.w/F.width},${S.h/F.height})`;
  void book.offsetWidth;bk.el.classList.add('lifted');
  requestAnimationFrame(()=>{book.style.transition='transform .6s cubic-bezier(.25,.1,.25,1)';book.style.transform=endT;
    setTimeout(()=>{book.style.transition=book.style.transform=book.style.transformOrigin=book.style.opacity='';if(bk.closing)return;
      bk.el.classList.add('open');setTimeout(()=>{if(!bk.closing)bk.el.classList.add('opened');},850);},640);});}
// a journal picture, enlarged
let jrLB=null;
function jrZoom(img){if(jrLB)return;const cap=img.closest('figure').querySelector('figcaption');
  jrLB=document.createElement('div');jrLB.className='jr-lb';jrLB.setAttribute('role','dialog');jrLB.setAttribute('aria-label','放大的圖片');
  jrLB.innerHTML=`<button class="x" type="button" aria-label="關閉">×</button><img src="${esc(img.currentSrc||img.src)}" alt="${esc(img.alt)}">${cap?`<figcaption>${esc(cap.textContent)}</figcaption>`:''}`;
  jrLB.addEventListener('click',e=>{e.stopPropagation();jrUnzoom();});
  document.body.appendChild(jrLB);requestAnimationFrame(()=>jrLB&&jrLB.classList.add('on'));jrLB.querySelector('.x').focus();}
function jrUnzoom(){if(!jrLB)return;const el=jrLB;jrLB=null;el.classList.remove('on');setTimeout(()=>el.remove(),260);}
function bkClose(){
  if(bk.closing)return;bk.closing=true;gb.editing=null;
  bk.el.classList.remove('opened');setTimeout(()=>bk.el.classList.remove('open'),180);
  const src=bk.src;
  setTimeout(()=>{bk.el.classList.remove('lifted');setTimeout(()=>{gbBookCloser=null;bkTeardown();closeModal();if(src&&src.onClose)src.onClose();},420);},640);}
function bkTeardown(){jrUnzoom();if(bk.keyH)removeEventListener('keydown',bk.keyH,true);if(bk.resizeH)removeEventListener('resize',bk.resizeH);bk.keyH=bk.resizeH=null;}
// wire up whatever is on the open pages: the form, sign-in button, edit and delete
function bkWire(){
  const form=bk.el.querySelector('#gbf');
  if(form){const txt=form.querySelector('#gbText'),cnt=form.querySelector('#gbCount'),sub=form.querySelector('#gbSubmit'),msg=bk.el.querySelector('#gbMsg');
    txt.oninput=()=>{cnt.textContent=[...txt.value].length+' / 500';};
    form.onsubmit=async e=>{e.preventDefault();msg.textContent='';
      const content=txt.value.trim(),nickname=form.querySelector('#gbName').value.trim(),whisper=form.querySelector('#gbWhisper').checked;
      if(!content){msg.textContent=gbErr('content_empty');txt.focus();return;}
      if(!gbSignedIn()){gbSignOut();bkRebuild(bkGoWrite());return;}
      sub.disabled=true;sub.textContent='送出中…';
      try{const d=await gbPost('/api/comments',{nickname,content,whisper,credential:gb.token,elapsed:Date.now()-gb.openedAt,website:form.querySelector('#gbHp').value});
        if(d.comment){if(d.public)gb.list=[d.comment].concat((gb.list||[]).filter(c=>c.id!==d.comment.id));gb.mine=[d.comment].concat((gb.mine||[]).filter(c=>c.id!==d.comment.id));}
        toast(whisper?'悄悄話已寫進筆記本，只有房主看得到':'留言已送出，房主看過後就會出現在筆記本裡');bkRebuild();}
      catch(err){msg.textContent=gbErr(err&&err.code);sub.disabled=false;sub.textContent='留下這句話';if(!gbSignedIn())bkRebuild(bkGoWrite());}};}
  const gbtn=bk.el.querySelector('#gbBtn');
  if(gbtn&&GB_CFG.googleClientId)gbLoadGsi().then(()=>{if(gbtn.isConnected)google.accounts.id.renderButton(gbtn,{theme:'outline',size:'medium',shape:'pill',text:'signin_with',locale:'zh-TW'});})
    .catch(()=>{gbtn.textContent='Google 登入暫時無法載入，請稍後再試。';});}
async function bkAction(b){
  const act=b.dataset.act,row=b.closest('[data-id]'),id=row&&row.dataset.id,msg=bk.el.querySelector('#gbMsg');
  const say=t=>{if(msg)msg.textContent=t;else toast(t);};
  if(act==='retry'){bk.error=false;bkLoad();return;}
  if(act==='logout'){gbSignOut();bkRebuild(bkGoWrite());return;}
  if(act==='copy'){const url=location.href.replace(/#.*$/,'');let ok=false;try{await navigator.clipboard.writeText(url);ok=true;}catch(e){}
    const c=bk.el.querySelector('#gbCopied');if(c)c.textContent=ok?'已複製':'請長按網址列複製';return;}
  if(!id)return;
  if(act==='edit'){gb.editing=id;bkRebuild(bk.view);const t=bk.el.querySelector('.bk-edit');if(t){t.focus();t.setSelectionRange(t.value.length,t.value.length);}return;}
  if(act==='cancel'){gb.editing=null;bkRebuild(bk.view);return;}
  if(!gbSignedIn()){gbSignOut();toast(gbErr('expired'));bkRebuild(bk.view);return;}
  if(act==='del'&&!b.dataset.armed){b.dataset.armed='1';b.textContent='再按一次確認刪除';return;}
  b.disabled=true;
  try{
    if(act==='save'){const content=row.querySelector('.bk-edit').value.trim();if(!content){toast(gbErr('content_empty'));b.disabled=false;return;}
      const whisper=row.querySelector('.bk-edit-whisper').checked;
      const d=await gbPost('/api/comments/'+encodeURIComponent(id),{credential:gb.token,content,whisper},'PATCH');
      gb.editing=null;gb.list=(gb.list||[]).filter(c=>c.id!==id);gb.mine=(gb.mine||[]).map(c=>c.id===id?d.comment:c);
      toast(whisper?'悄悄話已修改，只有房主看得到':'已送出修改，房主看過後會重新公開');}
    else if(act==='del'){await gbPost('/api/comments/'+encodeURIComponent(id)+'/delete',{credential:gb.token});
      gb.list=(gb.list||[]).filter(c=>c.id!==id);gb.mine=(gb.mine||[]).filter(c=>c.id!==id);toast('留言已刪除');}
    bkRebuild(bk.view);}
  catch(err){toast(gbErr(err&&err.code));b.disabled=false;if(!gbSignedIn())bkRebuild(bk.view);}}
function bkLoad(){
  bk.loading=true;bk.pages=[{type:'loading'}];bk.slots=bk.single?bk.pages.slice():[{type:'inside'},bk.pages[0]];bk.view=0;bkRender();
  if(bk.src){bk.src.load().then(()=>{bk.loading=false;bkRebuild();},()=>{bk.error=true;bkRender();});return;}
  if(!GB_API){gb.list=[];bk.loading=false;bkRebuild();return;}
  gbLoad(false).then(()=>gbSignedIn()?gbLoadMine().catch(()=>null):null).then(()=>{bk.loading=false;bkRebuild();},()=>{bk.error=true;bkRender();});}
function gbRefresh(){if(bk.el&&bk.el.isConnected){gb.mine=null;const go=()=>{bk.loading=false;bkRebuild(bkGoWrite());};gbSignedIn()?gbLoadMine().then(go,go):go();}}
function openGuestbook(){openBookUI(null);}
// open a book: the guestbook (src null), or a read-only one — a dream book or the mood notebook (src: {label, cover, plate, load, paginate, target, onClose})
function openBookUI(src){
  bk.src=src;gb.openedAt=Date.now();gb.editing=null;bk.closing=false;bk.busy=false;bk.error=false;
  openModal(`<div class="bk${src?' journal':''}" id="bk" role="dialog" aria-label="${esc(src?src.label:'留言筆記本')}">
     <div class="bk-book">
       <div class="bk-page bk-left" id="bkL"></div><div class="bk-page bk-right" id="bkR"></div>
       <div class="bk-cover"><div class="bk-face bk-cover-front" aria-label="${esc(src?src.label:'留言筆記本・內在房間')}"></div><div class="bk-face bk-cover-back"></div></div>
     </div>
     <button class="bk-nav" id="bkPrev" type="button" aria-label="往前翻">‹</button><button class="bk-nav next" id="bkNext" type="button" aria-label="往後翻">›</button>
     <div class="bk-hint">← → 或點兩側翻頁</div>
     ${src?'<form class="bk-pg" id="bkPg" novalidate><label for="bkPgI">第</label><input type="number" id="bkPgI" inputmode="numeric" min="1" step="1" aria-label="跳到第幾頁"><span>/ <span id="bkPgN">–</span> 頁</span></form>':''}</div>`,{book:true});
  bk.el=card.querySelector('#bk');bk.reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;bkMeasure();
  for(const [sel,plain] of [['.bk-cover-front',false],['.bk-cover-back',true]]){const nc=notebookCover(plain,src&&src.cover);if(!nc.url)nc.url=nc.canvas.toDataURL('image/jpeg',.9);bk.el.querySelector(sel).style.backgroundImage=`url(${nc.url})`;}
  gbBookCloser=bkClose;
  bk.el.querySelector('#bkPrev').onclick=()=>bkFlip(-1);bk.el.querySelector('#bkNext').onclick=()=>bkFlip(1);
  const pg=bk.el.querySelector('#bkPg');
  if(pg){const inp=pg.querySelector('#bkPgI');   // type a page number and press Enter (or leave the box) to go straight there
    const go=()=>{const n=Math.round(+inp.value);if(n>=1&&n<=bk.pages.length)bkGoPage(n);else bkPgSync();};
    pg.addEventListener('submit',e=>{e.preventDefault();go();inp.blur();});inp.addEventListener('change',go);
    ['click','pointerdown','pointerup'].forEach(t=>pg.addEventListener(t,e=>e.stopPropagation()));}
  bk.el.addEventListener('click',e=>{if(e.target.matches('.bk-j figure img')&&bk.el.classList.contains('open')){e.stopPropagation();jrZoom(e.target);return;}
    const b=e.target.closest('[data-act]');if(b){e.stopPropagation();bkAction(b);return;}
    if(e.target.closest('input,textarea,button,a,label,.bk-gbtn,iframe'))return;
    const pg=e.target.closest('.bk-left,.bk-right');if(!pg||!bk.el.classList.contains('open'))return;
    const r=pg.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;   // tap near the outer edge of a page to turn it
    if(pg.classList.contains('bk-right')&&x>.78)bkFlip(1);else if(pg.classList.contains('bk-left')&&x<.22)bkFlip(-1);else if(bk.single&&x<.22)bkFlip(-1);});
  let sx=null;bk.el.addEventListener('pointerdown',e=>{if(!e.target.closest('input,textarea'))sx=e.clientX;});
  bk.el.addEventListener('pointerup',e=>{if(sx===null)return;const dx=e.clientX-sx;sx=null;if(Math.abs(dx)>50)bkFlip(dx<0?1:-1);});   // swipe on phones
  bk.keyH=e=>{if(!bk.el||!bk.el.isConnected||jrLB)return;if(e.target.closest&&e.target.closest('input,textarea'))return;
    if(e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();bkFlip(1);}else if(e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();bkFlip(-1);}};
  addEventListener('keydown',bk.keyH,true);
  bk.resizeH=()=>{if(!bk.el||!bk.el.isConnected)return;const was=bk.single;bkMeasure();if(bk.loading){bkRender();return;}
    const keep=was===bk.single?bk.view:bkTargetView();bkRebuild(keep);};
  addEventListener('resize',bk.resizeH);
  bkLoad();bkOpenAnim();
}
function fireWord(v){return v<20?'微弱':v<40?'安靜':v<65?'中等':v<85?'旺盛':'熊熊'}
function openFire(){
  openModal(`<div class="eyebrow">茶几上</div><h2>${esc(ovr('fire').t||'初心之火')}</h2><p>${esc(ovr('fire').b||'這是房主的初心之火，一直燒著。')}</p>
   <div class="row"><span class="val" id="fv">${S.fire}</span><span id="fw" style="color:var(--muted)">${fireWord(S.fire)}</span></div>
`);
  const r=card.querySelector('#fireR');if(r)r.oninput=()=>{S.fire=+r.value;save();card.querySelector('#fv').textContent=S.fire;card.querySelector('#fw').textContent=fireWord(S.fire);};
}
// ---- daylight dial: the sun's real path for today in Taipei; drag along it (it wraps round midnight) to preview any hour
(function skyDial(){const box=$('#sky'),cv=$('#skyC'),g=cv.getContext('2d'),tEl=$('#skyT'),nowB=$('#skyNow'),btn=$('#skyBtn');
  let curve=[],curveDay=-1;
  const stop=e=>e.stopPropagation();['pointerdown','mousedown','touchstart','click','wheel'].forEach(t=>{box.addEventListener(t,stop,{passive:t!=='click'});btn.addEventListener(t,stop,{passive:t!=='click'});});
  const dayStart=()=>{const n=Date.now();return Math.floor((n+8*HR)/DAYMS)*DAYMS-8*HR;};
  const N=144;const build=()=>{const d=dayStart();if(d===curveDay)return;curveDay=d;curve=[];for(let i=0;i<=N;i++)curve.push(AST.sun(d+i/N*24*HR).alt);};
  const W=cv.width,H=cv.height,base=H*.62,up=H*.4,down=H*.2;
  // above the horizon: scaled to the day's peak; below: eased so the night dips smoothly and never leaves the panel
  const yOf=a=>{const pk=Math.max(.3,...curve);return a>=0?base-a/pk*up:base+down*Math.tanh(-a/.45);};
  const xOf=hh=>14+hh/24*(W-28);
  const altAt=hh=>{const f=Math.max(0,Math.min(N,hh/24*N)),i=Math.floor(f),j=Math.min(N,i+1);return curve[i]+(curve[j]-curve[i])*(f-i);};
  const path=()=>{g.beginPath();for(let i=0;i<=N;i++){const x=xOf(i/N*24),y=yOf(curve[i]);i?g.lineTo(x,y):g.moveTo(x,y);}};
  const draw=()=>{build();const hh=tpeParts(tpeMs()).hour;g.clearRect(0,0,W,H);g.lineJoin=g.lineCap='round';
    g.strokeStyle='rgba(58,48,41,.22)';g.lineWidth=2;g.beginPath();g.moveTo(4,base);g.lineTo(W-4,base);g.stroke();
    g.save();g.beginPath();g.rect(0,0,W,base);g.clip();path();g.strokeStyle='#D08A55';g.lineWidth=3.2;g.stroke();g.restore();       // day: solid
    g.save();g.beginPath();g.rect(0,base,W,H-base);g.clip();path();g.setLineDash([1,8]);g.strokeStyle='rgba(122,108,92,.75)';g.lineWidth=3.2;g.stroke();g.restore();   // night: dotted
    const x=xOf(hh),y=yOf(altAt(hh));
    if(y<base){g.strokeStyle='#E7A24E';g.lineWidth=2.2;for(let i=0;i<10;i++){const an=i/10*Math.PI*2;g.beginPath();g.moveTo(x+Math.cos(an)*12.5,y+Math.sin(an)*12.5);g.lineTo(x+Math.cos(an)*16.5,y+Math.sin(an)*16.5);g.stroke();}
      const sg=g.createRadialGradient(x-3,y-3,1,x,y,9.5);sg.addColorStop(0,'#FFE7A8');sg.addColorStop(1,'#EFA94C');g.fillStyle=sg;g.beginPath();g.arc(x,y,9.5,0,7);g.fill();}
    else{const r=10;
      // a crescent: the lit limb toward lower left, the hollow toward upper right
      const mc=skyMoon(r);g.drawImage(mc,x-mc.width/2,y-mc.height/2);}
    const H2=Math.floor(hh),M2=Math.floor((hh-H2)*60);tEl.textContent=String(H2).padStart(2,'0')+':'+String(M2).padStart(2,'0');
    nowB.hidden=S.timeMode!=='manual';};
  // drag: relative, and the hour wraps — off the right edge you come back in from the left, and the other way round
const skyMoonC={};const skyMoon=r=>{if(skyMoonC[r])return skyMoonC[r];const c=document.createElement('canvas'),s=Math.ceil(r*2+20);c.width=c.height=s;const q=c.getContext('2d'),m=s/2;   // a crescent cut with a second disc, lit limb toward lower left
    q.fillStyle='#8D9BB8';q.beginPath();q.arc(m,m,r,0,Math.PI*2);q.fill();q.globalCompositeOperation='destination-out';q.beginPath();q.arc(m+r*.5,m-r*.38,r*.84,0,Math.PI*2);q.fill();return skyMoonC[r]=c;};
    let drag=null;
  cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);const r=cv.getBoundingClientRect(),f=(e.clientX-r.left)/r.width;
    S.timeMode='manual';S.hour=Math.max(0,Math.min(23.99,(f*W-10)/(W-20)*24));drag={x:e.clientX,w:r.width*(W-20)/W};save();draw();});
  cv.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x;drag.x=e.clientX;S.hour=((S.hour+dx/drag.w*24)%24+24)%24;save();draw();});
  const end=()=>{drag=null;};cv.addEventListener('pointerup',end);cv.addEventListener('pointercancel',end);
  nowB.addEventListener('click',()=>{S.timeMode='real';save();draw();});
  // weather: the pin follows the owner's weather in Taipei; the others hold one weather until changed
  const wxNow=$('#wxNow'),wxBs=[...box.querySelectorAll('.wxg button')];
  const wxName=W=>W.thunder>.3?'雷陣雨':W.rain>.45?'下雨':W.rain>.1?'小雨':W.mist>.55?'山中起霧':W.cloud>.8?'陰天':W.cloud>.45?'多雲':'晴朗';
  const wxMark=()=>{const w=OVERRIDE[S.weather]?S.weather:'auto';wxBs.forEach(x=>{const on=x.dataset.w===w;x.classList.toggle('on',on);x.setAttribute('aria-pressed',on);});
    const t=w==='auto'?(realWxNow()&&S.timeMode!=='manual'?'台北即時・':'房主所在地・')+wxName(wxAuto(tpeMs())):'自選天氣';if(wxNow.textContent!==t)wxNow.textContent=t;};
  box.querySelector('.wxg').addEventListener('click',e=>{const x=e.target.closest('button[data-w]');if(!x)return;S.weather=x.dataset.w;save();wxMark();});
  wxMark();setInterval(wxMark,5000);
  btn.addEventListener('click',()=>{const o=!box.classList.contains('open');box.classList.toggle('open',o);btn.setAttribute('aria-expanded',o);});
  const tick=()=>{if(!box.hidden&&box.getClientRects().length)draw();requestAnimationFrame(tick);};
  const showWhen=()=>{const on=started&&!modalOpen;box.hidden=!on;btn.hidden=!on;};setInterval(showWhen,300);
  requestAnimationFrame(tick);})();



/* ---------- ambient sound (synthesised) ---------- */
// every clip in the room plays no louder than the tablet does right beside it: VOL_MAX through the room's master (0.7 with sound on)
const VOL_MAX=.32,VOL_CLIP=VOL_MAX*.7;
let AC=null;const au={};let lampOn=false;
// sound on/off button, top right (left of the owner's button): mutes everything — music, TV and the room's ambience
let soundOn=(()=>{try{return localStorage.getItem('room.sound')!=='off';}catch(e){return true;}})();
function applySound(){const b=$('#sndBtn');b.classList.toggle('off',!soundOn);b.setAttribute('aria-pressed',soundOn);b.setAttribute('aria-label',soundOn?'關閉聲音':'開啟聲音');b.title=soundOn?'關閉聲音':'開啟聲音';
  if(AC&&au.master){au.master.gain.cancelScheduledValues(AC.currentTime);au.master.gain.setTargetAtTime(soundOn&&!inSpace?.7:0,AC.currentTime,.08);}
  if(spaceOut)spaceOut.gain.value=soundOn?1:0;
  try{if((musicSrc||musicGain)&&musicTracks().length){if(soundOn&&!musicPaused&&!inSpace&&musicEl.paused)musicEl.play().catch(()=>{});else if(!soundOn&&!musicEl.paused)musicEl.pause();}}catch(e){}}   // (called once before the music player exists)
function placeSound(){$('#sndBtn').style.right='';}
['pointerdown','mousedown','touchstart'].forEach(t=>$('#sndBtn').addEventListener(t,e=>e.stopPropagation(),{passive:true}));
$('#sndBtn').addEventListener('click',e=>{e.stopPropagation();soundOn=!soundOn;try{localStorage.setItem('room.sound',soundOn?'on':'off');}catch(_){}startAudio();applySound();toast(soundOn?'聲音開啟':'聲音關閉');});
addEventListener('resize',placeSound);setInterval(placeSound,1500);placeSound();applySound();

let silentLoop=null;
function iosAudioSession(){try{if(navigator.audioSession)navigator.audioSession.type='playback';}catch(e){}
  if(!IOS)return;if(!silentLoop){   // 0.5 s of silence, played on a loop, keeps iOS in "media playback" mode so sea, rain and fire are heard with the silent switch on
    const n=4000,b=new ArrayBuffer(44+n*2),v=new DataView(b),w=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
    w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);
    silentLoop=document.createElement('audio');silentLoop.src=URL.createObjectURL(new Blob([b],{type:'audio/wav'}));silentLoop.loop=true;silentLoop.setAttribute('playsinline','');}
  if(silentLoop.paused)silentLoop.play().catch(()=>{});}
function wakeAudio(){iosAudioSession();if(AC&&AC.state!=='running')AC.resume().catch(()=>{});}
['pointerdown','pointerup','keydown','touchstart','touchend','click'].forEach(ev=>addEventListener(ev,wakeAudio,{passive:true}));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)wakeAudio();});
function startAudio(){iosAudioSession();if(AC){wakeAudio();return;}try{const Ctor=window.AudioContext||window.webkitAudioContext;try{AC=new Ctor(isTouch?{latencyHint:'playback'}:undefined);}catch(e){AC=new Ctor();}}catch(e){return;}
  const len=AC.sampleRate*2,buf=AC.createBuffer(1,len,AC.sampleRate),d=buf.getChannelData(0);let b=0;
  for(let i=0;i<len;i++){const w=Math.random()*2-1;b=(b+.02*w)/1.02;d[i]=w*.5+b*3;}au.buf=buf;
  au.master=AC.createGain();au.master.gain.value=(typeof soundOn==='undefined'||soundOn)?.7:0;au.master.connect(AC.destination);
  const loop=(type,f,q)=>{const s=AC.createBufferSource();s.buffer=buf;s.loop=true;const fl=AC.createBiquadFilter();fl.type=type;fl.frequency.value=f;if(q)fl.Q.value=q;const g=AC.createGain();g.gain.value=0;s.connect(fl).connect(g).connect(au.master);s.start(0,Math.random()*1.5);return g;};
  // pink noise is closer to real rain than white noise
  {const pl=AC.sampleRate*4,pb=AC.createBuffer(1,pl,AC.sampleRate),pd=pb.getChannelData(0);let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
   for(let i=0;i<pl;i++){const w=Math.random()*2-1;b0=.99886*b0+w*.0555179;b1=.99332*b1+w*.0750759;b2=.969*b2+w*.153852;b3=.8665*b3+w*.3104856;b4=.55*b4+w*.5329522;b5=-.7616*b5-w*.016898;
     pd[i]=(b0+b1+b2+b3+b4+b5+b6+w*.5362)*.11;b6=w*.115926;}
   au.pink=pb;
   const pinkLoop=(type,f,q)=>{const s=AC.createBufferSource();s.buffer=pb;s.loop=true;const fl=AC.createBiquadFilter();fl.type=type;fl.frequency.value=f;fl.Q.value=q;const g=AC.createGain();g.gain.value=0;s.connect(fl).connect(g).connect(au.master);s.start(0,Math.random()*3);return g;};
   au.rain=pinkLoop('bandpass',1400,.35);       // the curtain of rain
   au.rainLow=pinkLoop('lowpass',380,.5);       // muffled body of the downpour
   au.drops=AC.createGain();au.drops.gain.value=1;au.drops.connect(au.master);
   // the sea: every wave goes through one bus whose low-pass opens when the balcony door does
   au.seaMuffle=AC.createBiquadFilter();au.seaMuffle.type='lowpass';au.seaMuffle.frequency.value=900;au.seaMuffle.Q.value=.4;
   au.seaBus=AC.createGain();au.seaBus.gain.value=0;au.seaBus.connect(au.seaMuffle).connect(au.master);
   au.seaBed=AC.createGain();au.seaBed.gain.value=0;{const sb=AC.createBufferSource();sb.buffer=pb;sb.loop=true;const lf=AC.createBiquadFilter();lf.type='lowpass';lf.frequency.value=420;sb.connect(lf).connect(au.seaBed).connect(au.seaBus);sb.start(0,Math.random()*3);}
   au.nextWave=0;au.waveN=0;}
  au.nature=AC.createGain();au.nature.gain.value=0;au.nature.connect(au.master);
  au.fire=AC.createGain();au.fire.gain.value=0;au.fire.connect(au.master);
  au.burn=loop('lowpass',150,.6);tvHookAudio();musicHookAudio();}  // quiet, low burner hum
function blip(f0,f1,dur,vol,dest,delay=0){const t=AC.currentTime+delay,o=AC.createOscillator(),g=AC.createGain();o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(f1,t+dur);
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+.008);g.gain.exponentialRampToValueAtTime(.0001,t+dur);o.connect(g).connect(dest);o.start(t);o.stop(t+dur+.03);}
function crackle(vol){const t=AC.currentTime,s=AC.createBufferSource();s.buffer=au.buf;const f=AC.createBiquadFilter();f.type='highpass';f.frequency.value=1500+Math.random()*2500;
  const g=AC.createGain();const dur=.01+Math.random()*.04;g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);s.connect(f).connect(g).connect(au.fire);s.start(t,Math.random()*1.8,dur+.01);}
// one wave as three overlapping layers of filtered noise: the swell rising, the break, and the long hiss of the water drawing back
function seaWave(t0,size){const P=au.pink,pan=(Math.random()*2-1)*.65;
  const mk=(type,f0,q)=>{const s=AC.createBufferSource();s.buffer=P;s.loop=true;const f=AC.createBiquadFilter();f.type=type;f.frequency.value=f0;f.Q.value=q;const g=AC.createGain();g.gain.value=0;
    s.connect(f).connect(g);let out=g;if(AC.createStereoPanner){const pn=AC.createStereoPanner();pn.pan.value=pan;g.connect(pn);out=pn;}out.connect(au.seaBus);s.start(t0,Math.random()*3.5);return {s,f,g};};
  const rise=1.6+Math.random()*1.4,brk=t0+rise,wash=2.8+Math.random()*2.6*size;
  const a=mk('bandpass',220,.6);a.f.frequency.setValueAtTime(220,t0);a.f.frequency.exponentialRampToValueAtTime(700+300*size,brk);
  a.g.gain.setValueAtTime(0,t0);a.g.gain.linearRampToValueAtTime(.32*size,brk-.1);a.g.gain.exponentialRampToValueAtTime(.001,brk+.9);a.s.stop(brk+1);
  const b=mk('lowpass',2600,.5);b.f.frequency.setValueAtTime(2600+1200*size,brk);b.f.frequency.exponentialRampToValueAtTime(500,brk+2.2);
  b.g.gain.setValueAtTime(0,brk-.12);b.g.gain.linearRampToValueAtTime(.55*size,brk+.12);b.g.gain.exponentialRampToValueAtTime(.001,brk+2.6);b.s.stop(brk+2.8);
  const c=mk('bandpass',5200,.45);c.f.frequency.setValueAtTime(5800,brk+.3);c.f.frequency.exponentialRampToValueAtTime(2200,brk+.3+wash);
  c.g.gain.setValueAtTime(0,brk+.15);c.g.gain.linearRampToValueAtTime(.2*size,brk+.7);c.g.gain.linearRampToValueAtTime(.12*size,brk+.7+wash*.5);c.g.gain.exponentialRampToValueAtTime(.001,brk+.7+wash);c.s.stop(brk+.9+wash);}
// distant thunder: a low rolling rumble with a few swells, louder when the balcony door is open
function thunder(delay,strength){if(!AC||!au.pink)return;const t=AC.currentTime+delay,s=AC.createBufferSource();s.buffer=au.pink;s.loop=true;
  const lp=AC.createBiquadFilter();lp.type='lowpass';lp.frequency.value=90+Math.random()*110;lp.Q.value=.7;
  const g=AC.createGain(),dur=3.5+Math.random()*3.5,v=.5*strength*(.55+.45*Math.max(doorOpen,camera.position.z<-3.5?1:0));
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+.2+Math.random()*.4);
  for(let k=1;k<5;k++)g.gain.linearRampToValueAtTime(v*(.3+Math.random()*.6),t+k*dur/5);
  g.gain.linearRampToValueAtTime(0,t+dur);s.connect(lp).connect(g).connect(au.master);s.start(t,Math.random()*3);s.stop(t+dur+.1);}
// one drop: a few milliseconds of filtered noise, pitched and placed at random, some ringing a little on the glass
function rainDrop(vol,delay){const t=AC.currentTime+delay,s=AC.createBufferSource();s.buffer=au.pink;
  const f=AC.createBiquadFilter();f.type='bandpass';f.frequency.value=1800+Math.random()*4200;f.Q.value=1.5+Math.random()*5;
  const g=AC.createGain(),dur=.012+Math.random()*.05;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+.002);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  let out=g;if(AC.createStereoPanner){const pn=AC.createStereoPanner();pn.pan.value=Math.random()*1.6-.8;g.connect(pn);out=pn;}
  s.connect(f).connect(g);out.connect(au.drops);s.start(t,Math.random()*3.5,dur+.02);}
const tmpV=new THREE.Vector3();
function updateAudio(dt,now){if(!AC)return;const p=camera.position,T=AC.currentTime;
  const dWin=tmpV.set(3.8,1.6,-3.35).distanceTo(p),nearWin=clamp(1-(dWin-.6)/3.4,0,1);
  const dSea=tmpV.set(-2.8,1.4,-4.3).distanceTo(p),nearSea=clamp(1-(dSea-.8)/7,0,1);
  const outside=p.z<-3.5?1:0,open=Math.max(doorOpen,outside);
  if(au.seaBus){
    const rough=1+wx.rain*.35+wx.thunder*.4;
    au.seaBus.gain.setTargetAtTime(.03+.34*nearSea*(.22+.78*open),T,.4);
    au.seaMuffle.frequency.setTargetAtTime(lerp(800,11000,open)*(.6+.4*nearSea),T,.35);   // closed glass dulls the surf, an open door lets the hiss in
    au.seaBed.gain.setTargetAtTime((.18+.12*Math.sin(now*.00013+.7)+.08*Math.sin(now*.00041))*rough,T,1.2);
    if(T>au.nextWave-.2){au.waveN++;const setBig=au.waveN%7>=5;   // every so often a set of bigger waves rolls in
      const size=Math.min(1.6,(.55+Math.random()*.45+(setBig?.35:0))*rough);seaWave(Math.max(T,au.nextWave),size);
      au.nextWave=Math.max(T,au.nextWave)+(5.2+Math.random()*5.6)/Math.sqrt(rough);}}
  // rain swells and eases in slow, uneven gusts instead of a constant hiss
  const near=Math.max(nearWin,nearSea*open),gust=.72+.16*Math.sin(now*.00031+.4)+.08*Math.sin(now*.00113+2.1)+.04*Math.sin(now*.0029);
  au.rain.gain.setTargetAtTime(wx.rain*(.05+.2*near)*gust,T,.6);
  au.rainLow.gain.setTargetAtTime(wx.rain*(.04+.1*near)*(.8+.2*gust),T,.8);
  if(wx.rain>.08){const rate=wx.rain*(14+46*near)*gust;let n=Math.random()<rate*dt%1?1:0;n+=Math.floor(rate*dt);
    for(let i=0;i<n;i++)rainDrop((.012+Math.random()*.04)*(.25+.75*near)*wx.rain,Math.random()*dt);}
  au.nature.gain.setTargetAtTime(Math.pow(nearWin,1.3)*.9*(1-wx.rain*.7),T,.3);
  const night=1-dayness;
  if(nearWin>.02){if(Math.random()<dt*2.2*night){const f=4200+Math.random()*400;for(let i=0;i<3;i++)blip(f,f*1.01,.03,.05,au.nature,i*.045);}
    if(Math.random()<dt*.5*dayness*(1-wx.rain)){const base=2400+Math.random()*1800,n=2+Math.floor(Math.random()*4);for(let i=0;i<n;i++)blip(base*(1+Math.random()*.25),base*(1.25+Math.random()*.5),.06+Math.random()*.07,.05,au.nature,i*(.09+Math.random()*.06));}}
  // soft low burning: only audible close to the fire, louder with a stronger flame, gently breathing
  if(musicGain){const dM=Math.hypot(p.x-TAB_POS.x,p.z-TAB_POS.z);musicGain.gain.setTargetAtTime(musicTracks().length&&!musicPaused?Math.pow(clamp((3.2-dM)/2.4,0,1),1.4)*VOL_MAX:0,T,.3);}
  if(tvGain){const dTV=TV_POS.distanceTo(p);const dh=Math.hypot(p.x-TV_POS.x,p.z-TV_POS.z);const fx=Math.max(0,4.45-p.x),fz=Math.max(0,Math.abs(p.z-TV_POS.z)-.9),dF=Math.hypot(fx,fz);   // distance from the front of the TV stand
    const g=tvDoc?Math.pow(clamp((1.2-dF)/.8,0,1),1.2)*VOL_MAX:0;/* silent beyond 1 m, full (still soft) from about 65 cm in */tvGain.gain.setTargetAtTime(g,T,.25);}
  const dFire=tmpV.set(3,.7,.3).distanceTo(p),nearFire=Math.pow(clamp(1-(dFire-.4)/2.6,0,1),1.6),fl=S.fire/100;
  const breath=.8+.12*Math.sin(now*.0013)+.08*Math.sin(now*.0041+1.3);
  au.burn.gain.setTargetAtTime(fl>0?nearFire*(.05+.14*fl)*breath:0,T,.4);
}


/* ---------- miniature TV: owner uploads a video; every visitor sees it with the saved framing ----------
   The video is drawn into a 16:9 canvas: a soft blurred copy fills the screen, the video sits on top unstretched. */
const TV_W=960,TV_H=540,TV_POS=new THREE.Vector3(4.85,.82,.23);   // the little speaker on the TV stand
const tvCanvas=document.createElement('canvas');tvCanvas.width=TV_W;tvCanvas.height=TV_H;const tvCtx=tvCanvas.getContext('2d');
const BW_=128,BH_=72;   // the blurred backdrop is built at this size, blurred smoothly, then scaled up
const tvSmall=document.createElement('canvas');tvSmall.width=BW_;tvSmall.height=BH_;const tvSmallCtx=tvSmall.getContext('2d',{willReadFrequently:true});
const blurTmp=new Float32Array(BW_*BH_*3);
// separable box blur, three passes = a smooth gaussian-like falloff (no blocks, no pixel stepping)
function softBlur(img,r){const d=img.data,w=BW_,h=BH_,t=blurTmp;
  for(let pass=0;pass<3;pass++){
    for(let y=0;y<h;y++){let ar=0,ag=0,ab=0;for(let i=-r;i<=r;i++){const x=Math.min(w-1,Math.max(0,i)),k=(y*w+x)*4;ar+=d[k];ag+=d[k+1];ab+=d[k+2];}
      for(let x=0;x<w;x++){const o=(y*w+x)*3;t[o]=ar;t[o+1]=ag;t[o+2]=ab;const a=(y*w+Math.max(0,x-r))*4,b=(y*w+Math.min(w-1,x+r+1))*4;ar+=d[b]-d[a];ag+=d[b+1]-d[a+1];ab+=d[b+2]-d[a+2];}}
    const n=2*r+1;
    for(let x=0;x<w;x++){let ar=0,ag=0,ab=0;for(let i=-r;i<=r;i++){const y=Math.min(h-1,Math.max(0,i)),o=(y*w+x)*3;ar+=t[o];ag+=t[o+1];ab+=t[o+2];}
      for(let y=0;y<h;y++){const k=(y*w+x)*4;d[k]=ar/(n*n);d[k+1]=ag/(n*n);d[k+2]=ab/(n*n);const a=(Math.max(0,y-r)*w+x)*3,b=(Math.min(h-1,y+r+1)*w+x)*3;ar+=t[b]-t[a];ag+=t[b+1]-t[a+1];ab+=t[b+2]-t[a+2];}}}
  for(let k=0;k<d.length;k+=4){const l=.3*d[k]+.59*d[k+1]+.11*d[k+2];d[k]=(d[k]*.7+l*.3)*.82;d[k+1]=(d[k+1]*.7+l*.3)*.82;d[k+2]=(d[k+2]*.7+l*.3)*.82;}  // calmer: less colour, a bit darker
  return img;}
const tvTex=new THREE.CanvasTexture(tvCanvas);tvTex.colorSpace=THREE.SRGBColorSpace;
const tvIdleTex=tvScreen?tvScreen.material.map:null;
const tvVideo=document.createElement('video');tvVideo.loop=true;tvVideo.playsInline=true;tvVideo.muted=true;tvVideo.preload='auto';tvVideo.setAttribute('playsinline','');
const TV_DEF={fit:'auto',scale:100,offX:0,offY:0,blur:true};
let tvDoc=null,tvView=Object.assign({},TV_DEF),tvSrcNode=null,tvGain=null;
function tvFit(){const vw=tvVideo.videoWidth,vh=tvVideo.videoHeight;if(!vw)return null;const ar=vw/vh;
  let fit=tvView.fit;if(fit==='auto')fit=ar<1?'center35':'contain';
  let dw,dh;
  if(fit==='cover'){if(ar>TV_W/TV_H){dh=TV_H;dw=dh*ar;}else{dw=TV_W;dh=dw/ar;}}
  else if(fit==='center35'){dw=TV_W*.6;dh=dw/ar;}                       // middle 3/5, the outer fifths stay blurred
  else{if(ar>TV_W/TV_H){dw=TV_W;dh=dw/ar;}else{dh=TV_H;dw=dh*ar;}}       // whole video visible
  const k=tvView.scale/100;dw*=k;dh*=k;
  return {dx:(TV_W-dw)/2+tvView.offX/100*TV_W/2,dy:(TV_H-dh)/2-tvView.offY/100*TV_H/2,dw,dh,ar};}
function drawTV(now){const f=tvFit();if(!f||tvVideo.readyState<2)return false;
  if(tvView.blur&&now!==undefined&&now-(drawTV.bT||0)<250){tvCtx.imageSmoothingEnabled=true;tvCtx.drawImage(tvSmall,0,0,TV_W,TV_H);}   // the soft backdrop is redone a few times a second, not every frame
  else if(tvView.blur){drawTV.bT=now||0; // cover-crop a tiny copy, upscale twice for a soft blur
    const vw=tvVideo.videoWidth,vh=tvVideo.videoHeight,tar=TV_W/TV_H;let sw=vw,sh=vh;if(vw/vh>tar)sw=vh*tar;else sh=vw/tar;
    tvSmallCtx.drawImage(tvVideo,(vw-sw)/2,(vh-sh)/2,sw,sh,0,0,BW_,BH_);
    try{tvSmallCtx.putImageData(softBlur(tvSmallCtx.getImageData(0,0,BW_,BH_),5),0,0);}catch(e){}
    tvCtx.imageSmoothingEnabled=true;tvCtx.imageSmoothingQuality='high';tvCtx.drawImage(tvSmall,0,0,TV_W,TV_H);
  }else{tvCtx.fillStyle='#1d1a17';tvCtx.fillRect(0,0,TV_W,TV_H);}
  tvCtx.drawImage(tvVideo,f.dx,f.dy,f.dw,f.dh);
  tvCtx.save();tvCtx.globalCompositeOperation='saturation';tvCtx.fillStyle='rgba(128,128,128,.22)';tvCtx.fillRect(0,0,TV_W,TV_H);tvCtx.restore();   // pull colour back a little
  tvCtx.fillStyle='rgba(236,222,196,.16)';tvCtx.fillRect(0,0,TV_W,TV_H);   // warm cream veil: softer blacks, room-toned highlights
  tvTex.needsUpdate=true;
  return true;}
function tvHookAudio(){ // route the video's own sound through the room so it fades with distance
  if(IOS){if(!AC||tvGain)return;tvGain=AC.createGain();tvGain.gain.value=0;const hp=AC.createBiquadFilter();hp.type='highpass';hp.frequency.value=220;hp.Q.value=.5;
    tvGain.connect(hp).connect(au.master);shadowFor(tvVideo).out=tvGain;if(tvDoc&&tvDoc.src)tvVideo.play().catch(()=>{});return;}
  if(!AC||tvSrcNode)return;try{tvSrcNode=AC.createMediaElementSource(tvVideo);tvGain=AC.createGain();tvGain.gain.value=0;
    const hp=AC.createBiquadFilter();hp.type='highpass';hp.frequency.value=220;hp.Q.value=.5;   // a tiny speaker has no deep bass
    tvSrcNode.connect(hp).connect(tvGain).connect(au.master);tvVideo.muted=false;}catch(e){tvSrcNode=null;}
  if(tvDoc&&tvDoc.src)tvVideo.play().catch(()=>{});}
function applyTV(d){const prev=tvDoc&&tvDoc.src;tvDoc=d&&d.src?d:null;
  tvView=Object.assign({},TV_DEF,tvDoc?tvDoc.view||{}:{});
  if(!tvDoc){tvVideo.pause();tvVideo.removeAttribute('src');tvVideo.load();if(tvScreen&&tvIdleTex)tvScreen.material.map=tvIdleTex;}
  else if(tvDoc.src!==prev){tvVideo.src=tvDoc.src;tvVideo.load();tvVideo.play().catch(()=>{});if(tvScreen){tvScreen.material.map=tvTex;}}
  if(tvScreen)tvScreen.material.needsUpdate=true;}
tvVideo.addEventListener('error',()=>{if(tvScreen&&tvIdleTex){tvScreen.material.map=tvIdleTex;tvScreen.material.needsUpdate=true;}});
tvVideo.addEventListener('playing',()=>{if(tvScreen&&tvDoc){tvScreen.material.map=tvTex;tvScreen.material.needsUpdate=true;}});

/* ---------- tablet music: owner uploads tracks (stored as assets) and lists YouTube / Spotify links; all in db doc room/music ---------- */
const musicEl=document.createElement('video');musicEl.preload='none';   // nothing is fetched until it actually plays (after 進入房間, with the sound on); then it streams
musicEl.muted=true;musicEl.playsInline=true;musicEl.setAttribute('playsinline','');   // plays songs and videos alike
let musicDoc={tracks:[],links:[]},musicIdx=0,musicSrc=null,musicGain=null,musicPaused=false,musicBusy=false;
const SAFE_LINK=/^https:\/\/(www\.|music\.|m\.)?(youtube\.com|youtu\.be|open\.spotify\.com|spotify\.link)\//i;
function musicTracks(){return Array.isArray(musicDoc.tracks)?musicDoc.tracks.filter(t=>t&&t.src):[];}
function musicLinks(){return Array.isArray(musicDoc.links)?musicDoc.links.filter(l=>l&&SAFE_LINK.test(l.url||'')):[];}
function musicLoad(i,play){const T=musicTracks();if(!T.length){musicEl.pause();musicEl.removeAttribute('src');musicEl.load();drawTablet();return;}
  musicIdx=((i%T.length)+T.length)%T.length;musicEl.src=T[musicIdx].src;if(play&&!musicPaused&&soundOn&&(musicSrc||musicGain))musicEl.play().catch(()=>{});drawTablet();}   // (before 進入房間 nothing plays, so nothing is fetched)
musicEl.addEventListener('ended',()=>musicLoad(musicIdx+1,true));
musicEl.addEventListener('loadeddata',()=>drawTablet());
musicEl.addEventListener('error',()=>{const T=musicTracks();if(T.length>1)setTimeout(()=>musicLoad(musicIdx+1,true),800);});
function musicHookAudio(){if(IOS){if(!AC||musicGain)return;musicGain=AC.createGain();musicGain.gain.value=0;const hp=AC.createBiquadFilter();hp.type='highpass';hp.frequency.value=120;
    musicGain.connect(hp).connect(au.master);shadowFor(musicEl).out=musicGain;if(musicTracks().length&&!musicPaused&&soundOn)musicEl.play().catch(()=>{});return;}if(!AC||musicSrc)return;try{musicSrc=AC.createMediaElementSource(musicEl);musicGain=AC.createGain();musicGain.gain.value=0;
  const lp=AC.createBiquadFilter();lp.type='highpass';lp.frequency.value=120;   // a tablet speaker: light on bass
  musicSrc.connect(lp).connect(musicGain).connect(au.master);musicEl.muted=false;}catch(e){musicSrc=null;}
  if(musicTracks().length&&!musicPaused&&soundOn)musicEl.play().catch(()=>{});}
function applyMusic(d){const prevId=(musicTracks()[musicIdx]||{}).src;musicDoc={tracks:(d&&d.tracks)||[],links:(d&&d.links)||[]};
  const T=musicTracks();const keep=T.findIndex(t=>t.src===prevId);
  if(keep>=0){musicIdx=keep;drawTablet();}else musicLoad(0,true);
  if(!modal.hidden&&card.querySelector('#tabCard'))openTablet();}
function tabIsVideo(){const t=musicTracks()[musicIdx];return !!(t&&t.kind==='video'&&musicEl.videoWidth>0&&musicEl.readyState>=2);}
function drawTabletVideo(){const g=tabCtx,W=512,H=340,vw=musicEl.videoWidth,vh=musicEl.videoHeight,ar=vw/vh;
  g.fillStyle='#1d1a17';g.fillRect(0,0,W,H);let dw,dh;if(ar>W/H){dw=W;dh=W/ar;}else{dh=H;dw=H*ar;}   // whole picture, never stretched
  g.drawImage(musicEl,(W-dw)/2,(H-dh)/2,dw,dh);g.fillStyle='rgba(236,222,196,.12)';g.fillRect(0,0,W,H);
  const pr=musicEl.duration?musicEl.currentTime/musicEl.duration:0;g.fillStyle='rgba(255,255,255,.25)';g.fillRect(0,H-6,W,6);g.fillStyle='#e9c9a8';g.fillRect(0,H-6,W*pr,6);tabTex.needsUpdate=true;}
const coverCache={};
function coverImg(id){if(!id)return null;let c=coverCache[id];if(!c){c=coverCache[id]=new Image();c.onload=()=>drawTablet();c.src=id;}return c.complete&&c.naturalWidth?c:null;}
function drawTablet(){if(tabIsVideo()){drawTabletVideo();return;}const g=tabCtx,W=512,H=340,T=musicTracks(),t=T[musicIdx];
  const gr=g.createLinearGradient(0,0,W,H);gr.addColorStop(0,'#efe4d2');gr.addColorStop(1,'#dcc8ae');g.fillStyle=gr;g.fillRect(0,0,W,H);
  const cov=t&&coverImg(t.cover);g.save();g.beginPath();g.roundRect?g.roundRect(32,48,150,150,18):g.rect(32,48,150,150);
  if(cov){g.clip();const iw=cov.naturalWidth,ih=cov.naturalHeight,k=Math.max(150/iw,150/ih);g.drawImage(cov,32+(150-iw*k)/2,48+(150-ih*k)/2,iw*k,ih*k);g.fillStyle='rgba(236,222,196,.1)';g.fillRect(32,48,150,150);g.restore();}
  else{g.fillStyle='#c98f6c';g.fill();g.restore();g.fillStyle='#f6eee2';g.font='64px serif';g.textAlign='center';g.fillText('♪',107,145);}
  g.textAlign='left';g.fillStyle='#4a3e33';g.font='600 30px "LXGW WenKai TC","Kaiti TC",serif';
  const title=t?(t.name||'未命名'):(musicLinks().length?'點我看歌單':'還沒有音樂');let tt=title;while(g.measureText(tt).width>290&&tt.length>1)tt=tt.slice(0,-1);if(tt!==title)tt+='…';
  g.fillText(tt,204,100);g.font='22px "LXGW WenKai TC","Kaiti TC",serif';g.fillStyle='#7d6c5c';
  g.fillText(t?(musicPaused?'已暫停':'播放中')+`・${musicIdx+1} / ${T.length}`:(musicLinks().length?`${musicLinks().length} 首連結`:'在房主設定加入'),204,140);
  const pr=t&&musicEl.duration?musicEl.currentTime/musicEl.duration:0;g.fillStyle='rgba(74,62,51,.18)';g.fillRect(204,170,270,6);g.fillStyle='#c98f6c';g.fillRect(204,170,270*pr,6);
  tabTex.needsUpdate=true;}
/* iPhone: routing a <video> through Web Audio freezes or stutters it, and the element's own volume cannot be changed.
   So the element plays silently (it keeps the picture and the clock) while a decoded copy of its sound plays through
   Web Audio, kept in step with the element, and the room turns that copy up and down with distance. */
const shadows=new Map();
function shadowFor(v){let s=shadows.get(v);if(!s){s={url:null,buf:null,node:null,out:null,t0:0,off:0,fallback:false,loading:null};shadows.set(v,s);}return s;}
async function shadowLoad(v,s,url){s.url=url;s.buf=null;s.fallback=false;shadowStop(s);
  try{const ab=await (await fetch(url)).arrayBuffer();if(s.url!==url)return;
    const OC=window.OfflineAudioContext||window.webkitOfflineAudioContext;const oc=new OC(1,1,22050);   // decode at a modest rate to keep memory small
    const b=await new Promise((res,rej)=>{const pr=oc.decodeAudioData(ab,res,rej);if(pr&&pr.then)pr.then(res,rej);});if(s.url!==url)return;
    const mono=oc.createBuffer(1,b.length,b.sampleRate),m=mono.getChannelData(0);   // fold to one channel: the speaker is a single point in the room anyway
    for(let c=0;c<b.numberOfChannels;c++){const d=b.getChannelData(c);for(let i=0;i<d.length;i++)m[i]+=d[i]/b.numberOfChannels;}
    s.buf=mono;}
  catch(e){if(s.url===url){s.fallback=true;v.muted=false;}}}   // cannot decode this file: let the element play its own sound, at full volume
function shadowStop(s){if(s.node){try{s.node.stop();}catch(e){}s.node.disconnect();s.node=null;}}
function shadowStart(v,s){shadowStop(s);const n=AC.createBufferSource();n.buffer=s.buf;n.loop=v.loop;n.connect(s.out);
  s.off=Math.min(v.currentTime,s.buf.duration-.01);s.t0=AC.currentTime;n.start(0,s.off);s.node=n;}
function shadowSync(){if(!IOS||!AC)return;
  for(const v of exVid?[tvVideo,musicEl,exVid]:[tvVideo,musicEl]){const s=shadowFor(v);if(!s.out)continue;const url=v.currentSrc||v.src||'';
    if(url!==s.url){if(url)shadowLoad(v,s,url);else{s.url=null;s.buf=null;shadowStop(s);}continue;}
    if(s.fallback){if(v.muted&&!v.dataset.autoMuted)v.muted=false;continue;}
    if(!v.muted)v.muted=true;
    if(!s.buf||v.paused||v.readyState<2||AC.state!=='running'){shadowStop(s);continue;}
    if(!s.node){shadowStart(v,s);continue;}
    let pos=s.off+(AC.currentTime-s.t0);if(v.loop)pos%=s.buf.duration;
    let drift=pos-v.currentTime;if(v.loop){const D=s.buf.duration;drift=((drift%D)+D*1.5)%D-D/2;}
    if(Math.abs(drift)>.18)shadowStart(v,s);}}   // re-align after a seek, a stall or a loop
/* keep the TV and the tablet running: browsers quietly pause video that is not on the page, and a
   network hiccup can leave it stuck. Park both elements in the page (invisible) and nudge them back. */
(function keepPlaying(){const park=document.createElement('div');park.setAttribute('aria-hidden','true');
  park.style.cssText='position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;overflow:hidden;z-index:-1';
  [tvVideo,musicEl].forEach(v=>{v.style.cssText='width:2px;height:2px';park.appendChild(v);});document.body.appendChild(park);
  const st=new Map();
  const want=v=>v===tvVideo?!!(tvDoc&&tvDoc.src):(musicTracks().length&&!musicPaused&&!!musicEl.getAttribute('src'));
  // phones refuse to start a video with sound unless a finger just touched the screen; keep the picture going muted, add the sound on the next touch
  function kick(v){if(!want(v))return;const pr=v.play();if(pr&&pr.catch)pr.catch(e=>{if(e&&e.name==='NotAllowedError'&&!v.muted){v.muted=true;v.dataset.autoMuted='1';v.play().catch(()=>{});}});}
  function onTouch(){[tvVideo,musicEl].forEach(v=>{if(!want(v))return;if(v.dataset.autoMuted){if(!IOS||shadowFor(v).fallback)v.muted=false;delete v.dataset.autoMuted;}if(v.paused)v.play().catch(()=>{});});}
  ['pointerdown','touchstart','keydown','click'].forEach(ev=>addEventListener(ev,onTouch,{passive:true}));
  function reload(v){if(!v.currentSrc)return;const t=v.currentTime,src=v.currentSrc;v.src=src;
    v.addEventListener('loadedmetadata',()=>{try{v.currentTime=t;}catch(e){}},{once:true});kick(v);}
  setInterval(()=>{if(document.hidden)return;[tvVideo,musicEl].forEach(v=>{if(!want(v))return;const s=st.get(v)||{last:-1,stuck:0,tries:0};st.set(v,s);
    if(v.ended&&v===musicEl)return;           // the playlist moves on by itself
    if(v.paused){kick(v);s.stuck=0;return;}
    if(Math.abs(v.currentTime-s.last)<.01){s.stuck++;
      // only reload after a long, real stall, and back off: a slow phone connection needs time to buffer, not a restart
      if(s.stuck>=8*(1+s.tries)&&s.tries<3){s.tries++;s.stuck=0;reload(v);}}
    else{s.stuck=0;s.tries=0;}s.last=v.currentTime;});},1500);
  tvVideo.addEventListener('ended',()=>{try{tvVideo.currentTime=0;}catch(e){}kick(tvVideo);});   // loop even if seeking back is refused
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)[tvVideo,musicEl].forEach(kick);});
})();
drawTablet();
const applyContent=c=>{if(!c)return;try{if(c.journalSnap)jrFromSnap(c.journalSnap);}catch(e){}try{if(c.tv!==undefined)applyTV(c.tv);}catch(e){}try{if(c.music)applyMusic(c.music);}catch(e){}try{if(c.exhibits)applyExhibits(c.exhibits);}catch(e){}try{applyWorks(c.works);}catch(e){}
  if(c.texts){Object.keys(TOVR).forEach(k=>delete TOVR[k]);Object.assign(TOVR,c.texts.items||{});if(typeof c.texts.fire==='number')S.fire=c.texts.fire;}};
(window.__contentP||fetch('content.json',{cache:'no-store'}).then(r=>r.ok?r.json():null)).then(applyContent).catch(()=>{});   // fetched at the very start of the page (see the head), so it is usually here already   // the owner's latest saved content, published with the page
function openTablet(){const T=musicTracks(),L=musicLinks();
  openModal(`<div id="tabCard"><div class="eyebrow">沙發邊桌上</div><h2>平板・音樂</h2>
    <div id="tabNow" class="note" style="border:0;padding:0"></div>
    ${T.length?`<div class="row" style="margin:10px 0"><button class="btn" type="button" id="tabPrev">上一首</button><button class="btn primary" type="button" id="tabPlay">${musicPaused||musicEl.paused?'播放':'暫停'}</button><button class="btn" type="button" id="tabNext">下一首</button></div>
      <div class="entries" id="tabList"></div>`:''}
    ${L.length?`<div class="eyebrow" style="margin-top:14px">歌單連結</div><div class="entries" id="tabLinks"></div><div class="note">連結會另開分頁，在 YouTube 或 Spotify 播放。</div>`:''}
    ${!T.length&&!L.length?'<p>這台平板還沒有音樂。</p>':''}</div>`);
  const q=x=>card.querySelector(x);q('#tabNow').textContent=T.length?'正在播放：'+(T[musicIdx].name||'未命名')+'。靠近邊桌聽得比較清楚。':'';
  if(T.length){const list=q('#tabList');T.forEach((t,i)=>{const b=document.createElement('button');b.type='button';b.className='btn small';b.style.justifySelf='start';b.textContent=(i===musicIdx?'▶ ':'')+(t.kind==='video'?'影片・':'')+(t.name||'未命名');b.onclick=()=>{musicPaused=false;musicLoad(i,true);openTablet();};list.appendChild(b);});
    q('#tabPlay').onclick=()=>{startAudio();if(musicEl.paused){musicPaused=false;musicEl.play().catch(()=>{});}else{musicPaused=true;musicEl.pause();}drawTablet();openTablet();};
    q('#tabPrev').onclick=()=>{musicPaused=false;musicLoad(musicIdx-1,true);openTablet();};q('#tabNext').onclick=()=>{musicPaused=false;musicLoad(musicIdx+1,true);openTablet();};}
  if(L.length){const box=q('#tabLinks');L.forEach(l=>{const a=document.createElement('a');a.href=l.url;a.target='_blank';a.rel='noopener noreferrer';a.className='btn small';a.style.justifySelf='start';a.style.textDecoration='none';
    a.textContent=(/spotify/i.test(l.url)?'Spotify・':'YouTube・')+(l.title||'未命名');box.appendChild(a);});}}
/* ---------- illustrated look: ink outlines + paper grain ---------- */
const inkMat=new THREE.ShaderMaterial({side:THREE.BackSide,uniforms:{uW:{value:.0055},uC:{value:new THREE.Color(0x6B5241)}},
  vertexShader:`uniform float uW;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vec3 n=normalize(normalMatrix*normal);mv.xyz+=n*uW*(1.+(-mv.z)*.35);gl_Position=projectionMatrix*mv;}`,
  fragmentShader:`uniform vec3 uC;
void main(){gl_FragColor=vec4(uC,1.);
#include <colorspace_fragment>
}`});
(function inkAll(){return;const list=[];
  scene.traverse(o=>{if(!o.isMesh||o.isInstancedMesh||o===sky||o===sea||o.userData.noInk)return;const m=o.material;
    if(!m||m===M.hit||m.transparent||m.isShaderMaterial||m===M.glass)return;
    const t=o.geometry.type;if(t==='PlaneGeometry'||t==='ShapeGeometry')return;
    if(o.geometry.parameters&&o.geometry.parameters.width>9)return; // skip giant shell slabs
    list.push(o);});
  list.forEach(o=>{const h=new THREE.Mesh(o.geometry,inkMat);h.castShadow=h.receiveShadow=false;h.raycast=()=>{};o.add(h);});
})();
/* 紙紋（--paper-img）改用事先畫好的 media/paper-grain.jpg（520×520，以前在這裡每次用程式畫）。 */

/* ---------- loop ---------- */
const clockEl=$('#clock'),wxEl=$('#wx');
function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
}
addEventListener('resize',resize);resize();
let last=performance.now(),hoverT=0,envT=0;
{const W=S.weather==='auto'?wxAuto(tpeMs()):Object.assign({cellAmt:0,curtain:0},OVERRIDE[S.weather]||OVERRIDE.clear);for(const key of['cloud','rain','thunder','mist','cellAmt','curtain'])wx[key]=W[key]||0;}
const fwd=new THREE.Vector3(),right=new THREE.Vector3();
const bob={amt:0,phase:0};const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
let stepSide=0;
// the bed: walking into it you climb on and crawl over the mattress
const BED={x1:X_FOOT+.02,x2:X_HEAD-.03,z1:BZ-BED_W/2+.02,z2:BZ+BED_W/2-.02};
const onBedAt=(x,z)=>x>BED.x1&&x<BED.x2&&z>BED.z1&&z<BED.z2;
let crawl=0,wasOnBed=false,crouch=0,touchCrouch=false;
// sitting on a balcony chair: the view glides into the seat at sitting eye height, facing the way the chair faces; any step stands you up
const seat={x:0,z:0,yaw:0,on:false,k:0,eye:1.13,pitch:-.04};
function sitDown(a){if(seat.on){standUp();return;}const fx=Math.sin(a.ry),fz=Math.cos(a.ry);   // the chair's front
  seat.x=a.x-fx*.06;seat.z=a.z-fz*.06;seat.yaw=a.ry+Math.PI;seat.eye=1.13;seat.pitch=-.04;seat.on=true;rustle(.05);toast('坐下來，看海。移動就會起身。');}
// the desk chair: sit facing the desk
function sitHChair(){if(seat.on){standUp();return;}const C=HCHAIR,l=Math.hypot(C.fx,C.fz),fx=C.fx/l,fz=C.fz/l;seat.x=C.x-fx*.04;seat.z=C.z-fz*.04;seat.yaw=Math.atan2(-fx,-fz);seat.eye=1.13;seat.pitch=-.08;seat.on=true;rustle(.05);toast('坐在書桌椅上。移動就會起身。');}
// the armchair: sit back in it, facing where it faces
function sitArmchair(){if(seat.on){standUp();return;}const p=acLocal(0,.03);seat.x=p.x;seat.z=p.z;seat.yaw=acRot+Math.PI;seat.eye=1.05;seat.pitch=-.05;seat.on=true;rustle(.06);toast('坐在單人沙發上。移動就會起身。');}
// the bean bag: sink in low, facing the fire table
function sitBean(){if(seat.on){standUp();return;}seat.x=BB.x-BB.fx*.05;seat.z=BB.z-BB.fz*.05;seat.yaw=Math.atan2(-BB.fx,-BB.fz);seat.eye=.8;seat.pitch=-.14;seat.on=true;rustle(.08);toast('陷進懶骨頭裡，看著初心之火。移動就會起身。');}
// the ring sofa: sit wherever you pointed, on the seat between the backrest and the edge, facing outward from the middle
function sitSofa(){if(seat.on){standUp();return;}const cx=0,cz=.2,RX=.9,RZ=1.7;
  const th=Math.atan2((pickPoint.z-cz)/RZ,(pickPoint.x-cx)/RX),c=Math.cos(th),s=Math.sin(th);
  let k=.62;if(Math.abs(s)>.8)k=.7;   // toward the rounded ends, sit a little further out, clear of the backrest's tip
  seat.x=cx+RX*k*c;seat.z=cz+RZ*k*s;let nx=c/RX,nz=s/RZ;const L=Math.hypot(nx,nz);nx/=L;nz/=L;
  seat.yaw=Math.atan2(-nx,-nz);seat.eye=1.13;seat.pitch=-.04;seat.on=true;rustle(.06);toast('坐在環坐沙發上。移動就會起身。');}
// the bed: lie on your back with your head on the pillow by the mountain window, feet toward the room, looking up
function lieDown(){if(seat.on){standUp();return;}
  seat.x=X_HEAD-.62;seat.z=BZ-.5;seat.eye=MT_TOP+.17;seat.yaw=Math.PI/2;seat.pitch=1.05;seat.on=true;
  rustle(.09);setTimeout(()=>rustle(.05),450);toast('躺下來，休息一下。移動就會起身。');}
function standUp(){if(!seat.on)return;seat.on=false;rustle(.04);}
function rustle(v){if(!AC)return;const T=AC.currentTime;   // soft sheet-on-sheet friction
  const s=AC.createBufferSource();s.buffer=au.buf;
  // muffled cotton: low bandpass, everything above ~2 kHz rolled off, slow swell in and long fade out
  const bp=AC.createBiquadFilter();bp.type='bandpass';bp.frequency.value=900+Math.random()*500;bp.Q.value=.45;
  const lp=AC.createBiquadFilter();lp.type='lowpass';lp.frequency.value=2000;lp.Q.value=.3;
  const g=AC.createGain();const dur=.55+Math.random()*.3;
  g.gain.setValueAtTime(0,T);g.gain.linearRampToValueAtTime(v,T+dur*.4);g.gain.linearRampToValueAtTime(v*.5,T+dur*.7);g.gain.linearRampToValueAtTime(0,T+dur);
  s.connect(bp).connect(lp).connect(g).connect(au.master);s.start(T,Math.random()*1.2,dur+.05);}
function footstep(fast){if(!AC)return;const T=AC.currentTime;stepSide^=1;
  const out=player.z<-3.5; // balcony tiles sound a bit brighter than the wooden floor
  const s=AC.createBufferSource();s.buffer=au.buf;const f=AC.createBiquadFilter();f.type='lowpass';f.frequency.value=(out?900:420)+Math.random()*120+stepSide*40;
  const g=AC.createGain();const v=(fast?.5:.34)*(.85+Math.random()*.3);
  g.gain.setValueAtTime(0,T);g.gain.linearRampToValueAtTime(v,T+.012);g.gain.exponentialRampToValueAtTime(.0001,T+.16);
  s.connect(f).connect(g).connect(au.master);s.start(T,Math.random()*1.5,.2);
  const o=AC.createOscillator(),og=AC.createGain();o.frequency.setValueAtTime(out?140:95,T);o.frequency.exponentialRampToValueAtTime(50,T+.09);
  og.gain.setValueAtTime(v*.5,T);og.gain.exponentialRampToValueAtTime(.0001,T+.1);o.connect(og).connect(au.master);o.start(T);o.stop(T+.12);}
/* ---------- the owner's journals, written in Notion: a book on the hutch shelves for every dream, and a dark-red mood notebook on the desk.
   Click a dream book and it is tipped out by its top, slid off the shelf and brought up to you, then opens like the guestbook;
   closing it puts it back. The mood notebook opens like the guestbook, on its newest entry. ---------- */
const JR={data:{},loading:{},books:[],anim:null,mood:null};
// the dream's tone → the colour of its cloth (and a light or dark title on the spine)
const DREAM_TONE={溫柔:{base:'#C9A3A6',lt:'235,210,210',dk:'90,55,60',fib:'240,220,220',fibDk:'80,50,55',ink:'#4A2E30'},
  奇幻:{base:'#9C8FB5',lt:'215,205,235',dk:'50,40,75',fib:'225,215,240',fibDk:'45,35,65',ink:'#2E2640'},
  不安:{base:'#3B4462',lt:'120,130,170',dk:'15,18,35',fib:'150,160,195',fibDk:'10,12,25',ink:'#E3D6B4'},
  清醒:{base:'#A5B6C4',lt:'225,235,242',dk:'60,75,90',fib:'230,238,245',fibDk:'55,70,85',ink:'#2C3A46'},
  '':{base:'#B3ACA2',lt:'225,220,212',dk:'70,64,58',fib:'230,226,218',fibDk:'60,55,50',ink:'#3A332C'}};
const toneOf=t=>DREAM_TONE[t]||DREAM_TONE[''];
// the dream album (a Notion page whose title has 相簿 in it: only the places dreamt of, no story) is bound like a photo album:
// charcoal linen with gold, thicker, with raised bands across the spine, and it stands beside the ceramic vase
const isAlbum=e=>/相簿/.test(e.title||'');
const ALBUM_TONE={base:'#2E2B28',lt:'125,116,104',dk:'10,9,8',fib:'150,140,125',fibDk:'8,7,6',ink:'#D8BE84'};
function jrLoad(kind){
  if(JR.data[kind])return Promise.resolve(JR.data[kind]);
  if(!GB_API)return Promise.resolve([]);
  if(!JR.loading[kind])JR.loading[kind]=fetch(GB_API+'/api/journal/'+kind,{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('http '+r.status);return r.json();})
    .then(d=>(JR.data[kind]=d.items||[]),e=>{JR.loading[kind]=null;throw e;});
  return JR.loading[kind];}
const jrImg=(id,v)=>GB_API+'/api/journal/img/'+encodeURIComponent(id)+(v?'?v='+encodeURIComponent(v):'');
// a book's pictures start loading the moment it is opened, all of them, not only when their page turns up
const jrPre=new Map();
function jrPreload(entries){let n=0;for(const e of entries||[])for(const b of e.blocks||[])if(b.t==='img'){const u=jrImg(b.id,b.v);
  if(LOW&&++n>4)return;   // light devices: only the first few pictures ahead of time; the rest load as their pages turn up
  if(!jrPre.has(u)){const im=new Image();im.decoding='async';im.src=u;jrPre.set(u,im);
    if(LOW)while(jrPre.size>8){const k=jrPre.keys().next().value;jrPre.delete(k);}}}}   // and never more than a handful held in memory
const jrDate=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(d||'');return m?`${+m[1]} 年 ${+m[2]} 月 ${+m[3]} 日`:'';};
function jrBlockHTML(b,text){
  const x=esc(text===undefined?b.x||'':text);
  if(b.t==='h')return `<div class="j-sub">${x}</div>`;
  if(b.t==='q')return `<div class="j-q">${x}</div>`;
  if(b.t==='li')return `<div class="j-li">${x}</div>`;
  if(b.t==='hr')return '<hr class="j-hr">';
  if(b.t==='img')return `<figure><img src="${esc(jrImg(b.id,b.v))}" alt="${esc(b.cap||'')}" decoding="async">${b.cap?`<figcaption>${esc(b.cap)}</figcaption>`:''}</figure>`;
  return `<p class="j-p">${x}</p>`;}
/* lay documents out on pages at the real page size: each document starts on a fresh page with its heading,
   blocks flow on; a paragraph too long for what is left of a page is split, carrying on over the page */
function jrFlow(docs){
  const ms=document.createElement('div');ms.className='bk-page bk-measure';ms.style.width=bk.pw+'px';ms.style.height=bk.ph+'px';
  ms.style.setProperty('--ph',bk.ph+'px');document.body.appendChild(ms);
  const inner=document.createElement('div');inner.className='bk-inner bk-j';ms.appendChild(inner);
  const fits=html=>{inner.innerHTML=html.replace(/<img src="[^"]*"/g,'<img');return inner.scrollHeight<=inner.clientHeight+1;};   // measured without the pictures' addresses (their box has a fixed height): otherwise working out the pages fetched and decoded every photo in the book at once, which made phones reload
  const pages=[];
  for(const doc of docs){
    let cur=doc.head||'';doc.firstPage=pages.length;
    for(const b of doc.blocks){
      const h=jrBlockHTML(b);
      if(fits(cur+h)){cur+=h;continue;}
      const splittable=b.t==='p'||b.t==='q'||b.t==='li';
      if(splittable){let text=[...(b.x||'')];
        while(text.length){let lo=0,hi=text.length;   // the longest start of it that still fits on this page
          while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(fits(cur+jrBlockHTML(b,text.slice(0,mid).join(''))))lo=mid;else hi=mid-1;}
          if(lo===0){if(cur){pages.push(cur);cur='';continue;}lo=Math.min(text.length,200);}   // a fresh page always takes something
          cur+=jrBlockHTML(b,text.slice(0,lo).join(''));text=text.slice(lo);
          if(text.length){pages.push(cur);cur='';}}
        continue;}
      if(cur)pages.push(cur);cur=h;}
    pages.push(cur);}
  ms.remove();
  return pages.map(html=>({type:'jpage',html}));}
function jrSlots(pages){bk.pages=pages;bk.slots=bk.single?pages.slice():[{type:'inside'}].concat(pages);}

/* ---- the mood notebook ---- */
const MOOD_SRC={label:'心情筆記',cover:NB_MOOD,
  plate:()=>`<div class="bk-inner bk-plate"><div class="bk-plate-box"><div class="bk-plate-t">內在房間</div><div class="bk-plate-s">心情筆記</div><div class="bk-plate-n">每一天的心情，<br>寫下來，就輕了一點。</div></div></div>`,
  load:()=>jrLoad('mood').then(d=>{jrPreload((JR.data.mood||[]).slice().reverse());return d;}),   // newest first: it opens on the newest entry
  paginate(){const items=JR.data.mood||[];
    if(!items.length){jrSlots([{type:'jpage',html:'<p class="bk-quiet">還沒有寫下任何心情。</p>'}]);return;}
    const docs=items.map(e=>({head:`<div class="j-h">${esc(e.title)}</div><div class="j-meta">${esc(jrDate(e.date))}</div>`,blocks:e.blocks||[]}));
    const pages=jrFlow(docs);this.last=docs[docs.length-1].firstPage;jrSlots(pages);},
  target(){const p=bk.pages[this.last||0];return bk.slots.indexOf(p);},   // opens on the newest entry
};
function openMood(){openBookUI(MOOD_SRC);}

/* ---- dream books ---- */
function dreamSrc(e,book){return {label:isAlbum(e)?e.title:'夢境紀錄・'+e.title,
  cover:isAlbum(e)?Object.assign({key:'album:'+e.id,title:[...e.title].slice(0,8).join(' '),sub:'夢 境 相 簿',ts:.8,album:true},ALBUM_TONE)
    :Object.assign({key:'dream:'+(e.tone||'-')+':'+e.id,title:[...e.title].slice(0,8).join(' '),sub:'夢 境 紀 錄',ts:.8},toneOf(e.tone)),
  plate:()=>`<div class="bk-inner bk-plate"><div class="bk-plate-box"><div class="bk-plate-t">${isAlbum(e)?'夢境相簿':'夢境紀錄'}</div><div class="bk-plate-s">${esc(e.title)}</div>${e.date?`<div class="bk-plate-n">${esc(jrDate(e.date))}</div>`:''}${e.tone?`<div class="bk-plate-tone">${esc(e.tone)}</div>`:''}</div></div>`,
  load:()=>{jrPreload([e]);return Promise.resolve();},
  paginate(){jrSlots(jrFlow([{head:`<div class="j-h">${esc(e.title)}</div><div class="j-meta">${[jrDate(e.date),e.tone].filter(Boolean).map(esc).join('・')}</div>`,blocks:e.blocks||[]}]));},
  target:()=>bk.single?0:1,   // opens on its first page
  onClose:()=>jrReturn(book)};}

// the spine: the title running down it (vertical writing), between two thin rules near head and foot
function spineTex(e,t,hh){
  const T=isAlbum(e)?ALBUM_TONE:toneOf(e.tone),W=96,H=Math.round(W*hh/t),c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d');
  g.fillStyle=T.base;g.fillRect(0,0,W,H);
  const R=rng(e.id.split('').reduce((a,ch)=>a*31+ch.charCodeAt(0)|0,7));
  for(let i=0;i<500;i++){g.fillStyle=R()<.5?`rgba(${T.lt},.08)`:`rgba(${T.dk},.10)`;g.fillRect(R()*W,R()*H,1+R()*2,1);}   // cloth
  g.fillStyle=T.ink;g.globalAlpha=.7;for(const y of isAlbum(e)?[H*.05,H*.065,H*.19,H*.205,H*.795,H*.81,H*.935,H*.95]:[H*.06,H*.075,H*.925,H*.94])g.fillRect(W*.15,y,W*.7,Math.max(1.5,W*.02));g.globalAlpha=1;   // an album has a gold rule either side of each raised band
  const chars=[...e.title].slice(0,14),fs=(isAlbum(e)?.62:.8)*Math.min(W*.62,(H*.72)/Math.max(chars.length,4));
  g.font=`600 ${fs}px "LXGW WenKai TC","Kaiti TC",serif`;g.textAlign='center';g.textBaseline='middle';g.fillStyle=T.ink;
  const y0=H*.5-(chars.length-1)*fs*1.08/2;chars.forEach((ch,i)=>g.fillText(ch,W/2,y0+i*fs*1.08));
  const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=renderer.capabilities.getMaxAnisotropy();return tex;}
// stand the dream books on the shelves: the lowest shelf first, oldest on the left, then the shelf above
function buildDreamBooks(items){
  for(const b of JR.books){scene.remove(b.g);const i=targets.indexOf(b.hit);if(i>=0)targets.splice(i,1);}
  JR.books=[];if(!HUTCH)return;
  const order=[0,1,2];   // fill from the lowest shelf up
  const rows=HUTCH.rows.map(r=>r.slice());
  rows[0][2]-=PH_BOX.W+.03;   // the photo box stands at the right end of the lowest shelf
  // albums stand at the right end of the middle shelf, right beside the ceramic vase; the other dreams fill the rest
  const albums=items.filter(isAlbum),dreams=items.filter(e=>!isAlbum(e));
  let ax=rows[1][2]+.045;
  const place=(e,y,x,hh,d,t,R)=>{
    const idx=JR.books.length,album=isAlbum(e),T=album?ALBUM_TONE:toneOf(e.tone),act={type:'dreambook',idx,label:album?e.title:'夢境紀錄・'+e.title};
    const g=new THREE.Group();g.position.set(x+t/2,y,HUTCH.zB+.03+d);scene.add(g);   // pivot: the bottom of the spine, at the shelf's front
    const cloth=mat(new THREE.Color(T.base).getHex(),.85);
    const body=add(rbox(t,hh,d,Math.min(t,d)*.25,6),cloth,0,hh/2,-d/2,g,{act});
    add(rbox(t-.006,hh-.01,d-.006,.002),mat(0xF3EBDA,.95),0,hh/2,-d/2-.004,g,{act,ray:false});   // page edges just inside the boards
    const sp=add(new THREE.PlaneGeometry(t*.92,hh*.96),new THREE.MeshToonMaterial({map:spineTex(e,t,hh),gradientMap:gradMap}),0,hh/2,.0006,g,{act,cast:false});
    sp.userData.noInk=true;
    if(album)for(const k of [.135,.865])add(rbox(t-.002,.011,.006,.003),cloth,0,hh*k,.001,g,{act,ray:false});   // the raised bands across the album's spine
    JR.books.push({g,e,hit:body,home:g.position.clone(),homeQ:g.quaternion.clone(),hh,d,t});};
  albums.forEach(e=>{const R=rng(e.id.split('').reduce((a,ch)=>a*31+ch.charCodeAt(0)|0,11)),t=.058,hh=HUTCH.height[1]*.8,d=.2;
    ax-=t;place(e,rows[1][0],ax,hh,d,t,R);ax-=.004;});
  if(albums.length)rows[1][2]=ax-.012;
  rows[1][2]=Math.min(rows[1][2],HUTCH.fx-LILY_DX-.075);   // the other dreams stop short of the daylily
  let row=0,x=rows[order[0]][1];
  dreams.forEach(e=>{
    const R=rng(e.id.split('').reduce((a,ch)=>a*31+ch.charCodeAt(0)|0,11));
    const len=jrLen(e);
    const t=Math.min(.05,.022+len/9000*.02+R()*.006);
    let [y,x0,x1]=rows[order[row]];
    if(x+t>x1){row++;if(row>=order.length)return;[y,x0,x1]=rows[order[row]];x=x0;}
    const hh=HUTCH.height[order[row]]*(.74+R()*.14),d=.15+R()*.04;
    place(e,y,x,hh,d,t,R);
    x+=t+.003+(R()<.12?.02:0);});}
// take a book down: tip it out by its top, slide it off the shelf, bring it up in front of you; then the book opens on screen
const _jq=new THREE.Quaternion(),_jq2=new THREE.Quaternion(),_jv=new THREE.Vector3(),_jy=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-Math.PI/2);
function openDream(idx){const b=JR.books[idx];if(!b||JR.anim)return;
  if(b.e.snap){JR.pending=b.e.id;toast('翻開中…');return;}   // a book from the snapshot: its text is still on the way; it opens the moment it arrives
  if(!b.coverMesh){   // the front board carries the same cover as the book that opens on screen (made only when first taken down)
    const tex=new THREE.CanvasTexture(notebookCover(false,dreamSrc(b.e,b).cover).canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=renderer.capabilities.getMaxAnisotropy();
    b.coverMesh=add(new THREE.PlaneGeometry(b.d-.002,b.hh-.002),new THREE.MeshToonMaterial({map:tex,gradientMap:gradMap}),b.t/2+.0007,b.hh/2,-b.d/2,b.g,{ray:false,cast:false});
    b.coverMesh.rotation.y=Math.PI/2;b.coverMesh.userData.noInk=true;}
  JR.anim={b,t0:performance.now(),mode:'out',p0:b.g.position.clone(),q0:b.g.quaternion.clone()};}
function jrReturn(b){if(!b)return;b.g.visible=true;b.g.scale.setScalar(1);b.g.quaternion.copy(b.homeQ);
  JR.anim={b,t0:performance.now(),mode:'back',p0:b.home.clone().add(new THREE.Vector3(0,0,b.d*.9)),q0:b.homeQ.clone()};}
const easeIO=x=>x<.5?2*x*x:1-Math.pow(-2*x+2,2)/2;
const sstep=(a,b,x)=>{x=Math.min(1,Math.max(0,(x-a)/(b-a)));return x*x*x*(x*(x*6-15)+10);};   // smootherstep: starts and ends at rest, no jolt
// how tall the closed cover will be on screen once the book is lifted (the same sums as bkMeasure)
function bkCoverPx(){const single=innerWidth<760,W=Math.min(innerWidth*.94,1040),H=Math.min(innerHeight*.84,700),pw=single?Math.min(W,H*.72):Math.min(W/2,H*.72);return Math.floor(pw/.72)+14;}
// screen rectangle of the book's front board
function jrCoverRect(b){b.g.updateMatrixWorld(true);const r=renderer.domElement.getBoundingClientRect();let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const [y,z] of [[0,0],[b.hh,0],[0,-b.d],[b.hh,-b.d]]){_jv.set(b.t/2,y,z).applyMatrix4(b.g.matrixWorld).project(camera);
    const sx=r.left+(_jv.x+1)/2*r.width,sy=r.top+(1-_jv.y)/2*r.height;x0=Math.min(x0,sx);x1=Math.max(x1,sx);y0=Math.min(y0,sy);y1=Math.max(y1,sy);}
  return {x:(x0+x1)/2,y:(y0+y1)/2,w:x1-x0,h:y1-y0};}
const JR_T=1.15;   // seconds from the shelf to in front of you
function jrTick(now){const A=JR.anim;if(!A)return;const b=A.b,g=b.g,t=(now-A.t0)/1000;
  if(A.mode==='out'){
    // one continuous movement, its stages overlapping: a fingertip tips the book out by its top, it slides off the shelf, and is carried up in front of you, turning its cover toward you
    const tip=.3*sstep(0,.3,t)*(1-sstep(.38,.9,t)),pull=sstep(.12,.6,t),fly=sstep(.36,JR_T,t);
    _jq2.copy(A.q0);g.quaternion.copy(A.q0);g.rotateX(tip);_jq2.copy(g.quaternion);
    const shelfPos=_jv.copy(A.p0).add(new THREE.Vector3(0,.025*pull,(b.d+.07)*pull));
    if(!A.D){const fov=camera.fov*Math.PI/180;A.D=b.hh*innerHeight/(2*Math.tan(fov/2)*.82*bkCoverPx());}   // close enough that the board is about 4/5 of the size it will be on screen
    _jq.copy(camera.quaternion).multiply(_jy);
    const dir=new THREE.Vector3();camera.getWorldDirection(dir);
    const target=camera.position.clone().addScaledVector(dir,A.D).sub(new THREE.Vector3(0,b.hh/2,-b.d/2).applyQuaternion(_jq));   // the board's centre on the middle of the view
    g.position.copy(shelfPos).lerp(target,fly);g.quaternion.copy(_jq2).slerp(_jq,fly);
    if(t>=JR_T){const rect=jrCoverRect(b);g.visible=false;JR.anim=null;const src=dreamSrc(b.e,b);src.from=rect;openBookUI(src);}}
  else{   // put back: slide in from the edge of the shelf
    const k=easeIO(Math.min(1,t/.4));g.position.copy(A.p0).lerp(b.home,k);if(t>=.4){g.position.copy(b.home);g.quaternion.copy(b.homeQ);JR.anim=null;}}}
// load both journals in the background once the room is up, so the shelf fills in by itself
// the length of a dream's text, which sets how thick its book is (the snapshot carries it, so the snapshot books match the real ones)
const jrLen=e=>typeof e.len==='number'?e.len:(e.blocks||[]).reduce((a,b)=>a+(b.x?b.x.length:0)+(b.t==='img'?300:0),0);
const jrSig=items=>items.map(e=>e.id+'|'+e.title+'|'+(e.tone||'')+'|'+jrLen(e)).join('/');
// the shelf straight away: the book list saved with the owner's last save (content.json), until the live list from Notion arrives
function jrFromSnap(snap){if(JR.data.dream||JR.snapSig||!Array.isArray(snap.dream)||!snap.dream.length)return;
  const items=snap.dream.map(e=>Object.assign({},e,{snap:true}));JR.snapSig=jrSig(items);buildDreamBooks(items);}
function jrStart(){jrLoad('dream').then(items=>{
    if(JR.snapSig&&jrSig(items)===JR.snapSig){const by={};items.forEach(e=>by[e.id]=e);for(const b of JR.books)if(by[b.e.id])b.e=by[b.e.id];}   // same books: just give them their text
    else buildDreamBooks(items);
    JR.snapSig=null;if(JR.pending!=null){const id=JR.pending;JR.pending=null;const i=JR.books.findIndex(b=>b.e.id===id);if(i>=0)openDream(i);}}).catch(()=>{});
  jrLoad('mood').catch(()=>{});}

// the mood notebook on the desk, beside the cherry dome: a closed dark-red hardback, like the guestbook
(function moodNotebook(){
  const nb=group(.2,.8,-2.955,Math.PI-.12,{type:'moodbook',label:'心情筆記'}),A=nb.userData.act;
  const cloth=mat(0x6B2A2C,.85),paperE=mat(0xF3EBDA,.95),BW=.21,BD=.29;
  const tex=new THREE.CanvasTexture(notebookCover(false,NB_MOOD).canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=renderer.capabilities.getMaxAnisotropy();
  add(rbox(BW,.006,BD,.002),cloth,0,.003,0,nb,{act:A});
  add(rbox(BW-.012,.02,BD-.01,.002),paperE,.004,.016,0,nb,{act:A});
  add(rbox(BW,.006,BD,.002),cloth,0,.029,0,nb,{act:A});
  add(rbox(.012,.032,BD,.004),cloth,BW/2-.004,.016,0,nb,{act:A});
  const top=add(new THREE.PlaneGeometry(BW-.004,BD-.004),mat(0xffffff,.9,{map:tex}),.001,.0325,0,nb,{act:A,cast:false});top.rotation.set(-Math.PI/2,0,Math.PI);
  add(new THREE.BoxGeometry(.01,.002,.06),mat(0xC9A35E,.6),.04,.0005,BD/2+.025,nb,{ray:false,cast:false});})();   // a gold ribbon marker

// a mushroom desk lamp beside the mood notebook: an amber-to-orange glass dome with a brass finial, brass rod into a turned walnut stem and foot, a pull chain
const DL={x:-.36,y:.8,z:-2.975},dlAct={type:'dlamp',label:'檯燈'};
let dlampOn=false;
const dlGlow={value:0};
const dlDomeMat=new THREE.MeshToonMaterial({vertexColors:true,gradientMap:gradMap,side:THREE.DoubleSide,fog:false});
dlDomeMat.onBeforeCompile=sh=>{sh.uniforms.uGlow=dlGlow;sh.fragmentShader='uniform float uGlow;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=vColor.rgb*uGlow;');};   // lit, the glass glows in its own colours
{const walnut=mat(0x5E3524,.55),brass=mat(0xC9A35E,.3);
 const lathe=(pts,seg=40)=>new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(p[0],p[1])),seg);
 add(lathe([[0,0],[.072,0],[.078,.006],[.079,.02],[.074,.031],[.06,.036],[0,.036]]),walnut,DL.x,DL.y,DL.z,scene,{act:dlAct});      // the round wooden foot
 add(lathe([[0,0],[.022,0],[.034,.016],[.032,.034],[.016,.05],[.012,.056],[0,.056]],28),walnut,DL.x,DL.y+.034,DL.z,scene,{act:dlAct});   // the turned knob
 add(new THREE.CylinderGeometry(.012,.013,.11,20),walnut,DL.x,DL.y+.09+.055,DL.z,scene,{act:dlAct});                                 // wooden stem
 add(new THREE.CylinderGeometry(.015,.015,.008,20),brass,DL.x,DL.y+.204,DL.z,scene,{act:dlAct});                                       // brass collar
 add(new THREE.CylinderGeometry(.005,.005,.055,12),brass,DL.x,DL.y+.235,DL.z,scene,{act:dlAct});                                      // brass rod
 // the glass dome: a soft half-dome flaring a little at the rim; golden at the crown, deepening to orange-red at the rim
 const g=lathe([[.112,0],[.114,.006],[.112,.022],[.104,.05],[.088,.077],[.064,.098],[.034,.11],[0,.114]],48),P=g.attributes.position,col=[],cTop=new THREE.Color(0xF0AE48),cBot=new THREE.Color(0xC9461E),c=new THREE.Color();
 for(let i=0;i<P.count;i++){const t=P.getY(i)/.114;c.copy(cBot).lerp(cTop,Math.pow(t,.8));col.push(c.r,c.g,c.b);}
 g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
 const dome=add(g,dlDomeMat,DL.x,DL.y+.258,DL.z,scene,{act:dlAct,cast:false});dome.userData.noInk=true;
 add(new THREE.SphereGeometry(.009,14,10),brass,DL.x,DL.y+.258+.118,DL.z,scene,{act:dlAct});                                          // finial
 add(new THREE.CylinderGeometry(.006,.012,.008,14),brass,DL.x,DL.y+.258+.112,DL.z,scene,{act:dlAct});
 add(new THREE.CylinderGeometry(.0012,.0012,.07,4),brass,DL.x+.07,DL.y+.226,DL.z+.02,scene,{act:dlAct,cast:false});                     // pull chain
 add(new THREE.SphereGeometry(.0045,10,8),brass,DL.x+.07,DL.y+.19,DL.z+.02,scene,{act:dlAct,cast:false});}
const dlLight=new THREE.PointLight(0xffa860,0,3.4,1.4);dlLight.position.set(DL.x,DL.y+.24,DL.z+.03);scene.add(dlLight);
jrStart();

// ---------- keeping the visit smooth ----------
// is a spot (with a radius) inside what the camera sees right now?
const _fr=new THREE.Frustum(),_frM=new THREE.Matrix4(),_frS=new THREE.Sphere();let _frT=-1;
function onScreen(p,r){if(_frT!==frame.n){_frT=frame.n;camera.updateMatrixWorld();_frM.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);_fr.setFromProjectionMatrix(_frM);}
  return _fr.intersectsSphere(_frS.set(p,r));}
// the mountain world is only ever seen through the mountain window: when the window is off screen, none of it is drawn
const MWIN=new THREE.Box3(new THREE.Vector3(MW.x1,MW.y1,-3.74),new THREE.Vector3(MW.x2,MW.y2,-3.6));let mtnList=[],mtnT=-1e9,mtnShown=true;
function mountainCull(now){
  if(now-mtnT>2000){mtnT=now;mtnList=[];scene.traverse(o=>{const m=o.material;if(m&&!Array.isArray(m)&&m.stencilWrite&&m.stencilFunc===THREE.EqualStencilFunc&&m.stencilRef===1)mtnList.push(o);});mtnShown=null;}   // re-gathered now and then: the magic tree and the butterflies come and go
  onScreen(TV_POS,0);const see=_fr.intersectsBox(MWIN);
  if(see!==mtnShown){mtnShown=see;for(const o of mtnList){if(see)o.layers.enable(0);else o.layers.disable(0);}}}
// resolution follows how the device copes: if frames take too long, draw a little coarser; when there is room again, sharpen back
// walking round: phones up to 1.6, never below 1; holding something up close (cap lettering, the spring couplet), sharper still
const DPR_MAX=Math.min(devicePixelRatio,LOW?1.6:1.75),DPR_MIN=Math.min(DPR_MAX,LOW?1:.8);
const DPR_FMAX=Math.min(devicePixelRatio,MOBILE?2:LOW?1.75:2),DPR_FMIN=Math.min(DPR_FMAX,LOW?1.4:1.2);   // phones: at most 2× while holding a work (2.4× ran Safari on iPhone out of graphics memory and reloaded the page)
let dprNow=DPR_MAX,ftAvg=16,dprT=0,dprFocus=false;
function setDpr(v){dprNow=v;renderer.setPixelRatio(v);renderer.setSize(innerWidth,innerHeight,false);
  if(typeof flU!=='undefined')flU.uPR.value=v;if(typeof ffU!=='undefined')ffU.uPR.value=v;}
function adaptRes(now,dtMs){if(dtMs>0&&dtMs<200)ftAvg+=(dtMs-ftAvg)*.05;
  const f=!!(INSP.on&&INSP.dir>=0),hi=f?DPR_FMAX:DPR_MAX,lo=f?DPR_FMIN:DPR_MIN;
  if(f!==dprFocus){dprFocus=f;dprT=now;ftAvg=FRAME_MS||16;adaptRes.ok=0;const v=f?(LOW?Math.min(hi,Math.max(dprNow,lo)+.2):hi):Math.min(dprNow,hi);if(Math.abs(v-dprNow)>.01)setDpr(v);return;}   // light devices step up a little when picking up, then sharpen only if it keeps up   // picking up or putting down: switch straight away
  if(now-dprT<2000)return;dprT=now;
  const T=FRAME_MS||16.7;adaptRes.ok=ftAvg<T*1.14?(adaptRes.ok||0)+1:0;   // sharpen back only after a few calm checks in a row: every change reallocates the whole canvas
  let next=dprNow;if(ftAvg>T*1.44)next=Math.max(lo,dprNow-.2);else if(adaptRes.ok>=(LOW?4:2))next=Math.min(hi,dprNow+.1);   // a 60 Hz screen never beats 16.7 ms, so "keeping up" is anything under 19
  next=Math.min(hi,Math.max(lo,next));
  if(Math.abs(next-dprNow)>.01){setDpr(next);adaptRes.ok=0;}}
// warm up the GPU ahead of time: compile every shader and upload every texture in the background (while the visitor is still reading
// the intro), so turning round or picking something up the first time does not stall. Done again as late arrivals (works, shirts) load.
const _warmTex=new Set();let warmBusy=false;
const _shSp=new THREE.Sphere();
function trimShadows(){   // things smaller than a cup (under 5 cm across the middle) cast no shadow: you could hardly see it, and each one costs a pass in the shadow map
  scene.traverse(o=>{if(!o.isMesh||!o.castShadow||o.isInstancedMesh||o.userData.keepShadow)return;const g=o.geometry;if(!g||!g.attributes.position)return;if(!g.boundingSphere)g.computeBoundingSphere();
    _shSp.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);if(_shSp.radius<.05)o.castShadow=false;});
  renderer.shadowMap.needsUpdate=true;}
function prewarm(){if(LOW&&(inSpace||frame.freed))return;trimShadows();if(warmBusy)return;warmBusy=true;
  const par=renderer.compileAsync&&renderer.extensions.has('KHR_parallel_shader_compile'),p=par?renderer.compileAsync(scene,camera):new Promise(res=>{renderer.compile(scene,camera);res();});   // in parallel where the GPU driver allows it
  p.catch(()=>{}).then(()=>{const todo=[];scene.traverse(o=>{const ms=o.material?(Array.isArray(o.material)?o.material:[o.material]):[];
      for(const m of ms)for(const k of ['map','alphaMap','bumpMap','normalMap','emissiveMap','gradientMap'])if(m[k]&&m[k].isTexture&&!_warmTex.has(m[k])&&m[k].image&&!m[k].isVideoTexture){_warmTex.add(m[k]);todo.push(m[k]);}});
    const step=()=>{const t0=performance.now();while(todo.length&&performance.now()-t0<8){try{renderer.initTexture(todo.shift());}catch(e){}}   // a few at a time, never more than ~8 ms per go
      if(todo.length)setTimeout(step,30);else warmBusy=false;};step();});}
[400,4000,10000,20000].forEach(ms=>setTimeout(prewarm,ms));
setTimeout(loadModels,1500);   // the heavier model data comes once the room is up
/* ---------- a work you can walk into (收藏格 8 的聚光燈裝置): the room is set aside and only that space is drawn ---------- */
// each work's space is its own file, fetched only when you go in (and let go of again when you come out), so the room never carries them all
const SPACE_FILES={SpotlightSpace:'spaces/spotlight.js?v=2026-11-24b',FreedomSpace:'spaces/freedom.js?v=2026-11-24r',GrasslandSpace:'spaces/grassland.js?v=2026-12-17b'};
function loadSpace(key){if(window[key])return Promise.resolve(window[key]);
  return loadSpace[key]||(loadSpace[key]=new Promise((ok,no)=>{const sc=document.createElement('script');sc.src=SPACE_FILES[key];sc.onload=()=>window[key]?ok(window[key]):no(new Error('space'));sc.onerror=()=>{loadSpace[key]=null;no(new Error('space'));};document.head.appendChild(sc);}));}
// light devices: while you are inside a work, the room is not drawn at all; its pictures, shapes and shadow are let go from the graphics card
// (the space gets that room instead) and come back on their own the first time the room is drawn again, under the fade
function roomRelease(){if(!LOW)return;const T=new Set(),G=new Set();
  scene.traverse(o=>{texOf(o,t=>{if(!t.isRenderTargetTexture)T.add(t);});if(o.geometry)G.add(o.geometry);});
  T.forEach(t=>t.dispose());G.forEach(g=>g.dispose());scene.traverse(o=>{if(o.isLight&&o.shadow&&o.shadow.map){o.shadow.map.dispose();o.shadow.map=null;}});_warmTex.clear();}
function enterSpace(key){if(inSpace||spaceBusy)return;if(!window[key]){spaceBusy=true;$('#spaceFade').style.opacity=1;loadSpace(key).then(()=>{spaceBusy=false;enterSpace(key);}).catch(()=>{spaceBusy=false;$('#spaceFade').style.opacity=0;toast('作品空間載入失敗，請再試一次');});return;}
  const SP=window[key];spaceBusy=true;
  startAudio();
  $('#spaceFade').style.opacity=1;
  setTimeout(()=>{if(INSP.on)inspClose();if(modalOpen&&!INSP.on)closeModal();
    spaceSave={yaw:player.yaw,pitch:player.pitch};player.yaw=SP.startYaw||0;player.pitch=0;
    if(AC&&au.master){au.master.gain.cancelScheduledValues(AC.currentTime);au.master.gain.setTargetAtTime(0,AC.currentTime,.3);}   // the room's own sounds fall away
    if(AC&&!spaceOut){spaceOut=AC.createGain();spaceOut.connect(AC.destination);}
    if(spaceOut)spaceOut.gain.value=soundOn?1:0;
    roomRelease();SP.enter({THREE,ac:AC,out:spaceOut});spaceKey=key;inSpace=true;document.body.classList.add('inspace');
    $('#spaceExit').hidden=false;$('#hover').hidden=true;
    setTimeout(()=>{$('#spaceFade').style.opacity=0;spaceBusy=false;tryLock();toast((SP.exitHint||['點「離開作品」回到房間','按 Esc 回到房間'])[isTouch?0:1]);
      const n=$('#spaceNote');n.style.opacity=1;clearTimeout(n.t);n.t=setTimeout(()=>n.style.opacity=0,5000);},250);},750);}
function exitSpace(){if(!inSpace||spaceBusy)return;spaceBusy=true;$('#spaceFade').style.opacity=1;
  setTimeout(()=>{const SPx=window[spaceKey];SPx.exit();if(SPx.dispose)SPx.dispose();inSpace=false;renderer.shadowMap.needsUpdate=true;setTimeout(prewarm,1200);hovered=null;$('#hover').hidden=true;$('#spaceNote').style.opacity=0;spaceKey=null;document.body.classList.remove('inspace');$('#spaceExit').hidden=true;
    player.yaw=spaceSave.yaw;player.pitch=spaceSave.pitch;applySound();
    setTimeout(()=>{$('#spaceFade').style.opacity=0;spaceBusy=false;},150);},750);}
$('#spaceExit').addEventListener('click',e=>{e.stopPropagation();exitSpace();});
function spaceFrame(dt){const SP=window[spaceKey];
  let mx=0,mz=0;if(!spaceBusy){mx=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0)+joy.x;mz=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)-joy.y;const l=Math.hypot(mx,mz);if(l>1){mx/=l;mz/=l;}}
  crouch=lerp(crouch,(keys.KeyC||touchCrouch)?1:0,1-Math.pow(.006,dt));
  const inp={mx,mz,yaw:player.yaw,pitch:player.pitch,crouch,run:!!(keys.ShiftLeft||keys.ShiftRight)},pose=SP.tick(dt,inp);
  if(pose&&pose.leave)exitSpace();
  inspTick(dt);   // the frame you were holding finishes going back to its pod
  SP.render(renderer,camera,pose,inp);
  {const a=SP.pick&&!spaceBusy&&!modalOpen?(locked?pick(center):(!isTouch?pick(mouse):null)):null;hovered=a;const el=$('#hover');   // a work's space can have things to touch (e.g. the drawer in 「自由」)
   if(!a)el.hidden=true;else{el.hidden=false;el.querySelector('.n').textContent=a.label;const he=el.querySelector('.h');he.textContent=a.hint||'';he.hidden=!a.hint;}}}
/* ---------- 作品的圖片分級（所有裝置）：放在櫃子、盒子裡的作品，遠遠看只用小圖；拿起來才換成清楚的大圖，放下就把大圖還回去 ----------
   the T-shirts, the photos, the graphic works and the cap alone held ~400 MB of pictures on a phone, which is what made Safari reload the page.
   Each picture keeps its original (an <img> the browser can let go of, or the canvas its maker drew on); what goes to the graphics card
   is a copy at the size it is needed: 256 px on the shelf, 512 px for a pile in your hands, 1024 px for the one thing you are looking at. */
const TLOD={small:MOBILE?256:LOW?512:768,mid:MOBILE?512:1024,full:LOW?Math.min(TEXMAX,1024*(MOBILE?1:1.5)):TEXMAX};   // computers with their own graphics card too (they held ~600 MB of work pictures at full size): a little sharper on the shelf, full size in your hands
const _texNU=Object.getOwnPropertyDescriptor(THREE.Texture.prototype,'needsUpdate').set;let _lodIn=false;
function lodReg(t){const u=t.userData;if(u.lod)return true;if(u.noLod||t.isVideoTexture||t.isDataTexture||t.isCompressedTexture||t.isRenderTargetTexture||t.isCubeTexture)return false;
  const im=t.image;if(!im||!(im.width>0)||!(im instanceof HTMLImageElement||im instanceof HTMLCanvasElement||(window.ImageBitmap&&im instanceof ImageBitmap)))return false;
  if(im instanceof HTMLImageElement&&!im.complete)return false;
  if(Math.max(im.width,im.height)<=TLOD.small){u.noLod=true;return false;}
  const L=u.lod={src:im,max:0,cv:null,ext:0,off:false};
  Object.defineProperty(t,'needsUpdate',{configurable:true,set(v){   // its maker redrew or replaced the picture: follow it
    if(v===true&&!_lodIn&&!L.off){if(t.image!==L.cv&&t.image!==L.src){const o=L.cv||L.src;if(!o||o.width!==t.image.width||o.height!==t.image.height)t.dispose();L.src=t.image;L.max=0;lodKey='';}   // a new picture (e.g. the real one after a placeholder)
      else if(++L.ext>4){L.off=true;const ow=t.image.width,oh=t.image.height;t.image=L.src;if(ow!==L.src.width||oh!==L.src.height)t.dispose();}   // redrawn again and again (something that moves): leave it be
      else if(t.image===L.cv&&L.max){const m=L.max;L.max=0;lodSet(t,m);return;}}
    _texNU.call(t,v);}});
  return true;}
function lodSet(t,max){const L=t.userData.lod;if(!L||L.off||L.max===max)return;
  const im=L.src,W=im.width,H=im.height;if(!(W>0))return;const k=Math.min(1,max/Math.max(W,H)),ow=t.image&&t.image.width,oh=t.image&&t.image.height;
  let next=im;if(k<1){const w=Math.max(1,Math.round(W*k)),h=Math.max(1,Math.round(H*k));if(!L.cv)L.cv=document.createElement('canvas');
    if(L.cv.width!==w||L.cv.height!==h){L.cv.width=w;L.cv.height=h;}else L.cv.getContext('2d').clearRect(0,0,w,h);
    try{L.cv.getContext('2d').drawImage(im,0,0,w,h);}catch(e){return;}next=L.cv;}
  else if(L.cv){L.cv.width=L.cv.height=1;L.cv=null;}   // full size: the copy is not needed any more
  L.max=max;if(ow!==next.width||oh!==next.height)t.dispose();   // a different size needs a fresh slot on the graphics card (the old one is let go)
  t.image=next;_lodIn=true;t.needsUpdate=true;_lodIn=false;}
const texOf=(o,f)=>{const ms=o.material?(Array.isArray(o.material)?o.material:[o.material]):[];for(const m of ms){for(const k in m)if(m[k]&&m[k].isTexture)f(m[k]);if(m.uniforms)for(const k in m.uniforms){const v=m.uniforms[k].value;if(v&&v.isTexture)f(v);}}};
let lodKey='',lodT=0;
function lodTick(now){if(!TLOD||now-lodT<500)return;lodT=now;
  const cur=INSP.on?INSP.cur:null,pb=WK.photobox&&WK.photobox.obj,top=cur===WK.photobox&&pb&&pb.cards?pb.cards.filter(c=>c.order<2).map(c=>c.id).join('+'):'';
  const key=(cur?cur.id:'')+'|'+top+'|'+renderer.info.memory.textures;
  if(key===lodKey&&now-(lodTick.all||0)<6000)return;lodKey=key;lodTick.all=now;
  const want=new Map();
  const roots=new Set();for(const id in WK){const w=WK[id];if(w.obj&&w.obj.root)roots.add(w.obj.root);}
  const shared=new Set(),walk=o=>{if(roots.has(o))return;texOf(o,t=>shared.add(t));for(const c of o.children)walk(c);};walk(scene);   // also on the room's own things (the linen of the box is the linen of the cushions): left alone
  for(const r of roots)r.traverse(o=>texOf(o,t=>{if(!want.has(t)&&!shared.has(t))want.set(t,TLOD.small);}));
  if(cur&&cur.obj&&cur.obj.root){const set=new Set();cur.obj.root.traverse(o=>texOf(o,t=>{if(want.has(t))set.add(t);}));
    const n=[...set].filter(t=>lodReg(t)).length,lv=n<=6?TLOD.full:TLOD.mid;set.forEach(t=>want.set(t,lv));
    if(cur===WK.photobox&&pb.cards)pb.cards.forEach(c=>{if(c.order<2)c.g.root.traverse(o=>texOf(o,t=>want.set(t,TLOD.full)));});}   // the photo on top (and the next one) sharp
  for(const [t,max] of want)if(lodReg(t))lodSet(t,max);}
/* ---------- 合併不會動的家具（所有裝置）：同一種材質、不會動的東西，一起畫成一件，每格畫面要下的繪製指令少很多 ----------
   The originals stay where they are, hidden (clicking and walking into them work as before); the merged copy draws them.
   Every frame each original is checked: if something moves it (a cupboard door opening), swaps its look, or shows/hides it,
   it leaves its batch and is drawn on its own again from then on. */
const BATCH={groups:[],items:[],done:false,t:0};
const MAT_OBC=THREE.Material.prototype.onBeforeCompile;
function matSig(m){   // two materials that would look exactly the same get the same signature (most of the room's things each made their own copy)
  if(m.onBeforeCompile!==MAT_OBC||m.customProgramCacheKey!==THREE.Material.prototype.customProgramCacheKey||m.isShaderMaterial)return m.uuid;
  const t=x=>x&&x.isTexture?x.uuid:x&&x.isColor?x.getHexString():typeof x==='number'?+x.toFixed(4):x;
  return [m.type,m.side,m.vertexColors,m.flatShading,m.transparent,m.opacity,m.alphaTest,m.depthWrite,m.depthTest,m.blending,m.fog,m.toneMapped,m.wireframe,m.polygonOffset,m.polygonOffsetFactor,m.polygonOffsetUnits,m.colorWrite,
    'color','emissive','emissiveIntensity','roughness','metalness','map','normalMap','roughnessMap','metalnessMap','emissiveMap','bumpMap','bumpScale','alphaMap','aoMap','envMap','envMapIntensity','lightMap','specular','shininess','sheen','clearcoat','transmission','ior','normalScale'].map(k=>typeof k==='string'&&k in m?t(m[k]&&m[k].isVector2?m[k].x+','+m[k].y:m[k]):t(k)).join('|');}
function batchStatic(){if(BATCH.done)return;BATCH.done=true;
  const roots=new Set();for(const id in WK){const w=WK[id];if(w.obj&&w.obj.root)roots.add(w.obj.root);}
  const OBR=THREE.Object3D.prototype.onBeforeRender,OK_ATTR=['position','normal','uv','uv1','color'],cand=new Map();
  scene.updateMatrixWorld(true);
  const walk=o=>{if(roots.has(o)||!o.visible||o.userData.noBatch)return;
    if(o.isMesh&&!o.isInstancedMesh&&!o.isSkinnedMesh&&o.layers.mask===1&&o.material&&!Array.isArray(o.material)&&!o.material.stencilWrite&&o.onBeforeRender===OBR&&o.frustumCulled&&!o.material.transparent){
      const g=o.geometry,A=g&&g.attributes,names=A?Object.keys(A).sort():[];
      if(A&&A.position&&A.normal&&!Object.keys(g.morphAttributes).length&&g.drawRange.start===0&&g.drawRange.count===Infinity&&names.every(n=>OK_ATTR.includes(n))&&A.position.count<20000){
        const key=matSig(o.material)+'|'+names.map(n=>n+A[n].itemSize).join(',')+'|'+(g.index?1:0)+'|'+o.castShadow+o.receiveShadow+'|'+o.renderOrder;
        if(!cand.has(key))cand.set(key,[]);cand.get(key).push(o);}}
    for(const c of o.children)walk(c);};
  walk(scene);
  for(const list of cand.values()){if(list.length<2)continue;
    const G={mat:list[0].material.clone(),mesh:null,items:[]};G.mat.name='batch';   // its own copy: changing any one original's look never changes the others
    for(const o of list){const it={o,G,mat:o.material,sig:matSig(o.material),mw:o.matrixWorld.clone(),geo:o.geometry,chain:[]};for(let p=o.parent;p&&p!==scene;p=p.parent)it.chain.push(p);G.items.push(it);BATCH.items.push(it);}
    batchBuild(G);BATCH.groups.push(G);}}
function batchBuild(G){
  if(G.mesh){scene.remove(G.mesh);G.mesh.geometry.dispose();G.mesh=null;}
  const its=G.items.filter(it=>!it.out);if(its.length<2){its.forEach(batchOut);return;}
  const g0=its[0].geo,names=Object.keys(g0.attributes),indexed=!!g0.index;let nv=0,ni=0;
  for(const it of its){nv+=it.geo.attributes.position.count;ni+=indexed?it.geo.index.count:0;}
  const out={};for(const n of names)out[n]=new Float32Array(nv*g0.attributes[n].itemSize);
  const idx=indexed?(nv>65535?new Uint32Array(ni):new Uint16Array(ni)):null,v=new THREE.Vector3(),nm=new THREE.Matrix3();let vo=0,io=0;
  for(const it of its){const g=it.geo,M=it.o.matrixWorld,c=g.attributes.position.count,flip=M.determinant()<0;nm.getNormalMatrix(M);
    for(const n of names){const a=g.attributes[n],sz=a.itemSize,arr=out[n];
      for(let i=0;i<c;i++){const j=(vo+i)*sz;
        if(n==='position'){v.fromBufferAttribute(a,i).applyMatrix4(M);arr[j]=v.x;arr[j+1]=v.y;arr[j+2]=v.z;}
        else if(n==='normal'){v.fromBufferAttribute(a,i).applyMatrix3(nm).normalize();arr[j]=v.x;arr[j+1]=v.y;arr[j+2]=v.z;}
        else{arr[j]=a.getX(i);if(sz>1)arr[j+1]=a.getY(i);if(sz>2)arr[j+2]=a.getZ(i);if(sz>3)arr[j+3]=a.getW(i);}}}
    if(indexed){const I=g.index;for(let k=0;k<I.count;k+=3){const a0=I.getX(k)+vo,a1=I.getX(k+1)+vo,a2=I.getX(k+2)+vo;idx[io++]=a0;idx[io++]=flip?a2:a1;idx[io++]=flip?a1:a2;}}
    else if(flip){for(const n of names){const sz=g.attributes[n].itemSize,arr=out[n];for(let t=0;t+2<c;t+=3)for(let k=0;k<sz;k++){const p1=(vo+t+1)*sz+k,p2=(vo+t+2)*sz+k,x=arr[p1];arr[p1]=arr[p2];arr[p2]=x;}}}   // mirrored: turn the triangles back the right way round
    vo+=c;}
  const geo=new THREE.BufferGeometry();for(const n of names){const a0=g0.attributes[n];geo.setAttribute(n,new THREE.BufferAttribute(out[n],a0.itemSize));}
  if(idx)geo.setIndex(new THREE.BufferAttribute(idx,1));geo.computeBoundingSphere();
  const m=new THREE.Mesh(geo,G.mat),o0=its[0].o;m.castShadow=o0.castShadow;m.receiveShadow=o0.receiveShadow;m.renderOrder=o0.renderOrder;
  m.matrixAutoUpdate=false;m.updateMatrix();m.raycast=()=>{};m.userData.noBatch=true;scene.add(m);G.mesh=m;
  for(const it of its){it.o.visible=false;it.mw.copy(it.o.matrixWorld);it.vis=it.chain.map(p=>p.visible);it.geo.dispose();}}   // the originals' own copies on the graphics card are let go (they come back by themselves if one is drawn alone again)
function batchOut(it){if(it.out)return;it.out=true;it.o.visible=true;}
function batchCheck(){if(!BATCH.items.length)return;let dirty=null;
  for(const it of BATCH.items){if(it.out)continue;const o=it.o;
    let moved=o.visible||!o.parent||o.material!==it.mat||o.geometry!==it.geo||o.layers.mask!==1||!o.matrixWorld.equals(it.mw);
    if(!moved)for(let k=0;k<it.chain.length;k++)if(it.chain[k].visible!==it.vis[k]){moved=true;break;}
    if(moved){const wasShown=o.visible;batchOut(it);if(!wasShown&&o.parent){let v=true;for(const p of it.chain)if(!p.visible){v=false;break;}o.visible=true;}(dirty||(dirty=new Set())).add(it.G);}}
  if(performance.now()-BATCH.t>400){BATCH.t=performance.now();   // its look changed (a lamp's shade glowing when switched on): it leaves the batch
    for(const it of BATCH.items)if(!it.out&&matSig(it.mat)!==it.sig){batchOut(it);(dirty||(dirty=new Set())).add(it.G);}}
  if(dirty)dirty.forEach(batchBuild);}
// ?fps=1 in the address: a small readout in the corner (frames a second, the slowest frame lately, draw calls and triangles per frame,
// screen sharpness), for checking how a phone copes in each corner of the room. Visitors never see it.
const PERF=/[?&](fps=1|perf)\b/.test(location.search)?{el:null,n:0,t0:0,worst:0,calls:0,tris:0,memT:0,mem:''}:null;
// how much the room is holding in graphics memory (pictures and shapes), worked out now and then: shown in the readout, to see which step makes it jump
function gpuMem(){const seen=new Set();let tb=0,gb=0;const P=renderer.properties;
  const tex=t=>{if(!t||!t.isTexture||seen.has(t))return;seen.add(t);if(!P.get(t).__webglInit)return;const im=t.image;let w=0,h=0,d=1;
    if(im){if(Array.isArray(im)){w=(im[0]||{}).width||0;h=(im[0]||{}).height||0;d=6;}else{w=im.width||im.videoWidth||0;h=im.height||im.videoHeight||0;}}
    const bpp=t.type===THREE.HalfFloatType?8:t.type===THREE.FloatType?16:t.format===THREE.RedFormat?1:4;tb+=w*h*bpp*d*(t.generateMipmaps&&t.minFilter!==THREE.LinearFilter&&t.minFilter!==THREE.NearestFilter?1.33:1);};
  scene.traverse(o=>{const g=o.geometry;if(g&&!seen.has(g)){seen.add(g);for(const k in g.attributes)gb+=g.attributes[k].array.byteLength;if(g.index)gb+=g.index.array.byteLength;}
    const ms=o.material?(Array.isArray(o.material)?o.material:[o.material]):[];for(const m of ms){for(const k in m)if(m[k]&&m[k].isTexture)tex(m[k]);if(m.uniforms)for(const k in m.uniforms){const v=m.uniforms[k].value;if(v&&v.isTexture)tex(v);}}});
  return {tex:tb/1e6,geo:gb/1e6};}
if(PERF)window.__room={get birdMesh(){let m=null;scene.traverse(o=>{if(o.isMesh&&o.geometry.attributes.position&&o.geometry.attributes.position.count===192&&!o.geometry.index)m=o;});return m;},interact,BATCH,batchStatic,renderer,scene,camera,WK,player,inspOpen,inspClose,enterSpace,exitSpace,gpuMem,get inSpace(){return inSpace;},get INSP(){return INSP;},sun,SUNP,wx,S,SEAEV,REALWX,wxFromReal,get sunLit(){return sunLit;}};   // for checking from the browser's console
if(PERF){PERF.el=document.createElement('div');PERF.el.style.cssText='position:fixed;left:8px;top:8px;z-index:60;font:12px/1.5 ui-monospace,Menlo,monospace;color:#fff;background:rgba(0,0,0,.62);padding:6px 9px;border-radius:6px;pointer-events:none;white-space:pre';
  document.body.appendChild(PERF.el);renderer.info.autoReset=false;}
function perfTick(now,ms){if(!PERF)return;PERF.n++;PERF.worst=Math.max(PERF.worst,ms);const i=renderer.info.render;PERF.calls=Math.max(PERF.calls,i.calls);PERF.tris=Math.max(PERF.tris,i.triangles);renderer.info.reset();
  if(now-PERF.t0<1000)return;const fps=PERF.n*1000/(now-PERF.t0);
  PERF.el.textContent=`${fps.toFixed(0)} fps　最慢 ${PERF.worst.toFixed(0)} ms\n繪製 ${PERF.calls} 次　${(PERF.tris/1e6).toFixed(2)}M 三角形\n畫質 ${renderer.getPixelRatio().toFixed(2)}×　${LOW?'輕量模式':'完整模式'}　${GPU_NAME.replace(/^ANGLE \(|\)$/g,'').slice(0,40)}${inSpace?'　作品空間':''}\n${PERF.mem}`;
  if(now-PERF.memT>3000){PERF.memT=now;const m=gpuMem(),M=renderer.info.memory,hp=performance.memory?'　JS '+Math.round(performance.memory.usedJSHeapSize/1e6)+' MB':'';PERF.mem=`圖片 ${M.textures} 張 約 ${m.tex.toFixed(0)} MB　形狀 ${M.geometries} 個 約 ${m.geo.toFixed(0)} MB${hp}`;}
  PERF.el.style.color=fps<30?'#ffb4a8':fps<50?'#ffe08a':'#fff';PERF.t0=now;PERF.n=0;PERF.worst=0;PERF.calls=0;PERF.tris=0;}
// phones draw at most 30 times a second (half the work, half the heat: a hot iPhone slows down and Safari runs out of room sooner);
// when nobody has touched the screen for a while (reading, looking), 20 times a second. Computers keep their full rate.
const FRAME_MS=MOBILE?1000/30:0,IDLE_MS=1000/20;window.__FRAME_MS=FRAME_MS||1000/60;   // the walk-in spaces judge their own frame time against this
function frame(now){
  if((!WARMUP.ready||SOFT_GL)&&!started){requestAnimationFrame(frame);return;}   // 著色程式還在背景編譯：先不畫（見下面的 WARMUP）；沒有顯示卡的電腦：等按了「進入房間」才畫
  if(FRAME_MS){if(joy.x||joy.y)frame.live=now;const idle=now-(frame.live||0)>15000&&!INSP.on&&!inSpace,gap=now-(frame.drawT||0);
    if(gap<(idle?IDLE_MS:FRAME_MS)-4){requestAnimationFrame(frame);return;}frame.drawT=now;frame.idle=idle;}
  frame.n=(frame.n||0)+1;perfTick(now,now-last);tickWorkLoads(now);lodTick(now);if(!BATCH.done&&roomReadyAt!==null&&now-roomReadyAt>6000&&!/[?&]nobatch/.test(location.search))batchStatic();adaptRes(now,frame.idle?0:now-last);mountainCull(now);
  const dt=Math.min(.05,(now-last)/1000);last=now;
  if(inSpace){spaceFrame(dt);requestAnimationFrame(frame);return;}   // inside a work's own space (see enterSpace): only that space is drawn
  // movement
  let speedNow=0;const sprint=!!(keys.ShiftLeft||keys.ShiftRight);
  if(started&&!modalOpen){
    let mx=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0)+joy.x;
    let mz=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)-joy.y;
    const l=Math.hypot(mx,mz);if(l>1){mx/=l;mz/=l;}
    if(SL.grab&&l>.01)grabSunKnob(false);
    if(seat.on&&l>.01)standUp();
    else if(l>.01&&seat.k<.05){const sp=(crawl>.5?.62:(sprint&&crouch<.5?2.6:1.5))*(crouch>.5?.55:1)*dt;
      fwd.set(-Math.sin(player.yaw),0,-Math.cos(player.yaw));right.set(Math.cos(player.yaw),0,-Math.sin(player.yaw));
      const dx=(fwd.x*mz+right.x*mx)*sp,dz=(fwd.z*mz+right.z*mx)*sp;const ox=player.x,oz=player.z;
      if(walkable(player.x+dx,player.z))player.x+=dx;if(walkable(player.x,player.z+dz))player.z+=dz;
      speedNow=Math.hypot(player.x-ox,player.z-oz)/Math.max(dt,1e-4);}
  }
  // head bob: the view rises and falls with each step, sways side to side, and settles when you stop
  // on the bed: eye height eases down to 1.45 m, movement slows, the sway becomes a gentle hands-and-knees rock
  // hold C to crouch (1.0 m on the floor, 1.15 m on the bed); moving while holding C is a low, slow walk
  const onBed=onBedAt(player.x,player.z);
  crawl=lerp(crawl,onBed?1:0,1-Math.pow(.18,dt));
  crouch=lerp(crouch,(started&&!modalOpen&&(keys.KeyC||touchCrouch))?1:0,1-Math.pow(.006,dt));
  if(onBed!==wasOnBed){rustle(.07);wasOnBed=onBed;}
  seat.k=lerp(seat.k,seat.on?1:0,1-Math.pow(.02,dt));
  if(seat.on&&seat.k<.97){let d=seat.yaw-player.yaw;d=Math.atan2(Math.sin(d),Math.cos(d));const e=1-Math.pow(.03,dt);player.yaw+=d*e;player.pitch=lerp(player.pitch,seat.pitch,e);}   // turn toward the view as you sit or lie down
  const eyeY=lerp(lerp(lerp(1.6,1.45,crawl),lerp(1.0,1.15,crawl),crouch),seat.eye,seat.k);
  const target=clamp(speedNow/((crawl>.5?.62:1.5)*(crouch>.5?.55:1)),0,1.5);
  bob.amt=lerp(bob.amt,target,1-Math.pow(target>bob.amt?.08:.12,dt));
  const prevPhase=bob.phase;
  bob.phase+=dt*lerp(lerp(sprint&&crouch<.5?8.2:6.0,4.4,crouch),3.6,crawl)*Math.min(1,bob.amt*2.5);
  if(bob.amt<.02)bob.phase=lerp(bob.phase,Math.round(bob.phase/Math.PI)*Math.PI,1-Math.pow(.01,dt));
  const A=bob.amt*(reduceMotion?.3:1);
  const bobY=(Math.cos(bob.phase*2)-1)*lerp(.015,.012,crawl)*Math.min(A,1);
  const swayX=Math.sin(bob.phase)*lerp(.011,.028,crawl)*A;
  const roll=Math.sin(bob.phase)*lerp(.003,.016,crawl)*A,nod=Math.sin(bob.phase*2)*.006*crawl*A;
  if(crawl>.6&&bob.amt>.15&&Math.floor(prevPhase/Math.PI)!==Math.floor(bob.phase/Math.PI))rustle(.04+.02*Math.random());
  right.set(Math.cos(player.yaw),0,-Math.sin(player.yaw));
  camera.position.set(lerp(player.x,seat.x,seat.k)+right.x*swayX,eyeY+bobY,lerp(player.z,seat.z,seat.k)+right.z*swayX);
  camera.rotation.set(player.pitch+nod,player.yaw,roll);camera.updateMatrixWorld();
  sky.position.copy(camera.position);
  // door
  doorOpen=lerp(doorOpen,doorTarget,1-Math.pow(.02,dt));slidePanel.position.x=-3.4+doorOpen*1.15;
  // env
  skyU.uTime.value=now/1000;WIND.uTime.value=now/1000;WIND.uGust.value=1+wx.rain*.9+wx.mist*.15;
  if(now-envT>100||envT===0){updateEnv(now);envT=now;}
  if(wx.rain>.02)for(let i=0;i<RAIN;i++){const s=rseed[i];s.y-=s.v*dt;if(s.y<-6)s.y+=22;const j=i*6;rpos[j]=s.x;rpos[j+1]=s.y;rpos[j+2]=s.z;rpos[j+3]=s.x+.02;rpos[j+4]=s.y+.38;rpos[j+5]=s.z;}
  if(wx.rain>.02)rgeo.attributes.position.needsUpdate=true;rain.visible=wx.rain>.02;
  {const R=window.__skyRain;R.uT.value=now/1000;R.uRain.value=wx.rain;R.uDay.value=dayness;window.__skyRainMesh.visible=wx.rain>.01;}   // drops on the skylight
  updateFire(dt,now);
  if(tvDoc&&!tvVideo.paused&&tvVideo.readyState>=2&&tvVideo.currentTime!==frame.tvT&&onScreen(TV_POS,.5)){frame.tvT=tvVideo.currentTime;drawTV(now);}   // only a new frame of the clip, only when the screen can be seen
  if(IOS&&now-(frame.shT||0)>200){frame.shT=now;shadowSync();}
  if(now-(frame.sdT||0)>(LOW?(now-(frame.act||-1e9)<3000?250:2500):100)&&!(LOW&&INSP.on)){frame.sdT=now;renderer.shadowMap.needsUpdate=true;}   // light devices: every 2.5 s (the sun creeps; a few times a second just after a tap, while a door or drawer moves), and not at all while a work is in your hands   // shadows follow the sun and moving things a few times a second, not every frame
  sunLampTick(dt);
  DUST.tick(dt,now);
  SEAEV.tick(dt,now);
  if(natureTick)natureTick(dt,now);
  jrTick(now);
  if(tabIsVideo()&&!musicEl.paused){if(musicEl.currentTime!==frame.tabV&&onScreen(TAB_POS,.3)){frame.tabV=musicEl.currentTime;drawTabletVideo();}}
  else if(now-(frame.tabT||0)>1000){frame.tabT=now;if(musicTracks().length)drawTablet();}
  if(now-hoverT>90){updateHover();hoverT=now;}
  updateAudio(dt,now);
  inspTick(dt);
  RLT.tick(dt);
  const bookUp=LOW&&modalOpen&&!INSP.on&&document.getElementById('bk');   // light devices: while a book or album lies open over the room, the room behind holds still (the last picture stays) instead of being redrawn
  if(bookUp&&frame.held>2){if(!frame.freed){frame.freed=true;roomRelease();}requestAnimationFrame(frame);return;}frame.held=bookUp?(frame.held||0)+1:0;   // and once the book is up, the room's pictures and shapes are let go too (as inside a work): a long album on a phone needs the room
  if(frame.freed&&!bookUp){frame.freed=false;renderer.shadowMap.needsUpdate=true;setTimeout(prewarm,800);}   // the book is closed: the room comes back as it is drawn
  batchCheck();renderer.render(scene,camera);
  if(INSP.on&&INSP.k>0){const au=renderer.shadowMap.autoUpdate;renderer.shadowMap.autoUpdate=false;renderer.autoClear=false;renderer.clearDepth();
    camera.layers.set(INSP.DIM);renderer.render(scene,camera);camera.layers.set(INSP.LAYER);renderer.render(scene,camera);camera.layers.set(0);renderer.autoClear=true;renderer.shadowMap.autoUpdate=au;}   // the glass in your hands, over the dimmed room
  requestAnimationFrame(frame);
}
addEventListener('pointerdown',()=>{frame.act=frame.live=performance.now();},{capture:true,passive:true});addEventListener('keydown',()=>{frame.act=frame.live=performance.now();},{capture:true,passive:true});
addEventListener('pointermove',()=>{frame.live=performance.now();},{capture:true,passive:true});addEventListener('wheel',()=>{frame.live=performance.now();},{capture:true,passive:true});
// 開場時：先把房間所有的著色程式交給顯示卡在背景編譯（不會卡住網頁），編譯好了才開始畫房間。
// 以前一打開就畫第一格，第一格要一次用到近兩百個程式、每個都要等編譯完，網頁會凍住好幾秒（Lighthouse 因此判定網頁沒有回應）。
// 訪客先按「進入房間」就不等了，直接開始畫。錯誤檢查只在 ?perf 時做（每個程式都檢查，會逼網頁停下來等編譯）。
renderer.debug.checkShaderErrors=!!PERF;
const WARMUP={ready:false};
// 沒有顯示卡（用 CPU 模擬畫 3D，例如測試網頁速度的工具、少數舊電腦）：編譯一百多個程式要幾十秒，開場介紹後面就先不畫房間，
// 等訪客按了「進入房間」才開始，開場畫面才不會整個卡住
const SOFT_GL=/SwiftShader|llvmpipe|Software|Basic Render/i.test(GPU_NAME);
try{renderer.compile(scene,camera);}catch(e){}
if(renderer.compileAsync&&renderer.extensions.has('KHR_parallel_shader_compile'))renderer.compileAsync(scene,camera).then(()=>{WARMUP.ready=true;},()=>{WARMUP.ready=true;});
setTimeout(()=>{WARMUP.ready=true;},MOBILE?3000:1500);   // 不能查編譯進度的瀏覽器：給顯示卡幾秒在背景編譯
requestAnimationFrame(frame);

/* ---------- catalog for admin.html: object names, default texts, exhibit sizes (read by tools/build-catalog.mjs; no effect on the room) ---------- */
window.__roomCatalog=()=>{const hover={};targets.forEach(m=>{const a=m.userData&&m.userData.act;if(a&&a.type&&a.label){const k=a.type==='drink'?'drink:'+a.idx:a.type;if(!hover[k])hover[k]=a.label;}});
  const texts=[...Object.keys(TEXT).filter(k=>!['journal','exhibit'].includes(k)).map(k=>[k,TEXT[k][0],TEXT[k][0],TEXT[k][1]]),
    ['flyer','課程傳單','覺察書寫小組','八週，每週一次。一起練習把心裡的話寫下來，讓寫字變成照顧自己的方式。'],['fire','初心之火（彈窗文字）','初心之火','這是房主的初心之火，一直燒著。'],
    ...DRINKS.map((d,i)=>['drink:'+i,'陽台飲料 '+(i+1),d.split('：')[0],d])];
  const exhibits={};Object.keys(EXHIBITS).forEach(id=>{const E=EXHIBITS[id],o=exObj[id];exhibits[id]={kind:E.kind,W:E.W,H:E.H,OW:o.OW,OH:o.OH,img:E.img,video:E.video||null,def:E.def};});
  const works={};Object.keys(WORKS).forEach(id=>{works[id]={def:Object.assign({},WORKS[id]),big:!!WK[id].big,qr:!!WK[id].qr,plate:!!WK[id].plate};});
  return {texts,hover,exhibits,works,pods:PODS.length,bigPods:PODS.map((p,i)=>p.big?i:-1).filter(i=>i>=0),wall:{z0:-3.42,z1:3.42,h:3.06,zMin:EX_Z_MIN,zMax:EX_Z_MAX,hMin:.75,hMax:2.2},tv:{w:TV_W,h:TV_H,def:TV_DEF},fireDefault:50};};
/* ---------- start ---------- */
/* 觸控裝置的操作說明：在開場卡片後面那段小程式裡就換好了（第一次畫面就是對的，不會等主程式跑完才換、讓卡片重畫一次） */
$('#crouchBtn').addEventListener('click',e=>{touchCrouch=!touchCrouch;e.currentTarget.setAttribute('aria-pressed',touchCrouch);e.currentTarget.textContent=touchCrouch?'站起':'蹲下';});
$('#enter').addEventListener('click',()=>{if(!window.__roomReady)return;prewarm();loadModels();$('#intro').hidden=true;started=true;startAudio();if(isTouch){$('#joy').hidden=false;$('#crouchBtn').hidden=false;}else tryLock();canvas.focus();updateCursorUI();
  const back=RESUME&&walkable(RESUME.x,RESUME.z)?RESUME:null;   // the page reloaded itself a moment ago (a phone ran short of memory): carry on from where you were
  if(back){player.x=back.x;player.z=back.z;player.yaw=back.yaw;player.pitch=back.pitch;}
  setTimeout(()=>toast(back?'已帶你回到剛才所在的位置':(isTouch?'輕點物件就能互動':'準心對準物件時，點擊就能互動')),600);});
// where you are, kept for this tab only (sessionStorage) every couple of seconds: if Safari reloads the page, you come back to the same spot
// kept in both stores: when Safari throws the page away for memory, this tab's own store does not always survive; the other one (10 minutes) does
const RESUME=(()=>{const rd=(st,ms)=>{try{const v=JSON.parse(st.getItem('ir.pos')||'null');return v&&Date.now()-v.t<ms&&isFinite(v.x)&&isFinite(v.z)?v:null;}catch(e){return null;}};
  return rd(sessionStorage,20*60*1000)||rd(localStorage,10*60*1000);})();
function savePos(){if(!started||inSpace||seat.on)return;const v=JSON.stringify({x:+player.x.toFixed(3),z:+player.z.toFixed(3),yaw:+player.yaw.toFixed(3),pitch:+player.pitch.toFixed(3),t:Date.now()});
  try{sessionStorage.setItem('ir.pos',v);}catch(e){}try{localStorage.setItem('ir.pos',v);}catch(e){}}
setInterval(savePos,2000);addEventListener('pointerdown',savePos,{capture:true,passive:true});   // also the moment something is tapped (opening a book, picking a work up), before anything heavy starts
window.__roomReady=true;roomReadyAt=performance.now();if(window.__enterQueued){const b=$('#enter');b.disabled=false;b.textContent='進入房間';b.click();}   // clicked while the room was still being set up: go straight in
});

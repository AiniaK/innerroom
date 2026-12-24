// V31 brush atlas. Paint once, then draw the entire fleece in one GPU batch.
(() => {
const T=THREE;
function brushes(){
const {sin,cos,sqrt}=Math,TAU=Math.PI*2,pigments=new Map()
let seed=892,rand=()=> (seed=seed*16807%2147483647)/2147483647
function granulate(f,variant){
 let n=variant*971+53
 const noise=()=> (n=n*16807%2147483647)/2147483647
 f.save();f.setTransform(1,0,0,1,48,48)
 for(let i=0;i<33;i++){
  let t=noise()*TAU,d=36*sqrt(noise()),x=cos(t)*d,y=sin(t)*d
  f.fillStyle=i%4===0?'#ffaf704d':i%3===0?'#fff4bd99':'#fffff1bd'
  for(let j=0;j<6;j++){
   let r=.58+noise()**3*2.55
   f.beginPath();f.arc(x+noise()*11-5,y+noise()*11-5,r,0,TAU);f.fill()
  }
 }
 f.restore()
}
function stamp(col,kind){
let stamps=pigments.get(kind),id=col
if(!stamps){stamps=new Map();pigments.set(kind,stamps)}
let known=stamps.get(id);if(known)return known
let a=document.createElement('canvas');a.width=a.height=96;let f=a.getContext('2d'),q=f.createRadialGradient(48,48,0,48,48,48)
if(kind==='lock'){
 let tone=col==='#fffbe5'?'#fffffa':col==='#ffe3c5'?'#fff7dc':'#ffe7c9'
 q.addColorStop(0,col+'cc');q.addColorStop(.6,col+'66');q.addColorStop(1,col+'00')
 f.fillStyle=q;f.fillRect(0,0,96,96)
 f.translate(48,48)
 for(let j=0;j<11;j++){
  let a=j*2.4,x=cos(a)*(13+j*1.8),y=sin(a)*(15+j*1.4),r=16+5*sin(j*4)
  let wash=f.createRadialGradient(x,y,0,x,y,r)
  wash.addColorStop(0,tone+'ec');wash.addColorStop(.53,col+'a8');wash.addColorStop(1,col+'00')
  f.fillStyle=wash;f.fillRect(x-r,y-r,2*r,2*r)
  f.strokeStyle=tone+'db';f.lineWidth=2.4
  f.beginPath();f.arc(x,y,r*.64,a-1.4,a+1.8);f.stroke()
 }
 granulate(f,7)
 stamps.set(id,a);return a
}
if(kind==='floret'){
 let white=col==='#fffef3'
 q.addColorStop(0,col+'bc');q.addColorStop(.44,col+'76');q.addColorStop(.82,col+'1e');q.addColorStop(1,col+'00')
 f.fillStyle=q;f.fillRect(0,0,96,96)
 f.translate(48,48)
 for(let j=0;j<5;j++){
  f.rotate(TAU/5)
  let hue=f.createRadialGradient(0,-15,0,0,-15,23)
  hue.addColorStop(0,white?'#fffff6':col);hue.addColorStop(.38,col);hue.addColorStop(.72,col+'e6');hue.addColorStop(1,col+'00')
  f.fillStyle=hue;f.beginPath();f.ellipse(0,-16,12+j%3,16+.85*j,.13*sin(j*4),0,TAU);f.fill()
 }
 let pollen=f.createRadialGradient(0,0,0,0,0,10)
 pollen.addColorStop(0,white?'#ed8532':col);pollen.addColorStop(.55,white?'#ffbc66cf':'#ffdaa47a');pollen.addColorStop(1,'#fff7c800')
 f.fillStyle=pollen;f.fillRect(-10,-10,20,20)
 granulate(f,white?2:3)
 // Broken, translucent curls around the wash, baked once per pigment.
 for(let j=0;j<70;j++){
  let a=rand()*TAU,r=sqrt(rand())*42
  f.strokeStyle=j%4?'#fffef0a3':'#ffd59b70';f.lineWidth=1.2+j%3*.48
  f.beginPath();f.arc(r*cos(a),r*sin(a),1.5+j%4*.57,a,a+2.4);f.stroke()
 }
 stamps.set(id,a);return a}
if(kind==='wisp'){
 q.addColorStop(0,col+'a0');q.addColorStop(.54,col+'42');q.addColorStop(1,col+'00');f.fillStyle=q;f.fillRect(0,0,96,96)
 for(let i=0;i<125;i++){let a=rand()*TAU,r=rand()**.6*46
 f.strokeStyle=i%4?col+'b8':'#fffaf0bf';f.lineWidth=1+rand()*2.1;f.beginPath();f.arc(48+cos(a)*r,48+sin(a)*r,1.6+rand()*3.3,a,a+3.4);f.stroke()}
 stamps.set(id,a);return a}
let soft=kind=='mist'||kind=='blur'||kind=='patch'
q.addColorStop(0,col);q.addColorStop(soft?.24:.69,col+(soft?'df':'ff'));q.addColorStop(soft?.75:.87,col+(soft?'32':'dc'));q.addColorStop(1,col+'00')
f.fillStyle=q;f.fillRect(0,0,96,96)
if(kind==='mist')granulate(f,5)
if(kind=='mist'||kind=='patch'){
f.globalAlpha=kind=='patch'?.7:.34
for(let i=0;i<650;i++){let ang=rand()*TAU,r=rand()**.69*46;f.fillStyle=i%11?col:'#fff1be';f.beginPath();f.arc(48+r*sin(ang),48+r*cos(ang),.6+rand()*2.7,0,TAU);f.fill()}}
stamps.set(id,a);return a}
const canvas=document.createElement('canvas')
canvas.width=512;canvas.height=128
const ctx=canvas.getContext('2d')
;['lock','floret','mist','wisp','floret'].forEach((kind,i)=>
  ctx.drawImage(stamp(i===1?'#fffef3':i===0?'#fffbe5':'#ffffff',kind),i*102+3,16))
const map=new T.CanvasTexture(canvas)
map.colorSpace=T.SRGBColorSpace
return map
}

async function load(url){
  const res=await fetch(url,{cache:"no-cache"})
  if(!res.ok)throw Error('小羊載入失敗 '+res.status)
  const buf=await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  // Header: vertex, index and brush counts. Positions in units of 1/5000.
  const data=new DataView(buf),nv=data.getUint32(0,true),ni=data.getUint32(4,true),nw=data.getUint32(8,true)
  if(12+nv*9+ni*4+nw*13!==buf.byteLength)throw Error('小羊資料不完整')
  let k=12
  const coord=()=>{k+=2;return data.getInt16(k-2,true)/5000}
  const color=new T.Color()
  function rgb(){color.setHex(data.getUint8(k)*65536+data.getUint16(k+1));k+=3;return color}
  const root=new T.Group(),g=new T.BufferGeometry()
  const p=new Float32Array(nv*3),c=new Float32Array(nv*3),ix=new Uint16Array(ni)
  for(let i=0;i<nv;i++){
    for(let j=0;j<3;j++)p[i*3+j]=coord()
    rgb().toArray(c,i*3)
  }
  for(let i=0;i<ni;i++,k+=4)ix[i]=data.getUint32(k,true)
  g.setAttribute('position',new T.BufferAttribute(p,3))
  g.setAttribute('color',new T.BufferAttribute(c,3))
  g.setIndex(new T.BufferAttribute(ix,1))
  g.computeVertexNormals()
  const solid=new T.Mesh(g,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,color:0xe4ded7}))
  solid.castShadow=solid.receiveShadow=true
  const wool=new T.InstancedBufferGeometry()
  wool.copy(new T.PlaneGeometry(2,2))
  wool.instanceCount=nw
  const centers=new Float32Array(nw*4),tints=new Float32Array(nw*4),tiles=new Float32Array(nw)
  // Paint the undercoat first, then curls, then blossoms. The solid mesh
  // still hides flowers on the far side as the visitor rotates the lamb.
  const start=k,order=[2,0,3,4,1],ivory=new T.Color(0xfffaf5)
  let i=0
  for(const kind of order)for(let j=0;j<nw;j++){
    k=start+j*13
    if(data.getUint8(k+8)!==kind)continue
    for(let axis=0;axis<4;axis++)centers[4*i+axis]=coord()
    tiles[i]=data.getUint8(k++)
    rgb()
    let opacity=data.getUint8(k++)/255
    if(kind===1){
      color.setHex(0xfffdf3)
      opacity=.94
    }else if(kind===0||kind===2){
      color.lerp(ivory,kind===2?.78:.68).multiplyScalar(.91)
    }
    color.toArray(tints,4*i)
    tints[4*i+3]=opacity
    i++
  }
  wool.setAttribute('brush',new T.InstancedBufferAttribute(centers,4))
  wool.setAttribute('pigment',new T.InstancedBufferAttribute(tints,4))
  wool.setAttribute('tile',new T.InstancedBufferAttribute(tiles,1))
  wool.boundingSphere=new T.Sphere(new T.Vector3(),2.2)
  // Keep the V31 billboards but use the room's diffuse lighting, shadows
  // and tone mapping. A brush takes its normal from the coat, not the camera.
  const cotton=new T.MeshLambertMaterial({
    map:brushes(),transparent:true,depthWrite:false,color:0xfffefe
  })
  cotton.onBeforeCompile=shader=>{
    // Shadow once per brush, at its centre, in the vertex shader. The room's
    // 17-tap sun shadow on every overlapping fibre pixel cost ~4 ms a frame.
    shader.vertexShader=`
      attribute vec4 brush,pigment;
      attribute float tile;
      varying vec4 tint;
      varying float vShade;
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        uniform sampler2D directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
        float lambDepth(vec2 uv,float z){
          vec4 v=texture2D(directionalShadowMap[0],uv);
          return step(z,dot(v,(255./256.)/vec4(256.*256.*256.,256.*256.,256.,1.)));
        }
      #endif
    `+shader.vertexShader
      .replace('#include <shadowmap_vertex>',`
        #include <shadowmap_vertex>
        vShade=1.;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vec4 sc=directionalShadowMatrix[0]*(modelMatrix*vec4(brush.xyz,1.)+vec4(shadowWorldNormal*directionalLightShadows[0].shadowNormalBias,0.));
          sc.xyz/=sc.w;sc.z+=directionalLightShadows[0].shadowBias;
          if(sc.x>=0.&&sc.x<=1.&&sc.y>=0.&&sc.y<=1.&&sc.z<=1.){
            vec2 d=directionalLightShadows[0].shadowRadius/directionalLightShadows[0].shadowMapSize;
            vShade=(lambDepth(sc.xy,sc.z)*2.+lambDepth(sc.xy+vec2(d.x,0.),sc.z)+lambDepth(sc.xy-vec2(d.x,0.),sc.z)
              +lambDepth(sc.xy+vec2(0.,d.y),sc.z)+lambDepth(sc.xy-vec2(0.,d.y),sc.z))/6.;
          }
        #endif
      `)
      .replace('#include <uv_vertex>',`
        #include <uv_vertex>
        vMapUv=(vec2(tile*102.+3.,16.)+uv*96.)/vec2(512.,128.);
        tint=pigment;
      `)
      .replace('#include <beginnormal_vertex>',`
        vec3 origin=brush.y>.57 && brush.z>.6 ? vec3(0.,.84,1.) : vec3(0.,-.06,0.);
        vec3 objectNormal=normalize((brush.xyz-origin)*vec3(1.,1.,.65));
      `)
      .replace('#include <begin_vertex>',`
        // Keep petal tips clear of the curved coat while retaining depth tests.
        float lift=tile==1. ? brush.w*.43 : 0.;
        vec3 offset=vec3(position.xy*brush.w,lift);
        vec3 transformed=brush.xyz+offset*mat3(modelViewMatrix)/length(modelViewMatrix[0].xyz);
      `)
    shader.fragmentShader='varying vec4 tint;\nvarying float vShade;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>', '#include <map_fragment>\n diffuseColor*=tint;')
      .replace('#include <shadowmap_pars_fragment>','#include <shadowmap_pars_fragment>\n#define getShadow(m,s,b,r,c) vShade')
  }
  const fleece=new T.Mesh(wool,cotton)
  fleece.receiveShadow=true
  // The cabinet has its own hit plane. Keep transparent fibres out of raycasts.
  fleece.raycast=()=>{}
  const meshes=[solid,fleece]
  for(const m of meshes){m.userData.noInk=true;m.rotation.y=-.91;root.add(m)}
  return {root,meshes,height:2.8,tick(){}}
}
window.BlossomLamb={load}
})()

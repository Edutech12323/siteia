(function(){
const box=document.getElementById('pet3d');if(!box)return;
const b=(id,t)=>'<button type="button" id="'+id+'" style="font:600 1rem system-ui;margin:.25rem;padding:.6rem 1rem;border:0;border-radius:.5rem;background:#e05263;color:#fff;cursor:pointer">'+t+'</button>';
box.innerHTML='<canvas id="p3d-c" style="width:100%;aspect-ratio:1;touch-action:pan-y;cursor:grab"></canvas><p style="text-align:center">'+b('p3d-g','Gato')+b('p3d-d','Cachorro')+b('p3d-r','Dar ração')+b('p3d-o','Dar um osso')+'</p>';
const lib=document.createElement('script');lib.src='https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
lib.onload=function(){
(()=>{
const T=window.THREE,cv=document.getElementById('p3d-c');let rn;
try{rn=new T.WebGLRenderer({canvas:cv,alpha:true,antialias:true})}catch(e){return}
const scene=new T.Scene(),cam=new T.PerspectiveCamera(32,1,.1,50);cam.position.z=8;
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
scene.add(new T.HemisphereLight(0xffffff,0x775544,.9));
const sun=new T.DirectionalLight(0xffffff,.6);sun.position.set(2,3,4);scene.add(sun);
const VS='uniform float h,len;varying vec3 vp,vn;void main(){vp=position;vn=normalize(normalMatrix*normal);vec3 p=position+normal*len*h;p.y-=len*h*h*.6;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}';
const FS=`uniform float h,stripe;uniform vec3 col;varying vec3 vp,vn;
float hs(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}
void main(){vec3 q=vp*32.;
if(h>0.&&(hs(floor(q))<h*.85||length(fract(q)-.5)>.95-h*.5))discard;
vec3 n=normalize(vn);float l=.5+.6*max(dot(n,normalize(vec3(.4,.6,.7))),0.);
float s=stripe*smoothstep(.65,.95,sin(vp.x*13.+sin(vp.y*5.)))*smoothstep(0.,.3,vp.y);
gl_FragColor=vec4(col*(1.-s*.45)*l*(.68+.45*h)+pow(1.-abs(n.z),3.)*.3*h,1.);}`;
function fur(par,color,p,s,len,stripe,geo){
 const g=geo||new T.SphereGeometry(1,32,24);g.scale(...s);
 const m=new T.Group();m.position.set(...p);
 for(let i=0;i<16;i++)m.add(new T.Mesh(g,new T.ShaderMaterial({vertexShader:VS,fragmentShader:FS,uniforms:{h:{value:i/15},len:{value:len},col:{value:new T.Color(color)},stripe:{value:stripe||0}}})));
 par.add(m);return m;
}
function ball(par,color,p,s,shine){
 const m=new T.Mesh(new T.SphereGeometry(1,24,18),new T.MeshPhongMaterial({color,shininess:shine||10}));
 m.position.set(...p);m.scale.set(...s);par.add(m);return m;
}
function make(dog){
 const g=new T.Group(),head=new T.Group(),tail=new T.Group(),eyes=[],A=dog?'#b9783d':'#d9852f',B='#f7e8d2';
 head.position.set(0,.6,.15);tail.position.set(.6,-1.35,-.35);g.add(head,tail);
 fur(g,A,[0,-.85,-.1],[.8,.95,.68],.11,dog?0:1);
 fur(g,B,[0,-.8,.38],[.48,.65,.3],.12);
 fur(head,A,[0,0,0],[.88,.78,.75],.1,dog?0:1);
 fur(head,B,[0,-.25,.6],dog?[.42,.32,.42]:[.38,.24,.25],.05);
 for(const s of[-1,1]){
  fur(g,B,[s*.38,-1.6,.5],[.27,.2,.34],.06);
  fur(g,A,[s*.62,-1.35,-.05],[.36,.42,.45],.09);
  if(dog)fur(head,'#6b4024',[s*.84,-.02,-.05],[.2,.58,.34],.1).rotation.z=s*.3;
  else{
   const ear=fur(head,A,[s*.48,.74,0],[1,1,.6],.07,0,new T.ConeGeometry(.34,.62,32,6));ear.rotation.z=-s*.35;
   const inn=new T.Mesh(new T.ConeGeometry(.19,.4,24),new T.MeshPhongMaterial({color:'#e9959a'}));inn.position.set(0,-.05,.19);inn.scale.z=.3;ear.add(inn);
   for(let i=-1;i<2;i++)head.add(new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(s*.15,-.22+i*.04,.92),new T.Vector3(s*1.2,-.2+i*.18,.7)]),new T.LineBasicMaterial({color:0xffffff})));
  }
  const e=new T.Group();e.position.set(s*.32,.08,.8);head.add(e);eyes.push(e);
  ball(e,dog?'#4a2812':'#9ccc3c',[0,0,0],[.15,.16,.1],80);
  ball(e,'#0a0605',[0,0,.075],[dog?.1:.045,.11,.04],90);
  ball(e,'#ffffff',[-.045,.055,.12],[.03,.03,.02]);
 }
 if(dog){ball(head,'#1c1210',[0,-.12,1.06],[.15,.1,.09],60);ball(head,'#ee7488',[0,-.48,.94],[.12,.17,.05],30)}
 else{ball(head,'#d9737a',[0,-.17,.9],[.07,.05,.04],40);ball(head,'#6b3028',[0,-.29,.89],[.015,.07,.015])}
 for(let i=0;i<7;i++)fur(tail,i>4?B:A,[i*.15,i*i*.035,0],[.17,.17,.17],.09);
 scene.add(g);return{g,head,tail,eyes};
}
const pets=[make(false),make(true)];
let cur=0,mx=0,my=0,yaw=0,down=null,moved=0,hop=0,seen=true;
const bg=document.getElementById('p3d-g'),bd=document.getElementById('p3d-d');
const pick=n=>{cur=n;bg.setAttribute('aria-pressed',!n);bd.setAttribute('aria-pressed',!!n)};
bg.onclick=()=>pick(0);bd.onclick=()=>pick(1);
const lim=v=>Math.max(-1,Math.min(1,v));
addEventListener('pointermove',e=>{
 const r=cv.getBoundingClientRect();mx=lim((e.clientX-r.left-r.width/2)/r.width);my=lim((e.clientY-r.top-r.height/2)/r.height);
 if(down!==null){const d=e.clientX-down;yaw+=d*.01;moved+=Math.abs(d);down=e.clientX}
});
cv.onpointerdown=e=>{down=e.clientX;moved=0};
addEventListener('pointerup',()=>{if(down!==null&&moved<6)hop=1;down=null});
addEventListener('pointercancel',()=>down=null);
const size=()=>{rn.setPixelRatio(Math.min(devicePixelRatio,1.5));rn.setSize(cv.clientWidth,cv.clientWidth,false)};
addEventListener('resize',size);size();
new IntersectionObserver(e=>seen=e[0].isIntersecting).observe(cv);
const cream=new T.MeshPhongMaterial({color:'#fff1d6',shininess:40}),brown=new T.MeshPhongMaterial({color:'#8a4f22',flatShading:true});
const cyl=new T.CylinderGeometry(.09,.09,.7,12),knob=new T.SphereGeometry(.13,14,10),bit=new T.DodecahedronGeometry(.09),mouth=new T.Vector3(0,-.42,1.12);
const mesh=(g,m,par)=>{const o=new T.Mesh(g,m);(par||scene).add(o);return o};
function bone(){const g=new T.Group();mesh(cyl,cream,g).rotation.z=Math.PI/2;for(const x of[-.36,.36])for(const y of[-.09,.09])mesh(knob,cream,g).position.set(x,y,0);scene.add(g);return g}
const orbit=Array.from({length:12},(_,i)=>{if(i%4)return mesh(bit,brown);const b=bone();b.scale.setScalar(.6);return b});
const pink=new T.MeshPhongMaterial({color:'#c93d50',side:T.DoubleSide,shininess:90});
mesh(new T.CylinderGeometry(.62,.46,.3,32,1,true),pink).position.set(0,-1.72,1.35);
const floor=mesh(new T.CircleGeometry(.47,32),pink);floor.position.set(0,-1.86,1.35);floor.rotation.x=-Math.PI/2;
const food=[],treat=bone();treat.visible=false;let eatEnd=0,boneEnd=0;
document.getElementById('p3d-r').onclick=()=>{
 eatEnd=Date.now()+3500;food.splice(0).forEach(f=>scene.remove(f));
 for(let i=0;i<36;i++){const f=mesh(bit,brown);f.position.set((Math.random()-.5)*.75,2+Math.random()*2.5,1.35+(Math.random()-.5)*.5);f.userData={v:0,y:-1.78+Math.random()*.16};food.push(f)}
};
document.getElementById('p3d-o').onclick=()=>{boneEnd=Date.now()+4000;treat.position.set(2.6,-2,1);hop=1};
function treats(s,p){
 orbit.forEach((o,i)=>{const a=s*.55+i*Math.PI/6;o.position.set(Math.cos(a)*1.9,(i%3-1)*.85+Math.sin(a*2+i)*.3,Math.sin(a)*1.2);o.rotation.set(a,a*1.4,i)});
 food.forEach(f=>{const u=f.userData;if(f.position.y>u.y){u.v+=.005;f.position.y=Math.max(u.y,f.position.y-u.v);f.rotation.x+=.15}});
 treat.visible=Date.now()<boneEnd;
 if(treat.visible){if(treat.parent!==p.head)p.head.add(treat);treat.position.lerp(mouth,.08);treat.rotation.z=Math.sin(s*9)*.12}
}
(function tick(t){
 requestAnimationFrame(tick);if(!seen)return;
 const s=still?0:(t||0)/1000,p=pets[cur];
 pets.forEach((q,i)=>q.g.visible=i==cur);
 hop*=.965;p.g.rotation.y=yaw;p.g.position.y=still?0:Math.abs(Math.sin(hop*11))*hop*.45;
 p.g.scale.y=1+Math.sin(s*2)*.008;
 p.head.rotation.y+=(mx*.6-p.head.rotation.y)*.08;p.head.rotation.x+=((Date.now()<eatEnd?.45+Math.sin(s*14)*.07:my*.3)-p.head.rotation.x)*.08;treats(s,p);
 p.head.rotation.z=Math.sin(s*.7)*.06;
 p.tail.rotation.z=Math.sin(s*(cur?7:2.5))*(cur?.3:.18)*(1+hop);
 p.eyes.forEach(e=>e.scale.y=(s%3.8>3.67||hop>.6)?.1:1);
 rn.render(scene,cam);
})();
})();
};
document.head.append(lib);
})();

/* Uso: <div data-3d="odontologia"></div> <script src="modelos3d.js"></script>
   Temas: odontologia, advocacia, mecanica, salao, academia,
   cftv, condominio, seguranca, natural,
   restaurante, imobiliaria, loja, clinica */
(function(){
const caixas=document.querySelectorAll('[data-3d]');const parado=matchMedia('(prefers-reduced-motion: reduce)').matches;
function iniciar(){window.montar3d=montar;caixas.forEach(montar);dispatchEvent(new Event('montar3d-pronto'))}
if(window.THREE)iniciar();else{const l=document.createElement('script');l.src='https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';l.onload=iniciar;document.head.append(l)}

function montar(caixa){
const T=window.THREE,cv=document.createElement('canvas');
cv.style.cssText='width:100%;aspect-ratio:1;display:block;touch-action:pan-y;cursor:grab';
cv.setAttribute('role','img');cv.setAttribute('aria-label','Modelo 3D de '+caixa.dataset['3d']);
caixa.append(cv);
const rn=new T.WebGLRenderer({canvas:cv,alpha:true,antialias:true}),cena=new T.Scene(),cam=new T.PerspectiveCamera(32,1,.1,50),G=new T.Group();
cam.position.z=8;cena.add(G,new T.HemisphereLight(0xffffff,0x445566,.85));
const sol=new T.DirectionalLight(0xffffff,.8);sol.position.set(3,4,5);cena.add(sol);

const mat=(cor,brilho)=>new T.MeshPhongMaterial({color:cor,shininess:brilho||60,specular:0x666666});
function peca(geo,cor,pos,pai,brilho){const m=new T.Mesh(geo,mat(cor,brilho));if(pos)m.position.set(...pos);(pai||G).add(m);return m}
const grupo=(pos,pai)=>{const g=new T.Group();g.position.set(...pos);(pai||G).add(g);return g};
const caixaG=(x,y,z)=>new T.BoxGeometry(x,y,z),cil=(a,b,h)=>new T.CylinderGeometry(a,b,h,32),anel=(r,t,arco)=>new T.TorusGeometry(r,t,16,48,arco||Math.PI*2);

const temas={
odontologia(){
 const g=new T.SphereGeometry(1,64,48),p=g.attributes.position,f=v=>Math.sign(v)*Math.pow(Math.abs(v),.75);
 for(let i=0;i<p.count;i++){let x=f(p.getX(i)),y=p.getY(i),z=f(p.getZ(i))*.75;
  if(y>0)y=y*.75+Math.max(0,y-.4)*(Math.abs(x)*.6-.25);else y*=.7;
  x*=1+y*.18;p.setXYZ(i,x,y,z)}
 g.computeVertexNormals();
 const dente=grupo([0,.2,0]);peca(g,'#fbfdff',null,dente,120);
 for(const s of[-1,1]){const r=peca(new T.ConeGeometry(.38,1.3,32),'#f3ead6',[s*.4,-1.05,0],dente);r.rotation.z=Math.PI-s*.14}
 const escova=grupo([0,.35,1.15]);
 peca(caixaG(2.2,.16,.16),'#2bb3c0',[.9,0,.1],escova);
 for(let i=0;i<6;i++)for(let j=0;j<2;j++)peca(cil(.035,.035,.3),'#ffffff',[-.15+i*.09,j*.1-.05,-.12],escova).rotation.x=Math.PI/2;
 const brilhos=Array.from({length:9},(_,i)=>peca(new T.OctahedronGeometry(.11),'#7fe7ff',[Math.cos(i*.7)*1.7,Math.sin(i*2.1)*1.4,Math.sin(i*.7)*.8]));
 return(s,e)=>{
  escova.visible=e>.05;escova.position.x=Math.sin(s*14)*.45-.3;
  dente.position.y=.2+Math.sin(s*1.6)*.08;
  brilhos.forEach((b,i)=>{b.scale.setScalar(Math.max(0,Math.sin(s*2.5+i*1.7))*(1+e));b.rotation.y=s*2})}
},
advocacia(){
 const ouro='#d4a441';
 peca(cil(.75,.95,.22),ouro,[0,-1.6,0]);peca(cil(.09,.12,2.7),ouro,[0,-.2,0]);
 peca(new T.SphereGeometry(.18,32,24),ouro,[0,1.25,0]);
 const haste=grupo([0,1.05,0]);peca(caixaG(2.8,.1,.1),ouro,null,haste);
 const pratos=[-1,1].map(lado=>{const g=grupo([lado*1.4,1.05,0]);
  peca(cil(.55,.35,.14),ouro,[0,-1.2,0],g,100);
  for(const d of[-1,1]){const fio=peca(cil(.015,.015,1.3),ouro,[d*.25,-.6,0],g);fio.rotation.z=d*.4}
  return{g,lado}});
 const martelo=grupo([1.8,-1.05,1]);
 peca(cil(.07,.07,1.1),'#7a4320',[-.55,0,0],martelo).rotation.z=Math.PI/2;
 const cabeca=peca(cil(.2,.2,.6),'#8f5128',[-1.15,0,0],martelo);
 for(const y of[-.22,.22])peca(cil(.215,.215,.07),ouro,[0,y,0],cabeca);
 peca(cil(.34,.38,.14),'#5c3015',[.65,-1.55,1]);
 const onda=peca(anel(.35,.025),ouro,[.65,-1.48,1]);onda.rotation.x=Math.PI/2;
 return(s,e)=>{
  const a=Math.sin(s*1.2)*.09+Math.sin(s*9)*e*.2;haste.rotation.z=a;
  pratos.forEach(o=>o.g.position.set(o.lado*1.4*Math.cos(a),1.05+o.lado*1.4*Math.sin(a),0));
  const bate=e>.05?Math.abs(Math.sin(e*9)):0;martelo.rotation.z=-.5+bate*.85;
  onda.visible=bate>.7;onda.scale.setScalar(1+(1-e)*2)}
},
mecanica(){
 function engrenagem(r,n,cor,x,y){
  const f=new T.Shape(),p=Math.PI*2/n;
  for(let i=0;i<n;i++)[[-.3,-.07],[-.16,.07],[.16,.07],[.3,-.07]].forEach(([k,d],j)=>{const a=(i+k)*p,px=Math.cos(a)*(r+d),py=Math.sin(a)*(r+d);i||j?f.lineTo(px,py):f.moveTo(px,py)});
  const furo=new T.Path();furo.absarc(0,0,r*.35,0,Math.PI*2,true);f.holes.push(furo);
  return peca(new T.ExtrudeGeometry(f,{depth:.25,bevelSize:.025,bevelThickness:.025,bevelSegments:2}),cor,[x,y,-.1],null,90)}
 const a=engrenagem(.8,16,'#e8772e',-.45,-.45),b=engrenagem(.5,10,'#9aa7b4',.85,-.45),c=engrenagem(.5,10,'#5d6b7a',-.45,.85);
 const chave=grupo([.95,.8,.3]);
 peca(caixaG(1.3,.2,.12),'#cfd8e0',null,chave,120);
 for(const s of[-1,1]){const boca=peca(anel(.22,.09,4.7),'#cfd8e0',[s*.82,0,0],chave,120);boca.rotation.z=s>0?.8:3.9}
 let ang=0,antes=0;
 return(s,e)=>{ang+=(s-antes)*(.7+e*7);antes=s;
  a.rotation.z=ang;b.rotation.z=-ang*1.6+Math.PI/10;c.rotation.z=-ang*1.6;
  chave.rotation.z=.75+Math.sin(s*2)*.2+Math.sin(s*12)*e*.3}
},
salao(){
 const laminas=[-1,1].map(l=>{const g=grupo([0,0,l*.06]);
  const lam=peca(new T.ConeGeometry(.17,1.9,24),'#dfe6ee',[0,.95,0],g,140);lam.scale.z=.3;
  peca(caixaG(.16,1,.09),'#dfe6ee',[0,-.4,0],g,140);
  peca(anel(.34,.1),'#d6336c',[l*.12,-1.2,0],g);return{g,l}});
 peca(cil(.1,.1,.3),'#d4a441').rotation.x=Math.PI/2;
 const fios=Array.from({length:24},(_,i)=>peca(cil(.012,.012,.35),'#8a5a32',[((i*37)%40)/10-2,((i*53)%40)/10-2,((i*11)%10)/10-.5]));
 return(s,e)=>{const ab=.12+Math.abs(Math.sin(s*(2+e*8)))*.38;
  laminas.forEach(o=>o.g.rotation.z=o.l*ab);
  fios.forEach((f,i)=>{f.position.y=2-((s*(.5+i%5*.12)+i*.37)%4);f.rotation.z=s+i})}
},
academia(){
 const h=grupo([0,0,0]);h.rotation.y=-.35;
 peca(cil(.11,.11,3.2),'#b8c2cc',null,h,120).rotation.z=Math.PI/2;
 for(const l of[-1,1])[[.85,.9],[.7,1.13],[.5,1.36]].forEach(([r,x],i)=>{peca(cil(r,r,.2),i%2?'#e03131':'#22262b',[l*x,0,0],h).rotation.z=Math.PI/2});
 const aro=peca(anel(1.9,.025),'#f59f00',[0,0,-1]);
 let t=0,antes=0;
 return(s,e)=>{t+=(s-antes)*(2+e*7);antes=s;h.position.y=Math.sin(t)*.5;h.rotation.z=Math.sin(t*.5)*.08;aro.scale.setScalar(1+e*.15*Math.abs(Math.sin(t*2)))}
},
cftv(){
 peca(caixaG(.15,1.6,1),'#7b8794',[-1.8,.3,0]);peca(caixaG(1.2,.14,.14),'#aab4bf',[-1.15,.3,0]);
 const c=grupo([-.4,.3,0]);
 peca(cil(.42,.42,1.5),'#eef2f5',[.4,0,0],c,100).rotation.z=Math.PI/2;
 peca(caixaG(1.7,.08,.95),'#cfd6dd',[.5,.46,0],c);
 peca(cil(.3,.3,.12),'#1b2129',[1.18,0,0],c,120).rotation.z=Math.PI/2;
 peca(new T.SphereGeometry(.14,24,18),'#2b6cff',[1.22,0,0],c,150);
 const led=peca(new T.SphereGeometry(.07,12,10),'#ff2d2d',[.9,-.25,.36],c);led.material.emissive.set('#ff0000');
 const feixe=new T.Mesh(new T.ConeGeometry(.85,1.3,32,1,true),new T.MeshBasicMaterial({color:'#ff3b3b',transparent:true,opacity:.18,side:T.DoubleSide,depthWrite:false}));
 feixe.position.x=1.9;feixe.rotation.z=Math.PI/2;c.add(feixe);
 return(s,e)=>{c.rotation.y=Math.sin(s*(.8+e*3))*.8;c.rotation.z=-.25;led.visible=Math.sin(s*(5+e*20))>0;feixe.material.opacity=.14+e*.3}
},
condominio(){
 peca(caixaG(3.6,.18,2.2),'#5a9e5a',[0,-1.7,0]);const janelas=[];
 [[-.85,2.9,'#d9c7ae'],[.7,2.2,'#b9c6d6']].forEach(([x,h,cor])=>{peca(caixaG(1.2,h,1),cor,[x,-1.6+h/2,-.3]);
  for(let y=-1.1;y<h-1.8;y+=.42)for(const d of[-.3,.3])janelas.push(peca(caixaG(.3,.24,.05),'#334155',[x+d,y,.22]))});
 for(const x of[-.8,.8])peca(caixaG(.16,.95,.16),'#8d6e63',[x,-1.15,.85]);
 const portao=grupo([0,-1.6,.85]);
 for(let i=0;i<9;i++)peca(caixaG(.06,.7,.06),'#2f343a',[-.6+i*.15,.38,0],portao);
 peca(caixaG(1.35,.07,.08),'#2f343a',[0,.66,0],portao);
 return(s,e)=>{janelas.forEach((j,i)=>j.material.emissive.set(Math.sin(s*.8+i*2.3)>.2||e>.3?'#d9a52e':'#000000'));portao.position.x=-Math.sin(e*Math.PI)*1.2}
},
seguranca(){
 const f=new T.Shape();f.moveTo(0,1.6);f.quadraticCurveTo(.7,1.15,1.4,1.15);f.quadraticCurveTo(1.4,-.8,0,-1.7);f.quadraticCurveTo(-1.4,-.8,-1.4,1.15);f.quadraticCurveTo(-.7,1.15,0,1.6);
 const escudo=grupo([0,0,0]);
 peca(new T.ExtrudeGeometry(f,{depth:.3,bevelSize:.1,bevelThickness:.08,bevelSegments:3}),'#1f4e8c',[0,0,-.15],escudo,100);
 peca(caixaG(.85,.7,.25),'#e0ae3c',[0,-.3,.35],escudo,120);
 const argola=peca(anel(.3,.08,Math.PI),'#dfe6ee',[0,.1,.35],escudo,140);
 peca(cil(.08,.08,.05),'#3b2f12',[0,-.3,.49],escudo).rotation.x=Math.PI/2;
 const radar=[1.8,2.05].map(r=>peca(anel(r,.015,4.5),'#3bc9db'));
 return(s,e)=>{argola.position.y=.1+Math.sin(e*Math.PI)*.35;escudo.scale.setScalar(1+Math.sin(s*2)*.02);radar.forEach((r,i)=>r.rotation.z=s*(i?-1:1.4)*(1+e*2))}
},
natural(){
 const v=[[0,-1.75],[.55,-1.75],[.85,-.65],[.95,-.5],[0,-.5]].map(q=>new T.Vector2(...q));
 peca(new T.LatheGeometry(v,40),'#c46a43',[-.4,0,0]);peca(cil(.05,.07,1.9),'#5c7a29',[-.4,.4,0]);
 const folhas=Array.from({length:18},(_,i)=>{const h=grupo([-.4,-.4+i*.1,0]);const m=peca(new T.SphereGeometry(1,16,12),i%3?'#2f9e44':'#82c91e',[0,0,.55-i*.014],h);m.scale.set(.22,.05,.46);return h});
 peca(cil(.42,.42,.95),'#e8a317',[1.05,-1.27,.4],null,140);peca(cil(.43,.43,.38),'#fff4d6',[1.05,-1.3,.4]);peca(cil(.46,.46,.18),'#8a5a32',[1.05,-.72,.4]);
 return(s,e)=>folhas.forEach((h,i)=>{h.rotation.set(-.35+Math.sin(s*2+i)*(.08+e*.3),i*2.4+e*3,0);h.scale.setScalar(1+e*.2*Math.sin(e*9+i))})
}
,
restaurante(){
 peca(cil(1.6,1.25,.16),'#f4f1ea',[0,-1,0],null,100);
 [['#d9480f',-.45],['#2f9e44',.1],['#f59f00',.55]].forEach(([c,x],i)=>peca(new T.SphereGeometry(.38,24,18),c,[x,-.7,i%2*.3]));
 const tampa=grupo([0,-.9,0]);peca(new T.SphereGeometry(1.25,40,24,0,Math.PI*2,0,Math.PI/2),'#cbd3db',null,tampa,150);peca(new T.SphereGeometry(.17,24,18),'#d4a441',[0,1.36,0],tampa);
 const vapor=Array.from({length:12},(_,i)=>{const v=peca(new T.SphereGeometry(.09,12,10),'#ffffff',[(i%4-1.5)*.35,0,0]);v.material.transparent=true;v.material.opacity=.45;return v});
 return(s,e)=>{const a=Math.sin(e*Math.PI);tampa.position.y=-.9+a*1.8;tampa.rotation.z=a*.4;vapor.forEach((v,i)=>{const k=(s*.45+i/12)%1;v.position.y=-.4+k*2;v.scale.setScalar((.5+k)*a*1.6);v.visible=a>.05})}
},
imobiliaria(){
 peca(caixaG(2,1.5,1.5),'#f1e3c8',[0,-.75,0]);peca(new T.ConeGeometry(1.7,1.1,4),'#b23a2e',[0,.55,0]).rotation.y=Math.PI/4;
 peca(caixaG(.45,.8,.06),'#6b4024',[0,-1.1,.77]);for(const x of[-.62,.62])peca(caixaG(.4,.4,.06),'#4dabf7',[x,-.55,.77],null,130);
 peca(caixaG(3.4,.16,2.4),'#5a9e5a',[0,-1.6,0]);
 const chave=grupo([1.5,.8,1]);peca(anel(.24,.08),'#e0ae3c',null,chave,130);peca(caixaG(.75,.1,.1),'#e0ae3c',[.6,0,0],chave);for(const x of[.75,.95])peca(caixaG(.09,.2,.1),'#e0ae3c',[x,-.13,0],chave);
 return(s,e)=>{const a=Math.sin(e*Math.PI);chave.position.set(1.5-a*1.5,.8+Math.sin(s*2)*.15-a*1.9,1+a*.2);chave.rotation.x=a*6}
},
loja(){
 peca(caixaG(1.9,1.9,1),'#d6336c',[0,-.75,0]);for(const z of[-.3,.3])peca(anel(.45,.06,Math.PI),'#5c1a33',[0,.2,z]);
 const itens=[peca(caixaG(.55,.55,.55),'#4c6ef5'),peca(new T.SphereGeometry(.33,32,24),'#f59f00'),peca(cil(.25,.25,.7),'#12b886')];
 return(s,e)=>itens.forEach((t,i)=>{t.position.set((i-1)*(.55+Math.sin(e*Math.PI)*.7),.25+Math.sin(s*2+i*2)*.12+Math.sin(e*Math.PI)*1.2,0);t.rotation.set(s*.6+i,s+i,0)})
},
clinica(){
 const cruz=grupo([0,.45,0]);peca(caixaG(.7,2,.5),'#e03131',null,cruz,100);peca(caixaG(2,.7,.5),'#e03131',null,cruz,100);
 const pts=[[-2,0],[-.9,0],[-.6,.3],[-.35,-.5],[0,.8],[.3,-.3],[.55,0],[2,0]].map(q=>new T.Vector3(q[0],q[1]-1.35,.4));
 G.add(new T.Line(new T.BufferGeometry().setFromPoints(pts),new T.LineBasicMaterial({color:'#2f9e44'})));
 const ponto=peca(new T.SphereGeometry(.1,16,12),'#40c057');let t=0,antes=0;
 return(s,e)=>{t+=(s-antes)*(2+e*5);antes=s;const k=t%(pts.length-1),i=Math.floor(k);ponto.position.lerpVectors(pts[i],pts[i+1],k-i);cruz.scale.setScalar(1+Math.max(0,Math.sin(t*3))*(.04+e*.12))}
}
};

const animar=(temas[caixa.dataset['3d']]||temas.mecanica)();
let giro=0,mx=0,toque=null,andou=0,energia=0,visivel=true;
cv.onpointerdown=ev=>{toque=ev.clientX;andou=0};
cv.onpointermove=ev=>{const r=cv.getBoundingClientRect();mx=(ev.clientX-r.left)/r.width-.5;if(toque!==null){const d=ev.clientX-toque;giro+=d*.01;andou+=Math.abs(d);toque=ev.clientX}};
addEventListener('pointerup',()=>{if(toque!==null&&andou<6)energia=1;toque=null});
addEventListener('pointercancel',()=>toque=null);
const medir=()=>{rn.setPixelRatio(Math.min(devicePixelRatio,1.5));rn.setSize(cv.clientWidth,cv.clientWidth,false)};
addEventListener('resize',medir);medir();
new IntersectionObserver(l=>visivel=l[0].isIntersecting).observe(cv);
let vivo=true;caixa.desmontar=()=>{vivo=false;rn.dispose();rn.forceContextLoss();cv.remove()};
(function quadro(ms){
 if(!vivo)return;requestAnimationFrame(quadro);if(!visivel)return;
 const s=parado&&energia<.05?0:(ms||0)/1000;
 energia*=.975;
 G.rotation.y=giro+mx*.6+(parado?0:Math.sin(s*.5)*.3);
 animar(s,energia);rn.render(cena,cam);
})();
}
})();
